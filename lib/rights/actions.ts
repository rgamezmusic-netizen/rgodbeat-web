"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/server";
import { isSiteAdmin } from "@/lib/auth/admin";
import { rightsDb } from "@/lib/rights/data";
import {
  RELEASE_TYPES,
  REGISTRATION_STATUSES,
  RIGHTS_ENTITY_IDS,
  cleanText,
  normalizeIpi,
  normalizeIsrc,
  normalizeIswc,
  normalizeUpc,
  parseDuration,
  parseTrackTitles,
  readSplitRows,
  type RightsEntityId,
} from "@/lib/rights/model";

const BASE = "/admin/registros";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

/** Campo opcional con formato: vacío = null; con texto inválido = error. */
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

function friendlyDbError(message: string): string {
  if (message.includes("RIGHTS_WRITER_SPLITS_NOT_100")) return "Los splits de la obra deben sumar 100%.";
  if (message.includes("RIGHTS_MASTER_SPLITS_NOT_100")) return "Los splits del máster deben sumar 100%.";
  if (message.includes("duplicate key")) return "Ese dato ya existe (número de pista o persona repetida).";
  if (message.includes("foreign key")) return "No se puede borrar: esa persona aparece en canciones o lanzamientos.";
  return "No se pudo guardar. Revisa los datos e inténtalo otra vez.";
}

// ------------------------------------------------------------------ personas

export async function savePerson(form: FormData) {
  await requireAdmin();
  const personId = id(form.get("id"));
  const returnTo = cleanText(form.get("return_to"), 200)?.startsWith(BASE) ? String(form.get("return_to")) : `${BASE}/personas`;
  const legal = cleanText(form.get("legal_name"), 160);
  if (!legal || legal.length < 2) back(returnTo, "Escribe el nombre legal completo.");
  const ipi = optionalCode(form, "ipi", normalizeIpi, "El IPI");
  const pubIpi = optionalCode(form, "publisher_ipi", normalizeIpi, "El IPI de la editorial");
  const bad = ipi.error || pubIpi.error;
  if (bad) back(returnTo, bad);

  const row = {
    legal_name: legal,
    stage_name: cleanText(form.get("stage_name"), 160),
    email: cleanText(form.get("email"), 254),
    pro: cleanText(form.get("pro"), 40),
    ipi: ipi.value,
    publisher_name: cleanText(form.get("publisher_name"), 160),
    publisher_ipi: pubIpi.value,
    administrator_name: cleanText(form.get("administrator_name"), 160),
    notes: cleanText(form.get("notes"), 2000),
    updated_at: new Date().toISOString(),
  };
  const db = rightsDb();
  const { error } = personId
    ? await db.from("rights_people").update(row).eq("id", personId)
    : await db.from("rights_people").insert(row);
  if (error) back(returnTo, friendlyDbError(error.message));
  revalidatePath(BASE, "layout");
  redirect(returnTo);
}

export async function deletePerson(form: FormData) {
  await requireAdmin();
  const personId = id(form.get("id"));
  if (!personId) back(`${BASE}/personas`, "Persona no válida.");
  const { error } = await rightsDb().from("rights_people").delete().eq("id", personId);
  if (error) back(`${BASE}/personas`, friendlyDbError(error.message));
  revalidatePath(BASE, "layout");
  redirect(`${BASE}/personas`);
}

// ------------------------------------------------------------------ lanzamientos

function releaseFields(form: FormData) {
  const title = cleanText(form.get("title"), 200);
  const typeRaw = cleanText(form.get("release_type"), 10) ?? "ep";
  const release_type = RELEASE_TYPES.some((t) => t.id === typeRaw) ? typeRaw : "ep";
  const upc = optionalCode(form, "upc", normalizeUpc, "El UPC");
  const dateRaw = cleanText(form.get("release_date"), 10);
  const release_date = dateRaw && /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : null;
  return {
    error: !title ? "Escribe el título del lanzamiento." : upc.error,
    row: {
      title,
      release_type,
      primary_artist_id: id(form.get("primary_artist_id")),
      label: cleanText(form.get("label"), 160),
      distributor: cleanText(form.get("distributor"), 80) ?? "Symphonic",
      upc: upc.value,
      release_date,
      genre: cleanText(form.get("genre"), 80),
      language: cleanText(form.get("language"), 40),
      notes: cleanText(form.get("notes"), 4000),
    },
  };
}

function initialRegistrations(trackIds: string[], exclusiveBeat: boolean) {
  return trackIds.flatMap((track_id) =>
    RIGHTS_ENTITY_IDS.map((entity) => ({
      track_id,
      entity,
      status: entity === "content_id" && !exclusiveBeat ? "not_applicable" : "pending",
    })),
  );
}

