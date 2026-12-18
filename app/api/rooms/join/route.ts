import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveRoomIdentity } from '@/lib/rooms/serverIdentity';
import { checkRoomRateLimit, moderateRoomMessage } from '@/lib/rooms/moderation';
import {
  buildGuestCookieOptions,
  createOrUpdateGuestSession,
  encodeGuestCookie,
  readGuestSession,
  sanitizeGuestName,
} from '@/lib/rooms/guestSession';
import {
  FREE_SAVED_STICKER_LIMIT,
  MAX_VIP_ROOM_SIZE,
  VIP_SAVED_STICKER_LIMIT,
} from '@/lib/rooms/types';
import { getLiveRoomsSummary, pruneStaleRoomMembers } from '@/lib/rooms/presenceGuard';
import { hashRoomPasscode, verifyRoomPasscode } from '@/lib/rooms/passcode';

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
  snake_wins: number;
  snake_points: number;
}

async function fetchUserStats(db: UntypedClient, userId: string): Promise<UserRoomStatsRow> {
  const { data } = await db
    .from('rg_room_user_stats')
    .select('rooms_created,rooms_joined,messages_sent,stickers_sent,snake_wins,snake_points')
    .eq('user_id', userId)
    .maybeSingle();
  const row = data as Partial<UserRoomStatsRow> | null;
  return {
    rooms_created: Number(row?.rooms_created ?? 0),
    rooms_joined: Number(row?.rooms_joined ?? 0),
    messages_sent: Number(row?.messages_sent ?? 0),
    stickers_sent: Number(row?.stickers_sent ?? 0),
    snake_wins: Number(row?.snake_wins ?? 0),
    snake_points: Number(row?.snake_points ?? 0),
  };
}

function sanitizeRoomForClient<T extends Record<string, unknown> | null | undefined>(room: T) {
  if (!room) return room;
  const copy = { ...room };
  const hasPasscode = Boolean(copy.passcode_hash);
  delete copy.passcode_hash;
  return { ...copy, has_passcode: hasPasscode };
}

async function fetchActiveRooms() {
  const admin = createAdminClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const res = await (admin as any)
    .from('rg_rooms')
    .select('id,room_number,room_size,custom_name,current_count,status,passcode_hash')
    .in('status', ['open', 'full'])
    .gt('current_count', 0)
    .gt('expires_at', new Date().toISOString())
    .order('current_count', { ascending: false })
    .order('last_activity_at', { ascending: false })
    .limit(12);

  if (!res.error && Array.isArray(res.data)) {
    return res.data.map((r: Record<string, unknown>) => sanitizeRoomForClient(r));
  }

  // Graceful fallback if passcode_hash migration hasn't been run yet
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fallback = await (admin as any)
    .from('rg_rooms')
    .select('id,room_number,room_size,custom_name,current_count,status')
    .in('status', ['open', 'full'])
    .gt('current_count', 0)
    .gt('expires_at', new Date().toISOString())
    .order('current_count', { ascending: false })
    .order('last_activity_at', { ascending: false })
    .limit(12);
  return Array.isArray(fallback.data) ? fallback.data : [];
}

/** GET /api/rooms/join — returns active room for registered user OR signed guest cookie + live channels list.
 *  Pass ?summary=1 for lightweight Navbar live user count (no auth required). */
