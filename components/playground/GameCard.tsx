"use client";

import React from 'react';
import Link from 'next/link';
import {
  Activity,
  AudioLines,
  Gamepad2,
  Grid2x2,
  Lock,
  Music2,
  Play,
  Sliders,
  Trophy,
  Users,
} from 'lucide-react';
import type { PlaygroundGameEntry, PlaygroundPersonalBest } from '@/lib/playground/types';

interface GameCardProps {
  game: PlaygroundGameEntry;
  personalBest?: PlaygroundPersonalBest | null;
}

const DIFFICULTY_LABEL: Record<PlaygroundGameEntry['difficulty'], string> = {
  facil: 'Fácil',
  medio: 'Medio',
  reto: 'Reto',
};

function renderGameIcon(icon: PlaygroundGameEntry['icon'], color: string) {
  const cls = 'w-5 h-5';
  const style = { color };
  switch (icon) {
    case 'snake':
      return <Gamepad2 className={cls} style={style} />;
    case 'puzzle':
      return <Grid2x2 className={cls} style={style} />;
    case 'rhythm':
      return <Activity className={cls} style={style} />;
    case 'pitch':
      return <Music2 className={cls} style={style} />;
    case 'frequency':
      return <Sliders className={cls} style={style} />;
    case 'harmony':
      return <AudioLines className={cls} style={style} />;
  }
}

export function GameCard({ game, personalBest }: GameCardProps) {
  const isAvailable = game.status === 'available' && Boolean(game.route);

  const cardBody = (
    <div
      className={`group relative h-full rounded-2xl border p-4 sm:p-5 flex flex-col justify-between gap-4 transition-all ${
        isAvailable
          ? 'bg-[#111019] border-white/12 hover:border-[#a855f7]/60 hover:bg-[#151320] shadow-[0_12px_40px_rgba(0,0,0,0.45)]'
          : 'bg-[#0c0c12]/80 border-white/[0.06] opacity-75'
      }`}
    >
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center border border-white/10 bg-white/[0.04] shrink-0"
            style={{
              boxShadow: isAvailable ? `0 0 24px ${game.accentColor}26` : undefined,
            }}
          >
            {renderGameIcon(game.icon, isAvailable ? game.accentColor : '#71717a')}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap justify-end">
            <span className="px-2 py-0.5 rounded-full bg-white/[0.05] border border-white/10 text-[10px] font-mono text-zinc-400">
              {DIFFICULTY_LABEL[game.difficulty]}
            </span>
            {isAvailable ? (
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-[10px] font-mono font-bold text-emerald-300">
                Disponible
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/[0.04] border border-white/10 text-[10px] font-mono text-zinc-500">
                <Lock className="w-2.5 h-2.5" />
                Próximamente
              </span>
            )}
          </div>
        </div>

        <div>
          <h3 className="text-base font-extrabold text-white tracking-tight">{game.name}</h3>
          <p className="mt-1 text-xs text-zinc-400 leading-relaxed">{game.shortDescription}</p>
        </div>
      </div>

      <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2">
        {isAvailable ? (
          <>
            <div className="flex items-center gap-2 text-[11px] font-mono text-zinc-400 min-w-0">
              {personalBest && personalBest.bestScore > 0 ? (
                <span className="inline-flex items-center gap-1 text-[#fbbf24]">
                  <Trophy className="w-3.5 h-3.5 shrink-0" />
                  <span>Récord: {personalBest.bestScore}</span>
                </span>
              ) : game.supportsRoomMultiplayer ? (
                <span className="inline-flex items-center gap-1 text-zinc-400">
                  <Users className="w-3.5 h-3.5 shrink-0" />
                  <span>Solo y Rooms</span>
                </span>
              ) : (
                <span>Juego rápido</span>
              )}
            </div>

            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-gradient-to-r from-[#a855f7] to-[#7c3aed] group-hover:from-[#c084fc] group-hover:to-[#a855f7] text-white text-[11px] font-mono font-extrabold uppercase tracking-wider shrink-0 transition-all">
              <Play className="w-3 h-3" />
              <span>Jugar</span>
            </span>
          </>
        ) : (
          <span className="text-[11px] font-mono text-zinc-500">En preparación</span>
        )}
      </div>
    </div>
  );

  if (isAvailable && game.route) {
    return (
      <Link href={game.route} className="block h-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7] rounded-2xl">
        {cardBody}
      </Link>
    );
  }

  return (
    <div aria-disabled="true" className="h-full select-none cursor-default">
      {cardBody}
    </div>
  );
}
