import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { createPhase2AdminClient } from '@/lib/rg/phase2/database';
import { checkRoomRateLimit } from '@/lib/rooms/moderation';

export const dynamic = 'force-dynamic';

const MAX_BEAT_RG_PER_MATCH = 3;
const DAILY_BEAT_RG_CAP = 15;

/**
 * POST /api/rooms/snake
 * Records a completed RG Snake round's points & trophy win into the user's unified account stats
 * (`rg_room_user_stats`), and silently credits RG Wallet coins for official web beat figures
 * grabbed during the match (authenticated accounts only, idempotent per match, daily capped).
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

  let body: { points?: number; won?: boolean; matchId?: string; beatPickups?: number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 });
  }

  const points = Math.max(0, Math.min(250, Math.floor(Number(body.points || 0))));
  const won = Boolean(body.won);
  const rawMatchId = typeof body.matchId === 'string' ? body.matchId.trim().slice(0, 64) : '';
  const beatPickups = Math.max(
    0,
    Math.min(MAX_BEAT_RG_PER_MATCH, Math.floor(Number(body.beatPickups || 0)))
  );

  const { data, error } = await (
    supabase as unknown as {
      rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message?: string } | null }>;
    }
  ).rpc('rg_rooms_record_snake_match', {
    p_points: points,
    p_won: won,
  });

  // Silent RG Wallet credit for official beat figures grabbed (1 RG per beat figure, capped per match & 24h)
  if (beatPickups > 0 && rawMatchId && points >= beatPickups * 5) {
    try {
      const admin = createPhase2AdminClient() as unknown as SupabaseClient;
      const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data: recentRows } = await admin
        .from('rg_coin_ledger')
        .select('amount')
        .eq('user_id', user.id)
        .eq('source_type', 'rg_snake_beat')
        .gte('created_at', sinceIso);

      const earnedToday = (recentRows || []).reduce(
        (acc, row) => acc + Math.max(0, Number((row as { amount?: number }).amount || 0)),
        0
      );
      const creditRg = Math.min(beatPickups, Math.max(0, DAILY_BEAT_RG_CAP - earnedToday));

      if (creditRg > 0) {
        await admin.from('rg_coin_ledger').insert({
          user_id: user.id,
          amount: creditRg,
          origin_type: 'EARNED_RG',
          reason: `RG Beat · +${creditRg} RG`,
          source_type: 'rg_snake_beat',
          source_id: rawMatchId,
          idempotency_key: `rg-snake-beat:${user.id}:${rawMatchId}`,
          metadata: { match_id: rawMatchId, beat_pickups: beatPickups },
        });
      }
    } catch {
      // Never block or surface internal wallet ledger errors in gameplay
    }
  }

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 200 });
  }

  return NextResponse.json({ ok: true, stats: data }, { headers: { 'Cache-Control': 'no-store' } });
}
