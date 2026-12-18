-- ============================================================================
-- RG ROOMS MVP (Inside The Park) — Atomic Matchmaking, Realtime Chat,
-- Temporary RG Stickers, Strict RLS, and 48-Hour Expiration Cleanup.
-- ============================================================================

-- 1. Temporary Social Rooms (Room 3 & Room 6 independent pools, no global room cap)
CREATE SEQUENCE IF NOT EXISTS public.rg_rooms_number_seq START WITH 1 INCREMENT BY 1;

CREATE TABLE IF NOT EXISTS public.rg_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_number integer NOT NULL DEFAULT nextval('public.rg_rooms_number_seq'),
  room_size smallint NOT NULL CHECK (room_size BETWEEN 2 AND 23),
  custom_name text CHECK (custom_name IS NULL OR char_length(custom_name) BETWEEN 1 AND 32),
  passcode_hash text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'full', 'closed', 'expired')),
  current_count integer NOT NULL DEFAULT 0 CHECK (current_count >= 0 AND current_count <= room_size),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  creator_name text,
  -- Future voice transport extension points (unused in MVP, provider-agnostic)
  voice_transport text,
  voice_room_ref text,
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '48 hours'),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Idempotent upgrade for existing rg_rooms tables
ALTER TABLE public.rg_rooms ADD COLUMN IF NOT EXISTS room_number integer;
ALTER TABLE public.rg_rooms ADD COLUMN IF NOT EXISTS custom_name text;
ALTER TABLE public.rg_rooms ADD COLUMN IF NOT EXISTS passcode_hash text;
ALTER TABLE public.rg_rooms ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.rg_rooms ADD COLUMN IF NOT EXISTS creator_name text;
ALTER TABLE public.rg_rooms DROP CONSTRAINT IF EXISTS rg_rooms_room_size_check;
ALTER TABLE public.rg_rooms ADD CONSTRAINT rg_rooms_room_size_check CHECK (room_size BETWEEN 2 AND 23);
ALTER TABLE public.rg_rooms DROP CONSTRAINT IF EXISTS rg_rooms_custom_name_check;
ALTER TABLE public.rg_rooms ADD CONSTRAINT rg_rooms_custom_name_check CHECK (custom_name IS NULL OR char_length(custom_name) BETWEEN 1 AND 32);
UPDATE public.rg_rooms
SET room_number = nextval('public.rg_rooms_number_seq')
WHERE room_number IS NULL;
ALTER TABLE public.rg_rooms ALTER COLUMN room_number SET DEFAULT nextval('public.rg_rooms_number_seq');
ALTER TABLE public.rg_rooms ALTER COLUMN room_number SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_rg_rooms_room_number
  ON public.rg_rooms (room_number);

-- 1b. Permanent Lightweight Social & Minigame Stats per User (survives 48h room cleanup)
CREATE TABLE IF NOT EXISTS public.rg_room_user_stats (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  rooms_created integer NOT NULL DEFAULT 0 CHECK (rooms_created >= 0),
  rooms_joined integer NOT NULL DEFAULT 0 CHECK (rooms_joined >= 0),
  messages_sent integer NOT NULL DEFAULT 0 CHECK (messages_sent >= 0),
  stickers_sent integer NOT NULL DEFAULT 0 CHECK (stickers_sent >= 0),
  snake_wins integer NOT NULL DEFAULT 0 CHECK (snake_wins >= 0),
  snake_points integer NOT NULL DEFAULT 0 CHECK (snake_points >= 0),
  last_active_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.rg_room_user_stats ADD COLUMN IF NOT EXISTS snake_wins integer NOT NULL DEFAULT 0;
ALTER TABLE public.rg_room_user_stats ADD COLUMN IF NOT EXISTS snake_points integer NOT NULL DEFAULT 0;

-- 1c. Personal Reusable Sticker Tray (Free: up to 10, VIP: up to 30; survives 48h room cleanup)
CREATE TABLE IF NOT EXISTS public.rg_user_stickers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  storage_provider text NOT NULL CHECK (storage_provider IN ('r2_public', 'supabase_public')),
  storage_key text NOT NULL,
  public_url text NOT NULL,
  style text NOT NULL CHECK (style IN ('vintage', 'modern', 'pixel', 'rg_collection')),
  mime_type text NOT NULL CHECK (mime_type IN ('image/webp', 'image/png')),
  byte_size integer NOT NULL CHECK (byte_size > 0 AND byte_size <= 262144),
  width smallint NOT NULL CHECK (width > 0 AND width <= 512),
  height smallint NOT NULL CHECK (height > 0 AND height <= 512),
  caption text CHECK (caption IS NULL OR char_length(caption) <= 18),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rg_user_stickers_user
  ON public.rg_user_stickers (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_rg_rooms_matchmaking
  ON public.rg_rooms (room_size, status, current_count DESC, created_at ASC)
  WHERE status = 'open';

CREATE INDEX IF NOT EXISTS idx_rg_rooms_expires
  ON public.rg_rooms (expires_at);

-- 2. Active & Recent Room Memberships (supports both authenticated artists & ephemeral guests)
CREATE TABLE IF NOT EXISTS public.rg_room_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rg_rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  artist_name text NOT NULL CHECK (char_length(artist_name) BETWEEN 1 AND 80),
  artist_slug text,
  avatar_url text,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'moderator')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz
);

