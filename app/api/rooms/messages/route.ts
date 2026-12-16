import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { resolveRoomIdentity } from '@/lib/rooms/serverIdentity';
import { checkRoomRateLimit, moderateRoomMessage } from '@/lib/rooms/moderation';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** GET /api/rooms/messages?roomId=...&before=... — paginated message history (max 50). */
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });

  const roomId = req.nextUrl.searchParams.get('roomId') || '';
  const before = req.nextUrl.searchParams.get('before');
  if (!UUID_RE.test(roomId)) {
    return NextResponse.json({ error: 'Sala inválida.' }, { status: 400 });
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let query = (supabase as any)
    .from('rg_room_messages')
    .select('*')
    .eq('room_id', roomId)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
    .limit(50);

  if (before) {
    query = query.lt('created_at', before);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: 'No se pudieron cargar los mensajes.' }, { status: 403 });
  }

  const messages = Array.isArray(data) ? [...data].reverse() : [];
  return NextResponse.json({ messages }, { headers: { 'Cache-Control': 'no-store' } });
}

/** POST /api/rooms/messages — sends a moderated text message into the user's active room. */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });

  if (!checkRoomRateLimit(`msg:${user.id}`, 20, 60_000)) {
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

  const identity = await resolveRoomIdentity(user);

  // RLS enforces active membership & ownership (`user_id = auth.uid()` + `rg_is_active_room_member`)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from('rg_room_messages')
    .insert({
      room_id: roomId,
      user_id: user.id,
      artist_name: identity.artistName,
      artist_slug: identity.artistSlug,
      avatar_url: identity.avatarUrl,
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

/** DELETE /api/rooms/messages?id=... — lets a user remove their own message. */
export async function DELETE(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });

  const id = req.nextUrl.searchParams.get('id') || '';
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Mensaje inválido.' }, { status: 400 });
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any)
    .from('rg_room_messages')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id);

  if (error) {
    return NextResponse.json({ error: 'No se pudo eliminar el mensaje.' }, { status: 403 });
  }

  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
