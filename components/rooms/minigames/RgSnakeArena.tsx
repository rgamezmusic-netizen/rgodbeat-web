"use client";

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Crown,
  Gamepad2,
  Globe,
  Play,
  RotateCcw,
  Shield,
  Users,
  X,
} from 'lucide-react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';

interface RgSnakeArenaProps {
  roomId: string;
  currentUserId: string;
  artistName: string;
  isGuest?: boolean;
  onClose: () => void;
}

type PowerKind = 'portal' | 'shield' | 'magnet';
type MatchPool = 'room' | 'global';

interface Point {
  x: number;
  y: number;
}

interface SnakeState {
  id: string;
  name: string;
  color: string;
  body: Point[];
  angle: number;
  alive: boolean;
  score: number;
  isBot?: boolean;
  shield: boolean;
  magnetUntil: number;
}

interface FoodItem {
  x: number;
  y: number;
  gold?: boolean;
}

interface PowerItem {
  x: number;
  y: number;
  kind: PowerKind;
}

interface ArenaSnapshot {
  matchId: string;
  phase: 'lobby' | 'playing' | 'ended';
  snakes: SnakeState[];
  foods: FoodItem[];
  powers: PowerItem[];
  /** When > now, arena walls are OPEN for everyone to wrap through */
  portalUntil: number;
  winnerId: string | null;
  winnerName: string | null;
  tick: number;
}

interface PresencePlayer {
  userId: string;
  name: string;
  joinedAt: number;
}

const WORLD_W = 560;
const WORLD_H = 380;
const MAX_PLAYERS = 6;
const WIN_SCORE = 30;
const TICK_MS = 50; // 20 Hz smooth free-angle arcade physics
const SPEED = 6.0; // px per tick
const MAX_TURN = 0.25; // max radians turned per tick
const HEAD_RADIUS = 7.5;
const SEG_RADIUS = 6.0;
const EAT_RADIUS = 16;
const MAGNET_RADIUS = 66;
const COLLISION_RADIUS = 11.5;
const PORTAL_DURATION_MS = 10_000; // 10s open walls (+ stays open until crossing tail exits)
const MAGNET_DURATION_MS = 5000;

const SNAKE_COLORS = [
  '#a855f7', // RG Purple
  '#fbbf24', // RG Gold
  '#34d399', // Emerald
  '#38bdf8', // Sky Cyan
  '#f472b6', // Pink
  '#fb923c', // Orange
] as const;

