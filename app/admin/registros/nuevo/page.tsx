import React from "react";
import Link from "next/link";
import { listPeople } from "@/lib/rights/data";
import { createRelease } from "@/lib/rights/actions";
import { BEAT_DEALS, RELEASE_TYPES, personLabel } from "@/lib/rights/model";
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

export default async function NuevoLanzamientoPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const people = await listPeople();

  return (
    <div className="space-y-8">
      <RightsHeader
        title="Lanzamiento rápido"
        subtitle="Para un EP con canciones nuevas: los splits que pongas aquí se copian a todas. Para canciones que ya existen, usa el planificador en la página del artista."
        back={{ href: "/admin/registros", label: "Registros" }}
      />
      <Notice error={param(sp.error)} />

      {!people.length && (
        <p className={`${cardClass} text-sm text-amber-200`}>
          Primero añade al artista y a los compositores en{" "}
          <Link href="/admin/registros/personas" className="underline">
            Personas
          </Link>
          .
        </p>
      )}

      <form action={createRelease} className="space-y-6">
        <section className={`${cardClass} space-y-4`}>
          <h2 className="text-sm font-semibold text-white">1. El lanzamiento</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>
              Título *
              <input name="title" required className={inputClass} />
            </label>
            <label className={labelClass}>
              Tipo
              <select name="release_type" defaultValue="ep" className={inputClass}>
                {RELEASE_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelClass}>
              Artista principal *
              <select name="primary_artist_id" required defaultValue="" className={inputClass}>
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
              <input type="date" name="release_date" className={inputClass} />
            </label>
            <label className={labelClass}>
              Distribuidora
              <input name="distributor" defaultValue="Symphonic" className={inputClass} />
            </label>
            <label className={labelClass}>
              Sello (label)
              <input name="label" placeholder="RGodbeat" className={inputClass} />
            </label>
            <label className={labelClass}>
              UPC (si ya lo tienes)
              <input name="upc" inputMode="numeric" className={inputClass} />
            </label>
            <label className={labelClass}>
              Género
              <input name="genre" placeholder="Trap, R&B, Afrobeat…" className={inputClass} />
            </label>
          </div>
        </section>

        <section className={`${cardClass} space-y-3`}>
          <h2 className="text-sm font-semibold text-white">2. Canciones</h2>
          <label className={labelClass}>
            Una por línea, en orden *
            <textarea name="tracks" rows={6} required placeholder={"Intro\nCanción 2\nCanción 3"} className={inputClass} />
          </label>
        </section>

        <section className={`${cardClass} space-y-3`}>
          <h2 className="text-sm font-semibold text-white">3. Compositores (obra) — para todo el EP</h2>
          <p className="text-xs text-zinc-400">
            Quién escribió letra y música y qué porcentaje tiene cada uno. Si una canción es distinta, la cambias después
            en esa canción.
          </p>
          <SplitFields kind="writer" people={people} rows={[]} extraRows={4} />
        </section>

        <section className={`${cardClass} space-y-3`}>
          <h2 className="text-sm font-semibold text-white">4. Dueños del máster (grabación)</h2>
          <SplitFields kind="master" people={people} rows={[]} extraRows={2} />
          <label className={labelClass}>
            Tipo de beats (decide si aplica YouTube Content ID)
            <select name="beat_deal" defaultValue="propio" className={inputClass}>
              {BEAT_DEALS.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
        </section>

        <button type="submit" className={buttonClass}>
          Crear lanzamiento y sus registros
        </button>
      </form>
    </div>
  );
}
