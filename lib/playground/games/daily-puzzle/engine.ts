import type { DailyPuzzleLetterState, DailyPuzzleTile } from '@/lib/playground/types';

export const DAILY_PUZZLE_WORD_LENGTH = 5;
export const DAILY_PUZZLE_MAX_ATTEMPTS = 6;
export const DAILY_PUZZLE_STORAGE_KEY = 'rg_playground_daily_puzzle_v1';

export interface DailyPuzzleWordEntry {
  word: string;
  clue: string;
  emoji: string;
}

/**
 * Curated 5-letter music, production, rhythm & studio words (uppercase A-Z, no accents)
 * paired with a 1-word visual clue so anyone understands the puzzle in 2 seconds.
 */
export const DAILY_PUZZLE_WORD_ENTRIES: readonly DailyPuzzleWordEntry[] = [
  { word: 'BEATS', clue: 'Producción', emoji: '🎛️' },
  { word: 'RITMO', clue: 'Percusión', emoji: '🥁' },
  { word: 'PISTA', clue: 'Producción', emoji: '🎛️' },
  { word: 'BAJOS', clue: 'Graves', emoji: '🔊' },
  { word: 'COROS', clue: 'Voz', emoji: '🎤' },
  { word: 'NOTAS', clue: 'Melodía', emoji: '🎹' },
  { word: 'AUDIO', clue: 'Estudio', emoji: '🎙️' },
  { word: 'SONAR', clue: 'Música', emoji: '🎵' },
  { word: 'VOCAL', clue: 'Voz', emoji: '🎤' },
  { word: 'MIXER', clue: 'Mezcla', emoji: '🎚️' },
  { word: 'TEMPO', clue: 'Percusión', emoji: '🥁' },
  { word: 'SNARE', clue: 'Percusión', emoji: '🥁' },
  { word: 'SYNTH', clue: 'Melodía', emoji: '🎹' },
  { word: 'KICKS', clue: 'Percusión', emoji: '🥁' },
  { word: 'CHORD', clue: 'Armonía', emoji: '🎹' },
  { word: 'TONOS', clue: 'Melodía', emoji: '🎹' },
  { word: 'PULSO', clue: 'Percusión', emoji: '🥁' },
  { word: 'LETRA', clue: 'Voz', emoji: '✍️' },
  { word: 'VERSO', clue: 'Voz', emoji: '🎤' },
  { word: 'DISCO', clue: 'Lanzamiento', emoji: '💿' },
  { word: 'GRABA', clue: 'Estudio', emoji: '🎙️' },
  { word: 'MICRO', clue: 'Estudio', emoji: '🎙️' },
  { word: 'CABLE', clue: 'Estudio', emoji: '🔌' },
  { word: 'CANTO', clue: 'Voz', emoji: '🎤' },
  { word: 'CLAVE', clue: 'Percusión', emoji: '🥁' },
  { word: 'DRUMS', clue: 'Percusión', emoji: '🥁' },
  { word: 'TRACK', clue: 'Producción', emoji: '🎛️' },
  { word: 'STEMS', clue: 'Mezcla', emoji: '🎚️' },
  { word: 'DELAY', clue: 'Efecto', emoji: '✨' },
  { word: 'PITCH', clue: 'Afinación', emoji: '🎹' },
  { word: 'SCALE', clue: 'Melodía', emoji: '🎹' },
  { word: 'VOICE', clue: 'Voz', emoji: '🎤' },
  { word: 'SOUND', clue: 'Estudio', emoji: '🔊' },
  { word: 'STAGE', clue: 'En vivo', emoji: '🏟️' },
  { word: 'ALBUM', clue: 'Lanzamiento', emoji: '💿' },
  { word: 'VINIL', clue: 'Lanzamiento', emoji: '💿' },
  { word: 'BANDA', clue: 'En vivo', emoji: '🎸' },
  { word: 'FLOWS', clue: 'Voz', emoji: '🎤' },
  { word: 'BARRA', clue: 'Voz', emoji: '✍️' },
  { word: 'RIMAS', clue: 'Voz', emoji: '🎤' },
  { word: 'MUTES', clue: 'Mezcla', emoji: '🎚️' },
  { word: 'SOLOS', clue: 'En vivo', emoji: '🎸' },
  { word: 'FADER', clue: 'Mezcla', emoji: '🎚️' },
  { word: 'GAINS', clue: 'Mezcla', emoji: '🎚️' },
  { word: 'BOOTH', clue: 'Estudio', emoji: '🎙️' },
  { word: 'REMIX', clue: 'Producción', emoji: '🎛️' },
  { word: 'SWING', clue: 'Percusión', emoji: '🥁' },
  { word: 'FUNKY', clue: 'Género', emoji: '🕺' },
  { word: 'SALSA', clue: 'Género', emoji: '💃' },
  { word: 'DANCE', clue: 'Género', emoji: '🕺' },
  { word: 'RADIO', clue: 'Difusión', emoji: '📻' },
  { word: 'SHOWS', clue: 'En vivo', emoji: '🏟️' },
  { word: 'TOCAR', clue: 'En vivo', emoji: '🎸' },
  { word: 'OIDOS', clue: 'Mezcla', emoji: '🎧' },
  { word: 'ARPAS', clue: 'Instrumento', emoji: '🎼' },
  { word: 'PIANO', clue: 'Instrumento', emoji: '🎹' },
  { word: 'VIOLA', clue: 'Instrumento', emoji: '🎻' },
] as const;

export const DAILY_PUZZLE_WORDS: readonly string[] = DAILY_PUZZLE_WORD_ENTRIES.map((e) => e.word);

export function getUtcDayKey(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Deterministic daily word + visual clue selection: everyone gets the same word on a UTC day.
 */
export function getDailyEntryForKey(dayKey: string): DailyPuzzleWordEntry {
  let hash = 2166136261;
  for (let i = 0; i < dayKey.length; i++) {
    hash ^= dayKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const index = Math.abs(hash) % DAILY_PUZZLE_WORD_ENTRIES.length;
  return DAILY_PUZZLE_WORD_ENTRIES[index];
}

export function getDailyWordForKey(dayKey: string): string {
  return getDailyEntryForKey(dayKey).word;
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