export async function GET(req: NextRequest) {
  if (req.nextUrl.searchParams.get('summary') === '1') {
    const summary = await getLiveRoomsSummary();
    return NextResponse.json(summary, {
      headers: { 'Cache-Control': 'public, s-maxage=15, stale-while-revalidate=30' },
    });
  }

  await pruneStaleRoomMembers();

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const guest = !user ? await readGuestSession() : null;
  if (!user && !guest) {
    const activeRooms = await fetchActiveRooms();
    return NextResponse.json(
      {
        active: false,
        isGuest: true,
        actorId: '',
        room: null,
        members: [],
        messages: [],
        activeRooms,
        stats: null,
        entitlement: {
          isVip: false,
          maxSavedStickers: FREE_SAVED_STICKER_LIMIT,
          canRenameRoom: false,
          canCreateCustomSize: false,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const actorId = user ? user.id : guest!.guestId;
  const db = (user ? supabase : createAdminClient()) as unknown as UntypedClient;

  const [{ data: membership }, stats, identity, activeRooms] = await Promise.all([
    db
      .from('rg_room_members')
      .select('room_id')
      .eq('user_id', actorId)
      .is('left_at', null)
      .maybeSingle(),
    user ? fetchUserStats(db, user.id) : Promise.resolve(null),
    user ? resolveRoomIdentity(user) : Promise.resolve(null),
    fetchActiveRooms(),
  ]);

  const isVip = Boolean(identity?.isVip);
  const entitlement = {
    isVip,
    maxSavedStickers: isVip ? VIP_SAVED_STICKER_LIMIT : FREE_SAVED_STICKER_LIMIT,
    canRenameRoom: isVip,
    canCreateCustomSize: isVip,
  };

  const roomId = (membership as { room_id?: string } | null)?.room_id;
  if (!roomId) {
    return NextResponse.json(
      {
        active: false,
        isGuest: !user,
        actorId,
        artistName: identity?.artistName || guest?.artistName || '',
        room: null,
        members: [],
        messages: [],
        activeRooms,
        stats,
        entitlement,
      },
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
      {
        active: false,
        isGuest: !user,
        actorId,
        artistName: identity?.artistName || guest?.artistName || '',
        room: null,
        members: [],
        messages: [],
        activeRooms,
        stats,
        entitlement,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const messages = Array.isArray(messagesRes.data) ? [...messagesRes.data].reverse() : [];
  return NextResponse.json(
    {
      active: true,
      isGuest: !user,
      actorId,
      artistName: identity?.artistName || guest?.artistName || '',
      room: sanitizeRoomForClient(roomRes.data as Record<string, unknown>),
      members: Array.isArray(membersRes.data) ? membersRes.data : [],
      messages,
      activeRooms,
      stats,
      entitlement,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

/** POST /api/rooms/join — atomic matchmaking for registered users AND frictionless name-only guests. */
export async function POST(req: NextRequest) {
  await pruneStaleRoomMembers();

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  let body: {
    roomSize?: number;
    guestName?: string;
    guestAvatar?: string;
    mode?: 'create' | 'random' | 'direct';
    roomId?: string;
    passcode?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 });
  }

  let actorId: string;
  let artistName: string;
  let artistSlug: string | null = null;
  let avatarUrl: string | null = null;
  let isVip = false;
  let guestCookieValue: string | null = null;

  if (user) {
    const identity = await resolveRoomIdentity(user);
    actorId = user.id;
    artistName = identity.artistName;
    artistSlug = identity.artistSlug;
    avatarUrl = identity.avatarUrl;
    isVip = identity.isVip;
  } else {
    const cleanName = sanitizeGuestName(body.guestName);
    if (cleanName.length < 2) {
      return NextResponse.json(
        { error: 'Escribe tu nombre o alias (mínimo 2 letras) para entrar.' },
        { status: 400 }
      );
    }
    const moderatedName = moderateRoomMessage(cleanName);
    if (!moderatedName.ok || !moderatedName.body) {
      return NextResponse.json(
        { error: moderatedName.error || 'Ese nombre no está permitido.' },
        { status: 400 }
      );
    }
    const guest = await createOrUpdateGuestSession(moderatedName.body.slice(0, 32), body.guestAvatar);
    actorId = guest.guestId;
    artistName = guest.artistName;
    avatarUrl = guest.avatarUrl || null;
    guestCookieValue = encodeGuestCookie(guest);
  }

  if (!checkRoomRateLimit(`join:${actorId}`, 12, 60_000)) {
    return NextResponse.json(
      { error: 'Espera unos segundos antes de cambiar de sala nuevamente.' },
      { status: 429 }
    );
  }

  const mode = body.mode === 'random' ? 'random' : body.mode === 'direct' ? 'direct' : 'create';
  const db = (user ? supabase : createAdminClient()) as unknown as UntypedClient;
  let data: unknown = null;
  let error: { message?: string } | null = null;

  if (mode === 'random' || mode === 'direct') {
    const targetId = mode === 'direct' && typeof body.roomId === 'string' && body.roomId.length >= 32
      ? body.roomId
      : null;

    // Verify optional room passcode when joining a locked room directly
    if (mode === 'direct' && targetId) {
      const admin = createAdminClient();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: lockRow } = await (admin as any)
        .from('rg_rooms')
        .select('passcode_hash')
        .eq('id', targetId)
        .maybeSingle();
      const storedHash = (lockRow as { passcode_hash?: string | null } | null)?.passcode_hash;
      if (storedHash) {
        const provided = typeof body.passcode === 'string' ? body.passcode : '';
        if (!provided || !verifyRoomPasscode(provided, storedHash)) {
          return NextResponse.json(
            { error: provided ? 'Clave incorrecta.' : 'Esta sala requiere clave.', requiresPasscode: true },
            { status: 403 }
          );
        }
      }
    }

    const rpcArgs: Record<string, unknown> = {
      p_room_id: targetId,
      p_artist_name: artistName,
      p_artist_slug: artistSlug,
      p_avatar_url: avatarUrl,
    };
    if (!user) rpcArgs.p_actor_id = actorId;
    const res = await db.rpc('rg_rooms_join_existing', rpcArgs);
    data = res.data;
    error = res.error;

    if (!error && data && (data as { found?: boolean }).found === false) {
      return NextResponse.json(
        {
          error:
            mode === 'direct'
              ? 'Esta sala ya se llenó o cerró. Prueba otra o abre una nueva.'
              : 'No hay salas abiertas con espacio ahora. ¡Abre la primera arriba!',
        },
        { status: 404 }
      );
    }
  } else {
    const rawSize = Number(body.roomSize);
    const isStandardSize = rawSize === 3 || rawSize === 6;
    const isVipCustomSize =
      isVip &&
      Number.isInteger(rawSize) &&
      rawSize >= 2 &&
      rawSize <= MAX_VIP_ROOM_SIZE;

    if (!isStandardSize && !isVipCustomSize) {
      return NextResponse.json(
        {
          error: isVip
            ? `Selecciona un tamaño de sala entre 2 y ${MAX_VIP_ROOM_SIZE}.`
            : 'Room 3 y Room 6 son gratis. Con VIP puedes crear salas personalizadas hasta 23 personas.',
        },
        { status: 400 }
      );
    }

    const rawPasscode = typeof body.passcode === 'string' ? body.passcode.trim() : '';
    if (rawPasscode.length > 0 && (rawPasscode.length < 4 || rawPasscode.length > 24)) {
      return NextResponse.json(
        { error: 'La clave debe tener entre 4 y 24 caracteres.' },
        { status: 400 }
      );
    }

    if (rawPasscode.length >= 4) {
      // Create a dedicated password-protected private room (never merged with public matchmaking)
      const admin = createAdminClient();
      const hashed = hashRoomPasscode(rawPasscode);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: createdRoom, error: createErr } = await (admin as any)
        .from('rg_rooms')
        .insert({
          room_size: rawSize,
          status: 'open',
          current_count: 0,
          created_by: user ? user.id : null,
          creator_name: artistName,
          passcode_hash: hashed,
          expires_at: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
        })
        .select('id')
        .single();

      if (createErr || !createdRoom?.id) {
        const missingCol = /passcode_hash|column/i.test(createErr?.message || '');
        return NextResponse.json(
          {
            error: missingCol
              ? 'Ejecuta el SQL actualizado (20261215000000_rg_rooms_mvp.sql) en Supabase para activar salas con clave.'
              : 'No se pudo crear la sala privada.',
          },
          { status: missingCol ? 503 : 500 }
        );
      }

      const rpcArgs: Record<string, unknown> = {
        p_room_id: createdRoom.id,
        p_artist_name: artistName,
        p_artist_slug: artistSlug,
        p_avatar_url: avatarUrl,
      };
      if (!user) rpcArgs.p_actor_id = actorId;
      const res = await db.rpc('rg_rooms_join_existing', rpcArgs);
      data = res.data;
      error = res.error;
    } else {
      const rpcArgs: Record<string, unknown> = {
        p_room_size: rawSize,
        p_artist_name: artistName,
        p_artist_slug: artistSlug,
        p_avatar_url: avatarUrl,
      };
      if (!user) rpcArgs.p_actor_id = actorId;
      const res = await db.rpc('rg_rooms_join_matchmaking', rpcArgs);
      data = res.data;
      error = res.error;
    }
  }

  if (error || !data) {
    const rawMsg = error?.message || '';
    const missingSchema = /rg_rooms_join_|does not exist|schema cache/i.test(rawMsg);
    return NextResponse.json(
      {
        error: missingSchema
          ? 'Falta actualizar la migración SQL de RG Rooms en Supabase (20261215000000_rg_rooms_mvp.sql).'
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
    user ? fetchUserStats(db, user.id) : Promise.resolve(null),
  ]);

  const response = NextResponse.json(
    {
      ok: true,
      isGuest: !user,
      actorId,
      artistName,
      reconnected: Boolean(payload.reconnected),
      room: sanitizeRoomForClient(payload.room as Record<string, unknown>),
      members: payload.members || [],
      messages,
      stats,
      entitlement: {
        isVip,
        maxSavedStickers: isVip ? VIP_SAVED_STICKER_LIMIT : FREE_SAVED_STICKER_LIMIT,
        canRenameRoom: isVip,
        canCreateCustomSize: isVip,
      },
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );

  if (guestCookieValue) {
    response.cookies.set({
      ...buildGuestCookieOptions(),
      value: guestCookieValue,
    });
  }

  return response;
}

/** PATCH /api/rooms/join — Host controls: rename (VIP), kick inactive member, or resize room capacity live. */
export async function PATCH(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const guest = !user ? await readGuestSession() : null;
  if (!user && !guest) {
    return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });
  }

  let body: {
    action?: 'rename' | 'kick' | 'resize';
    roomId?: string;
    customName?: string;
    targetUserId?: string;
    roomSize?: number;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 });
  }

  const roomId = typeof body.roomId === 'string' ? body.roomId : '';
  if (roomId.length < 32) {
    return NextResponse.json({ error: 'Sala inválida.' }, { status: 400 });
  }

  const actorId = user ? user.id : guest!.guestId;
  const identity = user ? await resolveRoomIdentity(user) : null;
  const isVip = Boolean(identity?.isVip);
  const admin = createAdminClient();

  // Verify caller is an active member of this room
  const [{ data: roomRow }, { data: activeMembers }] = await Promise.all([
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (admin as any)
      .from('rg_rooms')
      .select('*')
      .eq('id', roomId)
      .maybeSingle(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (admin as any)
      .from('rg_room_members')
      .select('id,user_id,artist_name,artist_slug,avatar_url,role,joined_at')
      .eq('room_id', roomId)
      .is('left_at', null)
      .order('joined_at', { ascending: true }),
  ]);

  const membersList = Array.isArray(activeMembers) ? activeMembers : [];
  const callerMember = membersList.find((m: { user_id: string }) => m.user_id === actorId);
  if (!roomRow || !callerMember) {
    return NextResponse.json({ error: 'No perteneces a esta sala activa.' }, { status: 403 });
  }

  const action = body.action || 'rename';
  const isRoomCreatorOrFirst =
    (roomRow.created_by && roomRow.created_by === actorId) ||
    membersList[0]?.user_id === actorId;

  // ==================== ACTION: KICK MEMBER ====================
  if (action === 'kick') {
    const targetUserId = typeof body.targetUserId === 'string' ? body.targetUserId : '';
    if (!targetUserId || targetUserId === actorId) {
      return NextResponse.json({ error: 'Usuario inválido.' }, { status: 400 });
    }
    if (!isRoomCreatorOrFirst && !isVip) {
      return NextResponse.json({ error: 'Solo el anfitrión puede sacar miembros.' }, { status: 403 });
    }

    const nowIso = new Date().toISOString();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (admin as any)
      .from('rg_room_members')
      .update({ left_at: nowIso })
      .eq('room_id', roomId)
      .eq('user_id', targetUserId)
      .is('left_at', null);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: remainingMembers } = await (admin as any)
      .from('rg_room_members')
      .select('id,user_id,artist_name,artist_slug,avatar_url,role,joined_at')
      .eq('room_id', roomId)
      .is('left_at', null)
      .order('joined_at', { ascending: true });

    const nextMembers = Array.isArray(remainingMembers) ? remainingMembers : [];
    const nextCount = nextMembers.length;
    const nextStatus =
      nextCount === 0 ? 'closed' : nextCount >= Number(roomRow.room_size) ? 'full' : 'open';

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: updatedRoom } = await (admin as any)
      .from('rg_rooms')
      .update({ current_count: nextCount, status: nextStatus, last_activity_at: nowIso })
      .eq('id', roomId)
      .select('*')
      .single();

    return NextResponse.json(
      { ok: true, room: sanitizeRoomForClient(updatedRoom), members: nextMembers },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  // ==================== ACTION: RESIZE ROOM CAPACITY LIVE ====================
  if (action === 'resize') {
    const maxAllowed = isVip ? MAX_VIP_ROOM_SIZE : 6;
    const requestedSize = Number(body.roomSize);
    const minAllowed = Math.max(2, membersList.length);
    if (!Number.isInteger(requestedSize) || requestedSize < minAllowed || requestedSize > maxAllowed) {
      return NextResponse.json(
        {
          error: isVip
            ? `Capacidad permitida: entre ${minAllowed} y ${MAX_VIP_ROOM_SIZE}.`
            : `Gratis hasta 6 personas (con VIP hasta ${MAX_VIP_ROOM_SIZE}).`,
        },
        { status: 400 }
      );
    }

    const nextStatus = membersList.length >= requestedSize ? 'full' : 'open';
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: updatedRoom, error: resizeErr } = await (admin as any)
      .from('rg_rooms')
      .update({
        room_size: requestedSize,
        status: nextStatus,
        last_activity_at: new Date().toISOString(),
      })
      .eq('id', roomId)
      .select('*')
      .single();

    if (resizeErr || !updatedRoom) {
      return NextResponse.json({ error: 'No se pudo cambiar la capacidad.' }, { status: 500 });
    }

    return NextResponse.json(
      { ok: true, room: sanitizeRoomForClient(updatedRoom) },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  // ==================== ACTION: RENAME ROOM (VIP) ====================
  if (!user || !isVip) {
    return NextResponse.json(
      { error: 'Cambiar el nombre de la sala es una función VIP.' },
      { status: 403 }
    );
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

  return NextResponse.json(
    { ok: true, room: sanitizeRoomForClient(updated) },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

/** PUT /api/rooms/join — lightweight 45s presence heartbeat so active users stay online while ghosts get pruned after 3m. */
export async function PUT(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const guest = !user ? await readGuestSession() : null;
  if (!user && !guest) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  let roomId: string | null = null;
  try {
    const body = (await req.json()) as { roomId?: string };
    if (typeof body?.roomId === 'string' && body.roomId.length >= 32) {
      roomId = body.roomId;
    }
  } catch {
    // optional body
  }

  const actorId = user ? user.id : guest!.guestId;
  const admin = createAdminClient();
  const nowIso = new Date().toISOString();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let query = (admin as any)
    .from('rg_room_members')
    .update({ last_seen_at: nowIso })
    .eq('user_id', actorId)
    .is('left_at', null);

  if (roomId) {
    query = query.eq('room_id', roomId);
  }
  await query;

  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
