import React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { byId, listPeople, listReleases, loadBundles } from "@/lib/rights/data";
import {
  addSongToRelease,
  deleteRelease,
  removeSongFromRelease,
  updateRelease,
  updateReleaseRegistrations,
} from "@/lib/rights/actions";
import {
  REGISTRATION_STATUSES,
  RELEASE_TYPES,
  RIGHTS_ENTITIES,
  firstRelease,
  formatDuration,
  missingFor,
  personLabel,
  releaseEntries,
} from "@/lib/rights/model";
import {
  Notice,
  RightsHeader,
  StatusBadge,
  buttonClass,
  cardClass,
  inputClass,
  labelClass,
  param,
  secondaryButtonClass,
} from "@/components/rights/RightsUi";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ReleasePage({
  params,
  searchParams,
}: {
  params: Promise<{ releaseId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { releaseId } = await params;
  const sp = await searchParams;
  if (!UUID.test(releaseId)) notFound();
  const [releases, people] = await Promise.all([listReleases(), listPeople()]);
  const rmap = byId(releases);
  const release = rmap.get(releaseId);
  if (!release) notFound();
  const pmap = byId(people);
  const [bundles, artistSongs] = await Promise.all([
    loadBundles({ releaseId }),
    release.primary_artist_id ? loadBundles({ artistId: release.primary_artist_id }) : Promise.resolve([]),
  ]);
  const entries = releaseEntries(releaseId, bundles);
  const inRelease = new Set(bundles.map((b) => b.song.id));
  const candidates = artistSongs.filter((b) => !inRelease.has(b.song.id));
  const parent = release.parent_release_id ? rmap.get(release.parent_release_id) : undefined;
  const children = releases.filter((r) => r.parent_release_id === release.id);
  const artist = release.primary_artist_id ? pmap.get(release.primary_artist_id) : undefined;
  const exportBase = `/api/admin/registros/${release.id}`;

  return (
    <div className="space-y-8">
      <RightsHeader
        title={release.title}
        subtitle={`${personLabel(artist)} · ${RELEASE_TYPES.find((t) => t.id === release.release_type)?.label} · ${entries.length} canciones · ${release.release_date ?? "sin fecha"}`}
        back={
          release.primary_artist_id
            ? { href: `/admin/registros/artista/${release.primary_artist_id}`, label: artist?.stage_name || artist?.legal_name || "Artista" }
            : { href: "/admin/registros", label: "Registros" }
        }
      >
        <a href={`${exportBase}?formato=hoja`} target="_blank" rel="noopener" className={secondaryButtonClass}>
          Hoja de registro
        </a>
        <a href={`${exportBase}?formato=splits`} target="_blank" rel="noopener" className={secondaryButtonClass}>
          Split sheets para firmar
        </a>
        <a href={`${exportBase}?formato=obras`} className={secondaryButtonClass}>
          CSV obras (BMI · MLC · publishing)
        </a>
        <a href={`${exportBase}?formato=grabaciones`} className={secondaryButtonClass}>
          CSV grabaciones (SoundExchange · Symphonic)
        </a>
      </RightsHeader>

      <Notice error={param(sp.error)} ok={param(sp.ok) ? "Guardado." : undefined} />

      {(parent || children.length > 0) && (
        <section className={`${cardClass} text-sm`}>
          {parent && (
            <p className="text-zinc-300">
              Single adelanto de{" "}
              <Link href={`/admin/registros/${parent.id}`} className="text-purple-300 hover:underline">
                {parent.title}
              </Link>{" "}
              ({parent.release_date ?? "sin fecha"}).
            </p>
          )}
          {children.length > 0 && (
            <>
              <p className="text-zinc-300">Calendario de singles antes del proyecto:</p>
              <ul className="mt-2 space-y-1">
                {[...children]
                  .sort((a, b) => (a.release_date ?? "").localeCompare(b.release_date ?? ""))
                  .map((c) => (
                    <li key={c.id}>
                      <span className="mr-3 font-mono text-xs text-purple-300">{c.release_date ?? "sin fecha"}</span>
                      <Link href={`/admin/registros/${c.id}`} className="text-white hover:text-purple-300">
                        {c.title}
                      </Link>
                    </li>
                  ))}
                <li>
                  <span className="mr-3 font-mono text-xs text-emerald-300">{release.release_date ?? "sin fecha"}</span>
                  <span className="text-white">{release.title} completo</span>
                </li>
              </ul>
            </>
          )}
        </section>
      )}

      <section className={`${cardClass} overflow-x-auto`}>
        <h2 className="text-sm font-semibold text-white">Estado por canción y entidad</h2>
        <p className="mt-1 text-xs text-zinc-400">Pulsa una canción para completar sus datos y marcar cada registro.</p>
        <table className="mt-4 w-full min-w-[900px] text-left text-sm">
          <thead className="text-[11px] text-zinc-500">
            <tr>
              <th className="py-2 pr-3 font-medium">#</th>
              <th className="py-2 pr-3 font-medium">Canción</th>
              {RIGHTS_ENTITIES.map((e) => (
                <th key={e.id} className="py-2 pr-2 font-medium">
                  {e.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06]">
            {entries.map(({ bundle: b, track_number }) => (
              <tr key={b.song.id}>
                <td className="py-2 pr-3 text-zinc-500">{track_number}</td>
                <td className="py-2 pr-3">
                  <Link href={`/admin/registros/cancion/${b.song.id}`} className="text-white hover:text-purple-300">
                    {b.song.title}
                  </Link>
                  <span className="block font-mono text-[11px] text-zinc-500">
                    {b.song.isrc ?? "sin ISRC"} {b.song.duration_seconds ? `· ${formatDuration(b.song.duration_seconds)}` : ""}
                  </span>
                  <form action={removeSongFromRelease}>
                    <input type="hidden" name="release_id" value={release.id} />
                    <input type="hidden" name="song_id" value={b.song.id} />
                    <button type="submit" className="text-[11px] text-zinc-500 hover:text-red-300">
                      Quitar del lanzamiento
                    </button>
                  </form>
                </td>
                {RIGHTS_ENTITIES.map((e) => {
                  const reg = b.registrations.find((r) => r.entity === e.id);
                  const status = reg?.status ?? "pending";
                  const missing = missingFor(e.id, b, firstRelease(b, rmap), pmap);
                  return (
                    <td key={e.id} className="py-2 pr-2" title={missing.length ? `Falta: ${missing.join(", ")}` : undefined}>
                      <StatusBadge status={status} ready={status === "pending" ? !missing.length : undefined} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <form action={updateReleaseRegistrations} className={`${cardClass} space-y-3`}>
          <h2 className="text-sm font-semibold text-white">Marcar todo el lanzamiento de una vez</h2>
          <p className="text-xs text-zinc-400">Por ejemplo: ya subiste el EP a Symphonic → Symphonic · Enviado.</p>
          <input type="hidden" name="release_id" value={release.id} />
          <div className="grid gap-3 sm:grid-cols-2">
            <select name="entity" required defaultValue="" className={inputClass} aria-label="Entidad">
              <option value="">— Entidad —</option>
              {RIGHTS_ENTITIES.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
            <select name="status" required defaultValue="submitted" className={inputClass} aria-label="Estado">
              {REGISTRATION_STATUSES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          <input name="reference" placeholder="Número de confirmación (opcional)" className={inputClass} />
          <button type="submit" className={buttonClass}>
            Aplicar a todas las canciones
          </button>
        </form>

        <form action={addSongToRelease} className={`${cardClass} space-y-3`}>
          <h2 className="text-sm font-semibold text-white">Añadir una canción</h2>
          <p className="text-xs text-zinc-400">
            Elige una canción del artista, o escribe un título nuevo (copia los splits de la pista 1).
          </p>
          <input type="hidden" name="release_id" value={release.id} />
          <select name="song_id" defaultValue="" className={inputClass} aria-label="Canción existente">
            <option value="">— Canción nueva —</option>
            {candidates.map((b) => (
              <option key={b.song.id} value={b.song.id}>
                {b.song.title}
              </option>
            ))}
          </select>
          <input name="title" placeholder="Título (si es nueva)" className={inputClass} />
          <button type="submit" className={secondaryButtonClass}>
            Añadir canción
          </button>
        </form>
      </div>

      <details className={cardClass}>
        <summary className="cursor-pointer text-sm font-semibold text-white">Datos del lanzamiento</summary>
        <form action={updateRelease} className="mt-4 space-y-4">
          <input type="hidden" name="id" value={release.id} />
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>
              Título
              <input name="title" required defaultValue={release.title} className={inputClass} />
            </label>
            <label className={labelClass}>
              Tipo
              <select name="release_type" defaultValue={release.release_type} className={inputClass}>
                {RELEASE_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelClass}>
              Artista principal
              <select name="primary_artist_id" defaultValue={release.primary_artist_id ?? ""} className={inputClass}>
                <option value="">— Elegir —</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {personLabel(p)}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelClass}>
              Fecha de lanzamiento
              <input type="date" name="release_date" defaultValue={release.release_date ?? ""} className={inputClass} />
            </label>
            <label className={labelClass}>
              Distribuidora
              <input name="distributor" defaultValue={release.distributor} className={inputClass} />
            </label>
            <label className={labelClass}>
              Sello
              <input name="label" defaultValue={release.label ?? ""} className={inputClass} />
            </label>
            <label className={labelClass}>
              UPC
              <input name="upc" defaultValue={release.upc ?? ""} className={inputClass} />
            </label>
            <label className={labelClass}>
              Género
              <input name="genre" defaultValue={release.genre ?? ""} className={inputClass} />
            </label>
            <label className={labelClass}>
              Idioma
              <input name="language" defaultValue={release.language ?? ""} className={inputClass} />
            </label>
          </div>
          <label className={labelClass}>
            Notas
            <textarea name="notes" rows={2} defaultValue={release.notes ?? ""} className={inputClass} />
          </label>
          <button type="submit" className={buttonClass}>
            Guardar
          </button>
        </form>
      </details>

      <details className={cardClass}>
        <summary className="cursor-pointer text-sm text-zinc-400">Borrar lanzamiento</summary>
        <form action={deleteRelease} className="mt-3 flex flex-wrap gap-2">
          <input type="hidden" name="id" value={release.id} />
          <input name="confirm" placeholder="Escribe BORRAR" className={`${inputClass} max-w-xs`} />
          <button type="submit" className="rounded-lg border border-red-500/40 px-4 py-2 text-sm text-red-200 hover:bg-red-500/10">
            Borrar lanzamiento (las canciones se conservan)
          </button>
        </form>
      </details>
    </div>
  );
}
