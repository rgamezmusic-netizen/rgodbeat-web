import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { checkRoomRateLimit } from '@/lib/rooms/moderation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_AVATAR_BYTES = 128 * 1024; // 128 KB ultra-light 160x160 WebP avatar

/**
 * POST /api/rooms/avatar
 * Updates the user's unified RGodBeat profile avatar (`user_metadata.avatar_url`)
 * using a tiny compressed WebP stored at `avatars/{userId}.webp` (overwritten in place, zero bloat),
 * and syncs any active RG Room membership so the new icon shows live in the chat header.
 */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });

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

  const admin = createAdminClient();
  const { error: uploadErr } = await admin.storage
    .from('rgodbeat-public')
    .upload(storageKey, buffer, { contentType: mime, upsert: true });

  if (uploadErr) {
    console.error('[rg-rooms/avatar] Upload failed:', uploadErr.message);
    return NextResponse.json({ error: 'No se pudo guardar tu icono.' }, { status: 502 });
  }

  const { data: urlData } = admin.storage.from('rgodbeat-public').getPublicUrl(storageKey);
  const avatarUrl = `${urlData.publicUrl}?v=${Date.now()}`;

  // Update unified Supabase Auth user_metadata so the whole web uses this profile icon
  await supabase.auth.updateUser({ data: { avatar_url: avatarUrl } });

  // Sync active room membership row immediately
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (admin as any)
    .from('rg_room_members')
    .update({ avatar_url: avatarUrl })
    .eq('user_id', user.id)
    .is('left_at', null);

  return NextResponse.json({ ok: true, avatarUrl }, { headers: { 'Cache-Control': 'no-store' } });
}