export async function createRelease(form: FormData) {
  await requireAdmin();
  const back_ = `${BASE}/nuevo`;
  const { row, error } = releaseFields(form);
  if (error) back(back_, error);
  if (!row.primary_artist_id) back(back_, "Elige el artista principal (o créalo en Personas).");
  const titles = parseTrackTitles(form.get("tracks"));
  if (!titles.length) back(back_, "Escribe al menos una canción (una por línea).");
  const writers = readSplitRows(form, "writer");
  if (writers.error) back(back_, writers.error);
  const masters = readSplitRows(form, "master");
  if (masters.error) back(back_, masters.error);
  const exclusiveBeat = form.get("exclusive_beat") === "on";

  const db = rightsDb();
  const { data: release, error: relErr } = await db.from("rights_releases").insert(row).select("id").single();
  if (relErr || !release) back(back_, friendlyDbError(relErr?.message ?? ""));

  const { data: tracks, error: trErr } = await db
    .from("rights_tracks")
    .insert(titles.map((title, i) => ({ release_id: release.id, track_number: i + 1, title })))
    .select("id");
  if (trErr || !tracks) {
    await db.from("rights_releases").delete().eq("id", release.id);
    back(back_, friendlyDbError(trErr?.message ?? ""));
  }
  const trackIds = tracks.map((t: { id: string }) => t.id);

  for (const trackId of trackIds) {
    const { error: spErr } = await db.rpc("rights_replace_splits", {
      p_track_id: trackId,
      p_writers: writers.rows,
      p_masters: masters.rows,
    });
    if (spErr) {
      await db.from("rights_releases").delete().eq("id", release.id);
      back(back_, friendlyDbError(spErr.message));
    }
  }
  const { error: regErr } = await db.from("rights_registrations").insert(initialRegistrations(trackIds, exclusiveBeat));
  if (regErr) {
    await db.from("rights_releases").delete().eq("id", release.id);
    back(back_, friendlyDbError(regErr.message));
  }
  revalidatePath(BASE, "layout");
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
  revalidatePath(BASE, "layout");
  redirect(`${path}?ok=1`);
}

export async function deleteRelease(form: FormData) {
  await requireAdmin();
  const releaseId = id(form.get("id"));
  if (!releaseId) back(BASE, "Lanzamiento no válido.");
  if (form.get("confirm") !== "BORRAR") back(`${BASE}/${releaseId}`, "Para borrar escribe BORRAR.");
  const { error } = await rightsDb().from("rights_releases").delete().eq("id", releaseId);
  if (error) back(`${BASE}/${releaseId}`, friendlyDbError(error.message));
  revalidatePath(BASE, "layout");
  redirect(BASE);
}

/** Añade una canción al lanzamiento copiando los splits de la pista 1. */
export async function addTrack(form: FormData) {
  await requireAdmin();
  const releaseId = id(form.get("release_id"));
  if (!releaseId) back(BASE, "Lanzamiento no válido.");
  const path = `${BASE}/${releaseId}`;
  const title = cleanText(form.get("title"), 200);
  if (!title) back(path, "Escribe el título de la canción.");
  const db = rightsDb();
  const { data: existing, error: exErr } = await db
    .from("rights_tracks")
    .select("id,track_number")
    .eq("release_id", releaseId)
    .order("track_number");
  if (exErr) back(path, friendlyDbError(exErr.message));
  const list = existing ?? [];
  const number = list.length ? Math.max(...list.map((t: { track_number: number }) => t.track_number)) + 1 : 1;
  const { data: track, error } = await db
    .from("rights_tracks")
    .insert({ release_id: releaseId, track_number: number, title })
    .select("id")
    .single();
  if (error || !track) back(path, friendlyDbError(error?.message ?? ""));

  let exclusive = false;
  if (list.length) {
    const first = list[0].id;
    const [w, m, ci] = await Promise.all([
      db.from("rights_writer_splits").select("person_id,role,share").eq("track_id", first),
      db.from("rights_master_splits").select("person_id,share").eq("track_id", first),
      db.from("rights_registrations").select("status").eq("track_id", first).eq("entity", "content_id").maybeSingle(),
    ]);
    exclusive = Boolean(ci.data && ci.data.status !== "not_applicable");
    await db.rpc("rights_replace_splits", { p_track_id: track.id, p_writers: w.data ?? [], p_masters: m.data ?? [] });
  }
  await db.from("rights_registrations").insert(initialRegistrations([track.id], exclusive));
  revalidatePath(BASE, "layout");
  redirect(`${BASE}/cancion/${track.id}`);
}

// ------------------------------------------------------------------ canciones

