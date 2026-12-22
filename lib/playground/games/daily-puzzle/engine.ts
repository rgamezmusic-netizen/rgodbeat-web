import type { DailyPuzzleLetterState, DailyPuzzleTile } from '@/lib/playground/types';

export const DAILY_PUZZLE_WORD_LENGTH = 5;
export const DAILY_PUZZLE_MAX_ATTEMPTS = 6;
export const DAILY_PUZZLE_STORAGE_KEY = 'rg_playground_daily_puzzle_v1';

/**
 * Curated 5-letter music, production, rhythm & studio words (uppercase A-Z, no accents
 * so mobile keyboards in ES/EN type cleanly without dead-key friction).
 */
export const DAILY_PUZZLE_WORDS: readonly string[] = [
  'BEATS',
  'RITMO',
  'PISTA',
  'BAJOS',
  'COROS',
  'NOTAS',
  'AUDIO',
  'SONAR',
  'VOCAL',
  'MIXER',
  'TEMPO',
  'LOOPZ',
  'SNARE',
  'SYNTH',
  'KICKS',
  'CHORD',
  'TONOS',
  'PULSO',
  'LETRA',
  'VERSO',
  'DISCO',
  'GRABA',
  'MICRO',
  'CABLE',
  'CANTO',
  'CLAVE',
  'DRUMS',
  'TRACK',
  'STEMS',
  'DELAY',
  'PITCH',
  'SCALE',
  'VOICE',
  'SOUND',
  'STAGE',
  'ALBUM',
  'VINIL',
  'BANDA',
  'FLOWS',
  'BARRA',
  'RIMAS',
  'MUTES',
  'SOLOS',
  'FADER',
  'GAINS',
  'BOOTH',
  'REMIX',
  'SWING',
  'GROOV',
  'FUNKY',
  'TRAPZ',
  'SALSA',
  'DANCE',
  'RADIO',
  'SHOWS',
  'TOCAR',
  'OIDOS',
  'ARPAS',
  'PIANO',
  'VIOLA',
] as const;

export function getUtcDayKey(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Deterministic daily word selection: everyone gets the exact same 5-letter word on a given UTC day.
 */
export function getDailyWordForKey(dayKey: string): string {
  let hash = 2166136261;
  for (let i = 0; i < dayKey.length; i++) {
    hash ^= dayKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const index = Math.abs(hash) % DAILY_PUZZLE_WORDS.length;
  return DAILY_PUZZLE_WORDS[index];
}

export function normalizePuzzleInput(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, DAILY_PUZZLE_WORD_LENGTH);
}

/**
 * Official Wordle-style two-pass evaluation handling duplicate letters accurately:
 * 1) Mark exact position matches ('correct') and decrement remaining letter pool.
 * 2) Mark misplaced letters ('present') only if remaining count > 0; otherwise 'absent'.
 */
export function evaluateDailyGuess(guessRaw: string, targetRaw: string): DailyPuzzleTile[] {
  const guess = normalizePuzzleInput(guessRaw).padEnd(DAILY_PUZZLE_WORD_LENGTH, ' ');
  const target = normalizePuzzleInput(targetRaw).padEnd(DAILY_PUZZLE_WORD_LENGTH, ' ');

  const states: DailyPuzzleLetterState[] = Array(DAILY_PUZZLE_WORD_LENGTH).fill('absent');
  const remaining: Record<string, number> = {};

  for (let i = 0; i < DAILY_PUZZLE_WORD_LENGTH; i++) {
    if (guess[i] === target[i]) {
      states[i] = 'correct';
    } else {
      const ch = target[i];
      remaining[ch] = (remaining[ch] ?? 0) + 1;
    }
  }

  for (let i = 0; i < DAILY_PUZZLE_WORD_LENGTH; i++) {
    if (states[i] === 'correct') continue;
    const ch = guess[i];
    if ((remaining[ch] ?? 0) > 0) {
      states[i] = 'present';
      remaining[ch] -= 1;
    } else {
      states[i] = 'absent';
    }
  }

  return Array.from({ length: DAILY_PUZZLE_WORD_LENGTH }, (_, i) => ({
    letter: guess[i],
    state: states[i],
  }));
}

/**
 * Computes entertainment score for a solved Daily Puzzle:
 * 1st try = 100 pts, 2nd = 85, 3rd = 70, 4th = 55, 5th = 40, 6th = 25, lost = 0.
 */
export function computeDailyPuzzleScore(won: boolean, attemptsUsed: number): number {
  if (!won) return 0;
  const clamped = Math.max(1, Math.min(DAILY_PUZZLE_MAX_ATTEMPTS, attemptsUsed));
  return Math.max(25, 115 - clamped * 15);
}

/**
 * Computes highest-priority state per keyboard letter: correct > present > absent.
 */
export function buildKeyboardStateMap(
  attempts: DailyPuzzleTile[][]
): Record<string, DailyPuzzleLetterState> {
  const rank: Record<DailyPuzzleLetterState, number> = {
    empty: 0,
    absent: 1,
    present: 2,
    correct: 3,
  };
  const map: Record<string, DailyPuzzleLetterState> = {};
  for (const row of attempts) {
    for (const tile of row) {
      const prev = map[tile.letter] ?? 'empty';
      if (rank[tile.state] > rank[prev]) {
        map[tile.letter] = tile.state;
      }
    }
  }
  return map;
}

/**
 * Builds a spoiler-free shareable emoji grid for Rooms / WhatsApp.
 */
export function buildDailyPuzzleShareText(
  dayKey: string,
  attempts: DailyPuzzleTile[][],
  won: boolean
): string {
  const scoreLabel = won ? `${attempts.length}/${DAILY_PUZZLE_MAX_ATTEMPTS}` : `X/${DAILY_PUZZLE_MAX_ATTEMPTS}`;
  const grid = attempts
    .map((row) =>
      row
        .map((tile) =>
          tile.state === 'correct' ? '🟩' : tile.state === 'present' ? '🟨' : '⬛'
        )
        .join('')
    )
    .join('\n');
  return `RG Daily Puzzle · ${dayKey} (${scoreLabel})\n${grid}\nhttps://www.rgodbeat.com/playground/daily-puzzle`;
}

export interface PersistedDailyPuzzleState {
  dayKey: string;
  guesses: string[];
  status: 'playing' | 'won' | 'lost';
}

export function loadDailyPuzzleState(dayKey: string): PersistedDailyPuzzleState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DAILY_PUZZLE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedDailyPuzzleState>;
    if (parsed.dayKey !== dayKey || !Array.isArray(parsed.guesses)) return null;
    const cleanGuesses = parsed.guesses
      .map((g) => normalizePuzzleInput(String(g)))
      .filter((g) => g.length === DAILY_PUZZLE_WORD_LENGTH)
      .slice(0, DAILY_PUZZLE_MAX_ATTEMPTS);
    const status =
      parsed.status === 'won' || parsed.status === 'lost' ? parsed.status : 'playing';
    return { dayKey, guesses: cleanGuesses, status };
  } catch {
    return null;
  }
}

export function saveDailyPuzzleState(state: PersistedDailyPuzzleState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DAILY_PUZZLE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* ignore storage quota / private mode restrictions */
  }
}
