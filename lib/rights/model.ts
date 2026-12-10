// Registro de canciones: reglas puras (sin base de datos) para validar datos,
// decidir qué falta en cada entidad y construir los archivos de exportación.

export const RIGHTS_ENTITIES = [
  {
    id: "symphonic",
    name: "Symphonic",
    right: "Máster",
    what: "Distribución a tiendas y streaming; asigna ISRC y UPC.",
    url: "https://symphonic.com/",
  },
  {
    id: "bmi",
    name: "BMI",
    right: "Obra",
    what: "Regalías de ejecución pública del compositor.",
    url: "https://www.bmi.com/creators",
  },
  {
    id: "mlc",
    name: "The MLC",
    right: "Obra",
    what: "Regalías mecánicas de streaming en EE. UU.",
    url: "https://www.themlc.com/",
  },
  {
    id: "publishing_admin",
    name: "Administrador de publishing",
    right: "Obra",
    what: "Cobra la parte editorial y registra la obra en el mundo.",
    url: "https://symphonic.com/publishing-admin/",
  },
  {
    id: "soundexchange",
    name: "SoundExchange",
    right: "Máster",
    what: "Radio digital no interactiva (SiriusXM, Pandora, webcasts).",
    url: "https://www.soundexchange.com/",
  },
  {
    id: "copyright_pa",
    name: "Copyright Office (obra)",
    right: "Obra",
    what: "Registro legal de la composición en EE. UU.",
    url: "https://www.copyright.gov/registration/performing-arts/",
  },
  {
    id: "copyright_sr",
    name: "Copyright Office (grabación)",
    right: "Máster",
    what: "Registro legal de la grabación en EE. UU.",
    url: "https://www.copyright.gov/registration/sound-recordings/",
  },
  {
    id: "content_id",
    name: "YouTube Content ID",
    right: "Máster",
    what: "Solo canciones con beat exclusivo; nunca beats en lease.",
    url: "https://support.google.com/youtube/answer/9245819?hl=es",
  },
] as const;

export type RightsEntityId = (typeof RIGHTS_ENTITIES)[number]["id"];
export const RIGHTS_ENTITY_IDS = RIGHTS_ENTITIES.map((e) => e.id) as RightsEntityId[];

export const REGISTRATION_STATUSES = [
  { id: "pending", label: "Pendiente" },
  { id: "submitted", label: "Enviado" },
  { id: "confirmed", label: "Confirmado" },
  { id: "not_applicable", label: "No aplica" },
] as const;
export type RegistrationStatus = (typeof REGISTRATION_STATUSES)[number]["id"];

export const WRITER_ROLES = [
  { id: "CA", label: "Compositor y letrista" },
  { id: "C", label: "Compositor (música / beat)" },
  { id: "A", label: "Letrista" },
  { id: "AR", label: "Arreglista" },
  { id: "AD", label: "Adaptador" },
] as const;
export type WriterRole = (typeof WRITER_ROLES)[number]["id"];

export const RELEASE_TYPES = [
  { id: "single", label: "Single" },
  { id: "ep", label: "EP" },
  { id: "album", label: "Álbum" },
] as const;
export type ReleaseType = (typeof RELEASE_TYPES)[number]["id"];

export type RightsPerson = {
  id: string;
  legal_name: string;
  stage_name: string | null;
  email: string | null;
  pro: string | null;
  ipi: string | null;
  publisher_name: string | null;
  publisher_ipi: string | null;
  administrator_name: string | null;
  isni: string | null;
  notes: string | null;
};

export type RightsRelease = {
  id: string;
  title: string;
  release_type: ReleaseType;
  primary_artist_id: string | null;
  label: string | null;
  distributor: string;
  upc: string | null;
  release_date: string | null;
  genre: string | null;
  language: string | null;
  notes: string | null;
};

export type RightsTrack = {
  id: string;
  release_id: string;
  track_number: number;
  title: string;
  version: string | null;
  isrc: string | null;
  iswc: string | null;
  duration_seconds: number | null;
  explicit: boolean;
  featured_artists: string | null;
  notes: string | null;
};

export type WriterSplit = { person_id: string; role: WriterRole; share: number };
export type MasterSplit = { person_id: string; share: number };

export type RegistrationRow = {
  track_id: string;
  entity: RightsEntityId;
  status: RegistrationStatus;
  reference: string | null;
  status_date: string | null;
};

export type TrackBundle = {
  track: RightsTrack;
  writers: WriterSplit[];
  masters: MasterSplit[];
  registrations: RegistrationRow[];
};

// ------------------------------------------------------------------ normalizers

export function cleanText(value: unknown, max = 200): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return null;
  return text.slice(0, max);
}

/** ISRC: CC-XXX-YY-NNNNN, se guarda sin guiones y en mayúsculas. */
export function normalizeIsrc(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.replace(/[\s-]/g, "").toUpperCase();
  return /^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/.test(code) ? code : null;
}

