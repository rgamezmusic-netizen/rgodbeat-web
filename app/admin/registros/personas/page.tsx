import React from "react";
import Link from "next/link";
import { listPeople } from "@/lib/rights/data";
import { deletePerson, savePerson } from "@/lib/rights/actions";
import { Notice, RightsHeader, buttonClass, cardClass, inputClass, labelClass, param } from "@/components/rights/RightsUi";

export const dynamic = "force-dynamic";

const FIELDS = [
  { name: "legal_name", label: "Nombre legal completo *", placeholder: "Como aparece en BMI y en tu ID" },
  { name: "stage_name", label: "Nombre artístico", placeholder: "RGodbeat" },
  { name: "email", label: "Email", placeholder: "" },
  { name: "pro", label: "Sociedad (PRO)", placeholder: "BMI, ASCAP, SESAC, SACM…" },
  { name: "ipi", label: "IPI / CAE del compositor", placeholder: "9 a 11 dígitos (te lo da tu PRO)" },
  { name: "publisher_name", label: "Editorial (publisher)", placeholder: "Si tiene una" },
  { name: "publisher_ipi", label: "IPI de la editorial", placeholder: "" },
  { name: "administrator_name", label: "Administrador de publishing", placeholder: "Songtrust, Symphonic Publishing…" },
] as const;

export default async function PersonasPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const people = await listPeople();
  const editing = people.find((p) => p.id === param(sp.edit));

  return (
    <div className="space-y-8">
      <RightsHeader
        title="Personas"
        subtitle="Artistas, compositores y productores. Se escriben una sola vez y se reutilizan en todas las canciones."
        back={{ href: "/admin/registros", label: "Registros" }}
      />
      <Notice error={param(sp.error)} />

      <form action={savePerson} className={`${cardClass} space-y-4`}>
        <h2 className="text-sm font-semibold text-white">{editing ? `Editar: ${editing.legal_name}` : "Añadir persona"}</h2>
        {editing && <input type="hidden" name="id" value={editing.id} />}
        <div className="grid gap-4 sm:grid-cols-2">
          {FIELDS.map((f) => (
            <label key={f.name} className={labelClass}>
              {f.label}
              <input
                name={f.name}
                defaultValue={(editing?.[f.name] as string | null) ?? ""}
                placeholder={f.placeholder}
                required={f.name === "legal_name"}
                className={inputClass}
              />
            </label>
          ))}
        </div>
        <div className="flex flex-wrap gap-6">
          <label className="flex items-center gap-2 text-sm text-zinc-300">
            <input type="checkbox" name="is_artist" defaultChecked={editing?.is_artist ?? false} className="h-4 w-4" />
            Es artista (tiene su página de canciones)
          </label>
          <label className="flex items-center gap-2 text-sm text-zinc-300">
            <input
              type="checkbox"
              name="is_default_producer"
              defaultChecked={editing?.is_default_producer ?? false}
              className="h-4 w-4"
            />
            Productor por defecto: se añade solo como compositor del beat con
            <input
              name="default_producer_share"
              defaultValue={String(editing?.default_producer_share ?? 50)}
              inputMode="decimal"
              className="w-16 rounded border border-white/10 bg-black/40 px-2 py-1 text-sm text-white"
              aria-label="Porcentaje del productor"
            />
            %
          </label>
        </div>
        <label className={labelClass}>
          Notas
          <textarea name="notes" rows={2} defaultValue={editing?.notes ?? ""} className={inputClass} />
        </label>
        <div className="flex gap-2">
          <button type="submit" className={buttonClass}>
            {editing ? "Guardar cambios" : "Añadir"}
          </button>
          {editing && (
            <Link href="/admin/registros/personas" className="px-3 py-2 text-sm text-zinc-400">
              Cancelar
            </Link>
          )}
        </div>
      </form>

      <section className={cardClass}>
        <h2 className="text-sm font-semibold text-white">{people.length} personas</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-zinc-500">
              <tr>
                <th className="py-2 pr-3 font-medium">Nombre</th>
                <th className="py-2 pr-3 font-medium">PRO</th>
                <th className="py-2 pr-3 font-medium">IPI</th>
                <th className="py-2 pr-3 font-medium">Editorial</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {people.map((p) => (
                <tr key={p.id}>
                  <td className="py-2 pr-3 text-white">
                    {p.legal_name}
                    {p.stage_name && <span className="block text-xs text-zinc-500">{p.stage_name}</span>}
                    <span className="block text-[11px] text-purple-300">
                      {[p.is_artist && "Artista", p.is_default_producer && `Productor por defecto (${p.default_producer_share}%)`]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </td>
                  <td className="py-2 pr-3 text-zinc-300">{p.pro ?? <span className="text-amber-300">Falta</span>}</td>
                  <td className="py-2 pr-3 font-mono text-xs text-zinc-300">
                    {p.ipi ?? <span className="font-sans text-amber-300">Falta</span>}
                  </td>
                  <td className="py-2 pr-3 text-zinc-300">{p.publisher_name ?? "—"}</td>
                  <td className="py-2 text-right">
                    <div className="flex justify-end gap-3">
                      <Link href={`/admin/registros/personas?edit=${p.id}`} className="text-purple-300 hover:underline">
                        Editar
                      </Link>
                      <form action={deletePerson}>
                        <input type="hidden" name="id" value={p.id} />
                        <button type="submit" className="text-zinc-500 hover:text-red-300">
                          Borrar
                        </button>
                      </form>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
