"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/server";
import { isSiteAdmin } from "@/lib/auth/admin";
import { rightsDb } from "@/lib/rights/data";
import {
  BEAT_DEALS,
  RELEASE_TYPES,
  REGISTRATION_STATUSES,
  RIGHTS_ENTITY_IDS,
  SONG_STAGES,
  cleanText,
  contentIdApplies,
  normalizeIpi,
  normalizeIsrc,
  normalizeIswc,
  normalizeUpc,
  parseDuration,
  parseShare,
  parseTrackTitles,
  planSingleDates,
  readSplitRows,
  type BeatDeal,
  type RightsEntityId,
} from "@/lib/rights/model";

const BASE = "/admin/registros";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Db = ReturnType<typeof rightsDb>;

async function requireAdmin() {
  const user = await getCurrentUser();
  if (!user || !isSiteAdmin(user)) throw new Error("No autorizado");
}

function back(path: string, error: string): never {
  const sep = path.includes("?") ? "&" : "?";
  redirect(`${path}${sep}error=${encodeURIComponent(error)}`);
}

function id(value: unknown): string | null {
  return typeof value === "string" && UUID.test(value) ? value : null;
}

function safeReturn(form: FormData, fallback: string): string {
  const value = cleanText(form.get("return_to"), 200);
  return value && value.startsWith(BASE) && !value.includes("//") ? value : fallback;
}

function optionalCode(
  form: FormData,
  name: string,
  normalize: (v: unknown) => string | null,
  label: string,
): { value: string | null; error: string | null } {
  const raw = form.get(name);
  if (typeof raw !== "string" || !raw.trim()) return { value: null, error: null };
  const value = normalize(raw);
  return value ? { value, error: null } : { value: null, error: `${label} no tiene un formato válido.` };
}

function validDate(value: unknown): string | null {
  const text = cleanText(value, 10);
  return text && /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text)) ? text : null;
}

function friendlyDbError(message: string): string {
  if (message.includes("RIGHTS_WRITER_SPLITS_NOT_100")) return "Los splits de la obra deben sumar 100%.";
  if (message.includes("RIGHTS_MASTER_SPLITS_NOT_100")) return "Los splits del máster deben sumar 100%.";
  if (message.includes("rights_songs_isrc_key")) return "Ese ISRC ya está en otra canción. Un ISRC es de una sola grabación.";
  if (message.includes("duplicate key")) return "Ese dato ya existe (número de pista o canción repetida).";
  if (message.includes("foreign key")) return "No se puede borrar: se usa en canciones o lanzamientos.";
  return "No se pudo guardar. Revisa los datos e inténtalo otra vez.";
}

function refresh() {
  revalidatePath(BASE, "layout");
}

function initialRegistrations(songIds: string[], deal: BeatDeal | null) {
  return songIds.flatMap((song_id) =>
    RIGHTS_ENTITY_IDS.map((entity) => ({
      song_id,
      entity,
      status: entity === "content_id" && !contentIdApplies(deal) ? "not_applicable" : "pending",
    })),
  );
}

function beatDeal(form: FormData): BeatDeal | null {
  const raw = cleanText(form.get("beat_deal"), 20);
  return (BEAT_DEALS.find((d) => d.id === raw)?.id ?? null) as BeatDeal | null;
}

async function replaceSplits(db: Db, songId: string, writers: unknown[], masters: unknown[]) {
  return db.rpc("rights_replace_splits", { p_song_id: songId, p_writers: writers, p_masters: masters });
}

// ------------------------------------------------------------------ personas

export async function savePerson(form: FormData) {
  await requireAdmin();
  const personId = id(form.get("id"));
  const returnTo = safeReturn(form, `${BASE}/personas`);
  const legal = cleanText(form.get("legal_name"), 160);
  if (!legal || legal.length < 2) back(returnTo, "Escribe el nombre legal completo.");
  const ipi = optionalCode(form, "ipi", normalizeIpi, "El IPI");
  const pubIpi = optionalCode(form, "publisher_ipi", normalizeIpi, "El IPI de la editorial");
  const bad = ipi.error || pubIpi.error;
  if (bad) back(returnTo, bad);
  const isProducer = form.get("is_default_producer") === "on";

  const row = {
    legal_name: legal,
    stage_name: cleanText(form.get("stage_name"), 160),
    email: cleanText(form.get("email"), 254),
    pro: cleanText(form.get("pro"), 40),
    ipi: ipi.value,
    publisher_name: cleanText(form.get("publisher_name"), 160),
    publisher_ipi: pubIpi.value,
    administrator_name: cleanText(form.get("administrator_name"), 160),
    is_artist: form.get("is_artist") === "on",
    is_default_producer: isProducer,
    default_producer_share: parseShare(form.get("default_producer_share")) ?? 50,
    notes: cleanText(form.get("notes"), 2000),
    updated_at: new Date().toISOString(),
  };
  const db = rightsDb();
  const saved = personId
    ? await db.from("rights_people").update(row).eq("id", personId).select("id").single()
    : await db.from("rights_people").insert(row).select("id").single();
  if (saved.error || !saved.data) back(returnTo, friendlyDbError(saved.error?.message ?? ""));
  if (isProducer) {
    await db.from("rights_people").update({ is_default_producer: false }).neq("id", saved.data.id);
  }
  refresh();
  redirect(returnTo);
}

