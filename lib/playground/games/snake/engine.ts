export type SnakePowerKind = 'portal' | 'shield' | 'magnet';

export interface SnakePoint {
  x: number;
  y: number;
}

export interface SnakeState {
  id: string;
  name: string;
  color: string;
  body: SnakePoint[];
  angle: number;
  alive: boolean;
  score: number;
  beatPickups?: number;
  targetLen: number;
  isBot?: boolean;
  shield: boolean;
  magnetUntil: number;
  invulnUntil: number;
}

export interface SnakeFoodItem {
  x: number;
  y: number;
  gold?: boolean;
}

export interface SnakePowerItem {
  x: number;
  y: number;
  kind: SnakePowerKind;
}

export interface SnakeBonusItem {
  x: number;
  y: number;
  assetIdx: number;
  kind: 'beat' | 'sticker' | 'avatar';
}

export interface SnakeArenaSnapshot {
  matchId: string;
  phase: 'lobby' | 'playing' | 'ended';
  snakes: SnakeState[];
  foods: SnakeFoodItem[];
  powers: SnakePowerItem[];
  bonuses?: SnakeBonusItem[];
  /** When > now, arena walls are OPEN for everyone to wrap through */
  portalUntil: number;
  winnerId: string | null;
  winnerName: string | null;
  tick: number;
}

export interface SnakePresencePlayer {
  userId: string;
  name: string;
  joinedAt: number;
  ready?: boolean;
}

// 4x roomier Slither-style arena (1100 x 760) — pure Last Snake Standing
export const SNAKE_WORLD_W = 1100;
export const SNAKE_WORLD_H = 760;
export const SNAKE_MAX_PLAYERS = 6;
export const SNAKE_BABY_LENGTH = 9;
export const SNAKE_TICK_MS = 50; // 20 Hz simulation + 60fps interpolated client render
export const SNAKE_BASE_SPEED = 6.5; // px per tick
export const SNAKE_MAX_PROGRESSIVE_BONUS = 1.6; // fair speed progression ceiling (+25%)
export const SNAKE_MAX_TURN = 0.31;
export const SNAKE_HEAD_RADIUS = 8.5;
export const SNAKE_SEG_RADIUS = 6.8;
export const SNAKE_EAT_RADIUS = 20;
export const SNAKE_BONUS_EAT_RADIUS = 24;
export const SNAKE_MAGNET_RADIUS = 78;
export const SNAKE_COLLISION_RADIUS = 12.5;
export const SNAKE_FOOD_TARGET = 58;
export const SNAKE_MAX_TARGET_LEN = 260;
export const SNAKE_BOOST_MIN_LEN = 16;
export const SNAKE_BOOST_SPEED_MULT = 1.48;
export const SNAKE_PORTAL_DURATION_MS = 10_000;
export const SNAKE_MAGNET_DURATION_MS = 5_000;

export const SNAKE_COLORS = [
  '#a855f7', // RG Purple
  '#fbbf24', // RG Gold
  '#34d399', // Emerald
  '#38bdf8', // Sky Cyan
  '#f472b6', // Pink
  '#fb923c', // Orange
] as const;

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Progressive speed curve: gently scales base speed as a snake's score climbs,
 * capped at `SNAKE_BASE_SPEED + SNAKE_MAX_PROGRESSIVE_BONUS` so mobile control stays crisp.
 */
export function computeSnakeStepSpeed(score: number, isBoosting: boolean): number {
  const safeScore = Math.max(0, score);
  const progressiveBonus = Math.min(SNAKE_MAX_PROGRESSIVE_BONUS, (safeScore / 120) * SNAKE_MAX_PROGRESSIVE_BONUS);
  const base = SNAKE_BASE_SPEED + progressiveBonus;
  return isBoosting ? base * SNAKE_BOOST_SPEED_MULT : base;
}

export function distSqPointToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const len2 = abx * abx + aby * aby;
  if (len2 < 0.0001) {
    const dx = px - ax;
    const dy = py - ay;
    return dx * dx + dy * dy;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / len2));
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}

