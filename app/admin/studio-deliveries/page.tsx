import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { requireAdminAuth } from '@/lib/auth/server';
import { DELIVERY_UUID, type StudioDelivery } from '@/lib/studio/deliveries/model';
import { listDeliveries, readDelivery } from '@/lib/studio/deliveries/storage';
import { deliveryEmailConfigured, deliveryRecipient, notifyDelivery } from '@/lib/studio/deliveries/notification';

export const dynamic = 'force-dynamic';

async function retryEmail(id: string) {
  'use server';
  await requireAdminAuth('/admin/studio-deliveries');
  if (!DELIVERY_UUID.test(id)) return;
  await notifyDelivery(id);
  revalidatePath('/admin/studio-deliveries');
}

export default async function StudioDeliveriesPage({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string; delivery?: string; account?: string }>;
}) {
  await requireAdminAuth('/admin/studio-deliveries');
  const query = await searchParams;
  let result: Awaited<ReturnType<typeof listDeliveries>> = { deliveries: [] };
  let error = '';

  try {
    if (query.delivery) {
      const stored = DELIVERY_UUID.test(query.delivery) ? await readDelivery(query.delivery) : null;
      if (!stored?.delivery.receivedAt) error = 'No se encontró esa entrega recibida.';
      else result.deliveries = [stored.delivery];
    } else {
      result = await listDeliveries(query.cursor && query.cursor.length < 2048 ? query.cursor : undefined);
    }
  } catch {
    error = 'No se pudo consultar el almacenamiento de entregas. Intenta actualizar la página.';
  }

  const emailReady = deliveryEmailConfigured();

  // Group deliveries by account (contactEmail) so RG Drive stays cleanly organized by creator
  const grouped = new Map<string, { accountLabel: string; email: string; items: StudioDelivery[] }>();
  for (const delivery of result.deliveries) {
    const emailKey = (delivery.contactEmail || 'sin-correo').trim().toLowerCase();
    const existing = grouped.get(emailKey);
    if (existing) {
      existing.items.push(delivery);
    } else {
      grouped.set(emailKey, {
        accountLabel: delivery.artistName || emailKey,
        email: delivery.contactEmail || emailKey,
        items: [delivery],
      });
    }
  }
  const accountGroups = Array.from(grouped.entries());
  const activeAccount = query.account?.trim().toLowerCase() || '';
  const visibleGroups = activeAccount
    ? accountGroups.filter(([key]) => key === activeAccount)
    : accountGroups;

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold text-white">RG Drive — Melodías y Stems Recibidos</h1>
        <p className="text-sm text-zinc-400">
          Organizado por cuenta de artista. Escucha cada capa directo aquí y descarga solo los WAV que necesites para Ableton o tus samples.
        </p>
        <p className="text-xs text-zinc-500">
          Avisos a {deliveryRecipient()}: {emailReady ? 'correo configurado' : 'pendiente de configurar; todas las entregas se guardan aquí'}.
        </p>
        <div className="flex flex-wrap gap-3 text-xs text-amber-300 pt-1">
          <Link href="/admin/studio-deliveries" className="hover:underline">Ver todas las cuentas ({accountGroups.length})</Link>
          <a href={query.delivery ? `/admin/studio-deliveries?delivery=${encodeURIComponent(query.delivery)}` : '/admin/studio-deliveries'} className="hover:underline">
            Actualizar bandeja
          </a>
        </div>
      </div>

      {/* Quick folder pills by account */}
      {accountGroups.length > 1 && (
        <div className="flex flex-wrap gap-2">
          <Link
            href="/admin/studio-deliveries"
            className={`px-3 py-1.5 rounded-full text-xs font-mono border transition-colors ${
              !activeAccount
                ? 'bg-purple-600/30 border-purple-400 text-purple-100 font-bold'
                : 'bg-white/[0.03] border-white/10 text-zinc-300 hover:bg-white/10'
            }`}
          >
            Todas ({result.deliveries.length})
          </Link>
          {accountGroups.map(([key, group]) => (
            <Link
              key={key}
              href={`/admin/studio-deliveries?account=${encodeURIComponent(key)}`}
              className={`px-3 py-1.5 rounded-full text-xs font-mono border transition-colors ${
                activeAccount === key
                  ? 'bg-purple-600/30 border-purple-400 text-purple-100 font-bold'
                  : 'bg-white/[0.03] border-white/10 text-zinc-300 hover:bg-white/10'
              }`}
            >
              📁 {group.accountLabel} ({group.items.length})
            </Link>
          ))}
        </div>
      )}

      {error && <p role="alert" className="rounded-lg border border-red-500/30 p-4 text-sm text-red-200">{error}</p>}
      {!error && !visibleGroups.length && (
        <p className="rounded-xl border border-zinc-800 p-6 text-sm text-zinc-400">
          Todavía no hay melodías ni voces recibidas en esta vista.
        </p>
      )}

      {visibleGroups.map(([accountKey, group]) => (
        <section key={accountKey} className="space-y-4 rounded-2xl border border-purple-500/20 bg-white/[0.015] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
            <div>
              <h2 className="text-base font-bold text-white">📁 {group.accountLabel}</h2>
              <p className="text-xs font-mono text-zinc-400">{group.email}</p>
            </div>
            <span className="rounded-full bg-purple-500/15 border border-purple-500/30 px-3 py-1 text-[11px] font-mono text-purple-200">
              {group.items.length} {group.items.length === 1 ? 'entrega' : 'entregas'}
            </span>
          </div>

          <div className="space-y-4">
            {group.items.map(delivery => {
              const root = `/api/admin/studio-deliveries/${delivery.id}/download?file=`;
              const pitch = delivery.project.beatPitchSemitones ?? 0;
              return (
                <article key={delivery.id} className="space-y-4 rounded-xl border border-white/10 bg-[#0d0d13] p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-lg font-bold text-white">{delivery.title}</h3>
                      <p className="mt-0.5 text-xs text-zinc-400">
                        {delivery.artistName} · {new Date(delivery.receivedAt!).toLocaleString('es', { timeZone: 'America/Chicago' })} (Chicago)
                      </p>
                    </div>
                    <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-mono text-emerald-200">
                      {delivery.files.length} {delivery.files.length === 1 ? 'capa WAV' : 'capas WAV'}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2 text-xs font-mono">
                    <span className="px-2.5 py-1 rounded-md bg-white/[0.05] border border-white/10 text-zinc-200">
                      Beat: {delivery.project.beatTitle}
                    </span>
                    <span className="px-2.5 py-1 rounded-md bg-purple-500/15 border border-purple-500/30 text-purple-200">
                      {delivery.project.bpm} BPM
                    </span>
                    <span className="px-2.5 py-1 rounded-md bg-white/[0.05] border border-white/10 text-zinc-200">
                      {delivery.project.key} ({delivery.project.scale})
                    </span>
                    <span className={`px-2.5 py-1 rounded-md border ${
                      pitch !== 0
                        ? 'bg-amber-400/15 border-amber-400/40 text-amber-200 font-bold'
                        : 'bg-white/[0.05] border-white/10 text-zinc-400'
                    }`}>
                      Pitch: {pitch === 0 ? '0 st (Original)' : `${pitch > 0 ? '+' : ''}${pitch} st`}
                    </span>
                    <span className="px-2.5 py-1 rounded-md bg-white/[0.05] border border-white/10 text-zinc-400">
                      {delivery.project.durationSeconds.toFixed(1)} s
                    </span>
                  </div>

                  {delivery.message && (
                    <p className="whitespace-pre-wrap rounded-lg bg-black/40 border border-white/[0.06] p-3 text-sm text-zinc-300">
                      {delivery.message}
                    </p>
                  )}

                  {/* Per-layer preview player + selective WAV download */}
                  <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-black/25">
                    {delivery.files.map(file => (
                      <div key={file.id} className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 space-y-1">
                          <p className="font-semibold text-sm text-zinc-100 truncate">{file.name}</p>
                          <p className="text-[11px] font-mono text-zinc-400">
                            {file.sampleRate / 1000} kHz · 32-bit float · {file.channels === 1 ? 'Mono' : 'Estéreo'} · {(file.bytes / 1_000_000).toFixed(1)} MB
                          </p>
                        </div>
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
                          <audio
                            controls
                            preload="none"
                            src={`${root}${file.id}&preview=1`}
                            className="h-9 w-full sm:w-56"
                          />
                          <a
                            href={`${root}${file.id}`}
                            className="rounded-lg bg-amber-400 px-3.5 py-2 text-center text-xs font-mono font-bold text-black hover:bg-amber-300 transition-colors"
                          >
                            Descargar WAV
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/80 pt-3 text-xs text-zinc-400">
                    <div className="flex flex-wrap gap-4 text-amber-300">
                      <a href={`${root}info`} className="hover:underline">Ficha (.txt)</a>
                      <a href={`${root}metadata`} className="hover:underline">JSON (.json)</a>
                    </div>
                    <div className="flex items-center gap-3">
                      <span>{delivery.notification === 'sent' ? 'Aviso enviado' : 'Aviso pendiente'}</span>
                      {delivery.notification !== 'sent' && (
                        <form action={retryEmail.bind(null, delivery.id)}>
                          <button disabled={!emailReady} className="rounded-lg border border-zinc-700 px-2.5 py-1 text-zinc-200 disabled:opacity-40 cursor-pointer">
                            Reenviar aviso
                          </button>
                        </form>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}

      {result.cursor && (
        <Link
          href={`/admin/studio-deliveries?cursor=${encodeURIComponent(result.cursor)}`}
          className="inline-block rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-200 hover:bg-white/5"
        >
          Ver entregas anteriores →
        </Link>
      )}
    </div>
  );
}
