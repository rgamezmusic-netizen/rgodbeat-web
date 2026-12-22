import type {
  PlaygroundMatchScore,
  PlaygroundPersonalBest,
  PlaygroundScoreStoreMap,
} from './types';

/**
 * Local-only entertainment score persistence for RG Playground.
 *
 * Isolation guarantee:
 * - Stored strictly in the device's `localStorage`.
 * - Never modifies artist TOP 23 rankings, seasons, or RG Coin balances.
 * - Safe in SSR and private browsing modes (graceful in-memory fallback).
 */
export const PLAYGROUND_SCORES_STORAGE_KEY = 'rg_playground_scores_v1';

const MAX_SAFE_ENTERTAINMENT_SCORE = 1_000_000;

function sanitizeScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(MAX_SAFE_ENTERTAINMENT_SCORE, Math.floor(value)));
}

export function parsePlaygroundScores(raw: string | null): PlaygroundScoreStoreMap {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: PlaygroundScoreStoreMap = {};
    for (const [gameId, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Partial<PlaygroundPersonalBest>;
      out[gameId] = {
        gameId,
        bestScore: sanitizeScore(Number(e.bestScore ?? 0)),
        lastScore: sanitizeScore(Number(e.lastScore ?? 0)),
        matchesPlayed: Math.max(0, Math.floor(Number(e.matchesPlayed ?? 0))),
        wins: Math.max(0, Math.floor(Number(e.wins ?? 0))),
        updatedAt: typeof e.updatedAt === 'string' ? e.updatedAt : new Date(0).toISOString(),
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function applyMatchScoreToStore(
  current: PlaygroundScoreStoreMap,
  match: PlaygroundMatchScore
): { next: PlaygroundScoreStoreMap; record: PlaygroundPersonalBest; isNewBest: boolean } {
  const cleanScore = sanitizeScore(match.score);
  const prev = current[match.gameId];
  const prevBest = prev?.bestScore ?? 0;
  const isNewBest = cleanScore > 0 && cleanScore > prevBest;

  const record: PlaygroundPersonalBest = {
    gameId: match.gameId,
    bestScore: Math.max(prevBest, cleanScore),
    lastScore: cleanScore,
    matchesPlayed: (prev?.matchesPlayed ?? 0) + 1,
    wins: (prev?.wins ?? 0) + (match.won ? 1 : 0),
    updatedAt: match.playedAt || new Date().toISOString(),
  };

  return {
    next: { ...current, [match.gameId]: record },
    record,
    isNewBest,
  };
}

const EMPTY_SCORES: PlaygroundScoreStoreMap = {};
const SCORE_CHANGE_EVENT = 'rg-playground-scores-updated';
let cachedRaw: string | null | undefined = undefined;
let cachedMap: PlaygroundScoreStoreMap = EMPTY_SCORES;

export function getLocalPlaygroundScoresSnapshot(): PlaygroundScoreStoreMap {
  if (typeof window === 'undefined') return EMPTY_SCORES;
  try {
    const raw = window.localStorage.getItem(PLAYGROUND_SCORES_STORAGE_KEY);
    if (raw === cachedRaw) return cachedMap;
    cachedRaw = raw;
    cachedMap = parsePlaygroundScores(raw);
    return cachedMap;
  } catch {
    return EMPTY_SCORES;
  }
}

export function getServerPlaygroundScoresSnapshot(): PlaygroundScoreStoreMap {
  return EMPTY_SCORES;
}

export function subscribePlaygroundScores(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => onChange();
  window.addEventListener(SCORE_CHANGE_EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(SCORE_CHANGE_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}

export function readLocalPlaygroundScores(): PlaygroundScoreStoreMap {
  return getLocalPlaygroundScoresSnapshot();
}

export interface EntertainmentRank {
  label: string;
  color: string;
}

/**
 * Purely local entertainment rank tier shown on Game Over screens to make beating your score fun.
 * Completely independent from RGodBeat TOP 23 artist rankings.
 */
export function getEntertainmentRank(score: number): EntertainmentRank {
  if (score >= 350) return { label: 'RG LEGEND', color: '#fbbf24' };
  if (score >= 220) return { label: 'MASTER', color: '#34d399' };
  if (score >= 120) return { label: 'PRODUCER', color: '#c084fc' };
  if (score >= 50) return { label: 'BEATMAKER', color: '#38bdf8' };
  return { label: 'ROOKIE', color: '#a1a1aa' };
}

export function getLocalPersonalBest(gameId: string): PlaygroundPersonalBest | null {
  const all = readLocalPlaygroundScores();
  return all[gameId] ?? null;
}

export function recordLocalPlaygroundScore(
  match: Omit<PlaygroundMatchScore, 'playedAt'> & { playedAt?: string }
): { record: PlaygroundPersonalBest; isNewBest: boolean } {
  const current = readLocalPlaygroundScores();
  const { next, record, isNewBest } = applyMatchScoreToStore(current, {
    ...match,
    playedAt: match.playedAt || new Date().toISOString(),
  });
  if (typeof window !== 'undefined') {
    try {
      const serialized = JSON.stringify(next);
      window.localStorage.setItem(PLAYGROUND_SCORES_STORAGE_KEY, serialized);
      cachedRaw = serialized;
      cachedMap = next;
      window.dispatchEvent(new Event(SCORE_CHANGE_EVENT));
    } catch {
      /* ignore storage quota / private mode restrictions */
    }
  }
  return { record, isNewBest };
}