export function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function steerAngle(current: number, target: number, maxStep: number): number {
  const diff = normalizeAngle(target - current);
  if (Math.abs(diff) <= maxStep) return normalizeAngle(target);
  return normalizeAngle(current + Math.sign(diff) * maxStep);
}

export function isAnySnakeCrossingWall(snakes: SnakeState[]): boolean {
  for (const s of snakes) {
    if (!s.alive) continue;
    for (let i = 0; i < s.body.length - 1; i++) {
      if (
        Math.abs(s.body[i].x - s.body[i + 1].x) > SNAKE_WORLD_W * 0.45 ||
        Math.abs(s.body[i].y - s.body[i + 1].y) > SNAKE_WORLD_H * 0.45
      ) {
        return true;
      }
    }
  }
  return false;
}

export function randomWorldPoint(margin = 48): SnakePoint {
  return {
    x: round1(margin + Math.random() * (SNAKE_WORLD_W - margin * 2)),
    y: round1(margin + Math.random() * (SNAKE_WORLD_H - margin * 2)),
  };
}

export function buildBabyBody(x: number, y: number, angle: number): SnakePoint[] {
  const pts: SnakePoint[] = [];
  for (let i = 0; i < SNAKE_BABY_LENGTH; i++) {
    pts.push({
      x: round1(x - Math.cos(angle) * SNAKE_BASE_SPEED * i),
      y: round1(y - Math.sin(angle) * SNAKE_BASE_SPEED * i),
    });
  }
  return pts;
}

export function findSafestRespawnSpot(
  snakes: SnakeState[],
  excludeId: string
): { x: number; y: number; angle: number } {
  let best = { x: SNAKE_WORLD_W / 2, y: SNAKE_WORLD_H / 2, minDistSq: -1 };
  const margin = 130;
  for (let i = 0; i < 24; i++) {
    const cx = margin + Math.random() * (SNAKE_WORLD_W - margin * 2);
    const cy = margin + Math.random() * (SNAKE_WORLD_H - margin * 2);
    let minDistSq = Infinity;
    for (const other of snakes) {
      if (!other.alive || other.id === excludeId) continue;
      for (let j = 0; j < other.body.length; j += 2) {
        const dx = other.body[j].x - cx;
        const dy = other.body[j].y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 < minDistSq) minDistSq = d2;
      }
    }
    if (minDistSq > best.minDistSq) {
      best = { x: cx, y: cy, minDistSq };
    }
  }
  const angle = Math.atan2(SNAKE_WORLD_H / 2 - best.y, SNAKE_WORLD_W / 2 - best.x);
  return { x: round1(best.x), y: round1(best.y), angle: Math.round(angle * 100) / 100 };
}

export function createInitialSnakes(
  players: SnakePresencePlayer[],
  withBots: boolean
): SnakeState[] {
  const spawns: Array<{ x: number; y: number; angle: number }> = [
    { x: 180, y: 180, angle: 0.3 },
    { x: SNAKE_WORLD_W - 180, y: SNAKE_WORLD_H - 180, angle: -Math.PI + 0.3 },
    { x: SNAKE_WORLD_W - 180, y: 180, angle: Math.PI - 0.35 },
    { x: 180, y: SNAKE_WORLD_H - 180, angle: -0.35 },
    { x: SNAKE_WORLD_W / 2, y: 140, angle: Math.PI / 2 },
    { x: SNAKE_WORLD_W / 2, y: SNAKE_WORLD_H - 140, angle: -Math.PI / 2 },
  ];

  const list = players.slice(0, SNAKE_MAX_PLAYERS);
  const snakes: SnakeState[] = list.map((p, idx) => {
    const sp = spawns[idx % spawns.length];
    return {
      id: p.userId,
      name: p.name.slice(0, 14),
      color: SNAKE_COLORS[idx % SNAKE_COLORS.length],
      body: buildBabyBody(sp.x, sp.y, sp.angle),
      angle: sp.angle,
      alive: true,
      score: 0,
      targetLen: SNAKE_BABY_LENGTH,
      shield: false,
      magnetUntil: 0,
      invulnUntil: 0,
    };
  });

  if (withBots && snakes.length < 4) {
    const botNames = ['RG Bot', '808 Bot', 'Synth Bot', 'Bass Bot'];
    let bIdx = 0;
    while (snakes.length < 4) {
      const idx = snakes.length;
      const sp = spawns[idx % spawns.length];
      snakes.push({
        id: `bot-${bIdx}`,
        name: botNames[bIdx % botNames.length],
        color: SNAKE_COLORS[idx % SNAKE_COLORS.length],
        body: buildBabyBody(sp.x, sp.y, sp.angle),
        angle: sp.angle,
        alive: true,
        score: 0,
        targetLen: SNAKE_BABY_LENGTH,
        isBot: true,
        shield: false,
        magnetUntil: 0,
        invulnUntil: 0,
      });
      bIdx++;
    }
  }

  return snakes;
}

