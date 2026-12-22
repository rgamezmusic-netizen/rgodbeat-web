"use client";

import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Check, Copy, Delete, HelpCircle, Share2, Trophy } from 'lucide-react';
import {
  DAILY_PUZZLE_MAX_ATTEMPTS,
  DAILY_PUZZLE_WORD_LENGTH,
  buildDailyPuzzleShareText,
  buildKeyboardStateMap,
  computeDailyPuzzleScore,
  evaluateDailyGuess,
  getDailyEntryForKey,
  getUtcDayKey,
  loadDailyPuzzleState,
  normalizePuzzleInput,
  saveDailyPuzzleState,
} from '@/lib/playground/games/daily-puzzle/engine';
import {
  getLocalPlaygroundScoresSnapshot,
  getServerPlaygroundScoresSnapshot,
  recordLocalPlaygroundScore,
  subscribePlaygroundScores,
} from '@/lib/playground/scores';
import { playUiSfx, triggerHaptic } from '@/lib/playground/audio';
import type { DailyPuzzleLetterState, DailyPuzzleTile } from '@/lib/playground/types';
import { GameShell } from './GameShell';

const KEYBOARD_ROWS = [
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
  ['ENTER', 'Z', 'X', 'C', 'V', 'B', 'N', 'M', 'BACK'],
] as const;

function tileStyle(state: DailyPuzzleLetterState, filled: boolean): string {
  switch (state) {
    case 'correct':
      return 'bg-emerald-500/25 border-emerald-400 text-emerald-100 shadow-[0_0_16px_rgba(16,185,129,0.25)]';
    case 'present':
      return 'bg-[#fbbf24]/25 border-[#fbbf24] text-[#fef3c7] shadow-[0_0_16px_rgba(251,191,36,0.2)]';
    case 'absent':
      return 'bg-zinc-800/80 border-zinc-700 text-zinc-400';
    default:
      return filled
        ? 'bg-white/[0.08] border-[#a855f7]/70 text-white'
        : 'bg-white/[0.02] border-white/10 text-zinc-500';
  }
}

function keyStyle(state?: DailyPuzzleLetterState): string {
  switch (state) {
    case 'correct':
      return 'bg-emerald-500/30 border-emerald-400/70 text-emerald-100';
    case 'present':
      return 'bg-[#fbbf24]/25 border-[#fbbf24]/70 text-[#fef3c7]';
    case 'absent':
      return 'bg-zinc-900 border-zinc-800 text-zinc-500';
    default:
      return 'bg-white/[0.07] hover:bg-white/[0.14] border-white/12 text-white';
  }
}

