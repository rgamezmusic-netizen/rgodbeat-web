// Documentos imprimibles (HTML autónomo): hoja de registro y split sheets.
import {
  RELEASE_TYPES,
  RIGHTS_ENTITIES,
  WRITER_ROLES,
  formatDuration,
  formatIswc,
  missingFor,
  type RightsPerson,
  type RightsRelease,
  type ReleaseEntry,
  type SongBundle,
} from "@/lib/rights/model";

export function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const STYLE = `
  @page { size: letter; margin: 16mm; }
  body { font-family: -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #111827; font-size: 11pt; line-height: 1.45; margin: 24px; }
  h1 { font-size: 18pt; margin: 0 0 4px; }
  h2 { font-size: 13pt; margin: 24px 0 6px; border-bottom: 2px solid #7c3aed; padding-bottom: 4px; }
  h3 { font-size: 11pt; margin: 14px 0 4px; color: #4c1d95; }
  table { border-collapse: collapse; width: 100%; margin: 4px 0 8px; }
  th, td { border: 1px solid #d1d5db; padding: 5px 7px; text-align: left; vertical-align: top; }
  th { background: #f3f4f6; font-size: 9pt; text-transform: uppercase; letter-spacing: .03em; }
  .meta { color: #4b5563; font-size: 10pt; }
  .missing { color: #b45309; font-size: 9.5pt; }
  .ok { color: #047857; font-size: 9.5pt; }
  .page { page-break-after: always; }
  .page:last-child { page-break-after: auto; }
  .sign td { height: 42px; }
  .print { position: fixed; top: 12px; right: 12px; padding: 8px 14px; background: #7c3aed; color: #fff; border: 0; border-radius: 8px; font-size: 11pt; cursor: pointer; }
  code { font-family: ui-monospace, Menlo, monospace; }
  @media print { .print { display: none; } body { margin: 0; } }
`;

