import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { checkRoomRateLimit } from '@/lib/rooms/moderation';
import { RG_AVATAR_BADGES, toBadgeAvatarValue } from '@/lib/rooms/badges';
import {
  buildGuestCookieOptions,
  encodeGuestCookie,
  readGuestSession,
} from '@/lib/rooms/guestSession';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_AVATAR_BYTES = 128 * 1024; // 128 KB ultra-light 160x160 WebP avatar
const VALID_BADGE_IDS = new Set(RG_AVATAR_BADGES.map((b) => b.id));

/**
 * POST /api/rooms/avatar
 * Mode A (application/json): { badgeId } -> selects a Twitch-style RG Avatar Badge (works for BOTH registered users & guests!).
 * Mode B (multipart/form-data): uploads a custom 160x160 WebP profile photo (registered users only).
 */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const contentType = req.headers.get('content-type') || '';
  const admin = createAdminClient();

  // ==================== MODE A: SELECT TWITCH-STYLE AVATAR BADGE ====================
  if (contentType.includes('application/json')) {
    const guest = !user ? await readGuestSession() : null;
    if (!user && !guest) {
      return NextResponse.json({ error: 'Entra a una sala o inicia sesión primero.' }, { status: 401 });
    }

    let body: { badgeId?: string; savedStickerId?: string };
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 });
    }

    let avatarUrl = '';
    const actorId = user ? user.id : guest!.guestId;

    if (typeof body.savedStickerId === 'string' && body.savedStickerId.length >= 32) {
      if (!user) {
        return NextResponse.json({ error: 'Inicia sesión para usar tus stickers como icono.' }, { status: 401 });
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: st } = await (supabase as any)
        .from('rg_user_stickers')
        .select('public_url')
        .eq('id', body.savedStickerId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (!st?.public_url) {
        return NextResponse.json({ error: 'Sticker no encontrado.' }, { status: 404 });
      }
      avatarUrl = st.public_url;
    } else {
      const badgeId = typeof body.badgeId === 'string' ? body.badgeId.trim() : '';
      if (!VALID_BADGE_IDS.has(badgeId)) {
        return NextResponse.json({ error: 'Icono no válido.' }, { status: 400 });
      }
      avatarUrl = toBadgeAvatarValue(badgeId);
    }

    if (user) {
      await supabase.auth.updateUser({ data: { avatar_url: avatarUrl } });
    }

    // Sync active room membership immediately
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (admin as any)
      .from('rg_room_members')
      .update({ avatar_url: avatarUrl })
      .eq('user_id', actorId)
      .is('left_at', null);

    const response = NextResponse.json(
      { ok: true, avatarUrl },
      { headers: { 'Cache-Control': 'no-store' } }
    );

    if (!user && guest) {
      response.cookies.set({
        ...buildGuestCookieOptions(),
        value: encodeGuestCookie({ ...guest, avatarUrl }),
      });
    }

    return response;
  }

  // ==================== MODE B: CUSTOM PHOTO UPLOAD (VERIFIED REGISTERED ONLY) ====================
  if (!user) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });
  if (!user.email_confirmed_at && !user.confirmed_at) {
    return NextResponse.json(
      { error: 'Verifica tu correo electrónico para poder subir tu foto propia.' },
      { status: 403 }
    );
  }

  if (!checkRoomRateLimit(`avatar:${user.id}`, 6, 60_000)) {
    return NextResponse.json({ error: 'Espera un momento antes de cambiar tu icono.' }, { status: 429 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: 'Formato inválido.' }, { status: 400 });
  }

  const file = form.get('file');
  if (!(file instanceof Blob)) {
    return NextResponse.json({ error: 'Falta la imagen.' }, { status: 400 });
  }
  const mime = file.type === 'image/png' ? 'image/png' : file.type === 'image/webp' ? 'image/webp' : null;
  if (!mime || file.size <= 0 || file.size > MAX_AVATAR_BYTES) {
    return NextResponse.json({ error: 'Imagen inválida o demasiado pesada (máx 128 KB).' }, { status: 400 });
  }

  const ext = mime === 'image/webp' ? 'webp' : 'png';
  const storageKey = `avatars/${user.id}.${ext}`;
  const buffer = Buffer.from(await file.arrayBuffer());

  const { error: uploadErr } = await admin.storage
    .from('rgodbeat-public')
    .upload(storageKey, buffer, { contentType: mime, upsert: true });

  if (uploadErr) {
    console.error('[rg-rooms/avatar] Upload failed:', uploadErr.message);
    return NextResponse.json({ error: 'No se pudo guardar tu icono.' }, { status: 502 });
  }

  const { data: urlData } = admin.storage.from('rgodbeat-public').getPublicUrl(storageKey);
  const avatarUrl = `${urlData.publicUrl}?v=${Date.now()}`;

  await supabase.auth.updateUser({ data: { avatar_url: avatarUrl } });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (admin as any)
    .from('rg_room_members')
    .update({ avatar_url: avatarUrl })
    .eq('user_id', user.id)
    .is('left_at', null);

  return NextResponse.json({ ok: true, avatarUrl }, { headers: { 'Cache-Control': 'no-store' } });
}
