"use client";

import React, { useEffect, useRef, useState } from 'react';
import { Bookmark, Crown, ImagePlus, Loader2, Plus, Send, Sparkles, Trash2, X } from 'lucide-react';
import {
  FREE_SAVED_STICKER_LIMIT,
  RG_STICKER_STYLES,
  type RgRoomMessage,
  type RgStickerStyle,
  type RgUserSticker,
} from '@/lib/rooms/types';
import {
  renderPhotoToSticker,
  validatePhotoFile,
  type RenderedStickerResult,
  type RgStickerCutoutMode,
} from '@/lib/rooms/stickerEngine';

interface RgStickerCreatorModalProps {
  roomId: string;
  isVip?: boolean;
  onClose: () => void;
  onSent: (message?: RgRoomMessage) => void;
}

export function RgStickerCreatorModal({
  roomId,
  isVip = false,
  onClose,
  onSent,
}: RgStickerCreatorModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<'tray' | 'create'>('tray');
  const [savedStickers, setSavedStickers] = useState<RgUserSticker[]>([]);
  const [trayLimit, setTrayLimit] = useState<number>(isVip ? 30 : FREE_SAVED_STICKER_LIMIT);
  const [isLoadingTray, setIsLoadingTray] = useState(true);
  const [sendingSavedId, setSendingSavedId] = useState<string | null>(null);
  const [deletingSavedId, setDeletingSavedId] = useState<string | null>(null);

  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [selectedStyle, setSelectedStyle] = useState<RgStickerStyle>('rg_collection');
  const [cutoutMode, setCutoutMode] = useState<RgStickerCutoutMode>('silhouette');
  const [cutoutSensitivity, setCutoutSensitivity] = useState<number>(40);
  const [caption, setCaption] = useState('');
  const [rendered, setRendered] = useState<RenderedStickerResult | null>(null);
  const [isRendering, setIsRendering] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const renderSeqRef = useRef(0);

  // Load user's saved reusable stickers on open
  useEffect(() => {
    let active = true;
    fetch('/api/rooms/stickers', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const list: RgUserSticker[] = Array.isArray(data.stickers) ? data.stickers : [];
        setSavedStickers(list);
        if (typeof data.limit === 'number') setTrayLimit(data.limit);
        if (list.length === 0) setTab('create');
      })
      .catch(() => {
        if (active) setTab('create');
      })
      .finally(() => {
        if (active) setIsLoadingTray(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const runRender = (
    file: File,
    style: RgStickerStyle,
    text: string,
    mode: RgStickerCutoutMode,
    sensitivity: number
  ) => {
    const seq = ++renderSeqRef.current;
    setIsRendering(true);
    setError(null);

    renderPhotoToSticker(file, style, text, mode, sensitivity)
      .then((result) => {
        if (seq !== renderSeqRef.current) {
          URL.revokeObjectURL(result.previewUrl);
          return;
        }
        setRendered((prev) => {
          if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
          return result;
        });
      })
      .catch((err) => {
        if (seq === renderSeqRef.current) {
          setError(err instanceof Error ? err.message : 'No se pudo procesar la foto.');
        }
      })
      .finally(() => {
        if (seq === renderSeqRef.current) setIsRendering(false);
      });
  };

  useEffect(() => {
    return () => {
      if (rendered?.previewUrl) URL.revokeObjectURL(rendered.previewUrl);
    };
  }, [rendered]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const err = validatePhotoFile(file);
    if (err) {
      setError(err);
      return;
    }
    setSourceFile(file);
    runRender(file, selectedStyle, caption, cutoutMode, cutoutSensitivity);
  };

  const handleStyleSelect = (style: RgStickerStyle) => {
    setSelectedStyle(style);
    if (sourceFile) {
      runRender(sourceFile, style, caption, cutoutMode, cutoutSensitivity);
    }
  };

  const handleCutoutModeSelect = (mode: RgStickerCutoutMode) => {
    setCutoutMode(mode);
    if (sourceFile) {
      runRender(sourceFile, selectedStyle, caption, mode, cutoutSensitivity);
    }
  };

  const handleSensitivityChange = (val: number) => {
    setCutoutSensitivity(val);
    if (sourceFile && cutoutMode === 'silhouette') {
      runRender(sourceFile, selectedStyle, caption, 'silhouette', val);
    }
  };

  const handleCaptionChange = (nextText: string) => {
    const trimmed = nextText.slice(0, 18);
    setCaption(trimmed);
    if (sourceFile) {
      runRender(sourceFile, selectedStyle, trimmed, cutoutMode, cutoutSensitivity);
    }
  };

  const handleResendSaved = async (stickerId: string) => {
    if (sendingSavedId || deletingSavedId) return;
    setSendingSavedId(stickerId);
    setError(null);
    try {
      const res = await fetch('/api/rooms/stickers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId, savedStickerId: stickerId }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'No se pudo enviar el sticker.');
      }
      onSent(data?.message);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error enviando el sticker.');
    } finally {
      setSendingSavedId(null);
    }
  };

  const handleDeleteSaved = async (e: React.MouseEvent, stickerId: string) => {
    e.stopPropagation();
    if (deletingSavedId) return;
    setDeletingSavedId(stickerId);
    setError(null);
    try {
      const res = await fetch(`/api/rooms/stickers?id=${encodeURIComponent(stickerId)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setSavedStickers((prev) => prev.filter((s) => s.id !== stickerId));
      }
    } finally {
      setDeletingSavedId(null);
    }
  };

  const handleCreateAndSend = async () => {
    if (!rendered || isSending) return;
    setIsSending(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('roomId', roomId);
      form.append('style', rendered.style);
      form.append('width', String(rendered.width));
      form.append('height', String(rendered.height));
      if (caption.trim()) form.append('caption', caption.trim());
      form.append('saveToTray', savedStickers.length < trayLimit ? 'true' : 'false');
      form.append(
        'file',
        rendered.blob,
        `sticker.${rendered.mimeType === 'image/webp' ? 'webp' : 'png'}`
      );

      const res = await fetch('/api/rooms/stickers', {
        method: 'POST',
        body: form,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'No se pudo enviar el sticker.');
      }
      onSent(data?.message);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error enviando el sticker.');
    } finally {
      setIsSending(false);
    }
  };

  const trayFull = savedStickers.length >= trayLimit;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="RG Stickers"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-t-3xl sm:rounded-3xl bg-[#111015]/95 backdrop-blur-xl border border-white/10 shadow-[0_24px_80px_rgba(0,0,0,0.85)] p-5 text-white space-y-4 max-h-[90vh] overflow-y-auto"
      >
        {/* Header + Minimal Tabs */}
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center p-0.5 rounded-full bg-white/[0.05] border border-white/[0.07]">
            <button
              type="button"
              onClick={() => setTab('tray')}
              aria-label="Stickers guardados"
              className={`px-3 py-1.5 rounded-full text-[11px] font-mono font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                tab === 'tray'
                  ? 'bg-[#a855f7] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" />
              <span>{savedStickers.length}/{trayLimit}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('create')}
              aria-label="Nuevo sticker"
              className={`px-3 py-1.5 rounded-full text-[11px] font-mono font-bold inline-flex items-center gap-1 transition-all cursor-pointer ${
                tab === 'create'
                  ? 'bg-[#a855f7] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nuevo</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* ==================== TAB 1: SAVED REUSABLE STICKER TRAY ==================== */}
        {tab === 'tray' ? (
          <div className="space-y-3">
            {isLoadingTray ? (
              <div className="py-12 flex items-center justify-center">
                <Loader2 className="w-5 h-5 text-[#c084fc] animate-spin" />
              </div>
            ) : savedStickers.length === 0 ? (
              <div className="py-10 text-center space-y-3">
                <Sparkles className="w-6 h-6 text-[#c084fc] mx-auto opacity-75" />
                <p className="text-xs text-zinc-400">
                  Sin stickers guardados
                </p>
                <button
                  type="button"
                  onClick={() => setTab('create')}
                  className="px-4 py-2 rounded-full bg-[#a855f7]/20 border border-[#a855f7]/50 text-xs font-mono font-bold text-[#c084fc] hover:text-white cursor-pointer"
                >
                  + Crear sticker
                </button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2.5 max-h-[290px] overflow-y-auto pr-0.5">
                  {savedStickers.map((st) => (
                    <div
                      key={st.id}
                      onClick={() => void handleResendSaved(st.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') void handleResendSaved(st.id);
                      }}
                      className="group relative aspect-square rounded-2xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.06] hover:border-[#a855f7]/50 p-1.5 flex items-center justify-center cursor-pointer transition-all active:scale-95"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={st.public_url}
                        alt={st.caption || 'RG Sticker'}
                        className="w-full h-full object-contain drop-shadow-[0_6px_14px_rgba(0,0,0,0.65)]"
                      />
                      {sendingSavedId === st.id && (
                        <div className="absolute inset-0 bg-black/60 rounded-2xl flex items-center justify-center">
                          <Loader2 className="w-5 h-5 text-[#c084fc] animate-spin" />
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={(e) => void handleDeleteSaved(e, st.id)}
                        disabled={deletingSavedId === st.id}
                        aria-label="Eliminar de mis stickers"
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 absolute top-1 right-1 w-6 h-6 rounded-full bg-black/80 text-zinc-300 hover:text-red-400 flex items-center justify-center transition-opacity cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500 pt-1">
                  <span>Toca un sticker para enviarlo</span>
                  {!isVip && (
                    <span className="inline-flex items-center gap-1 text-[#fbbf24]">
                      <Crown className="w-3 h-3" />
                      <span>VIP: hasta 30</span>
                    </span>
                  )}
                </div>
              </>
            )}

            {error && (
              <p className="text-xs text-red-300 bg-red-950/40 border border-red-500/30 rounded-xl px-3 py-2">
                {error}
              </p>
            )}
          </div>
        ) : (
          /* ==================== TAB 2: CREATE NEW STICKER ==================== */
          <div className="space-y-4">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />

            {/* Sticker Preview Stage */}
            <div className="flex flex-col items-center justify-center rounded-2xl bg-[#070709] border border-white/[0.06] p-4 min-h-[200px] relative">
              {rendered ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={rendered.previewUrl}
                    alt="Vista previa RG Sticker"
                    className="w-40 h-40 object-contain drop-shadow-[0_14px_28px_rgba(168,85,247,0.35)]"
                  />
                  <div className="mt-2.5 flex items-center gap-2 text-[10px] font-mono text-zinc-500">
                    <span>{Math.max(1, Math.round(rendered.byteSize / 1024))} KB</span>
                    <span>·</span>
                    <span>{trayFull ? 'Temporal' : 'Guardado'}</span>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="text-zinc-300 hover:text-white transition-colors cursor-pointer"
                    >
                      Cambiar
                    </button>
                  </div>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex flex-col items-center gap-2.5 text-zinc-300 hover:text-white transition-colors cursor-pointer py-6 px-4"
                >
                  <div className="w-12 h-12 rounded-2xl bg-[#a855f7]/15 border border-[#a855f7]/35 flex items-center justify-center">
                    <ImagePlus className="w-5 h-5 text-[#c084fc]" />
                  </div>
                  <span className="text-xs font-medium text-white">Elegir foto</span>
                  <span className="text-[11px] text-zinc-500">Se recorta en sticker / icono ligero</span>
                </button>
              )}

              {isRendering && (
                <div className="absolute inset-0 bg-black/60 rounded-2xl flex items-center justify-center">
                  <Loader2 className="w-5 h-5 text-[#c084fc] animate-spin" />
                </div>
              )}
            </div>

            {/* Cutout Mode Selector: Silhouette vs Circular Twitch-Emote vs Full */}
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'silhouette', label: '✂️ Silueta' },
                    { id: 'portrait', label: '⚪ Emote' },
                    { id: 'full', label: '⬜ Completa' },
                  ] as const
                ).map((mode) => {
                  const active = cutoutMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => handleCutoutModeSelect(mode.id)}
                      className={`px-2 py-2 rounded-xl border text-center text-[11px] font-mono font-bold transition-all cursor-pointer ${
                        active
                          ? 'bg-[#a855f7]/25 border-[#a855f7] text-white'
                          : 'bg-white/[0.03] border-white/[0.06] text-zinc-400 hover:text-white hover:border-white/15'
                      }`}
                    >
                      {mode.label}
                    </button>
                  );
                })}
              </div>

              {cutoutMode === 'silhouette' && sourceFile && (
                <div className="flex items-center gap-2.5 px-1">
                  <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                    Recorte
                  </span>
                  <input
                    type="range"
                    min={16}
                    max={76}
                    step={2}
                    value={cutoutSensitivity}
                    onChange={(e) => handleSensitivityChange(Number(e.target.value))}
                    className="flex-1 accent-[#a855f7] h-1.5 cursor-pointer"
                    aria-label="Ajuste de recorte de silueta"
                  />
                  <span className="text-[10px] font-mono text-[#c084fc] w-6 text-right">
                    {cutoutSensitivity}
                  </span>
                </div>
              )}
            </div>

            {/* Style Selector */}
            <div className="grid grid-cols-2 gap-1.5">
              {RG_STICKER_STYLES.map((style) => {
                const active = selectedStyle === style.id;
                return (
                  <button
                    key={style.id}
                    type="button"
                    onClick={() => handleStyleSelect(style.id)}
                    className={`px-3 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                      active
                        ? 'bg-[#a855f7]/20 border-[#a855f7]/80 text-white'
                        : 'bg-white/[0.03] border-white/[0.06] text-zinc-400 hover:text-white hover:border-white/15'
                    }`}
                  >
                    <div className="text-[11px] font-mono font-bold tracking-wide">
                      {style.label}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Optional Sticker Caption Stamp */}
            <div className="relative">
              <input
                type="text"
                value={caption}
                maxLength={18}
                onChange={(e) => handleCaptionChange(e.target.value)}
                placeholder="Texto en el sticker (opcional)"
                className="w-full rounded-full bg-white/[0.04] border border-white/[0.08] focus:border-[#a855f7]/60 px-4 pr-12 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none transition-colors"
              />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[10px] font-mono text-zinc-500">
                {caption.length}/18
              </span>
            </div>

            {trayFull && (
              <p className="text-[11px] font-mono text-[#fbbf24]/90 text-center">
                Límite alcanzado ({trayLimit}/{trayLimit}) · Borra uno{isVip ? '' : ' o activa VIP (30)'}
              </p>
            )}

            {error && (
              <p className="text-xs text-red-300 bg-red-950/40 border border-red-500/30 rounded-xl px-3 py-2">
                {error}
              </p>
            )}

            {/* Confirm & Send */}
            <button
              type="button"
              disabled={!rendered || isRendering || isSending}
              onClick={() => void handleCreateAndSend()}
              className="w-full py-3 rounded-full bg-gradient-to-r from-[#a855f7] to-[#7c3aed] hover:from-[#c084fc] hover:to-[#a855f7] text-white text-xs font-bold uppercase tracking-[0.14em] flex items-center justify-center gap-2 shadow-[0_8px_24px_rgba(168,85,247,0.35)] disabled:opacity-35 cursor-pointer transition-all"
            >
              {isSending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  <span>{trayFull ? 'Enviar Sticker' : 'Guardar y Enviar'}</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
