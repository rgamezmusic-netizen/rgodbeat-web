"use client";

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Heart, Play, RotateCcw, Trophy, Volume2, VolumeX } from 'lucide-react';
import {
  RHYTHM_PADS,
  buildRhythmRound,
  evaluateRhythmHit,
} from '@/lib/playground/games/rhythm/engine';
import {
  getLocalPlaygroundScoresSnapshot,
  getServerPlaygroundScoresSnapshot,
  recordLocalPlaygroundScore,
  subscribePlaygroundScores,
} from '@/lib/playground/scores';
import type { RhythmRoundContract } from '@/lib/playground/types';
import { GameShell } from './GameShell';

type RhythmPhase = 'idle' | 'listening' | 'repeating' | 'round_clear' | 'ended';

const INITIAL_LIVES = 3;

let rhythmAudioCtx: AudioContext | null = null;

function ensureRhythmAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!rhythmAudioCtx) rhythmAudioCtx = new AudioCtx();
    if (rhythmAudioCtx.state === 'suspended') {
      void rhythmAudioCtx.resume();
    }
    return rhythmAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Pure Web Audio API drum synthesizer (0 KB external audio assets, zero mobile buffering delay).
 */
function playRhythmPadSound(sound: 'kick' | 'snare' | 'hihat' | 'perc', muted: boolean) {
  if (muted) return;
  const ctx = ensureRhythmAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;

  if (sound === 'kick') {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(155, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.13);
    gain.gain.setValueAtTime(0.45, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);
    return;
  }

  if (sound === 'snare') {
    const bufferSize = Math.floor(ctx.sampleRate * 0.12);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.35));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 900;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);

    const tone = ctx.createOscillator();
    const toneGain = ctx.createGain();
    tone.type = 'triangle';
    tone.frequency.setValueAtTime(210, now);
    tone.frequency.exponentialRampToValueAtTime(120, now + 0.08);
    toneGain.gain.setValueAtTime(0.2, now);
    toneGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    tone.connect(toneGain);
    toneGain.connect(ctx.destination);
    tone.start(now);
    tone.stop(now + 0.1);
    return;
  }

  if (sound === 'hihat') {
    const bufferSize = Math.floor(ctx.sampleRate * 0.055);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.25));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 5500;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    return;
  }

  // 808 / bass synth stab
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(98, now);
  osc.frequency.exponentialRampToValueAtTime(55, now + 0.22);
  gain.gain.setValueAtTime(0.35, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.25);
}