/** ISWC: T-123.456.789-0, se guarda como T1234567890. */
export function normalizeIswc(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.replace(/[\s.\-]/g, "").toUpperCase();
  return /^T[0-9]{10}$/.test(code) ? code : null;
}

/** IPI/CAE: 9 a 11 dígitos (se completan ceros a la izquierda hasta 11). */
export function normalizeIpi(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const digits = value.replace(/[\s.\-]/g, "");
  if (!/^[0-9]{9,11}$/.test(digits)) return null;
  return digits.padStart(11, "0");
}

export function normalizeUpc(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const digits = value.replace(/[\s-]/g, "");
  return /^[0-9]{12,13}$/.test(digits) ? digits : null;
}

/** "3:25" o "205" → segundos. */
export function parseDuration(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;
  const match = /^(?:(\d{1,2}):)?(\d{1,4})$/.exec(text) || /^(\d{1,2}):(\d{2})$/.exec(text);
  if (!match) return null;
  const minutes = match[1] ? Number(match[1]) : 0;
  const seconds = Number(match[2]);
  if (match[1] && seconds >= 60) return null;
  const total = minutes * 60 + seconds;
  return total >= 1 && total <= 7200 ? total : null;
}

export function formatDuration(seconds: number | null): string {
  if (!seconds) return "";
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function formatIswc(code: string | null): string {
  if (!code) return "";
  return `${code.slice(0, 1)}-${code.slice(1, 4)}.${code.slice(4, 7)}.${code.slice(7, 10)}-${code.slice(10)}`;
}

/** Una canción por línea; acepta "1. Título", "1 - Título" o "Título". */
export function parseTrackTitles(value: unknown): string[] {
  if (typeof value !== "string") return [];
  return value
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\d{1,2}\s*[.)\-–]\s*/, "").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .map((line) => line.slice(0, 200))
    .slice(0, 99);
}

export function parseShare(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const n = Number(String(value).replace(",", ".").replace("%", "").trim());
  if (!Number.isFinite(n) || n <= 0 || n > 100) return null;
  return Math.round(n * 1000) / 1000;
}

export function sumShares(rows: { share: number }[]): number {
  return Math.round(rows.reduce((t, r) => t + r.share, 0) * 1000) / 1000;
}

/**
 * Lee filas de splits de un formulario: campos `${prefix}_person_N`, `${prefix}_share_N`
 * y, para compositores, `${prefix}_role_N`. Ignora filas vacías.
 */
export function readSplitRows(
  form: { get(name: string): unknown },
  prefix: "writer" | "master",
  max = 10,
): { rows: (WriterSplit | MasterSplit)[]; error: string | null } {
  const rows: (WriterSplit | MasterSplit)[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < max; i++) {
    const person = cleanText(form.get(`${prefix}_person_${i}`), 64);
    const shareRaw = form.get(`${prefix}_share_${i}`);
    if (!person && (shareRaw === null || String(shareRaw).trim() === "")) continue;
    if (!person) return { rows: [], error: "Hay un porcentaje sin persona." };
    const share = parseShare(shareRaw);
    if (share === null) return { rows: [], error: "Cada persona necesita un porcentaje entre 0 y 100." };
    if (seen.has(person)) return { rows: [], error: "Una persona aparece dos veces en los splits." };
    seen.add(person);
    if (prefix === "writer") {
      const roleRaw = cleanText(form.get(`${prefix}_role_${i}`), 4) || "CA";
      const role = (WRITER_ROLES.find((r) => r.id === roleRaw)?.id ?? "CA") as WriterRole;
      rows.push({ person_id: person, role, share });
    } else {
      rows.push({ person_id: person, share });
    }
  }
  if (rows.length && sumShares(rows) !== 100) {
    const label = prefix === "writer" ? "de la obra" : "del máster";
    return { rows: [], error: `Los splits ${label} suman ${sumShares(rows)}%; deben sumar 100%.` };
  }
  return { rows, error: null };
}

// ------------------------------------------------------------------ readiness

