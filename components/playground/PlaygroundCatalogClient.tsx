"use client";

import React, { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowLeft, Gamepad2, MessageCircle, Sparkles } from 'lucide-react';
import {
  PLAYGROUND_CATEGORIES,
  getPlaygroundGamesByCategory,
} from '@/lib/playground/catalog';
import {
  getLocalPlaygroundScoresSnapshot,
  getServerPlaygroundScoresSnapshot,
  subscribePlaygroundScores,
} from '@/lib/playground/scores';
import { GameCard } from './GameCard';

interface PlaygroundCatalogClientProps {
  cameFromRooms?: boolean;
}

export function PlaygroundCatalogClient({
  cameFromRooms = false,
}: PlaygroundCatalogClientProps) {
  const scores = useSyncExternalStore(
    subscribePlaygroundScores,
    getLocalPlaygroundScoresSnapshot,
    getServerPlaygroundScoresSnapshot
  );

  return (
    <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 pb-16 pt-4 space-y-8">
      {/* Compact Hero Header */}
      <header className="rounded-3xl bg-gradient-to-br from-[#161124] via-[#100e17] to-[#0b0b10] border border-white/10 p-5 sm:p-7 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-2 max-w-xl">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#a855f7]/15 border border-[#a855f7]/35 text-[10px] font-mono font-bold uppercase tracking-[0.18em] text-[#e9d5ff]">
            <Gamepad2 className="w-3.5 h-3.5 text-[#fbbf24]" />
            <span>RG Playground</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            Minijuegos rápidos para desconectar y afinar el oído
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
            Entra y juega directo desde tu teléfono o computadora. Tus récords de entretenimiento se
            guardan en este dispositivo y son independientes del TOP 23 y RG Coins.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {cameFromRooms && (
            <Link
              href="/rooms"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#a855f7] hover:bg-[#c084fc] text-white text-xs font-mono font-bold transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Volver a mi Room</span>
            </Link>
          )}
          {!cameFromRooms && (
            <Link
              href="/rooms"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/12 text-xs font-mono text-zinc-100 transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5 text-[#c084fc]" />
              <span>La Plaza · Rooms</span>
            </Link>
          )}
          <Link
            href="/park"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-xs font-mono text-zinc-300 transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#fbbf24]" />
            <span>The Park</span>
          </Link>
        </div>
      </header>

      {/* Categories */}
      <div className="space-y-8">
        {PLAYGROUND_CATEGORIES.map((category) => {
          const games = getPlaygroundGamesByCategory(category.id);
          if (games.length === 0) return null;

          return (
            <section key={category.id} className="space-y-3.5">
              <div className="flex items-end justify-between gap-2 border-b border-white/[0.07] pb-2.5">
                <div>
                  <h2
                    className="text-xs font-mono font-extrabold uppercase tracking-[0.2em]"
                    style={{ color: category.accentColor }}
                  >
                    {category.title}
                  </h2>
                  <p className="text-xs text-zinc-400 mt-0.5">{category.subtitle}</p>
                </div>
                <span className="text-[11px] font-mono text-zinc-500 shrink-0">
                  {games.filter((g) => g.status === 'available').length}/{games.length} activos
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {games.map((game) => (
                  <GameCard
                    key={game.id}
                    game={game}
                    personalBest={scores[game.id] ?? null}
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
