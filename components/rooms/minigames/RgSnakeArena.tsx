"use client";

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Check,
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

export interface SnakeBonusAsset {
  kind: 'beat' | 'sticker' | 'avatar';
  url?: string;
  emoji?: string;
}

export interface SnakeInviteSignal {
  active: boolean;
  hostId: string;
  hostName: string;
  playerCount: number;
}

interface RgSnakeArenaProps {
  roomId: string;
  currentUserId: string;
  artistName: string;
  isGuest?: boolean;
  bonusAssets?: SnakeBonusAsset[];
  onBroadcastInvite?: (signal: SnakeInviteSignal) => void;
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
  beatPickups?: number;
  targetLen: number;
  isBot?: boolean;
  shield: boolean;
  magnetUntil: number;
  invulnUntil: number;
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

interface BonusItem {
  x: number;
  y: number;
  assetIdx: number;
  kind: 'beat' | 'sticker' | 'avatar';
}

interface ArenaSnapshot {
  matchId: string;
  phase: 'lobby' | 'playing' | 'ended';
  snakes: SnakeState[];
  foods: FoodItem[];
  powers: PowerItem[];
  bonuses?: BonusItem[];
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
  ready?: boolean;
}

// 4x roomier Slither-style arena (1100 x 760) — pure Last Snake Standing (no point limit!)
const WORLD_W = 1100;
const WORLD_H = 760;
const MAX_PLAYERS = 6;
const BABY_LENGTH = 9;
const TICK_MS = 50; // 20 Hz authoritative simulation + 60fps interpolated client render
const SPEED = 6.5; // px per tick
const MAX_TURN = 0.31; // crisp, responsive curved steering
const HEAD_RADIUS = 8.5;
const SEG_RADIUS = 6.8;
const EAT_RADIUS = 20;
const BONUS_EAT_RADIUS = 24;
const MAGNET_RADIUS = 78;
const COLLISION_RADIUS = 12.5;
const FOOD_TARGET = 58;
const MAX_TARGET_LEN = 260;
const BOOST_MIN_LEN = 16;
const BOOST_SPEED_MULT = 1.48;
const PORTAL_DURATION_MS = 10_000; // 10s open walls (+ stays open until crossing tail exits)
const MAGNET_DURATION_MS = 5000;

interface FxParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
  life: number;
  maxLife: number;
}

interface FxPopup {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

// Lightweight synthesized arcade sound effects (0 KB external assets)
let sfxAudioCtx: AudioContext | null = null;
function playSnakeSfx(kind: 'eat' | 'gold' | 'bonus' | 'power' | 'crash' | 'shield', muted: boolean) {
  if (muted || typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!sfxAudioCtx) sfxAudioCtx = new AudioCtx();
    if (sfxAudioCtx.state === 'suspended') void sfxAudioCtx.resume();
    const ctx = sfxAudioCtx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (kind === 'eat') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.06);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.start(now);
      osc.stop(now + 0.075);
    } else if (kind === 'gold') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(990, now + 0.09);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.start(now);
      osc.stop(now + 0.12);
    } else if (kind === 'bonus' || kind === 'power') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(kind === 'bonus' ? 587 : 440, now);
      osc.frequency.setValueAtTime(kind === 'bonus' ? 880 : 660, now + 0.06);
      osc.frequency.setValueAtTime(kind === 'bonus' ? 1174 : 880, now + 0.12);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.start(now);
      osc.stop(now + 0.23);
    } else if (kind === 'shield') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(640, now + 0.15);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.start(now);
      osc.stop(now + 0.19);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.24);
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.start(now);
      osc.stop(now + 0.27);
    }
  } catch {
    /* ignore audio context restrictions */
  }
}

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

function distSqPointToSegment(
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

function randomWorldPoint(margin = 48): Point {
  return {
    x: r1(margin + Math.random() * (WORLD_W - margin * 2)),
    y: r1(margin + Math.random() * (WORLD_H - margin * 2)),
  };
}

function buildBabyBody(x: number, y: number, angle: number): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i < BABY_LENGTH; i++) {
    pts.push({
      x: r1(x - Math.cos(angle) * SPEED * i),
      y: r1(y - Math.sin(angle) * SPEED * i),
    });
  }
  return pts;
}

/**
 * Finds the safest open spot on the arena (furthest from all alive snakes and walls)
 * when a Shield saves a player and respawns them small.
 */