export function RhythmGameClient() {
  const [phase, setPhase] = useState<RhythmPhase>('idle');
  const [roundSpec, setRoundSpec] = useState<RhythmRoundContract>(() => buildRhythmRound(1));
  const [score, setScore] = useState<number>(0);
  const [lives, setLives] = useState<number>(INITIAL_LIVES);
  const [stepIndex, setStepIndex] = useState<number>(0);
  const [activePad, setActivePad] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; tone: 'good' | 'perfect' | 'miss' } | null>(null);
  const [muted, setMuted] = useState<boolean>(false);
  const [isNewBest, setIsNewBest] = useState<boolean>(false);

  const timersRef = useRef<number[]>([]);
  const firstTapPerfRef = useRef<number>(0);
  const mutedRef = useRef<boolean>(false);

  const localScores = useSyncExternalStore(
    subscribePlaygroundScores,
    getLocalPlaygroundScoresSnapshot,
    getServerPlaygroundScoresSnapshot
  );
  const personalBest = localScores['rg-rhythm']?.bestScore ?? 0;

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const clearScheduledTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  useEffect(() => {
    return () => clearScheduledTimers();
  }, [clearScheduledTimers]);

  const flashPad = useCallback((padIndex: number, durationMs = 170) => {
    setActivePad(padIndex);
    const id = window.setTimeout(() => {
      setActivePad((prev) => (prev === padIndex ? null : prev));
    }, durationMs);
    timersRef.current.push(id);
  }, []);

  const playSequenceForRound = useCallback(
    (spec: RhythmRoundContract) => {
      clearScheduledTimers();
      setPhase('listening');
      setStepIndex(0);
      setFeedback(null);
      firstTapPerfRef.current = 0;

      const leadInMs = 380;
      for (const step of spec.sequence) {
        const id = window.setTimeout(() => {
          const pad = RHYTHM_PADS[step.padIndex];
          if (pad) {
            playRhythmPadSound(pad.sound, mutedRef.current);
            flashPad(pad.index, 185);
          }
        }, leadInMs + step.timeMs);
        timersRef.current.push(id);
      }

      const lastTime = spec.sequence[spec.sequence.length - 1]?.timeMs ?? 0;
      const doneId = window.setTimeout(() => {
        setPhase('repeating');
      }, leadInMs + lastTime + 420);
      timersRef.current.push(doneId);
    },
    [clearScheduledTimers, flashPad]
  );

  const startNewGame = useCallback(() => {
    // Unlock AudioContext synchronously inside user gesture (critical for iOS Safari)
    ensureRhythmAudioContext();
    const firstRound = buildRhythmRound(1);
    setRoundSpec(firstRound);
    setScore(0);
    setLives(INITIAL_LIVES);
    setIsNewBest(false);
    playSequenceForRound(firstRound);
  }, [playSequenceForRound]);

  const finishGame = useCallback((finalScore: number) => {
    clearScheduledTimers();
    setPhase('ended');
    const { isNewBest: brokeRecord } = recordLocalPlaygroundScore({
      gameId: 'rg-rhythm',
      score: finalScore,
      mode: 'solo',
      won: finalScore >= 100,
    });
    setIsNewBest(brokeRecord);
  }, [clearScheduledTimers]);

  const handlePadPress = useCallback(
    (padIndex: number) => {
      if (phase !== 'repeating') return;
      ensureRhythmAudioContext();

      const pad = RHYTHM_PADS[padIndex];
      if (!pad) return;
      playRhythmPadSound(pad.sound, mutedRef.current);
      flashPad(padIndex, 140);

      const expected = roundSpec.sequence[stepIndex];
      if (!expected) return;

      const nowPerf = performance.now();
      const isFirstStep = stepIndex === 0;
      if (isFirstStep) {
        firstTapPerfRef.current = nowPerf;
      }

      const elapsed = isFirstStep ? 0 : nowPerf - firstTapPerfRef.current;
      const result = evaluateRhythmHit(
        expected,
        padIndex,
        elapsed,
        roundSpec.toleranceMs,
        isFirstStep
      );

      if (!result.matched) {
        const nextLives = lives - 1;
        setLives(nextLives);
        setFeedback({
          text:
            padIndex !== expected.padIndex
              ? 'Pad incorrecto'
              : result.deltaMs < 0
                ? 'Muy rápido'
                : 'Muy tarde',
          tone: 'miss',
        });

        if (nextLives <= 0) {
          finishGame(score);
          return;
        }

        // Replay the same round after a brief beat so player can retry cleanly
        setPhase('listening');
        const retryId = window.setTimeout(() => {
          playSequenceForRound(roundSpec);
        }, 700);
        timersRef.current.push(retryId);
        return;
      }

      const nextScore = score + result.points;
      setScore(nextScore);
      setFeedback({
        text: result.grade === 'perfect' ? `¡PERFECTO! +${result.points}` : `BIEN +${result.points}`,
        tone: result.grade,
      });

      const nextStep = stepIndex + 1;
      if (nextStep >= roundSpec.sequence.length) {
        const roundBonus = 25;
        const totalWithBonus = nextScore + roundBonus;
        setScore(totalWithBonus);
        setPhase('round_clear');
        setFeedback({ text: `RONDA ${roundSpec.round} SUPERADA +${roundBonus}`, tone: 'perfect' });

        const nextSpec = buildRhythmRound(roundSpec.round + 1);
        setRoundSpec(nextSpec);
        const nextId = window.setTimeout(() => {
          playSequenceForRound(nextSpec);
        }, 900);
        timersRef.current.push(nextId);
      } else {
        setStepIndex(nextStep);
      }
    },
    [phase, roundSpec, stepIndex, lives, score, flashPad, finishGame, playSequenceForRound]
  );

  // Desktop keyboard shortcuts (1, 2, 3, 4)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const idx = ['1', '2', '3', '4'].indexOf(e.key);
      if (idx !== -1) {
        e.preventDefault();
        handlePadPress(idx);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlePadPress]);

  return (
    <GameShell
      title="RG Rhythm"
      subtitle="Escucha el patrón musical y repítelo a tiempo en los pads"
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
      <div className="rounded-2xl sm:rounded-3xl bg-[#0e0d14] border border-[#fbbf24]/30 shadow-[0_24px_80px_rgba(0,0,0,0.8)] p-4 sm:p-6 flex flex-col gap-4">
        {/* Top HUD */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 text-xs font-mono">
            <span className="px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/10 text-white font-bold tabular-nums">
              PTS {score}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-[#a855f7]/15 border border-[#a855f7]/35 text-[#e9d5ff] tabular-nums">
              Ronda {roundSpec.round} · {roundSpec.bpm} BPM
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1" aria-label={`${lives} vidas restantes`}>
              {Array.from({ length: INITIAL_LIVES }).map((_, i) => (
                <Heart
                  key={i}
                  className={`w-4 h-4 transition-all ${
                    i < lives ? 'text-rose-400 fill-rose-400' : 'text-zinc-700'
                  }`}
                />
              ))}
            </div>
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              aria-label={muted ? 'Activar sonido' : 'Silenciar sonido'}
              className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center text-zinc-200 cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Status / Step Progress Indicator */}
        <div className="rounded-2xl bg-black/50 border border-white/[0.07] px-4 py-3 flex items-center justify-between gap-3">
          <div className="text-xs font-mono font-bold uppercase tracking-wider">
            {phase === 'idle' && <span className="text-zinc-300">Listo para empezar</span>}
            {phase === 'listening' && <span className="text-[#fbbf24]">👂 Escucha el ritmo…</span>}
            {phase === 'repeating' && <span className="text-emerald-300">🥁 ¡Tu turno! Repite el patrón</span>}
            {phase === 'round_clear' && <span className="text-[#c084fc]">✨ ¡Ronda superada!</span>}
            {phase === 'ended' && <span className="text-rose-300">Game Over</span>}
          </div>

          <div className="flex items-center gap-1.5">
            {roundSpec.sequence.map((_, i) => (
              <span
                key={i}
                className={`w-2 h-2 rounded-full transition-all ${
                  i < stepIndex
                    ? 'bg-emerald-400 scale-110'
                    : i === stepIndex && phase === 'repeating'
                      ? 'bg-[#fbbf24] animate-pulse'
                      : 'bg-white/15'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Live Feedback Line */}
        <div className="h-5 flex items-center justify-center">
          {feedback && (
            <span
              className={`text-xs font-mono font-extrabold uppercase tracking-wider ${
                feedback.tone === 'perfect'
                  ? 'text-emerald-300'
                  : feedback.tone === 'good'
                    ? 'text-[#fbbf24]'
                    : 'text-rose-400'
              }`}
            >
              {feedback.text}
            </span>
          )}
        </div>

        {/* 2x2 Tactile MPC Drum Pads */}
        <div className="relative">
          <div className="grid grid-cols-2 gap-3 sm:gap-4 max-w-md mx-auto select-none touch-manipulation">
            {RHYTHM_PADS.map((pad) => {
              const isLit = activePad === pad.index;
              return (
                <button
                  key={pad.index}
                  type="button"
                  disabled={phase !== 'repeating'}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    handlePadPress(pad.index);
                  }}
                  style={{
                    borderColor: isLit ? pad.color : 'rgba(255,255,255,0.12)',
                    boxShadow: isLit ? `0 0 36px ${pad.glow}, inset 0 0 24px ${pad.glow}` : undefined,
                  }}
                  className={`aspect-square rounded-2xl border-2 flex flex-col items-center justify-center gap-1.5 transition-all cursor-pointer disabled:cursor-default ${
                    isLit ? 'bg-white/15 scale-95' : 'bg-[#151320] hover:bg-[#1b1829]'
                  }`}
                >
                  <span
                    className="w-3.5 h-3.5 rounded-full"
                    style={{ backgroundColor: pad.color }}
                  />
                  <span className="text-sm sm:text-base font-mono font-extrabold tracking-widest text-white">
                    {pad.label}
                  </span>
                  <span className="text-[10px] font-mono text-zinc-500 hidden sm:inline">
                    Tecla {pad.keyHint}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Start / Game Over Overlay */}
          {(phase === 'idle' || phase === 'ended') && (
            <div className="absolute inset-0 rounded-2xl bg-black/80 backdrop-blur-[2px] flex flex-col items-center justify-center gap-3 p-5 text-center">
              {phase === 'idle' ? (
                <>
                  <div className="px-3 py-1 rounded-full bg-[#fbbf24]/15 border border-[#fbbf24]/40 text-[10px] font-mono uppercase tracking-[0.16em] text-[#fde68a]">
                    Music Games · Oído y Ritmo
                  </div>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-white">RG Rhythm</h2>
                  <p className="text-xs text-zinc-300 max-w-xs leading-relaxed">
                    Escucha la secuencia de golpes y repítela a tiempo tocando los pads. Cada ronda
                    sube el BPM.
                  </p>
                  <button
                    type="button"
                    onClick={startNewGame}
                    className="mt-1 px-8 py-3 rounded-full bg-gradient-to-r from-[#fbbf24] to-[#f59e0b] hover:from-[#fde68a] hover:to-[#fbbf24] text-black text-xs font-mono font-extrabold uppercase tracking-wider inline-flex items-center gap-2 shadow-[0_0_24px_rgba(251,191,36,0.4)] cursor-pointer active:scale-95 transition-all"
                  >
                    <Play className="w-4 h-4" />
                    <span>Empezar</span>
                  </button>
                </>
              ) : (
                <>
                  <Trophy className="w-8 h-8 text-[#fbbf24]" />
                  <div className="text-lg font-extrabold text-white">Game Over</div>
                  {isNewBest && (
                    <span className="px-3 py-0.5 rounded-full bg-[#fbbf24]/20 border border-[#fbbf24]/60 text-[10px] font-mono font-extrabold uppercase tracking-wider text-[#fbbf24]">
                      ¡Nuevo récord personal!
                    </span>
                  )}
                  <div className="flex items-center gap-2 text-xs font-mono">
                    <span className="px-3 py-1 rounded-full bg-white/[0.07] border border-white/10 text-white">
                      Puntos: <strong>{score}</strong>
                    </span>
                    <span className="px-3 py-1 rounded-full bg-[#fbbf24]/10 border border-[#fbbf24]/30 text-[#fbbf24]">
                      Récord: <strong>{Math.max(personalBest, score)}</strong>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={startNewGame}
                    className="mt-1 px-6 py-2.5 rounded-full bg-gradient-to-r from-[#fbbf24] to-[#f59e0b] text-black text-xs font-mono font-extrabold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Volver a jugar</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <p className="text-center text-[10px] font-mono text-zinc-500">
          Móvil: toca los 4 pads · PC: teclas 1, 2, 3 y 4 · Audio sintetizado al instante
        </p>
      </div>
    </GameShell>
  );
}
