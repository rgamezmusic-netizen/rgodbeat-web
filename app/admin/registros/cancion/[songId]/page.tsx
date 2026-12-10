import React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { byId, listBeats, listPeople, listReleases, loadBundles } from "@/lib/rights/data";
import { deleteSong, updateRegistration, updateSong } from "@/lib/rights/actions";
import {
  BEAT_DEALS,
  REGISTRATION_STATUSES,
  RELEASE_TYPES,
  RIGHTS_ENTITIES,
  SONG_STAGES,
  firstRelease,
  formatDuration,
  formatIswc,
  missingFor,
  personLabel,
  songStatus,
} from "@/lib/rights/model";
import {
  Notice,
  RightsHeader,
  SplitFields,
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

export default async function SongPage({
  params,
  searchParams,
}: {
  params: Promise<{ songId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { songId } = await params;
  const sp = await searchParams;
  if (!UUID.test(songId)) notFound();
  const [bundles, people, releases, beats] = await Promise.all([
    loadBundles({ songIds: [songId] }),
    listPeople(),
    listReleases(),
    listBeats(),
  ]);
  const bundle = bundles[0];
  if (!bundle) notFound();
  const { song } = bundle;
  const pmap = byId(people);
  const rmap = byId(releases);
  const release = firstRelease(bundle, rmap);
  const artist = pmap.get(song.artist_id);
  const status = songStatus(bundle, rmap);
  const path = `/admin/registros/cancion/${songId}`;

  return (
    <div className="space-y-8">
      <RightsHeader
        title={song.title}
        subtitle={`${personLabel(artist)} · ${status.label}${status.date ? ` · ${status.date}` : ""}`}
        back={{ href: `/admin/registros/artista/${song.artist_id}`, label: artist?.stage_name || artist?.legal_name || "Artista" }}
      />
      <Notice error={param(sp.error)} ok={param(sp.ok) ? "Guardado." : undefined} />

      <section className={cardClass}>
        <h2 className="text-sm font-semibold text-white">Lanzamientos de esta canción</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {bundle.releases.map((l) => {
            const r = rmap.get(l.release_id);
            return r ? (
              <li key={l.release_id}>
                <Link href={`/admin/registros/${r.id}`} className="text-purple-300 hover:underline">
                  {r.title}
                </Link>{" "}
                <span className="text-xs text-zinc-400">
                  {RELEASE_TYPES.find((t) => t.id === r.release_type)?.label} · pista {l.track_number} · {r.release_date ?? "sin fecha"}
                </span>
              </li>
            ) : null;
          })}
          {!bundle.releases.length && (
            <li className="text-zinc-500">En espera: todavía no está en ningún lanzamiento. Prográmala desde la página del artista.</li>
          )}
        </ul>
      </section>

      <section className={`${cardClass} space-y-3`}>
        <h2 className="text-sm font-semibold text-white">Registros</h2>
        <p className="text-xs text-zinc-400">
          Se registra una sola vez por canción, aunque salga como single y luego en el EP.
        </p>
        <ul className="divide-y divide-white/[0.06]">
          {RIGHTS_ENTITIES.map((e) => {
            const reg = bundle.registrations.find((r) => r.entity === e.id);
            const st = reg?.status ?? "pending";
            const missing = missingFor(e.id, bundle, release, pmap);
            return (
              <li key={e.id} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <a href={e.url} target="_blank" rel="noopener" className="text-sm font-medium text-white hover:text-purple-300">
                      {e.name} ↗
                    </a>
                    <span className="ml-2 text-xs text-zinc-500">
                      {e.right} · {e.what}
                    </span>
                  </div>
                  <StatusBadge status={st} ready={st === "pending" ? !missing.length : undefined} />
                </div>
                {st === "pending" && missing.length > 0 && <p className="mt-1 text-xs text-amber-200">Falta: {missing.join(" · ")}</p>}
                <form action={updateRegistration} className="mt-2 grid gap-2 sm:grid-cols-[160px_1fr_150px_auto]">
                  <input type="hidden" name="song_id" value={song.id} />
                  <input type="hidden" name="entity" value={e.id} />
                  <input type="hidden" name="return_to" value={path} />
                  <select name="status" defaultValue={st} className={inputClass} aria-label={`Estado en ${e.name}`}>
                    {REGISTRATION_STATUSES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                  <input
                    name="reference"
                    defaultValue={reg?.reference ?? ""}
                    placeholder="Nº de confirmación / work ID"
                    className={inputClass}
                    aria-label="Referencia"
                  />
                  <input type="date" name="status_date" defaultValue={reg?.status_date ?? ""} className={inputClass} aria-label="Fecha" />
                  <button type="submit" className={secondaryButtonClass}>
                    Guardar
                  </button>
                </form>
              </li>
            );
          })}
        </ul>
      </section>

      <form action={updateSong} className="space-y-6">
        <input type="hidden" name="id" value={song.id} />
        <section className={`${cardClass} space-y-4`}>
          <h2 className="text-sm font-semibold text-white">Datos de la canción</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>
              Título
              <input name="title" required defaultValue={song.title} className={inputClass} />
            </label>
            <label className={labelClass}>
              Estado
              <select name="stage" defaultValue={song.stage} className={inputClass}>
                {SONG_STAGES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelClass}>
              Beat del catálogo
              <select name="beat_id" defaultValue={song.beat_id ?? ""} className={inputClass}>
                <option value="">— Sin beat del catálogo —</option>
                {beats.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelClass}>
              Tipo de beat
              <select name="beat_deal" defaultValue={song.beat_deal ?? ""} className={inputClass}>
                <option value="">— Sin definir —</option>
                {BEAT_DEALS.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelClass}>
              Versión
              <input name="version" defaultValue={song.version ?? ""} placeholder="Remix, Acústica…" className={inputClass} />
            </label>
            <label className={labelClass}>
              Duración
              <input name="duration" defaultValue={formatDuration(song.duration_seconds)} placeholder="3:25" className={inputClass} />
            </label>
            <label className={labelClass}>
              ISRC (te lo da Symphonic)
              <input name="isrc" defaultValue={song.isrc ?? ""} placeholder="USABC2600001" className={`${inputClass} font-mono`} />
            </label>
            <label className={labelClass}>
              ISWC (llega después de registrar en BMI/MLC)
              <input name="iswc" defaultValue={formatIswc(song.iswc)} placeholder="T-123.456.789-0" className={`${inputClass} font-mono`} />
            </label>
            <label className={labelClass}>
              Artistas invitados (feat.)
              <input name="featured_artists" defaultValue={song.featured_artists ?? ""} className={inputClass} />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm text-zinc-300">
            <input type="checkbox" name="explicit" defaultChecked={song.explicit} className="h-4 w-4" />
            Contenido explícito
          </label>
          <label className={labelClass}>
            Letra
            <textarea name="lyrics" rows={8} defaultValue={song.lyrics ?? ""} className={inputClass} />
          </label>
          <label className={labelClass}>
            Notas (samples, acuerdos, permisos…)
            <textarea name="notes" rows={2} defaultValue={song.notes ?? ""} className={inputClass} />
          </label>
        </section>

        <section className={`${cardClass} space-y-3`}>
          <h2 className="text-sm font-semibold text-white">Compositores (obra)</h2>
          <SplitFields kind="writer" people={people} rows={bundle.writers} />
        </section>

        <section className={`${cardClass} space-y-3`}>
          <h2 className="text-sm font-semibold text-white">Dueños del máster</h2>
          <SplitFields kind="master" people={people} rows={bundle.masters} extraRows={1} />
        </section>

        <button type="submit" className={buttonClass}>
          Guardar canción
        </button>
      </form>

      <details className={cardClass}>
        <summary className="cursor-pointer text-sm text-zinc-400">Borrar esta canción</summary>
        <form action={deleteSong} className="mt-3 flex flex-wrap gap-2">
          <input type="hidden" name="id" value={song.id} />
          <input type="hidden" name="artist_id" value={song.artist_id} />
          <input name="confirm" placeholder="Escribe BORRAR" className={`${inputClass} max-w-xs`} />
          <button type="submit" className="rounded-lg border border-red-500/40 px-4 py-2 text-sm text-red-200 hover:bg-red-500/10">
            Borrar canción y sus registros
          </button>
        </form>
      </details>
    </div>
  );
}
