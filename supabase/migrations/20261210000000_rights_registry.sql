-- ==============================================================================
-- RGODBEAT — Migration: 20261210000000_rights_registry.sql
-- Registro de canciones: personas, lanzamientos (single/EP/álbum), canciones,
-- splits de obra y de máster, y estado de registro por entidad (BMI, MLC,
-- SoundExchange, Symphonic, Copyright Office, Content ID, administrador de publishing).
--
-- Solo aditiva: no toca tablas existentes. Acceso únicamente desde el servidor
-- con la service role (panel /admin/registros). RLS activado y sin políticas:
-- anon y authenticated no pueden leer ni escribir.
-- ==============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.rights_people (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_name text NOT NULL CHECK (char_length(btrim(legal_name)) BETWEEN 2 AND 160),
  stage_name text CHECK (stage_name IS NULL OR char_length(stage_name) <= 160),
  email text CHECK (email IS NULL OR char_length(email) <= 254),
  pro text CHECK (pro IS NULL OR char_length(pro) <= 40),
  ipi text CHECK (ipi IS NULL OR ipi ~ '^[0-9]{9,11}$'),
  publisher_name text CHECK (publisher_name IS NULL OR char_length(publisher_name) <= 160),
  publisher_ipi text CHECK (publisher_ipi IS NULL OR publisher_ipi ~ '^[0-9]{9,11}$'),
  administrator_name text CHECK (administrator_name IS NULL OR char_length(administrator_name) <= 160),
  isni text CHECK (isni IS NULL OR isni ~ '^[0-9]{15}[0-9X]$'),
  notes text CHECK (notes IS NULL OR char_length(notes) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rights_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  release_type text NOT NULL DEFAULT 'ep' CHECK (release_type IN ('single', 'ep', 'album')),
  primary_artist_id uuid REFERENCES public.rights_people(id) ON DELETE RESTRICT,
  label text CHECK (label IS NULL OR char_length(label) <= 160),
  distributor text NOT NULL DEFAULT 'Symphonic' CHECK (char_length(distributor) <= 80),
  upc text CHECK (upc IS NULL OR upc ~ '^[0-9]{12,13}$'),
  release_date date,
  genre text CHECK (genre IS NULL OR char_length(genre) <= 80),
  language text CHECK (language IS NULL OR char_length(language) <= 40),
  notes text CHECK (notes IS NULL OR char_length(notes) <= 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rights_tracks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  release_id uuid NOT NULL REFERENCES public.rights_releases(id) ON DELETE CASCADE,
  track_number integer NOT NULL CHECK (track_number BETWEEN 1 AND 99),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  version text CHECK (version IS NULL OR char_length(version) <= 80),
  isrc text CHECK (isrc IS NULL OR isrc ~ '^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$'),
  iswc text CHECK (iswc IS NULL OR iswc ~ '^T[0-9]{10}$'),
  duration_seconds integer CHECK (duration_seconds IS NULL OR duration_seconds BETWEEN 1 AND 7200),
  explicit boolean NOT NULL DEFAULT false,
  featured_artists text CHECK (featured_artists IS NULL OR char_length(featured_artists) <= 300),
  notes text CHECK (notes IS NULL OR char_length(notes) <= 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (release_id, track_number)
);

-- Obra (composición): porcentajes del lado de compositores, deben sumar 100 por canción.
CREATE TABLE IF NOT EXISTS public.rights_writer_splits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  track_id uuid NOT NULL REFERENCES public.rights_tracks(id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES public.rights_people(id) ON DELETE RESTRICT,
  role text NOT NULL DEFAULT 'CA' CHECK (role IN ('CA', 'C', 'A', 'AR', 'AD')),
  share numeric(6,3) NOT NULL CHECK (share > 0 AND share <= 100),
  UNIQUE (track_id, person_id)
);

-- Máster (grabación): dueños del máster, deben sumar 100 por canción.
CREATE TABLE IF NOT EXISTS public.rights_master_splits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  track_id uuid NOT NULL REFERENCES public.rights_tracks(id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES public.rights_people(id) ON DELETE RESTRICT,
  share numeric(6,3) NOT NULL CHECK (share > 0 AND share <= 100),
  UNIQUE (track_id, person_id)
);

CREATE TABLE IF NOT EXISTS public.rights_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  track_id uuid NOT NULL REFERENCES public.rights_tracks(id) ON DELETE CASCADE,
  entity text NOT NULL CHECK (entity IN (
    'symphonic', 'bmi', 'mlc', 'publishing_admin', 'soundexchange',
    'copyright_pa', 'copyright_sr', 'content_id'
  )),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'submitted', 'confirmed', 'not_applicable')),
  reference text CHECK (reference IS NULL OR char_length(reference) <= 200),
  status_date date,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (track_id, entity)
);

