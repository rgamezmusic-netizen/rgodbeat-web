-- RG Collaborations — Isolated Collaboration Agreements, Review & E-Sign Schema
-- Additive & idempotent. Does NOT touch Beat Licensing, RG Coins, RG Wallet, or Rankings.

BEGIN;

-- 1. Single Reusable Admin Producer Legal Profile (singleton row id = true)
CREATE TABLE IF NOT EXISTS public.rg_collab_admin_profile (
  id boolean PRIMARY KEY DEFAULT true CHECK (id = true),
  legal_name text NOT NULL DEFAULT '',
  stage_name text NOT NULL DEFAULT 'RGodBeat',
  contact_email text NOT NULL DEFAULT 'rgodbeat@gmail.com',
  pro_affiliation text,
  ipi_cae text,
  publisher_name text,
  default_signature_mode text NOT NULL DEFAULT 'typed' CHECK (default_signature_mode IN ('typed', 'drawn')),
  default_signature_data text,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Seed default singleton profile row (idempotent)
INSERT INTO public.rg_collab_admin_profile (id, legal_name, stage_name, contact_email)
VALUES (true, '', 'RGodBeat', 'rgodbeat@gmail.com')
ON CONFLICT (id) DO NOTHING;

-- 2. Core Collaborations Table (strict state machine + version lock + hashed invite token)
CREATE TABLE IF NOT EXISTS public.rg_collaborations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  status text NOT NULL DEFAULT 'draft' CHECK (
    status IN (
      'draft',
      'invited',
      'pending_review',
      'changes_requested',
      'approved',
      'partially_signed',
      'signed',
      'cancelled',
      'expired'
    )
  ),
  agreement_version integer NOT NULL DEFAULT 1 CHECK (agreement_version >= 1),

  -- Track / Work metadata
  linked_beat_id uuid REFERENCES public.beats(id) ON DELETE SET NULL,
  working_title text,
  title_is_tbd boolean NOT NULL DEFAULT false,
  is_preexisting_material boolean NOT NULL DEFAULT false,

  -- Explicit Splits (Composition/Publishing and Master Ownership kept strictly separate)
  rg_composition_split numeric(5,2) NOT NULL CHECK (rg_composition_split >= 0 AND rg_composition_split <= 100),
  collab_composition_split numeric(5,2) NOT NULL CHECK (collab_composition_split >= 0 AND collab_composition_split <= 100),
  rg_master_split numeric(5,2) NOT NULL CHECK (rg_master_split >= 0 AND rg_master_split <= 100),
  collab_master_split numeric(5,2) NOT NULL CHECK (collab_master_split >= 0 AND collab_master_split <= 100),
  CHECK (rg_composition_split + collab_composition_split = 100),
  CHECK (rg_master_split + collab_master_split = 100),

  -- Custom Terms & Review Feedback
  custom_terms text,
  admin_review_notes text,

  -- Auto-populated RG Producer Snapshot (captured at creation/update)
  rg_legal_name text NOT NULL,
  rg_stage_name text NOT NULL DEFAULT 'RGodBeat',
  rg_contact_email text NOT NULL DEFAULT 'rgodbeat@gmail.com',
  rg_pro text,
  rg_ipi_cae text,
  rg_publisher text,

  -- Collaborator Industry Data (submitted via secure token portal)
  collab_invited_email text,
  collab_legal_name text,
  collab_stage_name text,
  collab_email text,
  collab_phone text,
  collab_pro text,
  collab_ipi_cae text,
  collab_publisher text,
  collab_proposed_title text,
  collab_submitted_at timestamptz,

  -- Secure Invite Token (only SHA-256 hex digest is stored; raw token is never persisted)
  invite_token_hash text UNIQUE,
  invite_expires_at timestamptz,
  invite_revoked_at timestamptz,

  -- Lifecycle Timestamps
  approved_at timestamptz,
  signed_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS rg_collaborations_status_idx
  ON public.rg_collaborations (status, updated_at DESC);
CREATE INDEX IF NOT EXISTS rg_collaborations_token_hash_idx
  ON public.rg_collaborations (invite_token_hash)
  WHERE invite_token_hash IS NOT NULL;

-- 3. Append-Only Per-Party E-Signatures & Audit Evidence (Phase 3)
CREATE TABLE IF NOT EXISTS public.rg_collab_signatures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collaboration_id uuid NOT NULL REFERENCES public.rg_collaborations(id) ON DELETE RESTRICT,
  agreement_version integer NOT NULL CHECK (agreement_version >= 1),
  signer_role text NOT NULL CHECK (signer_role IN ('admin', 'collaborator')),
  signer_legal_name text NOT NULL,
  signer_email text NOT NULL,
  signature_mode text NOT NULL CHECK (signature_mode IN ('typed', 'drawn')),
  signature_data text NOT NULL,
  consent_accepted boolean NOT NULL CHECK (consent_accepted = true),
  consent_text text NOT NULL,
  signed_at_utc timestamptz NOT NULL DEFAULT now(),
  ip_address text NOT NULL,
  user_agent text NOT NULL,
  UNIQUE (collaboration_id, agreement_version, signer_role)
);

