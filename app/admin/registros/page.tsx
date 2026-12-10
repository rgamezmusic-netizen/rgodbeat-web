import React from "react";
import Link from "next/link";
import { listPeople, listReleases, loadBundles, peopleMap } from "@/lib/rights/data";
import { RELEASE_TYPES, missingFor, personLabel, type TrackBundle } from "@/lib/rights/model";
import { Notice, RightsHeader, buttonClass, cardClass, inputClass, param, secondaryButtonClass } from "@/components/rights/RightsUi";

export const dynamic = "force-dynamic";

export default async function RegistrosPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const q = param(sp.q)?.trim().toLowerCase() ?? "";
  const [people, releases, bundles] = await Promise.all([listPeople(), listReleases(), loadBundles()]);
  const pmap = peopleMap(people);
  const releaseById = new Map(releases.map((r) => [r.id, r]));

  let pending = 0;
  let ready = 0;
  let done = 0;
  const perRelease = new Map<string, { tracks: number; done: number; total: number; ready: number }>();
  for (const b of bundles) {
    const release = releaseById.get(b.track.release_id);
    if (!release) continue;
    const stat = perRelease.get(release.id) ?? { tracks: 0, done: 0, total: 0, ready: 0 };
    stat.tracks++;
    for (const reg of b.registrations) {
      if (reg.status === "not_applicable") continue;
      stat.total++;
      if (reg.status === "confirmed" || reg.status === "submitted") {
        stat.done++;
        done++;
      } else {
        pending++;
        if (!missingFor(reg.entity, b, release, pmap).length) {
          ready++;
          stat.ready++;
        }
      }
    }
    perRelease.set(release.id, stat);
  }

  const matches: TrackBundle[] = q
    ? bundles.filter((b) => {
        const release = releaseById.get(b.track.release_id);
        const artist = release?.primary_artist_id ? pmap.get(release.primary_artist_id) : undefined;
        const hay = [
          b.track.title,
          b.track.isrc,
          b.track.iswc,
          b.track.featured_artists,
          release?.title,
          release?.upc,
          artist?.legal_name,
          artist?.stage_name,
          ...b.writers.flatMap((w) => [pmap.get(w.person_id)?.legal_name, pmap.get(w.person_id)?.stage_name]),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      })
    : [];

  return (
    <div className="space-y-8">
      <RightsHeader
        title="Registro de canciones"
        subtitle="Carga cada lanzamiento una vez y lleva el estado de BMI, The MLC, SoundExchange, Symphonic y los demás."
      >
        <Link href="/admin/registros/personas" className={secondaryButtonClass}>
          Personas ({people.length})
        </Link>
        <Link href="/admin/registros/nuevo" className={buttonClass}>
          Nuevo lanzamiento
        </Link>
      </RightsHeader>

      <Notice error={param(sp.error)} />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Canciones", bundles.length],
          ["Registros pendientes", pending],
          ["Listos para enviar", ready],
          ["Enviados o confirmados", done],
        ].map(([label, value]) => (
          <div key={label} className={cardClass}>
            <p className="text-xs text-zinc-400">{label}</p>
            <p className="mt-1 text-2xl font-bold text-white">{value}</p>
          </div>
        ))}
      </div>

      <form className="flex gap-2" action="/admin/registros">
        <input
          name="q"
          defaultValue={q}
          placeholder="Buscar por canción, artista, compositor, ISRC, ISWC o UPC"
          className={inputClass}
          aria-label="Buscar"
        />
        <button type="submit" className={secondaryButtonClass}>
          Buscar
        </button>
      </form>

      {q && (
        <section className={cardClass}>
          <h2 className="text-sm font-semibold text-white">
            {matches.length} {matches.length === 1 ? "resultado" : "resultados"} para “{q}”
          </h2>
          <ul className="mt-3 divide-y divide-white/[0.06]">
            {matches.map((b) => {
              const release = releaseById.get(b.track.release_id);
              return (
                <li key={b.track.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <Link href={`/admin/registros/cancion/${b.track.id}`} className="text-white hover:text-purple-300">
                    {b.track.title}
                  </Link>
                  <span className="text-xs text-zinc-400">
                    {release?.title} · {b.track.isrc ?? "sin ISRC"}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-white">Lanzamientos</h2>
        {!releases.length && (
          <div className={`${cardClass} text-sm text-zinc-400`}>
            Todavía no hay lanzamientos. Primero crea a los artistas y compositores en{" "}
            <Link href="/admin/registros/personas" className="text-purple-300 underline">
              Personas
            </Link>
            , luego pulsa “Nuevo lanzamiento”.
          </div>
        )}
        <ul className="grid gap-3 md:grid-cols-2">
          {releases.map((r) => {
            const stat = perRelease.get(r.id) ?? { tracks: 0, done: 0, total: 0, ready: 0 };
            const pct = stat.total ? Math.round((stat.done / stat.total) * 100) : 0;
            return (
              <li key={r.id}>
                <Link href={`/admin/registros/${r.id}`} className={`${cardClass} block hover:border-purple-500/40`}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-white">{r.title}</p>
                      <p className="text-xs text-zinc-400">
                        {personLabel(r.primary_artist_id ? pmap.get(r.primary_artist_id) : undefined)} ·{" "}
                        {RELEASE_TYPES.find((t) => t.id === r.release_type)?.label} · {stat.tracks} canciones
                        {r.release_date ? ` · ${r.release_date}` : ""}
                      </p>
                    </div>
                    <span className="text-sm font-bold text-white">{pct}%</span>
                  </div>
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full bg-emerald-400" style={{ width: `${pct}%` }} />
                  </div>
                  <p className="mt-2 text-xs text-zinc-500">
                    {stat.done} de {stat.total} registros enviados · {stat.ready} listos para enviar
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