function shell(title: string, body: string): string {
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(
    title,
  )}</title><style>${STYLE}</style></head><body><button class="print" onclick="window.print()">Imprimir / PDF</button>${body}</body></html>`;
}

function artistName(release: RightsRelease, people: Map<string, RightsPerson>): string {
  const a = release.primary_artist_id ? people.get(release.primary_artist_id) : undefined;
  return a ? a.stage_name || a.legal_name : "";
}

function writersTable(bundle: SongBundle, people: Map<string, RightsPerson>): string {
  if (!bundle.writers.length) return `<p class="missing">Sin compositores todavía.</p>`;
  const rows = bundle.writers
    .map((w) => {
      const p = people.get(w.person_id);
      return `<tr><td>${esc(p?.legal_name)}</td><td>${esc(WRITER_ROLES.find((r) => r.id === w.role)?.label)}</td><td>${esc(
        w.share,
      )}%</td><td>${esc(p?.pro)}</td><td><code>${esc(p?.ipi)}</code></td><td>${esc(p?.publisher_name)}</td><td><code>${esc(
        p?.publisher_ipi,
      )}</code></td></tr>`;
    })
    .join("");
  return `<table><tr><th>Compositor</th><th>Rol</th><th>%</th><th>PRO</th><th>IPI</th><th>Editorial</th><th>IPI editorial</th></tr>${rows}</table>`;
}

function mastersTable(bundle: SongBundle, people: Map<string, RightsPerson>): string {
  if (!bundle.masters.length) return `<p class="missing">Sin dueños del máster todavía.</p>`;
  const rows = bundle.masters
    .map((m) => `<tr><td>${esc(people.get(m.person_id)?.legal_name)}</td><td>${esc(m.share)}%</td></tr>`)
    .join("");
  return `<table><tr><th>Dueño del máster</th><th>%</th></tr>${rows}</table>`;
}

/** Una página por canción con todos los datos que pide cada entidad, listos para copiar. */
export function buildRegistrationSheet(
  release: RightsRelease,
  entries: ReleaseEntry[],
  people: Map<string, RightsPerson>,
): string {
  const type = RELEASE_TYPES.find((t) => t.id === release.release_type)?.label ?? "";
  const head = `<h1>${esc(release.title)}</h1><p class="meta">${esc(artistName(release, people))} · ${esc(type)} · ${esc(
    release.distributor,
  )} · UPC <code>${esc(release.upc ?? "—")}</code> · Fecha ${esc(release.release_date ?? "—")} · Sello ${esc(
    release.label ?? "—",
  )}</p>`;
  const pages = entries
    .map(({ bundle: b, track_number }) => {
      const status = RIGHTS_ENTITIES.map((e) => {
        const reg = b.registrations.find((r) => r.entity === e.id);
        if (reg?.status === "not_applicable") return "";
        const missing = missingFor(e.id, b, release, people);
        const state =
          reg && reg.status !== "pending"
            ? `<span class="ok">${reg.status === "confirmed" ? "Confirmado" : "Enviado"}${
                reg.reference ? ` · ${esc(reg.reference)}` : ""
              }</span>`
            : missing.length
              ? `<span class="missing">Falta: ${esc(missing.join(", "))}</span>`
              : `<span class="ok">Listo para enviar</span>`;
        return `<tr><td>${esc(e.name)}</td><td>${state}</td></tr>`;
      }).join("");
      return `<section class="page">${head}<h2>${esc(track_number)}. ${esc(b.song.title)}${
        b.song.version ? ` (${esc(b.song.version)})` : ""
      }</h2>
      <table><tr><th>ISRC</th><th>ISWC</th><th>Duración</th><th>Explícita</th><th>Feat.</th></tr>
      <tr><td><code>${esc(b.song.isrc ?? "—")}</code></td><td><code>${esc(formatIswc(b.song.iswc) || "—")}</code></td><td>${esc(
        formatDuration(b.song.duration_seconds) || "—",
      )}</td><td>${b.song.explicit ? "Sí" : "No"}</td><td>${esc(b.song.featured_artists ?? "—")}</td></tr></table>
      <h3>Obra (BMI · The MLC · administrador de publishing · Copyright Office PA)</h3>${writersTable(b, people)}
      <h3>Grabación (Symphonic · SoundExchange · Copyright Office SR)</h3>${mastersTable(b, people)}
      <h3>Estado de registros</h3><table><tr><th>Entidad</th><th>Estado</th></tr>${status}</table>
      ${b.song.notes ? `<p class="meta">Notas: ${esc(b.song.notes)}</p>` : ""}</section>`;
    })
    .join("");
  return shell(`Hoja de registro — ${release.title}`, pages || head);
}

/** Split sheet por canción, con líneas de firma para cada compositor y dueño del máster. */
export function buildSplitSheets(
  release: RightsRelease,
  entries: ReleaseEntry[],
  people: Map<string, RightsPerson>,
): string {
  const pages = entries
    .map(({ bundle: b }) => {
      const signers = Array.from(new Set([...b.writers.map((w) => w.person_id), ...b.masters.map((m) => m.person_id)]));
      const signRows = signers
        .map((id) => `<tr><td>${esc(people.get(id)?.legal_name)}</td><td></td><td></td></tr>`)
        .join("");
      return `<section class="page"><h1>Split sheet</h1>
      <p class="meta">Canción: <strong>${esc(b.song.title)}</strong>${b.song.version ? ` (${esc(b.song.version)})` : ""} · Lanzamiento: ${esc(
        release.title,
      )} · Artista: ${esc(artistName(release, people))} · ISRC <code>${esc(b.song.isrc ?? "—")}</code></p>
      <h2>Obra (composición: letra y música)</h2>${writersTable(b, people)}
      <h2>Máster (grabación)</h2>${mastersTable(b, people)}
      <p>Las partes confirman que los porcentajes anteriores son correctos y autorizan a registrarlos en sus sociedades de gestión,
      The MLC, SoundExchange, la distribuidora y la U.S. Copyright Office. Este documento no transfiere derechos más allá de lo indicado.</p>
      <h2>Firmas</h2><table class="sign"><tr><th>Nombre legal</th><th>Firma</th><th>Fecha</th></tr>${signRows}</table></section>`;
    })
    .join("");
  return shell(`Split sheets — ${release.title}`, pages || "<p>Sin canciones.</p>");
}
