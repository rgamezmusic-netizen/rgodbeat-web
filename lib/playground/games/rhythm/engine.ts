import type { RhythmBeatStep, RhythmRoundContract } from '@/lib/playground/types';

export interface RhythmPadDef {
  index: number;
  label: string;
  keyHint: string;
  color: string;
  glow: string;
  sound: 'kick' | 'snare' | 'hihat' | 'perc';
}

export const RHYTHM_PADS: readonly RhythmPadDef[] = [
  {
    index: 0,
    label: 'KICK',
    keyHint: '1',
    color: '#a855f7',
    glow: 'rgba(168,85,247,0.55)',
    sound: 'kick',
  },
  {
    index: 1,
    label: 'SNARE',
    keyHint: '2',
    color: '#fbbf24',
    glow: 'rgba(251,191,36,0.55)',
    sound: 'snare',
  },
  {
    index: 2,
    label: 'HI-HAT',
    keyHint: '3',
    color: '#34d399',
    glow: 'rgba(52,211,153,0.55)',
    sound: 'hihat',
  },
  {
    index: 3,
    label: '808',
    keyHint: '4',
    color: '#38bdf8',
    glow: 'rgba(56,189,248,0.55)',
    sound: 'perc',
  },
] as const;

/**
 * Generates a progressive rhythm round:
 * - Round 1 starts accessible (3 hits, 96 BPM, generous 290 ms timing window).
 * - Each round gently raises BPM (capped at 136 BPM), adds hits (capped at 10),
 *   and tightens tolerance (floor 150 ms) so mobile touch stays fair & fun.
 */
export function buildRhythmRound(
  round: number,
  rng: () => number = Math.random
): RhythmRoundContract {
  const safeRound = Math.max(1, Math.floor(round));
  const bpm = Math.min(136, 94 + (safeRound - 1) * 4);
  const stepCount = Math.min(10, 3 + Math.floor((safeRound - 1) * 0.75));
  const toleranceMs = Math.max(150, 290 - (safeRound - 1) * 12);
  const beatMs = Math.round(60_000 / bpm);
  const halfBeatMs = Math.round(beatMs / 2);

  const sequence: RhythmBeatStep[] = [];
  let cursorMs = 0;

  for (let i = 0; i < stepCount; i++) {
    // Round 1-2 use steady quarter notes; round 3+ introduces occasional syncopated 8th notes
    if (i > 0) {
      const allowSyncopation = safeRound >= 3 && i < stepCount - 1;
      const useHalf = allowSyncopation && rng() < 0.35;
      cursorMs += useHalf ? halfBeatMs : beatMs;
    }

    // Musical drum feel: start on Kick (0), avoid 3 identical consecutive pads
    let padIndex = i === 0 ? 0 : Math.floor(rng() * RHYTHM_PADS.length);
    if (
      i >= 2 &&
      sequence[i - 1].padIndex === padIndex &&
      sequence[i - 2].padIndex === padIndex
    ) {
      padIndex = (padIndex + 1) % RHYTHM_PADS.length;
    }

    sequence.push({ timeMs: cursorMs, padIndex });
  }

  return {
    round: safeRound,
    bpm,
    toleranceMs,
    sequence,
    requiresUserGestureAudioUnlock: true,
  };
}

export interface RhythmHitEvaluation {
  matched: boolean;
  grade: 'perfect' | 'good' | 'miss';
  deltaMs: number;
  points: number;
}

/**
 * Evaluates a single player tap against the expected step in the rhythm sequence.
 * Step 0 anchors the player's own start time (so timing is measured relative to their first tap,
 * making mobile play responsive and natural!).
 */
export function evaluateRhythmHit(
  expected: RhythmBeatStep,
  actualPadIndex: number,
  elapsedSinceFirstTapMs: number,
  toleranceMs: number,
  isFirstStep: boolean
): RhythmHitEvaluation {
  if (actualPadIndex !== expected.padIndex) {
    return { matched: false, grade: 'miss', deltaMs: 0, points: 0 };
  }

  if (isFirstStep) {
    return { matched: true, grade: 'perfect', deltaMs: 0, points: 15 };
  }

  const deltaMs = Math.round(elapsedSinceFirstTapMs - expected.timeMs);
  const absDelta = Math.abs(deltaMs);

  if (absDelta <= Math.round(toleranceMs * 0.45)) {
    return { matched: true, grade: 'perfect', deltaMs, points: 20 };
  }
  if (absDelta <= toleranceMs) {
    return { matched: true, grade: 'good', deltaMs, points: 10 };
  }
  return { matched: false, grade: 'miss', deltaMs, points: 0 };
}