function r1(n: number): number {
  return Math.round(n * 10) / 10;
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function steerAngle(current: number, target: number, maxStep: number): number {
  const diff = normalizeAngle(target - current);
  if (Math.abs(diff) <= maxStep) return normalizeAngle(target);
  return normalizeAngle(current + Math.sign(diff) * maxStep);
}

function isAnySnakeCrossingWall(snakes: SnakeState[]): boolean {
  for (const s of snakes) {
    if (!s.alive) continue;
    for (let i = 0; i < s.body.length - 1; i++) {
      if (
        Math.abs(s.body[i].x - s.body[i + 1].x) > WORLD_W * 0.45 ||
        Math.abs(s.body[i].y - s.body[i + 1].y) > WORLD_H * 0.45
      ) {
        return true;
      }
    }
  }
  return false;
}

function randomWorldPoint(margin = 34): Point {
  return {
    x: r1(margin + Math.random() * (WORLD_W - margin * 2)),
    y: r1(margin + Math.random() * (WORLD_H - margin * 2)),
  };
}

function createInitialSnakes(players: PresencePlayer[], withBots: boolean): SnakeState[] {
  const spawns: Array<{ x: number; y: number; angle: number }> = [
    { x: 95, y: 95, angle: 0.25 },
    { x: WORLD_W - 95, y: WORLD_H - 95, angle: -Math.PI + 0.25 },
    { x: WORLD_W - 95, y: 95, angle: Math.PI - 0.35 },
    { x: 95, y: WORLD_H - 95, angle: -0.35 },
    { x: WORLD_W / 2, y: 70, angle: Math.PI / 2 },
    { x: WORLD_W / 2, y: WORLD_H - 70, angle: -Math.PI / 2 },
  ];

  const makeBody = (x: number, y: number, angle: number): Point[] => {
    const pts: Point[] = [];
    for (let i = 0; i < 8; i++) {
      pts.push({
        x: r1(x - Math.cos(angle) * SPEED * i),
        y: r1(y - Math.sin(angle) * SPEED * i),
      });
    }
    return pts;
  };

  const list = players.slice(0, MAX_PLAYERS);
  const snakes: SnakeState[] = list.map((p, idx) => {
    const sp = spawns[idx % spawns.length];
    return {
      id: p.userId,
      name: p.name.slice(0, 14),
      color: SNAKE_COLORS[idx % SNAKE_COLORS.length],
      body: makeBody(sp.x, sp.y, sp.angle),
      angle: sp.angle,
      alive: true,
      score: 0,
      shield: false,
      magnetUntil: 0,
    };
  });

  if (withBots && snakes.length < 3) {
    const botNames = ['RG Bot', '808 Bot', 'Synth Bot'];
    let bIdx = 0;
    while (snakes.length < 3) {
      const idx = snakes.length;
      const sp = spawns[idx % spawns.length];
      snakes.push({
        id: `bot-${bIdx}`,
        name: botNames[bIdx % botNames.length],
        color: SNAKE_COLORS[idx % SNAKE_COLORS.length],
        body: makeBody(sp.x, sp.y, sp.angle),
        angle: sp.angle,
        alive: true,
        score: 0,
        isBot: true,
        shield: false,
        magnetUntil: 0,
      });
      bIdx++;
    }
  }

  return snakes;
}

function stepBotTargetAngle(
  snake: SnakeState,
  foods: FoodItem[],
  allSnakes: SnakeState[],
  wallsOpen: boolean
): number {
  const head = snake.body[0];
  if (!head) return snake.angle;

  // Avoid walls gently when closed
  if (!wallsOpen) {
    const margin = 52;
    if (head.x < margin || head.x > WORLD_W - margin || head.y < margin || head.y > WORLD_H - margin) {
      return Math.atan2(WORLD_H / 2 - head.y, WORLD_W / 2 - head.x);
    }
  }

  // Steer away from nearby rival snake bodies
  for (const other of allSnakes) {
    if (!other.alive || other.id === snake.id) continue;
    for (let i = 0; i < other.body.length; i += 2) {
      const seg = other.body[i];
      const dx = seg.x - head.x;
      const dy = seg.y - head.y;
      if (dx * dx + dy * dy < 42 * 42) {
        return Math.atan2(-dy, -dx);
      }
    }
  }

  // Otherwise aim for nearest food orb
  let bestTarget: Point = { x: WORLD_W / 2, y: WORLD_H / 2 };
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
 * Isolated RG Snake Mini-Game (360° Free-Movement Mini Slither.io).
 * - Smooth 360° steering across the entire map: drag directly on map, slide thumb on wide bottom pad,
 *   move mouse on desktop, or use Arrows/WASD (with diagonals!).
 * - Powers: 🌀 Open Walls (10s + held open until crossing tail exits), 🛡️ Shield (max 1 per match), 🧲 Magnet (5s).
 * - Records points & trophy wins into unified account stats (`rg_room_user_stats`) for registered users.
 */
export function RgSnakeArena({
  roomId,
  currentUserId,
  artistName,
  isGuest = false,
  onClose,
}: RgSnakeArenaProps) {
  const [pool, setPool] = useState<MatchPool>('room');
  const [readyPlayers, setReadyPlayers] = useState<PresencePlayer[]>([]);
  const [nowMs, setNowMs] = useState<number>(0);
  const [snapshot, setSnapshot] = useState<ArenaSnapshot>({
    matchId: '',
    phase: 'lobby',
    snakes: [],
    foods: [],
    powers: [],
    portalUntil: 0,
    winnerId: null,
    winnerName: null,
    tick: 0,
  });

  // Dynamic thumb-steering visual state on mobile wide pad
  const [padVisual, setPadVisual] = useState<{
    active: boolean;
    ox: number;
    oy: number;
    dx: number;
    dy: number;
  }>({ active: false, ox: 0, oy: 0, dx: 0, dy: 0 });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const padRef = useRef<HTMLDivElement | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const snapshotRef = useRef<ArenaSnapshot>(snapshot);
  const targetAngleMapRef = useRef<Map<string, number>>(new Map());
  const lastSentAngleRef = useRef<{ angle: number; ts: number }>({ angle: 0, ts: 0 });
  const padOriginRef = useRef<{ x: number; y: number; localX: number; localY: number } | null>(null);
  const pressedKeysRef = useRef<Set<string>>(new Set());
  const tickTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const shieldSpawnedRef = useRef<boolean>(false);
  const recordedMatchIdRef = useRef<string>('');
  const [myId] = useState<string>(
    () => currentUserId || `guest-${Math.random().toString(36).slice(2, 8)}`
  );

  useEffect(() => {
    snapshotRef.current = snapshot;
  }, [snapshot]);

  // Lightweight 250ms clock for active power countdown display
  useEffect(() => {
    if (snapshot.phase !== 'playing') return;
    const id = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(id);
  }, [snapshot.phase]);

  // Record finished match points & trophy win ONCE into unified user account stats (registered users only)
  useEffect(() => {
    if (isGuest || snapshot.phase !== 'ended' || !snapshot.matchId) return;
    if (recordedMatchIdRef.current === snapshot.matchId) return;
    recordedMatchIdRef.current = snapshot.matchId;

    const mySnake = snapshot.snakes.find((s) => s.id === myId);
    if (!mySnake) return;
    const won = snapshot.winnerId === myId;
    if (mySnake.score <= 0 && !won) return;

    void fetch('/api/rooms/snake', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ points: mySnake.score, won }),
    }).catch(() => {});
  }, [isGuest, snapshot.phase, snapshot.matchId, snapshot.snakes, snapshot.winnerId, myId]);

  const sortedPlayers = [...readyPlayers].sort((a, b) => a.userId.localeCompare(b.userId));
  const hostId = sortedPlayers[0]?.userId || myId;
  const isHost = hostId === myId;

  const stopLoop = useCallback(() => {
    if (tickTimerRef.current) {
      clearInterval(tickTimerRef.current);
      tickTimerRef.current = null;
    }
  }, []);

  const broadcastSnapshot = useCallback((next: ArenaSnapshot) => {
    snapshotRef.current = next;
    setSnapshot(next);
    void channelRef.current?.send({
      type: 'broadcast',
      event: 'snake_state',
      payload: next,
    });
  }, []);

  // Connect to either the room-priority channel or the global La Plaza channel
  useEffect(() => {
    stopLoop();
    const supabase = createClient();
    const channelName = pool === 'room' ? `rg-snake-room:${roomId}` : 'rg-snake-global';

    const channel = supabase.channel(channelName, {
      config: { presence: { key: myId } },
    });

    const syncPresence = () => {
      const state = channel.presenceState<PresencePlayer>();
      const players: PresencePlayer[] = [];
      for (const entries of Object.values(state)) {
        const first = entries[0];
        if (first?.userId) players.push(first);
      }
      setReadyPlayers(players.slice(0, MAX_PLAYERS));
    };

    channel
      .on('presence', { event: 'sync' }, syncPresence)
      .on('broadcast', { event: 'snake_angle' }, ({ payload }) => {
        const p = payload as { userId?: string; angle?: number };
        if (p?.userId && typeof p.angle === 'number' && Number.isFinite(p.angle)) {
          targetAngleMapRef.current.set(p.userId, p.angle);
        }
      })
      .on('broadcast', { event: 'snake_state' }, ({ payload }) => {
        const incoming = payload as ArenaSnapshot | null;
        if (incoming?.phase) {
          snapshotRef.current = incoming;
          setSnapshot(incoming);
        }
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({
            userId: myId,
            name: (artistName || 'Artista').slice(0, 14),
            joinedAt: Date.now(),
          });
        }
      });

    channelRef.current = channel;

    return () => {
      stopLoop();
      channelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [pool, roomId, artistName, myId, stopLoop]);

  const sendAngle = useCallback(
    (angle: number) => {
      const clean = Math.round(normalizeAngle(angle) * 100) / 100;
      targetAngleMapRef.current.set(myId, clean);
      const now = Date.now();
      const prev = lastSentAngleRef.current;
      if (Math.abs(normalizeAngle(clean - prev.angle)) < 0.05 && now - prev.ts < 90) {
        return;
      }
      lastSentAngleRef.current = { angle: clean, ts: now };
      void channelRef.current?.send({
        type: 'broadcast',
        event: 'snake_angle',
        payload: { userId: myId, angle: clean },
      });
    },
    [myId]
  );

  // Steer directly toward a screen coordinate on the canvas (works for BOTH touch & mouse!)
  const steerTowardCanvasClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      if (snapshotRef.current.phase !== 'playing') return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const mySnake = snapshotRef.current.snakes.find((s) => s.id === myId && s.alive);
      if (!mySnake || !mySnake.body[0]) return;

      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const wx = ((clientX - rect.left) / rect.width) * WORLD_W;
      const wy = ((clientY - rect.top) / rect.height) * WORLD_H;
      const dx = wx - mySnake.body[0].x;
      const dy = wy - mySnake.body[0].y;
      if (dx * dx + dy * dy < 64) return;
      sendAngle(Math.atan2(dy, dx));
    },
    [myId, sendAngle]
  );

  // Authoritative 20 Hz free-angle simulation (runs only on elected Host)
  const startMatch = useCallback(
    (includeBots: boolean) => {
      stopLoop();
      targetAngleMapRef.current.clear();
      shieldSpawnedRef.current = false;

      const participants =
        sortedPlayers.length > 0
          ? sortedPlayers
          : [{ userId: myId, name: artistName || 'Artista', joinedAt: Date.now() }];

      const snakes = createInitialSnakes(participants, includeBots);
      const foods: FoodItem[] = [];
      for (let i = 0; i < 12; i++) {
        foods.push(randomWorldPoint(26));
      }

      const firstPortal = randomWorldPoint(60);
      const initial: ArenaSnapshot = {
        matchId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        phase: 'playing',
        snakes,
        foods,
        powers: [{ x: firstPortal.x, y: firstPortal.y, kind: 'portal' }],
        portalUntil: 0,
        winnerId: null,
        winnerName: null,
        tick: 0,
      };
      setNowMs(Date.now());
      broadcastSnapshot(initial);

      tickTimerRef.current = setInterval(() => {
        const cur = snapshotRef.current;
        if (cur.phase !== 'playing') {
          stopLoop();
          return;
        }

        const now = Date.now();
        const nextTick = cur.tick + 1;
        const foodsNext = [...cur.foods];
        const powersNext = [...cur.powers];
        let portalUntilNext = cur.portalUntil;
        // Walls stay open for 10s AND remain open until any crossing snake's tail fully exits!
        const wallsOpen = portalUntilNext > now || isAnySnakeCrossingWall(cur.snakes);

        const movedSnakes: SnakeState[] = cur.snakes.map((snake) => {
          if (!snake.alive) return snake;

          const desiredAngle = snake.isBot
            ? stepBotTargetAngle(snake, foodsNext, cur.snakes, wallsOpen)
            : (targetAngleMapRef.current.get(snake.id) ?? snake.angle);

          const nextAngle = steerAngle(snake.angle, desiredAngle, MAX_TURN);
          const head = snake.body[0];
          let nx = head.x + Math.cos(nextAngle) * SPEED;
          let ny = head.y + Math.sin(nextAngle) * SPEED;

          let alive = true;
          let shield = snake.shield;
          let score = snake.score;
          let magnetUntil = snake.magnetUntil;

          if (nx < 6 || nx > WORLD_W - 6 || ny < 6 || ny > WORLD_H - 6) {
            if (wallsOpen) {
              nx = (nx + WORLD_W) % WORLD_W;
              ny = (ny + WORLD_H) % WORLD_H;
            } else if (shield) {
              shield = false;
              nx = (nx + WORLD_W) % WORLD_W;
              ny = (ny + WORLD_H) % WORLD_H;
            } else {
              alive = false;
            }
          }

          let body = snake.body;
          if (alive) {
            // Magnet (5s): pulls & eats nearby orbs within MAGNET_RADIUS
            const eatR = magnetUntil > now ? MAGNET_RADIUS : EAT_RADIUS;
            const eatR2 = eatR * eatR;
            for (let fi = foodsNext.length - 1; fi >= 0; fi--) {
              const f = foodsNext[fi];
              const dx = f.x - nx;
              const dy = f.y - ny;
              if (dx * dx + dy * dy <= eatR2) {
                score += f.gold ? 2 : 1;
                foodsNext.splice(fi, 1);
              }
            }

            // Pick up power-ups
            for (let pi = powersNext.length - 1; pi >= 0; pi--) {
              const p = powersNext[pi];
              const dx = p.x - nx;
              const dy = p.y - ny;
              if (dx * dx + dy * dy <= 20 * 20) {
                powersNext.splice(pi, 1);
                if (p.kind === 'portal') portalUntilNext = now + PORTAL_DURATION_MS;
                if (p.kind === 'shield') shield = true;
                if (p.kind === 'magnet') magnetUntil = now + MAGNET_DURATION_MS;
              }
            }

            const targetLen = Math.min(46, 8 + score * 2);
            body = [{ x: r1(nx), y: r1(ny) }, ...snake.body].slice(0, targetLen);
          }

          return {
            ...snake,
            angle: Math.round(nextAngle * 100) / 100,
            body,
            alive,
            shield,
            score,
            magnetUntil,
          };
        });

        // Slither.io style rival-only body collisions (weaving over your own tail is safe!)
        const colR2 = COLLISION_RADIUS * COLLISION_RADIUS;
        for (const s of movedSnakes) {
          if (!s.alive) continue;
          const head = s.body[0];
          let crashed = false;
          for (const other of movedSnakes) {
            if (!other.alive || other.id === s.id) continue;
            for (let i = 0; i < other.body.length; i++) {
              const dx = other.body[i].x - head.x;
              const dy = other.body[i].y - head.y;
              if (dx * dx + dy * dy <= colR2) {
                crashed = true;
                break;
              }
            }
            if (crashed) break;
          }
          if (crashed) {
            if (s.shield) {
              s.shield = false;
            } else {
              s.alive = false;
              for (let i = 0; i < s.body.length; i += 3) {
                foodsNext.push({ x: s.body[i].x, y: s.body[i].y, gold: true });
              }
            }
          }
        }

        // Maintain glowing orbs & power-ups (1 Shield max per match)
        while (foodsNext.length < 12) {
          foodsNext.push(randomWorldPoint(26));
        }

        if (powersNext.length < 2 && nextTick % 45 === 0) {
          const hasPortal = powersNext.some((p) => p.kind === 'portal');
          let kind: PowerKind;
          if (!hasPortal && Math.random() < 0.5) {
            kind = 'portal';
          } else if (!shieldSpawnedRef.current && Math.random() < 0.35) {
            kind = 'shield';
            shieldSpawnedRef.current = true;
          } else {
            kind = Math.random() < 0.5 ? 'portal' : 'magnet';
          }
          const pt = randomWorldPoint(55);
          powersNext.push({ x: pt.x, y: pt.y, kind });
        }

        // Win conditions
        const topScorer = [...movedSnakes].sort((a, b) => b.score - a.score)[0];
        const aliveSnakes = movedSnakes.filter((s) => s.alive);
        let phase: ArenaSnapshot['phase'] = 'playing';
        let winnerId: string | null = null;
        let winnerName: string | null = null;

        if (topScorer && topScorer.score >= WIN_SCORE) {
          phase = 'ended';
          winnerId = topScorer.id;
          winnerName = topScorer.name;
        } else if (aliveSnakes.length <= 1 && movedSnakes.length > 1) {
          phase = 'ended';
          winnerId = aliveSnakes[0]?.id || topScorer?.id || null;
          winnerName = aliveSnakes[0]?.name || topScorer?.name || 'Empate';
        } else if (aliveSnakes.length === 0) {
          phase = 'ended';
          winnerId = topScorer?.id || null;
          winnerName = topScorer?.name || 'Fin';
        }

        broadcastSnapshot({
          matchId: cur.matchId,
          phase,
          snakes: movedSnakes,
          foods: foodsNext.slice(0, 32),
          powers: powersNext,
          portalUntil: portalUntilNext,
          winnerId,
          winnerName,
          tick: nextTick,
        });

        if (phase === 'ended') stopLoop();
      }, TICK_MS);
    },
    [sortedPlayers, artistName, myId, broadcastSnapshot, stopLoop]
  );

  // Desktop 8-way Keyboard controls (Arrows + WASD, supports smooth diagonals!)
  useEffect(() => {
    const computeKeyAngle = () => {
      if (snapshotRef.current.phase !== 'playing') return;
      const keys = pressedKeysRef.current;
      let vx = 0;
      let vy = 0;
      if (keys.has('up')) vy -= 1;
      if (keys.has('down')) vy += 1;
      if (keys.has('left')) vx -= 1;
      if (keys.has('right')) vx += 1;
      if (vx !== 0 || vy !== 0) {
        sendAngle(Math.atan2(vy, vx));
      }
    };

    const mapKey = (key: string): string | null => {
      if (key === 'ArrowUp' || key === 'w' || key === 'W') return 'up';
      if (key === 'ArrowDown' || key === 's' || key === 'S') return 'down';
      if (key === 'ArrowLeft' || key === 'a' || key === 'A') return 'left';
      if (key === 'ArrowRight' || key === 'd' || key === 'D') return 'right';
      return null;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (snapshotRef.current.phase !== 'playing') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const dir = mapKey(e.key);
      if (!dir) return;
      e.preventDefault();
      pressedKeysRef.current.add(dir);
      computeKeyAngle();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const dir = mapKey(e.key);
      if (!dir) return;
      pressedKeysRef.current.delete(dir);
      computeKeyAngle();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [sendAngle]);

  // Crisp Canvas 2D renderer (open arena, glowing orbs, smooth 360° snakes with directional eyes)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = WORLD_W;
    canvas.height = WORLD_H;

    const wallsOpen = snapshot.portalUntil > nowMs || isAnySnakeCrossingWall(snapshot.snakes);

    // Deep arena backdrop
    ctx.fillStyle = '#08080c';
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // Subtle open-space star/dot matrix (feels fluid, not boxed-in)
    ctx.fillStyle = wallsOpen ? 'rgba(56, 189, 248, 0.16)' : 'rgba(168, 85, 247, 0.14)';
    for (let x = 28; x < WORLD_W; x += 40) {
      for (let y = 28; y < WORLD_H; y += 40) {
        ctx.fillRect(x, y, 1.5, 1.5);
      }
    }

    // Open-Walls Portal border glow
    if (wallsOpen) {
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 4;
      ctx.setLineDash([12, 8]);
      ctx.strokeRect(2, 2, WORLD_W - 4, WORLD_H - 4);
      ctx.restore();
    } else {
      ctx.strokeStyle = 'rgba(168, 85, 247, 0.25)';
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, WORLD_W - 2, WORLD_H - 2);
    }

    // Food orbs
    for (const f of snapshot.foods) {
      ctx.save();
      ctx.shadowColor = f.gold ? '#fbbf24' : '#c084fc';
      ctx.shadowBlur = 10;
      ctx.fillStyle = f.gold ? '#fbbf24' : '#e9d5ff';
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.gold ? 5.2 : 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Power-ups: 🌀 Open Walls, 🛡️ Shield, 🧲 Magnet
    for (const p of snapshot.powers) {
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '14px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.kind === 'portal' ? '🌀' : p.kind === 'shield' ? '🛡️' : '🧲', p.x, p.y + 1);
      ctx.restore();
    }

    // Smooth 360° Snakes + Eyes + Shield/Magnet aura + Artist Names
    for (const s of snapshot.snakes) {
      if (!s.alive) continue;
      const head = s.body[0];

      if (head && s.magnetUntil > nowMs) {
        ctx.save();
        ctx.strokeStyle = 'rgba(192, 132, 252, 0.5)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.arc(head.x, head.y, MAGNET_RADIUS * 0.72, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Draw body from tail to head
      for (let i = s.body.length - 1; i >= 0; i--) {
        const seg = s.body[i];
        const isHead = i === 0;
        const taper = isHead ? HEAD_RADIUS : Math.max(3.8, SEG_RADIUS - (i / s.body.length) * 1.8);
        ctx.save();
        ctx.fillStyle = s.color;
        ctx.globalAlpha = isHead ? 1 : Math.max(0.5, 0.94 - (i / s.body.length) * 0.35);
        if (isHead) {
          ctx.shadowColor = s.color;
          ctx.shadowBlur = 14;
        }
        ctx.beginPath();
        ctx.arc(seg.x, seg.y, taper, 0, Math.PI * 2);
        ctx.fill();
        if (isHead && s.shield) {
          ctx.strokeStyle = '#34d399';
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }
        ctx.restore();
      }

      // Cute directional eyes on head
      if (head) {
        const perpX = -Math.sin(s.angle) * 3.1;
        const perpY = Math.cos(s.angle) * 3.1;
        const fwdX = Math.cos(s.angle) * 3.0;
        const fwdY = Math.sin(s.angle) * 3.0;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(head.x + fwdX + perpX, head.y + fwdY + perpY, 1.9, 0, Math.PI * 2);
        ctx.arc(head.x + fwdX - perpX, head.y + fwdY - perpY, 1.9, 0, Math.PI * 2);
        ctx.fill();

        ctx.font = 'bold 10px monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(s.name, head.x, Math.max(12, head.y - 12));
      }
    }
  }, [snapshot, nowMs]);

  // Direct Canvas Touch / Mouse steering (finger or cursor anywhere on the map!)
  const handleCanvasTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (t) steerTowardCanvasClientPoint(t.clientX, t.clientY);
  };

  const handleCanvasTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (t) steerTowardCanvasClientPoint(t.clientX, t.clientY);
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (snapshotRef.current.phase !== 'playing') return;
    steerTowardCanvasClientPoint(e.clientX, e.clientY);
  };

  // Wide Mobile Floating-Origin Steering Trackpad (native touch events — zero iOS drop!)
  const handlePadTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    const el = padRef.current;
    if (!t || !el) return;
    const rect = el.getBoundingClientRect();
    const localX = t.clientX - rect.left;
    const localY = t.clientY - rect.top;
    padOriginRef.current = { x: t.clientX, y: t.clientY, localX, localY };
    setPadVisual({ active: true, ox: localX, oy: localY, dx: 0, dy: 0 });
  };

  const handlePadTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    const origin = padOriginRef.current;
    if (!t || !origin) return;
    const rawDx = t.clientX - origin.x;
    const rawDy = t.clientY - origin.y;
    const dist = Math.hypot(rawDx, rawDy);
    const maxR = 38;
    const angle = Math.atan2(rawDy, rawDx);
    const clamped = Math.min(dist, maxR);
    if (dist >= 6) {
      sendAngle(angle);
    }
    setPadVisual({
      active: true,
      ox: origin.localX,
      oy: origin.localY,
      dx: clamped * Math.cos(angle),
      dy: clamped * Math.sin(angle),
    });
  };

  const handlePadTouchEnd = () => {
    padOriginRef.current = null;
    setPadVisual({ active: false, ox: 0, oy: 0, dx: 0, dy: 0 });
  };

  const leaderboard = [...snapshot.snakes].sort((a, b) => b.score - a.score);
  const mySnake = snapshot.snakes.find((s) => s.id === myId);
  const portalSecs = snapshot.portalUntil > nowMs ? Math.ceil((snapshot.portalUntil - nowMs) / 1000) : 0;
  const heldOpenByTail = portalSecs === 0 && isAnySnakeCrossingWall(snapshot.snakes);
  const wallsVisiblyOpen = portalSecs > 0 || heldOpenByTail;
  const magnetSecs = mySnake && mySnake.magnetUntil > nowMs ? Math.ceil((mySnake.magnetUntil - nowMs) / 1000) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-2 pt-3 sm:p-4 bg-black/85 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="RG Snake Arena"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-3xl bg-[#0e0d14] border border-[#a855f7]/35 shadow-[0_24px_80px_rgba(0,0,0,0.9)] p-3.5 sm:p-5 text-white space-y-2.5 sm:space-y-3 max-h-[96dvh] overflow-y-auto"
      >
        {/* Top Bar: Game Title + Room vs Global Pool Switcher */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Gamepad2 className="w-4 h-4 text-[#fbbf24]" />
            <span className="text-xs font-mono font-extrabold uppercase tracking-[0.18em]">
              RG SNAKE
            </span>
            <span className="text-[10px] font-mono text-zinc-500">
              Meta {WIN_SCORE}
            </span>
            {wallsVisiblyOpen && (
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/50 text-sky-300">
                {portalSecs > 0 ? `🌀 ${portalSecs}s` : '🌀 Abierta'}
              </span>
            )}
            {magnetSecs > 0 && (
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-[#a855f7]/25 border border-[#c084fc]/50 text-[#e9d5ff]">
                🧲 {magnetSecs}s
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <div className="inline-flex p-0.5 rounded-full bg-white/[0.05] border border-white/[0.08] text-[10px] font-mono">
              <button
                type="button"
                onClick={() => setPool('room')}
                className={`px-2.5 py-1 rounded-full inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  pool === 'room' ? 'bg-[#a855f7] text-white font-bold' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Users className="w-3 h-3" />
                <span>Mi Sala</span>
              </button>
              <button
                type="button"
                onClick={() => setPool('global')}
                className={`px-2.5 py-1 rounded-full inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  pool === 'global' ? 'bg-[#a855f7] text-white font-bold' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Globe className="w-3 h-3" />
                <span>La Plaza</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar juego"
              className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Ready Players / Live Scoreboard Strip */}
        <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] font-mono">
          {snapshot.phase === 'lobby' ? (
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-zinc-500">Listos ({readyPlayers.length}/{MAX_PLAYERS}):</span>
              {sortedPlayers.map((p, idx) => (
                <span
                  key={p.userId}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.05] border border-white/10 text-white"
                >
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: SNAKE_COLORS[idx % SNAKE_COLORS.length] }}
                  />
                  <span>{p.name}</span>
                </span>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2 flex-wrap">
              {leaderboard.slice(0, 6).map((s) => (
                <span
                  key={s.id}
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] ${
                    s.alive
                      ? 'bg-white/[0.04] border-white/10 text-white'
                      : 'bg-black/40 border-white/5 text-zinc-600 line-through'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: s.color }} />
                  <span>{s.name}</span>
                  <strong className="text-[#fbbf24]">{s.score}</strong>
                </span>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2 text-[10px] text-zinc-500">
            <span>🌀 Paredes (10s)</span>
            <span className="inline-flex items-center gap-0.5">
              <Shield className="w-3 h-3 text-emerald-400" />1×
            </span>
            <span>🧲 Imán (5s)</span>
          </div>
        </div>

        {/* Open 360° Arena Stage — Touch/Drag or Mouse anywhere to steer */}
        <div
          onTouchStart={handleCanvasTouchStart}
          onTouchMove={handleCanvasTouchMove}
          onMouseMove={handleCanvasMouseMove}
          className={`relative rounded-2xl overflow-hidden border bg-[#08080c] touch-none select-none cursor-crosshair transition-colors ${
            wallsVisiblyOpen
              ? 'border-sky-400/70 shadow-[0_0_20px_rgba(56,189,248,0.25)]'
              : 'border-white/10'
          }`}
        >
          <canvas ref={canvasRef} className="w-full h-auto block" />

          {/* Lobby Overlay */}
          {snapshot.phase === 'lobby' && (
            <div className="absolute inset-0 bg-black/65 backdrop-blur-[2px] flex flex-col items-center justify-center gap-3 p-4 text-center">
              <div className="text-xs font-mono text-zinc-300">
                {pool === 'room'
                  ? 'Prioridad: tu sala (hasta 6) · Movimiento libre 360°'
                  : 'La Plaza: jugadores de todas las salas · Libre 360°'}
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {isHost ? (
                  <>
                    <button
                      type="button"
                      onClick={() => startMatch(readyPlayers.length < 2)}
                      className="px-5 py-2.5 rounded-full bg-gradient-to-r from-[#a855f7] to-[#7c3aed] hover:from-[#c084fc] hover:to-[#a855f7] text-white text-xs font-mono font-extrabold uppercase tracking-wider inline-flex items-center gap-1.5 shadow-lg cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>
                        {readyPlayers.length >= 2
                          ? `Iniciar (${readyPlayers.length})`
                          : 'Jugar ya (con Bots)'}
                      </span>
                    </button>
                    {pool === 'room' && readyPlayers.length < 2 && (
                      <button
                        type="button"
                        onClick={() => setPool('global')}
                        className="px-4 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-xs font-mono text-white inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Globe className="w-3.5 h-3.5 text-[#fbbf24]" />
                        <span>Buscar en La Plaza</span>
                      </button>
                    )}
                  </>
                ) : (
                  <span className="text-xs font-mono text-[#c084fc] animate-pulse">
                    Esperando que {sortedPlayers[0]?.name || 'el Host'} inicie...
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Winner Overlay */}
          {snapshot.phase === 'ended' && (
            <div className="absolute inset-0 bg-black/75 backdrop-blur-xs flex flex-col items-center justify-center gap-3 p-4 text-center">
              <Crown className="w-8 h-8 text-[#fbbf24]" />
              <div className="text-lg font-extrabold text-white">
                Ganó {snapshot.winnerName}
              </div>
              {mySnake && (
                isGuest ? (
                  <Link
                    href="/login?mode=signup&redirect=%2Frooms"
                    className="text-xs font-mono text-[#c084fc] hover:text-white underline underline-offset-4"
                  >
                    Crea cuenta gratis para guardar tus {mySnake.score} pts y trofeos 🏆 →
                  </Link>
                ) : (
                  <div className="text-xs font-mono text-zinc-400">
                    +{mySnake.score} pts{snapshot.winnerId === myId ? ' · 🏆 +1 trofeo' : ''} guardados en tu cuenta
                  </div>
                )
              )}
              {isHost && (
                <button
                  type="button"
                  onClick={() => startMatch(readyPlayers.length < 2)}
                  className="px-5 py-2.5 rounded-full bg-gradient-to-r from-[#a855f7] to-[#7c3aed] text-white text-xs font-mono font-extrabold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Revancha</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Mobile Wide Floating-Origin Steering Pad (thumb never blocks the map!) */}
        <div className="sm:hidden pt-1 select-none">
          <div
            ref={padRef}
            onTouchStart={handlePadTouchStart}
            onTouchMove={handlePadTouchMove}
            onTouchEnd={handlePadTouchEnd}
            onTouchCancel={handlePadTouchEnd}
            className="relative w-full h-32 rounded-2xl bg-gradient-to-b from-[#171324] to-[#0d0c13] border border-[#a855f7]/35 shadow-[inset_0_0_28px_rgba(168,85,247,0.14)] touch-none overflow-hidden flex items-center justify-center"
          >
            {!padVisual.active && (
              <div className="text-center pointer-events-none space-y-0.5 px-4">
                <div className="text-xs font-mono font-bold text-[#e9d5ff]">
                  Desliza tu dedo aquí o sobre el mapa
                </div>
                <div className="text-[10px] font-mono text-zinc-500">
                  Movimiento libre 360° en cualquier dirección
                </div>
              </div>
            )}

            {padVisual.active && (
              <>
                <div
                  style={{
                    left: padVisual.ox - 44,
                    top: padVisual.oy - 44,
                  }}
                  className="absolute w-[88px] h-[88px] rounded-full border-2 border-[#a855f7]/55 bg-[#a855f7]/10 pointer-events-none"
                />
                <div
                  style={{
                    left: padVisual.ox + padVisual.dx - 20,
                    top: padVisual.oy + padVisual.dy - 20,
                  }}
                  className="absolute w-10 h-10 rounded-full bg-gradient-to-br from-[#a855f7] to-[#7c3aed] border-2 border-white/60 shadow-[0_0_20px_rgba(168,85,247,0.8)] pointer-events-none"
                />
              </>
            )}
          </div>
        </div>

        <div className="hidden sm:block text-center text-[10px] font-mono text-zinc-500">
          Mueve el mouse sobre el mapa o usa Flechas / WASD (360° libre)
        </div>
      </div>
    </div>
  );
}