CREATE INDEX IF NOT EXISTS rg_collab_signatures_collab_idx
  ON public.rg_collab_signatures (collaboration_id, agreement_version);

-- 4. Append-Only Cryptographic Sealed Record (Anti-Forgery SHA-256, Phase 3)
CREATE TABLE IF NOT EXISTS public.rg_collab_sealed_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collaboration_id uuid NOT NULL UNIQUE REFERENCES public.rg_collaborations(id) ON DELETE RESTRICT,
  verification_id text NOT NULL UNIQUE,
  agreement_version integer NOT NULL CHECK (agreement_version >= 1),
  canonical_snapshot jsonb NOT NULL,
  sha256_hash text NOT NULL CHECK (sha256_hash ~ '^[a-f0-9]{64}$'),
  sealed_at_utc timestamptz NOT NULL DEFAULT now()
);

-- 5. Append-Only Audit Trail Events
CREATE TABLE IF NOT EXISTS public.rg_collab_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collaboration_id uuid NOT NULL REFERENCES public.rg_collaborations(id) ON DELETE CASCADE,
  actor_role text NOT NULL CHECK (actor_role IN ('admin', 'collaborator', 'system')),
  actor_label text,
  event_type text NOT NULL,
  agreement_version integer NOT NULL DEFAULT 1,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS rg_collab_audit_events_collab_idx
  ON public.rg_collab_audit_events (collaboration_id, created_at DESC);

-- 6. Immutability & Append-Only Triggers
CREATE OR REPLACE FUNCTION public.rg_collab_reject_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'rg_collab_record_is_immutable';
END;
$$;

CREATE OR REPLACE FUNCTION public.rg_collab_block_signed_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF OLD.status = 'signed' THEN
    RAISE EXCEPTION 'rg_collab_signed_agreement_cannot_be_modified';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_rg_collab_block_signed_update ON public.rg_collaborations;
CREATE TRIGGER trg_rg_collab_block_signed_update
  BEFORE UPDATE ON public.rg_collaborations
  FOR EACH ROW
  EXECUTE FUNCTION public.rg_collab_block_signed_mutation();

DROP TRIGGER IF EXISTS trg_rg_collab_block_signed_delete ON public.rg_collaborations;
CREATE TRIGGER trg_rg_collab_block_signed_delete
  BEFORE DELETE ON public.rg_collaborations
  FOR EACH ROW
  WHEN (OLD.status = 'signed')
  EXECUTE FUNCTION public.rg_collab_reject_mutation();

DROP TRIGGER IF EXISTS trg_rg_collab_signatures_append_only ON public.rg_collab_signatures;
CREATE TRIGGER trg_rg_collab_signatures_append_only
  BEFORE UPDATE OR DELETE ON public.rg_collab_signatures
  FOR EACH ROW
  EXECUTE FUNCTION public.rg_collab_reject_mutation();

DROP TRIGGER IF EXISTS trg_rg_collab_sealed_append_only ON public.rg_collab_sealed_records;
CREATE TRIGGER trg_rg_collab_sealed_append_only
  BEFORE UPDATE OR DELETE ON public.rg_collab_sealed_records
  FOR EACH ROW
  EXECUTE FUNCTION public.rg_collab_reject_mutation();

DROP TRIGGER IF EXISTS trg_rg_collab_audit_append_only ON public.rg_collab_audit_events;
CREATE TRIGGER trg_rg_collab_audit_append_only
  BEFORE UPDATE OR DELETE ON public.rg_collab_audit_events
  FOR EACH ROW
  EXECUTE FUNCTION public.rg_collab_reject_mutation();

-- 7. Strict RLS: Server-only via service_role (zero direct browser table access)
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'rg_collab_admin_profile',
    'rg_collaborations',
    'rg_collab_signatures',
    'rg_collab_sealed_records',
    'rg_collab_audit_events'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO service_role', tbl);
  END LOOP;
END $$;

COMMIT;