export async function deletePerson(form: FormData) {
  await requireAdmin();
  const personId = id(form.get("id"));
  if (!personId) back(`${BASE}/personas`, "Persona no válida.");
  const { error } = await rightsDb().from("rights_people").delete().eq("id", personId);
  if (error) back(`${BASE}/personas`, friendlyDbError(error.message));
  refresh();
  redirect(`${BASE}/personas`);
}

// ------------------------------------------------------------------ canciones

function songFields(form: FormData) {
  const title = cleanText(form.get("title"), 200);
  const isrc = optionalCode(form, "isrc", normalizeIsrc, "El ISRC");
  const iswc = optionalCode(form, "iswc", normalizeIswc, "El ISWC");
  const durRaw = cleanText(form.get("duration"), 10);
  const duration = durRaw ? parseDuration(durRaw) : null;
  const stageRaw = cleanText(form.get("stage"), 20);
  const lyricsValue = form.get("lyrics");
  const lyrics = typeof lyricsValue === "string" ? lyricsValue.trim().slice(0, 20000) : "";
  return {
    error: !title
      ? "La canción necesita título."
      : isrc.error || iswc.error || (durRaw && !duration ? "La duración debe ser como 3:25." : null),
    row: {
      title,
      version: cleanText(form.get("version"), 80),
      stage: SONG_STAGES.some((s) => s.id === stageRaw) ? stageRaw : "en_proceso",
      beat_id: id(form.get("beat_id")),
      beat_deal: beatDeal(form),
      isrc: isrc.value,
      iswc: iswc.value,
      duration_seconds: duration,
      explicit: form.get("explicit") === "on",
      featured_artists: cleanText(form.get("featured_artists"), 300),
      lyrics: lyrics || null,
      notes: cleanText(form.get("notes"), 4000),
    },
  };
}

export async function createSong(form: FormData) {
  await requireAdmin();
  const artistId = id(form.get("artist_id"));
  if (!artistId) back(BASE, "Artista no válido.");
  const path = `${BASE}/artista/${artistId}`;
  const { row, error } = songFields(form);
  if (error) back(path, error);
  const writers = readSplitRows(form, "writer");
  if (writers.error) back(path, writers.error);
  const masters = readSplitRows(form, "master");
  if (masters.error) back(path, masters.error);

  const db = rightsDb();
  const { data: song, error: sErr } = await db
    .from("rights_songs")
    .insert({ ...row, artist_id: artistId })
    .select("id")
    .single();
  if (sErr || !song) back(path, friendlyDbError(sErr?.message ?? ""));
  const sp = await replaceSplits(db, song.id, writers.rows, masters.rows);
  const rg = sp.error ? null : await db.from("rights_registrations").insert(initialRegistrations([song.id], row.beat_deal));
  if (sp.error || rg?.error) {
    await db.from("rights_songs").delete().eq("id", song.id);
    back(path, friendlyDbError(sp.error?.message ?? rg?.error?.message ?? ""));
  }
  refresh();
  redirect(`${BASE}/cancion/${song.id}?ok=1`);
}

export async function updateSong(form: FormData) {
  await requireAdmin();
  const songId = id(form.get("id"));
  if (!songId) back(BASE, "Canción no válida.");
  const path = `${BASE}/cancion/${songId}`;
  const { row, error } = songFields(form);
  if (error) back(path, error);
  const writers = readSplitRows(form, "writer");
  if (writers.error) back(path, writers.error);
  const masters = readSplitRows(form, "master");
  if (masters.error) back(path, masters.error);

  const db = rightsDb();
  const { error: uErr } = await db
    .from("rights_songs")
    .update({ ...row, updated_at: new Date().toISOString() })
    .eq("id", songId);
  if (uErr) back(path, friendlyDbError(uErr.message));
  const { error: spErr } = await replaceSplits(db, songId, writers.rows, masters.rows);
  if (spErr) back(path, friendlyDbError(spErr.message));
  // Content ID sigue el tipo de beat mientras no se haya enviado.
  await db
    .from("rights_registrations")
    .update({ status: contentIdApplies(row.beat_deal) ? "pending" : "not_applicable" })
    .eq("song_id", songId)
    .eq("entity", "content_id")
    .in("status", ["pending", "not_applicable"]);
  refresh();
  redirect(`${path}?ok=1`);
}