ALTER TABLE public.rg_room_members DROP CONSTRAINT IF EXISTS rg_room_members_user_id_fkey;

CREATE UNIQUE INDEX IF NOT EXISTS uq_rg_room_members_active_user
  ON public.rg_room_members (user_id)
  WHERE left_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_rg_room_members_room_active
  ON public.rg_room_members (room_id, joined_at ASC)
  WHERE left_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_rg_room_members_last_seen
  ON public.rg_room_members (last_seen_at);

-- 3. Temporary RG Sticker Attachments (48-hour retention, extensible for future VIP packs)
CREATE TABLE IF NOT EXISTS public.rg_room_stickers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rg_rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  storage_provider text NOT NULL CHECK (storage_provider IN ('r2_public', 'supabase_public')),
  storage_key text NOT NULL,
  public_url text NOT NULL,
  style text NOT NULL CHECK (style IN ('vintage', 'modern', 'pixel', 'rg_collection')),
  mime_type text NOT NULL CHECK (mime_type IN ('image/webp', 'image/png')),
  byte_size integer NOT NULL CHECK (byte_size > 0 AND byte_size <= 262144),
  width smallint NOT NULL CHECK (width > 0 AND width <= 512),
  height smallint NOT NULL CHECK (height > 0 AND height <= 512),
  -- Future VIP / animated sticker extension fields (always false / null in MVP)
  is_animated boolean NOT NULL DEFAULT false,
  entitlement_meta jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '48 hours')
);

CREATE INDEX IF NOT EXISTS idx_rg_room_stickers_expires
  ON public.rg_room_stickers (expires_at);

CREATE INDEX IF NOT EXISTS idx_rg_room_stickers_room
  ON public.rg_room_stickers (room_id, created_at DESC);

-- 4. Temporary Room Chat Messages (48-hour retention, rolling 40-message window)
CREATE TABLE IF NOT EXISTS public.rg_room_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rg_rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  artist_name text NOT NULL CHECK (char_length(artist_name) BETWEEN 1 AND 80),
  artist_slug text,
  avatar_url text,
  message_type text NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'sticker', 'system')),
  body text CHECK (body IS NULL OR char_length(body) <= 500),
  sticker_id uuid REFERENCES public.rg_room_stickers(id) ON DELETE SET NULL,
  sticker_url text,
  sticker_style text CHECK (sticker_style IS NULL OR sticker_style IN ('vintage', 'modern', 'pixel', 'rg_collection')),
  sticker_meta jsonb,
  is_moderated boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '48 hours')
);

ALTER TABLE public.rg_room_messages DROP CONSTRAINT IF EXISTS rg_room_messages_user_id_fkey;

CREATE INDEX IF NOT EXISTS idx_rg_room_messages_room_time
  ON public.rg_room_messages (room_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_rg_room_messages_expires
  ON public.rg_room_messages (expires_at);

-- 5. Community Safety Reports (captures immutable evidence snapshot when a message/sticker is reported)
CREATE TABLE IF NOT EXISTS public.rg_room_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL,
  message_id uuid NOT NULL,
  reported_user_id uuid NOT NULL,
  reported_artist_name text NOT NULL,
  reporter_user_id uuid NOT NULL,
  reporter_name text NOT NULL,
  reason text NOT NULL CHECK (reason IN ('acoso', 'contenido_inapropiado', 'spam', 'menor_o_seguridad')),
  snapshot_type text NOT NULL,
  snapshot_body text,
  snapshot_sticker_url text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, reporter_user_id)
);

