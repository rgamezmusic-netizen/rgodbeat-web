import React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { byId, listBeats, listPeople, listReleases, loadBundles } from "@/lib/rights/data";
import { createSong, planProject } from "@/lib/rights/actions";
import {
  BEAT_DEALS,
  RELEASE_TYPES,
  SONG_STAGES,
  personLabel,
  songStatus,
  type MasterSplit,
  type WriterSplit,
} from "@/lib/rights/model";
import {
  Notice,
  RightsHeader,
  SplitFields,
  buttonClass,
  cardClass,
  inputClass,
  labelClass,
  param,
} from "@/components/rights/RightsUi";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUS_STYLE: Record<string, string> = {
  en_proceso: "text-zinc-400",
  lista: "text-amber-200",
  programada: "text-sky-200",
  lanzada: "text-emerald-200",
};

export default async function ArtistPage({
  params,
  searchParams,
}: {
  params: Promise<{ personId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { personId } = await params;
  const sp = await searchParams;
  if (!UUID.test(personId)) notFound();
  const [people, releases, bundles, beats] = await Promise.all([
    listPeople(),
    listReleases(),
    loadBundles({ artistId: personId }),
    listBeats(),
  ]);
  const pmap = byId(people);
  const artist = pmap.get(personId);
  if (!artist) notFound();
  const rmap = byId(releases);
  const beatMap = byId(beats);
  const today = new Date().toISOString().slice(0, 10);
  const artistReleases = releases.filter((r) => r.primary_artist_id === personId);
  const unplanned = bundles.filter((b) => !b.releases.length);

  const producer = people.find((p) => p.is_default_producer);
  const writerDefaults: WriterSplit[] =
    producer && producer.id !== artist.id
      ? [
          { person_id: producer.id, role: "C", share: producer.default_producer_share },
          { person_id: artist.id, role: "CA", share: Math.round((100 - producer.default_producer_share) * 1000) / 1000 },
        ].filter((w) => w.share > 0) as WriterSplit[]
      : [{ person_id: artist.id, role: "CA", share: 100 }];
  const masterDefaults: MasterSplit[] = [{ person_id: artist.id, share: 100 }];

  return (
    <div className="space-y-8">
      <RightsHeader
        title={artist.stage_name || artist.legal_name}
        subtitle={`${bundles.length} canciones · ${artistReleases.length} lanzamientos`}
        back={{ href: "/admin/registros", label: "Registros" }}
      />
      <Notice error={param(sp.error)} />

      <section className={`${cardClass} overflow-x-auto`}>
        <h2 className="text-sm font-semibold text-white">Canciones</h2>
        {!bundles.length && <p className="mt-2 text-sm text-zinc-500">Todavía no hay canciones. Crea la primera abajo.</p>}
        {bundles.length > 0 && (
          <table className="mt-3 w-full min-w-[640px] text-left text-sm">
            <thead className="text-xs text-zinc-500">
              <tr>
                <th className="py-2 pr-3 font-medium">Canción</th>
                <th className="py-2 pr-3 font-medium">Estado</th>
                <th className="py-2 pr-3 font-medium">Beat</th>
                <th className="py-2 pr-3 font-medium">Lanzamientos</th>
                <th className="py-2 font-medium">ISRC</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {bundles.map((b) => {
                const st = songStatus(b, rmap, today);
                return (
                  <tr key={b.song.id}>
                    <td className="py-2 pr-3">
                      <Link href={`/admin/registros/cancion/${b.song.id}`} className="text-white hover:text-purple-300">
                        {b.song.title}
                      </Link>
                    </td>
                    <td className={`py-2 pr-3 text-xs ${STATUS_STYLE[st.id]}`}>
                      {st.label}
                      {st.date ? ` · ${st.date}` : ""}
                    </td>
                    <td className="py-2 pr-3 text-xs text-zinc-400">
                      {b.song.beat_id ? beatMap.get(b.song.beat_id)?.title ?? "Beat del catálogo" : "—"}
                    </td>
                    <td className="py-2 pr-3 text-xs text-zinc-400">
                      {b.releases
                        .map((l) => rmap.get(l.release_id))
                        .filter(Boolean)
                        .map((r) => `${r!.title} (${RELEASE_TYPES.find((t) => t.id === r!.release_type)?.label})`)
                        .join(" · ") || "—"}
                    </td>
                    <td className="py-2 font-mono text-xs text-zinc-400">{b.song.isrc ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <form action={createSong} className={`${cardClass} space-y-4`}>
        <h2 className="text-sm font-semibold text-white">Nueva canción</h2>
        <input type="hidden" name="artist_id" value={artist.id} />
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>
            Título *
            <input name="title" required className={inputClass} />
          </label>
          <label className={labelClass}>
            Estado
            <select name="stage" defaultValue="en_proceso" className={inputClass}>
              {SONG_STAGES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className={labelClass}>
            Beat del catálogo
            <select name="beat_id" defaultValue="" className={inputClass}>
              <option value="">— Sin beat del catálogo —</option>
              {beats.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                  {b.bpm ? ` · ${b.bpm} BPM` : ""}
                  {b.musical_key ? ` · ${b.musical_key}` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className={labelClass}>
            Tipo de beat
            <select name="beat_deal" defaultValue="propio" className={inputClass}>
              {BEAT_DEALS.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="space-y-2">
          <p className="text-xs font-medium text-zinc-400">
            Compositores (ya viene tu parte de productor{producer ? ` como ${personLabel(producer)}` : ""}; ajústala si cambia)
          </p>
          <SplitFields kind="writer" people={people} rows={writerDefaults} extraRows={2} />
        </div>
        <div className="space-y-2">
          <p className="text-xs font-medium text-zinc-400">Dueños del máster</p>
          <SplitFields kind="master" people={people} rows={masterDefaults} extraRows={1} />
        </div>
        <label className={labelClass}>
          Letra (para el video lyric y la Copyright Office)
          <textarea name="lyrics" rows={4} className={inputClass} />
        </label>
        <button type="submit" className={buttonClass}>
          Crear canción
        </button>
      </form>

      <form action={planProject} className={`${cardClass} space-y-4`}>
        <h2 className="text-sm font-semibold text-white">Planificar singles + EP/álbum</h2>
        <p className="text-xs text-zinc-400">
          Marca las canciones y su orden. Las primeras salen como singles antes del proyecto, una cada tantas semanas, y
          después sale el proyecto completo con todas (mismo ISRC, los streams se suman). En Spotify: 4 a 6 canciones y
          menos de 30 minutos es EP; 7 o más es álbum.
        </p>
        <input type="hidden" name="artist_id" value={artist.id} />
        {!bundles.length && <p className="text-sm text-zinc-500">Primero crea canciones.</p>}
        <ul className="space-y-1">
          {[...unplanned, ...bundles.filter((b) => b.releases.length)].map((b, i) => (
            <li key={b.song.id} className="flex items-center gap-3 text-sm text-zinc-200">
              <input type="checkbox" name="song" value={b.song.id} defaultChecked={!b.releases.length && b.song.stage === "lista"} className="h-4 w-4" />
              <input
                name={`order_${b.song.id}`}
                defaultValue={String(i + 1)}
                inputMode="numeric"
                className="w-14 rounded border border-white/10 bg-black/40 px-2 py-1 text-sm text-white"
                aria-label={`Orden de ${b.song.title}`}
              />
              <span>{b.song.title}</span>
              <span className="text-xs text-zinc-500">{songStatus(b, rmap, today).label}</span>
            </li>
          ))}
        </ul>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className={labelClass}>
            Título del proyecto *
            <input name="title" required className={inputClass} />
          </label>
          <label className={labelClass}>
            Tipo
            <select name="release_type" defaultValue="ep" className={inputClass}>
              {RELEASE_TYPES.filter((t) => t.id !== "single").map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <label className={labelClass}>
            Fecha del proyecto completo *
            <input type="date" name="release_date" required className={inputClass} />
          </label>
          <label className={labelClass}>
            ¿Cuántos singles antes?
            <input name="singles" type="number" min={0} max={20} defaultValue={3} className={inputClass} />
          </label>
          <label className={labelClass}>
            Semanas entre singles
            <input name="interval_weeks" type="number" min={1} max={26} defaultValue={4} className={inputClass} />
          </label>
          <label className={labelClass}>
            Distribuidora
            <input name="distributor" defaultValue="Symphonic" className={inputClass} />
          </label>
        </div>
        <button type="submit" className={buttonClass}>
          Crear calendario
        </button>
      </form>

      <section className={cardClass}>
        <h2 className="text-sm font-semibold text-white">Lanzamientos</h2>
        <ul className="mt-3 divide-y divide-white/[0.06]">
          {artistReleases.map((r) => (
            <li key={r.id}>
              <Link href={`/admin/registros/${r.id}`} className="flex flex-wrap justify-between gap-2 py-2 text-sm hover:text-purple-300">
                <span className="text-white">{r.title}</span>
                <span className="text-xs text-zinc-400">
                  {RELEASE_TYPES.find((t) => t.id === r.release_type)?.label} · {r.release_date ?? "sin fecha"}
                  {r.parent_release_id ? ` · adelanto de ${rmap.get(r.parent_release_id)?.title ?? "proyecto"}` : ""}
                </span>
              </Link>
            </li>
          ))}
          {!artistReleases.length && <li className="py-2 text-sm text-zinc-500">Sin lanzamientos todavía.</li>}
        </ul>
      </section>
    </div>
  );
}
