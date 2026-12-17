"use client";

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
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

type Dir = 'U' | 'D' | 'L' | 'R';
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
  dir: Dir;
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

const GRID_W = 34;
const GRID_H = 22;
const MAX_PLAYERS = 6;
const WIN_SCORE = 30;
const TICK_MS = 92; // Snappy arcade pace (~11 ticks/sec)
const PORTAL_DURATION_MS = 10_000; // 10 seconds of open walls (+ stays open until crossing tail exits)
const MAGNET_DURATION_MS = 5000; // 5 seconds of food magnet

function isAnySnakeCrossingWall(snakes: SnakeState[]): boolean {
  for (const s of snakes) {
    if (!s.alive) continue;
    for (let i = 0; i < s.body.length - 1; i++) {
      if (
        Math.abs(s.body[i].x - s.body[i + 1].x) > 1 ||
        Math.abs(s.body[i].y - s.body[i + 1].y) > 1
      ) {
        return true;
      }
    }
  }
  return false;
}

const SNAKE_COLORS = [
  '#a855f7', // RG Purple
  '#fbbf24', // RG Gold
  '#34d399', // Emerald
  '#38bdf8', // Sky Cyan
  '#f472b6', // Pink
  '#fb923c', // Orange
] as const;

const OPPOSITE: Record<Dir, Dir> = { U: 'D', D: 'U', L: 'R', R: 'L' };

function randInt(max: number): number {
  return Math.floor(Math.random() * max);
}

function randomFreeCell(occupied: Set<string>): Point {
  for (let i = 0; i < 80; i++) {
    const x = 1 + randInt(GRID_W - 2);
    const y = 1 + randInt(GRID_H - 2);
    if (!occupied.has(`${x},${y}`)) return { x, y };
  }
  return { x: randInt(GRID_W), y: randInt(GRID_H) };
}

