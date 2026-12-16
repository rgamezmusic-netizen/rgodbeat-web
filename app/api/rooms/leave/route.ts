import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { readGuestSession } from '@/lib/rooms/guestSession';
import { deleteFromR2, R2_PUBLIC_BUCKET_NAME } from '@/lib/storage/r2';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const guest = !user ? await readGuestSession() : null;

  if (!user && !guest) {
    return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });
  }

  let roomId: string | null = null;
  try {
    const body = (await req.json()) as { roomId?: string };
    if (typeof body?.roomId === 'string' && body.roomId.length >= 32) {
      roomId = body.roomId;
    }
  } catch {
    // Allow leaving active room without body
  }

  const db = user ? supabase : createAdminClient();
  const rpcArgs: Record<string, unknown> = { p_room_id: roomId };
  if (!user && guest) {
    rpcArgs.p_actor_id = guest.guestId;
  }

  const { data, error } = await (
    db as unknown as {
      rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message?: string } | null }>;
    }
  ).rpc('rg_rooms_leave', rpcArgs);

  if (error) {
    return NextResponse.json({ error: error.message || 'No se pudo salir de la sala.' }, { status: 500 });
  }

  // If the last member left and closed the room, immediately purge any temporary room sticker files
  const result = (data || {}) as {
    remaining?: number;
    closedStickerObjects?: Array<{ storage_provider?: string; storage_key?: string }>;
  };
  const closedObjects = Array.isArray(result.closedStickerObjects)
    ? result.closedStickerObjects
    : [];

  if (result.remaining === 0 && closedObjects.length > 0) {
    const supabaseKeys: string[] = [];
    for (const obj of closedObjects) {
      if (!obj?.storage_key) continue;
      if (obj.storage_provider === 'r2_public') {
        await deleteFromR2(obj.storage_key, R2_PUBLIC_BUCKET_NAME);
      } else {
        supabaseKeys.push(obj.storage_key);
      }
    }
    if (supabaseKeys.length > 0) {
      const admin = createAdminClient();
      await admin.storage.from('rgodbeat-public').remove(supabaseKeys);
    }
  }

  return NextResponse.json({ ok: true, result: data }, { headers: { 'Cache-Control': 'no-store' } });
}
