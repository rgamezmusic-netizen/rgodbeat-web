import React from 'react';
import { createAdminClient } from '@/lib/supabase/admin';
import type { RgRoomMessage } from '@/lib/rooms/types';
import { RgRoomOverlayClient } from '@/components/rooms/RgRoomOverlayClient';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface OverlayPageProps {
  params: Promise<{ roomId: string }>;
}

export default async function RoomObsOverlayPage({ params }: OverlayPageProps) {
  const { roomId } = await params;
  if (!UUID_RE.test(roomId)) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-transparent text-xs font-mono text-white/70">
        Sala inválida
      </div>
    );
  }

  let roomLabel = 'RG ROOM';
  let initialMessages: RgRoomMessage[] = [];

  try {
    const admin = createAdminClient();
    const [roomRes, msgRes] = await Promise.all([
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (admin as any)
        .from('rg_rooms')
        .select('room_number,custom_name')
        .eq('id', roomId)
        .maybeSingle(),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (admin as any)
        .from('rg_room_messages')
        .select('*')
        .eq('room_id', roomId)
        .neq('message_type', 'system')
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false })
        .limit(10),
    ]);

    if (roomRes.data) {
      roomLabel =
        roomRes.data.custom_name ||
        (roomRes.data.room_number ? `RG ROOM #${roomRes.data.room_number}` : 'RG ROOM');
    }
    if (Array.isArray(msgRes.data)) {
      initialMessages = [...msgRes.data].reverse();
    }
  } catch {
    // Still mount the live broadcast overlay cleanly
  }

  return (
    <RgRoomOverlayClient
      roomId={roomId}
      initialRoomLabel={roomLabel}
      initialMessages={initialMessages}
    />
  );
}