function createInitialSnakes(players: PresencePlayer[], withBots: boolean): SnakeState[] {
  const spawns: Array<{ x: number; y: number; dir: Dir }> = [
    { x: 6, y: 6, dir: 'R' },
    { x: GRID_W - 7, y: GRID_H - 7, dir: 'L' },
    { x: GRID_W - 7, y: 6, dir: 'L' },
    { x: 6, y: GRID_H - 7, dir: 'R' },
    { x: Math.floor(GRID_W / 2), y: 4, dir: 'D' },
    { x: Math.floor(GRID_W / 2), y: GRID_H - 5, dir: 'U' },
  ];

  const list = players.slice(0, MAX_PLAYERS);
  const snakes: SnakeState[] = list.map((p, idx) => {
    const sp = spawns[idx % spawns.length];
    const dx = sp.dir === 'R' ? -1 : sp.dir === 'L' ? 1 : 0;
    const dy = sp.dir === 'D' ? -1 : sp.dir === 'U' ? 1 : 0;
    return {
      id: p.userId,
      name: p.name.slice(0, 14),
      color: SNAKE_COLORS[idx % SNAKE_COLORS.length],
      body: [
        { x: sp.x, y: sp.y },
        { x: sp.x + dx, y: sp.y + dy },
        { x: sp.x + dx * 2, y: sp.y + dy * 2 },
      ],
      dir: sp.dir,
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
      const dx = sp.dir === 'R' ? -1 : sp.dir === 'L' ? 1 : 0;
      const dy = sp.dir === 'D' ? -1 : sp.dir === 'U' ? 1 : 0;
      snakes.push({
        id: `bot-${bIdx}`,
        name: botNames[bIdx % botNames.length],
        color: SNAKE_COLORS[idx % SNAKE_COLORS.length],
        body: [
          { x: sp.x, y: sp.y },
          { x: sp.x + dx, y: sp.y + dy },
          { x: sp.x + dx * 2, y: sp.y + dy * 2 },
        ],
        dir: sp.dir,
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

function stepBotDirection(
  snake: SnakeState,
  foods: FoodItem[],
  blocked: Set<string>,
  wallsOpen: boolean
): Dir {
  const head = snake.body[0];
  const candidates: Dir[] = (['U', 'D', 'L', 'R'] as const).filter(
    (d) => d !== OPPOSITE[snake.dir]
  );

  let target: Point = { x: Math.floor(GRID_W / 2), y: Math.floor(GRID_H / 2) };
  let bestDist = Infinity;
  for (const f of foods) {
    const dist = Math.abs(f.x - head.x) + Math.abs(f.y - head.y);
    if (dist < bestDist) {
      bestDist = dist;
      target = f;
    }
  }

  let bestDir = snake.dir;
  let bestScore = -Infinity;
  for (const d of candidates) {
    let nx = head.x + (d === 'R' ? 1 : d === 'L' ? -1 : 0);
    let ny = head.y + (d === 'D' ? 1 : d === 'U' ? -1 : 0);
    let out = false;
    if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) {
      if (wallsOpen) {
        nx = (nx + GRID_W) % GRID_W;
        ny = (ny + GRID_H) % GRID_H;
      } else {
        out = true;
      }
    }
    const hit = blocked.has(`${nx},${ny}`);
    const dist = Math.abs(target.x - nx) + Math.abs(target.y - ny);
    const score = (out || hit ? -1000 : 0) - dist + Math.random() * 0.4;
    if (score > bestScore) {
      bestScore = score;
      bestDir = d;
    }
  }
  return bestDir;
}

/**
 * Isolated RG Snake Mini-Game (Nokia 5190 × mini Slither.io).
 * - Powers: 🌀 Open Walls (6s for everyone, always available), 🛡️ Shield (max 1 per match), 🧲 Magnet (5s).
 * - Records points & trophy wins into unified account stats (`rg_room_user_stats`) once per finished round.
 * - Priority 1: Room players (max 6) -> Priority 2: Global La Plaza pool (`rg-snake-global`).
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

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const snapshotRef = useRef<ArenaSnapshot>(snapshot);
  const dirQueueMapRef = useRef<Map<string, Dir[]>>(new Map());
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const tickTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const shieldSpawnedRef = useRef<boolean>(false);
  const recordedMatchIdRef = useRef<string>('');
  const joystickRef = useRef<HTMLDivElement | null>(null);
  const joystickActiveRef = useRef<boolean>(false);
  const lastJoyDirRef = useRef<Dir | null>(null);
  const [joyKnob, setJoyKnob] = useState<{ x: number; y: number; dir: Dir | null }>({
    x: 0,
    y: 0,
    dir: null,
  });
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

  // Deterministic host election: lowest userId among ready players in the active pool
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
      .on('broadcast', { event: 'snake_dir' }, ({ payload }) => {
        const p = payload as { userId?: string; dir?: Dir };
        if (p?.userId && p?.dir) {
          const q = dirQueueMapRef.current.get(p.userId) || [];
          if (q[q.length - 1] !== p.dir) {
            dirQueueMapRef.current.set(p.userId, [...q.slice(-1), p.dir]);
          }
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

  const sendDirection = useCallback(
    (dir: Dir) => {
      const q = dirQueueMapRef.current.get(myId) || [];
      if (q[q.length - 1] !== dir) {
        dirQueueMapRef.current.set(myId, [...q.slice(-1), dir]);
      }
      void channelRef.current?.send({
        type: 'broadcast',
        event: 'snake_dir',
        payload: { userId: myId, dir },
      });
    },
    [myId]
  );

  // Authoritative simulation tick (runs only on the elected Host)
  const startMatch = useCallback(
    (includeBots: boolean) => {
      stopLoop();
      dirQueueMapRef.current.clear();
      shieldSpawnedRef.current = false;

      const participants =
        sortedPlayers.length > 0
          ? sortedPlayers
          : [{ userId: myId, name: artistName || 'Artista', joinedAt: Date.now() }];

      const snakes = createInitialSnakes(participants, includeBots);
      const occupied = new Set<string>();
      for (const s of snakes) {
        for (const seg of s.body) occupied.add(`${seg.x},${seg.y}`);
      }

      const foods: FoodItem[] = [];
      for (let i = 0; i < 8; i++) {
        const pt = randomFreeCell(occupied);
        occupied.add(`${pt.x},${pt.y}`);
        foods.push(pt);
      }

      // Always spawn an initial Portal (open walls) power-up early so players experience it
      const firstPortal = randomFreeCell(occupied);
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
        // Walls stay open for 10s AND remain held open until any crossing snake's tail fully exits!
        const wallsOpen = portalUntilNext > now || isAnySnakeCrossingWall(cur.snakes);

        const bodySet = new Set<string>();
        for (const s of cur.snakes) {
          if (!s.alive) continue;
          for (const seg of s.body) bodySet.add(`${seg.x},${seg.y}`);
        }

        const movedSnakes: SnakeState[] = cur.snakes.map((snake) => {
          if (!snake.alive) return snake;

          let nextDir = snake.dir;
          if (snake.isBot) {
            nextDir = stepBotDirection(snake, foodsNext, bodySet, wallsOpen);
          } else {
            const q = dirQueueMapRef.current.get(snake.id);
            if (q && q.length > 0) {
              while (q.length > 0) {
                const req = q.shift()!;
                if (req !== OPPOSITE[snake.dir] && req !== snake.dir) {
                  nextDir = req;
                  break;
                }
              }
            }
          }

          let body = [...snake.body];
          let alive = true;
          let shield = snake.shield;
          let score = snake.score;
          let magnetUntil = snake.magnetUntil;

          const head = body[0];
          let nx = head.x + (nextDir === 'R' ? 1 : nextDir === 'L' ? -1 : 0);
          let ny = head.y + (nextDir === 'D' ? 1 : nextDir === 'U' ? -1 : 0);

          if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) {
            if (wallsOpen) {
              // Open Walls Portal active: wrap seamlessly to opposite edge!
              nx = (nx + GRID_W) % GRID_W;
              ny = (ny + GRID_H) % GRID_H;
            } else if (shield) {
              shield = false;
              nx = (nx + GRID_W) % GRID_W;
              ny = (ny + GRID_H) % GRID_H;
            } else {
              alive = false;
            }
          }

          if (alive) {
            // Magnet (5s): attracts nearby food dots within radius 2
            if (magnetUntil > now) {
              for (let fi = foodsNext.length - 1; fi >= 0; fi--) {
                const f = foodsNext[fi];
                if (Math.abs(f.x - nx) <= 2 && Math.abs(f.y - ny) <= 2) {
                  score += f.gold ? 2 : 1;
                  foodsNext.splice(fi, 1);
                }
              }
            }

            // Eat food at head
            let ate = false;
            const foodIdx = foodsNext.findIndex((f) => f.x === nx && f.y === ny);
            if (foodIdx !== -1) {
              const eaten = foodsNext[foodIdx];
              score += eaten.gold ? 2 : 1;
              foodsNext.splice(foodIdx, 1);
              ate = true;
            }

            // Pick up power-up
            const powIdx = powersNext.findIndex((p) => p.x === nx && p.y === ny);
            if (powIdx !== -1) {
              const p = powersNext[powIdx];
              powersNext.splice(powIdx, 1);
              if (p.kind === 'portal') portalUntilNext = now + PORTAL_DURATION_MS;
              if (p.kind === 'shield') shield = true;
              if (p.kind === 'magnet') magnetUntil = now + MAGNET_DURATION_MS;
            }

            body = [{ x: nx, y: ny }, ...body];
            if (!ate && body.length > Math.min(28, 3 + score)) {
              body.pop();
            }
          }

          return {
            ...snake,
            dir: nextDir,
            body,
            alive,
            shield,
            score,
            magnetUntil,
          };
        });

        // Body-to-body collisions (Slither.io golden drop-on-death)
        for (const s of movedSnakes) {
          if (!s.alive) continue;
          const head = s.body[0];
          let crashed = false;
          for (const other of movedSnakes) {
            if (!other.alive) continue;
            const startIdx = other.id === s.id ? 1 : 0;
            for (let i = startIdx; i < other.body.length; i++) {
              if (other.body[i].x === head.x && other.body[i].y === head.y) {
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
              for (let i = 0; i < s.body.length; i += 2) {
                foodsNext.push({ x: s.body[i].x, y: s.body[i].y, gold: true });
              }
            }
          }
        }

        // Maintain food dots & power-up spawns (max 1 Shield per match; Portal & Magnet recur)
        const occ = new Set<string>();
        for (const s of movedSnakes) {
          if (!s.alive) continue;
          for (const seg of s.body) occ.add(`${seg.x},${seg.y}`);
        }
        while (foodsNext.length < 8) {
          const pt = randomFreeCell(occ);
          occ.add(`${pt.x},${pt.y}`);
          foodsNext.push(pt);
        }

        if (powersNext.length < 2 && nextTick % 24 === 0) {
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
          const pt = randomFreeCell(occ);
          powersNext.push({ x: pt.x, y: pt.y, kind });
        }

        // Check win conditions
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
          foods: foodsNext.slice(0, 24),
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

  // Keyboard controls (Arrows + WASD)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (snapshotRef.current.phase !== 'playing') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        sendDirection('U');
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        sendDirection('D');
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        sendDirection('L');
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        sendDirection('R');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sendDirection]);

  // Crisp 60fps Canvas 2D renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cell = 16;
    canvas.width = GRID_W * cell;
    canvas.height = GRID_H * cell;

    const wallsOpen = snapshot.portalUntil > nowMs || isAnySnakeCrossingWall(snapshot.snakes);

    ctx.fillStyle = '#09090d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = wallsOpen ? 'rgba(56, 189, 248, 0.14)' : 'rgba(168, 85, 247, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= GRID_W; x++) {
      ctx.beginPath();
      ctx.moveTo(x * cell, 0);
      ctx.lineTo(x * cell, canvas.height);
      ctx.stroke();
    }
    for (let y = 0; y <= GRID_H; y++) {
      ctx.beginPath();
      ctx.moveTo(0, y * cell);
      ctx.lineTo(canvas.width, y * cell);
      ctx.stroke();
    }

    // Visual Open-Walls Portal border glow
    if (wallsOpen) {
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 4;
      ctx.setLineDash([10, 8]);
      ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);
      ctx.restore();
    }

    // Food dots
    for (const f of snapshot.foods) {
      const cx = f.x * cell + cell / 2;
      const cy = f.y * cell + cell / 2;
      ctx.save();
      ctx.shadowColor = f.gold ? '#fbbf24' : '#c084fc';
      ctx.shadowBlur = 10;
      ctx.fillStyle = f.gold ? '#fbbf24' : '#e9d5ff';
      ctx.beginPath();
      ctx.arc(cx, cy, f.gold ? 4.8 : 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Power-ups: 🌀 Portal (open walls), 🛡️ Shield (1 per match), 🧲 Magnet (5s)
    for (const p of snapshot.powers) {
      const cx = p.x * cell + cell / 2;
      const cy = p.y * cell + cell / 2;
      ctx.font = '13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.kind === 'portal' ? '🌀' : p.kind === 'shield' ? '🛡️' : '🧲', cx, cy);
    }

    // Snakes + Artist Name Labels + Magnet/Shield aura
    for (const s of snapshot.snakes) {
      if (!s.alive) continue;
      const head = s.body[0];

      // Subtle Magnet pull aura around head when active
      if (head && s.magnetUntil > nowMs) {
        ctx.save();
        ctx.strokeStyle = 'rgba(192, 132, 252, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(head.x * cell + cell / 2, head.y * cell + cell / 2, cell * 2.2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      for (let i = s.body.length - 1; i >= 0; i--) {
        const seg = s.body[i];
        const cx = seg.x * cell + cell / 2;
        const cy = seg.y * cell + cell / 2;
        const isHead = i === 0;
        ctx.save();
        ctx.fillStyle = s.color;
        ctx.globalAlpha = isHead ? 1 : Math.max(0.42, 0.92 - i * 0.02);
        if (isHead) {
          ctx.shadowColor = s.color;
          ctx.shadowBlur = 12;
        }
        ctx.beginPath();
        ctx.arc(cx, cy, isHead ? 6.5 : 5.2, 0, Math.PI * 2);
        ctx.fill();
        if (isHead && s.shield) {
          ctx.strokeStyle = '#34d399';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.restore();
      }

      if (head) {
        ctx.font = 'bold 10px monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(s.name, head.x * cell + cell / 2, Math.max(10, head.y * cell - 4));
      }
    }
  }, [snapshot, nowMs]);

  const handleTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const start = touchStartRef.current;
    const t = e.changedTouches[0];
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 16 && Math.abs(dy) < 16) return;
    if (Math.abs(dx) > Math.abs(dy)) {
      sendDirection(dx > 0 ? 'R' : 'L');
    } else {
      sendDirection(dy > 0 ? 'D' : 'U');
    }
  };

  const updateJoystickFromPointer = (clientX: number, clientY: number) => {
    const el = joystickRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const maxRadius = rect.width * 0.36;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(dist, maxRadius);
    const angle = Math.atan2(dy, dx);
    const kx = clampedDist * Math.cos(angle);
    const ky = clampedDist * Math.sin(angle);

    let dir: Dir | null = null;
    if (dist >= 14) {
      if (Math.abs(dx) > Math.abs(dy)) {
        dir = dx > 0 ? 'R' : 'L';
      } else {
        dir = dy > 0 ? 'D' : 'U';
      }
      if (dir !== lastJoyDirRef.current) {
        lastJoyDirRef.current = dir;
        sendDirection(dir);
      }
    }
    setJoyKnob({ x: kx, y: ky, dir });
  };

  const handleJoyPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    joystickActiveRef.current = true;
    lastJoyDirRef.current = null;
    updateJoystickFromPointer(e.clientX, e.clientY);
  };

  const handleJoyPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!joystickActiveRef.current) return;
    e.preventDefault();
    updateJoystickFromPointer(e.clientX, e.clientY);
  };

  const handleJoyPointerEnd = () => {
    joystickActiveRef.current = false;
    lastJoyDirRef.current = null;
    setJoyKnob({ x: 0, y: 0, dir: null });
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
            <span className="inline-flex items-center gap-0.5"><Shield className="w-3 h-3 text-emerald-400" />1×</span>
            <span>🧲 Imán (5s)</span>
          </div>
        </div>

        {/* Arena Canvas Stage */}
        <div
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className={`relative rounded-2xl overflow-hidden border bg-[#09090d] touch-none transition-colors ${
            wallsVisiblyOpen ? 'border-sky-400/70 shadow-[0_0_20px_rgba(56,189,248,0.25)]' : 'border-white/10'
          }`}
        >
          <canvas ref={canvasRef} className="w-full h-auto block" />

          {/* Lobby Overlay */}
          {snapshot.phase === 'lobby' && (
            <div className="absolute inset-0 bg-black/65 backdrop-blur-[2px] flex flex-col items-center justify-center gap-3 p-4 text-center">
              <div className="text-xs font-mono text-zinc-300">
                {pool === 'room'
                  ? 'Prioridad: tu sala (hasta 6)'
                  : 'La Plaza: jugadores de todas las salas'}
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

        {/* Mobile Smooth Virtual Joystick (Palanca analógica táctil) */}
        <div className="flex sm:hidden flex-col items-center justify-center pt-2 pb-1 select-none">
          <div
            ref={joystickRef}
            onPointerDown={handleJoyPointerDown}
            onPointerMove={handleJoyPointerMove}
            onPointerUp={handleJoyPointerEnd}
            onPointerCancel={handleJoyPointerEnd}
            className="relative w-40 h-40 rounded-full bg-white/[0.04] border-2 border-[#a855f7]/40 shadow-[inset_0_0_32px_rgba(168,85,247,0.18)] flex items-center justify-center touch-none cursor-grab active:cursor-grabbing"
          >
            {/* Subtle 4-way directional guides */}
            <ChevronUp
              className={`absolute top-2.5 w-5 h-5 transition-colors ${
                joyKnob.dir === 'U' ? 'text-[#fbbf24]' : 'text-zinc-600'
              }`}
            />
            <ChevronDown
              className={`absolute bottom-2.5 w-5 h-5 transition-colors ${
                joyKnob.dir === 'D' ? 'text-[#fbbf24]' : 'text-zinc-600'
              }`}
            />
            <ChevronLeft
              className={`absolute left-2.5 w-5 h-5 transition-colors ${
                joyKnob.dir === 'L' ? 'text-[#fbbf24]' : 'text-zinc-600'
              }`}
            />
            <ChevronRight
              className={`absolute right-2.5 w-5 h-5 transition-colors ${
                joyKnob.dir === 'R' ? 'text-[#fbbf24]' : 'text-zinc-600'
              }`}
            />

            {/* Responsive Thumbstick Knob */}
            <div
              style={{
                transform: `translate3d(${joyKnob.x}px, ${joyKnob.y}px, 0)`,
              }}
              className="w-16 h-16 rounded-full bg-gradient-to-br from-[#a855f7] to-[#7c3aed] border-2 border-white/35 shadow-[0_0_24px_rgba(168,85,247,0.65)] pointer-events-none transition-transform duration-75"
            />
          </div>
          <span className="mt-1.5 text-[10px] font-mono text-zinc-500">
            Mueve la palanca sin soltar
          </span>
        </div>

        <div className="hidden sm:block text-center text-[10px] font-mono text-zinc-500">
          Flechas o WASD · En móvil desliza o usa las flechas
        </div>
      </div>
    </div>
  );
}
