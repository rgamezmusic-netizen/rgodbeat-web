"use client";

import React from 'react';
import Link from 'next/link';
import { Play, Trophy, Users } from 'lucide-react';
import type { PlaygroundGameEntry, PlaygroundPersonalBest } from '@/lib/playground/types';

interface GameCardProps {
  game: PlaygroundGameEntry;
  personalBest?: PlaygroundPersonalBest | null;
}

/**
 * Custom minimalist visual preview per game so visitors recognize each game in 1 second.
 */
function GameVisualStage({ game }: { game: PlaygroundGameEntry }) {
  if (game.icon === 'snake') {
    return (
      <div className="relative h-32 sm:h-36 w-full rounded-2xl bg-[#08070e] border border-white/[0.07] overflow-hidden flex items-center justify-center">
        <div
          className="absolute inset-0 opacity-30"
          style={{
            backgroundImage:
              'radial-gradient(circle, rgba(168,85,247,0.55) 1px, transparent 1px)',
            backgroundSize: '18px 18px',
          }}
        />
        <svg viewBox="0 0 220 90" className="w-48 h-20 relative z-10" aria-hidden="true">
          <path
            d="M 24 62 Q 62 18, 108 46 T 178 36"
            fill="none"
            stroke="#a855f7"
            strokeWidth="12"
            strokeLinecap="round"
            opacity="0.9"
          />
          <circle cx="182" cy="34" r="8" fill="#c084fc" />
          <circle cx="185" cy="31" r="1.8" fill="#ffffff" />
          <circle cx="185" cy="37" r="1.8" fill="#ffffff" />
          <circle cx="204" cy="24" r="4.5" fill="#fbbf24" />
          <circle cx="64" cy="26" r="3" fill="#e9d5ff" opacity="0.8" />
          <circle cx="136" cy="70" r="3" fill="#34d399" opacity="0.85" />
        </svg>
      </div>
    );
  }

  if (game.icon === 'puzzle') {
    const miniTiles = [
      { l: 'B', cls: 'bg-zinc-800 border-zinc-700 text-zinc-400' },
      { l: 'E', cls: 'bg-[#fbbf24]/25 border-[#fbbf24] text-[#fef3c7]' },
      { l: 'A', cls: 'bg-zinc-800 border-zinc-700 text-zinc-400' },
      { l: 'T', cls: 'bg-emerald-500/25 border-emerald-400 text-emerald-100' },
      { l: 'S', cls: 'bg-zinc-800 border-zinc-700 text-zinc-400' },
      { l: 'R', cls: 'bg-emerald-500/30 border-emerald-400 text-emerald-100' },
      { l: 'I', cls: 'bg-emerald-500/30 border-emerald-400 text-emerald-100' },
      { l: 'T', cls: 'bg-emerald-500/30 border-emerald-400 text-emerald-100' },
      { l: 'M', cls: 'bg-emerald-500/30 border-emerald-400 text-emerald-100' },
      { l: 'O', cls: 'bg-emerald-500/30 border-emerald-400 text-emerald-100' },
    ];
    return (
      <div className="relative h-32 sm:h-36 w-full rounded-2xl bg-[#080a0c] border border-white/[0.07] overflow-hidden flex items-center justify-center">
        <div className="grid grid-cols-5 gap-1.5">
          {miniTiles.map((t, idx) => (
            <span
              key={idx}
              className={`w-8 h-8 rounded-lg border text-xs font-mono font-extrabold flex items-center justify-center ${t.cls}`}
            >
              {t.l}
            </span>
          ))}
        </div>
      </div>
    );
  }

  if (game.icon === 'rhythm') {
    const pads = [
      { label: 'KICK', color: '#a855f7', lit: true },
      { label: 'SNARE', color: '#fbbf24', lit: false },
      { label: 'HAT', color: '#34d399', lit: false },
      { label: '808', color: '#38bdf8', lit: true },
    ];
    return (
      <div className="relative h-32 sm:h-36 w-full rounded-2xl bg-[#0a090f] border border-white/[0.07] overflow-hidden flex items-center justify-center">
        <div className="grid grid-cols-2 gap-2 w-36">
          {pads.map((p) => (
            <div
              key={p.label}
              style={{
                borderColor: p.lit ? p.color : 'rgba(255,255,255,0.12)',
                boxShadow: p.lit ? `0 0 18px ${p.color}55` : undefined,
              }}
              className="h-11 rounded-xl border bg-white/[0.04] flex items-center justify-center gap-1.5 text-[10px] font-mono font-bold text-white"
            >
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: p.color }} />
              <span>{p.label}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (game.icon === 'pitch') {
    return (
      <div className="relative h-32 sm:h-36 w-full rounded-2xl bg-[#070a10] border border-white/[0.07] overflow-hidden flex items-center justify-center">
        <div className="flex items-center gap-5">
          <span className="w-10 h-10 rounded-full border-2 border-[#a855f7]/60 bg-[#a855f7]/15 flex items-center justify-center text-xs font-mono font-bold text-[#e9d5ff] translate-y-3">
            1
          </span>
          <span className="text-sky-300 font-mono text-lg font-black">↗</span>
          <span className="w-11 h-11 rounded-full border-2 border-sky-400 bg-sky-400/20 shadow-[0_0_22px_rgba(56,189,248,0.5)] flex items-center justify-center text-xs font-mono font-bold text-white -translate-y-3">
            2
          </span>
        </div>
      </div>
    );
  }

  if (game.icon === 'frequency') {
    const bars = [
      { h: 'h-7', color: '#a855f7' },
      { h: 'h-10', color: '#38bdf8' },
      { h: 'h-16', color: '#f472b6', peak: true },
      { h: 'h-9', color: '#fbbf24' },
      { h: 'h-6', color: '#34d399' },
    ];
    return (
      <div className="relative h-32 sm:h-36 w-full rounded-2xl bg-[#0a070d] border border-white/[0.07] overflow-hidden flex items-center justify-center">
        <div className="flex items-end gap-2.5 h-20">
          {bars.map((b, i) => (
            <div
              key={i}
              style={{
                backgroundColor: b.color,
                boxShadow: b.peak ? `0 0 18px ${b.color}` : undefined,
              }}
              className={`w-3.5 rounded-full ${b.h}`}
            />
          ))}
        </div>
      </div>
    );
  }

  if (game.icon === 'harmony') {
    const keys = [false, true, false, true, false, false, true, false];
    const lit = new Set([0, 4, 7]);
    return (
      <div className="relative h-32 sm:h-36 w-full rounded-2xl bg-[#0b0907] border border-white/[0.07] overflow-hidden flex items-center justify-center">
        <div className="flex items-end gap-1.5 h-16">
          {keys.map((black, i) => (
            <div
              key={i}
              className={`rounded-b-md border ${
                black ? 'w-3.5 h-10 bg-zinc-900 border-zinc-800' : 'w-4.5 h-16'
              } ${
                lit.has(i)
                  ? 'bg-orange-400 border-amber-200 shadow-[0_0_16px_rgba(251,146,60,0.7)]'
                  : black
                    ? ''
                    : 'bg-white/10 border-white/15'
              }`}
            />
          ))}
        </div>
      </div>
    );
  }

  return null;
}

export function GameCard({ game, personalBest }: GameCardProps) {
  if (game.status !== 'available' || !game.route) {
    if (game.icon === 'pitch') {
    return (
      <div className="relative h-32 sm:h-36 w-full rounded-2xl bg-[#070a10] border border-white/[0.07] overflow-hidden flex items-center justify-center">
        <div className="flex items-center gap-5">
          <span className="w-10 h-10 rounded-full border-2 border-[#a855f7]/60 bg-[#a855f7]/15 flex items-center justify-center text-xs font-mono font-bold text-[#e9d5ff] translate-y-3">
            1
          </span>
          <span className="text-sky-300 font-mono text-lg font-black">↗</span>
          <span className="w-11 h-11 rounded-full border-2 border-sky-400 bg-sky-400/20 shadow-[0_0_22px_rgba(56,189,248,0.5)] flex items-center justify-center text-xs font-mono font-bold text-white -translate-y-3">
            2
          </span>
        </div>
      </div>
    );
  }

  if (game.icon === 'frequency') {
    const bars = [
      { h: 'h-7', color: '#a855f7' },
      { h: 'h-10', color: '#38bdf8' },
      { h: 'h-16', color: '#f472b6', peak: true },
      { h: 'h-9', color: '#fbbf24' },
      { h: 'h-6', color: '#34d399' },
    ];
    return (
      <div className="relative h-32 sm:h-36 w-full rounded-2xl bg-[#0a070d] border border-white/[0.07] overflow-hidden flex items-center justify-center">
        <div className="flex items-end gap-2.5 h-20">
          {bars.map((b, i) => (
            <div
              key={i}
              style={{
                backgroundColor: b.color,
                boxShadow: b.peak ? `0 0 18px ${b.color}` : undefined,
              }}
              className={`w-3.5 rounded-full ${b.h}`}
            />
          ))}
        </div>
      </div>
    );
  }

  if (game.icon === 'harmony') {
    const keys = [false, true, false, true, false, false, true, false];
    const lit = new Set([0, 4, 7]);
    return (
      <div className="relative h-32 sm:h-36 w-full rounded-2xl bg-[#0b0907] border border-white/[0.07] overflow-hidden flex items-center justify-center">
        <div className="flex items-end gap-1.5 h-16">
          {keys.map((black, i) => (
            <div
              key={i}
              className={`rounded-b-md border ${
                black ? 'w-3.5 h-10 bg-zinc-900 border-zinc-800' : 'w-4.5 h-16'
              } ${
                lit.has(i)
                  ? 'bg-orange-400 border-amber-200 shadow-[0_0_16px_rgba(251,146,60,0.7)]'
                  : black
                    ? ''
                    : 'bg-white/10 border-white/15'
              }`}
            />
          ))}
        </div>
      </div>
    );
  }

  return null;
  }

  return (
    <Link
      href={game.route}
      className="group block h-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7] rounded-3xl"
    >
      <div className="h-full rounded-3xl bg-[#111019] border border-white/10 group-hover:border-[#a855f7]/65 group-hover:-translate-y-0.5 p-3.5 sm:p-4 flex flex-col gap-3.5 shadow-[0_14px_44px_rgba(0,0,0,0.5)] transition-all">
        <GameVisualStage game={game} />

        <div className="px-1 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-base sm:text-lg font-extrabold text-white tracking-tight truncate">
              {game.name}
            </h3>
            <div className="mt-0.5 flex items-center gap-2 text-[11px] font-mono text-zinc-400">
              {personalBest && personalBest.bestScore > 0 ? (
                <span className="inline-flex items-center gap-1 text-[#fbbf24]">
                  <Trophy className="w-3 h-3" />
                  <span>{personalBest.bestScore}</span>
                </span>
              ) : game.supportsRoomMultiplayer ? (
                <span className="inline-flex items-center gap-1">
                  <Users className="w-3 h-3" />
                  <span>Solo · Rooms</span>
                </span>
              ) : (
                <span>{game.category === 'music_games' ? 'Ritmo' : 'Diario'}</span>
              )}
            </div>
          </div>

          <span className="w-10 h-10 rounded-full bg-gradient-to-br from-[#a855f7] to-[#7c3aed] group-hover:from-[#c084fc] group-hover:to-[#a855f7] text-white flex items-center justify-center shadow-[0_0_20px_rgba(168,85,247,0.4)] shrink-0 transition-all">
            <Play className="w-4 h-4 ml-0.5" />
          </span>
        </div>
      </div>
    </Link>
  );
}
