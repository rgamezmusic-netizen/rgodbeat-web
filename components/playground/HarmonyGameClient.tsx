"use client";

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Heart, Play, RotateCcw, Trophy, Volume2 } from 'lucide-react';
import {
  buildHarmonyRound,
  computeHarmonyPoints,
  type HarmonyChordOption,
  type HarmonyRound,
} from '@/lib/playground/games/harmony/engine';
import {
  getEntertainmentRank,
  getLocalPlaygroundScoresSnapshot,
  getServerPlaygroundScoresSnapshot,
  recordLocalPlaygroundScore,
  subscribePlaygroundScores,
} from '@/lib/playground/scores';
import {
  ensurePlaygroundAudio,
  playStudioKey,
  playUiSfx,
  triggerHaptic,
} from '@/lib/playground/audio';
import { AudioVisualizerBar } from './AudioVisualizerBar';
import { GameShell } from './GameShell';

type HarmonyPhase = 'idle' | 'playing' | 'ended';

const INITIAL_LIVES = 3;

function playWarmChord(notesHz: number[]) {
  notesHz.forEach((hz, idx) => {
    playStudioKey(hz, 0.03 + idx * 0.032, 1.15, 0.16);
  });
}

export function HarmonyGameClient() {
  const [phase, setPhase] = useState<HarmonyPhase>('idle');
  const [roundSpec, setRoundSpec] = useState<HarmonyRound>(() => buildHarmonyRound(1));
  const [isLit, setIsLit] = useState(false);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [lives, setLives] = useState(INITIAL_LIVES);
  const [feedback, setFeedback] = useState<{ text: string; ok: boolean } | null>(null);
  const [isNewBest, setIsNewBest] = useState(false);

  const timersRef = useRef<number[]>([]);

  const localScores = useSyncExternalStore(
    subscribePlaygroundScores,
    getLocalPlaygroundScoresSnapshot,
    getServerPlaygroundScoresSnapshot
  );
  const personalBest = localScores['rg-harmony']?.bestScore ?? 0;

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  const triggerChord = useCallback(
    (spec: HarmonyRound) => {
      playWarmChord(spec.notesHz);
      setIsLit(true);
      const id = window.setTimeout(() => setIsLit(false), 950);
      timersRef.current.push(id);
    },
    []
  );

  const startNewGame = useCallback(() => {
    clearTimers();
    ensurePlaygroundAudio();
    triggerHaptic('tap');
    const first = buildHarmonyRound(1);
    setRoundSpec(first);
    setScore(0);
    setStreak(0);
    setLives(INITIAL_LIVES);
    setFeedback(null);
    setIsNewBest(false);
    setPhase('playing');
    triggerChord(first);
  }, [clearTimers, triggerChord]);

  const handleGuess = useCallback(
    (option: HarmonyChordOption) => {
      if (phase !== 'playing' || feedback) return;
      const ok = option.quality === roundSpec.target.quality;

      if (ok) {
        const nextStreak = streak + 1;
        const pts = computeHarmonyPoints(roundSpec.round, nextStreak);
        const nextScore = score + pts;
        setScore(nextScore);
        setStreak(nextStreak);
        playUiSfx(nextStreak >= 3 ? 'combo' : 'win');
        triggerHaptic(nextStreak >= 3 ? 'combo' : 'success');
        setFeedback({
          text: nextStreak >= 2 ? `🔥 x${nextStreak} · ${option.label} +${pts}` : `¡${option.label}! +${pts}`,
          ok: true,
        });

        const nextRound = buildHarmonyRound(roundSpec.round + 1);
        const t = window.setTimeout(() => {
          setRoundSpec(nextRound);
          setFeedback(null);
          triggerChord(nextRound);
        }, 760);
        timersRef.current.push(t);
      } else {
        const nextLives = lives - 1;
        setLives(nextLives);
        setStreak(0);
        playUiSfx('miss');
        triggerHaptic('miss');
        setFeedback({
          text: `Era ${roundSpec.target.label} (${roundSpec.target.vibe})`,
          ok: false,
        });

        if (nextLives <= 0) {
          const t = window.setTimeout(() => {
            setPhase('ended');
            const { isNewBest: broke } = recordLocalPlaygroundScore({
              gameId: 'rg-harmony',
              score,
              mode: 'solo',
              won: score >= 100,
            });
            setIsNewBest(broke);
            if (broke) playUiSfx('new_best');
          }, 700);
          timersRef.current.push(t);
          return;
        }

        const nextRound = buildHarmonyRound(roundSpec.round);
        const t = window.setTimeout(() => {
          setRoundSpec(nextRound);
          setFeedback(null);
          triggerChord(nextRound);
        }, 950);
        timersRef.current.push(t);
      }
    },
    [phase, feedback, roundSpec, streak, score, lives, triggerChord]
  );

  // 12 chromatic keys visual keyboard
  const activeOffsets = new Set(roundSpec.target.intervals);

  return (
    <GameShell
      title="RG Harmony"
      subtitle="Escucha el acorde y siente su color musical"
      backHref="/playground"
      backLabel="Playground"
      rightSlot={
        personalBest > 0 ? (
          <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#fbbf24]/10 border border-[#fbbf24]/30 text-[11px] font-mono text-[#fbbf24]">
            <Trophy className="w-3.5 h-3.5" />
            <span>{Math.max(personalBest, score)}</span>
          </div>
        ) : null
      }
    >
      <div className="relative rounded-2xl sm:rounded-3xl bg-[#0e0d14] border border-orange-400/30 shadow-[0_24px_80px_rgba(0,0,0,0.8)] p-4 sm:p-6 flex flex-col gap-5 overflow-hidden">
        {/* Top HUD */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-mono">
            <span className="px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/10 text-white font-bold tabular-nums">
              PTS {score}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-orange-500/15 border border-orange-400/35 text-orange-200">
              Ronda {roundSpec.round}
            </span>
          </div>

          <div className="flex items-center gap-1" aria-label={`${lives} vidas restantes`}>
            {Array.from({ length: INITIAL_LIVES }).map((_, i) => (
              <Heart
                key={i}
                className={`w-4 h-4 ${i < lives ? 'text-rose-400 fill-rose-400' : 'text-zinc-700'}`}
              />
            ))}
          </div>
        </div>

        {/* Visual Mini Keyboard Stage */}
        <div className="rounded-2xl bg-[#07070c] border border-white/[0.07] py-6 px-4 flex flex-col items-center gap-4">
          <div className="flex items-end gap-1.5 h-20">
            {Array.from({ length: 12 }).map((_, semitone) => {
              const isBlack = [1, 3, 6, 8, 10].includes(semitone);
              const highlight = Boolean(feedback) && activeOffsets.has(semitone);
              const pulse = isLit && !feedback && semitone % 3 === 0;
              return (
                <div
                  key={semitone}
                  className={`rounded-b-lg border transition-all ${
                    isBlack ? 'w-4 sm:w-5 h-12' : 'w-5 sm:w-6 h-20'
                  } ${
                    highlight
                      ? 'bg-[#fbbf24] border-[#fde68a] shadow-[0_0_20px_rgba(251,191,36,0.75)]'
                      : pulse
                        ? 'bg-orange-400/35 border-orange-300/60'
                        : isBlack
                          ? 'bg-zinc-900 border-zinc-800'
                          : 'bg-white/[0.08] border-white/15'
                  }`}
                />
              );
            })}
          </div>

          <div className="w-full max-w-xs">
            <AudioVisualizerBar accentColor="#fb923c" height={28} />
          </div>

          <div className="h-6 flex items-center justify-center">
            {feedback ? (
              <span
                className={`text-xs font-mono font-extrabold uppercase tracking-wider ${
                  feedback.ok ? 'text-emerald-300' : 'text-rose-400'
                }`}
              >
                {feedback.text}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => triggerChord(roundSpec)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] font-mono text-zinc-200 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5 text-orange-300" />
                <span>Escuchar acorde</span>
              </button>
            )}
          </div>
        </div>

        {/* Chord Options */}
        <div
          className={`grid gap-3 max-w-md mx-auto w-full touch-manipulation ${
            roundSpec.availableOptions.length <= 2 ? 'grid-cols-2' : 'grid-cols-2'
          }`}
        >
          {roundSpec.availableOptions.map((opt) => (
            <button
              key={opt.quality}
              type="button"
              disabled={phase !== 'playing' || Boolean(feedback)}
              onClick={() => handleGuess(opt)}
              className="h-22 sm:h-24 rounded-2xl bg-[#151320] hover:bg-[#1e1a2e] border-2 border-white/12 hover:border-white/35 flex flex-col items-center justify-center gap-1 transition-all active:scale-95 cursor-pointer disabled:opacity-45"
            >
              <span className="text-xl">{opt.emoji}</span>
              <span className="text-sm font-mono font-extrabold text-white">{opt.label}</span>
              <span className="text-[10px] font-mono text-zinc-400">{opt.vibe}</span>
            </button>
          ))}
        </div>

        {/* Start / Game Over Overlay */}
        {(phase === 'idle' || phase === 'ended') && (
          <div className="absolute inset-0 z-20 bg-black/82 backdrop-blur-[2px] flex flex-col items-center justify-center gap-3 p-5 text-center">
            {phase === 'idle' ? (
              <>
                <div className="px-3 py-1 rounded-full bg-orange-500/15 border border-orange-400/40 text-[10px] font-mono uppercase tracking-[0.16em] text-orange-200">
                  Music Games · Armonía
                </div>
                <h2 className="text-2xl font-extrabold text-white">RG Harmony</h2>
                <p className="text-xs text-zinc-300 max-w-xs">
                  Escucha el acorde y reconoce su color: empieza con Mayor vs Menor y desbloquea Maj7 y Sus4.
                </p>
                <button
                  type="button"
                  onClick={startNewGame}
                  className="mt-1 px-8 py-3 rounded-full bg-gradient-to-r from-orange-400 to-[#fbbf24] text-black font-mono font-extrabold text-xs uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer active:scale-95"
                >
                  <Play className="w-4 h-4" />
                  <span>Empezar</span>
                </button>
              </>
            ) : (
              <>
                <Trophy className="w-8 h-8 text-[#fbbf24]" />
                <div className="text-lg font-extrabold text-white">Game Over</div>
                <span
                  className="text-[11px] font-mono font-black tracking-[0.2em]"
                  style={{ color: getEntertainmentRank(score).color }}
                >
                  RANGO: {getEntertainmentRank(score).label}
                </span>
                {isNewBest && (
                  <span className="px-3 py-0.5 rounded-full bg-[#fbbf24]/20 border border-[#fbbf24]/60 text-[10px] font-mono font-extrabold uppercase text-[#fbbf24]">
                    ¡Nuevo récord personal!
                  </span>
                )}
                <div className="flex items-center gap-2 text-xs font-mono">
                  <span className="px-3 py-1 rounded-full bg-white/[0.07] border border-white/10">
                    Puntos: <strong>{score}</strong>
                  </span>
                  <span className="px-3 py-1 rounded-full bg-[#fbbf24]/10 border border-[#fbbf24]/30 text-[#fbbf24]">
                    Récord: <strong>{Math.max(personalBest, score)}</strong>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={startNewGame}
                  className="mt-1 px-6 py-2.5 rounded-full bg-gradient-to-r from-orange-400 to-[#fbbf24] text-black text-xs font-mono font-extrabold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Volver a jugar</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </GameShell>
  );
}
