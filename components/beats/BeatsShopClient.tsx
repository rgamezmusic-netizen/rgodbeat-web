"use client";

import React, { useState, useMemo } from "react";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { BeatSearch, BeatFilters, BeatSort, BeatGrid, Top23LiveStrip } from "@/components/beats";
import { Beat, SortOption } from "@/types";
import type { ChartData } from "@/lib/rg/product/types";
import { useBrowsePreferences } from "@/lib/browser/browse-preferences";
import { ARTIST_DEVELOPMENT, formatServicePrice, serviceInquiryMessage } from "@/lib/data/services";
import { ContactButton } from "@/components/contact/ContactProvider";

interface CategoryFilterItem {
  id: string;
  label: string;
}

interface BeatsShopClientProps {
  initialBeats: Beat[];
  categories: CategoryFilterItem[];
  rgChart?: ChartData | null;
}

export function BeatsShopClient({ initialBeats, categories, rgChart }: BeatsShopClientProps) {
  const router = useRouter();
  const [{ searchQuery, activeGenre, currentSort }, updateBrowse] = useBrowsePreferences();
  const setSearchQuery = (searchQuery: string) => updateBrowse({ searchQuery });
  const setActiveGenre = (activeGenre: string) => updateBrowse({ activeGenre });
  const setCurrentSort = (currentSort: SortOption) => updateBrowse({ currentSort });
  const [isProcessingService, setIsProcessingService] = useState<string | null>(null);

  const handlePurchaseService = async (serviceId: string) => {
    try {
      setIsProcessingService(serviceId);
      const res = await fetch("/api/checkout/service", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ serviceId }),
      });
      const data = await res.json();
      if (res.ok && data.url) {
        window.location.href = data.url;
      } else if (res.status === 401) {
        router.push(`/login?redirect=${encodeURIComponent(window.location.pathname)}`);
      } else {
        alert(data.error || "Ocurrió un error al procesar la compra.");
      }
    } catch (err) {
      console.error(err);
      alert("Error de conexión.");
    } finally {
      setIsProcessingService(null);
    }
  };

  // Filter and sort beats dynamically on the client
  const filteredAndSortedBeats = useMemo(() => {
    let result = [...initialBeats];

    // 1. Filter by category
    if (activeGenre !== "all") {
      result = result.filter((beat) => beat.genre.toLowerCase() === activeGenre.toLowerCase());
    }

    // 2. Filter by search query (title, genre, mood, bpm, key, tags)
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter((beat) => {
        return (
          beat.title.toLowerCase().includes(q) ||
          beat.genre.toLowerCase().includes(q) ||
          beat.mood.toLowerCase().includes(q) ||
          beat.key.toLowerCase().includes(q) ||
          beat.bpm.toString().includes(q) ||
          beat.tags.some((tag) => tag.toLowerCase().includes(q))
        );
      });
    }

    // 3. Sort results
    result.sort((a, b) => {
      switch (currentSort) {
        case "ranking":
          return (a.currentRank ?? Number.MAX_SAFE_INTEGER) - (b.currentRank ?? Number.MAX_SAFE_INTEGER);
        case "price_asc":
          return a.price - b.price;
        case "price_desc":
          return b.price - a.price;
        case "bpm_asc":
          return a.bpm - b.bpm;
        case "bpm_desc":
          return b.bpm - a.bpm;
        case "latest":
        default:
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
    });

    return result;
  }, [initialBeats, searchQuery, activeGenre, currentSort]);

  const handleResetFilters = () => {
    updateBrowse({ searchQuery: "", activeGenre: "all", currentSort: "latest" });
  };

  return (
    <>
      {/* Sleek Glass Controls Bar: Search, Category Filters, Sort */}
      <div className="space-y-4 mb-8 p-4 sm:p-5 rounded-3xl border border-white/[0.08] bg-[#101016]/80 backdrop-blur-xl shadow-[0_16px_50px_rgba(0,0,0,0.35)]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex-1 max-w-xl">
            <BeatSearch
              value={searchQuery}
              onChange={setSearchQuery}
              onClear={() => setSearchQuery("")}
              resultCount={filteredAndSortedBeats.length}
            />
          </div>

          <div className="shrink-0 flex items-center justify-between sm:justify-end gap-4">
            <span className="text-xs font-mono text-zinc-500 lg:hidden">
              {filteredAndSortedBeats.length} {filteredAndSortedBeats.length === 1 ? "RESULT" : "RESULTS"}
            </span>
            <BeatSort
              currentSort={currentSort}
              onSortChange={setCurrentSort}
            />
          </div>
        </div>

        <div className="pt-1 border-t border-white/[0.06]">
          <BeatFilters
            activeGenre={activeGenre}
            onSelectGenre={setActiveGenre}
            categories={categories}
          />
        </div>

        {/* AI Beat Creator Strip (Coming Soon until billing flag is enabled) */}
        <div className="pt-3 border-t border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#a855f7]/15 border border-[#a855f7]/40 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-[#c084fc]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-mono font-extrabold uppercase tracking-wider text-white">
                  Creador de Beats IA
                </span>
                {process.env.NEXT_PUBLIC_BEAT_CREATOR_ENABLED !== "true" && (
                  <span className="px-2 py-0.5 rounded-full bg-[#fbbf24]/15 border border-[#fbbf24]/50 text-[#fbbf24] text-[9px] font-mono font-extrabold uppercase tracking-wider">
                    COMING SOON
                  </span>
                )}
              </div>
              <p className="text-[11px] text-white/65 truncate">
                Describe el beat que quieres y genéralo con IA para grabar tus voces directo en RGodBeat Studio.
              </p>
            </div>
          </div>

          {process.env.NEXT_PUBLIC_BEAT_CREATOR_ENABLED === "true" ? (
            <Link
              href="/studio"
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#a855f7] to-[#7c3aed] hover:from-[#c084fc] hover:to-[#a855f7] text-white text-xs font-mono font-bold uppercase tracking-wider shrink-0 text-center transition-all shadow-md"
            >
              Crear Beat en Studio →
            </Link>
          ) : (
            <span className="px-3.5 py-2 rounded-xl bg-zinc-900/90 border border-[#a855f7]/30 text-[#c084fc] text-[11px] font-mono font-bold uppercase tracking-wider shrink-0 text-center select-none">
              Próximamente
            </span>
          )}
        </div>
      </div>

      {/* Main Next-Gen Beats Gallery (3D Vinyls + Top 23 Chart List Switcher) */}
      <div className="mb-12">
        <BeatGrid
          beats={filteredAndSortedBeats}
          onResetFilters={handleResetFilters}
        />
      </div>

      {/* Live RG TOP 23 Registered Artists & Trending Tracks */}
      {rgChart && <Top23LiveStrip chart={rgChart} />}

      {/* Special Shop Offers */}
      <div className="mt-4">
        <div className="flex items-center gap-2 mb-5">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
          <h2 className="text-xs font-mono tracking-[0.18em] text-amber-400 uppercase font-bold">
            EXCLUSIVOS DEL SHOP
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* THE PARK Card */}
          <div className="relative overflow-hidden p-6 rounded-3xl border border-cyan-500/25 bg-gradient-to-br from-cyan-950/30 via-[#0d1016]/90 to-[#09090d]/95 shadow-[0_0_30px_rgba(6,182,212,0.08)] flex flex-col justify-between group hover:border-cyan-400/45 transition-all">
            <div className="absolute top-0 right-0 w-64 h-64 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />
            <div className="relative z-10">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-xl font-black text-white tracking-tight">{ARTIST_DEVELOPMENT.title}</h3>
                <span className="px-2.5 py-1 text-[10px] font-mono font-bold bg-amber-400 text-black rounded-full uppercase shrink-0">OFERTA</span>
              </div>
            </div>
            <div className="relative z-10 flex flex-wrap gap-4 items-end justify-between mt-auto">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-xl font-black text-emerald-300 font-mono">{formatServicePrice(ARTIST_DEVELOPMENT)}</span>
                <del className="text-sm text-zinc-500 font-mono">{formatServicePrice({ ...ARTIST_DEVELOPMENT, price: ARTIST_DEVELOPMENT.regularPrice! })}</del>
              </div>
              <ContactButton subject={`Consulta: ${ARTIST_DEVELOPMENT.title}`} message={serviceInquiryMessage(ARTIST_DEVELOPMENT)} variant="outline" size="sm">CONSULTAR PROGRAMA</ContactButton>
            </div>
          </div>

          {/* STUDIO PRO Card */}
          <div className="relative overflow-hidden p-6 rounded-3xl border border-purple-500/25 bg-gradient-to-br from-purple-950/30 via-[#100d18]/90 to-[#09090d]/95 shadow-[0_0_30px_rgba(168,85,247,0.08)] flex flex-col justify-between group hover:border-purple-400/45 transition-all">
            <div className="absolute top-0 right-0 w-64 h-64 bg-purple-500/10 rounded-full blur-3xl pointer-events-none" />
            <div className="relative z-10">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-2xl font-black text-white uppercase tracking-tight">Studio Pro</h3>
                <span className="px-2.5 py-1 text-[10px] font-mono font-bold bg-amber-400 text-black rounded-full uppercase">50% OFF</span>
              </div>
            </div>
            <div className="relative z-10 flex items-end justify-between mt-auto">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-3xl font-black text-white font-mono">$10<span className="text-lg text-purple-400">.00</span></span>
                <span className="text-sm text-zinc-500 line-through font-mono">$20.00</span>
              </div>
              <button
                onClick={() => handlePurchaseService("studio_pro")}
                disabled={isProcessingService === "studio_pro"}
                className="px-6 py-2.5 rounded-full bg-purple-600 hover:bg-purple-500 text-white font-bold font-mono text-xs uppercase tracking-wider transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
              >
                {isProcessingService === "studio_pro" ? "Procesando..." : "Activar 30 Días"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