function findSafestRespawnSpot(snakes: SnakeState[], excludeId: string): { x: number; y: number; angle: number } {
  let best = { x: WORLD_W / 2, y: WORLD_H / 2, minDistSq: -1 };
  const margin = 130;
  for (let i = 0; i < 24; i++) {
    const cx = margin + Math.random() * (WORLD_W - margin * 2);
    const cy = margin + Math.random() * (WORLD_H - margin * 2);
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
  const angle = Math.atan2(WORLD_H / 2 - best.y, WORLD_W / 2 - best.x);
  return { x: r1(best.x), y: r1(best.y), angle: Math.round(angle * 100) / 100 };
}

function createInitialSnakes(players: PresencePlayer[], withBots: boolean): SnakeState[] {
  const spawns: Array<{ x: number; y: number; angle: number }> = [
    { x: 180, y: 180, angle: 0.3 },
    { x: WORLD_W - 180, y: WORLD_H - 180, angle: -Math.PI + 0.3 },
    { x: WORLD_W - 180, y: 180, angle: Math.PI - 0.35 },
    { x: 180, y: WORLD_H - 180, angle: -0.35 },
    { x: WORLD_W / 2, y: 140, angle: Math.PI / 2 },
    { x: WORLD_W / 2, y: WORLD_H - 140, angle: -Math.PI / 2 },
  ];

  const list = players.slice(0, MAX_PLAYERS);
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
      targetLen: BABY_LENGTH,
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
        targetLen: BABY_LENGTH,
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

function stepBotTargetAngle(
  snake: SnakeState,
  foods: FoodItem[],
  allSnakes: SnakeState[],
  wallsOpen: boolean
): number {
  const head = snake.body[0];
  if (!head) return snake.angle;

  if (!wallsOpen) {
    const margin = 74;
    if (head.x < margin || head.x > WORLD_W - margin || head.y < margin || head.y > WORLD_H - margin) {
      return Math.atan2(WORLD_H / 2 - head.y, WORLD_W / 2 - head.x);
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
 * Isolated RG Snake Mini-Game (60fps Smooth 360° Free-Movement Slither-style Arena).
 * - Medium-large 1100x760 arena with smooth scrolling camera + live minimap.
 * - Mobile-first tall viewport + wide floating-origin thumb trackpad + direct map touch.
 * - Powers: 🌀 Open Walls (10s + stays open until crossing tail exits), 🛡️ Shield (1× per match), 🧲 Magnet (5s).
 */
export function RgSnakeArena({
  roomId,
  currentUserId,
  artistName,
  isGuest = false,
  bonusAssets = [],
  onBroadcastInvite,
  onClose,
}: RgSnakeArenaProps) {
  const [pool, setPool] = useState<MatchPool>('room');
  const [readyPlayers, setReadyPlayers] = useState<PresencePlayer[]>([]);
  const [isReady, setIsReady] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [inviteSent, setInviteSent] = useState(false);
  const [nowMs, setNowMs] = useState<number>(0);
  const [snapshot, setSnapshot] = useState<ArenaSnapshot>({
    matchId: '',
    phase: 'lobby',
    snakes: [],
    foods: [],
    powers: [],
    bonuses: [],
    portalUntil: 0,
    winnerId: null,
    winnerName: null,
    tick: 0,
  });

  const [padVisual, setPadVisual] = useState<{
    active: boolean;
    ox: number;
    oy: number;
    dx: number;
    dy: number;
  }>({ active: false, ox: 0, oy: 0, dx: 0, dy: 0 });

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const padRef = useRef<HTMLDivElement | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const snapshotRef = useRef<ArenaSnapshot>(snapshot);
  const prevSnapshotRef = useRef<ArenaSnapshot>(snapshot);
  const lastSnapTimeRef = useRef<number>(0);
  const cameraRef = useRef<{ x: number; y: number; viewW: number; viewH: number }>({
    x: WORLD_W / 2,
    y: WORLD_H / 2,
    viewW: 560,
    viewH: 400,
  });
  const targetAngleMapRef = useRef<Map<string, number>>(new Map());
  const boostMapRef = useRef<Map<string, boolean>>(new Map());
  const [boosting, setBoosting] = useState(false);
  const [sfxMuted, setSfxMuted] = useState(false);
  const sfxMutedRef = useRef(false);
  const particlesRef = useRef<FxParticle[]>([]);
  const popupsRef = useRef<FxPopup[]>([]);
  const shakeRef = useRef<number>(0);
  const lastMyStatsRef = useRef<{ score: number; alive: boolean; shield: boolean; magnet: boolean; portal: number }>({
    score: 0,
    alive: true,
    shield: false,
    magnet: false,
    portal: 0,
  });
  const lastSentAngleRef = useRef<{ angle: number; ts: number }>({ angle: 0, ts: 0 });
  const padOriginRef = useRef<{ x: number; y: number; localX: number; localY: number } | null>(null);
  const pressedKeysRef = useRef<Set<string>>(new Set());
  const tickTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const shieldSpawnedRef = useRef<boolean>(false);
  const recordedMatchIdRef = useRef<string>('');
  const bonusAssetsRef = useRef<SnakeBonusAsset[]>(bonusAssets);
  const bonusImagesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const peersMapRef = useRef<Map<string, PresencePlayer & { lastSeen: number }>>(new Map());
  const myJoinedAtRef = useRef<number>(0);
  const isReadyRef = useRef<boolean>(false);
  const onBroadcastInviteRef = useRef(onBroadcastInvite);
  const [myId] = useState<string>(
    () => currentUserId || `guest-${Math.random().toString(36).slice(2, 8)}`
  );

  useEffect(() => {
    onBroadcastInviteRef.current = onBroadcastInvite;
  }, [onBroadcastInvite]);

  useEffect(() => {
    sfxMutedRef.current = sfxMuted;
  }, [sfxMuted]);

  const setMyBoost = useCallback(
    (active: boolean) => {
      boostMapRef.current.set(myId, active);
      setBoosting(active);
      if (channelRef.current) {
        void channelRef.current.send({
          type: 'broadcast',
          event: 'snake_boost',
          payload: { userId: myId, boost: active },
        });
      }
    },
    [myId]
  );

  // Preload lightweight room figures (beat covers, participant stickers, profile avatars) once
  useEffect(() => {
    bonusAssetsRef.current = bonusAssets;
    const cache = bonusImagesRef.current;
    for (const asset of bonusAssets) {
      if (!asset.url || cache.has(asset.url)) continue;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.src = asset.url;
      cache.set(asset.url, img);
    }
  }, [bonusAssets]);

  const commitSnapshot = useCallback((next: ArenaSnapshot) => {
    prevSnapshotRef.current = snapshotRef.current;
    snapshotRef.current = next;
    lastSnapTimeRef.current = performance.now();
    setSnapshot(next);
  }, []);

  // Lightweight 250ms clock for active power countdown badges
  useEffect(() => {
    if (snapshot.phase !== 'playing') return;
    const id = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(id);
  }, [snapshot.phase]);

  // Record finished match points & trophy win ONCE into unified user account stats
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
      body: JSON.stringify({
        points: mySnake.score,
        won,
        matchId: snapshot.matchId,
        beatPickups: mySnake.beatPickups ?? 0,
      }),
    }).catch(() => {});
  }, [isGuest, snapshot.phase, snapshot.matchId, snapshot.snakes, snapshot.winnerId, myId]);

  // True creator (earliest joinedAt) stays Host when friends join!
  const sortedPlayers = [...readyPlayers].sort(
    (a, b) => a.joinedAt - b.joinedAt || a.userId.localeCompare(b.userId)
  );
  const hostId = sortedPlayers[0]?.userId || myId;
  const isHost = hostId === myId;

  const stopLoop = useCallback(() => {
    if (tickTimerRef.current) {
      clearInterval(tickTimerRef.current);
      tickTimerRef.current = null;
    }
  }, []);

  const broadcastSnapshot = useCallback(
    (next: ArenaSnapshot) => {
      commitSnapshot(next);
      void channelRef.current?.send({
        type: 'broadcast',
        event: 'snake_state',
        payload: next,
      });
    },
    [commitSnapshot]
  );

  // Notify room chat when a human lobby is open & waiting for players; clear when match starts or closes
  useEffect(() => {
    if (pool !== 'room') return;
    if (snapshot.phase === 'lobby' && isHost) {
      onBroadcastInviteRef.current?.({
        active: true,
        hostId: myId,
        hostName: (artistName || 'Artista').slice(0, 14),
        playerCount: Math.max(1, sortedPlayers.length),
      });
    } else if (snapshot.phase === 'playing' && isHost) {
      onBroadcastInviteRef.current?.({
        active: false,
        hostId: myId,
        hostName: (artistName || 'Artista').slice(0, 14),
        playerCount: sortedPlayers.length,
      });
    }
  }, [pool, snapshot.phase, isHost, myId, artistName, sortedPlayers.length]);

  // Clear invite banner if host closes the modal
  useEffect(() => {
    return () => {
      onBroadcastInviteRef.current?.({
        active: false,
        hostId: myId,
        hostName: (artistName || 'Artista').slice(0, 14),
        playerCount: 0,
      });
    };
  }, [myId, artistName]);

  // Connect to room-priority channel or global La Plaza channel
  // Uses BOTH Supabase Presence + direct Broadcast handshake (snake_hello/snake_bye)
  // so guests & mobile Safari never miss each other in matchmaking!
  useEffect(() => {
    stopLoop();
    const supabase = createClient();
    const channelName = pool === 'room' ? `rg-snake-room:${roomId}` : 'rg-snake-global';
    const cleanName = (artistName || 'Artista').slice(0, 14);
    const joinedAt = Date.now();
    myJoinedAtRef.current = joinedAt;

    const peers = new Map<string, PresencePlayer & { lastSeen: number }>();
    peers.set(myId, {
      userId: myId,
      name: cleanName,
      joinedAt,
      ready: isReadyRef.current,
      lastSeen: joinedAt,
    });
    peersMapRef.current = peers;

    const flushPeers = () => {
      const now = Date.now();
      for (const [uid, entry] of peers.entries()) {
        if (uid !== myId && now - entry.lastSeen > 10_000) {
          peers.delete(uid);
        }
      }
      const list = Array.from(peers.values())
        .sort((a, b) => a.joinedAt - b.joinedAt || a.userId.localeCompare(b.userId))
        .slice(0, MAX_PLAYERS)
        .map(({ userId, name, joinedAt: j, ready }) => ({ userId, name, joinedAt: j, ready }));
      setReadyPlayers(list);
    };

    const channel = supabase.channel(channelName, {
      config: { presence: { key: myId } },
    });

    const sendHello = (reply = false) => {
      void channel.send({
        type: 'broadcast',
        event: 'snake_hello',
        payload: {
          userId: myId,
          name: cleanName,
          joinedAt: myJoinedAtRef.current,
          ready: isReadyRef.current,
          reply,
        },
      });
    };

    const syncPresence = () => {
      const state = channel.presenceState<PresencePlayer>();
      const now = Date.now();
      for (const entries of Object.values(state)) {
        const first = entries[0];
        if (first?.userId) {
          const prev = peers.get(first.userId);
          peers.set(first.userId, {
            userId: first.userId,
            name: first.name || prev?.name || 'Artista',
            joinedAt: prev ? Math.min(prev.joinedAt, first.joinedAt || now) : (first.joinedAt || now),
            ready: first.userId === myId ? isReadyRef.current : (first.ready ?? prev?.ready ?? false),
            lastSeen: now,
          });
        }
      }
      flushPeers();
    };

    channel
      .on('presence', { event: 'sync' }, syncPresence)
      .on('presence', { event: 'join' }, syncPresence)
      .on('presence', { event: 'leave' }, ({ leftPresences }) => {
        for (const p of leftPresences as unknown as Array<{ userId?: string }>) {
          if (p?.userId && p.userId !== myId) {
            peers.delete(p.userId);
          }
        }
        flushPeers();
      })
      .on('broadcast', { event: 'snake_boost' }, ({ payload }) => {
        const p = payload as { userId?: string; boost?: boolean } | null;
        if (p?.userId && typeof p.boost === 'boolean') {
          boostMapRef.current.set(p.userId, p.boost);
        }
      })
      .on('broadcast', { event: 'snake_hello' }, ({ payload }) => {
        const p = payload as {
          userId?: string;
          name?: string;
          joinedAt?: number;
          ready?: boolean;
          reply?: boolean;
        } | null;
        if (!p?.userId || p.userId === myId) return;
        const now = Date.now();
        const isNew = !peers.has(p.userId);
        const prev = peers.get(p.userId);
        peers.set(p.userId, {
          userId: p.userId,
          name: (p.name || prev?.name || 'Artista').slice(0, 14),
          joinedAt: prev
            ? Math.min(prev.joinedAt, p.joinedAt || now)
            : (p.joinedAt || now),
          ready: typeof p.ready === 'boolean' ? p.ready : (prev?.ready ?? false),
          lastSeen: now,
        });
        flushPeers();
        // Reply immediately so the joining player sees us in < 100ms
        if (!p.reply || isNew) {
          sendHello(true);
        }
      })
      .on('broadcast', { event: 'snake_bye' }, ({ payload }) => {
        const p = payload as { userId?: string } | null;
        if (p?.userId && p.userId !== myId) {
          peers.delete(p.userId);
          flushPeers();
        }
      })
      .on('broadcast', { event: 'snake_angle' }, ({ payload }) => {
        const p = payload as { userId?: string; angle?: number };
        if (p?.userId && typeof p.angle === 'number' && Number.isFinite(p.angle)) {
          targetAngleMapRef.current.set(p.userId, p.angle);
        }
      })
      .on('broadcast', { event: 'snake_countdown' }, ({ payload }) => {
        const p = payload as { count?: number | null } | null;
        setCountdown(typeof p?.count === 'number' ? p.count : null);
      })
      .on('broadcast', { event: 'snake_state' }, ({ payload }) => {
        const incoming = payload as ArenaSnapshot | null;
        if (incoming?.phase) {
          if (incoming.phase === 'playing') {
            setCountdown(null);
            isReadyRef.current = false;
            setIsReady(false);
          }
          commitSnapshot(incoming);
        }
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          flushPeers();
          await channel.track({
            userId: myId,
            name: cleanName,
            joinedAt: myJoinedAtRef.current,
            ready: isReadyRef.current,
          });
          sendHello(false);
        }
      });

    // Periodic lobby heartbeat (every 2.5s) to keep peer list 100% synced even if presence drops
    const heartbeat = setInterval(() => {
      if (snapshotRef.current.phase !== 'playing') {
        sendHello(true);
      }
      flushPeers();
    }, 2500);

    channelRef.current = channel;

    return () => {
      clearInterval(heartbeat);
      stopLoop();
      void channel.send({
        type: 'broadcast',
        event: 'snake_bye',
        payload: { userId: myId },
      });
      channelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [pool, roomId, artistName, myId, stopLoop, commitSnapshot]);

  const toggleReady = useCallback(() => {
    const next = !isReadyRef.current;
    isReadyRef.current = next;
    setIsReady(next);

    const cleanName = (artistName || 'Artista').slice(0, 14);
    const now = Date.now();
    const peers = peersMapRef.current;
    peers.set(myId, {
      userId: myId,
      name: cleanName,
      joinedAt: myJoinedAtRef.current || now,
      ready: next,
      lastSeen: now,
    });
    const list = Array.from(peers.values())
      .sort((a, b) => a.joinedAt - b.joinedAt || a.userId.localeCompare(b.userId))
      .slice(0, MAX_PLAYERS)
      .map(({ userId, name, joinedAt: j, ready }) => ({ userId, name, joinedAt: j, ready }));
    setReadyPlayers(list);

    const ch = channelRef.current;
    if (ch) {
      void ch.track({
        userId: myId,
        name: cleanName,
        joinedAt: myJoinedAtRef.current || now,
        ready: next,
      });
      void ch.send({
        type: 'broadcast',
        event: 'snake_hello',
        payload: {
          userId: myId,
          name: cleanName,
          joinedAt: myJoinedAtRef.current || now,
          ready: next,
          reply: true,
        },
      });
    }
  }, [artistName, myId]);

  const sendAngle = useCallback(
    (angle: number) => {
      const clean = Math.round(normalizeAngle(angle) * 100) / 100;
      targetAngleMapRef.current.set(myId, clean);
      const now = Date.now();
      const prev = lastSentAngleRef.current;
      if (Math.abs(normalizeAngle(clean - prev.angle)) < 0.04 && now - prev.ts < 65) {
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

  // Convert screen touch/mouse position on the scrolling viewport into exact world steering angle
  const steerTowardCanvasClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      if (snapshotRef.current.phase !== 'playing') return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const mySnake = snapshotRef.current.snakes.find((s) => s.id === myId && s.alive);
      if (!mySnake || !mySnake.body[0]) return;

      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const cam = cameraRef.current;
      const relX = ((clientX - rect.left) / rect.width) * cam.viewW;
      const relY = ((clientY - rect.top) / rect.height) * cam.viewH;
      const worldX = cam.x - cam.viewW / 2 + relX;
      const worldY = cam.y - cam.viewH / 2 + relY;

      const dx = worldX - mySnake.body[0].x;
      const dy = worldY - mySnake.body[0].y;
      if (dx * dx + dy * dy < 36) return;
      sendAngle(Math.atan2(dy, dx));
    },
    [myId, sendAngle]
  );

  // Authoritative 20 Hz simulation tick (runs only on elected Host)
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
      const mySpawn = snakes.find((s) => s.id === myId)?.body[0];
      if (mySpawn) {
        cameraRef.current.x = mySpawn.x;
        cameraRef.current.y = mySpawn.y;
      }

      const foods: FoodItem[] = [];
      for (let i = 0; i < FOOD_TARGET; i++) {
        foods.push(randomWorldPoint(36));
      }

      const firstPortal = randomWorldPoint(90);
      const initial: ArenaSnapshot = {
        matchId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        phase: 'playing',
        snakes,
        foods,
        powers: [{ x: firstPortal.x, y: firstPortal.y, kind: 'portal' }],
        bonuses: [],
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
        const bonusesNext = [...(cur.bonuses ?? [])];
        let portalUntilNext = cur.portalUntil;
        const wallsOpen = portalUntilNext > now || isAnySnakeCrossingWall(cur.snakes);

        const movedSnakes: SnakeState[] = cur.snakes.map((snake) => {
          if (!snake.alive) return snake;

          const desiredAngle = snake.isBot
            ? stepBotTargetAngle(snake, foodsNext, cur.snakes, wallsOpen)
            : (targetAngleMapRef.current.get(snake.id) ?? snake.angle);

          let targetLen = snake.targetLen ?? BABY_LENGTH;
          const wantsBoost = !snake.isBot && Boolean(boostMapRef.current.get(snake.id)) && targetLen > BOOST_MIN_LEN;
          const stepSpeed = wantsBoost ? SPEED * BOOST_SPEED_MULT : SPEED;

          const nextAngle = steerAngle(snake.angle, desiredAngle, MAX_TURN);
          const head = snake.body[0];
          let nx = head.x + Math.cos(nextAngle) * stepSpeed;
          let ny = head.y + Math.sin(nextAngle) * stepSpeed;

          let alive = true;
          let shield = snake.shield;
          let score = snake.score;
          let beatPickups = snake.beatPickups ?? 0;
          let magnetUntil = snake.magnetUntil;
          let invulnUntil = snake.invulnUntil ?? 0;
          let finalAngle = nextAngle;
          let body = snake.body;
          let respawnedByShield = false;

          // Boosting sheds a glowing pellet from the tail every 5 ticks (costs 1 segment)
          if (wantsBoost && nextTick % 5 === 0 && targetLen > BOOST_MIN_LEN) {
            targetLen = Math.max(BOOST_MIN_LEN, targetLen - 1);
            const tail = snake.body[snake.body.length - 1];
            if (tail && foodsNext.length < 110) {
              foodsNext.push({ x: r1(tail.x), y: r1(tail.y), gold: false });
            }
          }

          if (nx < 8 || nx > WORLD_W - 8 || ny < 8 || ny > WORLD_H - 8) {
            if (wallsOpen) {
              nx = (nx + WORLD_W) % WORLD_W;
              ny = (ny + WORLD_H) % WORLD_H;
            } else if (shield) {
              // Shield saves you from wall crash: respawn baby-small in safest open spot!
              shield = false;
              const safe = findSafestRespawnSpot(cur.snakes, snake.id);
              finalAngle = safe.angle;
              targetLen = BABY_LENGTH;
              body = buildBabyBody(safe.x, safe.y, safe.angle);
              invulnUntil = now + 1500;
              respawnedByShield = true;
            } else {
              alive = false;
              for (let i = 0; i < snake.body.length; i += 3) {
                foodsNext.push({ x: snake.body[i].x, y: snake.body[i].y, gold: true });
              }
            }
          }

          if (alive && !respawnedByShield) {
            const wrapped =
              Math.abs(nx - head.x) > WORLD_W * 0.45 || Math.abs(ny - head.y) > WORLD_H * 0.45;
            const segAx = wrapped ? nx : head.x;
            const segAy = wrapped ? ny : head.y;

            const eatR = magnetUntil > now ? MAGNET_RADIUS : EAT_RADIUS;
            const eatR2 = eatR * eatR;
            for (let fi = foodsNext.length - 1; fi >= 0; fi--) {
              const f = foodsNext[fi];
              if (distSqPointToSegment(f.x, f.y, segAx, segAy, nx, ny) <= eatR2) {
                const pts = f.gold ? 2 : 1;
                score += pts;
                targetLen = Math.min(MAX_TARGET_LEN, targetLen + (f.gold ? 3 : 2));
                foodsNext.splice(fi, 1);
              }
            }

            // Sporadic collectible figures (beats, participant stickers, profile photos) => +5 pts & +8 growth!
            const bonusR = magnetUntil > now ? MAGNET_RADIUS : BONUS_EAT_RADIUS;
            const bonusR2 = bonusR * bonusR;
            for (let bi = bonusesNext.length - 1; bi >= 0; bi--) {
              const b = bonusesNext[bi];
              if (distSqPointToSegment(b.x, b.y, segAx, segAy, nx, ny) <= bonusR2) {
                score += 5;
                if (b.kind === 'beat') beatPickups += 1;
                targetLen = Math.min(MAX_TARGET_LEN, targetLen + 8);
                bonusesNext.splice(bi, 1);
              }
            }

            for (let pi = powersNext.length - 1; pi >= 0; pi--) {
              const p = powersNext[pi];
              if (distSqPointToSegment(p.x, p.y, segAx, segAy, nx, ny) <= 23 * 23) {
                powersNext.splice(pi, 1);
                if (p.kind === 'portal') portalUntilNext = now + PORTAL_DURATION_MS;
                if (p.kind === 'shield') shield = true;
                if (p.kind === 'magnet') magnetUntil = now + MAGNET_DURATION_MS;
              }
            }

            body = [{ x: r1(nx), y: r1(ny) }, ...snake.body].slice(0, targetLen);
          }

          return {
            ...snake,
            angle: Math.round(finalAngle * 100) / 100,
            body,
            alive,
            shield,
            score,
            beatPickups,
            targetLen,
            magnetUntil,
            invulnUntil,
          };
        });

        // Rival-only body collisions (weaving over own tail is safe)
        const colR2 = COLLISION_RADIUS * COLLISION_RADIUS;
        for (const s of movedSnakes) {
          if (!s.alive || (s.invulnUntil ?? 0) > now) continue;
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
              // Shield saves you from rival crash: respawn baby-small in safest open spot!
              s.shield = false;
              const safe = findSafestRespawnSpot(movedSnakes, s.id);
              s.angle = safe.angle;
              s.targetLen = BABY_LENGTH;
              s.body = buildBabyBody(safe.x, safe.y, safe.angle);
              s.invulnUntil = now + 1500;
            } else {
              s.alive = false;
              for (let i = 0; i < s.body.length; i += 3) {
                foodsNext.push({ x: s.body[i].x, y: s.body[i].y, gold: true });
              }
            }
          }
        }

        while (foodsNext.length < FOOD_TARGET) {
          foodsNext.push(randomWorldPoint(36));
        }

        if (powersNext.length < 3 && nextTick % 42 === 0) {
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
          const pt = randomWorldPoint(70);
          powersNext.push({ x: pt.x, y: pt.y, kind });
        }

        // Sporadic collectible figures (beats, participant stickers, avatars) — max 3 on map
        const availableAssets = bonusAssetsRef.current;
        if (
          bonusesNext.length < 3 &&
          (nextTick === 35 || (nextTick > 35 && nextTick % 85 === 0))
        ) {
          const pt = randomWorldPoint(75);
          if (availableAssets.length > 0) {
            const assetIdx = Math.floor(Math.random() * availableAssets.length);
            bonusesNext.push({
              x: pt.x,
              y: pt.y,
              assetIdx,
              kind: availableAssets[assetIdx].kind,
            });
          } else {
            const fallbackKinds: Array<'beat' | 'sticker' | 'avatar'> = ['beat', 'sticker', 'avatar'];
            bonusesNext.push({
              x: pt.x,
              y: pt.y,
              assetIdx: 0,
              kind: fallbackKinds[nextTick % fallbackKinds.length],
            });
          }
        }

        // Pure Last Snake Standing — NO point limit!
        const topScorer = [...movedSnakes].sort((a, b) => b.score - a.score)[0];
        const aliveSnakes = movedSnakes.filter((s) => s.alive);
        let phase: ArenaSnapshot['phase'] = 'playing';
        let winnerId: string | null = null;
        let winnerName: string | null = null;

        if (aliveSnakes.length <= 1 && movedSnakes.length > 1) {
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
          foods: foodsNext.slice(0, 90),
          powers: powersNext,
          bonuses: bonusesNext,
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

  // Synced 3, 2, 1 countdown when 2+ players are in the lobby and everyone tapped "Listo ✓"
  const allReadyToStart =
    snapshot.phase === 'lobby' &&
    isHost &&
    sortedPlayers.length >= 2 &&
    sortedPlayers.every((p) => p.ready);

  useEffect(() => {
    if (!allReadyToStart) return;

    const sendCount = (count: number | null) => {
      setCountdown(count);
      void channelRef.current?.send({
        type: 'broadcast',
        event: 'snake_countdown',
        payload: { count },
      });
    };

    const t0 = setTimeout(() => sendCount(3), 0);
    const t1 = setTimeout(() => sendCount(2), 1000);
    const t2 = setTimeout(() => sendCount(1), 2000);
    const tGo = setTimeout(() => {
      sendCount(null);
      isReadyRef.current = false;
      setIsReady(false);
      startMatch(false);
    }, 3000);

    return () => {
      clearTimeout(t0);
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(tGo);
      sendCount(null);
    };
  }, [allReadyToStart, startMatch]);

  // Desktop 8-way Keyboard controls (Arrows + WASD, supports smooth diagonals)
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
      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) setMyBoost(true);
        return;
      }
      const dir = mapKey(e.key);
      if (!dir) return;
      e.preventDefault();
      pressedKeysRef.current.add(dir);
      computeKeyAngle();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setMyBoost(false);
        return;
      }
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
  }, [sendAngle, setMyBoost]);

  // Butter-smooth 60fps interpolated Canvas 2D renderer with scrolling camera + minimap
  useEffect(() => {
    let rafId = 0;

    const renderFrame = (perfNow: number) => {
      const canvas = canvasRef.current;
      const stage = stageRef.current;
      if (canvas && stage) {
        const rect = stage.getBoundingClientRect();
        const cssW = Math.max(280, Math.round(rect.width));
        const cssH = Math.max(260, Math.round(rect.height));
        const dpr = Math.min(2, window.devicePixelRatio || 1);

        if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
          canvas.width = Math.round(cssW * dpr);
          canvas.height = Math.round(cssH * dpr);
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          const cur = snapshotRef.current;
          const prev = prevSnapshotRef.current;
          const alpha =
            cur.phase === 'playing'
              ? Math.max(0, Math.min(1, (perfNow - lastSnapTimeRef.current) / TICK_MS))
              : 1;
          const now = Date.now();
          const wallsOpen = cur.portalUntil > now || isAnySnakeCrossingWall(cur.snakes);

          // Zoom out slightly on mobile so you see plenty of room around your snake
          const zoom = cssW < 500 ? 0.78 : 0.92;
          const viewW = cssW / zoom;
          const viewH = cssH / zoom;
          cameraRef.current.viewW = viewW;
          cameraRef.current.viewH = viewH;

          // Build smoothly interpolated positions for every snake
          const prevById = new Map<string, SnakeState>();
          for (const ps of prev.snakes) prevById.set(ps.id, ps);

          const interpSnakes = cur.snakes.map((s) => {
            const ps = prevById.get(s.id);
            if (!ps || !s.alive || ps.body.length === 0) return s;
            const body = s.body.map((pt, idx) => {
              const oldPt = ps.body[Math.min(idx, ps.body.length - 1)];
              if (
                !oldPt ||
                Math.abs(pt.x - oldPt.x) > WORLD_W * 0.4 ||
                Math.abs(pt.y - oldPt.y) > WORLD_H * 0.4
              ) {
                return pt;
              }
              return {
                x: oldPt.x + (pt.x - oldPt.x) * alpha,
                y: oldPt.y + (pt.y - oldPt.y) * alpha,
              };
            });
            return { ...s, body };
          });

          // Smooth camera target: follow my snake (or leader if dead/lobby)
          const focusSnake =
            interpSnakes.find((s) => s.id === myId && s.alive) ||
            interpSnakes.find((s) => s.alive) ||
            null;
          const targetCamX = focusSnake?.body[0]?.x ?? WORLD_W / 2;
          const targetCamY = focusSnake?.body[0]?.y ?? WORLD_H / 2;

          // Snap camera immediately on wall-wrap jump, otherwise smooth lerp
          if (
            Math.abs(targetCamX - cameraRef.current.x) > WORLD_W * 0.35 ||
            Math.abs(targetCamY - cameraRef.current.y) > WORLD_H * 0.35
          ) {
            cameraRef.current.x = targetCamX;
            cameraRef.current.y = targetCamY;
          } else {
            cameraRef.current.x += (targetCamX - cameraRef.current.x) * 0.16;
            cameraRef.current.y += (targetCamY - cameraRef.current.y) * 0.16;
          }

          // Clamp camera softly so arena stays framed nicely
          const halfW = viewW / 2;
          const halfH = viewH / 2;
          const padEdge = 46;
          const camX =
            viewW >= WORLD_W + padEdge * 2
              ? WORLD_W / 2
              : Math.max(halfW - padEdge, Math.min(WORLD_W + padEdge - halfW, cameraRef.current.x));
          const camY =
            viewH >= WORLD_H + padEdge * 2
              ? WORLD_H / 2
              : Math.max(halfH - padEdge, Math.min(WORLD_H + padEdge - halfH, cameraRef.current.y));
          cameraRef.current.x = camX;
          cameraRef.current.y = camY;

          // Spawn client-side particles, floating popups, screen shake & arcade SFX on state deltas
          const mineNow = cur.snakes.find((s) => s.id === myId);
          if (cur.phase === 'playing' && mineNow && mineNow.body[0]) {
            const st = lastMyStatsRef.current;
            const headPt = mineNow.body[0];
            if (mineNow.score > st.score) {
              const delta = mineNow.score - st.score;
              const isBig = delta >= 5;
              const isGold = delta === 2;
              popupsRef.current.push({
                x: headPt.x,
                y: headPt.y - 16,
                text: isBig ? `+${delta}!` : `+${delta}`,
                color: isBig ? '#34d399' : isGold ? '#fbbf24' : '#e9d5ff',
                life: 36,
                maxLife: 36,
              });
              const pCount = isBig ? 14 : isGold ? 6 : 4;
              for (let k = 0; k < pCount; k++) {
                const ang = (Math.PI * 2 * k) / pCount + Math.random() * 0.4;
                const spd = (isBig ? 3.2 : 1.8) + Math.random() * 1.6;
                particlesRef.current.push({
                  x: headPt.x,
                  y: headPt.y,
                  vx: Math.cos(ang) * spd,
                  vy: Math.sin(ang) * spd,
                  r: isBig ? 3.2 : 2.2,
                  color: isBig ? '#34d399' : isGold ? '#fbbf24' : mineNow.color,
                  life: 24,
                  maxLife: 24,
                });
              }
              if (isBig) shakeRef.current = Math.max(shakeRef.current, 4);
              playSnakeSfx(isBig ? 'bonus' : isGold ? 'gold' : 'eat', sfxMutedRef.current);
            }
            if (mineNow.shield && !st.shield) {
              popupsRef.current.push({ x: headPt.x, y: headPt.y - 22, text: '🛡️ ESCUDO', color: '#34d399', life: 48, maxLife: 48 });
              playSnakeSfx('power', sfxMutedRef.current);
            } else if (!mineNow.shield && st.shield && mineNow.alive) {
              popupsRef.current.push({ x: headPt.x, y: headPt.y - 22, text: '🛡️ SALVADO!', color: '#34d399', life: 50, maxLife: 50 });
              shakeRef.current = 8;
              playSnakeSfx('shield', sfxMutedRef.current);
            }
            const magnetOn = mineNow.magnetUntil > now;
            if (magnetOn && !st.magnet) {
              popupsRef.current.push({ x: headPt.x, y: headPt.y - 22, text: '🧲 IMÁN', color: '#c084fc', life: 48, maxLife: 48 });
              playSnakeSfx('power', sfxMutedRef.current);
            }
            if (cur.portalUntil > now && cur.portalUntil !== st.portal) {
              popupsRef.current.push({ x: headPt.x, y: headPt.y - 26, text: '🌀 PAREDES ABIERTAS', color: '#38bdf8', life: 54, maxLife: 54 });
              playSnakeSfx('power', sfxMutedRef.current);
            }
            if (!mineNow.alive && st.alive) {
              shakeRef.current = 12;
              for (let k = 0; k < 22; k++) {
                const ang = Math.random() * Math.PI * 2;
                const spd = 1.5 + Math.random() * 4.2;
                particlesRef.current.push({
                  x: headPt.x,
                  y: headPt.y,
                  vx: Math.cos(ang) * spd,
                  vy: Math.sin(ang) * spd,
                  r: 3.4,
                  color: k % 2 === 0 ? '#fbbf24' : mineNow.color,
                  life: 38,
                  maxLife: 38,
                });
              }
              playSnakeSfx('crash', sfxMutedRef.current);
            }
            lastMyStatsRef.current = {
              score: mineNow.score,
              alive: mineNow.alive,
              shield: mineNow.shield,
              magnet: magnetOn,
              portal: cur.portalUntil,
            };
          } else if (cur.phase !== 'playing') {
            lastMyStatsRef.current = { score: 0, alive: true, shield: false, magnet: false, portal: 0 };
          }

          ctx.save();
          ctx.scale(dpr, dpr);

          // Outer void backdrop
          ctx.fillStyle = '#050508';
          ctx.fillRect(0, 0, cssW, cssH);

          // Transform into scrolling world coordinates (with subtle screen shake)
          let shakeX = 0;
          let shakeY = 0;
          if (shakeRef.current > 0.2) {
            shakeX = (Math.random() - 0.5) * shakeRef.current * 2;
            shakeY = (Math.random() - 0.5) * shakeRef.current * 2;
            shakeRef.current *= 0.84;
          } else {
            shakeRef.current = 0;
          }
          ctx.save();
          ctx.scale(zoom, zoom);
          ctx.translate(halfW - camX + shakeX, halfH - camY + shakeY);

          // Arena floor
          ctx.fillStyle = '#0a0a10';
          ctx.fillRect(0, 0, WORLD_W, WORLD_H);

          // Subtle open dot grid (gives clear sense of speed & movement!)
          ctx.fillStyle = wallsOpen ? 'rgba(56, 189, 248, 0.18)' : 'rgba(168, 85, 247, 0.16)';
          for (let x = 40; x < WORLD_W; x += 48) {
            for (let y = 40; y < WORLD_H; y += 48) {
              ctx.fillRect(x, y, 2, 2);
            }
          }

          // Arena walls (cyan dashed glow when open, purple/red edge when closed)
          if (wallsOpen) {
            ctx.save();
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 5;
            ctx.setLineDash([14, 10]);
            ctx.strokeRect(2.5, 2.5, WORLD_W - 5, WORLD_H - 5);
            ctx.restore();
          } else {
            ctx.strokeStyle = 'rgba(168, 85, 247, 0.55)';
            ctx.lineWidth = 4;
            ctx.strokeRect(2, 2, WORLD_W - 4, WORLD_H - 4);
          }

          // Glowing food orbs
          for (const f of cur.foods) {
            ctx.save();
            ctx.shadowColor = f.gold ? '#fbbf24' : '#c084fc';
            ctx.shadowBlur = 10;
            ctx.fillStyle = f.gold ? '#fbbf24' : '#e9d5ff';
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.gold ? 5.6 : 4.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          // Power-ups: 🌀 Open Walls, 🛡️ Shield, 🧲 Magnet
          for (const p of cur.powers) {
            ctx.save();
            ctx.fillStyle = 'rgba(255,255,255,0.09)';
            ctx.beginPath();
            ctx.arc(p.x, p.y, 14, 0, Math.PI * 2);
            ctx.fill();
            ctx.font = '15px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(p.kind === 'portal' ? '🌀' : p.kind === 'shield' ? '🛡️' : '🧲', p.x, p.y + 1);
            ctx.restore();
          }

          // Sporadic Collectible Figures (Beats, Participant Stickers, Profile Photos) — +5 growth!
          const curBonuses = cur.bonuses ?? [];
          if (curBonuses.length > 0) {
            const pulse = 1 + Math.sin(now / 240) * 0.07;
            const r = 15 * pulse;
            const poolAssets = bonusAssetsRef.current;
            const imgCache = bonusImagesRef.current;

            for (const b of curBonuses) {
              const asset =
                poolAssets.length > 0 ? poolAssets[b.assetIdx % poolAssets.length] : undefined;
              const ringColor =
                b.kind === 'beat' ? '#c084fc' : b.kind === 'sticker' ? '#fbbf24' : '#34d399';

              ctx.save();
              ctx.shadowColor = ringColor;
              ctx.shadowBlur = 14;
              ctx.fillStyle = '#15131f';
              ctx.beginPath();
              ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
              ctx.fill();
              ctx.shadowBlur = 0;

              const img = asset?.url ? imgCache.get(asset.url) : undefined;
              if (img && img.complete && img.naturalWidth > 0) {
                ctx.save();
                ctx.beginPath();
                ctx.arc(b.x, b.y, r - 1.2, 0, Math.PI * 2);
                ctx.clip();
                ctx.drawImage(img, b.x - r, b.y - r, r * 2, r * 2);
                ctx.restore();
              } else {
                ctx.font = '15px sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                const fallbackEmoji =
                  asset?.emoji ||
                  (b.kind === 'beat' ? '🎵' : b.kind === 'sticker' ? '🎨' : '🎧');
                ctx.fillText(fallbackEmoji, b.x, b.y + 1);
              }

              ctx.strokeStyle = ringColor;
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
              ctx.stroke();
              ctx.restore();
            }
          }

          // Identify current #1 leader for the floating crown
          const leaderSnake = [...interpSnakes]
            .filter((s) => s.alive)
            .sort((a, b) => b.score - a.score)[0];

          // Smooth 60fps interpolated snakes (with dynamic thickness scaling as they grow!)
          for (const s of interpSnakes) {
            if (!s.alive) continue;
            const head = s.body[0];
            const sizeBoost = Math.min(3.4, Math.max(0, (s.body.length - BABY_LENGTH) * 0.018));
            const isBoosting = !s.isBot && Boolean(boostMapRef.current.get(s.id)) && s.body.length > BOOST_MIN_LEN;

            if (head && s.magnetUntil > now) {
              ctx.save();
              ctx.strokeStyle = 'rgba(192, 132, 252, 0.5)';
              ctx.lineWidth = 1.8;
              ctx.setLineDash([5, 5]);
              ctx.beginPath();
              ctx.arc(head.x, head.y, MAGNET_RADIUS * 0.72, 0, Math.PI * 2);
              ctx.stroke();
              ctx.restore();
            }

            for (let i = s.body.length - 1; i >= 0; i--) {
              const seg = s.body[i];
              const isHead = i === 0;
              const taper = isHead
                ? HEAD_RADIUS + sizeBoost * 0.9
                : Math.max(4.2, SEG_RADIUS + sizeBoost - (i / s.body.length) * (2.2 + sizeBoost * 0.45));
              ctx.save();
              ctx.fillStyle = s.color;
              ctx.globalAlpha = isHead ? 1 : Math.max(0.55, 0.96 - (i / s.body.length) * 0.32);
              if (isHead || isBoosting) {
                ctx.shadowColor = isBoosting ? '#fbbf24' : s.color;
                ctx.shadowBlur = isBoosting ? 20 : 16;
              }
              ctx.beginPath();
              ctx.arc(seg.x, seg.y, taper, 0, Math.PI * 2);
              ctx.fill();
              if (isHead && s.shield) {
                ctx.strokeStyle = '#34d399';
                ctx.lineWidth = 2.6;
                ctx.stroke();
              }
              ctx.restore();
            }

            if (head) {
              const perpX = -Math.sin(s.angle) * (3.5 + sizeBoost * 0.35);
              const perpY = Math.cos(s.angle) * (3.5 + sizeBoost * 0.35);
              const fwdX = Math.cos(s.angle) * (3.4 + sizeBoost * 0.3);
              const fwdY = Math.sin(s.angle) * (3.4 + sizeBoost * 0.3);
              ctx.fillStyle = '#ffffff';
              ctx.beginPath();
              ctx.arc(head.x + fwdX + perpX, head.y + fwdY + perpY, 2.2, 0, Math.PI * 2);
              ctx.arc(head.x + fwdX - perpX, head.y + fwdY - perpY, 2.2, 0, Math.PI * 2);
              ctx.fill();
              if (leaderSnake && leaderSnake.id === s.id && s.score > 0) {
                ctx.font = '13px sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('👑', head.x, Math.max(12, head.y - (24 + sizeBoost)));
              }

              ctx.font = 'bold 11px monospace';
              ctx.textAlign = 'center';
              ctx.fillStyle = '#ffffff';
              ctx.fillText(s.name, head.x, Math.max(14, head.y - 14));
            }
          }

          // Update & draw burst particles
          const parts = particlesRef.current;
          for (let i = parts.length - 1; i >= 0; i--) {
            const p = parts[i];
            p.x += p.vx;
            p.y += p.vy;
            p.vx *= 0.92;
            p.vy *= 0.92;
            p.life -= 1;
            if (p.life <= 0) {
              parts.splice(i, 1);
              continue;
            }
            ctx.save();
            ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          // Update & draw floating score/powerup popups
          const pops = popupsRef.current;
          for (let i = pops.length - 1; i >= 0; i--) {
            const pop = pops[i];
            pop.y -= 0.7;
            pop.life -= 1;
            if (pop.life <= 0) {
              pops.splice(i, 1);
              continue;
            }
            ctx.save();
            ctx.globalAlpha = Math.max(0, pop.life / pop.maxLife);
            ctx.font = 'bold 12px monospace';
            ctx.textAlign = 'center';
            ctx.fillStyle = pop.color;
            ctx.shadowColor = '#000000';
            ctx.shadowBlur = 6;
            ctx.fillText(pop.text, pop.x, pop.y);
            ctx.restore();
          }

          ctx.restore();

          // Compact HUD Minimap (top-right corner during active play)
          if (cur.phase === 'playing') {
            const mmW = 76;
            const mmH = Math.round((WORLD_H / WORLD_W) * mmW);
            const mmX = cssW - mmW - 10;
            const mmY = 10;

            ctx.save();
            ctx.fillStyle = 'rgba(8, 8, 12, 0.72)';
            ctx.strokeStyle = wallsOpen ? 'rgba(56, 189, 248, 0.7)' : 'rgba(255, 255, 255, 0.16)';
            ctx.lineWidth = 1.2;
            ctx.fillRect(mmX, mmY, mmW, mmH);
            ctx.strokeRect(mmX, mmY, mmW, mmH);

            for (const s of interpSnakes) {
              if (!s.alive || !s.body[0]) continue;
              const mx = mmX + (s.body[0].x / WORLD_W) * mmW;
              const my = mmY + (s.body[0].y / WORLD_H) * mmH;
              ctx.fillStyle = s.id === myId ? '#ffffff' : s.color;
              ctx.beginPath();
              ctx.arc(mx, my, s.id === myId ? 2.8 : 2.0, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
          }

          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [myId]);

  // Direct Canvas Touch / Mouse steering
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

  // Wide Mobile Floating-Origin Steering Pad (native touch events — zero iOS drop)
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
    const maxR = 36;
    const angle = Math.atan2(rawDy, rawDx);
    const clamped = Math.min(dist, maxR);
    if (dist >= 5) {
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
      className="fixed inset-0 z-50 flex items-center justify-center p-1.5 sm:p-4 bg-black/90 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="RG Snake Arena"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl rounded-2xl sm:rounded-3xl bg-[#0e0d14] border border-[#a855f7]/35 shadow-[0_24px_80px_rgba(0,0,0,0.95)] p-2.5 sm:p-4 text-white flex flex-col gap-2 max-h-[98dvh] overflow-hidden"
      >
        {/* Compact Top Bar */}
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <Gamepad2 className="w-4 h-4 text-[#fbbf24] shrink-0" />
            <span className="text-xs font-mono font-extrabold uppercase tracking-[0.16em]">
              SNAKE
            </span>
            <span className="text-[10px] font-mono text-zinc-500">
              👑
            </span>
            {wallsVisiblyOpen && (
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/50 text-sky-300">
                {portalSecs > 0 ? `🌀 ${portalSecs}s` : '🌀'}
              </span>
            )}
            {magnetSecs > 0 && (
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-[#a855f7]/25 border border-[#c084fc]/50 text-[#e9d5ff]">
                🧲 {magnetSecs}s
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="inline-flex p-0.5 rounded-full bg-white/[0.05] border border-white/[0.08] text-[10px] font-mono">
              <button
                type="button"
                onClick={() => setPool('room')}
                className={`px-2 py-1 rounded-full inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  pool === 'room' ? 'bg-[#a855f7] text-white font-bold' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Users className="w-3 h-3" />
                <span>Sala</span>
              </button>
              <button
                type="button"
                onClick={() => setPool('global')}
                className={`px-2 py-1 rounded-full inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  pool === 'global' ? 'bg-[#a855f7] text-white font-bold' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Globe className="w-3 h-3" />
                <span>Plaza</span>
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

        {/* Lobby Ready Players + Powers Strip (during play, leaderboard moves to Slither-style corner HUD) */}
        <div className="flex items-center justify-between gap-2 overflow-x-auto [scrollbar-width:none] text-[10px] font-mono shrink-0">
          {snapshot.phase === 'lobby' ? (
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-zinc-500">{readyPlayers.length}/{MAX_PLAYERS}</span>
              {sortedPlayers.map((p, idx) => (
                <span
                  key={p.userId}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border transition-colors ${
                    p.ready
                      ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
                      : 'bg-white/[0.05] border-white/10 text-white'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: SNAKE_COLORS[idx % SNAKE_COLORS.length] }}
                  />
                  <span>{p.name}</span>
                  {p.ready && <Check className="w-2.5 h-2.5 text-emerald-400" />}
                </span>
              ))}
            </div>
          ) : (
            <div className="text-zinc-500 shrink-0">
              {snapshot.snakes.filter((s) => s.alive).length}/{snapshot.snakes.length} 🐍
            </div>
          )}

          <div className="flex items-center gap-2 text-zinc-500 shrink-0">
            <span>🌀10s</span>
            <span className="inline-flex items-center gap-0.5">
              <Shield className="w-3 h-3 text-emerald-400" />1×
            </span>
            <span>🧲5s</span>
          </div>
        </div>

        {/* Large Responsive 60fps Scrolling Arena Stage (tall on phone, wide on desktop) */}
        <div
          ref={stageRef}
          onTouchStart={handleCanvasTouchStart}
          onTouchMove={handleCanvasTouchMove}
          onMouseMove={handleCanvasMouseMove}
          className={`relative w-full h-[56dvh] sm:h-[430px] rounded-2xl overflow-hidden border bg-[#050508] touch-none select-none cursor-crosshair transition-colors ${
            wallsVisiblyOpen
              ? 'border-sky-400/75 shadow-[0_0_20px_rgba(56,189,248,0.28)]'
              : 'border-white/10'
          }`}
        >
          <canvas ref={canvasRef} className="w-full h-full block" />

          {/* Slither.io-style Top-Left Live Ranking (names only, ordered by pellets eaten) */}
          {snapshot.phase === 'playing' && leaderboard.length > 0 && (
            <div className="pointer-events-none select-none absolute top-2.5 left-2.5 z-10 rounded-xl bg-black/45 backdrop-blur-[2px] border border-white/[0.08] px-2.5 py-1.5 max-w-[140px]">
              <ol className="space-y-0.5 text-[10px] font-mono leading-tight">
                {leaderboard.slice(0, 6).map((s, idx) => (
                  <li
                    key={s.id}
                    className={`flex items-center gap-1.5 truncate ${
                      !s.alive
                        ? 'text-zinc-600 line-through'
                        : idx === 0
                          ? 'text-[#fbbf24] font-bold'
                          : s.id === myId
                            ? 'text-white font-bold'
                            : 'text-zinc-200'
                    }`}
                  >
                    <span className="w-2.5 shrink-0 text-[9px] text-zinc-500">
                      {idx === 0 ? '👑' : `${idx + 1}.`}
                    </span>
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: s.color }}
                    />
                    <span className="truncate">{s.name}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {/* Sound toggle */}
          {snapshot.phase === 'playing' && (
            <button
              type="button"
              onClick={() => setSfxMuted((m) => !m)}
              title={sfxMuted ? 'Activar sonido' : 'Silenciar sonido'}
              className="absolute bottom-2.5 left-2.5 z-10 px-2.5 py-1 rounded-full bg-black/50 border border-white/15 text-[11px] font-mono text-zinc-200 hover:bg-black/75 cursor-pointer"
            >
              {sfxMuted ? '🔇' : '🔊'}
            </button>
          )}

          {/* Minimalist Ready-Up Lobby Overlay + Synced 3, 2, 1 Countdown */}
          {snapshot.phase === 'lobby' && (
            <div className="absolute inset-0 bg-black/75 backdrop-blur-[2px] flex flex-col items-center justify-center gap-3 p-4 text-center">
              {countdown !== null ? (
                <div className="flex flex-col items-center justify-center gap-2">
                  <div className="text-7xl sm:text-8xl font-black font-mono text-[#fbbf24] drop-shadow-[0_0_32px_rgba(251,191,36,0.75)] animate-pulse">
                    {countdown}
                  </div>
                </div>
              ) : (
                <>
                  {/* Visual Ready Roster (shows clearly who is Ready and who isn't) */}
                  <div className="w-full max-w-[230px] rounded-2xl bg-black/55 border border-white/[0.08] p-2 space-y-1">
                    {sortedPlayers.map((p, idx) => (
                      <div
                        key={p.userId}
                        className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-xs font-mono ${
                          p.ready
                            ? 'bg-emerald-500/15 text-white'
                            : 'bg-white/[0.03] text-zinc-400'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: SNAKE_COLORS[idx % SNAKE_COLORS.length] }}
                          />
                          <span className="truncate font-bold">{p.name}</span>
                        </div>
                        <span
                          className={`text-[10px] shrink-0 font-bold ${
                            p.ready ? 'text-emerald-400' : 'text-zinc-600'
                          }`}
                        >
                          {p.ready ? '✓ Ready' : '···'}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Single Main Ready Toggle */}
                  <button
                    type="button"
                    onClick={toggleReady}
                    className={`px-8 py-3 rounded-full text-xs font-mono font-extrabold uppercase tracking-wider inline-flex items-center gap-2 shadow-lg transition-all active:scale-95 cursor-pointer ${
                      isReady
                        ? 'bg-emerald-500 hover:bg-emerald-400 text-black shadow-[0_0_24px_rgba(16,185,129,0.45)]'
                        : 'bg-gradient-to-r from-[#a855f7] to-[#7c3aed] hover:from-[#c084fc] hover:to-[#a855f7] text-white shadow-[0_0_24px_rgba(168,85,247,0.45)]'
                    }`}
                  >
                    <Check className="w-4 h-4" />
                    <span>{isReady ? 'Listo ✓' : 'Listo'}</span>
                  </button>

                  {/* Minimal 1-Word Utility Pills */}
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {pool === 'room' && (
                      <button
                        type="button"
                        onClick={() => {
                          onBroadcastInviteRef.current?.({
                            active: true,
                            hostId: myId,
                            hostName: (artistName || 'Artista').slice(0, 14),
                            playerCount: Math.max(1, sortedPlayers.length),
                          });
                          setInviteSent(true);
                          setTimeout(() => setInviteSent(false), 2500);
                        }}
                        className="px-3.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] font-mono text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Users className="w-3 h-3 text-[#c084fc]" />
                        <span>{inviteSent ? 'Enviado ✓' : 'Invitar'}</span>
                      </button>
                    )}
                    {pool === 'room' && (
                      <button
                        type="button"
                        onClick={() => setPool('global')}
                        className="px-3.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] font-mono text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Globe className="w-3 h-3 text-[#fbbf24]" />
                        <span>Plaza</span>
                      </button>
                    )}
                    {isHost && sortedPlayers.length < 2 && (
                      <button
                        type="button"
                        onClick={() => startMatch(true)}
                        className="px-3.5 py-1.5 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-[11px] font-mono text-zinc-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        <span>Bots</span>
                      </button>
                    )}
                  </div>
                </>
              )}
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
                    Crea cuenta para guardar {mySnake.score} pts 🏆 →
                  </Link>
                ) : (
                  <div className="text-xs font-mono text-zinc-400">
                    +{mySnake.score} pts{snapshot.winnerId === myId ? ' · 🏆 +1' : ''}
                  </div>
                )
              )}
              {isHost && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => startMatch(sortedPlayers.length < 2)}
                    className="px-5 py-2.5 rounded-full bg-gradient-to-r from-[#a855f7] to-[#7c3aed] text-white text-xs font-mono font-extrabold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Revancha</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      broadcastSnapshot({
                        matchId: '',
                        phase: 'lobby',
                        snakes: [],
                        foods: [],
                        powers: [],
                        bonuses: [],
                        portalUntil: 0,
                        winnerId: null,
                        winnerName: null,
                        tick: 0,
                      })
                    }
                    className="px-4 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-xs font-mono text-white cursor-pointer"
                  >
                    Sala
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Mobile Wide Floating-Origin Steering Pad + Turbo Boost Button */}
        <div className="sm:hidden shrink-0 select-none flex items-stretch gap-2">
          <div
            ref={padRef}
            onTouchStart={handlePadTouchStart}
            onTouchMove={handlePadTouchMove}
            onTouchEnd={handlePadTouchEnd}
            onTouchCancel={handlePadTouchEnd}
            className="relative flex-1 h-28 rounded-2xl bg-gradient-to-b from-[#171324] to-[#0d0c13] border border-[#a855f7]/35 shadow-[inset_0_0_28px_rgba(168,85,247,0.14)] touch-none overflow-hidden flex items-center justify-center"
          >
            {!padVisual.active && (
              <div className="text-center pointer-events-none px-4">
                <div className="text-xs font-mono font-bold text-[#e9d5ff]">
                  360° · Desliza aquí
                </div>
              </div>
            )}

            {padVisual.active && (
              <>
                <div
                  style={{
                    left: padVisual.ox - 42,
                    top: padVisual.oy - 42,
                  }}
                  className="absolute w-[84px] h-[84px] rounded-full border-2 border-[#a855f7]/55 bg-[#a855f7]/10 pointer-events-none"
                />
                <div
                  style={{
                    left: padVisual.ox + padVisual.dx - 18,
                    top: padVisual.oy + padVisual.dy - 18,
                  }}
                  className="absolute w-9 h-9 rounded-full bg-gradient-to-br from-[#a855f7] to-[#7c3aed] border-2 border-white/60 shadow-[0_0_20px_rgba(168,85,247,0.8)] pointer-events-none"
                />
              </>
            )}
          </div>
          <button
            type="button"
            onTouchStart={(e) => {
              e.preventDefault();
              setMyBoost(true);
            }}
            onTouchEnd={(e) => {
              e.preventDefault();
              setMyBoost(false);
            }}
            onTouchCancel={() => setMyBoost(false)}
            onMouseDown={() => setMyBoost(true)}
            onMouseUp={() => setMyBoost(false)}
            onMouseLeave={() => setMyBoost(false)}
            className={`w-20 h-28 rounded-2xl border font-mono font-black text-xs flex flex-col items-center justify-center gap-1 touch-none transition-all ${
              boosting
                ? 'bg-amber-400 text-black border-amber-300 shadow-[0_0_20px_rgba(251,191,36,0.7)] scale-95'
                : 'bg-[#171324] text-amber-300 border-amber-400/35'
            }`}
          >
            <span className="text-xl">⚡</span>
            <span>TURBO</span>
          </button>
        </div>

        <div className="hidden sm:block text-center text-[10px] font-mono text-zinc-500 shrink-0">
          Mouse · Flechas · WASD · Espacio (⚡ Turbo)
        </div>
      </div>
    </div>
  );
}