CREATE INDEX IF NOT EXISTS idx_rg_room_reports_status_time
  ON public.rg_room_reports (status, created_at DESC);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================================
ALTER TABLE public.rg_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rg_room_user_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rg_user_stickers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rg_room_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rg_room_stickers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rg_room_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rg_room_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rg_room_user_stats_select_own" ON public.rg_room_user_stats;
CREATE POLICY "rg_room_user_stats_select_own" ON public.rg_room_user_stats
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "rg_user_stickers_select_own" ON public.rg_user_stickers;
CREATE POLICY "rg_user_stickers_select_own" ON public.rg_user_stickers
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "rg_user_stickers_delete_own" ON public.rg_user_stickers;
CREATE POLICY "rg_user_stickers_delete_own" ON public.rg_user_stickers
  FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- Helper function: checks whether the current authenticated user is an active member of a room
CREATE OR REPLACE FUNCTION public.rg_is_active_room_member(p_room_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.rg_room_members m
    JOIN public.rg_rooms r ON r.id = m.room_id
    WHERE m.room_id = p_room_id
      AND m.user_id = auth.uid()
      AND m.left_at IS NULL
      AND r.expires_at > now()
  );
$$;

-- rg_rooms policies: active members can read their own room; mutations happen only via atomic RPCs
DROP POLICY IF EXISTS "rg_rooms_member_select" ON public.rg_rooms;
CREATE POLICY "rg_rooms_member_select" ON public.rg_rooms
  FOR SELECT TO authenticated
  USING (public.rg_is_active_room_member(id));

-- rg_room_members policies: active members can read fellow members of their room
DROP POLICY IF EXISTS "rg_room_members_select" ON public.rg_room_members;
CREATE POLICY "rg_room_members_select" ON public.rg_room_members
  FOR SELECT TO authenticated
  USING (public.rg_is_active_room_member(room_id));

-- rg_room_stickers policies: active members can read unexpired stickers in their room
DROP POLICY IF EXISTS "rg_room_stickers_select" ON public.rg_room_stickers;
CREATE POLICY "rg_room_stickers_select" ON public.rg_room_stickers
  FOR SELECT TO authenticated
  USING (expires_at > now() AND public.rg_is_active_room_member(room_id));

-- rg_room_messages policies: active members can read unexpired messages and insert/delete their own
DROP POLICY IF EXISTS "rg_room_messages_select" ON public.rg_room_messages;
CREATE POLICY "rg_room_messages_select" ON public.rg_room_messages
  FOR SELECT TO authenticated
  USING (expires_at > now() AND public.rg_is_active_room_member(room_id));

DROP POLICY IF EXISTS "rg_room_messages_insert_own" ON public.rg_room_messages;
CREATE POLICY "rg_room_messages_insert_own" ON public.rg_room_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND message_type IN ('text', 'sticker')
    AND public.rg_is_active_room_member(room_id)
  );

DROP POLICY IF EXISTS "rg_room_messages_delete_own" ON public.rg_room_messages;
CREATE POLICY "rg_room_messages_delete_own" ON public.rg_room_messages
  FOR DELETE TO authenticated
  USING (user_id = auth.uid() AND public.rg_is_active_room_member(room_id));

