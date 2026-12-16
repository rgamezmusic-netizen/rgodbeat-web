import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveRoomIdentity } from '@/lib/rooms/serverIdentity';
import { checkRoomRateLimit, moderateRoomMessage } from '@/lib/rooms/moderation';
import {
  FREE_SAVED_STICKER_LIMIT,
  MAX_VIP_ROOM_SIZE,
  VIP_SAVED_STICKER_LIMIT,
} from '@/lib/rooms/types';

export const dynamic = 'force-dynamic';

type UntypedClient = {
  rpc: (name: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message?: string } | null }>;
  from: (table: string) => {
    select: (cols: string) => {
      eq: (col: string, val: unknown) => {
        is: (col: string, val: unknown) => {
          maybeSingle: () => Promise<{ data: unknown; error: { message?: string } | null }>;
          order: (col: string, opts?: { ascending?: boolean }) => Promise<{ data: unknown; error: { message?: string } | null }>;
        };
        gt: (col: string, val: unknown) => {
          order: (col: string, opts?: { ascending?: boolean }) => {
            limit: (n: number) => Promise<{ data: unknown; error: { message?: string } | null }>;
          };
        };
        maybeSingle: () => Promise<{ data: unknown; error: { message?: string } | null }>;
      };
    };
  };
};

interface UserRoomStatsRow {
  rooms_created: number;
  rooms_joined: number;
  messages_sent: number;
  stickers_sent: number;
}

async function fetchUserStats(db: UntypedClient, userId: string): Promise<UserRoomStatsRow> {
  const { data } = await db
    .from('rg_room_user_stats')
    .select('rooms_created,rooms_joined,messages_sent,stickers_sent')
    .eq('user_id', userId)
    .maybeSingle();
  const row = data as Partial<UserRoomStatsRow> | null;
  return {
    rooms_created: Number(row?.rooms_created ?? 0),
    rooms_joined: Number(row?.rooms_joined ?? 0),
    messages_sent: Number(row?.messages_sent ?? 0),
    stickers_sent: Number(row?.stickers_sent ?? 0),
  };
}