export async function deleteSong(form: FormData) {
  await requireAdmin();
  const songId = id(form.get("id"));
  const artistId = id(form.get("artist_id"));
  if (!songId || !artistId) back(BASE, "Canción no válida.");
  if (form.get("confirm") !== "BORRAR") back(`${BASE}/cancion/${songId}`, "Para borrar escribe BORRAR.");
  const { error } = await rightsDb().from("rights_songs").delete().eq("id", songId);
  if (error) back(`${BASE}/cancion/${songId}`, friendlyDbError(error.message));
  refresh();
  redirect(`${BASE}/artista/${artistId}`);
}

// ------------------------------------------------------------------ lanzamientos

function releaseFields(form: FormData) {
  const title = cleanText(form.get("title"), 200);
  const typeRaw = cleanText(form.get("release_type"), 10) ?? "ep";
  const release_type = RELEASE_TYPES.some((t) => t.id === typeRaw) ? typeRaw : "ep";
  const upc = optionalCode(form, "upc", normalizeUpc, "El UPC");
  return {
    error: !title ? "Escribe el título del lanzamiento." : upc.error,
    row: {
      title,
      release_type,
      primary_artist_id: id(form.get("primary_artist_id")),
      label: cleanText(form.get("label"), 160),
      distributor: cleanText(form.get("distributor"), 80) ?? "Symphonic",
      upc: upc.value,
      release_date: validDate(form.get("release_date")),
      genre: cleanText(form.get("genre"), 80),
      language: cleanText(form.get("language"), 40),
      notes: cleanText(form.get("notes"), 4000),
    },
  };
}

/** Lanzamiento rápido: crea el lanzamiento y sus canciones nuevas con los mismos splits. */
export async function createRelease(form: FormData) {
  await requireAdmin();
  const back_ = `${BASE}/nuevo`;
  const { row, error } = releaseFields(form);
  if (error) back(back_, error);
  const artistId = row.primary_artist_id;
  if (!artistId) back(back_, "Elige el artista principal (o créalo en Personas).");
  const titles = parseTrackTitles(form.get("tracks"));
  if (!titles.length) back(back_, "Escribe al menos una canción (una por línea).");
  const writers = readSplitRows(form, "writer");
  if (writers.error) back(back_, writers.error);
  const masters = readSplitRows(form, "master");
  if (masters.error) back(back_, masters.error);
  const deal = beatDeal(form);

  const db = rightsDb();
  const { data: release, error: relErr } = await db.from("rights_releases").insert(row).select("id").single();
  if (relErr || !release) back(back_, friendlyDbError(relErr?.message ?? ""));
  const undo = async (msg: string, songIds: string[] = []): Promise<never> => {
    if (songIds.length) await db.from("rights_songs").delete().in("id", songIds);
    await db.from("rights_releases").delete().eq("id", release.id);
    back(back_, friendlyDbError(msg));
  };

  const songIds: string[] = [];
  for (const title of titles) {
    const { data: song, error: sErr } = await db
      .from("rights_songs")
      .insert({ artist_id: artistId, title, stage: "lista", beat_deal: deal })
      .select("id")
      .single();
    if (sErr || !song) return undo(sErr?.message ?? "", songIds);
    songIds.push(song.id);
    const { error: e } = await replaceSplits(db, song.id, writers.rows, masters.rows);
    if (e) return undo(e.message, songIds);
  }
  const links = songIds.map((song_id, i) => ({ release_id: release.id, song_id, track_number: i + 1 }));
  const { error: lErr } = await db.from("rights_release_tracks").insert(links);
  if (lErr) return undo(lErr.message, songIds);
  const { error: rErr } = await db.from("rights_registrations").insert(initialRegistrations(songIds, deal));
  if (rErr) return undo(rErr.message, songIds);
  refresh();
  redirect(`${BASE}/${release.id}`);
}