CREATE INDEX IF NOT EXISTS idx_rights_tracks_release ON public.rights_tracks(release_id);
CREATE INDEX IF NOT EXISTS idx_rights_writer_splits_track ON public.rights_writer_splits(track_id);
CREATE INDEX IF NOT EXISTS idx_rights_writer_splits_person ON public.rights_writer_splits(person_id);
CREATE INDEX IF NOT EXISTS idx_rights_master_splits_track ON public.rights_master_splits(track_id);
CREATE INDEX IF NOT EXISTS idx_rights_registrations_track ON public.rights_registrations(track_id);
CREATE INDEX IF NOT EXISTS idx_rights_releases_artist ON public.rights_releases(primary_artist_id);

ALTER TABLE public.rights_people ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rights_releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rights_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rights_writer_splits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rights_master_splits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rights_registrations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.rights_people, public.rights_releases, public.rights_tracks,
  public.rights_writer_splits, public.rights_master_splits, public.rights_registrations
  FROM anon, authenticated;
GRANT ALL ON public.rights_people, public.rights_releases, public.rights_tracks,
  public.rights_writer_splits, public.rights_master_splits, public.rights_registrations
  TO service_role;

-- Sustituye todos los splits de una canción en una sola transacción y exige que sumen 100.
CREATE OR REPLACE FUNCTION public.rights_replace_splits(
  p_track_id uuid,
  p_writers jsonb,
  p_masters jsonb
) RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  writer_total numeric;
  master_total numeric;
BEGIN
  IF jsonb_typeof(p_writers) <> 'array' OR jsonb_typeof(p_masters) <> 'array' THEN
    RAISE EXCEPTION 'RIGHTS_SPLITS_INVALID';
  END IF;
  SELECT COALESCE(sum((w->>'share')::numeric), 0) INTO writer_total FROM jsonb_array_elements(p_writers) w;
  SELECT COALESCE(sum((m->>'share')::numeric), 0) INTO master_total FROM jsonb_array_elements(p_masters) m;
  IF jsonb_array_length(p_writers) > 0 AND writer_total <> 100 THEN
    RAISE EXCEPTION 'RIGHTS_WRITER_SPLITS_NOT_100';
  END IF;
  IF jsonb_array_length(p_masters) > 0 AND master_total <> 100 THEN
    RAISE EXCEPTION 'RIGHTS_MASTER_SPLITS_NOT_100';
  END IF;

  DELETE FROM public.rights_writer_splits WHERE track_id = p_track_id;
  DELETE FROM public.rights_master_splits WHERE track_id = p_track_id;

  INSERT INTO public.rights_writer_splits (track_id, person_id, role, share)
  SELECT p_track_id, (w->>'person_id')::uuid, COALESCE(w->>'role', 'CA'), (w->>'share')::numeric
  FROM jsonb_array_elements(p_writers) w;

  INSERT INTO public.rights_master_splits (track_id, person_id, share)
  SELECT p_track_id, (m->>'person_id')::uuid, (m->>'share')::numeric
  FROM jsonb_array_elements(p_masters) m;

  UPDATE public.rights_tracks SET updated_at = now() WHERE id = p_track_id;
END;
$$;

REVOKE ALL ON FUNCTION public.rights_replace_splits(uuid, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rights_replace_splits(uuid, jsonb, jsonb) TO service_role;

COMMIT;