/** Lo que falta para enviar cada canción a cada entidad. Lista vacía = listo. */
export function missingFor(
  entity: RightsEntityId,
  bundle: TrackBundle,
  release: RightsRelease,
  people: Map<string, RightsPerson>,
): string[] {
  const { track, writers, masters } = bundle;
  const missing: string[] = [];
  const writerPeople = writers.map((w) => people.get(w.person_id)).filter(Boolean) as RightsPerson[];
  const needWriters = () => {
    if (!writers.length) missing.push("Splits de compositores");
    else if (sumShares(writers) !== 100) missing.push("Splits de compositores que sumen 100%");
  };
  const needMasters = () => {
    if (!masters.length) missing.push("Dueños del máster");
    else if (sumShares(masters) !== 100) missing.push("Splits del máster que sumen 100%");
  };
  const artist = release.primary_artist_id ? people.get(release.primary_artist_id) : undefined;

  switch (entity) {
    case "symphonic":
      if (!artist) missing.push("Artista principal");
      if (!release.release_date) missing.push("Fecha de lanzamiento");
      if (!track.duration_seconds) missing.push("Duración");
      needWriters();
      break;
    case "bmi":
      needWriters();
      for (const p of writerPeople) {
        if (!p.ipi) missing.push(`IPI de ${p.legal_name}`);
        if (!p.pro) missing.push(`Sociedad (PRO) de ${p.legal_name}`);
      }
      if (!track.isrc) missing.push("ISRC (recomendado)");
      break;
    case "mlc":
    case "publishing_admin":
      needWriters();
      for (const p of writerPeople) if (!p.ipi) missing.push(`IPI de ${p.legal_name}`);
      if (!track.isrc) missing.push("ISRC");
      if (!artist) missing.push("Artista principal");
      break;
    case "soundexchange":
      if (!track.isrc) missing.push("ISRC");
      if (!artist) missing.push("Artista principal");
      if (!release.upc) missing.push("UPC del lanzamiento");
      if (!release.release_date) missing.push("Fecha de lanzamiento");
      needMasters();
      break;
    case "copyright_pa":
      needWriters();
      if (!release.release_date) missing.push("Fecha de publicación");
      break;
    case "copyright_sr":
      needMasters();
      if (!release.release_date) missing.push("Fecha de publicación");
      break;
    case "content_id":
      if (!track.isrc) missing.push("ISRC");
      needMasters();
      break;
  }
  return Array.from(new Set(missing));
}

export function personLabel(person: RightsPerson | undefined): string {
  if (!person) return "Persona eliminada";
  return person.stage_name ? `${person.legal_name} (${person.stage_name})` : person.legal_name;
}

// ------------------------------------------------------------------ exports

export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  // Evita que Excel/Sheets interprete una celda como fórmula.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows: unknown[][]): string {
  return "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

function splitName(legal: string): { first: string; last: string } {
  const parts = legal.trim().split(/\s+/);
  if (parts.length === 1) return { first: "", last: parts[0] };
  return { first: parts.slice(0, -1).join(" "), last: parts[parts.length - 1] };
}

/**
 * Obras: una fila por compositor, la misma forma que usan las cargas masivas de
 * The MLC y los administradores de publishing. Son los datos para copiar en la
 * plantilla oficial de cada entidad, no la plantilla en sí.
 */
export function buildWorksCsv(
  release: RightsRelease,
  bundles: TrackBundle[],
  people: Map<string, RightsPerson>,
): string {
  const artist = release.primary_artist_id ? people.get(release.primary_artist_id) : undefined;
  const artistName = artist ? artist.stage_name || artist.legal_name : "";
  const rows: unknown[][] = [[
    "Work Title", "ISWC", "Writer Last Name", "Writer First Name", "Writer IPI", "Writer Role Code",
    "Writer PRO", "Writer Share %", "Publisher Name", "Publisher IPI", "Administrator Name",
    "Recording Title", "Recording Artist", "ISRC", "Release Title", "UPC", "Duration",
  ]];
  for (const { track, writers } of bundles) {
    for (const w of writers) {
      const p = people.get(w.person_id);
      const name = splitName(p?.legal_name ?? "");
      rows.push([
        track.title, formatIswc(track.iswc), name.last, name.first, p?.ipi ?? "", w.role,
        p?.pro ?? "", w.share, p?.publisher_name ?? "", p?.publisher_ipi ?? "", p?.administrator_name ?? "",
        track.title, artistName, track.isrc ?? "", release.title, release.upc ?? "", formatDuration(track.duration_seconds),
      ]);
    }
  }
  return toCsv(rows);
}

/** Grabaciones: los campos que pide SoundExchange (y que sirven para Symphonic). */
export function buildRecordingsCsv(
  release: RightsRelease,
  bundles: TrackBundle[],
  people: Map<string, RightsPerson>,
): string {
  const artist = release.primary_artist_id ? people.get(release.primary_artist_id) : undefined;
  const artistName = artist ? artist.stage_name || artist.legal_name : "";
  const rows: unknown[][] = [[
    "Track #", "Artist", "Featured Artists", "Song Title", "Version", "ISRC", "Duration", "Explicit",
    "Album Title", "Release Type", "UPC", "Label", "Distributor", "Release Date", "Master Owners",
  ]];
  for (const { track, masters } of bundles) {
    rows.push([
      track.track_number, artistName, track.featured_artists ?? "", track.title, track.version ?? "",
      track.isrc ?? "", formatDuration(track.duration_seconds), track.explicit ? "Yes" : "No",
      release.title, release.release_type.toUpperCase(), release.upc ?? "", release.label ?? "",
      release.distributor, release.release_date ?? "",
      masters.map((m) => `${people.get(m.person_id)?.legal_name ?? "?"} ${m.share}%`).join("; "),
    ]);
  }
  return toCsv(rows);
}

export function slugForFile(text: string): string {
  return (
    text
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase()
      .slice(0, 60) || "lanzamiento"
  );
}