-- ============================================================================
-- ATOMIC MATCHMAKING RPC: rg_rooms_join_matchmaking
-- Serializes per room_size pool via pg_advisory_xact_lock to guarantee:
-- - Zero race conditions under concurrent JOINs
-- - Strict capacity enforcement (never exceeds 3 or 6)
-- - Separate pools for Room 3 and Room 6
-- - No duplicate active memberships per user
-- ============================================================================
CREATE OR REPLACE FUNCTION public.rg_rooms_join_matchmaking(
  p_room_size smallint,
  p_artist_name text,
  p_artist_slug text DEFAULT NULL,
  p_avatar_url text DEFAULT NULL,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_auth_uid uuid := auth.uid();
  v_uid uuid := coalesce(v_auth_uid, p_actor_id);
  v_is_registered boolean := v_auth_uid IS NOT NULL;
  v_clean_name text;
  v_existing_member record;
  v_room record;
  v_new_count integer;
  v_members jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTHENTICATION_REQUIRED';
  END IF;

  IF p_room_size < 2 OR p_room_size > 23 THEN
    RAISE EXCEPTION 'INVALID_ROOM_SIZE';
  END IF;

  v_clean_name := left(btrim(coalesce(p_artist_name, '')), 80);
  IF char_length(v_clean_name) = 0 THEN
    v_clean_name := 'RG Artist';
  END IF;

  -- Serialize matchmaking independently per room_size pool (3 vs 6 never block each other)
  PERFORM pg_advisory_xact_lock(hashtext('rg_rooms_matchmaking_pool_' || p_room_size::text));

  -- Check if user already holds an active membership
  SELECT m.id, m.room_id, r.room_size, r.status, r.expires_at
  INTO v_existing_member
  FROM public.rg_room_members m
  JOIN public.rg_rooms r ON r.id = m.room_id
  WHERE m.user_id = v_uid
    AND m.left_at IS NULL
  LIMIT 1;

  IF FOUND THEN
    IF v_existing_member.room_size = p_room_size
       AND v_existing_member.status IN ('open', 'full')
       AND v_existing_member.expires_at > now() THEN
      -- Reconnect cleanly to existing room without duplicating membership
      UPDATE public.rg_room_members
      SET last_seen_at = now(),
          artist_name = v_clean_name,
          artist_slug = coalesce(p_artist_slug, artist_slug),
          avatar_url = coalesce(p_avatar_url, avatar_url)
      WHERE id = v_existing_member.id;

      SELECT * INTO v_room FROM public.rg_rooms WHERE id = v_existing_member.room_id;

      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', id,
        'user_id', user_id,
        'artist_name', artist_name,
        'artist_slug', artist_slug,
        'avatar_url', avatar_url,
        'role', role,
        'joined_at', joined_at
      ) ORDER BY joined_at ASC), '[]'::jsonb)
      INTO v_members
      FROM public.rg_room_members
      WHERE room_id = v_room.id AND left_at IS NULL;

      RETURN jsonb_build_object(
        'reconnected', true,
        'room', to_jsonb(v_room),
        'members', v_members
      );
    ELSE
      -- Leave previous room cleanly before joining new size pool
      UPDATE public.rg_room_members
      SET left_at = now(), last_seen_at = now()
      WHERE id = v_existing_member.id;

      UPDATE public.rg_rooms
      SET current_count = GREATEST(0, current_count - 1),
          status = CASE
            WHEN expires_at <= now() THEN 'expired'
            WHEN GREATEST(0, current_count - 1) = 0 THEN 'closed'
            ELSE 'open'
          END,
          last_activity_at = now()
      WHERE id = v_existing_member.room_id;

      INSERT INTO public.rg_room_messages (room_id, user_id, artist_name, artist_slug, avatar_url, message_type, body)
      VALUES (v_existing_member.room_id, v_uid, v_clean_name, p_artist_slug, p_avatar_url, 'system', v_clean_name || ' salió de la sala');
    END IF;
  END IF;

  -- Close any expired rooms in this pool lazily so matchmaking never assigns them
  UPDATE public.rg_rooms
  SET status = 'expired'
  WHERE room_size = p_room_size
    AND status IN ('open', 'full')
    AND expires_at <= now();

  -- Find best available open public room (never auto-match into password-locked rooms)
  SELECT *
  INTO v_room
  FROM public.rg_rooms
  WHERE room_size = p_room_size
    AND status = 'open'
    AND passcode_hash IS NULL
    AND current_count < p_room_size
    AND expires_at > now()
  ORDER BY current_count DESC, created_at ASC
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF NOT FOUND THEN
    INSERT INTO public.rg_rooms (room_size, status, current_count, created_by, creator_name, expires_at)
    VALUES (
      p_room_size,
      'open',
      0,
      CASE WHEN v_is_registered THEN v_uid ELSE NULL END,
      v_clean_name,
      now() + interval '48 hours'
    )
    RETURNING * INTO v_room;

    IF v_is_registered THEN
      INSERT INTO public.rg_room_user_stats (user_id, rooms_created, rooms_joined, last_active_at)
      VALUES (v_uid, 1, 1, now())
      ON CONFLICT (user_id) DO UPDATE
      SET rooms_created = public.rg_room_user_stats.rooms_created + 1,
          rooms_joined = public.rg_room_user_stats.rooms_joined + 1,
          last_active_at = now();
    END IF;
  ELSE
    IF v_is_registered THEN
      INSERT INTO public.rg_room_user_stats (user_id, rooms_created, rooms_joined, last_active_at)
      VALUES (v_uid, 0, 1, now())
      ON CONFLICT (user_id) DO UPDATE
      SET rooms_joined = public.rg_room_user_stats.rooms_joined + 1,
          last_active_at = now();
    END IF;
  END IF;

  INSERT INTO public.rg_room_members (room_id, user_id, artist_name, artist_slug, avatar_url)
  VALUES (v_room.id, v_uid, v_clean_name, p_artist_slug, p_avatar_url);

  v_new_count := v_room.current_count + 1;

  UPDATE public.rg_rooms
  SET current_count = v_new_count,
      status = CASE WHEN v_new_count >= room_size THEN 'full' ELSE 'open' END,
      last_activity_at = now()
  WHERE id = v_room.id
  RETURNING * INTO v_room;

  INSERT INTO public.rg_room_messages (room_id, user_id, artist_name, artist_slug, avatar_url, message_type, body)
  VALUES (v_room.id, v_uid, v_clean_name, p_artist_slug, p_avatar_url, 'system', v_clean_name || ' entró a la sala');

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', id,
    'user_id', user_id,
    'artist_name', artist_name,
    'artist_slug', artist_slug,
    'avatar_url', avatar_url,
    'role', role,
    'joined_at', joined_at
  ) ORDER BY joined_at ASC), '[]'::jsonb)
  INTO v_members
  FROM public.rg_room_members
  WHERE room_id = v_room.id AND left_at IS NULL;

  RETURN jsonb_build_object(
    'reconnected', false,
    'room', to_jsonb(v_room),
    'members', v_members
  );
