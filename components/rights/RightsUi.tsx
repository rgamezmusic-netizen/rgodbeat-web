import React from "react";
import Link from "next/link";
import {
  WRITER_ROLES,
  personLabel,
  type MasterSplit,
  type RegistrationStatus,
  type RightsPerson,
  type WriterSplit,
} from "@/lib/rights/model";

export const inputClass =
  "mt-1 w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-purple-400 focus:outline-none";
export const labelClass = "block text-xs font-medium text-zinc-400";
export const buttonClass =
  "inline-flex min-h-10 items-center justify-center rounded-lg bg-purple-500 px-4 py-2 text-sm font-semibold text-white hover:bg-purple-400 transition-colors";
export const secondaryButtonClass =
  "inline-flex min-h-10 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] px-4 py-2 text-sm text-zinc-200 hover:bg-white/[0.08] transition-colors";
export const cardClass = "rounded-2xl border border-white/[0.08] bg-[#0e0e14] p-5";

export function RightsHeader({
  title,
  subtitle,
  back,
  children,
}: {
  title: string;
  subtitle?: string;
  back?: { href: string; label: string };
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 border-b border-white/[0.08] pb-6 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {back && (
          <Link href={back.href} className="text-xs text-zinc-400 hover:text-white">
            ← {back.label}
          </Link>
        )}
        <p className="mt-2 text-[11px] font-mono uppercase tracking-[0.22em] text-purple-400">Registros</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-zinc-400">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function Notice({ error, ok }: { error?: string; ok?: string }) {
  if (error)
    return (
      <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
        {error}
      </p>
    );
  if (ok)
    return (
      <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
        {ok}
      </p>
    );
  return null;
}

const STATUS_STYLE: Record<RegistrationStatus, string> = {
  pending: "bg-amber-500/15 text-amber-200 border-amber-500/30",
  submitted: "bg-sky-500/15 text-sky-200 border-sky-500/30",
  confirmed: "bg-emerald-500/15 text-emerald-200 border-emerald-500/30",
  not_applicable: "bg-white/[0.03] text-zinc-500 border-white/10",
};
const STATUS_LABEL: Record<RegistrationStatus, string> = {
  pending: "Pendiente",
  submitted: "Enviado",
  confirmed: "Confirmado",
  not_applicable: "No aplica",
};

export function StatusBadge({ status, ready }: { status: RegistrationStatus; ready?: boolean }) {
  const text = status === "pending" && ready !== undefined ? (ready ? "Listo para enviar" : "Faltan datos") : STATUS_LABEL[status];
  const style =
    status === "pending" && ready ? "bg-purple-500/15 text-purple-200 border-purple-500/30" : STATUS_STYLE[status];
  return <span className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-medium ${style}`}>{text}</span>;
}

/** Filas de splits editables: persona + (rol) + porcentaje. */
export function SplitFields({
  kind,
  people,
  rows,
  extraRows = 3,
}: {
  kind: "writer" | "master";
  people: RightsPerson[];
  rows: (WriterSplit | MasterSplit)[];
  extraRows?: number;
}) {
  const count = Math.min(10, Math.max(rows.length + extraRows, 2));
  return (
    <div className="space-y-2">
      {Array.from({ length: count }, (_, i) => {
        const row = rows[i];
        return (
          <div key={i} className="grid grid-cols-[1fr_88px] gap-2 sm:grid-cols-[1fr_200px_88px]">
            <select name={`${kind}_person_${i}`} defaultValue={row?.person_id ?? ""} className={inputClass} aria-label="Persona">
              <option value="">— Persona —</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {personLabel(p)}
                </option>
              ))}
            </select>
            {kind === "writer" ? (
              <select
                name={`writer_role_${i}`}
                defaultValue={(row as WriterSplit | undefined)?.role ?? "CA"}
                className={`${inputClass} col-span-2 sm:col-span-1 sm:order-none order-last`}
                aria-label="Rol"
              >
                {WRITER_ROLES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            ) : (
              <span className="hidden sm:block" />
            )}
            <input
              name={`${kind}_share_${i}`}
              defaultValue={row ? String(row.share) : ""}
              inputMode="decimal"
              placeholder="%"
              className={inputClass}
              aria-label="Porcentaje"
            />
          </div>
        );
      })}
      <p className="text-xs text-zinc-500">Deben sumar 100%. Deja vacías las filas que no uses.</p>
    </div>
  );
}

export function param(value: string | string[] | undefined): string | undefined {
  const v = Array.isArray(value) ? value[0] : value;
  return v ? v.slice(0, 300) : undefined;
}
