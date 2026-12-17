import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { ListObjectsV2Command, DeleteObjectCommand, HeadBucketCommand } from '@aws-sdk/client-s3';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { readGuestSession } from '@/lib/rooms/guestSession';
import { checkRoomRateLimit } from '@/lib/rooms/moderation';
import {
  deleteFromR2,
  getR2Client,
  getR2SignedDownloadUrl,
  getR2SignedUploadUrl,
  isR2Configured,
  R2_BUCKET_NAME,
  R2_ROOMS_BUCKET_NAME,
  uploadToR2,
} from '@/lib/storage/r2';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SAMPLE_FILENAME_RE = /(\d{13})_[0-9a-f-]{36}\.[a-z0-9]{2,4}$/i;
const MAX_SAMPLE_BYTES = 10 * 1024 * 1024; // 10 MB (covers typical 3-4 min MP3/M4A tracks)
const SAMPLE_TTL_MS = 10 * 60 * 1000; // Strict 10-minute auto-expiration

const ALLOWED_AUDIO_EXT: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'm4a',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
};

function sanitizeExt(raw: string): string | null {
  return /^[a-z0-9]{2,4}$/.test(raw) ? raw : null;
}

function parseExpMs(raw: string | null): number | null {
  if (!raw || !/^\d{13}$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

let cachedRoomsBucket: { bucket: string; tag: 'room' | 'masters'; checkedAt: number } | null = null;

/**
 * Prefers dedicated `rgodbeat-room` bucket when the active R2 token has access,
 * and seamlessly falls back to `rgodbeat-masters` (under isolated `rooms/samples/` prefix)
 * so uploads never fail with AccessDenied.
 */
async function resolveRoomsBucket(): Promise<{ bucket: string; tag: 'room' | 'masters' }> {
  if (cachedRoomsBucket && Date.now() - cachedRoomsBucket.checkedAt < 5 * 60_000) {
    return { bucket: cachedRoomsBucket.bucket, tag: cachedRoomsBucket.tag };
  }
  const client = getR2Client();
  if (client && R2_ROOMS_BUCKET_NAME !== R2_BUCKET_NAME) {
    try {
      await client.send(new HeadBucketCommand({ Bucket: R2_ROOMS_BUCKET_NAME }));
      cachedRoomsBucket = { bucket: R2_ROOMS_BUCKET_NAME, tag: 'room', checkedAt: Date.now() };
      return { bucket: R2_ROOMS_BUCKET_NAME, tag: 'room' };
    } catch {
      // Token is scoped to R2_BUCKET_NAME; fall back cleanly
    }
  }
  cachedRoomsBucket = { bucket: R2_BUCKET_NAME, tag: 'masters', checkedAt: Date.now() };
  return { bucket: R2_BUCKET_NAME, tag: 'masters' };
}

function bucketFromTag(tag: string | null): string {
  return tag === 'masters' ? R2_BUCKET_NAME : R2_ROOMS_BUCKET_NAME;
}

/**
 * Opportunistically purges any expired (>10 min) sample files for a given room/user
 * directly from private R2 storage so zero orphaned tracks accumulate.
 */
async function sweepExpiredSamplesForOwner(roomId: string, ownerId: string, bucket: string) {
  try {
    const client = getR2Client();
    if (!client) return;
    const prefix = `rooms/samples/${roomId}/${ownerId}/`;
    const listRes = await client.send(
      new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, MaxKeys: 50 })
    );
    const now = Date.now();
    for (const obj of listRes.Contents || []) {
      if (!obj.Key) continue;
      const m = obj.Key.match(SAMPLE_FILENAME_RE);
      if (m && Number(m[1]) <= now) {
        await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: obj.Key }));
      }
    }
  } catch {
    // Non-blocking opportunistic sweep
  }
}

