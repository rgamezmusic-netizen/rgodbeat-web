'use client';

import { useCallback, useEffect, useState } from 'react';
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
  bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

export function TransferDownloadClient({ token }: { token: string }) {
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
  const [confirming, setConfirming] = useState(false);
  const [confirmedDeleted, setConfirmedDeleted] = useState(false);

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

  async function handleDownload() {
    setDownloading(true);
    setError(null);
    try {
      const res = await fetch(`/api/transfers/${encodeURIComponent(token)}/download`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo iniciar la descarga.');
      }
      setDownloadStarted(true);
      setCanConfirmDelete(true);
      // Trigger direct R2 file download
      window.location.href = data.downloadUrl;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error iniciando descarga.');
    } finally {
      setDownloading(false);
    }
  }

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

  return (
    <main className="min-h-screen bg-[#08080a] text-white flex items-center justify-center px-4 py-16">
      <section className="w-full max-w-md rounded-3xl border border-white/10 bg-[#101016] p-6 sm:p-8 shadow-2xl space-y-6">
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

                {(downloadStarted || canConfirmDelete) && (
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
    </main>
  );
}
