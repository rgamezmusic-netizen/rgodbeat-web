'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, FileArchive, Loader2, Trash2, UploadCloud } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';

interface TransferRow {
  id: string;
  sender_name: string;
  title: string;
  note: string | null;
  filename: string;
  file_size: number;
  status: 'uploading' | 'ready' | 'downloaded' | 'deleted' | 'expired';
  download_count: number;
  downloaded_by_email: string | null;
  downloaded_at: string | null;
  auto_delete_at: string | null;
  expires_at: string;
  deleted_at: string | null;
  created_at: string;
}

const fmtBytes = (bytes: number) =>
  bytes >= 1_000_000_000
    ? `${(bytes / 1_000_000_000).toFixed(2)} GB`
    : bytes >= 1_000_000
      ? `${(bytes / 1_000_000).toFixed(1)} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;

function putChunkWithProgress(
  url: string,
  blob: Blob,
  onLoaded: (loadedBytes: number) => void
): Promise<{ PartNumber: number; ETag: string } | null> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.timeout = 120_000;
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) onLoaded(ev.loaded);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onLoaded(blob.size);
        try {
          const parsed = JSON.parse(xhr.responseText);
          resolve(parsed.part || null);
        } catch {
          resolve(null);
        }
        return;
      }
      let msg = 'Se interrumpió la subida. Inténtalo de nuevo.';
      try {
        msg = JSON.parse(xhr.responseText).error || msg;
      } catch { /* ignore */ }
      reject(new Error(msg));
    };
    xhr.onerror = () => reject(new Error('Error de red durante la subida.'));
    xhr.ontimeout = () => reject(new Error('La subida tardó demasiado.'));
    xhr.send(blob);
  });
}

export function TransfersClient() {
  const { lang } = useLanguage();
  const isEn = lang === 'en';
  const [loading, setLoading] = useState(true);
  const [transfers, setTransfers] = useState<TransferRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploadedBytes, setUploadedBytes] = useState(0);
  const [speedMbps, setSpeedMbps] = useState(0);
  const [etaSeconds, setEtaSeconds] = useState<number | null>(null);
  const [statusLabel, setStatusLabel] = useState('');
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const [readyLink, setReadyLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    try {
      const res = await fetch('/api/account/transfers', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'No se pudieron cargar tus envíos.');
        return;
      }
      setTransfers(data.transfers || []);
    } catch {
      setError('Error de conexión.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void loadList(), 0);
    return () => window.clearTimeout(t);
  }, [loadList]);

  async function handleUpload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!file) return;
    setUploadErr(null);
    setReadyLink(null);
    setUploading(true);
    setProgress(1);
    setStatusLabel(isEn ? 'Preparing transfer…' : 'Preparando envío…');

    try {
      // 1. Create transfer record
      const initRes = await fetch('/api/account/transfers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim() || file.name.replace(/\.[^.]+$/, ''),
          note: note.trim() || null,
          filename: file.name,
          contentType: file.type || 'application/octet-stream',
          fileSize: file.size,
        }),
      });
      const initData = await initRes.json();
      if (!initRes.ok) {
        throw new Error(initData.error || 'No se pudo iniciar la subida.');
      }

      const transferId: string = initData.transfer.id;
      const chunkBytes: number = initData.chunkBytes || 3 * 1024 * 1024;
      const totalChunks = Math.max(1, Math.ceil(file.size / chunkBytes));
      const totalPairs = Math.ceil(totalChunks / 2);
      const startedAt = Date.now();
      const loadedPerChunk = new Array<number>(totalChunks).fill(0);
      const collectedParts: Array<{ PartNumber: number; ETag: string }> = [];
      let completedChunks = 0;

      const updateProgress = () => {
        const totalNow = Math.min(file.size, loadedPerChunk.reduce((sum, v) => sum + v, 0));
        setUploadedBytes(totalNow);
        const pct = Math.min(96, Math.max(1, Math.round((totalNow / file.size) * 96)));
        setProgress(pct);
        const elapsedSec = Math.max(0.2, (Date.now() - startedAt) / 1000);
        const bytesPerSec = totalNow / elapsedSec;
        setSpeedMbps(bytesPerSec / 1_000_000);
        const remaining = Math.max(0, file.size - totalNow);
        setEtaSeconds(bytesPerSec > 0 ? Math.ceil(remaining / bytesPerSec) : null);
        setStatusLabel(
          isEn
            ? `Fast upload (${completedChunks}/${totalChunks})…`
            : `Subida acelerada (${completedChunks}/${totalChunks})…`
        );
      };

      // 2. Run 4 parallel pair-workers (each worker sends even->odd sequentially so R2 6MB merges never race)
      let nextPair = 0;
      const concurrency = Math.min(4, totalPairs);
      const runWorker = async () => {
        while (true) {
          const pairIdx = nextPair++;
          if (pairIdx >= totalPairs) return;
          const evenIdx = pairIdx * 2;
          const oddIdx = evenIdx + 1;
          const indices = oddIdx < totalChunks ? [evenIdx, oddIdx] : [evenIdx];

          for (const idx of indices) {
            const start = idx * chunkBytes;
            const end = Math.min(file.size, start + chunkBytes);
            const slice = file.slice(start, end);
            const part = await putChunkWithProgress(
              `/api/account/transfers/${transferId}/chunk?index=${idx}`,
              slice,
              (loaded) => {
                loadedPerChunk[idx] = loaded;
                updateProgress();
              }
            );
            completedChunks++;
            updateProgress();
            if (part) collectedParts.push(part);
          }
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => runWorker()));

      // 3. Finalize multipart assembly in R2 (1 single fast API call)
      setStatusLabel(isEn ? 'Finalizing private link…' : 'Generando enlace privado…');
      setProgress(98);
      const finRes = await fetch(`/api/account/transfers/${transferId}/chunk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parts: collectedParts }),
      });
      const finData = await finRes.json();
      if (!finRes.ok) {
        throw new Error(finData.error || 'No se pudo finalizar el archivo.');
      }

      setProgress(100);
      setUploadedBytes(file.size);
      setEtaSeconds(0);
      setReadyLink(initData.transferUrl);
      setTitle('');
      setNote('');
      setFile(null);
      await loadList();
    } catch (err) {
      setUploadErr(err instanceof Error ? err.message : 'Error subiendo archivo.');
    } finally {
      setUploading(false);
      setStatusLabel('');
    }
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    try {
      await fetch(`/api/account/transfers/${id}`, { method: 'DELETE' });
      await loadList();
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white flex items-center gap-2.5">
          <UploadCloud className="w-6 h-6 text-amber-400" />
          <span>{isEn ? 'RG Transfer — Send Stems & Files' : 'RG Transfer — Enviar Stems y Archivos'}</span>
        </h1>
        <p className="text-xs text-zinc-400 mt-1">
          {isEn
            ? 'Upload ZIP/WAV stems (up to 2 GB) in fast chunks. Recipients create a free RGodBeat account for a 1-time download, then it auto-deletes.'
            : 'Sube tus stems en ZIP/WAV (hasta 2 GB) por partes. Quien recibe crea cuenta gratis en RGodBeat para descarga única y luego se borra automático.'}
        </p>
      </div>

      {readyLink && (
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-950/30 p-4 space-y-2.5">
          <p className="text-xs font-mono font-bold uppercase text-emerald-300">
            {isEn ? 'Private Link Ready — Send via WhatsApp / DM' : 'Enlace Privado Listo — Envíalo por WhatsApp / DM'}
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input readOnly value={readyLink} className="flex-1 rounded-lg border border-white/15 bg-black/50 px-3 py-2 text-xs font-mono text-emerald-100" />
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(readyLink);
                setCopied(true);
                setTimeout(() => setCopied(false), 2500);
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 px-4 py-2 text-xs font-mono font-bold text-black cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? (isEn ? 'Copied!' : '¡Copiado!') : (isEn ? 'Copy Link' : 'Copiar Link')}</span>
            </button>
          </div>
        </div>
      )}

      <form onSubmit={handleUpload} className="rounded-2xl border border-amber-400/25 bg-[#0e0e14] p-5 sm:p-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block space-y-1 text-xs text-zinc-300">
            <span>{isEn ? 'Title *' : 'Título del envío *'}</span>
            <input
              type="text"
              required
              minLength={2}
              maxLength={120}
              disabled={uploading}
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="Ej: Stems — Nombre del Tema (142 BPM)"
              className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2.5 text-sm text-white"
            />
          </label>
          <label className="block space-y-1 text-xs text-zinc-300">
            <span>{isEn ? 'Note (optional)' : 'Nota (opcional)'}</span>
            <input
              type="text"
              maxLength={500}
              disabled={uploading}
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="Ej: 48 kHz / 24-bit, sin efectos en el master"
              className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2.5 text-sm text-white"
            />
          </label>
        </div>

        <label className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-white/15 hover:border-amber-400/50 bg-black/30 p-6 cursor-pointer transition-colors">
          <FileArchive className="w-7 h-7 text-amber-400" />
          <span className="text-sm font-semibold text-white text-center">
            {file ? `${file.name} (${fmtBytes(file.size)})` : (isEn ? 'Click to choose ZIP, WAV, MP3 or Stems (max 2 GB)' : 'Toca para elegir tu ZIP, WAV, MP3 o Stems (máx. 2 GB)')}
          </span>
          <input
            type="file"
            disabled={uploading}
            onChange={e => {
              const picked = e.target.files?.[0] || null;
              setFile(picked);
              if (picked && !title.trim()) {
                setTitle(picked.name.replace(/\.[^.]+$/, ''));
              }
            }}
            className="hidden"
          />
        </label>

        {uploading && file && (
          <div className="rounded-2xl border border-amber-400/35 bg-gradient-to-br from-amber-500/10 via-black/60 to-purple-950/30 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-mono font-bold text-amber-300 uppercase tracking-wider flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{statusLabel}</span>
                </p>
                <p className="text-[11px] font-mono text-zinc-400 mt-0.5 truncate">
                  {fmtBytes(uploadedBytes)} / {fmtBytes(file.size)}
                  {speedMbps > 0 ? ` · ${speedMbps.toFixed(1)} MB/s` : ''}
                  {etaSeconds !== null && etaSeconds > 0 ? ` · ~${etaSeconds}s` : ''}
                </p>
              </div>
              <span className="text-2xl sm:text-3xl font-black font-mono text-white tabular-nums">
                {progress}%
              </span>
            </div>
            <div className="h-3 rounded-full bg-white/10 overflow-hidden p-0.5">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-400 via-purple-400 to-emerald-400 transition-all duration-150 shadow-[0_0_12px_rgba(251,191,36,0.5)]"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        {uploadErr && <p className="text-xs text-red-300">{uploadErr}</p>}

        <button
          type="submit"
          disabled={uploading || !file}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg bg-amber-400 hover:bg-amber-300 px-6 py-2.5 text-xs font-mono font-extrabold uppercase text-black disabled:opacity-40 cursor-pointer"
        >
          {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <UploadCloud className="w-4 h-4" />}
          <span>{uploading ? (isEn ? 'Uploading…' : 'Subiendo…') : (isEn ? 'Upload & Generate Link' : 'Subir y Generar Link')}</span>
        </button>
      </form>

      {/* Sent Transfers List */}
      <div className="space-y-3">
        <h2 className="text-sm font-mono font-bold uppercase tracking-wider text-zinc-400">
          {isEn ? 'My Sent Transfers' : 'Mis Envíos Recientes'}
        </h2>
        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs font-mono text-zinc-400">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>{isEn ? 'Loading…' : 'Cargando…'}</span>
          </div>
        ) : error ? (
          <div className="rounded-xl border border-red-500/30 bg-red-950/30 p-4 text-xs text-red-200">{error}</div>
        ) : transfers.length === 0 ? (
          <p className="rounded-2xl border border-white/10 bg-[#0e0e14] p-6 text-xs text-zinc-400 text-center">
            {isEn ? 'No transfers yet. Upload your first stems pack above!' : 'Aún no has enviado archivos. ¡Sube tu primer paquete de stems arriba!'}
          </p>
        ) : (
          transfers.map((t) => (
            <div key={t.id} className="rounded-xl border border-white/[0.08] bg-[#0e0e14] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-white truncate">{t.title}</h3>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase border ${
                    t.status === 'ready'
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : t.status === 'downloaded'
                        ? 'bg-purple-500/15 border-purple-500/40 text-purple-200'
                        : 'bg-zinc-800 border-zinc-700 text-zinc-400'
                  }`}>
                    {t.status === 'ready' ? (isEn ? 'Ready' : 'Listo')
                      : t.status === 'downloaded' ? (isEn ? 'Downloaded' : 'Descargado')
                      : t.status === 'deleted' ? (isEn ? 'Deleted' : 'Eliminado')
                      : t.status === 'expired' ? (isEn ? 'Expired' : 'Vencido')
                      : 'Subiendo'}
                  </span>
                </div>
                <p className="text-xs font-mono text-zinc-400 truncate">
                  {t.filename} · {fmtBytes(t.file_size)}
                </p>
                {t.downloaded_by_email && (
                  <p className="text-[11px] font-mono text-purple-300">
                    ✓ {isEn ? 'Downloaded by' : 'Descargado por'} <strong>{t.downloaded_by_email}</strong>
                    {t.downloaded_at ? ` · ${new Date(t.downloaded_at).toLocaleString('es')}` : ''}
                  </p>
                )}
              </div>

              {(t.status === 'ready' || t.status === 'downloaded' || t.status === 'uploading') && (
                <button
                  type="button"
                  disabled={deletingId === t.id}
                  onClick={() => void handleDelete(t.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 px-3 py-1.5 text-xs font-mono text-red-300 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{deletingId === t.id ? '…' : (isEn ? 'Delete now' : 'Borrar ahora')}</span>
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
