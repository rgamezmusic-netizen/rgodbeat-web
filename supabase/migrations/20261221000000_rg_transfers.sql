-- ============================================================================
-- RG TRANSFER: Account-Gated Stems / File Delivery (WeTransfer Replacement)
-- Stores ONLY lightweight metadata in Postgres; files live temporarily in R2
-- and are auto-deleted after download confirmation or expiry (zero bloat).
-- 100% additive & idempotent. Strict service_role RLS.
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

CREATE INDEX IF NOT EXISTS idx_rg_transfers_owner ON public.rg_transfers(owner_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rg_transfers_token_hash ON public.rg_transfers(token_hash);
CREATE INDEX IF NOT EXISTS idx_rg_transfers_cleanup ON public.rg_transfers(status, expires_at, auto_delete_at);

ALTER TABLE public.rg_transfers ENABLE ROW LEVEL SECURITY;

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
