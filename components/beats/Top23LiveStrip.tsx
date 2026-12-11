"use client";

import React from "react";
import Link from "next/link";
import { ArrowUpRight, Flame, Mic2, Sparkles, TrendingDown, TrendingUp, Trophy } from "lucide-react";
import type { ChartData } from "@/lib/rg/product/types";

interface Top23LiveStripProps {
  chart: ChartData;
}

function getRankAccent(rank: number) {
  if (rank === 1) {
    return {
      ring: "border-amber-400/60 bg-gradient-to-b from-amber-500/15 via-zinc-950/90 to-zinc-950/95 shadow-[0_0_28px_rgba(251,191,36,0.14)]",
      badge: "bg-amber-400 text-black",
      avatar: "bg-amber-400/20 text-amber-200 border-amber-400/50",
    };
  }
  if (rank === 2) {
    return {
      ring: "border-zinc-300/40 bg-gradient-to-b from-zinc-400/12 via-zinc-950/90 to-zinc-950/95",
      badge: "bg-zinc-200 text-black",
      avatar: "bg-zinc-300/15 text-zinc-100 border-zinc-300/40",
    };
  }
  if (rank === 3) {
    return {
      ring: "border-orange-400/40 bg-gradient-to-b from-orange-500/12 via-zinc-950/90 to-zinc-950/95",
      badge: "bg-orange-400 text-black",
      avatar: "bg-orange-400/15 text-orange-200 border-orange-400/40",
    };
  }
  return {
    ring: "border-white/10 bg-zinc-950/75 hover:border-white/25",
    badge: "bg-white/10 text-zinc-200",
    avatar: "bg-white/[0.06] text-zinc-200 border-white/15",
  };
}

export function Top23LiveStrip({ chart }: Top23LiveStripProps) {
  const topArtists = chart.rankings.artists.slice(0, 10);
  const topTracks = chart.rankings.tracks.slice(0, 5);

  if (topArtists.length === 0 && topTracks.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="RG TOP 23 Artistas Registrados"
      className="mb-12 rounded-3xl border border-white/[0.09] bg-gradient-to-br from-[#121218]/95 via-[#0b0b10]/95 to-[#09090d]/98 p-5 sm:p-6 shadow-[0_24px_80px_rgba(0,0,0,0.45)] backdrop-blur-xl relative overflow-hidden"
    >
      {/* Subtle ambient glow (desktop only to keep low-end mobile GPUs smooth) */}
      <div className="hidden sm:block pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-amber-500/10 blur-3xl" />
      <div className="hidden sm:block pointer-events-none absolute -bottom-24 -left-24 h-64 w-64 rounded-full bg-purple-500/10 blur-3xl" />

      {/* Section Header */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/35 text-[10px] font-mono font-bold tracking-[0.16em] text-amber-300 uppercase">
              <Trophy className="w-3 h-3" />
              RG TOP 23 · TEMPORADA #{chart.season.season_number}
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] font-mono text-emerald-400 uppercase tracking-wider">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              EN VIVO
            </span>
          </div>
          <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-white">
            Artistas Registrados en el Chart
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/studio"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-mono text-[11px] font-extrabold uppercase tracking-wider transition-all active:scale-95"
          >
            <Mic2 className="w-3.5 h-3.5" />
            <span>Grabar &amp; Competir</span>
          </Link>
          <Link
            href="/ranking/season"
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-zinc-200 font-mono text-[11px] font-semibold uppercase tracking-wider transition-all"
          >
            <span>Top 23</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Horizontal Smooth Rail of Registered Top 23 Artists */}
      {topArtists.length > 0 && (
        <div className="relative z-10 flex gap-3 overflow-x-auto pb-2 snap-x snap-mandatory [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.16)_transparent]">
          {topArtists.map((entry) => {
            if (!entry.artist) return null;
            const accent = getRankAccent(entry.rank);
            const initials = entry.artist.stage_name
              .split(/\s+/)
              .slice(0, 2)
              .map((w) => w[0]?.toUpperCase() ?? "")
              .join("") || "RG";

            return (
              <Link
                key={entry.entityId}
                href={`/rg/artists/${entry.artist.slug}`}
                className={`group snap-start shrink-0 w-[210px] sm:w-[224px] rounded-2xl border p-3.5 transition-all duration-300 hover:-translate-y-0.5 ${accent.ring}`}
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className={`inline-flex items-center justify-center min-w-[32px] h-6 px-2 rounded-lg font-mono text-xs font-black tracking-tight ${accent.badge}`}>
                    #{String(entry.rank).padStart(2, "0")}
                  </span>

                  {/* Real movement indicator */}
                  {entry.isNew ? (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-purple-500/20 border border-purple-400/40 text-[10px] font-mono font-bold text-purple-200">
                      <Sparkles className="w-2.5 h-2.5" />
                      NEW
                    </span>
                  ) : typeof entry.movement === "number" && entry.movement > 0 ? (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-mono font-bold text-emerald-400">
                      <TrendingUp className="w-3 h-3" />+{entry.movement}
                    </span>
                  ) : typeof entry.movement === "number" && entry.movement < 0 ? (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-mono font-bold text-rose-400">
                      <TrendingDown className="w-3 h-3" />{entry.movement}
                    </span>
                  ) : (
                    <span className="text-[10px] font-mono text-zinc-500">—</span>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-full border flex items-center justify-center font-mono text-xs font-black shrink-0 ${accent.avatar}`}>
                    {initials}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-white truncate group-hover:text-amber-300 transition-colors">
                      {entry.artist.stage_name}
                    </p>
                    <p className="text-[11px] font-mono text-zinc-400 flex items-center gap-1.5 mt-0.5">
                      <span className="text-amber-300/90 font-semibold">{entry.score} PTS</span>
                      {entry.medals && entry.medals.total > 0 && (
                        <span className="text-zinc-500">· {entry.medals.total}★</span>
                      )}
                    </p>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {/* Optional compact live trending tracks ticker when ranked tracks exist */}
      {topTracks.length > 0 && (
        <div className="relative z-10 mt-4 pt-3.5 border-t border-white/[0.07] flex items-center gap-2 overflow-x-auto [scrollbar-width:none]">
          <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold uppercase tracking-widest text-zinc-400 shrink-0 mr-1">
            <Flame className="w-3 h-3 text-amber-400" />
            Temas en tendencia:
          </span>
          {topTracks.map((t) =>
            t.track ? (
              <Link
                key={t.entityId}
                href={`/rg/tracks/${t.track.id}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] text-zinc-200 shrink-0 transition-colors"
              >
                <span className="font-mono text-[10px] font-bold text-amber-400">#{t.rank}</span>
                <span className="font-medium truncate max-w-[140px]">{t.track.title}</span>
                {t.artist && <span className="text-zinc-500 text-[10px]">· {t.artist.stage_name}</span>}
              </Link>
            ) : null
          )}
        </div>
      )}
    </section>
  );
}
