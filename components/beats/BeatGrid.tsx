"use client";

import React, { memo, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  Disc3,
  Heart,
  ListMusic,
  Pause,
  Play,
  ShoppingBag,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { Beat } from "@/types";
import { Button } from "@/components/ui/Button";
import { useCart } from "@/contexts/CartContext";
import { usePlayerState } from "@/contexts/PlayerContext";
import { rememberPendingGalleryBeat } from "@/lib/studio/audio/pendingGalleryBeat";
import styles from "./BeatGrid.module.css";
import { DiscountPrice } from "@/components/commerce/DiscountPrice";

interface BeatGridProps {
  beats: Beat[];
  onResetFilters?: () => void;
}

function coverIsImage(cover: string) {
  return cover.startsWith("http://") || cover.startsWith("https://") || cover.startsWith("/");
}

function getRankBadgeClass(rank?: number) {
  if (rank === 1) return styles.rankGold;
  if (rank === 2) return styles.rankSilver;
  if (rank === 3) return styles.rankBronze;
  return styles.rankGlass;
}

function getRankMovement(beat: Beat): { type: "up" | "down" | "new" | "same"; delta?: number } {
  if (typeof beat.currentRank !== "number") return { type: "same" };
  if (beat.previousRank == null) return { type: "new" };
  const diff = beat.previousRank - beat.currentRank;
  if (diff > 0) return { type: "up", delta: diff };
  if (diff < 0) return { type: "down", delta: Math.abs(diff) };
  return { type: "same" };
}

// Playback progress updates the player context frequently. Keep unchanged
// record artwork out of those renders; only selection and play state affect it.
const BeatSleeve = memo(function BeatSleeve({ beat, index, offset, playing, onSelect }: {
  beat: Beat;
  index: number;
  offset: number;
  playing: boolean;
  onSelect: (index: number) => void;
}) {
  const imageCover = coverIsImage(beat.cover);
  const coverClass = imageCover ? '' : `bg-gradient-to-br ${beat.cover}`;
  const displayRank = typeof beat.currentRank === "number" ? beat.currentRank : index + 1;
  return (
    <button
      type="button"
      className={`${styles.sleeve} ${offset === 0 ? styles.activeSleeve : ''} ${playing ? styles.playingSleeve : ''}`}
      style={{ '--angle': `${offset * 32}deg`, '--radius': 'clamp(245px, 41vw, 390px)',
        opacity: offset === 0 ? 1 : Math.abs(offset) === 1 ? 0.78 : 0.43,
        zIndex: 10 - Math.abs(offset) } as React.CSSProperties}
      onClick={() => offset !== 0 && onSelect(index)}
      aria-label={`${offset === 0 ? 'Beat seleccionado' : 'Seleccionar beat'}: ${beat.title}`}
      aria-current={offset === 0 ? 'true' : undefined}
    >
      <span className={styles.disc} aria-hidden="true">
        <span className={styles.discSurface}>
          <span className={`${styles.discLabel} ${coverClass}`}>
            {imageCover && <Image src={beat.cover} alt="" fill sizes="80px" loading="lazy" className="object-cover" />}
            <span className={styles.discSpindle} />
          </span>
        </span>
      </span>
      <span className={`${styles.artwork} ${imageCover ? styles.imageArtwork : coverClass}`}>
        {imageCover && <Image src={beat.cover} alt="" fill sizes="(max-width: 640px) 56vw, (max-width: 795px) 39vw, 290px" loading="lazy" className="object-cover" />}
        <span className={styles.artworkShade} />
        <span className={`${styles.sleeveRank} ${getRankBadgeClass(displayRank)}`}>
          #{String(displayRank).padStart(2, "0")}
        </span>
        <span className={styles.artworkMark}>RG</span>
        <span className={styles.artworkInfo}><span>{beat.genre}</span><strong>{beat.title}</strong></span>
      </span>
    </button>
  );
});

export function BeatGrid({ beats, onResetFilters }: BeatGridProps) {
  const router = useRouter();
  const [selection, setSelection] = useState({ beats, index: 0 });
  const [viewMode, setViewMode] = useState<"vinyl" | "chart">("vinyl");
  const [voteCounts, setVoteCounts] = useState<Record<string, number>>({});
  const [votedBeatIds, setVotedBeatIds] = useState<Set<string>>(() => new Set());
  const [isVoting, setIsVoting] = useState(false);
  const { addToCart } = useCart();
  const { currentBeat, isPlaying, togglePlay, pauseBeat } = usePlayerState();
  const gestureRef = useRef<{ id: number; x: number; y: number; dragging: boolean } | null>(null);
  const suppressClickRef = useRef(false);
  const selectIndex = useCallback((index: number) => setSelection({ beats, index }), [beats]);

  // Reset alongside a changed catalog, before committing a stale selection.
  if (selection.beats !== beats) setSelection({ beats, index: 0 });
  const activeIndex = selection.beats === beats ? selection.index : 0;

  const moveBy = useCallback((delta: number) => {
    if (beats.length === 0) return;
    setSelection((current) => ({
      beats,
      index: ((current.beats === beats ? current.index : 0) + delta + beats.length) % beats.length,
    }));
  }, [beats]);

  // Smooth keyboard navigation on desktop when browsing vinyls
  useEffect(() => {
    if (viewMode !== "vinyl" || beats.length <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) {
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        moveBy(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        moveBy(-1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [viewMode, beats.length, moveBy]);

  if (beats.length === 0) {
    return (
      <div className="py-20 text-center flex flex-col items-center justify-center space-y-4 rounded-2xl border border-white/[0.06] bg-[#0c0c10]/50 p-8">
        <div className="w-14 h-14 rounded-full bg-white/[0.03] border border-white/[0.08] flex items-center justify-center text-zinc-500">
          <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
        </div>
        <div className="space-y-1">
          <h3 className="text-lg font-bold text-white tracking-tight">No hay beats con esos filtros</h3>
          <p className="text-xs sm:text-sm text-zinc-400 max-w-sm mx-auto">Prueba otra búsqueda o selecciona un género diferente.</p>
        </div>
        {onResetFilters && <Button variant="outline" size="sm" onClick={onResetFilters}>LIMPIAR FILTROS</Button>}
      </div>
    );
  }

  const selected = beats[activeIndex % beats.length];
  const selectedIsPlaying = currentBeat?.id === selected.id && isPlaying;
  const selectedHasVoted = votedBeatIds.has(selected.id);
  const selectedVotes = voteCounts[selected.id] ?? selected.weeklyVotes ?? selected.performanceMetrics?.favorites ?? 0;
  const selectedRank = typeof selected.currentRank === "number" ? selected.currentRank : activeIndex + 1;
  const selectedMovement = getRankMovement(selected);

  const offsets = beats.length === 1
    ? [0]
    : beats.length === 2
      ? [0, 1]
      : Array.from({ length: Math.min(5, beats.length) }, (_, i) => i - Math.floor(Math.min(5, beats.length) / 2));

  async function voteForBeat(targetBeat: Beat) {
    if (isVoting || votedBeatIds.has(targetBeat.id)) return;
    setIsVoting(true);
    const currentVotes = voteCounts[targetBeat.id] ?? targetBeat.weeklyVotes ?? targetBeat.performanceMetrics?.favorites ?? 0;
    try {
      const response = await fetch(`/api/beats/${targetBeat.id}/vote`, { method: "POST" });
      const data = await response.json();
      if (response.ok && data.success) {
        setVotedBeatIds((current) => new Set(current).add(targetBeat.id));
        const nextVotes = targetBeat.weeklyVotes !== undefined
          ? data.weeklyVotes ?? currentVotes + 1
          : data.favorites ?? currentVotes + 1;
        setVoteCounts((current) => ({ ...current, [targetBeat.id]: nextVotes }));
      } else if (data.alreadyVoted) {
        setVotedBeatIds((current) => new Set(current).add(targetBeat.id));
      } else if (data.requireLogin) {
        router.push(`/login?redirect=${encodeURIComponent(window.location.pathname)}`);
      }
    } catch (error) {
      console.error("[BeatCarousel Vote Error]:", error);
    } finally {
      setIsVoting(false);
    }
  }

  return (
    <section className={styles.gallery} aria-label="Galería de beats">
      <div className={styles.galleryHead}>
        <div className={styles.headLeft}>
          <span>RGODBEAT / CATALOG</span>
          {selectedIsPlaying && (
            <span className="inline-flex items-center gap-1.5 text-amber-300">
              <span className={styles.eqBars} aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              <span>ON AIR</span>
            </span>
          )}
        </div>

        <div className={styles.headRight}>
          <div className={styles.viewSwitcher} role="tablist" aria-label="Vista de galería">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "vinyl"}
              onClick={() => setViewMode("vinyl")}
              className={`${styles.viewBtn} ${viewMode === "vinyl" ? styles.viewBtnActive : ""}`}
            >
              <Disc3 size={12} />
              <span>VINILO 3D</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "chart"}
              onClick={() => setViewMode("chart")}
              className={`${styles.viewBtn} ${viewMode === "chart" ? styles.viewBtnActive : ""}`}
            >
              <ListMusic size={12} />
              <span>LISTA TOP 23</span>
            </button>
          </div>
          <span>{String(activeIndex + 1).padStart(2, "0")} — {String(beats.length).padStart(2, "0")}</span>
        </div>
      </div>

      {viewMode === "vinyl" ? (
        <>
          <div className={styles.stage}
            onPointerDown={event => {
              if (!event.isPrimary || event.button !== 0) return;
              suppressClickRef.current = false;
              gestureRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false };
            }}
            onPointerMove={event => {
              const gesture = gestureRef.current;
              if (!gesture || gesture.id !== event.pointerId || gesture.dragging) return;
              const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
              if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.3) {
                gesture.dragging = true;
                event.currentTarget.setPointerCapture(event.pointerId);
              }
            }}
            onPointerUp={event => {
              const gesture = gestureRef.current;
              gestureRef.current = null;
              if (!gesture || gesture.id !== event.pointerId || !gesture.dragging) return;
              suppressClickRef.current = true;
              const distance = event.clientX - gesture.x;
              if (Math.abs(distance) >= 42) moveBy(distance < 0 ? 1 : -1);
            }}
            onPointerCancel={() => { gestureRef.current = null; }}
            onClickCapture={event => {
              if (!suppressClickRef.current) return;
              suppressClickRef.current = false;
              event.preventDefault(); event.stopPropagation();
            }}
          >
            <div className={styles.axis} aria-hidden="true" />
            {offsets.map((offset) => {
              const index = (activeIndex + offset + beats.length) % beats.length;
              const beat = beats[index];
              return (
                <BeatSleeve key={beat.id} beat={beat} index={index} offset={offset}
                  playing={offset === 0 && currentBeat?.id === beat.id && isPlaying} onSelect={selectIndex} />
              );
            })}
          </div>

          <div className={styles.controls}>
            <button type="button" className={styles.arrow} onClick={() => moveBy(-1)} aria-label="Beat anterior">
              <ChevronLeft size={21} />
            </button>
            <button type="button" className={styles.play} onClick={() => togglePlay(selected)} aria-label={selectedIsPlaying ? "Pausar beat" : "Escuchar beat"}>
              {selectedIsPlaying ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
            </button>
            <Link
              href="/studio"
              prefetch={true}
              onClick={() => {
                pauseBeat();
                rememberPendingGalleryBeat(selected);
              }}
              className={styles.record}
              aria-label="REC — Abrir Studio"
              title="Abrir RGodbeat Studio"
            >
              <span aria-hidden="true" />REC
            </Link>
            <button type="button" className={styles.arrow} onClick={() => moveBy(1)} aria-label="Siguiente beat">
              <ChevronRight size={21} />
            </button>
          </div>

          <div className={styles.selectedBeat}>
            <div className={styles.trackInfo}>
              <div className="flex flex-wrap items-center gap-2 mb-0.5">
                <span className={`inline-flex items-center px-2 py-0.5 rounded-md font-mono text-[10px] font-black ${getRankBadgeClass(selectedRank)}`}>
                  #{String(selectedRank).padStart(2, "0")}
                </span>
                {selectedMovement.type === "up" && (
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-mono font-bold text-emerald-400">
                    <TrendingUp className="w-3 h-3" />+{selectedMovement.delta}
                  </span>
                )}
                {selectedMovement.type === "down" && (
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-mono font-bold text-rose-400">
                    <TrendingDown className="w-3 h-3" />-{selectedMovement.delta}
                  </span>
                )}
                {selectedMovement.type === "new" && (
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-mono font-bold text-purple-300">
                    <Sparkles className="w-2.5 h-2.5" />NEW
                  </span>
                )}
                <span className={styles.trackEyebrow}>{selected.genre} <i>•</i> {selected.bpm} BPM <i>•</i> {selected.key}</span>
              </div>
              <Link href={`/beats/${selected.slug}`} className={styles.trackTitle}>{selected.title}</Link>
              <span className={styles.trackMood}>{selected.mood}</span>
            </div>

            <div className={styles.trackActions}>
              <button
                type="button"
                onClick={() => void voteForBeat(selected)}
                disabled={isVoting}
                aria-pressed={selectedHasVoted}
                aria-label={`${selectedHasVoted ? "Votado" : "Votar por"} ${selected.title}; ${selectedVotes} votos`}
                className={`${styles.vote} ${selectedHasVoted ? styles.voted : ""}`}
              >
                <Heart size={16} fill={selectedHasVoted ? "currentColor" : "none"} />
                <span>{selectedVotes}</span>
              </button>
              <button type="button" className={styles.buy} onClick={() => addToCart(selected, "mp3")}>
                <ShoppingBag size={16} />
                <span>COMPRAR</span>
                <DiscountPrice regularPrice={selected.regularPricing?.mp3} price={selected.price} compact tone="dark" />
              </button>
            </div>
          </div>

          {/* Interactive Cover Dock for instant gliding across tracks */}
          {beats.length > 1 && (
            <div className={styles.coverRail} aria-label="Selector rápido de beats">
              {beats.map((b, idx) => {
                const isSelected = idx === activeIndex % beats.length;
                const isThumbPlaying = currentBeat?.id === b.id && isPlaying;
                const img = coverIsImage(b.cover);
                const rankNum = typeof b.currentRank === "number" ? b.currentRank : idx + 1;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => selectIndex(idx)}
                    title={`#${String(rankNum).padStart(2, "0")} ${b.title} (${b.bpm} BPM)`}
                    className={`${styles.coverThumb} ${isSelected ? styles.coverThumbActive : ""} ${img ? "" : `bg-gradient-to-br ${b.cover}`}`}
                  >
                    {img && <Image src={b.cover} alt="" fill sizes="56px" loading="lazy" className="object-cover" />}
                    {isThumbPlaying && (
                      <span className="absolute inset-0 bg-black/55 flex items-center justify-center">
                        <span className={styles.eqBars} aria-hidden="true">
                          <span />
                          <span />
                          <span />
                        </span>
                      </span>
                    )}
                    <span className={styles.coverThumbRank}>#{String(rankNum).padStart(2, "0")}</span>
                  </button>
                );
              })}
            </div>
          )}
        </>
      ) : (
        /* Pro Chart List View — Apple Music / Top 23 Style */
        <div className={styles.chartList} role="list">
          {beats.map((beat, idx) => {
            const rankNum = typeof beat.currentRank === "number" ? beat.currentRank : idx + 1;
            const movement = getRankMovement(beat);
            const rowPlaying = currentBeat?.id === beat.id && isPlaying;
            const rowVoted = votedBeatIds.has(beat.id);
            const rowVotes = voteCounts[beat.id] ?? beat.weeklyVotes ?? beat.performanceMetrics?.favorites ?? 0;
            const img = coverIsImage(beat.cover);

            return (
              <div
                key={beat.id}
                role="listitem"
                className={`${styles.chartRow} ${rowPlaying ? styles.chartRowActive : ""}`}
              >
                {/* Rank & Movement */}
                <div className="flex flex-col items-center justify-center gap-0.5">
                  <span className={`inline-flex items-center justify-center min-w-[30px] h-6 px-1.5 rounded-md font-mono text-[11px] font-black ${getRankBadgeClass(rankNum)}`}>
                    {String(rankNum).padStart(2, "0")}
                  </span>
                  {movement.type === "up" && (
                    <span className="text-[9px] font-mono font-bold text-emerald-400">▲{movement.delta}</span>
                  )}
                  {movement.type === "down" && (
                    <span className="text-[9px] font-mono font-bold text-rose-400">▼{movement.delta}</span>
                  )}
                  {movement.type === "new" && (
                    <span className="text-[9px] font-mono font-bold text-purple-300">NEW</span>
                  )}
                </div>

                {/* Cover + Instant Play/Pause */}
                <button
                  type="button"
                  onClick={() => {
                    selectIndex(idx);
                    togglePlay(beat);
                  }}
                  aria-label={rowPlaying ? `Pausar ${beat.title}` : `Reproducir ${beat.title}`}
                  className={`relative w-12 h-12 sm:w-13 sm:h-13 rounded-xl overflow-hidden border border-white/15 shrink-0 cursor-pointer group ${img ? "" : `bg-gradient-to-br ${beat.cover}`}`}
                >
                  {img && <Image src={beat.cover} alt="" fill sizes="52px" loading="lazy" className="object-cover" />}
                  <span className={`absolute inset-0 flex items-center justify-center transition-colors ${rowPlaying ? "bg-black/60" : "bg-black/30 group-hover:bg-black/55"}`}>
                    {rowPlaying ? (
                      <Pause size={16} className="text-amber-300 fill-current" />
                    ) : (
                      <Play size={16} className="text-white fill-current translate-x-0.5" />
                    )}
                  </span>
                </button>

                {/* Track Info */}
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/beats/${beat.slug}`}
                      className="text-sm sm:text-base font-bold text-white hover:text-amber-300 truncate transition-colors"
                    >
                      {beat.title}
                    </Link>
                    {rowPlaying && (
                      <span className={styles.eqBars} aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-zinc-400 mt-0.5">
                    <span className="text-amber-300/80 uppercase">{beat.genre}</span>
                    <span>•</span>
                    <span>{beat.bpm} BPM</span>
                    <span>•</span>
                    <span>{beat.key}</span>
                    {beat.mood && <span className="hidden md:inline text-zinc-500">· {beat.mood}</span>}
                  </div>
                </div>

                {/* Row Actions: Vote, REC, Buy */}
                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void voteForBeat(beat)}
                    disabled={isVoting}
                    aria-pressed={rowVoted}
                    className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-mono transition-colors cursor-pointer ${
                      rowVoted ? "bg-rose-500/20 text-rose-300" : "bg-white/[0.05] text-zinc-300 hover:bg-white/[0.1]"
                    }`}
                  >
                    <Heart size={13} fill={rowVoted ? "currentColor" : "none"} />
                    <span>{rowVotes}</span>
                  </button>

                  <Link
                    href="/studio"
                    prefetch={true}
                    onClick={() => {
                      pauseBeat();
                      rememberPendingGalleryBeat(beat);
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full bg-red-600/20 hover:bg-red-600/35 border border-red-500/40 text-red-200 font-mono text-[10px] font-bold uppercase tracking-wider transition-all"
                    title={`Grabar en Studio con ${beat.title}`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
                    <span>REC</span>
                  </Link>

                  <button
                    type="button"
                    onClick={() => addToCart(beat, "mp3")}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#f4f1ed] hover:bg-white text-black font-mono text-[10px] font-extrabold tracking-wider transition-all cursor-pointer active:scale-95"
                  >
                    <ShoppingBag size={13} />
                    <DiscountPrice regularPrice={beat.regularPricing?.mp3} price={beat.price} compact tone="dark" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
