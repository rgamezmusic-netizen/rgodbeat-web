"use client";

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Heart, Play, RotateCcw, Sliders, Trophy, Volume2 } from 'lucide-react';
import {
  FREQUENCY_BANDS,
  buildFrequencyRound,
  computeFrequencyPoints,
  type FrequencyBandDef,
  type FrequencyRound,
} from '@/lib/playground/games/frequency/engine';
import {
  getEntertainmentRank,
  getLocalPlaygroundScoresSnapshot,
  getServerPlaygroundScoresSnapshot,
  recordLocalPlaygroundScore,
  subscribePlaygroundScores,
} from '@/lib/playground/scores';
import {
  ensurePlaygroundAudio,
  playStudioEqMix,
  playUiSfx,
  triggerHaptic,
} from '@/lib/playground/audio';
import { AudioVisualizerBar } from './AudioVisualizerBar';
import { GameShell } from './GameShell';

type FreqPhase = 'idle' | 'playing' | 'ended';

const INITIAL_LIVES = 3;

export function FrequencyGameClient() {
  const [phase, setPhase] = useState<FreqPhase>('idle');
  const [roundSpec, setRoundSpec] = useState<FrequencyRound>(() => buildFrequencyRound(1));
  const [listeningMode, setListeningMode] = useState<'eq' | 'flat'>('eq');
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [lives, setLives] = useState(INITIAL_LIVES);
  const [feedback, setFeedback] = useState<{ text: string; ok: boolean } | null>(null);
  const [isNewBest, setIsNewBest] = useState(false);

  const timerRef = useRef<number | null>(null);

  const localScores = useSyncExternalStore(
    subscribePlaygroundScores,
    getLocalPlaygroundScoresSnapshot,
    getServerPlaygroundScoresSnapshot
  );
  const personalBest = localScores['rg-frequency']?.bestScore ?? 0;

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const triggerAudio = useCallback((spec: FrequencyRound, mode: 'eq' | 'flat') => {
    setListeningMode(mode);
    playStudioEqMix(mode === 'eq' ? spec.targetBand.hz : null, spec.targetBand.q, spec.boostDb);
  }, []);

  const startNewGame = useCallback(() => {
    ensurePlaygroundAudio();
    triggerHaptic('tap');
    const first = buildFrequencyRound(1);
    setRoundSpec(first);
    setScore(0);
    setStreak(0);
    setLives(INITIAL_LIVES);
    setFeedback(null);
    setIsNewBest(false);
    setPhase('playing');
    triggerAudio(first, 'eq');
  }, [triggerAudio]);

  const handleGuess = useCallback(
    (band: FrequencyBandDef) => {
      if (phase !== 'playing' || feedback) return;
      const ok = band.id === roundSpec.targetBand.id;

      if (ok) {
        const nextStreak = streak + 1;
        const pts = computeFrequencyPoints(roundSpec.round, nextStreak);
        const nextScore = score + pts;
        setScore(nextScore);
        setStreak(nextStreak);
        playUiSfx(nextStreak >= 3 ? 'combo' : 'win');
        triggerHaptic(nextStreak >= 3 ? 'combo' : 'success');
        setFeedback({
          text: nextStreak >= 2 ? `🔥 x${nextStreak} · ${band.hzLabel} +${pts}` : `¡Exacto! ${band.hzLabel} +${pts}`,
          ok: true,
        });

        const nextRound = buildFrequencyRound(roundSpec.round + 1);
        timerRef.current = window.setTimeout(() => {
          setRoundSpec(nextRound);
          setFeedback(null);
          triggerAudio(nextRound, 'eq');
        }, 780);
      } else {
        const nextLives = lives - 1;
        setLives(nextLives);
        setStreak(0);
        playUiSfx('miss');
        triggerHaptic('miss');
        setFeedback({
          text: `Era ${roundSpec.targetBand.label} (${roundSpec.targetBand.hzLabel})`,
          ok: false,
        });

        if (nextLives <= 0) {
          timerRef.current = window.setTimeout(() => {
            setPhase('ended');
            const { isNewBest: broke } = recordLocalPlaygroundScore({
              gameId: 'rg-frequency',
              score,
              mode: 'solo',
              won: score >= 100,
            });
            setIsNewBest(broke);
            if (broke) playUiSfx('new_best');
          }, 700);
          return;
        }

        const nextRound = buildFrequencyRound(roundSpec.round);
        timerRef.current = window.setTimeout(() => {
          setRoundSpec(nextRound);
          setFeedback(null);
          triggerAudio(nextRound, 'eq');
        }, 950);
      }
    },
    [phase, feedback, roundSpec, streak, score, lives, triggerAudio]
  );

  return (
    <GameShell
      title="RG Frequency"
      subtitle="Compara A/B y detecta qué banda de EQ está subida"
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
      <div className="relative rounded-2xl sm:rounded-3xl bg-[#0e0d14] border border-pink-400/30 shadow-[0_24px_80px_rgba(0,0,0,0.8)] p-4 sm:p-6 flex flex-col gap-5 overflow-hidden">
        {/* Top HUD */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-mono">
            <span className="px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/10 text-white font-bold tabular-nums">
              PTS {score}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-pink-500/15 border border-pink-400/35 text-pink-200 tabular-nums">
              Ronda {roundSpec.round} · +{roundSpec.boostDb} dB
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

        {/* A/B Listen Controls */}
        <div className="rounded-2xl bg-[#07070c] border border-white/[0.07] p-4 flex flex-col items-center gap-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => triggerAudio(roundSpec, 'eq')}
              className={`px-4 py-2 rounded-full text-xs font-mono font-bold inline-flex items-center gap-1.5 border cursor-pointer transition-all ${
                listeningMode === 'eq'
                  ? 'bg-pink-500/25 border-pink-400 text-white shadow-[0_0_20px_rgba(244,114,182,0.35)]'
                  : 'bg-white/[0.05] border-white/10 text-zinc-300 hover:bg-white/[0.1]'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Escuchar CON EQ</span>
            </button>

            <button
              type="button"
              onClick={() => triggerAudio(roundSpec, 'flat')}
              className={`px-4 py-2 rounded-full text-xs font-mono font-bold inline-flex items-center gap-1.5 border cursor-pointer transition-all ${
                listeningMode === 'flat'
                  ? 'bg-white/15 border-white/40 text-white'
                  : 'bg-white/[0.05] border-white/10 text-zinc-400 hover:text-white'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Original (Flat)</span>
            </button>
          </div>

          <div className="w-full max-w-sm">
            <AudioVisualizerBar accentColor="#f472b6" height={28} />
          </div>

          <div className="h-5 flex items-center justify-center">
            {feedback && (
              <span
                className={`text-xs font-mono font-extrabold uppercase tracking-wider ${
                  feedback.ok ? 'text-emerald-300' : 'text-rose-400'
                }`}
              >
                {feedback.text}
              </span>
            )}
          </div>
        </div>

        {/* 5 Visual EQ Band Selector Bars */}
        <div className="grid grid-cols-5 gap-2 sm:gap-3 touch-manipulation">
          {FREQUENCY_BANDS.map((band) => (
            <button
              key={band.id}
              type="button"
              disabled={phase !== 'playing' || Boolean(feedback)}
              onClick={() => handleGuess(band)}
              className="group rounded-2xl bg-[#14121d] hover:bg-[#1c1829] border border-white/12 hover:border-white/35 py-4 px-1.5 flex flex-col items-center justify-between gap-3 transition-all active:scale-95 cursor-pointer disabled:opacity-50"
            >
              <div className="h-16 w-3 rounded-full bg-white/[0.07] overflow-hidden flex items-end p-0.5">
                <div
                  className="w-full rounded-full transition-all group-hover:h-full h-1/2"
                  style={{ backgroundColor: band.color }}
                />
              </div>
              <div className="text-center">
                <div className="text-[11px] sm:text-xs font-mono font-extrabold text-white">
                  {band.label}
                </div>
                <div className="text-[9px] sm:text-[10px] font-mono text-zinc-400">
                  {band.hzLabel}
                </div>
              </div>
            </button>
          ))}
        </div>

        {/* Start / Game Over Overlay */}
        {(phase === 'idle' || phase === 'ended') && (
          <div className="absolute inset-0 z-20 bg-black/82 backdrop-blur-[2px] flex flex-col items-center justify-center gap-3 p-5 text-center">
            {phase === 'idle' ? (
              <>
                <div className="px-3 py-1 rounded-full bg-pink-500/15 border border-pink-400/40 text-[10px] font-mono uppercase tracking-[0.16em] text-pink-200">
                  Music Games · Oído de Mezcla
                </div>
                <h2 className="text-2xl font-extrabold text-white">RG Frequency</h2>
                <p className="text-xs text-zinc-300 max-w-xs">
                  Compara el sonido Original vs Con EQ y toca la banda de frecuencia que está resaltada.
                </p>
                <button
                  type="button"
                  onClick={startNewGame}
                  className="mt-1 px-8 py-3 rounded-full bg-gradient-to-r from-pink-400 to-[#a855f7] text-black font-mono font-extrabold text-xs uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer active:scale-95"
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
                  className="mt-1 px-6 py-2.5 rounded-full bg-gradient-to-r from-pink-400 to-[#a855f7] text-black text-xs font-mono font-extrabold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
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