END;
$$;

-- ============================================================================
-- ATOMIC JOIN EXISTING / RANDOM ROOM RPC: rg_rooms_join_existing
-- Joins a specific open room (p_room_id) OR a random active open room (p_room_id IS NULL).
-- NEVER creates a new room. Returns { found: false } if no open rooms exist.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.rg_rooms_join_existing(
  p_room_id uuid DEFAULT NULL,
  p_artist_name text DEFAULT 'Invitado',
  p_artist_slug text DEFAULT NULL,
  p_avatar_url text DEFAULT NULL,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_auth_uid uuid := auth.uid();
  v_uid uuid := coalesce(v_auth_uid, p_actor_id);
  v_is_registered boolean := v_auth_uid IS NOT NULL;
  v_clean_name text;
  v_existing_member record;
  v_room record;
  v_new_count integer;
  v_members jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTHENTICATION_REQUIRED';
  END IF;

  v_clean_name := left(btrim(coalesce(p_artist_name, '')), 80);
  IF char_length(v_clean_name) = 0 THEN
    v_clean_name := 'RG Artist';
  END IF;

  -- Close expired rooms lazily
  UPDATE public.rg_rooms
  SET status = 'expired'
  WHERE status IN ('open', 'full') AND expires_at <= now();

  -- Pick specific room or random active open room (NEVER creates a new room)
  IF p_room_id IS NOT NULL THEN
    SELECT *
    INTO v_room
    FROM public.rg_rooms
    WHERE id = p_room_id
      AND status = 'open'
      AND current_count < room_size
      AND expires_at > now()
    LIMIT 1
    FOR UPDATE SKIP LOCKED;
  ELSE
    SELECT *
    INTO v_room
    FROM public.rg_rooms
    WHERE status = 'open'
      AND passcode_hash IS NULL
      AND current_count > 0
      AND current_count < room_size
      AND expires_at > now()
      AND id NOT IN (
        SELECT room_id FROM public.rg_room_members
        WHERE user_id = v_uid AND left_at IS NULL
      )
    ORDER BY random()
    LIMIT 1
    FOR UPDATE SKIP LOCKED;
  END IF;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  -- Leave any previous room cleanly if user was seated elsewhere
  SELECT m.id, m.room_id
  INTO v_existing_member
  FROM public.rg_room_members m
  WHERE m.user_id = v_uid AND m.left_at IS NULL
  LIMIT 1;

  IF FOUND AND v_existing_member.room_id <> v_room.id THEN
    UPDATE public.rg_room_members
    SET left_at = now(), last_seen_at = now()
    WHERE id = v_existing_member.id;

    UPDATE public.rg_rooms
    SET current_count = GREATEST(0, current_count - 1),
        status = CASE
          WHEN expires_at <= now() THEN 'expired'
          WHEN GREATEST(0, current_count - 1) = 0 THEN 'closed'
          ELSE 'open'
        END,
        last_activity_at = now()
    WHERE id = v_existing_member.room_id;
  END IF;

  IF NOT FOUND OR v_existing_member.room_id <> v_room.id THEN
    INSERT INTO public.rg_room_members (room_id, user_id, artist_name, artist_slug, avatar_url)
    VALUES (v_room.id, v_uid, v_clean_name, p_artist_slug, p_avatar_url);

    v_new_count := v_room.current_count + 1;
    UPDATE public.rg_rooms
    SET current_count = v_new_count,
        status = CASE WHEN v_new_count >= room_size THEN 'full' ELSE 'open' END,
        last_activity_at = now()
    WHERE id = v_room.id
    RETURNING * INTO v_room;

    INSERT INTO public.rg_room_messages (room_id, user_id, artist_name, artist_slug, avatar_url, message_type, body)
    VALUES (v_room.id, v_uid, v_clean_name, p_artist_slug, p_avatar_url, 'system', v_clean_name || ' entró a la sala');

    IF v_is_registered THEN
      INSERT INTO public.rg_room_user_stats (user_id, rooms_created, rooms_joined, last_active_at)
      VALUES (v_uid, 0, 1, now())
      ON CONFLICT (user_id) DO UPDATE
      SET rooms_joined = public.rg_room_user_stats.rooms_joined + 1,
          last_active_at = now();
    END IF;
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', id,
    'user_id', user_id,
    'artist_name', artist_name,
    'artist_slug', artist_slug,
    'avatar_url', avatar_url,
    'role', role,
    'joined_at', joined_at
  ) ORDER BY joined_at ASC), '[]'::jsonb)
  INTO v_members
  FROM public.rg_room_members
  WHERE room_id = v_room.id AND left_at IS NULL;

  RETURN jsonb_build_object(
    'found', true,
    'reconnected', false,
    'room', to_jsonb(v_room),
    'members', v_members
  );
