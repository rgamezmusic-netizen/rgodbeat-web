import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { checkRoomRateLimit } from '@/lib/rooms/moderation';

export const dynamic = 'force-dynamic';

/**
 * POST /api/rooms/snake
 * Records a completed RG Snake round's points & trophy win into the user's unified account stats
 * (`rg_room_user_stats`), called once per finished match (zero DB writes during gameplay).
 */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ ok: false, guest: true }, { status: 200 });
  }

  if (!checkRoomRateLimit(`snake-match:${user.id}`, 8, 60_000)) {
    return NextResponse.json({ error: 'Espera un momento.' }, { status: 429 });
  }

  let body: { points?: number; won?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 });
  }

  const points = Math.max(0, Math.min(100, Math.floor(Number(body.points || 0))));
  const won = Boolean(body.won);

  const { data, error } = await (
    supabase as unknown as {
      rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message?: string } | null }>;
    }
  ).rpc('rg_rooms_record_snake_match', {
    p_points: points,
    p_won: won,
  });

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 200 });
  }

  return NextResponse.json({ ok: true, stats: data }, { headers: { 'Cache-Control': 'no-store' } });
}
