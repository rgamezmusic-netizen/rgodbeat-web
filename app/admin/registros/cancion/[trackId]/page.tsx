import React from "react";
import { notFound } from "next/navigation";
import { getRelease, getTrack, listPeople, loadBundles, peopleMap } from "@/lib/rights/data";
import { deleteTrack, updateRegistration, updateTrack } from "@/lib/rights/actions";
import {
  REGISTRATION_STATUSES,
  RIGHTS_ENTITIES,
  formatDuration,
  formatIswc,
  missingFor,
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

export default async function TrackPage({
  params,
  searchParams,
}: {
  params: Promise<{ trackId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { trackId } = await params;
  const sp = await searchParams;
  if (!UUID.test(trackId)) notFound();
  const track = await getTrack(trackId);
  if (!track) notFound();
  const [release, people, bundles] = await Promise.all([
    getRelease(track.release_id),
    listPeople(),
    loadBundles([track.release_id]),
  ]);
  const bundle = bundles.find((b) => b.track.id === trackId);
  if (!release || !bundle) notFound();
  const pmap = peopleMap(people);
  const path = `/admin/registros/cancion/${trackId}`;

  return (
    <div className="space-y-8">
      <RightsHeader
        title={`${track.track_number}. ${track.title}`}
        subtitle={release.title}
        back={{ href: `/admin/registros/${release.id}`, label: release.title }}
      />
      <Notice error={param(sp.error)} ok={param(sp.ok) ? "Guardado." : undefined} />

      <section className={`${cardClass} space-y-3`}>
        <h2 className="text-sm font-semibold text-white">Registros</h2>
        <ul className="divide-y divide-white/[0.06]">
          {RIGHTS_ENTITIES.map((e) => {
            const reg = bundle.registrations.find((r) => r.entity === e.id);
            const status = reg?.status ?? "pending";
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
                  <StatusBadge status={status} ready={status === "pending" ? !missing.length : undefined} />
                </div>
                {status === "pending" && missing.length > 0 && (
                  <p className="mt-1 text-xs text-amber-200">Falta: {missing.join(" · ")}</p>
                )}
                <form action={updateRegistration} className="mt-2 grid gap-2 sm:grid-cols-[160px_1fr_150px_auto]">
                  <input type="hidden" name="track_id" value={track.id} />
                  <input type="hidden" name="entity" value={e.id} />
                  <input type="hidden" name="return_to" value={path} />
                  <select name="status" defaultValue={status} className={inputClass} aria-label={`Estado en ${e.name}`}>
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

      <form action={updateTrack} className="space-y-6">
        <input type="hidden" name="id" value={track.id} />
        <section className={`${cardClass} space-y-4`}>
          <h2 className="text-sm font-semibold text-white">Datos de la canción</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>
              Título
              <input name="title" required defaultValue={track.title} className={inputClass} />
            </label>
            <label className={labelClass}>
              Versión
              <input name="version" defaultValue={track.version ?? ""} placeholder="Remix, Acústica…" className={inputClass} />
            </label>
            <label className={labelClass}>
              ISRC (te lo da Symphonic)
              <input name="isrc" defaultValue={track.isrc ?? ""} placeholder="USABC2600001" className={`${inputClass} font-mono`} />
            </label>
            <label className={labelClass}>
              ISWC (llega después de registrar en BMI/MLC)
              <input name="iswc" defaultValue={formatIswc(track.iswc)} placeholder="T-123.456.789-0" className={`${inputClass} font-mono`} />
            </label>
            <label className={labelClass}>
              Duración
              <input name="duration" defaultValue={formatDuration(track.duration_seconds)} placeholder="3:25" className={inputClass} />
            </label>
            <label className={labelClass}>
              Artistas invitados (feat.)
              <input name="featured_artists" defaultValue={track.featured_artists ?? ""} className={inputClass} />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm text-zinc-300">
            <input type="checkbox" name="explicit" defaultChecked={track.explicit} className="h-4 w-4" />
            Contenido explícito
          </label>
          <label className={labelClass}>
            Notas (sample, beat licenciado, acuerdos…)
            <textarea name="notes" rows={2} defaultValue={track.notes ?? ""} className={inputClass} />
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

        <div className="flex flex-wrap items-center gap-4">
          <button type="submit" className={buttonClass}>
            Guardar canción
          </button>
          <label className="flex items-center gap-2 text-sm text-zinc-300">
            <input type="checkbox" name="apply_to_all" className="h-4 w-4" />
            Usar estos mismos splits en todo el lanzamiento
          </label>
        </div>
      </form>

      <details className={cardClass}>
        <summary className="cursor-pointer text-sm text-zinc-400">Borrar esta canción</summary>
        <form action={deleteTrack} className="mt-3">
          <input type="hidden" name="id" value={track.id} />
          <input type="hidden" name="release_id" value={release.id} />
          <button type="submit" className="rounded-lg border border-red-500/40 px-4 py-2 text-sm text-red-200 hover:bg-red-500/10">
            Borrar canción
          </button>
        </form>
      </details>
    </div>
  );
}
