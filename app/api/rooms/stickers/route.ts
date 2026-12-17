import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveRoomIdentity } from '@/lib/rooms/serverIdentity';
import { checkRoomRateLimit } from '@/lib/rooms/moderation';
import {
  deleteFromR2,
  isR2PublicConfigured,
  R2_PUBLIC_BUCKET_NAME,
  R2_PUBLIC_URL,
  uploadToR2,
} from '@/lib/storage/r2';
import {
  FREE_SAVED_STICKER_LIMIT,
  VIP_SAVED_STICKER_LIMIT,
  type RgStickerStyle,
} from '@/lib/rooms/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VALID_STYLES = new Set<RgStickerStyle>(['vintage', 'modern', 'pixel', 'rg_collection']);
const MAX_STICKER_BYTES = 262_144; // 256 KB strict server cap

function verifyImageMagicBytes(buf: Buffer, mime: string): boolean {
  if (buf.length < 12) return false;
  if (mime === 'image/webp') {
    return (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mime === 'image/png') {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    );
  }
  return false;
}

/**
 * GET /api/rooms/stickers — returns the user's saved personal sticker tray (max 10 Free, 30 VIP).
 */
export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });
  if (!user.email_confirmed_at && !user.confirmed_at) {
    return NextResponse.json(
      { error: 'Verifica tu correo electrónico para poder subir o enviar stickers.' },
      { status: 403 }
    );
  }

  const identity = await resolveRoomIdentity(user);
  const limit = identity.isVip ? VIP_SAVED_STICKER_LIMIT : FREE_SAVED_STICKER_LIMIT;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from('rg_user_stickers')
    .select('id,public_url,style,byte_size,width,height,caption,created_at')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    return NextResponse.json(
      { stickers: [], limit, isVip: identity.isVip },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json(
    { stickers: Array.isArray(data) ? data : [], limit, isVip: identity.isVip },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

/**
 * POST /api/rooms/stickers
 * Mode A (application/json): { roomId, savedStickerId } -> 1-tap resend from user's saved tray (zero re-upload).
 * Mode B (multipart/form-data): uploads compressed WebP/PNG sticker, optionally saves to user's tray
 * (up to 10 Free / 30 VIP), and posts it into the room chat.
 */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });
  if (!user.email_confirmed_at && !user.confirmed_at) {
    return NextResponse.json(
      { error: 'Verifica tu correo electrónico para poder subir o enviar stickers.' },
      { status: 403 }
    );
  }

  if (!checkRoomRateLimit(`sticker:${user.id}`, 12, 60_000)) {
    return NextResponse.json(
      { error: 'Límite temporal de stickers alcanzado. Espera un momento.' },
      { status: 429 }
    );
  }

  const contentType = req.headers.get('content-type') || '';

  // ==================== MODE A: 1-TAP RESEND FROM PERSONAL TRAY ====================
  if (contentType.includes('application/json')) {
    let payload: { roomId?: string; savedStickerId?: string };
    try {
      payload = await req.json();
    } catch {
      return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 });
    }

    const roomId = payload.roomId || '';
    const savedStickerId = payload.savedStickerId || '';
    if (!UUID_RE.test(roomId) || !UUID_RE.test(savedStickerId)) {
      return NextResponse.json({ error: 'Datos inválidos.' }, { status: 400 });
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: saved } = await (supabase as any)
      .from('rg_user_stickers')
      .select('id,public_url,style')
      .eq('id', savedStickerId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!saved) {
      return NextResponse.json({ error: 'Sticker no encontrado en tu colección.' }, { status: 404 });
    }

    const identity = await resolveRoomIdentity(user);
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: msg, error: msgErr } = await (supabase as any)
      .from('rg_room_messages')
      .insert({
        room_id: roomId,
        user_id: user.id,
        artist_name: identity.artistName,
        artist_slug: identity.artistSlug,
        avatar_url: identity.avatarUrl,
        message_type: 'sticker',
        body: null,
        sticker_id: null,
        sticker_url: saved.public_url,
        sticker_style: saved.style,
        sticker_meta: { packId: 'user_tray', animated: false },
        expires_at: expiresAt,
      })
      .select('*')
      .single();

    if (msgErr) {
      return NextResponse.json({ error: 'No perteneces a esta sala activa.' }, { status: 403 });
    }

    return NextResponse.json({ ok: true, message: msg }, { headers: { 'Cache-Control': 'no-store' } });
  }

  // ==================== MODE B: CREATE + OPTIONAL SAVE TO TRAY + SEND ====================
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: 'Formato de subida inválido.' }, { status: 400 });
  }

  const roomId = String(form.get('roomId') || '');
  const style = String(form.get('style') || '') as RgStickerStyle;
  const width = Math.max(32, Math.min(512, Number(form.get('width')) || 320));
  const height = Math.max(32, Math.min(512, Number(form.get('height')) || 320));
  const caption = String(form.get('caption') || '').trim().slice(0, 18) || null;
  const wantSave = String(form.get('saveToTray') ?? 'true') !== 'false';
  const file = form.get('file');

  if (!UUID_RE.test(roomId)) {
    return NextResponse.json({ error: 'Sala inválida.' }, { status: 400 });
  }
  if (!VALID_STYLES.has(style)) {
    return NextResponse.json({ error: 'Estilo de sticker inválido.' }, { status: 400 });
  }
  if (!(file instanceof Blob)) {
    return NextResponse.json({ error: 'Falta el archivo del sticker.' }, { status: 400 });
  }

  const mimeType = file.type === 'image/png' ? 'image/png' : file.type === 'image/webp' ? 'image/webp' : null;
  if (!mimeType) {
    return NextResponse.json({ error: 'Solo se permiten stickers comprimidos en WebP o PNG.' }, { status: 400 });
  }
  if (file.size <= 0 || file.size > MAX_STICKER_BYTES) {
    return NextResponse.json({ error: 'El sticker excede el límite máximo de 256 KB.' }, { status: 400 });
  }

  const arrayBuf = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuf);
  if (!verifyImageMagicBytes(buffer, mimeType)) {
    return NextResponse.json({ error: 'El archivo no es una imagen válida.' }, { status: 400 });
  }

  // Verify user is an active member of this unexpired room BEFORE storing any file
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: activeMember } = await (supabase as any)
    .from('rg_room_members')
    .select('id')
    .eq('room_id', roomId)
    .eq('user_id', user.id)
    .is('left_at', null)
    .maybeSingle();

  if (!activeMember) {
    return NextResponse.json({ error: 'No perteneces a esta sala activa.' }, { status: 403 });
  }

  const identity = await resolveRoomIdentity(user);
  const trayLimit = identity.isVip ? VIP_SAVED_STICKER_LIMIT : FREE_SAVED_STICKER_LIMIT;
  const admin = createAdminClient();

  let shouldSaveToTray = false;
  if (wantSave) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { count } = await (admin as any)
      .from('rg_user_stickers')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id);
    if ((count ?? 0) < trayLimit) {
      shouldSaveToTray = true;
    }
  }

  const ext = mimeType === 'image/webp' ? 'webp' : 'png';
  const stickerId = crypto.randomUUID();
  // Saved personal tray stickers live under `rooms/tray/{userId}/` so 48h room cleanup never deletes them
  const storageKey = shouldSaveToTray
    ? `rooms/tray/${user.id}/${stickerId}.${ext}`
    : `rooms/stickers/${roomId}/${stickerId}.${ext}`;

  let storageProvider: 'r2_public' | 'supabase_public' = 'supabase_public';
  let publicUrl = '';

  if (isR2PublicConfigured()) {
    const uploaded = await uploadToR2({
      key: storageKey,
      body: buffer,
      contentType: mimeType,
      bucket: R2_PUBLIC_BUCKET_NAME,
    });
    if (uploaded.success) {
      storageProvider = 'r2_public';
      publicUrl = `${R2_PUBLIC_URL}/${storageKey}`;
    } else {
      console.warn('[rg-rooms/stickers] R2 public upload unavailable, falling back to Supabase rgodbeat-public:', uploaded.error);
    }
  }

  if (!publicUrl) {
    storageProvider = 'supabase_public';
    const { error: uploadErr } = await admin.storage
      .from('rgodbeat-public')
      .upload(storageKey, buffer, { contentType: mimeType, upsert: false });
    if (uploadErr) {
      console.error('[rg-rooms/stickers] Supabase storage upload failed:', uploadErr.message);
      return NextResponse.json({ error: 'No se pudo subir el sticker.' }, { status: 502 });
    }
    const { data: urlData } = admin.storage.from('rgodbeat-public').getPublicUrl(storageKey);
    publicUrl = urlData.publicUrl;
  }

  const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
  let savedStickerRecord = null;

  if (shouldSaveToTray) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: savedRow } = await (admin as any)
      .from('rg_user_stickers')
      .insert({
        id: stickerId,
        user_id: user.id,
        storage_provider: storageProvider,
        storage_key: storageKey,
        public_url: publicUrl,
        style,
        mime_type: mimeType,
        byte_size: buffer.length,
        width,
        height,
        caption,
      })
      .select('id,public_url,style,byte_size,width,height,caption,created_at')
      .single();
    savedStickerRecord = savedRow || null;
  } else {
    // Temporary 48h room sticker record (auto-purged by 48h cleanup)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error: stickerInsertErr } = await (admin as any)
      .from('rg_room_stickers')
      .insert({
        id: stickerId,
        room_id: roomId,
        user_id: user.id,
        storage_provider: storageProvider,
        storage_key: storageKey,
        public_url: publicUrl,
        style,
        mime_type: mimeType,
        byte_size: buffer.length,
        width,
        height,
        is_animated: false,
        entitlement_meta: { packId: 'core_mvp', animated: false },
        expires_at: expiresAt,
      });

    if (stickerInsertErr) {
      return NextResponse.json({ error: 'No se pudo registrar el sticker.' }, { status: 500 });
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: msg, error: msgErr } = await (supabase as any)
    .from('rg_room_messages')
    .insert({
      room_id: roomId,
      user_id: user.id,
      artist_name: identity.artistName,
      artist_slug: identity.artistSlug,
      avatar_url: identity.avatarUrl,
      message_type: 'sticker',
      body: null,
      sticker_id: shouldSaveToTray ? null : stickerId,
      sticker_url: publicUrl,
      sticker_style: style,
      sticker_meta: { packId: shouldSaveToTray ? 'user_tray' : 'core_mvp', animated: false },
      expires_at: expiresAt,
    })
    .select('*')
    .single();

  if (msgErr) {
    return NextResponse.json({ error: 'No se pudo enviar el sticker al chat.' }, { status: 500 });
  }

  return NextResponse.json(
    { ok: true, message: msg, savedSticker: savedStickerRecord },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

/**
 * DELETE /api/rooms/stickers?id=... — removes a saved sticker from the user's personal tray & purges its file.
 */
export async function DELETE(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });
  if (!user.email_confirmed_at && !user.confirmed_at) {
    return NextResponse.json(
      { error: 'Verifica tu correo electrónico para poder subir o enviar stickers.' },
      { status: 403 }
    );
  }

  const id = req.nextUrl.searchParams.get('id') || '';
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Sticker inválido.' }, { status: 400 });
  }

  const admin = createAdminClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: existing } = await (admin as any)
    .from('rg_user_stickers')
    .select('id,storage_provider,storage_key')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: 'Sticker no encontrado.' }, { status: 404 });
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error: delErr } = await (admin as any)
    .from('rg_user_stickers')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id);

  if (delErr) {
    return NextResponse.json({ error: 'No se pudo eliminar el sticker.' }, { status: 500 });
  }

  if (existing.storage_provider === 'r2_public') {
    await deleteFromR2(existing.storage_key, R2_PUBLIC_BUCKET_NAME);
  } else {
    await admin.storage.from('rgodbeat-public').remove([existing.storage_key]);
  }

  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
