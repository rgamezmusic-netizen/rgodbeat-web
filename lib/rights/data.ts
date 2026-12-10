import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import type {
  MasterSplit,
  RegistrationRow,
  ReleaseLink,
  RightsPerson,
  RightsRelease,
  RightsSong,
  SongBundle,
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
  return ((data ?? []) as RightsPerson[]).map((p) => ({ ...p, default_producer_share: Number(p.default_producer_share) }));
}

export async function listReleases(db = rightsDb()): Promise<RightsRelease[]> {
  const { data, error } = await db
    .from("rights_releases")
    .select("*")
    .order("release_date", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false });
  if (error) fail("lanzamientos", error);
  return (data ?? []) as RightsRelease[];
}

export type BeatOption = { id: string; title: string; bpm: number | null; musical_key: string | null };

/** Beats del catálogo de la web para enlazar una canción a su beat. */
export async function listBeats(db = rightsDb()): Promise<BeatOption[]> {
  const { data, error } = await db.from("beats").select("id,title,bpm,musical_key").order("title");
  if (error) fail("beats", error);
  return (data ?? []) as BeatOption[];
}

type Filter = { songIds?: string[]; artistId?: string; releaseId?: string };

/** Canciones con splits, registros y lanzamientos. Sin filtro = todo el catálogo. */
export async function loadBundles(filter: Filter = {}, db = rightsDb()): Promise<SongBundle[]> {
  let songIds = filter.songIds;
  if (filter.releaseId) {
    const { data, error } = await db.from("rights_release_tracks").select("song_id").eq("release_id", filter.releaseId);
    if (error) fail("canciones del lanzamiento", error);
    songIds = (data ?? []).map((r: { song_id: string }) => r.song_id);
  }
  let query = db.from("rights_songs").select("*").order("created_at", { ascending: true });
  if (songIds) {
    if (!songIds.length) return [];
    query = query.in("id", songIds);
  }
  if (filter.artistId) query = query.eq("artist_id", filter.artistId);
  const { data: songs, error } = await query;
  if (error) fail("canciones", error);
  const list = (songs ?? []) as RightsSong[];
  if (!list.length) return [];
  const ids = list.map((s) => s.id);
  const [writers, masters, regs, links] = await Promise.all([
    db.from("rights_writer_splits").select("song_id,person_id,role,share").in("song_id", ids),
    db.from("rights_master_splits").select("song_id,person_id,share").in("song_id", ids),
    db.from("rights_registrations").select("song_id,entity,status,reference,status_date").in("song_id", ids),
    db.from("rights_release_tracks").select("song_id,release_id,track_number").in("song_id", ids),
  ]);
  if (writers.error) fail("splits de obra", writers.error);
  if (masters.error) fail("splits de máster", masters.error);
  if (regs.error) fail("registros", regs.error);
  if (links.error) fail("lanzamientos de canciones", links.error);

  const by = <T extends { song_id: string }>(rows: T[]) => {
    const map = new Map<string, T[]>();
    for (const row of rows) map.set(row.song_id, [...(map.get(row.song_id) ?? []), row]);
    return map;
  };
  const w = by((writers.data ?? []) as (WriterSplit & { song_id: string })[]);
  const m = by((masters.data ?? []) as (MasterSplit & { song_id: string })[]);
  const r = by((regs.data ?? []) as RegistrationRow[]);
  const l = by((links.data ?? []) as (ReleaseLink & { song_id: string })[]);
  return list.map((song) => ({
    song,
    writers: (w.get(song.id) ?? []).map(({ person_id, role, share }) => ({ person_id, role, share: Number(share) })),
    masters: (m.get(song.id) ?? []).map(({ person_id, share }) => ({ person_id, share: Number(share) })),
    registrations: r.get(song.id) ?? [],
    releases: (l.get(song.id) ?? []).map(({ release_id, track_number }) => ({ release_id, track_number })),
  }));
}

export function byId<T extends { id: string }>(rows: T[]): Map<string, T> {
  return new Map(rows.map((r) => [r.id, r]));
}