/**
 * POST /api/rooms/sample
 * Uploads an ephemeral audio track (<= 10 MB) into private R2 (`rgodbeat-masters`) with a strict
 * 10-minute TTL encoded in the key (`rooms/samples/{roomId}/{userId}/{expMs}_{sampleId}.{ext}`).
 * Zero public URL is ever created; expired files are purged automatically.
 */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });
  if (!user.email_confirmed_at && !user.confirmed_at) {
    return NextResponse.json(
      { error: 'Verifica tu correo electrónico para poder subir música en vivo.' },
      { status: 403 }
    );
  }

  if (!isR2Configured()) {
    return NextResponse.json({ error: 'Almacenamiento de audio no configurado.' }, { status: 503 });
  }

  if (!checkRoomRateLimit(`sample:${user.id}`, 6, 60_000)) {
    return NextResponse.json(
      { error: 'Espera un momento antes de subir otro track.' },
      { status: 429 }
    );
  }

  const reqContentType = req.headers.get('content-type') || '';

  // ==================== MODE A: PRESIGNED DIRECT PUT TO R2 (BYPASSES VERCEL 4.5 MB LIMIT) ====================
  if (reqContentType.includes('application/json')) {
    let body: {
      roomId?: string;
      title?: string;
      mimeType?: string;
      fileName?: string;
      sizeBytes?: number;
    };
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 });
    }

    const roomId = body.roomId || '';
    const title = String(body.title || 'Track en vivo').trim().slice(0, 40) || 'Track en vivo';
    const sizeBytes = Number(body.sizeBytes || 0);
    const mime = String(body.mimeType || '').toLowerCase();
    const fileName = String(body.fileName || '').toLowerCase();

    if (!UUID_RE.test(roomId)) {
      return NextResponse.json({ error: 'Sala inválida.' }, { status: 400 });
    }
    if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_SAMPLE_BYTES) {
      return NextResponse.json(
        { error: 'El track debe pesar máximo 10 MB (se borra automáticamente en 10 min).' },
        { status: 400 }
      );
    }

    const extFromName = fileName.endsWith('.mp3')
      ? 'mp3'
      : fileName.endsWith('.wav')
      ? 'wav'
      : fileName.endsWith('.m4a')
      ? 'm4a'
      : fileName.endsWith('.ogg')
      ? 'ogg'
      : fileName.endsWith('.webm')
      ? 'webm'
      : null;
    const ext = ALLOWED_AUDIO_EXT[mime] || extFromName;
    if (!ext) {
      return NextResponse.json(
        { error: 'Formato no soportado. Usa MP3, WAV, M4A, OGG o WebM.' },
        { status: 400 }
      );
    }

    // Verify active room membership
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: member } = await (supabase as any)
      .from('rg_room_members')
      .select('id')
      .eq('room_id', roomId)
      .eq('user_id', user.id)
      .is('left_at', null)
      .maybeSingle();

    if (!member) {
      return NextResponse.json({ error: 'No perteneces a esta sala activa.' }, { status: 403 });
    }

    const { bucket, tag } = await resolveRoomsBucket();
    await sweepExpiredSamplesForOwner(roomId, user.id, bucket);

    const sampleId = crypto.randomUUID();
    const expMs = Date.now() + SAMPLE_TTL_MS;
    const storageKey = `rooms/samples/${roomId}/${user.id}/${expMs}_${sampleId}.${ext}`;
    const contentType =
      mime && ALLOWED_AUDIO_EXT[mime]
        ? mime
        : ext === 'mp3'
        ? 'audio/mpeg'
        : ext === 'wav'
        ? 'audio/wav'
        : ext === 'm4a'
        ? 'audio/mp4'
        : ext === 'ogg'
        ? 'audio/ogg'
        : 'audio/webm';

    const uploadUrl = await getR2SignedUploadUrl(storageKey, contentType, 180, bucket);
    if (!uploadUrl) {
      return NextResponse.json({ error: 'No se pudo preparar la subida.' }, { status: 502 });
    }

    return NextResponse.json(
      {
        ok: true,
        uploadUrl,
        contentType,
        sample: {
          id: sampleId,
          expMs,
          expiresAt: new Date(expMs).toISOString(),
          ext,
          bucketTag: tag,
          roomId,
          ownerId: user.id,
          title,
          streamUrl: `/api/rooms/sample?roomId=${encodeURIComponent(roomId)}&ownerId=${encodeURIComponent(user.id)}&expMs=${expMs}&sampleId=${encodeURIComponent(sampleId)}&ext=${encodeURIComponent(ext)}&b=${tag}`,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  // ==================== MODE B: SERVER-PROXIED FORMDATA UPLOAD (FALLBACK) ====================
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: 'Formato inválido.' }, { status: 400 });
  }

  const roomId = String(form.get('roomId') || '');
  const title = String(form.get('title') || 'Track en vivo').trim().slice(0, 40) || 'Track en vivo';
  const file = form.get('file');

  if (!UUID_RE.test(roomId)) {
    return NextResponse.json({ error: 'Sala inválida.' }, { status: 400 });
  }
  if (!(file instanceof Blob)) {
    return NextResponse.json({ error: 'Falta el archivo de audio.' }, { status: 400 });
  }
  if (file.size <= 0 || file.size > MAX_SAMPLE_BYTES) {
    return NextResponse.json(
      { error: 'El track debe pesar máximo 10 MB (se borra automáticamente en 10 min).' },
      { status: 400 }
    );
  }

  const mime = (file.type || '').toLowerCase();
  const fileName = typeof (file as File).name === 'string' ? (file as File).name.toLowerCase() : '';
  const extFromName = fileName.endsWith('.mp3')
    ? 'mp3'
    : fileName.endsWith('.wav')
    ? 'wav'
    : fileName.endsWith('.m4a')
    ? 'm4a'
    : fileName.endsWith('.ogg')
    ? 'ogg'
    : fileName.endsWith('.webm')
    ? 'webm'
    : null;
  const ext = ALLOWED_AUDIO_EXT[mime] || extFromName;
  if (!ext) {
    return NextResponse.json(
      { error: 'Formato no soportado. Usa MP3, WAV, M4A, OGG o WebM.' },
      { status: 400 }
    );
  }

  // Verify active room membership
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: member } = await (supabase as any)
    .from('rg_room_members')
    .select('id')
    .eq('room_id', roomId)
    .eq('user_id', user.id)
    .is('left_at', null)
    .maybeSingle();

  if (!member) {
    return NextResponse.json({ error: 'No perteneces a esta sala activa.' }, { status: 403 });
  }

  const { bucket, tag } = await resolveRoomsBucket();
  await sweepExpiredSamplesForOwner(roomId, user.id, bucket);

  const sampleId = crypto.randomUUID();
  const expMs = Date.now() + SAMPLE_TTL_MS;
  const storageKey = `rooms/samples/${roomId}/${user.id}/${expMs}_${sampleId}.${ext}`;
  const buffer = Buffer.from(await file.arrayBuffer());

  const contentType =
    mime && ALLOWED_AUDIO_EXT[mime]
      ? mime
      : ext === 'mp3'
      ? 'audio/mpeg'
      : ext === 'wav'
      ? 'audio/wav'
      : ext === 'm4a'
      ? 'audio/mp4'
      : ext === 'ogg'
      ? 'audio/ogg'
      : 'audio/webm';

  const uploaded = await uploadToR2({
    key: storageKey,
    body: buffer,
    contentType,
    bucket,
  });

  if (!uploaded.success) {
    console.error('[rg-rooms/sample] R2 upload failed:', uploaded.error);
    return NextResponse.json({ error: 'No se pudo subir el track.' }, { status: 502 });
  }

  return NextResponse.json(
    {
      ok: true,
      sample: {
        id: sampleId,
        expMs,
        expiresAt: new Date(expMs).toISOString(),
        ext,
        bucketTag: tag,
        roomId,
        ownerId: user.id,
        title,
        streamUrl: `/api/rooms/sample?roomId=${encodeURIComponent(roomId)}&ownerId=${encodeURIComponent(user.id)}&expMs=${expMs}&sampleId=${encodeURIComponent(sampleId)}&ext=${encodeURIComponent(ext)}&b=${tag}`,
      },
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

/**
 * GET /api/rooms/sample?roomId=...&ownerId=...&expMs=...&sampleId=...&ext=...
 * Verifies active room membership + strict 10-minute expiration, then redirects
 * to a 60-second signed private R2 URL (supports Range streaming & zero Vercel payload limits).
 */
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const guest = !user ? await readGuestSession() : null;
  if (!user && !guest) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });

  const roomId = req.nextUrl.searchParams.get('roomId') || '';
  const ownerId = req.nextUrl.searchParams.get('ownerId') || '';
  const expMs = parseExpMs(req.nextUrl.searchParams.get('expMs'));
  const sampleId = req.nextUrl.searchParams.get('sampleId') || '';
  const ext = sanitizeExt(req.nextUrl.searchParams.get('ext') || '');
  const targetBucket = bucketFromTag(req.nextUrl.searchParams.get('b'));

  if (!UUID_RE.test(roomId) || !UUID_RE.test(ownerId) || !expMs || !UUID_RE.test(sampleId) || !ext) {
    return NextResponse.json({ error: 'Parámetros inválidos.' }, { status: 400 });
  }

  const storageKey = `rooms/samples/${roomId}/${ownerId}/${expMs}_${sampleId}.${ext}`;

  // Strict 10-minute expiration enforcement + immediate purge
  if (Date.now() > expMs) {
    await deleteFromR2(storageKey, targetBucket);
    return NextResponse.json(
      { error: 'Este track expiró (límite de 10 min) y fue eliminado.' },
      { status: 410 }
    );
  }

  // Only active members of this exact room (registered or guest) may listen to the live track
  const actorId = user ? user.id : guest!.guestId;
  const db = user ? supabase : createAdminClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: member } = await (db as any)
    .from('rg_room_members')
    .select('id')
    .eq('room_id', roomId)
    .eq('user_id', actorId)
    .is('left_at', null)
    .maybeSingle();

  if (!member) {
    return NextResponse.json({ error: 'Acceso restringido a miembros de la sala.' }, { status: 403 });
  }

  const remainingSec = Math.max(15, Math.min(60, Math.ceil((expMs - Date.now()) / 1000)));
  const signedUrl = await getR2SignedDownloadUrl(storageKey, remainingSec, targetBucket);
  if (!signedUrl) {
    return NextResponse.json({ error: 'Track no disponible.' }, { status: 404 });
  }

  return NextResponse.redirect(signedUrl, {
    status: 307,
    headers: { 'Cache-Control': 'private, no-store, no-cache, must-revalidate' },
  });
}

/**
 * DELETE /api/rooms/sample?roomId=...&expMs=...&sampleId=...&ext=...&b=...
 * Immediately deletes the owner's ephemeral track from private R2 storage.
 */
export async function DELETE(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });
  if (!user.email_confirmed_at && !user.confirmed_at) {
    return NextResponse.json(
      { error: 'Verifica tu correo electrónico para poder subir música en vivo.' },
      { status: 403 }
    );
  }

  const roomId = req.nextUrl.searchParams.get('roomId') || '';
  const expMs = parseExpMs(req.nextUrl.searchParams.get('expMs'));
  const sampleId = req.nextUrl.searchParams.get('sampleId') || '';
  const ext = sanitizeExt(req.nextUrl.searchParams.get('ext') || '');
  const targetBucket = bucketFromTag(req.nextUrl.searchParams.get('b'));

  if (!UUID_RE.test(roomId) || !expMs || !UUID_RE.test(sampleId) || !ext) {
    return NextResponse.json({ error: 'Parámetros inválidos.' }, { status: 400 });
  }

  const storageKey = `rooms/samples/${roomId}/${user.id}/${expMs}_${sampleId}.${ext}`;
  await deleteFromR2(storageKey, targetBucket);

  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
