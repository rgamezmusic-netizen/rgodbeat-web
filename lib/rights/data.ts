import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import type {
  MasterSplit,
  RegistrationRow,
  RightsPerson,
  RightsRelease,
  RightsTrack,
  TrackBundle,
  WriterSplit,
} from "@/lib/rights/model";

/** Las tablas rights_* son más nuevas que el esquema generado en types/database.ts. */
export function rightsDb(): SupabaseClient {
  return createAdminClient() as unknown as SupabaseClient;
}

function fail(context: string, error: { message: string } | null): never {
  throw new Error(`[Registros] ${context}: ${error?.message ?? "error desconocido"}`);
}

export async function listPeople(db = rightsDb()): Promise<RightsPerson[]> {
  const { data, error } = await db.from("rights_people").select("*").order("legal_name");
  if (error) fail("personas", error);
  return (data ?? []) as RightsPerson[];
}

export async function listReleases(db = rightsDb()): Promise<RightsRelease[]> {
  const { data, error } = await db
    .from("rights_releases")
    .select("*")
    .order("release_date", { ascending: false, nullsFirst: true })
    .order("created_at", { ascending: false });
  if (error) fail("lanzamientos", error);
  return (data ?? []) as RightsRelease[];
}

export async function getRelease(id: string, db = rightsDb()): Promise<RightsRelease | null> {
  const { data, error } = await db.from("rights_releases").select("*").eq("id", id).maybeSingle();
  if (error) fail("lanzamiento", error);
  return (data as RightsRelease | null) ?? null;
}

export async function getTrack(id: string, db = rightsDb()): Promise<RightsTrack | null> {
  const { data, error } = await db.from("rights_tracks").select("*").eq("id", id).maybeSingle();
  if (error) fail("canción", error);
  return (data as RightsTrack | null) ?? null;
}

/** Canciones con sus splits y registros. Sin releaseIds = todo el catálogo. */
export async function loadBundles(releaseIds?: string[], db = rightsDb()): Promise<TrackBundle[]> {
  let query = db.from("rights_tracks").select("*").order("track_number");
  if (releaseIds) {
    if (!releaseIds.length) return [];
    query = query.in("release_id", releaseIds);
  }
  const { data: tracks, error } = await query;
  if (error) fail("canciones", error);
  const list = (tracks ?? []) as RightsTrack[];
  if (!list.length) return [];
  const ids = list.map((t) => t.id);
  const [writers, masters, regs] = await Promise.all([
    db.from("rights_writer_splits").select("track_id,person_id,role,share").in("track_id", ids),
    db.from("rights_master_splits").select("track_id,person_id,share").in("track_id", ids),
    db.from("rights_registrations").select("track_id,entity,status,reference,status_date").in("track_id", ids),
  ]);
  if (writers.error) fail("splits de obra", writers.error);
  if (masters.error) fail("splits de máster", masters.error);
  if (regs.error) fail("registros", regs.error);

  const by = <T extends { track_id: string }>(rows: T[]) => {
    const map = new Map<string, T[]>();
    for (const row of rows) map.set(row.track_id, [...(map.get(row.track_id) ?? []), row]);
    return map;
  };
  const w = by((writers.data ?? []) as (WriterSplit & { track_id: string })[]);
  const m = by((masters.data ?? []) as (MasterSplit & { track_id: string })[]);
  const r = by((regs.data ?? []) as RegistrationRow[]);
  return list.map((track) => ({
    track,
    writers: (w.get(track.id) ?? []).map(({ person_id, role, share }) => ({ person_id, role, share: Number(share) })),
    masters: (m.get(track.id) ?? []).map(({ person_id, share }) => ({ person_id, share: Number(share) })),
    registrations: r.get(track.id) ?? [],
  }));
}

export function peopleMap(people: RightsPerson[]): Map<string, RightsPerson> {
  return new Map(people.map((p) => [p.id, p]));
}