/** GET /api/rooms/join — returns the user's currently active room (if any) + social stats. */
export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Inicia sesión para entrar a RG Rooms.' }, { status: 401 });
  }

  const db = supabase as unknown as UntypedClient;
  const [{ data: membership }, stats, identity] = await Promise.all([
    db
      .from('rg_room_members')
      .select('room_id')
      .eq('user_id', user.id)
      .is('left_at', null)
      .maybeSingle(),
    fetchUserStats(db, user.id),
    resolveRoomIdentity(user),
  ]);

  const entitlement = {
    isVip: identity.isVip,
    maxSavedStickers: identity.isVip ? VIP_SAVED_STICKER_LIMIT : FREE_SAVED_STICKER_LIMIT,
    canRenameRoom: identity.isVip,
    canCreateCustomSize: identity.isVip,
  };

  const roomId = (membership as { room_id?: string } | null)?.room_id;
  if (!roomId) {
    return NextResponse.json(
      { active: false, room: null, members: [], messages: [], stats, entitlement },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const [roomRes, membersRes, messagesRes] = await Promise.all([
    db.from('rg_rooms').select('*').eq('id', roomId).maybeSingle(),
    db.from('rg_room_members').select('id,user_id,artist_name,artist_slug,avatar_url,role,joined_at').eq('room_id', roomId).is('left_at', null).order('joined_at', { ascending: true }),
    db.from('rg_room_messages').select('*').eq('room_id', roomId).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(40),
  ]);

  if (!roomRes.data) {
    return NextResponse.json(
      { active: false, room: null, members: [], messages: [], stats, entitlement },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const messages = Array.isArray(messagesRes.data) ? [...messagesRes.data].reverse() : [];
  return NextResponse.json(
    {
      active: true,
      room: roomRes.data,
      members: Array.isArray(membersRes.data) ? membersRes.data : [],
      messages,
      stats,
      entitlement,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

/** POST /api/rooms/join — atomic matchmaking into RG Room 3 or RG Room 6. */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Inicia sesión para entrar a RG Rooms.' }, { status: 401 });
  }

  if (!checkRoomRateLimit(`join:${user.id}`, 12, 60_000)) {
    return NextResponse.json({ error: 'Espera unos segundos antes de cambiar de sala nuevamente.' }, { status: 429 });
  }

  let body: { roomSize?: number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 });
  }

  const identity = await resolveRoomIdentity(user);
  const rawSize = Number(body.roomSize);
  const isStandardSize = rawSize === 3 || rawSize === 6;
  const isVipCustomSize =
    identity.isVip &&
    Number.isInteger(rawSize) &&
    rawSize >= 2 &&
    rawSize <= MAX_VIP_ROOM_SIZE;

  if (!isStandardSize && !isVipCustomSize) {
    return NextResponse.json(
      {
        error: identity.isVip
          ? `Selecciona un tamaño de sala entre 2 y ${MAX_VIP_ROOM_SIZE}.`
          : 'Room 3 y Room 6 son gratis. Con VIP puedes crear salas personalizadas hasta 23 personas.',
      },
      { status: 400 }
    );
  }

  const roomSize = rawSize;
  const db = supabase as unknown as UntypedClient;
  const { data, error } = await db.rpc('rg_rooms_join_matchmaking', {
    p_room_size: roomSize,
    p_artist_name: identity.artistName,
    p_artist_slug: identity.artistSlug,
    p_avatar_url: identity.avatarUrl,
  });

  if (error || !data) {
    const rawMsg = error?.message || '';
    const missingSchema = /rg_rooms_join_matchmaking|does not exist|schema cache/i.test(rawMsg);
    return NextResponse.json(
      {
        error: missingSchema
          ? 'Falta aplicar la migración SQL de RG Rooms en Supabase (20261215000000_rg_rooms_mvp.sql).'
          : rawMsg || 'No se pudo asignar una sala en este momento.',
      },
      { status: missingSchema ? 503 : 500 }
    );
  }

  const payload = data as { reconnected?: boolean; room?: { id: string }; members?: unknown[] };
  const roomId = payload.room?.id;
  const [messages, stats] = await Promise.all([
    roomId
      ? db
          .from('rg_room_messages')
          .select('*')
          .eq('room_id', roomId)
          .gt('expires_at', new Date().toISOString())
          .order('created_at', { ascending: false })
          .limit(40)
          .then((msgRes) => (Array.isArray(msgRes.data) ? [...msgRes.data].reverse() : []))
      : Promise.resolve([] as unknown[]),
    fetchUserStats(db, user.id),
  ]);

  return NextResponse.json(
    {
      ok: true,
      reconnected: Boolean(payload.reconnected),
      room: payload.room,
      members: payload.members || [],
      messages,
      stats,
      entitlement: {
        isVip: identity.isVip,
        maxSavedStickers: identity.isVip ? VIP_SAVED_STICKER_LIMIT : FREE_SAVED_STICKER_LIMIT,
        canRenameRoom: identity.isVip,
        canCreateCustomSize: identity.isVip,
      },
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

/** PATCH /api/rooms/join — VIP Host can rename their active room (up to 32 chars). */
export async function PATCH(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });

  const identity = await resolveRoomIdentity(user);
  if (!identity.isVip) {
    return NextResponse.json(
      { error: 'Cambiar el nombre de la sala es una función VIP.' },
      { status: 403 }
    );
  }

  let body: { roomId?: string; customName?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 });
  }

  const roomId = typeof body.roomId === 'string' ? body.roomId : '';
  if (roomId.length < 32) {
    return NextResponse.json({ error: 'Sala inválida.' }, { status: 400 });
  }

  const rawName = typeof body.customName === 'string' ? body.customName.trim() : '';
  let cleanName: string | null = null;
  if (rawName.length > 0) {
    const moderated = moderateRoomMessage(rawName.slice(0, 32));
    if (!moderated.ok || !moderated.body) {
      return NextResponse.json({ error: moderated.error || 'Nombre no permitido.' }, { status: 400 });
    }
    cleanName = moderated.body.slice(0, 32);
  }

  // Verify user is an active member of this room
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: membership } = await (supabase as any)
    .from('rg_room_members')
    .select('id')
    .eq('room_id', roomId)
    .eq('user_id', user.id)
    .is('left_at', null)
    .maybeSingle();

  if (!membership) {
    return NextResponse.json({ error: 'No perteneces a esta sala activa.' }, { status: 403 });
  }

  const admin = createAdminClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: updated, error } = await (admin as any)
    .from('rg_rooms')
    .update({ custom_name: cleanName, last_activity_at: new Date().toISOString() })
    .eq('id', roomId)
    .select('*')
    .single();

  if (error || !updated) {
    return NextResponse.json({ error: 'No se pudo actualizar el nombre.' }, { status: 500 });
  }

  return NextResponse.json({ ok: true, room: updated }, { headers: { 'Cache-Control': 'no-store' } });
}