export async function updateRelease(form: FormData) {
  await requireAdmin();
  const releaseId = id(form.get("id"));
  if (!releaseId) back(BASE, "Lanzamiento no válido.");
  const path = `${BASE}/${releaseId}`;
  const { row, error } = releaseFields(form);
  if (error) back(path, error);
  const { error: dbErr } = await rightsDb()
    .from("rights_releases")
    .update({ ...row, updated_at: new Date().toISOString() })
    .eq("id", releaseId);
  if (dbErr) back(path, friendlyDbError(dbErr.message));
  refresh();
  redirect(`${path}?ok=1`);
}

/** Borra el lanzamiento; las canciones y sus registros se conservan. */
export async function deleteRelease(form: FormData) {
  await requireAdmin();
  const releaseId = id(form.get("id"));
  if (!releaseId) back(BASE, "Lanzamiento no válido.");
  if (form.get("confirm") !== "BORRAR") back(`${BASE}/${releaseId}`, "Para borrar escribe BORRAR.");
  const { error } = await rightsDb().from("rights_releases").delete().eq("id", releaseId);
  if (error) back(`${BASE}/${releaseId}`, friendlyDbError(error.message));
  refresh();
  redirect(BASE);
}

/** Añade una canción existente del artista (o una nueva por título) al final del lanzamiento. */
export async function addSongToRelease(form: FormData) {
  await requireAdmin();
  const releaseId = id(form.get("release_id"));
  if (!releaseId) back(BASE, "Lanzamiento no válido.");
  const path = `${BASE}/${releaseId}`;
  const db = rightsDb();
  const { data: release } = await db.from("rights_releases").select("primary_artist_id").eq("id", releaseId).single();
  const { data: existing, error: exErr } = await db
    .from("rights_release_tracks")
    .select("song_id,track_number")
    .eq("release_id", releaseId)
    .order("track_number");
  if (exErr) back(path, friendlyDbError(exErr.message));
  const list = (existing ?? []) as { song_id: string; track_number: number }[];
  const number = list.length ? Math.max(...list.map((t) => t.track_number)) + 1 : 1;

  let songId = id(form.get("song_id"));
  if (!songId) {
    const title = cleanText(form.get("title"), 200);
    if (!title) back(path, "Elige una canción o escribe un título nuevo.");
    if (!release?.primary_artist_id) back(path, "El lanzamiento necesita artista principal.");
    const { data: song, error } = await db
      .from("rights_songs")
      .insert({ artist_id: release.primary_artist_id, title, stage: "lista" })
      .select("id")
      .single();
    if (error || !song) back(path, friendlyDbError(error?.message ?? ""));
    songId = song.id as string;
    if (list.length) {
      const first = list[0].song_id;
      const [w, m] = await Promise.all([
        db.from("rights_writer_splits").select("person_id,role,share").eq("song_id", first),
        db.from("rights_master_splits").select("person_id,share").eq("song_id", first),
      ]);
      await replaceSplits(db, songId, w.data ?? [], m.data ?? []);
    }
    await db.from("rights_registrations").insert(initialRegistrations([songId], null));
  }
  const { error } = await db.from("rights_release_tracks").insert({ release_id: releaseId, song_id: songId, track_number: number });
  if (error) back(path, friendlyDbError(error.message));
  refresh();
  redirect(`${path}?ok=1`);
}

export async function removeSongFromRelease(form: FormData) {
  await requireAdmin();
  const releaseId = id(form.get("release_id"));
  const songId = id(form.get("song_id"));
  if (!releaseId || !songId) back(BASE, "Datos no válidos.");
  const { error } = await rightsDb().from("rights_release_tracks").delete().eq("release_id", releaseId).eq("song_id", songId);
  if (error) back(`${BASE}/${releaseId}`, friendlyDbError(error.message));
  refresh();
  redirect(`${BASE}/${releaseId}?ok=1`);
}

/**
 * Planificador: crea el EP/álbum con las canciones elegidas y, antes de él, un
 * single por cada una de las primeras N canciones, separados por X semanas.
 */
