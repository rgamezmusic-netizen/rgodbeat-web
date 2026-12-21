'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Download, FileArchive, Loader2, Lock, Trash2 } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';

interface TransferPublicInfo {
  id: string;
  sender_name: string;
  title: string;
  note: string | null;
  filename: string;
  file_size: number;
  status: 'uploading' | 'ready' | 'downloaded' | 'deleted' | 'expired';
  download_count: number;
  expires_at: string;
  auto_delete_at: string | null;
}

const fmtBytes = (bytes: number) =>
  bytes >= 1_000_000_000
    ? `${(bytes / 1_000_000_000).toFixed(2)} GB`
    : bytes >= 1_000_000
      ? `${(bytes / 1_000_000).toFixed(1)} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;

export function TransferDownloadClient({
  token,
  embedded = false,
  autoStart = false,
}: {
  token: string;
  embedded?: boolean;
  autoStart?: boolean;
}) {
  const { lang } = useLanguage();
  const isEn = lang === 'en';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [transfer, setTransfer] = useState<TransferPublicInfo | null>(null);
  const [viewerSignedIn, setViewerSignedIn] = useState(false);
  const [viewerEmail, setViewerEmail] = useState<string | null>(null);
  const [canConfirmDelete, setCanConfirmDelete] = useState(false);

  const [downloading, setDownloading] = useState(false);
  const [downloadStarted, setDownloadStarted] = useState(false);
  const [dlProgress, setDlProgress] = useState<number | null>(null);
  const [dlLoadedBytes, setDlLoadedBytes] = useState(0);
  const [dlSpeedMbps, setDlSpeedMbps] = useState(0);
  const [dlNativeFallback, setDlNativeFallback] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmedDeleted, setConfirmedDeleted] = useState(false);
  const autoStartedRef = useRef(false);

  const loadInfo = useCallback(async () => {
    try {
      const res = await fetch(`/api/transfers/${encodeURIComponent(token)}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Este enlace no existe o ya fue eliminado.');
        return;
      }
      setTransfer(data.transfer);
      setViewerSignedIn(Boolean(data.viewerSignedIn));
      setViewerEmail(data.viewerEmail || null);
      setCanConfirmDelete(Boolean(data.canConfirmDelete));
    } catch {
      setError('Error de conexión.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    const t = window.setTimeout(() => void loadInfo(), 0);
    return () => window.clearTimeout(t);
  }, [loadInfo]);

  const handleDownload = useCallback(async () => {
    if (!transfer) return;
    setDownloading(true);
    setError(null);
    setDlProgress(null);
    setDlNativeFallback(false);
    try {
      const res = await fetch(`/api/transfers/${encodeURIComponent(token)}/download`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo iniciar la descarga.');
      }
      setDownloadStarted(true);
      setCanConfirmDelete(true);

      const downloadUrl: string = data.downloadUrl;
      // For files <= 600 MB, attempt streamed download with live % bar + automatic purge on 100%.
      // If R2 CORS is not enabled or file is huge, seamlessly fall back to full-speed native browser download.
      if (transfer.file_size <= 600 * 1024 * 1024 && typeof ReadableStream !== 'undefined') {
        try {
          const startedAt = Date.now();
          const fileRes = await fetch(downloadUrl, { mode: 'cors' });
          if (!fileRes.ok || !fileRes.body) throw new Error('fallback');

          const total = Number(fileRes.headers.get('content-length')) || transfer.file_size;
          const reader = fileRes.body.getReader();
          const chunks: Uint8Array[] = [];
          let received = 0;
          setDlProgress(1);

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              chunks.push(value);
              received += value.byteLength;
              setDlLoadedBytes(received);
              setDlProgress(Math.min(99, Math.max(1, Math.round((received / total) * 100))));
              const elapsed = Math.max(0.2, (Date.now() - startedAt) / 1000);
              setDlSpeedMbps(received / elapsed / 1_000_000);
            }
          }

          setDlProgress(100);
          const blob = new Blob(chunks as BlobPart[], { type: 'application/octet-stream' });
          const blobUrl = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = blobUrl;
          a.download = transfer.filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);

          // Automatically purge from R2 now that 100% of bytes were received!
          await fetch(`/api/transfers/${encodeURIComponent(token)}/confirm`, { method: 'POST' }).catch(() => {});
          setConfirmedDeleted(true);
          return;
        } catch {
          // Seamless fallback to full-speed native Cloudflare R2 browser download
          setDlNativeFallback(true);
          window.location.href = downloadUrl;
          return;
        }
      }

      setDlNativeFallback(true);
      window.location.href = downloadUrl;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error iniciando descarga.');
    } finally {
      setDownloading(false);
    }
  }, [token, transfer]);

  useEffect(() => {
    if (!autoStart || autoStartedRef.current || loading || !viewerSignedIn || !transfer) return;
    if (transfer.status === 'ready') {
      autoStartedRef.current = true;
      const t = window.setTimeout(() => void handleDownload(), 250);
      return () => window.clearTimeout(t);
    }
  }, [autoStart, loading, viewerSignedIn, transfer, handleDownload]);

  async function handleConfirmComplete() {
    setConfirming(true);
    try {
      const res = await fetch(`/api/transfers/${encodeURIComponent(token)}/confirm`, { method: 'POST' });
      if (res.ok) {
        setConfirmedDeleted(true);
        await loadInfo();
      }
    } finally {
      setConfirming(false);
    }
  }

  const redirectPath = encodeURIComponent(`/transfer/${token}`);

  const card = (
    <section
      className={
        embedded
          ? "w-full rounded-2xl border border-amber-400/40 bg-gradient-to-br from-amber-950/25 via-[#101016] to-purple-950/25 p-5 sm:p-6 shadow-2xl space-y-5"
          : "w-full max-w-md rounded-3xl border border-white/10 bg-[#101016] p-6 sm:p-8 shadow-2xl space-y-6"
      }
    >
        <div className="space-y-1 text-center">
          <p className="text-[11px] font-mono uppercase tracking-[0.24em] text-amber-400 font-bold">
            RGODBEAT • RG TRANSFER
          </p>
          <h1 className="text-xl sm:text-2xl font-extrabold text-white">
            {isEn ? 'Private Stems & Files' : 'Envío Privado de Stems'}
          </h1>
        </div>

        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs font-mono text-zinc-400">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>{isEn ? 'Loading transfer…' : 'Cargando envío…'}</span>
          </div>
        ) : !transfer ? (
          <div className="rounded-2xl border border-red-500/30 bg-red-950/30 p-5 text-center space-y-3">
            <p className="text-sm text-red-200">{error || 'Enlace no disponible.'}</p>
            <Link href="/" className="inline-block text-xs font-mono text-amber-300 underline">
              {isEn ? 'Go to RGodBeat' : 'Ir a RGodBeat'}
            </Link>
          </div>
        ) : transfer.status === 'deleted' || transfer.status === 'expired' || confirmedDeleted ? (
          <div className="rounded-2xl border border-white/10 bg-black/30 p-6 text-center space-y-3">
            <CheckCircle2 className="w-9 h-9 text-emerald-400 mx-auto" />
            <h2 className="text-base font-bold text-white">
              {isEn ? 'Transfer completed & cleaned up' : 'Archivo descargado y eliminado'}
            </h2>
            <p className="text-xs text-zinc-400">
              {isEn
                ? 'This private file was already delivered and removed from temporary storage.'
                : 'Este archivo privado ya fue entregado y borrado del almacenamiento temporal.'}
            </p>
            <Link href="/beats" className="inline-block rounded-lg bg-purple-600 px-4 py-2 text-xs font-mono font-bold text-white hover:bg-purple-500">
              {isEn ? 'Explore RGodBeat →' : 'Explorar RGodBeat →'}
            </Link>
          </div>
        ) : (
          <>
            <div className="rounded-2xl border border-white/10 bg-black/35 p-4 space-y-2.5">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-amber-400/15 border border-amber-400/30 flex items-center justify-center shrink-0">
                  <FileArchive className="w-5 h-5 text-amber-300" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-mono text-zinc-400">
                    {isEn ? 'Sent by' : 'Enviado por'} <strong className="text-white">{transfer.sender_name}</strong>
                  </p>
                  <h2 className="text-base font-bold text-white break-words">{transfer.title}</h2>
                  <p className="text-xs font-mono text-zinc-400 truncate mt-0.5">
                    {transfer.filename} · {fmtBytes(transfer.file_size)}
                  </p>
                </div>
              </div>
              {transfer.note && (
                <p className="text-xs text-zinc-300 bg-white/[0.03] rounded-lg p-2.5 border border-white/[0.06]">
                  {transfer.note}
                </p>
              )}
            </div>

            {!viewerSignedIn ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-purple-500/30 bg-purple-950/20 p-3.5 text-xs text-purple-200 flex items-start gap-2.5">
                  <Lock className="w-4 h-4 text-purple-400 shrink-0 mt-0.5" />
                  <span>
                    {isEn
                      ? 'Create a free RGodBeat account (15 seconds) to unlock and download this private transfer.'
                      : 'Crea tu cuenta gratis en RGodBeat (15 segundos) para desbloquear y descargar estos archivos.'}
                  </span>
                </div>
                <Link
                  href={`/login?mode=signup&redirect=${redirectPath}`}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-400 hover:bg-amber-300 px-4 py-3 text-xs font-mono font-extrabold uppercase tracking-wider text-black transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>{isEn ? 'Create Free Account & Download' : 'Crear Cuenta Gratis y Descargar'}</span>
                </Link>
                <Link
                  href={`/login?redirect=${redirectPath}`}
                  className="block text-center text-xs text-zinc-400 hover:text-white underline underline-offset-4"
                >
                  {isEn ? 'Already have an account? Sign in' : '¿Ya tienes cuenta? Inicia sesión'}
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-[11px] font-mono text-zinc-400 text-center">
                  {isEn ? 'Signed in as' : 'Conectado como'} <strong className="text-zinc-200">{viewerEmail}</strong>
                </p>
                <button
                  type="button"
                  disabled={downloading || downloadStarted || transfer.status === 'downloaded'}
                  onClick={() => void handleDownload()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-400 hover:bg-amber-300 px-4 py-3 text-xs font-mono font-extrabold uppercase tracking-wider text-black disabled:opacity-50 cursor-pointer transition-colors"
                >
                  {downloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  <span>
                    {downloading
                      ? (isEn ? 'Preparing download…' : 'Preparando descarga…')
                      : (downloadStarted || transfer.status === 'downloaded')
                        ? (isEn ? 'Download Started (1-Time Link Used)' : 'Descarga iniciada (Enlace único usado)')
                        : (isEn ? 'Download Files (1-Time)' : 'Descargar Archivo (Descarga única)')}
                  </span>
                </button>

                {dlProgress !== null && (
                  <div className="rounded-2xl border border-amber-400/35 bg-gradient-to-br from-amber-500/10 via-black/60 to-purple-950/30 p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-mono font-bold text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>{isEn ? 'Downloading from RGodBeat Cloud…' : 'Descargando desde RGodBeat Cloud…'}</span>
                        </p>
                        <p className="text-[11px] font-mono text-zinc-400 mt-0.5">
                          {fmtBytes(dlLoadedBytes)} / {fmtBytes(transfer.file_size)}
                          {dlSpeedMbps > 0 ? ` · ${dlSpeedMbps.toFixed(1)} MB/s` : ''}
                        </p>
                      </div>
                      <span className="text-2xl font-black font-mono text-white tabular-nums">{dlProgress}%</span>
                    </div>
                    <div className="h-3 rounded-full bg-white/10 overflow-hidden p-0.5">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-amber-400 via-purple-400 to-emerald-400 transition-all duration-150"
                        style={{ width: `${dlProgress}%` }}
                      />
                    </div>
                  </div>
                )}

                {dlNativeFallback && dlProgress === null && (
                  <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3.5 text-center space-y-1">
                    <p className="text-xs font-mono font-bold text-amber-300">
                      ⚡ {isEn ? 'Direct full-speed download started!' : '¡Descarga directa a máxima velocidad iniciada!'}
                    </p>
                    <p className="text-[11px] text-zinc-300">
                      {isEn
                        ? 'Check your browser downloads bar for progress.'
                        : 'Revisa la barra de descargas de tu navegador.'}
                    </p>
                  </div>
                )}

                {(downloadStarted || canConfirmDelete) && dlProgress === null && (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3.5 space-y-2.5 text-center">
                    <p className="text-xs text-emerald-200">
                      {isEn
                        ? 'This is a 1-time download link. Once your download finishes saving completely, tap below to delete it now (auto-cleans after 6h).'
                        : 'Este enlace es de descarga única. Cuando termine de guardarse por completo, toca abajo para borrarlo ya (se limpia automático en 6 h).'}
                    </p>
                    <button
                      type="button"
                      disabled={confirming}
                      onClick={() => void handleConfirmComplete()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-400/50 bg-emerald-500/20 hover:bg-emerald-500/30 px-3.5 py-2 text-xs font-mono font-bold text-emerald-200 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{confirming ? '…' : (isEn ? '✓ Saved — Delete now' : '✓ Ya lo guardé — Borrar ahora')}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {error && <p className="text-xs text-red-300 text-center">{error}</p>}
          </>
        )}
      </section>
  );

  if (embedded) return card;

  return (
    <main className="min-h-screen bg-[#08080a] text-white flex items-center justify-center px-4 py-16">
      {card}
    </main>
  );
}
