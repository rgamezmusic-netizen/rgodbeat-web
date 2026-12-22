export type PitchAnswer = 'higher' | 'lower';

export interface PitchRound {
  round: number;
  baseHz: number;
  targetHz: number;
  semitoneDelta: number;
  centsDelta: number;
  correctAnswer: PitchAnswer;
  difficultyLabel: string;
}

/**
 * Converts a MIDI note number (e.g. 60 = C4) + optional cents offset to frequency in Hz.
 */
export function midiToHz(midi: number, cents = 0): number {
  return Math.round(440 * Math.pow(2, (midi - 69 + cents / 100) / 12) * 100) / 100;
}

/**
 * Builds a progressive ear-training pitch round:
 * - Rounds 1-2: wide intervals (4–7 semitones) — effortless to grasp in 2 seconds.
 * - Rounds 3-5: medium intervals (2–3 semitones).
 * - Rounds 6-8: tight 1-semitone steps.
 * - Rounds 9+: fine producer micro-tuning (45 down to 20 cents).
 */
export function buildPitchRound(
  round: number,
  rng: () => number = Math.random
): PitchRound {
  const safeRound = Math.max(1, Math.floor(round));
  // Keep base notes in a warm, clear mid-range for phone speakers (C4 = 60 to G4 = 67)
  const baseMidi = 58 + Math.floor(rng() * 10);
  const direction: 1 | -1 = rng() < 0.5 ? 1 : -1;

  let semitoneDelta = 0;
  let centsDelta = 0;
  let difficultyLabel = 'Intervalo amplio';

  if (safeRound <= 2) {
    semitoneDelta = direction * (4 + Math.floor(rng() * 4));
    difficultyLabel = 'Fácil';
  } else if (safeRound <= 5) {
    semitoneDelta = direction * (2 + Math.floor(rng() * 2));
    difficultyLabel = 'Medio';
  } else if (safeRound <= 8) {
    semitoneDelta = direction * 1;
    difficultyLabel = 'Semitono';
  } else {
    const fineCents = Math.max(20, 50 - (safeRound - 9) * 5);
    centsDelta = direction * fineCents;
    difficultyLabel = `Fino (${fineCents}¢)`;
  }

  const baseHz = midiToHz(baseMidi, 0);
  const targetHz = midiToHz(baseMidi + semitoneDelta, centsDelta);
  const correctAnswer: PitchAnswer = targetHz > baseHz ? 'higher' : 'lower';

  return {
    round: safeRound,
    baseHz,
    targetHz,
    semitoneDelta,
    centsDelta,
    correctAnswer,
    difficultyLabel,
  };
}

export function computePitchPoints(round: number, streak: number): number {
  const base = 15 + Math.min(25, (Math.max(1, round) - 1) * 3);
  const streakBonus = Math.min(20, Math.max(0, streak) * 5);
  return base + streakBonus;
}