export function DailyPuzzleClient() {
  const dayKey = useMemo(() => getUtcDayKey(), []);
  const dailyEntry = useMemo(() => getDailyEntryForKey(dayKey), [dayKey]);
  const targetWord = dailyEntry.word;

  const [guesses, setGuesses] = useState<string[]>(() => {
    const saved = loadDailyPuzzleState(dayKey);
    return saved ? saved.guesses : [];
  });
  const [status, setStatus] = useState<'playing' | 'won' | 'lost'>(() => {
    const saved = loadDailyPuzzleState(dayKey);
    return saved ? saved.status : 'playing';
  });
  const [currentInput, setCurrentInput] = useState<string>('');
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [showHelp, setShowHelp] = useState<boolean>(false);

  const localScores = useSyncExternalStore(
    subscribePlaygroundScores,
    getLocalPlaygroundScoresSnapshot,
    getServerPlaygroundScoresSnapshot
  );
  const personalBest = localScores['daily-puzzle']?.bestScore ?? 0;

  const evaluatedRows = useMemo<DailyPuzzleTile[][]>(
    () => guesses.map((g) => evaluateDailyGuess(g, targetWord)),
    [guesses, targetWord]
  );

  const keyStates = useMemo(() => buildKeyboardStateMap(evaluatedRows), [evaluatedRows]);

  const flashNotice = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 2200);
  }, []);

  const handleKey = useCallback(
    (key: string) => {
      if (status !== 'playing') return;

      if (key === 'BACK' || key === 'Backspace') {
        triggerHaptic('tap');
        setCurrentInput((prev) => prev.slice(0, -1));
        return;
      }

      if (key === 'ENTER' || key === 'Enter') {
        const clean = normalizePuzzleInput(currentInput);
        if (clean.length < DAILY_PUZZLE_WORD_LENGTH) {
          triggerHaptic('miss');
          flashNotice('Escribe una palabra de 5 letras.');
          return;
        }

        const nextGuesses = [...guesses, clean];
        const won = clean === targetWord;
        const lost = !won && nextGuesses.length >= DAILY_PUZZLE_MAX_ATTEMPTS;
        const nextStatus: 'playing' | 'won' | 'lost' = won ? 'won' : lost ? 'lost' : 'playing';

        setGuesses(nextGuesses);
        setCurrentInput('');
        setStatus(nextStatus);
        saveDailyPuzzleState({ dayKey, guesses: nextGuesses, status: nextStatus });

        if (won) {
          playUiSfx('new_best');
          triggerHaptic('combo');
        } else if (lost) {
          playUiSfx('miss');
          triggerHaptic('miss');
        } else {
          playUiSfx('tap');
          triggerHaptic('tap');
        }

        if (won || lost) {
          const score = computeDailyPuzzleScore(won, nextGuesses.length);
          recordLocalPlaygroundScore({
            gameId: 'daily-puzzle',
            score,
            mode: 'solo',
            won,
          });
        }
        return;
      }

      const letter = normalizePuzzleInput(key);
      if (letter.length === 1) {
        triggerHaptic('tap');
        playUiSfx('tap');
        setCurrentInput((prev) =>
          prev.length < DAILY_PUZZLE_WORD_LENGTH ? prev + letter : prev
        );
      }
    },
    [status, currentInput, guesses, targetWord, dayKey, flashNotice]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key === 'Enter' || e.key === 'Backspace' || /^[a-zA-Z]$/.test(e.key)) {
        e.preventDefault();
        handleKey(e.key);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleKey]);

  const handleShare = useCallback(async () => {
    const text = buildDailyPuzzleShareText(dayKey, evaluatedRows, status === 'won');
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2400);
        return;
      }
    } catch {
      /* fallback below */
    }
    flashNotice('Copia tu resultado desde el portapapeles.');
  }, [dayKey, evaluatedRows, status, flashNotice]);

  return (
    <GameShell
      title="RG Daily Puzzle"
      subtitle={`Palabra musical del día (${dayKey}) · 5 letras · 6 intentos`}
      backHref="/playground"
      backLabel="Playground"
      rightSlot={
        personalBest > 0 ? (
          <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#fbbf24]/10 border border-[#fbbf24]/30 text-[11px] font-mono text-[#fbbf24]">
            <Trophy className="w-3.5 h-3.5" />
            <span>{personalBest}</span>
          </div>
        ) : null
      }
    >
      <div className="rounded-2xl sm:rounded-3xl bg-[#0e0d14] border border-emerald-400/25 shadow-[0_24px_80px_rgba(0,0,0,0.8)] p-3.5 sm:p-6 flex flex-col items-center gap-4">
        {/* Compact Musical Clue + Visual Help Toggle */}
        <div className="w-full max-w-md flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/12 border border-emerald-400/35 text-xs font-mono font-bold text-emerald-200">
            <span>{dailyEntry.emoji}</span>
            <span>Pista: {dailyEntry.clue}</span>
          </div>

          <button
            type="button"
            onClick={() => setShowHelp((v) => !v)}
            aria-label="Cómo se juega"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[11px] font-mono text-zinc-300 cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span>¿Cómo jugar?</span>
          </button>
        </div>

        {/* 2-Second Visual Example (auto-shown before first guess or when toggled) */}
        {(showHelp || (guesses.length === 0 && status === 'playing')) && (
          <div className="w-full max-w-md rounded-2xl bg-black/45 border border-white/[0.08] px-3.5 py-2.5 flex flex-col items-center gap-2 text-center">
            <div className="flex items-center gap-1.5">
              {[
                { l: 'R', cls: 'bg-emerald-500/30 border-emerald-400 text-emerald-100' },
                { l: 'I', cls: 'bg-zinc-800 border-zinc-700 text-zinc-400' },
                { l: 'T', cls: 'bg-[#fbbf24]/30 border-[#fbbf24] text-[#fef3c7]' },
                { l: 'M', cls: 'bg-zinc-800 border-zinc-700 text-zinc-400' },
                { l: 'O', cls: 'bg-zinc-800 border-zinc-700 text-zinc-400' },
              ].map((ex, i) => (
                <span
                  key={i}
                  className={`w-7 h-7 rounded-lg border text-xs font-mono font-extrabold flex items-center justify-center ${ex.cls}`}
                >
                  {ex.l}
                </span>
              ))}
            </div>
            <div className="flex items-center justify-center gap-3 text-[10px] font-mono text-zinc-400 flex-wrap">
              <span>
                <strong className="text-emerald-300">Verde</strong>: sitio exacto
              </span>
              <span>
                <strong className="text-[#fbbf24]">Dorado</strong>: otro sitio
              </span>
              <span>
                <strong className="text-zinc-500">Gris</strong>: no está
              </span>
            </div>
          </div>
        )}

        {/* Toast notice */}
        <div className="h-5 flex items-center justify-center">
          {notice && (
            <span className="px-3 py-0.5 rounded-full bg-[#a855f7]/25 border border-[#a855f7]/50 text-[11px] font-mono text-[#e9d5ff]">
              {notice}
            </span>
          )}
        </div>

        {/* 5x6 Tile Board */}
        <div
          className="grid grid-rows-6 gap-1.5 sm:gap-2 w-full max-w-[290px] sm:max-w-[320px]"
          aria-label="Tablero de RG Daily Puzzle"
        >
          {Array.from({ length: DAILY_PUZZLE_MAX_ATTEMPTS }).map((_, rowIdx) => {
            const evaluated = evaluatedRows[rowIdx];
            const isCurrentRow = rowIdx === guesses.length && status === 'playing';
            return (
              <div key={rowIdx} className="grid grid-cols-5 gap-1.5 sm:gap-2">
                {Array.from({ length: DAILY_PUZZLE_WORD_LENGTH }).map((__, colIdx) => {
                  const tile = evaluated?.[colIdx];
                  const letter = tile
                    ? tile.letter
                    : isCurrentRow
                      ? (currentInput[colIdx] ?? '')
                      : '';
                  const state: DailyPuzzleLetterState = tile ? tile.state : 'empty';
                  return (
                    <div
                      key={colIdx}
                      className={`aspect-square rounded-xl border flex items-center justify-center text-xl sm:text-2xl font-mono font-extrabold uppercase select-none transition-all ${tileStyle(
                        state,
                        Boolean(letter)
                      )}`}
                    >
                      {letter}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>

        {/* Result Banner (Won / Lost) */}
        {status !== 'playing' && (
          <div className="w-full max-w-md rounded-2xl bg-black/55 border border-white/12 p-4 text-center space-y-2.5">
            <div className="text-base font-extrabold text-white">
              {status === 'won'
                ? `¡Lo lograste en ${guesses.length}/${DAILY_PUZZLE_MAX_ATTEMPTS}!`
                : `Palabra del día: ${targetWord}`}
            </div>
            <p className="text-xs font-mono text-zinc-400">
              {status === 'won'
                ? `+${computeDailyPuzzleScore(true, guesses.length)} pts de entretenimiento · Mañana habrá una nueva palabra.`
                : 'Mañana tendrás un nuevo reto musical.'}
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleShare()}
                className="px-5 py-2 rounded-full bg-gradient-to-r from-[#a855f7] to-[#7c3aed] hover:from-[#c084fc] hover:to-[#a855f7] text-white text-xs font-mono font-extrabold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copiado ✓' : 'Compartir resultado'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleShare()}
                aria-label="Copiar cuadrícula"
                className="p-2 rounded-full bg-white/[0.07] hover:bg-white/[0.14] border border-white/12 text-zinc-200 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Mobile-Friendly On-Screen Keyboard */}
        <div className="w-full max-w-md space-y-1.5 pt-1 select-none touch-manipulation">
          {KEYBOARD_ROWS.map((row, rowIdx) => (
            <div key={rowIdx} className="flex items-center justify-center gap-1 sm:gap-1.5">
              {row.map((key) => {
                const isAction = key === 'ENTER' || key === 'BACK';
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={status !== 'playing'}
                    onClick={() => handleKey(key)}
                    aria-label={key === 'BACK' ? 'Borrar letra' : key}
                    className={`h-11 sm:h-12 rounded-xl border font-mono font-bold transition-all active:scale-95 cursor-pointer disabled:opacity-45 ${
                      isAction
                        ? 'px-2.5 sm:px-3.5 text-[11px] bg-[#a855f7]/20 hover:bg-[#a855f7]/35 border-[#a855f7]/45 text-[#f3e8ff]'
                        : `flex-1 max-w-[38px] text-xs sm:text-sm ${keyStyle(keyStates[key])}`
                    }`}
                  >
                    {key === 'BACK' ? <Delete className="w-4 h-4 mx-auto" /> : key}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </GameShell>
  );
}