export async function planProject(form: FormData) {
  await requireAdmin();
  const artistId = id(form.get("artist_id"));
  if (!artistId) back(BASE, "Artista no válido.");
  const path = `${BASE}/artista/${artistId}`;
  const { row, error } = releaseFields(form);
  if (error) back(path, error);
  const projectDate = row.release_date;
  if (!projectDate) back(path, "Pon la fecha del proyecto completo.");
  const chosen = form.getAll("song").map(id).filter(Boolean) as string[];
  const order = (sid: string) => Number(form.get(`order_${sid}`)) || 999;
  const songIds = Array.from(new Set(chosen)).sort((a, b) => order(a) - order(b));
  if (!songIds.length) back(path, "Marca las canciones del proyecto.");
  const singles = Math.max(0, Math.min(songIds.length, Number(form.get("singles")) || 0));
  const weeks = Math.max(1, Math.min(26, Number(form.get("interval_weeks")) || 4));
  const dates = planSingleDates(projectDate, singles, weeks);

  const db = rightsDb();
  const { data: owned } = await db.from("rights_songs").select("id,title").eq("artist_id", artistId).in("id", songIds);
  const ownedList = (owned ?? []) as { id: string; title: string }[];
  if (ownedList.length !== songIds.length) back(path, "Alguna canción no es de este artista.");
  const titleOf = new Map(ownedList.map((s) => [s.id, s.title]));

  const { data: project, error: pErr } = await db
    .from("rights_releases")
    .insert({ ...row, primary_artist_id: artistId })
    .select("id")
    .single();
  if (pErr || !project) back(path, friendlyDbError(pErr?.message ?? ""));
  const { error: lErr } = await db
    .from("rights_release_tracks")
    .insert(songIds.map((song_id, i) => ({ release_id: project.id, song_id, track_number: i + 1 })));
  if (lErr) {
    await db.from("rights_releases").delete().eq("id", project.id);
    back(path, friendlyDbError(lErr.message));
  }
  for (let i = 0; i < singles; i++) {
    const { data: single, error: sErr } = await db
      .from("rights_releases")
      .insert({
        title: titleOf.get(songIds[i]),
        release_type: "single",
        primary_artist_id: artistId,
        label: row.label,
        distributor: row.distributor,
        release_date: dates[i],
        genre: row.genre,
        language: row.language,
        parent_release_id: project.id,
      })
      .select("id")
      .single();
    if (sErr || !single) back(`${BASE}/${project.id}`, "El proyecto se creó, pero falló un single. Revísalo.");
    await db.from("rights_release_tracks").insert({ release_id: single.id, song_id: songIds[i], track_number: 1 });
  }
  await db.from("rights_songs").update({ stage: "lista" }).in("id", songIds);
  refresh();
  redirect(`${BASE}/${project.id}?ok=1`);
}

// ------------------------------------------------------------------ registros

export async function updateRegistration(form: FormData) {
  await requireAdmin();
  const songId = id(form.get("song_id"));
  const entity = cleanText(form.get("entity"), 40) as RightsEntityId | null;
  const status = cleanText(form.get("status"), 20);
  const path = safeReturn(form, BASE);
  if (!songId || !entity || !RIGHTS_ENTITY_IDS.includes(entity)) back(path, "Registro no válido.");
  if (!status || !REGISTRATION_STATUSES.some((s) => s.id === status)) back(path, "Estado no válido.");
  const today = new Date().toISOString().slice(0, 10);
  const status_date = validDate(form.get("status_date")) ?? (status === "pending" ? null : today);
  const { error } = await rightsDb()
    .from("rights_registrations")
    .upsert(
      {
        song_id: songId,
        entity,
        status,
        reference: cleanText(form.get("reference"), 200),
        status_date,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "song_id,entity" },
    );
  if (error) back(path, friendlyDbError(error.message));
  refresh();
  redirect(path);
}

/** Cambia el estado de una entidad para todas las canciones del lanzamiento a la vez. */
export async function updateReleaseRegistrations(form: FormData) {
  await requireAdmin();
  const releaseId = id(form.get("release_id"));
  const entity = cleanText(form.get("entity"), 40) as RightsEntityId | null;
  const status = cleanText(form.get("status"), 20);
  if (!releaseId) back(BASE, "Lanzamiento no válido.");
  const path = `${BASE}/${releaseId}`;
  if (!entity || !RIGHTS_ENTITY_IDS.includes(entity)) back(path, "Elige la entidad.");
  if (!status || !REGISTRATION_STATUSES.some((s) => s.id === status)) back(path, "Elige el estado.");
  const db = rightsDb();
  const { data: tracks, error: tErr } = await db.from("rights_release_tracks").select("song_id").eq("release_id", releaseId);
  if (tErr) back(path, friendlyDbError(tErr.message));
  const today = new Date().toISOString().slice(0, 10);
  const reference = cleanText(form.get("reference"), 200);
  const rows = ((tracks ?? []) as { song_id: string }[]).map((t) => ({
    song_id: t.song_id,
    entity,
    status,
    reference,
    status_date: status === "pending" ? null : today,
    updated_at: new Date().toISOString(),
  }));
  if (rows.length) {
    const { error } = await db.from("rights_registrations").upsert(rows, { onConflict: "song_id,entity" });
    if (error) back(path, friendlyDbError(error.message));
  }
  refresh();
  redirect(`${path}?ok=1`);
}
