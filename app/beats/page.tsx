import React from "react";
import Link from "next/link";
import { unstable_cache } from "next/cache";
import { RetryRouteButton } from "@/components/ui/RetryRouteButton";
import { Navbar, Footer } from "@/components/layout";
import { BeatsShopClient } from "@/components/beats";
import { getPublicChart } from "@/lib/ranking/server";
import { getCategories } from "@/lib/data/categories";
import { getRgChart } from "@/lib/rg/product/chart";
import type { ChartData } from "@/lib/rg/product/types";
import { Beat } from "@/types";

export const dynamic = 'force-dynamic';

// Cache public marketplace & TOP 23 reads for 60s on the server (cuts DB latency by ~95%)
const getCachedPublicChart = unstable_cache(
  async () => getPublicChart(),
  ["rg-beats-public-chart-v1"],
  { revalidate: 60 }
);

const getCachedCategories = unstable_cache(
  async () => getCategories(),
  ["rg-beats-categories-v1"],
  { revalidate: 120 }
);

const getCachedRgChart = unstable_cache(
  async () => getRgChart(),
  ["rg-top23-public-chart-v1"],
  { revalidate: 60 }
);

export default async function BeatsPage() {
  let beats: Beat[] = [];
  let categoryFilters: { id: string; label: string }[] = [{ id: "all", label: "ALL" }];
  let rgChart: ChartData | null = null;
  let fetchError: string | null = null;

  try {
    const [chart, fetchedCategories, liveRgChart] = await Promise.all([
      getCachedPublicChart(),
      getCachedCategories(),
      getCachedRgChart().catch(() => null),
    ]);

    beats = [...chart.entries, ...chart.outside].map(entry => ({ ...entry.beat, currentRank: entry.rank, previousRank: entry.previousRank, rankingPeriod: chart.period, weeklyVotes: entry.votes }));
    rgChart = liveRgChart;
    categoryFilters = [
      { id: "all", label: "ALL" },
      ...fetchedCategories.map((c) => ({
        id: c.slug,
        label: c.name.toUpperCase(),
      })),
    ];
  } catch (err) {
    console.error("[BeatsPage] Error loading marketplace data from Supabase:", err instanceof Error ? err.message : "Error desconocido");
    fetchError = "Unable to connect to the audio discography database. Please verify your connection or try again shortly.";
  }

  return (
    <div className="relative min-h-screen bg-transparent text-white flex flex-col selection:bg-purple-500/30 selection:text-white">

      <Navbar />

      <main className="relative z-10 flex-1 pt-28 sm:pt-32 pb-24 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto w-full">
        {/* New-Gen Editorial Beat Gallery Hero */}
        <div className="relative mb-10 sm:mb-12 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-2xl space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/10 text-[10px] font-mono tracking-[0.2em] text-amber-300 uppercase">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
                STUDIO ARCHIVE // NEXT-GEN
              </span>
              {beats.length > 0 && (
                <span className="text-[11px] font-mono text-zinc-400 uppercase tracking-wider">
                  {beats.length} BEATS DISPONIBLES
                </span>
              )}
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-black tracking-tight text-white uppercase leading-[0.95]">
              BEATS <span className="text-transparent bg-clip-text bg-gradient-to-r from-amber-300 via-amber-100 to-purple-300">&amp; TOP 23</span>
            </h1>
            <p className="text-sm sm:text-base text-zinc-400 max-w-xl leading-relaxed">
              Explora el catálogo en vinilo 3D o lista Top 23, graba directo en RGodBeat Studio y compite con los artistas registrados del chart.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link
              href="/studio"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-amber-400 hover:bg-amber-300 text-black font-mono text-xs font-extrabold uppercase tracking-wider transition-all active:scale-95 shadow-[0_0_24px_rgba(251,191,36,0.22)]"
            >
              <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />
              <span>Abrir Studio</span>
            </Link>
            <Link
              href="/ranking/season"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/12 text-white font-mono text-xs font-bold uppercase tracking-wider transition-all"
            >
              <span>Ver RG TOP 23 →</span>
            </Link>
          </div>
        </div>

        {fetchError ? (
          /* Clean Editorial User-Facing Error State (Zero Silent Mock Fallback) */
          <div className="rounded-2xl border border-red-500/20 bg-red-950/10 p-8 sm:p-12 text-center max-w-2xl mx-auto my-12 space-y-6">
            <div className="w-12 h-12 mx-auto rounded-full bg-red-500/10 border border-red-500/30 flex items-center justify-center text-red-400">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            </div>

            <div className="space-y-2">
              <h3 className="text-lg font-bold text-white uppercase tracking-wider">
                Database Temporarily Unavailable
              </h3>
              <p className="text-sm text-zinc-400 max-w-md mx-auto leading-relaxed">
                {fetchError}
              </p>
            </div>

            <div className="pt-2">
              <RetryRouteButton
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-mono tracking-wider uppercase text-white transition-all cursor-pointer"
              >
                <span>↻ RETRY CONNECTION</span>
              </RetryRouteButton>
            </div>
          </div>
        ) : (
          <BeatsShopClient
            initialBeats={beats}
            categories={categoryFilters}
            rgChart={rgChart}
          />
        )}
      </main>

      <Footer />
    </div>
  );
}