END;
$$;

-- ============================================================================
-- ATOMIC LEAVE RPC: rg_rooms_leave
-- ============================================================================
CREATE OR REPLACE FUNCTION public.rg_rooms_leave(
  p_room_id uuid DEFAULT NULL,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := coalesce(auth.uid(), p_actor_id);
  v_member record;
  v_new_count integer;
  v_closed_stickers jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTHENTICATION_REQUIRED';
  END IF;

  SELECT m.id, m.room_id, m.artist_name, m.artist_slug, m.avatar_url, r.room_size
  INTO v_member
  FROM public.rg_room_members m
  JOIN public.rg_rooms r ON r.id = m.room_id
  WHERE m.user_id = v_uid
    AND m.left_at IS NULL
    AND (p_room_id IS NULL OR m.room_id = p_room_id)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('left', false);
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('rg_rooms_matchmaking_pool_' || v_member.room_size::text));

  UPDATE public.rg_room_members
  SET left_at = now(), last_seen_at = now()
  WHERE id = v_member.id;

  SELECT count(*)::integer INTO v_new_count
  FROM public.rg_room_members
  WHERE room_id = v_member.room_id AND left_at IS NULL;

  UPDATE public.rg_rooms
  SET current_count = v_new_count,
      status = CASE
        WHEN expires_at <= now() THEN 'expired'
        WHEN v_new_count <= 0 THEN 'closed'
        ELSE 'open'
      END,
      last_activity_at = now()
  WHERE id = v_member.room_id;

  IF v_new_count <= 0 THEN
    -- Ephemeral Live Room: when the last participant leaves, wipe room messages & temp stickers immediately
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'storage_provider', storage_provider,
      'storage_key', storage_key
    )), '[]'::jsonb)
    INTO v_closed_stickers
    FROM public.rg_room_stickers
    WHERE room_id = v_member.room_id;

    DELETE FROM public.rg_room_messages WHERE room_id = v_member.room_id;
    DELETE FROM public.rg_room_stickers WHERE room_id = v_member.room_id;
  ELSE
    INSERT INTO public.rg_room_messages (room_id, user_id, artist_name, artist_slug, avatar_url, message_type, body)
    VALUES (v_member.room_id, v_uid, v_member.artist_name, v_member.artist_slug, v_member.avatar_url, 'system', v_member.artist_name || ' salió de la sala');
  END IF;

  RETURN jsonb_build_object(
    'left', true,
    'room_id', v_member.room_id,
    'remaining', v_new_count,
    'closedStickerObjects', v_closed_stickers
  );