export function stepBotTargetAngle(
  snake: SnakeState,
  foods: SnakeFoodItem[],
  allSnakes: SnakeState[],
  wallsOpen: boolean
): number {
  const head = snake.body[0];
  if (!head) return snake.angle;

  if (!wallsOpen) {
    const margin = 74;
    if (
      head.x < margin ||
      head.x > SNAKE_WORLD_W - margin ||
      head.y < margin ||
      head.y > SNAKE_WORLD_H - margin
    ) {
      return Math.atan2(SNAKE_WORLD_H / 2 - head.y, SNAKE_WORLD_W / 2 - head.x);
    }
  }

  for (const other of allSnakes) {
    if (!other.alive || other.id === snake.id) continue;
    for (let i = 0; i < other.body.length; i += 2) {
      const seg = other.body[i];
      const dx = seg.x - head.x;
      const dy = seg.y - head.y;
      if (dx * dx + dy * dy < 54 * 54) {
        return Math.atan2(-dy, -dx);
      }
    }
  }

  let bestTarget: SnakePoint = { x: SNAKE_WORLD_W / 2, y: SNAKE_WORLD_H / 2 };
  let bestDistSq = Infinity;
  for (const f of foods) {
    const dx = f.x - head.x;
    const dy = f.y - head.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestTarget = f;
    }
  }
  return Math.atan2(bestTarget.y - head.y, bestTarget.x - head.x);
}

/**
 * Evaluates match completion cleanly:
 * - In multiplayer (2+ humans): Last Snake Standing (ends when <= 1 snake remains alive).
 * - In solo + bots (1 human): ends immediately when the human dies OR when all bots are eliminated,
 *   so solo players never get stuck spectating bots after Game Over.
 */
export function evaluateSnakeMatchOutcome(snakes: SnakeState[]): {
  ended: boolean;
  winnerId: string | null;
  winnerName: string | null;
} {
  if (snakes.length === 0) {
    return { ended: false, winnerId: null, winnerName: null };
  }

  const humans = snakes.filter((s) => !s.isBot);
  const aliveSnakes = snakes.filter((s) => s.alive);
  const topScorer = [...snakes].sort((a, b) => b.score - a.score)[0];

  // Solo + bots mode: end immediately if the sole human player dies
  if (humans.length === 1 && !humans[0].alive) {
    const leader = aliveSnakes.sort((a, b) => b.score - a.score)[0] || topScorer;
    return {
      ended: true,
      winnerId: leader?.id ?? null,
      winnerName: leader?.name ?? 'Fin',
    };
  }

  if (aliveSnakes.length <= 1 && snakes.length > 1) {
    return {
      ended: true,
      winnerId: aliveSnakes[0]?.id || topScorer?.id || null,
      winnerName: aliveSnakes[0]?.name || topScorer?.name || 'Empate',
    };
  }

  if (aliveSnakes.length === 0) {
    return {
      ended: true,
      winnerId: topScorer?.id || null,
      winnerName: topScorer?.name || 'Fin',
    };
  }

  return { ended: false, winnerId: null, winnerName: null };
}
