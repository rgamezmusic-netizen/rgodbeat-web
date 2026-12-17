import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveRoomIdentity } from '@/lib/rooms/serverIdentity';
import { readGuestSession } from '@/lib/rooms/guestSession';
import { checkRoomRateLimit, moderateRoomMessage } from '@/lib/rooms/moderation';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** GET /api/rooms/messages?roomId=... — latest 40 messages for active member (auth or guest). */
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const guest = !user ? await readGuestSession() : null;
  if (!user && !guest) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });

  const roomId = req.nextUrl.searchParams.get('roomId') || '';
  if (!UUID_RE.test(roomId)) {
    return NextResponse.json({ error: 'Sala inválida.' }, { status: 400 });
  }

  const actorId = user ? user.id : guest!.guestId;
  const db = user ? supabase : createAdminClient();

  if (!user) {
    // Verify guest is an active member of this room
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: activeMember } = await (db as any)
      .from('rg_room_members')
      .select('id')
      .eq('room_id', roomId)
      .eq('user_id', actorId)
      .is('left_at', null)
      .maybeSingle();
    if (!activeMember) {
      return NextResponse.json({ error: 'No perteneces a esta sala.' }, { status: 403 });
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (db as any)
    .from('rg_room_messages')
    .select('*')
    .eq('room_id', roomId)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
    .limit(40);

  if (error) {
    return NextResponse.json({ error: 'No se pudieron cargar los mensajes.' }, { status: 403 });
  }

  const messages = Array.isArray(data) ? [...data].reverse() : [];
  return NextResponse.json({ messages }, { headers: { 'Cache-Control': 'no-store' } });
}

/** POST /api/rooms/messages — sends a moderated text message for auth user OR active guest. */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const guest = !user ? await readGuestSession() : null;
  if (!user && !guest) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });

  const actorId = user ? user.id : guest!.guestId;
  if (!checkRoomRateLimit(`msg:${actorId}`, 20, 60_000)) {
    return NextResponse.json({ error: 'Estás enviando mensajes muy rápido. Espera un momento.' }, { status: 429 });
  }

  let payload: { roomId?: string; body?: string };
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 });
  }

  const roomId = payload.roomId || '';
  if (!UUID_RE.test(roomId)) {
    return NextResponse.json({ error: 'Sala inválida.' }, { status: 400 });
  }

  const moderated = moderateRoomMessage(payload.body);
  if (!moderated.ok || !moderated.body) {
    return NextResponse.json({ error: moderated.error || 'Mensaje no permitido.' }, { status: 400 });
  }

  let artistName: string;
  let artistSlug: string | null = null;
  let avatarUrl: string | null = null;
  const db = user ? supabase : createAdminClient();

  if (user) {
    const identity = await resolveRoomIdentity(user);
    artistName = identity.artistName;
    artistSlug = identity.artistSlug;
    avatarUrl = identity.avatarUrl;
  } else {
    artistName = guest!.artistName;
    avatarUrl = guest!.avatarUrl || null;
    // Verify active guest membership before inserting via admin client
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: activeMember } = await (db as any)
      .from('rg_room_members')
      .select('id')
      .eq('room_id', roomId)
      .eq('user_id', actorId)
      .is('left_at', null)
      .maybeSingle();
    if (!activeMember) {
      return NextResponse.json(
        { error: 'No perteneces a esta sala activa o la sala expiró.' },
        { status: 403 }
      );
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (db as any)
    .from('rg_room_messages')
    .insert({
      room_id: roomId,
      user_id: actorId,
      artist_name: artistName,
      artist_slug: artistSlug,
      avatar_url: avatarUrl,
      message_type: 'text',
      body: moderated.body,
    })
    .select('*')
    .single();

  if (error) {
    console.error('[rg-rooms/messages] insert failed:', error.code, error.message);
    return NextResponse.json(
      { error: 'No perteneces a esta sala activa o la sala expiró.' },
      { status: 403 }
    );
  }

  return NextResponse.json({ ok: true, message: data }, { headers: { 'Cache-Control': 'no-store' } });
}

/** DELETE /api/rooms/messages?id=... — lets a user or guest remove their own message. */
export async function DELETE(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const guest = !user ? await readGuestSession() : null;
  if (!user && !guest) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });

  const id = req.nextUrl.searchParams.get('id') || '';
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Mensaje inválido.' }, { status: 400 });
  }

  const actorId = user ? user.id : guest!.guestId;
  const db = user ? supabase : createAdminClient();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (db as any)
    .from('rg_room_messages')
    .delete()
    .eq('id', id)
    .eq('user_id', actorId);

  if (error) {
    return NextResponse.json({ error: 'No se pudo eliminar el mensaje.' }, { status: 403 });
  }

  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
