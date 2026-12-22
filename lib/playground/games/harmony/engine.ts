export type HarmonyChordQuality = 'major' | 'minor' | 'maj7' | 'sus4';

export interface HarmonyChordOption {
  quality: HarmonyChordQuality;
  label: string;
  vibe: string;
  emoji: string;
  color: string;
  intervals: readonly number[];
}

export const HARMONY_CHORD_OPTIONS: readonly HarmonyChordOption[] = [
  {
    quality: 'major',
    label: 'Mayor',
    vibe: 'Alegre',
    emoji: '☀️',
    color: '#fbbf24',
    intervals: [0, 4, 7],
  },
  {
    quality: 'minor',
    label: 'Menor',
    vibe: 'Oscuro',
    emoji: '🌙',
    color: '#a855f7',
    intervals: [0, 3, 7],
  },
  {
    quality: 'maj7',
    label: 'Maj7',
    vibe: 'R&B / Chill',
    emoji: '✨',
    color: '#34d399',
    intervals: [0, 4, 7, 11],
  },
  {
    quality: 'sus4',
    label: 'Sus4',
    vibe: 'Tensión',
    emoji: '⚡',
    color: '#38bdf8',
    intervals: [0, 5, 7],
  },
] as const;

export interface HarmonyRound {
  round: number;
  rootMidi: number;
  notesMidi: number[];
  notesHz: number[];
  target: HarmonyChordOption;
  availableOptions: HarmonyChordOption[];
}

function midiToHz(midi: number): number {
  return Math.round(440 * Math.pow(2, (midi - 69) / 12) * 100) / 100;
}

/**
 * Progressive harmony rounds:
 * - Rounds 1–3: Mayor vs Menor (2 intuitive options — anyone feels happy vs dark immediately).
 * - Rounds 4–6: Adds Maj7 (3 options).
 * - Rounds 7+: Full 4-chord producer palette (Mayor, Menor, Maj7, Sus4).
 */
export function buildHarmonyRound(
  round: number,
  rng: () => number = Math.random
): HarmonyRound {
  const safeRound = Math.max(1, Math.floor(round));
  const poolSize = safeRound <= 3 ? 2 : safeRound <= 6 ? 3 : 4;
  const availableOptions = HARMONY_CHORD_OPTIONS.slice(0, poolSize);

  // Warm central octave for phone speakers (C4 = 60 .. G4 = 67)
  const rootMidi = 57 + Math.floor(rng() * 10);
  const pickIdx = Math.floor(rng() * availableOptions.length) % availableOptions.length;
  const target = availableOptions[pickIdx];
  const notesMidi = target.intervals.map((step) => rootMidi + step);
  const notesHz = notesMidi.map(midiToHz);

  return {
    round: safeRound,
    rootMidi,
    notesMidi,
    notesHz,
    target,
    availableOptions,
  };
}

export function computeHarmonyPoints(round: number, streak: number): number {
  return 20 + Math.min(25, (Math.max(1, round) - 1) * 3) + Math.min(20, Math.max(0, streak) * 5);
}
