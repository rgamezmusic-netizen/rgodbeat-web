-- ============================================================================
-- RG TRANSFER: Account-Gated Stems / File Delivery (WeTransfer Replacement)
-- Supports up to 2 GB via incremental R2 Multipart + 1-time download + auto-purge.
-- 100% additive & idempotent (safe to re-run if an earlier version was applied).
-- Strict service_role RLS.
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.rg_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sender_name text NOT NULL DEFAULT 'RGodBeat',
  sender_email text NOT NULL,
  title text NOT NULL,
  note text,
  filename text NOT NULL,
  content_type text NOT NULL DEFAULT 'application/octet-stream',
  file_size bigint NOT NULL CHECK (file_size > 0 AND file_size <= 2147483648),
  r2_key text NOT NULL,
  r2_upload_id text,
  r2_parts jsonb NOT NULL DEFAULT '[]'::jsonb,
  token_hash text UNIQUE NOT NULL,
  status text NOT NULL DEFAULT 'uploading' CHECK (
    status IN ('uploading', 'ready', 'downloaded', 'deleted', 'expired')
  ),
  download_count integer NOT NULL DEFAULT 0,
  downloaded_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  downloaded_by_email text,
  downloaded_at timestamptz,
  auto_delete_at timestamptz,
  expires_at timestamptz NOT NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Safely upgrade existing table if an earlier draft was already executed
ALTER TABLE public.rg_transfers ADD COLUMN IF NOT EXISTS r2_upload_id text;
ALTER TABLE public.rg_transfers ADD COLUMN IF NOT EXISTS r2_parts jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Ensure file_size constraint allows up to 2 GB (2,147,483,648 bytes)
ALTER TABLE public.rg_transfers DROP CONSTRAINT IF EXISTS rg_transfers_file_size_check;
ALTER TABLE public.rg_transfers
  ADD CONSTRAINT rg_transfers_file_size_check CHECK (file_size > 0 AND file_size <= 2147483648);

CREATE INDEX IF NOT EXISTS idx_rg_transfers_owner ON public.rg_transfers(owner_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rg_transfers_token_hash ON public.rg_transfers(token_hash);
CREATE INDEX IF NOT EXISTS idx_rg_transfers_cleanup ON public.rg_transfers(status, expires_at, auto_delete_at);

ALTER TABLE public.rg_transfers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rg_transfers FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rg_transfers TO service_role;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'rg_transfers' AND policyname = 'rg_transfers_service_role_all'
  ) THEN
    CREATE POLICY rg_transfers_service_role_all
      ON public.rg_transfers
      FOR ALL
      TO service_role
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;

COMMIT;