export async function updateTrack(form: FormData) {
  await requireAdmin();
  const trackId = id(form.get("id"));
  if (!trackId) back(BASE, "Canción no válida.");
  const path = `${BASE}/cancion/${trackId}`;
  const title = cleanText(form.get("title"), 200);
  if (!title) back(path, "La canción necesita título.");
  const isrc = optionalCode(form, "isrc", normalizeIsrc, "El ISRC");
  const iswc = optionalCode(form, "iswc", normalizeIswc, "El ISWC");
  const durRaw = cleanText(form.get("duration"), 10);
  const duration = durRaw ? parseDuration(durRaw) : null;
  const bad = isrc.error || iswc.error || (durRaw && !duration ? "La duración debe ser como 3:25." : null);
  if (bad) back(path, bad);
  const writers = readSplitRows(form, "writer");
  if (writers.error) back(path, writers.error);
  const masters = readSplitRows(form, "master");
  if (masters.error) back(path, masters.error);

  const db = rightsDb();
  const { error } = await db
    .from("rights_tracks")
    .update({
      title,
      version: cleanText(form.get("version"), 80),
      isrc: isrc.value,
      iswc: iswc.value,
      duration_seconds: duration,
      explicit: form.get("explicit") === "on",
      featured_artists: cleanText(form.get("featured_artists"), 300),
      notes: cleanText(form.get("notes"), 4000),
      updated_at: new Date().toISOString(),
    })
    .eq("id", trackId);
  if (error) back(path, friendlyDbError(error.message));
  const { error: spErr } = await db.rpc("rights_replace_splits", {
    p_track_id: trackId,
    p_writers: writers.rows,
    p_masters: masters.rows,
  });
  if (spErr) back(path, friendlyDbError(spErr.message));

  if (form.get("apply_to_all") === "on") {
    const { data: t } = await db.from("rights_tracks").select("release_id").eq("id", trackId).single();
    const { data: siblings } = await db.from("rights_tracks").select("id").eq("release_id", t?.release_id).neq("id", trackId);
    for (const s of siblings ?? []) {
      const { error: e } = await db.rpc("rights_replace_splits", {
        p_track_id: s.id,
        p_writers: writers.rows,
        p_masters: masters.rows,
      });
      if (e) back(path, friendlyDbError(e.message));
    }
  }
  revalidatePath(BASE, "layout");
  redirect(`${path}?ok=1`);
}

export async function deleteTrack(form: FormData) {
  await requireAdmin();
  const trackId = id(form.get("id"));
  const releaseId = id(form.get("release_id"));
  if (!trackId || !releaseId) back(BASE, "Canción no válida.");
  const { error } = await rightsDb().from("rights_tracks").delete().eq("id", trackId);
  if (error) back(`${BASE}/cancion/${trackId}`, friendlyDbError(error.message));
  revalidatePath(BASE, "layout");
  redirect(`${BASE}/${releaseId}`);
}

// ------------------------------------------------------------------ registros

export async function updateRegistration(form: FormData) {
  await requireAdmin();
  const trackId = id(form.get("track_id"));
  const entity = cleanText(form.get("entity"), 40) as RightsEntityId | null;
  const status = cleanText(form.get("status"), 20);
  const returnTo = cleanText(form.get("return_to"), 200);
  const path = returnTo?.startsWith(BASE) ? returnTo : BASE;
  if (!trackId || !entity || !RIGHTS_ENTITY_IDS.includes(entity)) back(path, "Registro no válido.");
  if (!status || !REGISTRATION_STATUSES.some((s) => s.id === status)) back(path, "Estado no válido.");
  const dateRaw = cleanText(form.get("status_date"), 10);
  const today = new Date().toISOString().slice(0, 10);
  const status_date =
    dateRaw && /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : status === "pending" ? null : today;
  const { error } = await rightsDb()
    .from("rights_registrations")
    .upsert(
      {
        track_id: trackId,
        entity,
        status,
        reference: cleanText(form.get("reference"), 200),
        status_date,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "track_id,entity" },
    );
  if (error) back(path, friendlyDbError(error.message));
  revalidatePath(BASE, "layout");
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
  const { data: tracks, error: tErr } = await db.from("rights_tracks").select("id").eq("release_id", releaseId);
  if (tErr) back(path, friendlyDbError(tErr.message));
  const today = new Date().toISOString().slice(0, 10);
  const reference = cleanText(form.get("reference"), 200);
  const rows = (tracks ?? []).map((t: { id: string }) => ({
    track_id: t.id,
    entity,
    status,
    reference,
    status_date: status === "pending" ? null : today,
    updated_at: new Date().toISOString(),
  }));
  if (rows.length) {
    const { error } = await db.from("rights_registrations").upsert(rows, { onConflict: "track_id,entity" });
    if (error) back(path, friendlyDbError(error.message));
  }
  revalidatePath(BASE, "layout");
  redirect(`${path}?ok=1`);
}
