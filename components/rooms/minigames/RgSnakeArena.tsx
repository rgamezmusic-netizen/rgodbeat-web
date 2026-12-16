"use client";

import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  Zap,
} from 'lucide-react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';

interface RgSnakeArenaProps {
  roomId: string;
  currentUserId: string;
  artistName: string;
  onClose: () => void;
}

type Dir = 'U' | 'D' | 'L' | 'R';
type PowerKind = 'turbo' | 'shield' | 'magnet';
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
  turboUntil: number;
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
  phase: 'lobby' | 'playing' | 'ended';
  snakes: SnakeState[];
  foods: FoodItem[];
  powers: PowerItem[];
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
const TICK_MS = 115;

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
      turboUntil: 0,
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
        turboUntil: 0,
        magnetUntil: 0,
      });
      bIdx++;
    }
  }

  return snakes;
}

function stepBotDirection(snake: SnakeState, foods: FoodItem[], blocked: Set<string>): Dir {
  const head = snake.body[0];
  const candidates: Dir[] = (['U', 'D', 'L', 'R'] as const).filter(
    (d) => d !== OPPOSITE[snake.dir]
  );

  // Nearest food target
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
    const nx = head.x + (d === 'R' ? 1 : d === 'L' ? -1 : 0);
    const ny = head.y + (d === 'D' ? 1 : d === 'U' ? -1 : 0);
    const out = nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H;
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
 * - Priority 1: Players ready in your current Room (up to 6).
 * - Priority 2: 1-tap switch to Global La Plaza pool (`rg-snake-global`) to match with other rooms.
 * - Zero database tables, zero npm deps, zero API routes — 100% removable cleanly.
 */
export function RgSnakeArena({
  roomId,
  currentUserId,
  artistName,
  onClose,
}: RgSnakeArenaProps) {
  const [pool, setPool] = useState<MatchPool>('room');
  const [readyPlayers, setReadyPlayers] = useState<PresencePlayer[]>([]);
  const [snapshot, setSnapshot] = useState<ArenaSnapshot>({
    phase: 'lobby',
    snakes: [],
    foods: [],
    powers: [],
    winnerName: null,
    tick: 0,
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const snapshotRef = useRef<ArenaSnapshot>(snapshot);
  const inputMapRef = useRef<Map<string, Dir>>(new Map());
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const tickTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [myId] = useState<string>(
    () => currentUserId || `guest-${Math.random().toString(36).slice(2, 8)}`
  );

  useEffect(() => {
    snapshotRef.current = snapshot;
  }, [snapshot]);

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
          inputMapRef.current.set(p.userId, p.dir);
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
      inputMapRef.current.set(myId, dir);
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
      inputMapRef.current.clear();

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

      const initial: ArenaSnapshot = {
        phase: 'playing',
        snakes,
        foods,
        powers: [],
        winnerName: null,
        tick: 0,
      };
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

        // Build occupancy map of all living bodies for bot AI & collisions
        const bodySet = new Set<string>();
        for (const s of cur.snakes) {
          if (!s.alive) continue;
          for (const seg of s.body) bodySet.add(`${seg.x},${seg.y}`);
        }

        const movedSnakes: SnakeState[] = cur.snakes.map((snake) => {
          if (!snake.alive) return snake;

          let nextDir = snake.dir;
          if (snake.isBot) {
            nextDir = stepBotDirection(snake, foodsNext, bodySet);
          } else {
            const req = inputMapRef.current.get(snake.id);
            if (req && req !== OPPOSITE[snake.dir]) {
              nextDir = req;
            }
          }

          const steps = snake.turboUntil > now && nextTick % 2 === 0 ? 2 : 1;
          let body = [...snake.body];
          let alive = true;
          let shield = snake.shield;
          let score = snake.score;
          let turboUntil = snake.turboUntil;
          let magnetUntil = snake.magnetUntil;

          for (let st = 0; st < steps; st++) {
            const head = body[0];
            let nx = head.x + (nextDir === 'R' ? 1 : nextDir === 'L' ? -1 : 0);
            let ny = head.y + (nextDir === 'D' ? 1 : nextDir === 'U' ? -1 : 0);

            // Wrap walls gently like classic Nokia 5190 II if shielded, else wall crash
            if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) {
              if (shield) {
                shield = false;
                nx = (nx + GRID_W) % GRID_W;
                ny = (ny + GRID_H) % GRID_H;
              } else {
                alive = false;
                break;
              }
            }

            // Magnet pulls adjacent food within radius 2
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
              if (p.kind === 'shield') shield = true;
              if (p.kind === 'turbo') turboUntil = now + 4000;
              if (p.kind === 'magnet') magnetUntil = now + 5000;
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
            turboUntil,
            magnetUntil,
          };
        });

        // Body-to-body collisions (Slither.io drop-on-death!)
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
              // Drop golden dots along crashed snake body
              for (let i = 0; i < s.body.length; i += 2) {
                foodsNext.push({ x: s.body[i].x, y: s.body[i].y, gold: true });
              }
            }
          }
        }

        // Maintain food dots & occasional power-up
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
        if (powersNext.length < 2 && nextTick % 26 === 0) {
          const kinds: PowerKind[] = ['turbo', 'shield', 'magnet'];
          const pt = randomFreeCell(occ);
          powersNext.push({ x: pt.x, y: pt.y, kind: kinds[randInt(kinds.length)] });
        }

        // Check win conditions
        const topScorer = [...movedSnakes].sort((a, b) => b.score - a.score)[0];
        const aliveSnakes = movedSnakes.filter((s) => s.alive);
        let phase: ArenaSnapshot['phase'] = 'playing';
        let winnerName: string | null = null;

        if (topScorer && topScorer.score >= WIN_SCORE) {
          phase = 'ended';
          winnerName = topScorer.name;
        } else if (aliveSnakes.length <= 1 && movedSnakes.length > 1) {
          phase = 'ended';
          winnerName = aliveSnakes[0]?.name || topScorer?.name || 'Empate';
        } else if (aliveSnakes.length === 0) {
          phase = 'ended';
          winnerName = topScorer?.name || 'Fin';
        }

        broadcastSnapshot({
          phase,
          snakes: movedSnakes,
          foods: foodsNext.slice(0, 24),
          powers: powersNext,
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

    // Dark obsidian Nokia-neon grid
    ctx.fillStyle = '#09090d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = 'rgba(168, 85, 247, 0.08)';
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

    // Power-ups
    for (const p of snapshot.powers) {
      const cx = p.x * cell + cell / 2;
      const cy = p.y * cell + cell / 2;
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.kind === 'turbo' ? '⚡' : p.kind === 'shield' ? '🛡️' : '🧲', cx, cy);
    }

    // Snakes + Artist Name Labels
    for (const s of snapshot.snakes) {
      if (!s.alive) continue;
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

      // Floating artist name above head
      const head = s.body[0];
      if (head) {
        ctx.font = 'bold 10px monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(s.name, head.x * cell + cell / 2, Math.max(10, head.y * cell - 4));
      }
    }
  }, [snapshot]);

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

  const leaderboard = [...snapshot.snakes].sort((a, b) => b.score - a.score);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="RG Snake Arena"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-3xl bg-[#0e0d14] border border-[#a855f7]/35 shadow-[0_24px_80px_rgba(0,0,0,0.9)] p-4 sm:p-5 text-white space-y-3 max-h-[94dvh] overflow-y-auto"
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
            <span className="inline-flex items-center gap-0.5"><Zap className="w-3 h-3 text-[#fbbf24]" />Turbo</span>
            <span className="inline-flex items-center gap-0.5"><Shield className="w-3 h-3 text-emerald-400" />Escudo</span>
            <span>🧲 Imán</span>
          </div>
        </div>

        {/* Arena Canvas Stage */}
        <div
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className="relative rounded-2xl overflow-hidden border border-white/10 bg-[#09090d] touch-none"
        >
          <canvas ref={canvasRef} className="w-full h-auto block" />

          {/* Lobby Overlay */}
          {snapshot.phase === 'lobby' && (
            <div className="absolute inset-0 bg-black/65 backdrop-blur-[2px] flex flex-col items-center justify-center gap-3 p-4 text-center">
              <div className="text-xs font-mono text-zinc-300">
                {pool === 'room'
                  ? 'Prioridad: jugadores listos en tu sala (hasta 6)'
                  : 'Modo La Plaza: conecta con jugadores de cualquier sala'}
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

        {/* Mobile Tactile D-Pad (also works by swiping on canvas) */}
        <div className="flex sm:hidden items-center justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => sendDirection('L')}
            aria-label="Izquierda"
            className="w-12 h-11 rounded-xl bg-white/[0.07] active:bg-[#a855f7]/40 border border-white/10 flex items-center justify-center"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => sendDirection('U')}
              aria-label="Arriba"
              className="w-12 h-10 rounded-xl bg-white/[0.07] active:bg-[#a855f7]/40 border border-white/10 flex items-center justify-center"
            >
              <ChevronUp className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => sendDirection('D')}
              aria-label="Abajo"
              className="w-12 h-10 rounded-xl bg-white/[0.07] active:bg-[#a855f7]/40 border border-white/10 flex items-center justify-center"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => sendDirection('R')}
            aria-label="Derecha"
            className="w-12 h-11 rounded-xl bg-white/[0.07] active:bg-[#a855f7]/40 border border-white/10 flex items-center justify-center"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        <div className="hidden sm:block text-center text-[10px] font-mono text-zinc-500">
          Usa flechas o WASD · En móvil desliza el dedo o usa las flechas
        </div>
      </div>
    </div>
  );
}
