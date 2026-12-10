import React from "react";
import Link from "next/link";
import { byId, listPeople, listReleases, loadBundles } from "@/lib/rights/data";
import { RELEASE_TYPES, firstRelease, missingFor, personLabel, songStatus, type SongBundle } from "@/lib/rights/model";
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
  const pmap = byId(people);
  const rmap = byId(releases);
  const today = new Date().toISOString().slice(0, 10);

  let pending = 0;
  let ready = 0;
  let done = 0;
  const perArtist = new Map<string, { songs: number; espera: number; programadas: number; lanzadas: number }>();
  for (const b of bundles) {
    const stat = perArtist.get(b.song.artist_id) ?? { songs: 0, espera: 0, programadas: 0, lanzadas: 0 };
    stat.songs++;
    const st = songStatus(b, rmap, today).id;
    if (st === "lanzada") stat.lanzadas++;
    else if (st === "programada") stat.programadas++;
    else stat.espera++;
    perArtist.set(b.song.artist_id, stat);
    const release = firstRelease(b, rmap);
    for (const reg of b.registrations) {
      if (reg.status === "not_applicable") continue;
      if (reg.status !== "pending") done++;
      else {
        pending++;
        if (!missingFor(reg.entity, b, release, pmap).length) ready++;
      }
    }
  }
  const artists = people.filter((p) => p.is_artist || perArtist.has(p.id));
  const upcoming = releases.filter((r) => r.release_date && r.release_date >= today).slice(0, 12);

  const matches: SongBundle[] = q
    ? bundles.filter((b) => {
        const artist = pmap.get(b.song.artist_id);
        const hay = [
          b.song.title,
          b.song.isrc,
          b.song.iswc,
          b.song.featured_artists,
          artist?.legal_name,
          artist?.stage_name,
          ...b.releases.flatMap((l) => [rmap.get(l.release_id)?.title, rmap.get(l.release_id)?.upc]),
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
        title="Canciones y registros"
        subtitle="Del beat a la canción, del single al EP, y sus registros en BMI, The MLC, SoundExchange, Symphonic y los demás."
      >
        <Link href="/admin/registros/personas" className={secondaryButtonClass}>
          Personas ({people.length})
        </Link>
        <Link href="/admin/registros/nuevo" className={buttonClass}>
          Lanzamiento rápido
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
            {matches.map((b) => (
              <li key={b.song.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <Link href={`/admin/registros/cancion/${b.song.id}`} className="text-white hover:text-purple-300">
                  {b.song.title}
                </Link>
                <span className="text-xs text-zinc-400">
                  {personLabel(pmap.get(b.song.artist_id))} · {b.song.isrc ?? "sin ISRC"} · {songStatus(b, rmap, today).label}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-white">Artistas</h2>
        {!artists.length && (
          <div className={`${cardClass} text-sm text-zinc-400`}>
            Empieza en{" "}
            <Link href="/admin/registros/personas" className="text-purple-300 underline">
              Personas
            </Link>
            : añade a cada artista (marca “Es artista”) y a ti como productor por defecto.
          </div>
        )}
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {artists.map((a) => {
            const stat = perArtist.get(a.id) ?? { songs: 0, espera: 0, programadas: 0, lanzadas: 0 };
            return (
              <li key={a.id}>
                <Link href={`/admin/registros/artista/${a.id}`} className={`${cardClass} block hover:border-purple-500/40`}>
                  <p className="font-semibold text-white">{a.stage_name || a.legal_name}</p>
                  <p className="mt-1 text-xs text-zinc-400">
                    {stat.songs} canciones · {stat.espera} en espera · {stat.programadas} programadas · {stat.lanzadas} lanzadas
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-white">Próximos lanzamientos</h2>
        {!upcoming.length && <p className="text-sm text-zinc-500">No hay lanzamientos con fecha futura.</p>}
        <ul className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08] bg-[#0e0e14]">
          {upcoming.map((r) => (
            <li key={r.id}>
              <Link href={`/admin/registros/${r.id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-white/[0.03]">
                <span className="text-sm text-white">
                  <span className="mr-3 font-mono text-xs text-purple-300">{r.release_date}</span>
                  {r.title}
                </span>
                <span className="text-xs text-zinc-400">
                  {personLabel(r.primary_artist_id ? pmap.get(r.primary_artist_id) : undefined)} ·{" "}
                  {RELEASE_TYPES.find((t) => t.id === r.release_type)?.label}
                  {r.parent_release_id ? ` · adelanto de ${rmap.get(r.parent_release_id)?.title ?? "proyecto"}` : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
