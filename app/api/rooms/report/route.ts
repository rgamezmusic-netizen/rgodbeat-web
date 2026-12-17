import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveRoomIdentity } from '@/lib/rooms/serverIdentity';
import { readGuestSession } from '@/lib/rooms/guestSession';
import { checkRoomRateLimit } from '@/lib/rooms/moderation';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VALID_REASONS = new Set(['acoso', 'contenido_inapropiado', 'spam', 'menor_o_seguridad']);

/**
 * POST /api/rooms/report
 * Captures an immutable evidence snapshot of a reported message or sticker in `rg_room_reports`.
 * If 2+ distinct participants report the same message, it is automatically deleted from the live room.
 */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const guest = !user ? await readGuestSession() : null;
  if (!user && !guest) {
    return NextResponse.json({ error: 'Debes estar en la sala para reportar.' }, { status: 401 });
  }

  const reporterId = user ? user.id : guest!.guestId;
  if (!checkRoomRateLimit(`report:${reporterId}`, 10, 60_000)) {
    return NextResponse.json({ error: 'Espera un momento antes de enviar otro reporte.' }, { status: 429 });
  }

  let body: { roomId?: string; messageId?: string; reason?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 });
  }

  const roomId = typeof body.roomId === 'string' ? body.roomId : '';
  const messageId = typeof body.messageId === 'string' ? body.messageId : '';
  const reason = typeof body.reason === 'string' && VALID_REASONS.has(body.reason) ? body.reason : 'acoso';

  if (!UUID_RE.test(roomId) || !UUID_RE.test(messageId)) {
    return NextResponse.json({ error: 'Mensaje inválido.' }, { status: 400 });
  }

  const admin = createAdminClient();
  // Verify reporter is an active member of the room
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: member } = await (admin as any)
    .from('rg_room_members')
    .select('id')
    .eq('room_id', roomId)
    .eq('user_id', reporterId)
    .is('left_at', null)
    .maybeSingle();

  if (!member) {
    return NextResponse.json({ error: 'No perteneces a esta sala.' }, { status: 403 });
  }

  // Fetch exact message snapshot from DB (server-authoritative evidence)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: msg } = await (admin as any)
    .from('rg_room_messages')
    .select('id,room_id,user_id,artist_name,message_type,body,sticker_url')
    .eq('id', messageId)
    .eq('room_id', roomId)
    .maybeSingle();

  if (!msg) {
    return NextResponse.json({ ok: true, autoRemoved: false, alreadyGone: true });
  }

  const reporterName = user
    ? (await resolveRoomIdentity(user)).artistName
    : guest!.artistName;

  // Insert report (upsert on unique message_id + reporter_user_id prevents duplicate spam)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (admin as any)
    .from('rg_room_reports')
    .upsert(
      {
        room_id: roomId,
        message_id: msg.id,
        reported_user_id: msg.user_id,
        reported_artist_name: msg.artist_name,
        reporter_user_id: reporterId,
        reporter_name: reporterName,
        reason,
        snapshot_type: msg.message_type,
        snapshot_body: msg.body || null,
        snapshot_sticker_url: msg.sticker_url || null,
      },
      { onConflict: 'message_id,reporter_user_id' }
    );

  // Count distinct reports on this message; auto-remove live at 2+ reports
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { count } = await (admin as any)
    .from('rg_room_reports')
    .select('id', { count: 'exact', head: true })
    .eq('message_id', msg.id);

  let autoRemoved = false;
  if ((count ?? 0) >= 2) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (admin as any).from('rg_room_messages').delete().eq('id', msg.id);
    autoRemoved = true;
  }

  return NextResponse.json(
    { ok: true, autoRemoved },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
