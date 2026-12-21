-- ============================================================================
-- RGODBEAT: Producer Scalability (rg_producers + producer_id)
-- + Industry Publishing Splits (50/50) + Multi-Collaborator Split Sheets
-- + Self-Serve Producer Profiles & Commission Model (no subscription needed)
-- 100% additive & idempotent. Zero destructive operations. Strict RLS enabled.
-- ============================================================================

BEGIN;

-- 1. Multi-Producer Directory Table (seeded with RGodBeat as primary producer)
CREATE TABLE IF NOT EXISTS public.rg_producers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL,
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  legal_name text NOT NULL DEFAULT '',
  stage_name text NOT NULL DEFAULT 'RGodBeat',
  contact_email text NOT NULL DEFAULT 'rgodbeat@gmail.com',
  pro_affiliation text,
  ipi_cae text,
  publisher_name text,
  logo_url text,
  bio text,
  stripe_connect_account_id text,
  -- Platform commission in basis points (e.g. 1000 = 10%, 0 = 0% for primary owner)
  platform_fee_bps integer NOT NULL DEFAULT 1000 CHECK (platform_fee_bps >= 0 AND platform_fee_bps <= 5000),
  is_primary boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Ensure columns exist if table was created by an earlier draft
ALTER TABLE public.rg_producers ADD COLUMN IF NOT EXISTS logo_url text;
ALTER TABLE public.rg_producers ADD COLUMN IF NOT EXISTS bio text;
ALTER TABLE public.rg_producers ADD COLUMN IF NOT EXISTS platform_fee_bps integer NOT NULL DEFAULT 1000;

ALTER TABLE public.rg_producers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rg_producers FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rg_producers TO service_role;

-- Strict service_role-only policy (matching RG Collaborations security model)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'rg_producers' AND policyname = 'rg_producers_service_role_all'
  ) THEN
    CREATE POLICY rg_producers_service_role_all
      ON public.rg_producers
      FOR ALL
      TO service_role
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;

-- Seed RGodBeat primary producer from existing rg_collab_admin_profile (idempotent)
INSERT INTO public.rg_producers (
  slug, legal_name, stage_name, contact_email, pro_affiliation, ipi_cae, publisher_name, platform_fee_bps, is_primary
)
SELECT
  'rgodbeat',
  COALESCE(NULLIF(trim(legal_name), ''), 'Rafael Gamez'),
  COALESCE(NULLIF(trim(stage_name), ''), 'RGodBeat'),
  COALESCE(NULLIF(trim(contact_email), ''), 'rgodbeat@gmail.com'),
  pro_affiliation,
  ipi_cae,
  publisher_name,
  0,
  true
FROM public.rg_collab_admin_profile
WHERE id = true
ON CONFLICT (slug) DO NOTHING;

-- Fallback seed if rg_collab_admin_profile had no row
INSERT INTO public.rg_producers (slug, legal_name, stage_name, contact_email, platform_fee_bps, is_primary)
VALUES ('rgodbeat', 'Rafael Gamez', 'RGodBeat', 'rgodbeat@gmail.com', 0, true)
ON CONFLICT (slug) DO NOTHING;

-- Auto-link rgodbeat@gmail.com auth_user_id to the primary RGodBeat producer row (if present)
DO $$
DECLARE
  owner_uid uuid;
BEGIN
  SELECT id INTO owner_uid FROM auth.users WHERE lower(email) = 'rgodbeat@gmail.com' LIMIT 1;
  IF owner_uid IS NOT NULL THEN
    UPDATE public.rg_producers
    SET auth_user_id = owner_uid, platform_fee_bps = 0
    WHERE slug = 'rgodbeat' AND auth_user_id IS NULL;
  END IF;
END $$;

-- 2. Add producer_id to beats, orders, and rg_collaborations
ALTER TABLE public.beats
  ADD COLUMN IF NOT EXISTS producer_id uuid REFERENCES public.rg_producers(id) ON DELETE SET NULL;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS producer_id uuid REFERENCES public.rg_producers(id) ON DELETE SET NULL;

ALTER TABLE public.rg_collaborations
  ADD COLUMN IF NOT EXISTS producer_id uuid REFERENCES public.rg_producers(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_beats_producer_id ON public.beats(producer_id);
CREATE INDEX IF NOT EXISTS idx_orders_producer_id ON public.orders(producer_id);
CREATE INDEX IF NOT EXISTS idx_rg_collaborations_producer_id ON public.rg_collaborations(producer_id);

-- Backfill existing records to RGodBeat primary producer
DO $$
DECLARE
  primary_id uuid;
BEGIN
  SELECT id INTO primary_id FROM public.rg_producers WHERE slug = 'rgodbeat' LIMIT 1;
  IF primary_id IS NOT NULL THEN
    UPDATE public.beats SET producer_id = primary_id WHERE producer_id IS NULL;
    UPDATE public.orders SET producer_id = primary_id WHERE producer_id IS NULL;
    UPDATE public.rg_collaborations SET producer_id = primary_id WHERE producer_id IS NULL;
  END IF;
END $$;

-- 3. Industry-standard publishing split configuration on license_types (default 50% producer)
ALTER TABLE public.license_types
  ADD COLUMN IF NOT EXISTS publishing_split_producer integer NOT NULL DEFAULT 50
  CHECK (publishing_split_producer >= 0 AND publishing_split_producer <= 100);

-- 4. Multi-collaborator support (co-writers, co-producers, featured artists) in RG Collaborations
ALTER TABLE public.rg_collaborations
  ADD COLUMN IF NOT EXISTS co_collaborators jsonb NOT NULL DEFAULT '[]'::jsonb;

COMMIT;
