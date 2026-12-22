"use client";

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowDown, ArrowUp, Heart, Play, RotateCcw, Trophy, Volume2 } from 'lucide-react';
import {
  buildPitchRound,
  computePitchPoints,
  type PitchAnswer,
  type PitchRound,
} from '@/lib/playground/games/pitch/engine';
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

type PitchPhase = 'idle' | 'playing_notes' | 'answering' | 'ended';

const INITIAL_LIVES = 3;

export function PitchGameClient() {
  const [phase, setPhase] = useState<PitchPhase>('idle');
  const [roundSpec, setRoundSpec] = useState<PitchRound>(() => buildPitchRound(1));
  const [activeNoteIdx, setActiveNoteIdx] = useState<0 | 1 | null>(null);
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
  const personalBest = localScores['rg-pitch']?.bestScore ?? 0;

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  const playPair = useCallback(
    (spec: PitchRound) => {
      clearTimers();
      setPhase('playing_notes');
      setActiveNoteIdx(0);
      playStudioKey(spec.baseHz, 0.04, 0.48, 0.3);
      playStudioKey(spec.targetHz, 0.62, 0.52, 0.3);

      const t1 = window.setTimeout(() => setActiveNoteIdx(1), 620);
      const t2 = window.setTimeout(() => {
        setActiveNoteIdx(null);
        setPhase('answering');
      }, 1120);
      timersRef.current.push(t1, t2);
    },
    [clearTimers]
  );

  const startNewGame = useCallback(() => {
    ensurePlaygroundAudio();
    triggerHaptic('tap');
    const first = buildPitchRound(1);
    setRoundSpec(first);
    setScore(0);
    setStreak(0);
    setLives(INITIAL_LIVES);
    setFeedback(null);
    setIsNewBest(false);
    playPair(first);
  }, [playPair]);

  const handleAnswer = useCallback(
    (choice: PitchAnswer) => {
      if (phase !== 'answering') return;
      const isCorrect = choice === roundSpec.correctAnswer;

      if (isCorrect) {
        const nextStreak = streak + 1;
        const pts = computePitchPoints(roundSpec.round, nextStreak);
        const nextScore = score + pts;
        setScore(nextScore);
        setStreak(nextStreak);
        playUiSfx(nextStreak >= 3 ? 'combo' : 'win');
        triggerHaptic(nextStreak >= 3 ? 'combo' : 'success');
        setFeedback({
          text: nextStreak >= 2 ? `🔥 RACHA x${nextStreak} · +${pts}` : `¡Exacto! +${pts}`,
          ok: true,
        });
        const nextRound = buildPitchRound(roundSpec.round + 1);
        setRoundSpec(nextRound);
        const t = window.setTimeout(() => {
          setFeedback(null);
          playPair(nextRound);
        }, 620);
        timersRef.current.push(t);
      } else {
        const nextLives = lives - 1;
        setLives(nextLives);
        setStreak(0);
        playUiSfx('miss');
        triggerHaptic('miss');
        setFeedback({
          text: roundSpec.correctAnswer === 'higher' ? 'Era más aguda ⬆️' : 'Era más grave ⬇️',
          ok: false,
        });

        if (nextLives <= 0) {
          clearTimers();
          setPhase('ended');
          const { isNewBest: broke } = recordLocalPlaygroundScore({
            gameId: 'rg-pitch',
            score,
            mode: 'solo',
            won: score >= 100,
          });
          setIsNewBest(broke);
          if (broke) playUiSfx('new_best');
          return;
        }

        const nextRound = buildPitchRound(roundSpec.round);
        setRoundSpec(nextRound);
        const t = window.setTimeout(() => {
          setFeedback(null);
          playPair(nextRound);
        }, 850);
        timersRef.current.push(t);
      }
    },
    [phase, roundSpec, streak, score, lives, playPair, clearTimers]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (phase !== 'answering') return;
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        handleAnswer('higher');
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        handleAnswer('lower');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, handleAnswer]);

  return (
    <GameShell
      title="RG Pitch"
      subtitle="¿La segunda nota es más aguda o más grave?"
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
      <div className="relative rounded-2xl sm:rounded-3xl bg-[#0e0d14] border border-sky-400/30 shadow-[0_24px_80px_rgba(0,0,0,0.8)] p-4 sm:p-6 flex flex-col gap-5 overflow-hidden">
        {/* Top HUD */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-mono">
            <span className="px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/10 text-white font-bold tabular-nums">
              PTS {score}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-sky-500/15 border border-sky-400/35 text-sky-200">
              Ronda {roundSpec.round} · {roundSpec.difficultyLabel}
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

        {/* Visual 2-Note Stage */}
        <div className="rounded-2xl bg-[#07070c] border border-white/[0.07] py-7 px-4 flex flex-col items-center justify-center gap-4">
          <div className="flex items-center gap-6 sm:gap-10">
            {[0, 1].map((idx) => {
              const lit = activeNoteIdx === idx;
              return (
                <div key={idx} className="flex flex-col items-center gap-2">
                  <div
                    className={`w-16 h-16 sm:w-20 sm:h-20 rounded-full border-2 flex items-center justify-center font-mono font-black text-lg transition-all ${
                      lit
                        ? 'bg-sky-400/25 border-sky-300 text-white scale-110 shadow-[0_0_32px_rgba(56,189,248,0.65)]'
                        : 'bg-white/[0.04] border-white/12 text-zinc-400'
                    }`}
                  >
                    {idx === 0 ? '1' : '2'}
                  </div>
                  <span className="text-[10px] font-mono text-zinc-500">
                    {idx === 0 ? 'Nota base' : '¿Más alta o baja?'}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="w-full max-w-xs">
            <AudioVisualizerBar accentColor="#38bdf8" height={28} />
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
            ) : phase === 'answering' ? (
              <button
                type="button"
                onClick={() => playPair(roundSpec)}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] font-mono text-zinc-200 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5 text-sky-300" />
                <span>Escuchar otra vez</span>
              </button>
            ) : null}
          </div>
        </div>

        {/* 2 Big Tactile Answer Buttons */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4 max-w-md mx-auto w-full touch-manipulation">
          <button
            type="button"
            disabled={phase !== 'answering'}
            onClick={() => handleAnswer('higher')}
            className="h-24 sm:h-28 rounded-2xl bg-[#131824] hover:bg-sky-500/20 border-2 border-sky-400/35 hover:border-sky-300 flex flex-col items-center justify-center gap-1.5 text-white font-mono font-extrabold transition-all active:scale-95 cursor-pointer disabled:opacity-40"
          >
            <ArrowUp className="w-6 h-6 text-sky-300" />
            <span className="text-xs sm:text-sm uppercase tracking-wider">Más aguda</span>
          </button>

          <button
            type="button"
            disabled={phase !== 'answering'}
            onClick={() => handleAnswer('lower')}
            className="h-24 sm:h-28 rounded-2xl bg-[#171324] hover:bg-[#a855f7]/20 border-2 border-[#a855f7]/35 hover:border-[#c084fc] flex flex-col items-center justify-center gap-1.5 text-white font-mono font-extrabold transition-all active:scale-95 cursor-pointer disabled:opacity-40"
          >
            <ArrowDown className="w-6 h-6 text-[#c084fc]" />
            <span className="text-xs sm:text-sm uppercase tracking-wider">Más grave</span>
          </button>
        </div>

        {/* Start / Game Over Overlay */}
        {(phase === 'idle' || phase === 'ended') && (
          <div className="absolute inset-0 z-20 bg-black/82 backdrop-blur-[2px] flex flex-col items-center justify-center gap-3 p-5 text-center">
            {phase === 'idle' ? (
              <>
                <div className="px-3 py-1 rounded-full bg-sky-500/15 border border-sky-400/40 text-[10px] font-mono uppercase tracking-[0.16em] text-sky-200">
                  Music Games · Afinación
                </div>
                <h2 className="text-2xl font-extrabold text-white">RG Pitch</h2>
                <p className="text-xs text-zinc-300 max-w-xs">
                  Escucha 2 notas seguidas y elige si la segunda sube o baja. Cada ronda afina más tu oído.
                </p>
                <button
                  type="button"
                  onClick={startNewGame}
                  className="mt-1 px-8 py-3 rounded-full bg-gradient-to-r from-sky-400 to-[#a855f7] text-black font-mono font-extrabold text-xs uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer active:scale-95"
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
                  className="mt-1 px-6 py-2.5 rounded-full bg-gradient-to-r from-sky-400 to-[#a855f7] text-black text-xs font-mono font-extrabold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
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
