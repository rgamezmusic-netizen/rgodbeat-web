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
    <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 pb-16 pt-3 space-y-7">
      {/* Ultra-Clean Minimal Header */}
      <header className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-2xl bg-[#a855f7]/15 border border-[#a855f7]/35 flex items-center justify-center">
            <Gamepad2 className="w-4.5 h-4.5 text-[#fbbf24]" />
          </div>
          <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-white">
            RG Playground
          </h1>
        </div>

        <div className="flex items-center gap-2">
          {cameFromRooms ? (
            <Link
              href="/rooms"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#a855f7] hover:bg-[#c084fc] text-white text-xs font-mono font-bold transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Mi Room</span>
            </Link>
          ) : (
            <Link
              href="/rooms"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-mono text-zinc-200 transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5 text-[#c084fc]" />
              <span>Rooms</span>
            </Link>
          )}
          <Link
            href="/park"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-xs font-mono text-zinc-300 transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#fbbf24]" />
            <span>The Park</span>
          </Link>
        </div>
      </header>

      {/* Clean Visual Category Grids */}
      <div className="space-y-7">
        {PLAYGROUND_CATEGORIES.map((category) => {
          const games = getPlaygroundGamesByCategory(category.id, { onlyAvailable: true });
          if (games.length === 0) return null;

          return (
            <section key={category.id} className="space-y-3">
              <h2
                className="text-[11px] font-mono font-extrabold uppercase tracking-[0.2em]"
                style={{ color: category.accentColor }}
              >
                {category.title}
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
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