END;
$$;

-- ============================================================================
-- IDEMPOTENT 48-HOUR CLEANUP RPC: rg_rooms_cleanup_expired
-- Service-role only (called by /api/cron/rg-ecosystem).
-- Returns expired sticker storage keys so the caller purges R2 / Storage blobs.
-- NEVER touches permanent platform data (profiles, rg_artists, tracks, wallets).
-- ============================================================================
CREATE OR REPLACE FUNCTION public.rg_rooms_cleanup_expired()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expired_stickers jsonb;
  v_deleted_messages integer := 0;
  v_deleted_stickers integer := 0;
  v_deleted_members integer := 0;
  v_deleted_rooms integer := 0;
BEGIN
  -- 1. Collect storage keys of all expired stickers (or stickers belonging to expired rooms)
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id,
    'storage_provider', s.storage_provider,
    'storage_key', s.storage_key
  )), '[]'::jsonb)
  INTO v_expired_stickers
  FROM public.rg_room_stickers s
  JOIN public.rg_rooms r ON r.id = s.room_id
  WHERE s.expires_at <= now() OR r.expires_at <= now();

  -- 2. Delete expired chat messages
  DELETE FROM public.rg_room_messages m
  USING public.rg_rooms r
  WHERE m.room_id = r.id
    AND (m.expires_at <= now() OR r.expires_at <= now());
  GET DIAGNOSTICS v_deleted_messages = ROW_COUNT;

  -- 3. Delete expired sticker metadata records
  DELETE FROM public.rg_room_stickers s
  USING public.rg_rooms r
  WHERE s.room_id = r.id
    AND (s.expires_at <= now() OR r.expires_at <= now());
  GET DIAGNOSTICS v_deleted_stickers = ROW_COUNT;

  -- 4. Delete abandoned or expired room memberships (> 48h inactive or room expired)
  DELETE FROM public.rg_room_members m
  USING public.rg_rooms r
  WHERE m.room_id = r.id
    AND (
      r.expires_at <= now()
      OR m.last_seen_at <= now() - interval '48 hours'
      OR (m.left_at IS NOT NULL AND m.left_at <= now() - interval '48 hours')
    );
  GET DIAGNOSTICS v_deleted_members = ROW_COUNT;

  -- 5. Delete expired or abandoned closed rooms
  DELETE FROM public.rg_rooms
  WHERE expires_at <= now()
     OR (status = 'closed' AND last_activity_at <= now() - interval '48 hours');
  GET DIAGNOSTICS v_deleted_rooms = ROW_COUNT;

  RETURN jsonb_build_object(
    'cleanedAt', now(),
    'deletedMessages', v_deleted_messages,
    'deletedStickers', v_deleted_stickers,
    'deletedMembers', v_deleted_members,
    'deletedRooms', v_deleted_rooms,
    'expiredStickerObjects', v_expired_stickers
  );
END;
$$;

-- Triggers: automatically increment stats AND keep each room capped to a live rolling window of 40 messages
CREATE OR REPLACE FUNCTION public.rg_rooms_bump_message_stats()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Only record permanent stats for registered auth.users (skip ephemeral guests cleanly)
  IF EXISTS (SELECT 1 FROM auth.users WHERE id = NEW.user_id) THEN
    IF NEW.message_type = 'text' THEN
      INSERT INTO public.rg_room_user_stats (user_id, messages_sent, last_active_at)
      VALUES (NEW.user_id, 1, now())
      ON CONFLICT (user_id) DO UPDATE
      SET messages_sent = public.rg_room_user_stats.messages_sent + 1,
          last_active_at = now();
    ELSIF NEW.message_type = 'sticker' THEN
      INSERT INTO public.rg_room_user_stats (user_id, stickers_sent, last_active_at)
      VALUES (NEW.user_id, 1, now())
      ON CONFLICT (user_id) DO UPDATE
      SET stickers_sent = public.rg_room_user_stats.stickers_sent + 1,
          last_active_at = now();
    END IF;
  END IF;

  -- Live rolling window: automatically evict messages older than the latest 40 in this room
  DELETE FROM public.rg_room_messages
  WHERE room_id = NEW.room_id
    AND id NOT IN (
      SELECT id
      FROM public.rg_room_messages
      WHERE room_id = NEW.room_id
      ORDER BY created_at DESC, id DESC
      LIMIT 40
    );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_rg_room_messages_bump_stats ON public.rg_room_messages;
