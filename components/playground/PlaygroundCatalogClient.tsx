"use client";

import React, { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowLeft, Gamepad2, Lock, MessageCircle, Sparkles } from 'lucide-react';
import {
  PLAYGROUND_GAMES,
  getAvailablePlaygroundGames,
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

  const availableGames = getAvailablePlaygroundGames();
  const upcomingGames = PLAYGROUND_GAMES.filter((g) => g.status === 'coming_soon');

  return (
    <div className="w-full max-w-4xl mx-auto px-4 sm:px-6 pb-16 pt-3 space-y-6">
      {/* Ultra-Clean Minimal Header */}
      <header className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-2xl bg-[#a855f7]/15 border border-[#a855f7]/35 flex items-center justify-center">
            <Gamepad2 className="w-4.5 h-4.5 text-[#fbbf24]" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-white">
              RG Playground
            </h1>
          </div>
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

      {/* Main Visual Grid — Only Playable Games Front & Center */}
      <section aria-label="Juegos disponibles" className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {availableGames.map((game) => (
          <GameCard
            key={game.id}
            game={game}
            personalBest={scores[game.id] ?? null}
          />
        ))}
      </section>

      {/* Subtle Compact Coming Soon Strip */}
      {upcomingGames.length > 0 && (
        <footer className="pt-2 flex items-center justify-center gap-2 flex-wrap text-[11px] font-mono text-zinc-500">
          <span className="inline-flex items-center gap-1 text-zinc-600">
            <Lock className="w-3 h-3" />
            <span>Próximamente:</span>
          </span>
          {upcomingGames.map((g) => (
            <span
              key={g.id}
              className="px-2.5 py-0.5 rounded-full bg-white/[0.03] border border-white/[0.06] text-zinc-500"
            >
              {g.name}
            </span>
          ))}
        </footer>
      )}
    </div>
  );
}
