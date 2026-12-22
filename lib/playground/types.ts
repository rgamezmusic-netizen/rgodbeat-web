export type PlaygroundCategoryId = 'arcade_relax' | 'music_games';

export type PlaygroundGameStatus = 'available' | 'coming_soon' | 'hidden';

export type PlaygroundDifficulty = 'facil' | 'medio' | 'reto';

export interface PlaygroundCategoryMeta {
  id: PlaygroundCategoryId;
  title: string;
  subtitle: string;
  accentColor: string;
}

export interface PlaygroundGameEntry {
  id: string;
  name: string;
  shortDescription: string;
  category: PlaygroundCategoryId;
  status: PlaygroundGameStatus;
  /** Route inside RG Playground when implemented (e.g. "/playground/snake"). */
  route: string | null;
  /** Visual accent token / icon key rendered by GameCard. */
  icon: 'snake' | 'puzzle' | 'rhythm' | 'pitch' | 'frequency' | 'harmony';
  accentColor: string;
  difficulty: PlaygroundDifficulty;
  supportsSolo: boolean;
  supportsRoomMultiplayer: boolean;
  /** Short 1-line control hint shown before starting. */
  quickHint: string;
}

/**
 * Entertainment-only score model for RG Playground.
 * Strictly isolated from RGodBeat TOP 23 artist rankings, seasons, and RG Coins.
 */
export interface PlaygroundMatchScore {
  gameId: string;
  score: number;
  playedAt: string;
  mode: 'solo' | 'room';
  won?: boolean;
}

export interface PlaygroundPersonalBest {
  gameId: string;
  bestScore: number;
  lastScore: number;
  matchesPlayed: number;
  wins: number;
  updatedAt: string;
}

export type PlaygroundScoreStoreMap = Record<string, PlaygroundPersonalBest>;

/* -------------------------------------------------------------------------- */
/* Future Game Contracts (FASE 4 — Prepared interfaces, not yet implemented)  */
/* -------------------------------------------------------------------------- */

export type DailyPuzzleLetterState = 'correct' | 'present' | 'absent' | 'empty';

export interface DailyPuzzleTile {
  letter: string;
  state: DailyPuzzleLetterState;
}

export interface DailyPuzzleConfig {
  wordLength: 5;
  maxAttempts: 6;
  /** ISO date key (YYYY-MM-DD) ensuring the same daily word for all players. */
  dayKey: string;
}

export interface DailyPuzzleSessionContract {
  config: DailyPuzzleConfig;
  attempts: DailyPuzzleTile[][];
  status: 'playing' | 'won' | 'lost';
  /** Generates a spoiler-free shareable emoji grid for Rooms/WhatsApp. */
  buildShareText: () => string;
}

export interface RhythmBeatStep {
  /** Offset in milliseconds from sequence start. */
  timeMs: number;
  /** Optional lane/pad index (0..3) for multi-pad rhythm rounds. */
  padIndex: number;
}

export interface RhythmRoundContract {
  round: number;
  bpm: number;
  toleranceMs: number;
  sequence: RhythmBeatStep[];
  /**
   * Mobile Safari/Chrome require unlocking AudioContext inside a direct user gesture.
   * Future implementation must call this on the first tap before scheduling audio.
   */
  requiresUserGestureAudioUnlock: true;
}