CREATE TRIGGER trg_rg_room_messages_bump_stats
  AFTER INSERT ON public.rg_room_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.rg_rooms_bump_message_stats();

-- Explicit table, sequence & function privileges (RLS enforces per-row access for authenticated)
GRANT USAGE ON SCHEMA public TO authenticated, service_role;

GRANT SELECT ON public.rg_rooms TO authenticated;
GRANT SELECT ON public.rg_room_user_stats TO authenticated;
GRANT SELECT, DELETE ON public.rg_user_stickers TO authenticated;
GRANT SELECT ON public.rg_room_members TO authenticated;
GRANT SELECT ON public.rg_room_stickers TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.rg_room_messages TO authenticated;

GRANT ALL PRIVILEGES ON public.rg_rooms TO service_role;
GRANT ALL PRIVILEGES ON public.rg_room_user_stats TO service_role;
GRANT ALL PRIVILEGES ON public.rg_user_stickers TO service_role;
GRANT ALL PRIVILEGES ON public.rg_room_members TO service_role;
GRANT ALL PRIVILEGES ON public.rg_room_stickers TO service_role;
GRANT ALL PRIVILEGES ON public.rg_room_messages TO service_role;
GRANT ALL PRIVILEGES ON public.rg_room_reports TO service_role;

GRANT USAGE, SELECT ON SEQUENCE public.rg_rooms_number_seq TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rg_is_active_room_member(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rg_is_active_room_member(uuid) TO authenticated, service_role;

-- ============================================================================
-- ATOMIC MINIGAME TROPHY & POINTS RPC: rg_rooms_record_snake_match
-- Called once at the end of a round for authenticated users (clamped 0..100 pts).
-- ============================================================================
CREATE OR REPLACE FUNCTION public.rg_rooms_record_snake_match(
  p_points integer,
  p_won boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_safe_pts integer := GREATEST(0, LEAST(100, coalesce(p_points, 0)));
  v_win_inc integer := CASE WHEN coalesce(p_won, false) THEN 1 ELSE 0 END;
  v_row record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTHENTICATION_REQUIRED';
  END IF;

  INSERT INTO public.rg_room_user_stats (user_id, snake_wins, snake_points, last_active_at)
  VALUES (v_uid, v_win_inc, v_safe_pts, now())
  ON CONFLICT (user_id) DO UPDATE
  SET snake_wins = public.rg_room_user_stats.snake_wins + v_win_inc,
      snake_points = public.rg_room_user_stats.snake_points + v_safe_pts,
      last_active_at = now()
  RETURNING snake_wins, snake_points INTO v_row;

  RETURN jsonb_build_object(
    'snake_wins', v_row.snake_wins,
    'snake_points', v_row.snake_points
  );
END;
$$;

-- Restrict RPC execute permissions appropriately
DROP FUNCTION IF EXISTS public.rg_rooms_join_matchmaking(smallint, text, text, text);
REVOKE ALL ON FUNCTION public.rg_rooms_join_matchmaking(smallint, text, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rg_rooms_join_matchmaking(smallint, text, text, text, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rg_rooms_join_existing(uuid, text, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rg_rooms_join_existing(uuid, text, text, text, uuid) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.rg_rooms_leave(uuid);
REVOKE ALL ON FUNCTION public.rg_rooms_leave(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rg_rooms_leave(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rg_rooms_cleanup_expired() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rg_rooms_cleanup_expired() TO service_role;

REVOKE ALL ON FUNCTION public.rg_rooms_record_snake_match(integer, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rg_rooms_record_snake_match(integer, boolean) TO authenticated;

-- Enable Supabase Realtime on room messages & members (idempotent)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.rg_room_messages;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.rg_room_members;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
