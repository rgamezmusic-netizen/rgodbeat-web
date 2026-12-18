import { createAdminClient } from '@/lib/supabase/admin';
import { deleteFromR2, R2_PUBLIC_BUCKET_NAME } from '@/lib/storage/r2';

// Members who stop sending heartbeats (closed browser/phone away) are evicted after 10 minutes.
// Active users send a lightweight heartbeat every 45s while the room tab is open.
export const STALE_MEMBER_MS = 10 * 60 * 1000;

let lastPruneMs = 0;

/**
 * Automatically evicts stale "ghost" members who closed their browser/phone without clicking Salir.
 * - Throttled to at most once every 15s per serverless instance to keep DB load near zero.
 * - Recalculates exact `current_count` & `status` for affected rooms.
 * - Closes empty rooms and wipes their ephemeral messages immediately.
 */
export async function pruneStaleRoomMembers(force = false): Promise<number> {
  const now = Date.now();
  if (!force && now - lastPruneMs < 15_000) return 0;
  lastPruneMs = now;

  const admin = createAdminClient();
  const cutoffIso = new Date(now - STALE_MEMBER_MS).toISOString();
  const nowIso = new Date(now).toISOString();

  // 1. Find stale memberships that stopped heartbeating
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: staleRows, error } = await (admin as any)
    .from('rg_room_members')
    .select('id,room_id')
    .is('left_at', null)
    .lt('last_seen_at', cutoffIso)
    .limit(200);

  if (error || !Array.isArray(staleRows) || staleRows.length === 0) {
    return 0;
  }

  const staleIds = staleRows.map((r: { id: string }) => r.id);
  const affectedRoomIds = Array.from(
    new Set(staleRows.map((r: { room_id: string }) => r.room_id))
  );

  // 2. Mark all stale members as left
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (admin as any)
    .from('rg_room_members')
    .update({ left_at: nowIso })
    .in('id', staleIds)
    .is('left_at', null);

  // 3. Recalculate real occupancy for every affected room
  for (const roomId of affectedRoomIds) {
    const [{ count }, { data: roomRow }] = await Promise.all([
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (admin as any)
        .from('rg_room_members')
        .select('id', { count: 'exact', head: true })
        .eq('room_id', roomId)
        .is('left_at', null),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (admin as any)
        .from('rg_rooms')
        .select('room_size,expires_at')
        .eq('id', roomId)
        .maybeSingle(),
    ]);

    const activeCount = Math.max(0, Number(count ?? 0));
    const roomSize = Number(roomRow?.room_size ?? 6);
    const expired = roomRow?.expires_at ? Date.parse(roomRow.expires_at) <= now : false;
    const nextStatus = expired
      ? 'expired'
      : activeCount === 0
      ? 'closed'
      : activeCount >= roomSize
      ? 'full'
      : 'open';

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (admin as any)
      .from('rg_rooms')
      .update({
        current_count: activeCount,
        status: nextStatus,
        last_activity_at: nowIso,
      })
      .eq('id', roomId);

    // Wipe ephemeral chat messages & temporary room stickers immediately when a room empties out
    if (activeCount === 0) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: tempStickers } = await (admin as any)
        .from('rg_room_stickers')
        .select('storage_provider,storage_key')
        .eq('room_id', roomId);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (admin as any).from('rg_room_messages').delete().eq('room_id', roomId);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (admin as any).from('rg_room_stickers').delete().eq('room_id', roomId);

      if (Array.isArray(tempStickers) && tempStickers.length > 0) {
        const supabaseKeys: string[] = [];
        for (const st of tempStickers as Array<{ storage_provider?: string; storage_key?: string }>) {
          if (!st?.storage_key) continue;
          if (st.storage_provider === 'r2_public') {
            await deleteFromR2(st.storage_key, R2_PUBLIC_BUCKET_NAME);
          } else {
            supabaseKeys.push(st.storage_key);
          }
        }
        if (supabaseKeys.length > 0) {
          await admin.storage.from('rgodbeat-public').remove(supabaseKeys);
        }
      }
    }
  }

  return staleIds.length;
}

/**
 * Returns real-time active user & room counts across La Plaza (after pruning ghosts).
 */
export async function getLiveRoomsSummary(): Promise<{
  activeUsers: number;
  activeRooms: number;
}> {
  await pruneStaleRoomMembers();
  const admin = createAdminClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (admin as any)
    .from('rg_rooms')
    .select('current_count')
    .in('status', ['open', 'full'])
    .gt('current_count', 0)
    .gt('expires_at', new Date().toISOString())
    .limit(50);

  const rows = Array.isArray(data) ? data : [];
  let activeUsers = 0;
  for (const r of rows) {
    activeUsers += Math.max(0, Number((r as { current_count?: number }).current_count ?? 0));
  }
  return { activeUsers, activeRooms: rows.length };
}
