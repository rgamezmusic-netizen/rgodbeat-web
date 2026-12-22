"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  AudioLines,
  Camera,
  Check,
  Clock,
  Crown,
  Flag,
  Gamepad2,
  Loader2,
  Lock,
  LockOpen,
  LogOut,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minus,
  Monitor,
  MonitorOff,
  Music2,
  Pause,
  Pencil,
  Play,
  Plus,
  Send,
  Share2,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Sticker,
  Trash2,
  Tv,
  Upload,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import {
  MAX_VIP_ROOM_SIZE,
  type RgActiveRoomSummary,
  type RgRoom,
  type RgRoomBeatItem,
  type RgRoomMember,
  type RgRoomMessage,
  type RgRoomSize,
  type RgUserSticker,
} from '@/lib/rooms/types';
import { RgStickerCreatorModal } from './RgStickerCreatorModal';
import {
  RgSnakeArena,
  type SnakeBonusAsset,
  type SnakeInviteSignal,
} from './minigames/RgSnakeArena';
import { RG_AVATAR_BADGES, resolveAvatarBadge, toBadgeAvatarValue } from '@/lib/rooms/badges';
import { compressTrackIfNeeded } from '@/lib/rooms/audioCompressor';
import { extractYouTubeVideoId } from '@/lib/rooms/moderation';
import { useRoomVoice } from '@/lib/rooms/useRoomVoice';
import { useRoomScreenShare } from '@/lib/rooms/useRoomScreenShare';

interface RgRoomLiveSample {
  id: string;
  expMs: number;
  ext: string;
  bucketTag?: 'room' | 'masters';
  roomId: string;
  ownerId: string;
  ownerName: string;
  title: string;
  streamUrl: string;
}

interface RgRoomsClientProps {
  currentUserId: string;
  initialArtistName: string;
  initialAvatarUrl?: string | null;
  initialIsVip?: boolean;
  initialIsGuest?: boolean;
  beats?: RgRoomBeatItem[];
}

async function compressProfileAvatar(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  try {
    const size = 160;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas no disponible');

    // Render photo as a crisp glossy circular die-cut sticker-icon (160x160 WebP ~10 KB)
    const pad = 8;
    const r = size / 2 - pad;
    const cx = size / 2;
    const cy = size / 2;

    // Outer white/purple sticker rim
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();

    // Inner clipped vibrant photo
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    const side = Math.min(bmp.width, bmp.height);
    const sx = (bmp.width - side) / 2;
    const sy = (bmp.height - side) / 2;
    ctx.filter = 'contrast(1.12) saturate(1.18) brightness(1.03)';
    ctx.drawImage(bmp, sx, sy, side, side, pad, pad, r * 2, r * 2);
    ctx.filter = 'none';

    // Subtle collectible glossy sheen
    const gloss = ctx.createLinearGradient(pad, pad, size - pad, size - pad);
    gloss.addColorStop(0, 'rgba(255,255,255,0.26)');
    gloss.addColorStop(0.4, 'rgba(255,255,255,0)');
    gloss.addColorStop(1, 'rgba(168,85,247,0.18)');
    ctx.fillStyle = gloss;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', 0.78)
    );
    if (blob && blob.type === 'image/webp') return blob;
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!png) throw new Error('No se pudo comprimir el icono.');
    return png;
  } finally {
    bmp.close();
  }
}

const REACTION_EMOJIS = ['🔥', '🎤', '💯', '🎹', '⚡'] as const;
const ICEBREAKERS = [
  '¿En qué andan? 🎤',
  'Manda un sticker 🔥',
  '¿Quién pa’ collab? 🎹',
] as const;

export function RgRoomsClient({
  currentUserId,
  initialArtistName,
  initialAvatarUrl = null,
  initialIsVip = false,
  initialIsGuest = false,
  beats = [],
}: RgRoomsClientProps) {
  const [actorId, setActorId] = useState<string>(currentUserId);
  const [artistName, setArtistName] = useState<string>(initialArtistName);
  const [guestNameInput, setGuestNameInput] = useState<string>(initialArtistName);
  const [isGuest, setIsGuest] = useState<boolean>(initialIsGuest);
  const [signupPromptReason, setSignupPromptReason] = useState<string | null>(null);
  const [selectedSize, setSelectedSize] = useState<RgRoomSize>(3);
  const [usePasscode, setUsePasscode] = useState(false);
  const [createPasscode, setCreatePasscode] = useState('');
  const [lockedRoomPrompt, setLockedRoomPrompt] = useState<RgActiveRoomSummary | null>(null);
  const [joinPasscodeDraft, setJoinPasscodeDraft] = useState('');
  const [isVip, setIsVip] = useState<boolean>(initialIsVip);
  const [myAvatarUrl, setMyAvatarUrl] = useState<string | null>(initialAvatarUrl);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [room, setRoom] = useState<RgRoom | null>(null);
  const [activeRooms, setActiveRooms] = useState<RgActiveRoomSummary[]>([]);
  const [members, setMembers] = useState<RgRoomMember[]>([]);
  const [messages, setMessages] = useState<RgRoomMessage[]>([]);
  const [isLoadingInitial, setIsLoadingInitial] = useState(true);
  const [isJoining, setIsJoining] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [showStickerModal, setShowStickerModal] = useState(false);
  const [showSnakeGame, setShowSnakeGame] = useState(false);
  const [snakeInvite, setSnakeInvite] = useState<SnakeInviteSignal | null>(null);
  const [showAvatarPicker, setShowAvatarPicker] = useState(false);
  const [savedStickersForAvatar, setSavedStickersForAvatar] = useState<RgUserSticker[]>([]);
  const [reportTarget, setReportTarget] = useState<RgRoomMessage | null>(null);
  const [isReporting, setIsReporting] = useState(false);
  const [reportNotice, setReportNotice] = useState<string | null>(null);
  const [mutedUserIds, setMutedUserIds] = useState<string[]>([]);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [copiedObs, setCopiedObs] = useState(false);
  const [typingArtist, setTypingArtist] = useState<string | null>(null);
  const [floatingReactions, setFloatingReactions] = useState<
    Array<{ id: string; emoji: string; leftPct: number; topPct: number }>
  >([]);
  const [clockMs, setClockMs] = useState<number>(0);

  // VIP Room Rename state
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [isSavingName, setIsSavingName] = useState(false);

  // Synced Beat Player state
  const [showBeatPicker, setShowBeatPicker] = useState(false);
  const [activeBeat, setActiveBeat] = useState<RgRoomBeatItem | null>(null);
  const [beatPlaying, setBeatPlaying] = useState(false);
  const [beatNeedsUnlock, setBeatNeedsUnlock] = useState(false);
  const [beatChangedBy, setBeatChangedBy] = useState<string | null>(null);
  const beatAudioRef = useRef<HTMLAudioElement | null>(null);

  // Ephemeral Live Sample state (owner-only Play/Pause/Remove; deleted on remove/leave)
  const [activeSample, setActiveSample] = useState<RgRoomLiveSample | null>(null);
  const [samplePlaying, setSamplePlaying] = useState(false);
  const [sampleNeedsUnlock, setSampleNeedsUnlock] = useState(false);
  const [sampleRemainingSec, setSampleRemainingSec] = useState<number>(600);
  const [isUploadingSample, setIsUploadingSample] = useState(false);
  const [sampleUploadStatus, setSampleUploadStatus] = useState<string | null>(null);
  const [sampleUploadProgress, setSampleUploadProgress] = useState<number>(0);
  const [playingYoutubeMsgId, setPlayingYoutubeMsgId] = useState<string | null>(null);
  const [roomYoutube, setRoomYoutube] = useState<{
    videoId: string;
    sharedBy: string;
    approvedBy: string;
  } | null>(null);
  const [roomYoutubeMinimized, setRoomYoutubeMinimized] = useState(false);
  const [delegatedHostId, setDelegatedHostId] = useState<string | null>(null);
  const [showHostTransfer, setShowHostTransfer] = useState(false);
  const [kickingUserId, setKickingUserId] = useState<string | null>(null);
  const [isResizingRoom, setIsResizingRoom] = useState(false);
  const [screenMinimized, setScreenMinimized] = useState(false);
  const sampleAudioRef = useRef<HTMLAudioElement | null>(null);
  const sampleInputRef = useRef<HTMLInputElement>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const hostUserIdRef = useRef<string>('');

  const hostUserId =
    delegatedHostId && members.some((m) => m.user_id === delegatedHostId)
      ? delegatedHostId
      : room?.created_by && members.some((m) => m.user_id === room.created_by)
      ? room.created_by
      : members[0]?.user_id || '';
  const isRoomHost = Boolean(actorId && hostUserId && actorId === hostUserId);

  // Lightweight pool of beat covers, participant stickers & profile photos for sporadic Snake collectibles
  const snakeBonusAssets = useMemo<SnakeBonusAsset[]>(() => {
    const out: SnakeBonusAsset[] = [];
    const seen = new Set<string>();

    let beatCount = 0;
    for (const b of beats) {
      if (beatCount >= 6) break;
      if (b.cover && !seen.has(b.cover)) {
        seen.add(b.cover);
        out.push({ kind: 'beat', url: b.cover });
        beatCount++;
      }
    }

    let stickerCount = 0;
    for (const m of messages) {
      if (stickerCount >= 6) break;
      if (m.sticker_url && !seen.has(m.sticker_url)) {
        seen.add(m.sticker_url);
        out.push({ kind: 'sticker', url: m.sticker_url });
        stickerCount++;
      }
    }
    for (const s of savedStickersForAvatar) {
      if (stickerCount >= 6) break;
      if (s.public_url && !seen.has(s.public_url)) {
        seen.add(s.public_url);
        out.push({ kind: 'sticker', url: s.public_url });
        stickerCount++;
      }
    }

    let avatarCount = 0;
    const rawAvatars: Array<string | null | undefined> = [
      myAvatarUrl,
      ...members.map((m) => m.avatar_url),
    ];
    for (const raw of rawAvatars) {
      if (avatarCount >= 6) break;
      if (!raw || seen.has(raw)) continue;
      seen.add(raw);
      const badge = resolveAvatarBadge(raw);
      if (badge) {
        out.push({ kind: 'avatar', emoji: badge.emoji });
      } else {
        out.push({ kind: 'avatar', url: raw });
      }
      avatarCount++;
    }

    return out;
  }, [beats, messages, savedStickersForAvatar, members, myAvatarUrl]);

  useEffect(() => {
    hostUserIdRef.current = hostUserId;
  }, [hostUserId]);

  const voice = useRoomVoice({
    roomId: room?.id ?? null,
    actorId,
    artistName: artistName || 'Artista',
  });

  const screenShare = useRoomScreenShare({
    roomId: room?.id ?? null,
    actorId,
    artistName: artistName || 'Artista',
    isHost: isRoomHost,
  });

  const { stopLocalMic } = voice;
  const { stopSharing: stopScreenSharing } = screenShare;

  // Bind active local or remote screen-share video stream to <video> (always muted here —
  // remote audio plays reliably via useRoomScreenShare's dedicated <audio> element on iOS/Android!)
  useEffect(() => {
    const videoEl = screenVideoRef.current;
    if (!videoEl) return;
    const stream = screenShare.isSharing ? screenShare.localStream : screenShare.remoteStream;
    if (videoEl.srcObject !== stream) {
      videoEl.srcObject = stream;
    }
    if (!stream) return;
    videoEl.muted = true;
    void videoEl.play().catch(() => {});
  }, [screenShare.isSharing, screenShare.localStream, screenShare.remoteStream, screenMinimized]);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingCooldownRef = useRef<boolean>(false);

  useEffect(() => {
    const syncClock = () => setClockMs(Date.now());
    const initTimer = setTimeout(syncClock, 0);
    const interval = setInterval(syncClock, 60_000);
    return () => {
      clearTimeout(initTimer);
      clearInterval(interval);
    };
  }, []);

  // Stop beat & sample playback cleanly when leaving a room or unmounting
  useEffect(() => {
    if (!room) {
      if (beatAudioRef.current) beatAudioRef.current.pause();
      if (sampleAudioRef.current) sampleAudioRef.current.pause();
    }
  }, [room]);

  // Active presence heartbeat (45s while visible) + instant sendBeacon leave on tab/browser close
  useEffect(() => {
    if (!room?.id) {
      // In lobby: refresh live channels list every 25s while visible so counts stay accurate
      const refreshLobby = () => {
        if (document.hidden) return;
        fetch('/api/rooms/join', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (Array.isArray(d?.activeRooms)) setActiveRooms(d.activeRooms);
          })
          .catch(() => {});
      };
      const lobbyTimer = setInterval(refreshLobby, 25_000);
      return () => clearInterval(lobbyTimer);
    }

    const activeRoomId = room.id;
    const sendHeartbeat = () => {
      if (document.hidden) return;
      void fetch('/api/rooms/join', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: activeRoomId }),
      }).catch(() => {});
    };

    const handleVisibility = () => {
      if (!document.hidden) sendHeartbeat();
    };

    sendHeartbeat();
    const hbTimer = setInterval(sendHeartbeat, 45_000);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      clearInterval(hbTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [room?.id]);

  useEffect(() => {
    if (!showAvatarPicker || isGuest) return;
    fetch('/api/rooms/stickers', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.stickers)) setSavedStickersForAvatar(d.stickers);
      })
      .catch(() => {});
  }, [showAvatarPicker, isGuest]);

  const handleSelectSavedStickerAsAvatar = async (sticker: RgUserSticker) => {
    setMyAvatarUrl(sticker.public_url);
    setShowAvatarPicker(false);
    setMembers((prev) =>
      prev.map((m) => (m.user_id === actorId ? { ...m, avatar_url: sticker.public_url } : m))
    );
    try {
      await fetch('/api/rooms/avatar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ savedStickerId: sticker.id }),
      });
      void channelRef.current?.send({
        type: 'broadcast',
        event: 'members_changed',
        payload: { userId: actorId },
      });
    } catch {
      // non-blocking
    }
  };

  const handleSelectBadge = async (badgeId: string) => {
    const nextUrl = toBadgeAvatarValue(badgeId);
    setMyAvatarUrl(nextUrl);
    setShowAvatarPicker(false);
    setMembers((prev) =>
      prev.map((m) => (m.user_id === actorId ? { ...m, avatar_url: nextUrl } : m))
    );
    // Persist on server if already signed in or seated as guest
    if (!isGuest || room) {
      try {
        await fetch('/api/rooms/avatar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ badgeId }),
        });
        void channelRef.current?.send({
          type: 'broadcast',
          event: 'members_changed',
          payload: { userId: actorId },
        });
      } catch {
        // non-blocking
      }
    }
  };

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isUploadingAvatar) return;
    setIsUploadingAvatar(true);
    setError(null);
    try {
      const compressed = await compressProfileAvatar(file);
      const form = new FormData();
      form.append(
        'file',
        compressed,
        compressed.type === 'image/webp' ? 'avatar.webp' : 'avatar.png'
      );
      const res = await fetch('/api/rooms/avatar', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok || !data?.avatarUrl) {
        throw new Error(data?.error || 'No se pudo actualizar tu icono.');
      }
      setMyAvatarUrl(data.avatarUrl);
      setMembers((prev) =>
        prev.map((m) =>
          m.user_id === currentUserId ? { ...m, avatar_url: data.avatarUrl } : m
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error subiendo icono.');
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const applySamplePlayback = useCallback(
    (sample: RgRoomLiveSample | null, shouldPlay: boolean) => {
      const audio = sampleAudioRef.current;
      if (!sample) {
        if (audio) {
          audio.pause();
          audio.removeAttribute('src');
        }
        setActiveSample(null);
        setSamplePlaying(false);
        setSampleNeedsUnlock(false);
        return;
      }
      setActiveSample(sample);
      if (audio) {
        const nextSrc = `${window.location.origin}${sample.streamUrl}`;
        if (audio.src !== nextSrc) {
          audio.src = nextSrc;
          audio.currentTime = 0;
        }
        if (shouldPlay) {
          // Exclusive playback: pause catalog beat & YouTube player
          if (beatAudioRef.current) {
            beatAudioRef.current.pause();
          }
          setBeatPlaying(false);
          setPlayingYoutubeMsgId(null);
          setRoomYoutube(null);
          audio
            .play()
            .then(() => {
              setSamplePlaying(true);
              setSampleNeedsUnlock(false);
            })
            .catch(() => {
              setSamplePlaying(false);
              setSampleNeedsUnlock(true);
            });
        } else {
          audio.pause();
          setSamplePlaying(false);
          setSampleNeedsUnlock(false);
        }
      } else {
        setSamplePlaying(shouldPlay);
      }
    },
    []
  );

  const deleteSampleFromServer = useCallback(async (sample: RgRoomLiveSample | null) => {
    if (!sample || sample.ownerId !== currentUserId) return;
    try {
      await fetch(
        `/api/rooms/sample?roomId=${encodeURIComponent(sample.roomId)}&expMs=${sample.expMs}&sampleId=${encodeURIComponent(sample.id)}&ext=${encodeURIComponent(sample.ext)}&b=${sample.bucketTag || 'room'}`,
        { method: 'DELETE' }
      );
    } catch {
      // ignore cleanup errors
    }
  }, [currentUserId]);

  // Live 10-minute auto-expiration countdown for active ephemeral track
  useEffect(() => {
    if (!activeSample?.expMs) return;
    const tick = () => {
      const secs = Math.max(0, Math.ceil((activeSample.expMs - Date.now()) / 1000));
      setSampleRemainingSec(secs);
      if (secs <= 0) {
        const expired = activeSample;
        applySamplePlayback(null, false);
        if (expired.ownerId === currentUserId) {
          void channelRef.current?.send({
            type: 'broadcast',
            event: 'sample_sync',
            payload: { userId: currentUserId, sample: null, isPlaying: false },
          });
          void deleteSampleFromServer(expired);
        }
      }
    };
    const init = setTimeout(tick, 0);
    const interval = setInterval(tick, 1000);
    return () => {
      clearTimeout(init);
      clearInterval(interval);
    };
  }, [activeSample, currentUserId, applySamplePlayback, deleteSampleFromServer]);

  const handleUploadSample = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    e.target.value = '';
    if (!rawFile || !room || isUploadingSample) return;
    if (rawFile.size > 80 * 1024 * 1024) {
      setError('El archivo supera 80 MB. Usa un MP3 o WAV más corto.');
      return;
    }
    setIsUploadingSample(true);
    setShowBeatPicker(false);
    setError(null);
    setSampleUploadProgress(6);
    setSampleUploadStatus(
      rawFile.size > 9.5 * 1024 * 1024 ? 'Optimizando audio para la sala...' : 'Preparando track...'
    );
    try {
      // Auto-compress large audio (> 9.5 MB) right in the browser with live progress
      const { file } = await compressTrackIfNeeded(rawFile, (pct, stage) => {
        setSampleUploadProgress(pct);
        setSampleUploadStatus(stage);
      });
      setSampleUploadProgress(80);
      setSampleUploadStatus('Subiendo track a la sala...');

      // Remove any previous sample owned by this user first
      if (activeSample && activeSample.ownerId === currentUserId) {
        await deleteSampleFromServer(activeSample);
      }
      // Pause any catalog beat or YouTube video while showing a sample
      applyBeatPlayback(null, false);
      setPlayingYoutubeMsgId(null);

      const cleanTitle = rawFile.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Track en vivo';
      let uploadedSample: Omit<RgRoomLiveSample, 'ownerName'> | null = null;

      // 1. Try direct presigned PUT to R2 (supports up to 10 MB on Vercel production cleanly)
      try {
        const preRes = await fetch('/api/rooms/sample', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            roomId: room.id,
            title: cleanTitle,
            mimeType: file.type,
            fileName: file.name,
            sizeBytes: file.size,
          }),
        });
        const preData = await preRes.json();
        if (!preRes.ok) {
          throw new Error(preData?.error || 'No se pudo preparar la subida.');
        }
        if (preData?.uploadUrl && preData?.sample) {
          const putRes = await fetch(preData.uploadUrl, {
            method: 'PUT',
            headers: { 'Content-Type': preData.contentType || file.type || 'audio/mpeg' },
            body: file,
          });
          if (putRes.ok) {
            uploadedSample = preData.sample;
          }
        }
      } catch (preErr) {
        // Fall through to FormData upload if direct PUT is blocked by R2 CORS
        if (preErr instanceof Error && /máximo|Formato|sala|Espera/i.test(preErr.message)) {
          throw preErr;
        }
      }

      // 2. Automatic fallback through API route (works immediately even without R2 PUT CORS)
      if (!uploadedSample) {
        const form = new FormData();
        form.append('roomId', room.id);
        form.append('title', cleanTitle);
        form.append('file', file);

        const res = await fetch('/api/rooms/sample', { method: 'POST', body: form });
        const data = await res.json();
        if (!res.ok || !data?.sample) {
          throw new Error(data?.error || 'No se pudo subir el track.');
        }
        uploadedSample = data.sample;
      }

      const nextSample: RgRoomLiveSample = {
        ...uploadedSample!,
        ownerName: initialArtistName,
      };
      setSampleUploadProgress(100);
      applySamplePlayback(nextSample, true);
      void channelRef.current?.send({
        type: 'broadcast',
        event: 'sample_sync',
        payload: {
          userId: currentUserId,
          sample: nextSample,
          isPlaying: true,
        },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error subiendo sample.');
    } finally {
      setIsUploadingSample(false);
      setSampleUploadStatus(null);
      setSampleUploadProgress(0);
    }
  };

  const handleToggleSamplePlay = () => {
    if (!activeSample || activeSample.ownerId !== currentUserId) return;
    const nextPlay = !samplePlaying;
    applySamplePlayback(activeSample, nextPlay);
    void channelRef.current?.send({
      type: 'broadcast',
      event: 'sample_sync',
      payload: {
        userId: currentUserId,
        sample: activeSample,
        isPlaying: nextPlay,
      },
    });
  };

  const handleRemoveSample = async () => {
    if (!activeSample || activeSample.ownerId !== currentUserId) return;
    const toDelete = activeSample;
    applySamplePlayback(null, false);
    void channelRef.current?.send({
      type: 'broadcast',
      event: 'sample_sync',
      payload: {
        userId: currentUserId,
        sample: null,
        isPlaying: false,
      },
    });
    await deleteSampleFromServer(toDelete);
  };

  const spawnReaction = useCallback((emoji: string) => {
    const id = `${Math.random().toString(36).slice(2, 9)}`;
    const leftPct = 22 + Math.round(Math.random() * 56);
    const topPct = 24 + Math.round(Math.random() * 42);
    setFloatingReactions((prev) => [...prev.slice(-10), { id, emoji, leftPct, topPct }]);
    setTimeout(() => {
      setFloatingReactions((prev) => prev.filter((r) => r.id !== id));
    }, 1500);
  }, []);

  const handleTriggerReaction = (emoji: string) => {
    spawnReaction(emoji);
    void channelRef.current?.send({
      type: 'broadcast',
      event: 'reaction',
      payload: { emoji, userId: actorId },
    });
  };

  const applyBeatPlayback = useCallback(
    (beat: RgRoomBeatItem | null, shouldPlay: boolean) => {
      const audio = beatAudioRef.current;
      if (!beat) {
        if (audio) {
          audio.pause();
          audio.removeAttribute('src');
        }
        setActiveBeat(null);
        setBeatPlaying(false);
        setBeatNeedsUnlock(false);
        return;
      }
      setActiveBeat(beat);
      if (audio) {
        if (audio.src !== beat.previewUrl) {
          audio.src = beat.previewUrl;
          audio.currentTime = 0;
        }
        if (shouldPlay) {
          // Exclusive playback: pause live sample & YouTube player
          if (sampleAudioRef.current) {
            sampleAudioRef.current.pause();
          }
          setSamplePlaying(false);
          setSampleNeedsUnlock(false);
          setPlayingYoutubeMsgId(null);
          setRoomYoutube(null);
          audio
            .play()
            .then(() => {
              setBeatPlaying(true);
              setBeatNeedsUnlock(false);
            })
            .catch(() => {
              setBeatPlaying(false);
              setBeatNeedsUnlock(true);
            });
        } else {
          audio.pause();
          setBeatPlaying(false);
          setBeatNeedsUnlock(false);
        }
      } else {
        setBeatPlaying(shouldPlay);
      }
    },
    []
  );

  const handleSelectBeat = (beat: RgRoomBeatItem) => {
    setShowBeatPicker(false);
    setBeatChangedBy(artistName || 'Artista');
    applyBeatPlayback(beat, true);
    void channelRef.current?.send({
      type: 'broadcast',
      event: 'beat_sync',
      payload: {
        userId: actorId,
        artistName: artistName || 'Artista',
        beat,
        isPlaying: true,
      },
    });
  };

  const handleToggleBeatPlay = () => {
    if (!activeBeat) return;
    const nextPlay = !beatPlaying;
    applyBeatPlayback(activeBeat, nextPlay);
    void channelRef.current?.send({
      type: 'broadcast',
      event: 'beat_sync',
      payload: {
        userId: actorId,
        artistName: artistName || 'Artista',
        beat: activeBeat,
        isPlaying: nextPlay,
      },
    });
  };

  const handleStopBeat = () => {
    applyBeatPlayback(null, false);
    setBeatChangedBy(null);
    void channelRef.current?.send({
      type: 'broadcast',
      event: 'beat_sync',
      payload: {
        userId: actorId,
        artistName: artistName || 'Artista',
        beat: null,
        isPlaying: false,
      },
    });
  };

  const handlePlayYouTube = useCallback((msgId: string) => {
    // Exclusive playback: pause any active room beat or live sample
    if (beatAudioRef.current) {
      beatAudioRef.current.pause();
    }
    setBeatPlaying(false);
    if (sampleAudioRef.current) {
      sampleAudioRef.current.pause();
    }
    setSamplePlaying(false);
    setSampleNeedsUnlock(false);
    setPlayingYoutubeMsgId(msgId);
  }, []);

  const handleHostApproveYouTube = useCallback(
    (videoId: string, sharedBy: string) => {
      if (!isRoomHost) return;
      applyBeatPlayback(null, false);
      applySamplePlayback(null, false);
      setPlayingYoutubeMsgId(null);
      const next = {
        videoId,
        sharedBy,
        approvedBy: artistName || 'Host',
      };
      setRoomYoutube(next);
      setRoomYoutubeMinimized(false);
      void channelRef.current?.send({
        type: 'broadcast',
        event: 'yt_sync',
        payload: {
          hostId: actorId,
          videoId,
          sharedBy,
          approvedBy: next.approvedBy,
        },
      });
    },
    [isRoomHost, applyBeatPlayback, applySamplePlayback, artistName, actorId]
  );

  const handleHostStopYouTube = useCallback(() => {
    if (!isRoomHost) return;
    setRoomYoutube(null);
    setRoomYoutubeMinimized(false);
    void channelRef.current?.send({
      type: 'broadcast',
      event: 'yt_sync',
      payload: { hostId: actorId, videoId: null },
    });
  }, [isRoomHost, actorId]);

  const handleTransferHost = useCallback(
    (targetMember: RgRoomMember) => {
      if (!isRoomHost || targetMember.user_id === actorId) return;
      screenShare.stopSharing();
      setDelegatedHostId(targetMember.user_id);
      setShowHostTransfer(false);
      void channelRef.current?.send({
        type: 'broadcast',
        event: 'host_transferred',
        payload: {
          fromHostId: actorId,
          toHostId: targetMember.user_id,
          toArtistName: targetMember.artist_name,
        },
      });
    },
    [isRoomHost, actorId, screenShare]
  );

  const handleKickMember = useCallback(
    async (targetMember: RgRoomMember) => {
      if (!room || !isRoomHost || targetMember.user_id === actorId || kickingUserId) return;
      setKickingUserId(targetMember.user_id);
      setError(null);
      try {
        const res = await fetch('/api/rooms/join', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'kick',
            roomId: room.id,
            targetUserId: targetMember.user_id,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'No se pudo sacar al usuario.');
        }
        if (data?.room) setRoom(data.room);
        if (Array.isArray(data?.members)) setMembers(data.members);
        void channelRef.current?.send({
          type: 'broadcast',
          event: 'member_kicked',
          payload: { hostId: actorId, targetUserId: targetMember.user_id },
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudo sacar al usuario.');
      } finally {
        setKickingUserId(null);
      }
    },
    [room, isRoomHost, actorId, kickingUserId]
  );

  const handleResizeRoom = useCallback(
    async (nextSize: number) => {
      if (!room || !isRoomHost || isResizingRoom) return;
      const maxAllowed = isVip ? MAX_VIP_ROOM_SIZE : 6;
      const minAllowed = Math.max(2, members.length);
      if (nextSize < minAllowed || nextSize > maxAllowed || nextSize === room.room_size) return;

      setIsResizingRoom(true);
      setError(null);
      try {
        const res = await fetch('/api/rooms/join', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'resize',
            roomId: room.id,
            roomSize: nextSize,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'No se pudo cambiar la capacidad.');
        }
        if (data?.room) setRoom(data.room);
        void channelRef.current?.send({
          type: 'broadcast',
          event: 'room_resized',
          payload: { roomSize: nextSize },
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudo cambiar la capacidad.');
      } finally {
        setIsResizingRoom(false);
      }
    },
    [room, isRoomHost, isResizingRoom, isVip, members.length]
  );

  const handleDraftChange = useCallback(
    (val: string) => {
      setDraft(val);
      if (val.trim() && !typingCooldownRef.current) {
        typingCooldownRef.current = true;
        setTimeout(() => {
          typingCooldownRef.current = false;
        }, 1400);
        void channelRef.current?.send({
          type: 'broadcast',
          event: 'typing',
          payload: { userId: actorId, artistName: artistName || 'Artista' },
        });
      }
    },
    [actorId, artistName]
  );

  const handleCopyInvite = async () => {
    try {
      const url = `${window.location.origin}/rooms`;
      await navigator.clipboard.writeText(url);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyObsLink = async () => {
    if (!room?.id) return;
    try {
      const url = `${window.location.origin}/rooms/overlay/${room.id}`;
      await navigator.clipboard.writeText(url);
      setCopiedObs(true);
      setTimeout(() => setCopiedObs(false), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  const formatRemaining48h = (expiresAt: string) => {
    if (!clockMs) return '48h';
    const diffMs = Math.max(0, new Date(expiresAt).getTime() - clockMs);
    const hrs = Math.floor(diffMs / 3_600_000);
    const mins = Math.floor((diffMs % 3_600_000) / 60_000);
    return hrs > 0 ? `${hrs}h` : `${mins}m`;
  };

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  // Reconnect cleanly if user is already seated in an active room
  useEffect(() => {
    let active = true;
    fetch('/api/rooms/join', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (typeof data.isGuest === 'boolean') setIsGuest(data.isGuest);
        if (typeof data.actorId === 'string' && data.actorId) setActorId(data.actorId);
        if (typeof data.artistName === 'string' && data.artistName) {
          setArtistName(data.artistName);
          setGuestNameInput((prev) => prev || data.artistName);
        }
        if (Array.isArray(data.activeRooms)) setActiveRooms(data.activeRooms);
        if (typeof data.entitlement?.isVip === 'boolean') {
          setIsVip(data.entitlement.isVip);
        }
        if (!data.active || !data.room) return;
        setRoom(data.room);
        setMembers(data.members || []);
        setMessages((data.messages || []).slice(-40));
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoadingInitial(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const refreshActiveRoomState = useCallback(async () => {
    try {
      const res = await fetch('/api/rooms/join', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.active && data.room) {
        setRoom(data.room);
        setMembers(data.members || []);
      }
    } catch {
      // ignore transient network glitches
    }
  }, []);

  // Single scoped Supabase Realtime subscription for the active room; unsubscribes on leave/unmount
  useEffect(() => {
    if (!room?.id) return;
    const supabase = createClient();
    const channel = supabase
      .channel(`rg-room:${room.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'rg_room_messages',
          filter: `room_id=eq.${room.id}`,
        },
        (payload) => {
          const incoming = payload.new as RgRoomMessage;
          setMessages((prev) =>
            prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming].slice(-40)
          );
          setTimeout(scrollToBottom, 40);
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'rg_room_messages',
          filter: `room_id=eq.${room.id}`,
        },
        (payload) => {
          const removedId = (payload.old as { id?: string })?.id;
          if (!removedId) return;
          setMessages((prev) => prev.filter((m) => m.id !== removedId));
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'rg_room_members',
          filter: `room_id=eq.${room.id}`,
        },
        () => {
          void refreshActiveRoomState();
        }
      )
      .on('broadcast', { event: 'new_message' }, ({ payload }) => {
        const incoming = payload as RgRoomMessage | null;
        if (!incoming?.id) return;
        setMessages((prev) =>
          prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming].slice(-40)
        );
        setTimeout(scrollToBottom, 40);
      })
      .on('broadcast', { event: 'delete_message' }, ({ payload }) => {
        const removedId = (payload as { id?: string })?.id;
        if (!removedId) return;
        setMessages((prev) => prev.filter((m) => m.id !== removedId));
      })
      .on('broadcast', { event: 'members_changed' }, () => {
        void refreshActiveRoomState();
      })
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        const p = payload as { userId?: string; artistName?: string };
        if (!p?.userId || p.userId === actorId) return;
        setTypingArtist(p.artistName || 'Artista');
        if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
        typingTimerRef.current = setTimeout(() => setTypingArtist(null), 2400);
      })
      .on('broadcast', { event: 'reaction' }, ({ payload }) => {
        const p = payload as { userId?: string; emoji?: string };
        if (!p?.emoji || p.userId === actorId) return;
        spawnReaction(p.emoji);
      })
      .on('broadcast', { event: 'room_renamed' }, ({ payload }) => {
        const p = payload as { customName?: string | null };
        setRoom((prev) => (prev ? { ...prev, custom_name: p.customName ?? null } : prev));
      })
      .on('broadcast', { event: 'snake_invite' }, ({ payload }) => {
        const p = payload as SnakeInviteSignal | null;
        if (!p?.active) {
          setSnakeInvite(null);
          return;
        }
        setSnakeInvite({
          active: true,
          hostId: p.hostId || '',
          hostName: p.hostName || 'Artista',
          playerCount: Math.max(1, Number(p.playerCount || 1)),
        });
      })
      .on('broadcast', { event: 'beat_sync' }, ({ payload }) => {
        const p = payload as {
          userId?: string;
          artistName?: string;
          beat?: RgRoomBeatItem | null;
          isPlaying?: boolean;
        };
        if (p?.userId === actorId) return;
        setBeatChangedBy(p?.artistName || null);
        applyBeatPlayback(p?.beat ?? null, Boolean(p?.isPlaying));
      })
      .on('broadcast', { event: 'sample_sync' }, ({ payload }) => {
        const p = payload as {
          userId?: string;
          sample?: RgRoomLiveSample | null;
          isPlaying?: boolean;
        };
        if (p?.userId === actorId) return;
        if (p?.sample) applyBeatPlayback(null, false);
        applySamplePlayback(p?.sample ?? null, Boolean(p?.isPlaying));
      })
      .on('broadcast', { event: 'yt_sync' }, ({ payload }) => {
        const p = payload as {
          hostId?: string;
          videoId?: string | null;
          sharedBy?: string;
          approvedBy?: string;
        };
        // Anti-troll guard: ONLY accept yt_sync from the active Room Host
        if (!p?.hostId || p.hostId !== hostUserIdRef.current || p.hostId === actorId) return;
        if (p.videoId) {
          applyBeatPlayback(null, false);
          applySamplePlayback(null, false);
          setPlayingYoutubeMsgId(null);
          setRoomYoutube({
            videoId: p.videoId,
            sharedBy: p.sharedBy || '',
            approvedBy: p.approvedBy || 'Host',
          });
          setRoomYoutubeMinimized(false);
        } else {
          setRoomYoutube(null);
        }
      })
      .on('broadcast', { event: 'host_transferred' }, ({ payload }) => {
        const p = payload as { fromHostId?: string; toHostId?: string };
        if (!p?.fromHostId || !p?.toHostId) return;
        if (p.fromHostId !== hostUserIdRef.current) return;
        setDelegatedHostId(p.toHostId);
        setShowHostTransfer(false);
      })
      .on('broadcast', { event: 'member_kicked' }, ({ payload }) => {
        const p = payload as { targetUserId?: string };
        if (!p?.targetUserId) return;
        if (p.targetUserId === actorId) {
          applyBeatPlayback(null, false);
          applySamplePlayback(null, false);
          stopLocalMic();
          stopScreenSharing();
          setRoom(null);
          setMembers([]);
          setMessages([]);
          setError('El anfitrión te sacó de la sala.');
        } else {
          setMembers((prev) => prev.filter((m) => m.user_id !== p.targetUserId));
        }
      })
      .on('broadcast', { event: 'room_resized' }, ({ payload }) => {
        const p = payload as { roomSize?: number };
        if (typeof p?.roomSize === 'number') {
          setRoom((prev) => (prev ? { ...prev, room_size: p.roomSize! } : prev));
        }
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          void channel.send({
            type: 'broadcast',
            event: 'members_changed',
            payload: { userId: actorId },
          });
        }
      });

    channelRef.current = channel;

    return () => {
      channelRef.current = null;
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      setTypingArtist(null);
      void supabase.removeChannel(channel);
    };
  }, [
    room?.id,
    actorId,
    refreshActiveRoomState,
    scrollToBottom,
    spawnReaction,
    applyBeatPlayback,
    applySamplePlayback,
    stopLocalMic,
    stopScreenSharing,
  ]);

  const handleJoinRoom = async (
    opts?: { mode?: 'create' | 'random' | 'direct'; roomId?: string; passcode?: string }
  ) => {
    if (isJoining) return;
    if (isGuest && guestNameInput.trim().length < 2) {
      setError('Escribe tu nombre o alias (mínimo 2 letras).');
      return;
    }
    const mode = opts?.mode || 'create';
    const effectivePasscode =
      mode === 'create'
        ? usePasscode
          ? createPasscode.trim()
          : undefined
        : opts?.passcode?.trim() || undefined;

    if (mode === 'create' && usePasscode && (!effectivePasscode || effectivePasscode.length < 4)) {
      setError('Escribe una clave de al menos 4 caracteres.');
      return;
    }

    setIsJoining(true);
    setError(null);
    try {
      const res = await fetch('/api/rooms/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          roomId: opts?.roomId,
          roomSize: selectedSize,
          passcode: effectivePasscode,
          guestName: isGuest ? guestNameInput.trim() : undefined,
          guestAvatar: isGuest && myAvatarUrl?.startsWith('badge:') ? myAvatarUrl : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.room) {
        throw new Error(data?.error || 'No se pudo entrar a la sala.');
      }
      if (typeof data.isGuest === 'boolean') setIsGuest(data.isGuest);
      if (typeof data.actorId === 'string' && data.actorId) setActorId(data.actorId);
      if (typeof data.artistName === 'string' && data.artistName) {
        setArtistName(data.artistName);
      }
      setRoom(data.room);
      setMembers(data.members || []);
      setMessages((data.messages || []).slice(-40));
      setUsePasscode(false);
      setCreatePasscode('');
      setLockedRoomPrompt(null);
      setJoinPasscodeDraft('');
      if (typeof data.entitlement?.isVip === 'boolean') {
        setIsVip(data.entitlement.isVip);
      }
      setTimeout(scrollToBottom, 60);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error entrando a RG Rooms.');
    } finally {
      setIsJoining(false);
    }
  };

  const handleLeaveRoom = async () => {
    if (!room || isLeaving) return;
    setIsLeaving(true);
    setError(null);
    try {
      if (activeSample && activeSample.ownerId === actorId) {
        void channelRef.current?.send({
          type: 'broadcast',
          event: 'sample_sync',
          payload: { userId: actorId, sample: null, isPlaying: false },
        });
        await deleteSampleFromServer(activeSample);
      }
      void channelRef.current?.send({
        type: 'broadcast',
        event: 'members_changed',
        payload: { userId: actorId },
      });
      await fetch('/api/rooms/leave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: room.id }),
      });
      applyBeatPlayback(null, false);
      applySamplePlayback(null, false);
      voice.stopLocalMic();
      screenShare.stopSharing();
      setDelegatedHostId(null);
      setShowHostTransfer(false);
      setPlayingYoutubeMsgId(null);
      setRoomYoutube(null);
      setShowBeatPicker(false);
      setIsEditingName(false);
      setSnakeInvite(null);
      setRoom(null);
      setMembers([]);
      setMessages([]);
      setDraft('');
      fetch('/api/rooms/join', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (Array.isArray(d?.activeRooms)) setActiveRooms(d.activeRooms);
        })
        .catch(() => {});
    } catch {
      setError('No se pudo salir de la sala.');
    } finally {
      setIsLeaving(false);
    }
  };

  const handleSaveRoomName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!room || !isVip || isSavingName) return;
    setIsSavingName(true);
    setError(null);
    try {
      const res = await fetch('/api/rooms/join', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: room.id, customName: nameDraft.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'No se pudo renombrar la sala.');
      }
      const nextCustomName: string | null = data?.room?.custom_name ?? null;
      setRoom((prev) => (prev ? { ...prev, custom_name: nextCustomName } : prev));
      setIsEditingName(false);
      void channelRef.current?.send({
        type: 'broadcast',
        event: 'room_renamed',
        payload: { customName: nextCustomName },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo renombrar.');
    } finally {
      setIsSavingName(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!room || !draft.trim() || isSending) return;
    const text = draft.trim();
    setIsSending(true);
    setError(null);
    try {
      const res = await fetch('/api/rooms/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: room.id, body: text }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'No se pudo enviar el mensaje.');
      }
      setDraft('');
      if (data?.message) {
        setMessages((prev) =>
          prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message].slice(-40)
        );
        void channelRef.current?.send({
          type: 'broadcast',
          event: 'new_message',
          payload: data.message,
        });
        setTimeout(scrollToBottom, 40);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error enviando mensaje.');
    } finally {
      setIsSending(false);
    }
  };

  const handleSubmitReport = async (
    reason: 'acoso' | 'contenido_inapropiado' | 'spam' | 'menor_o_seguridad'
  ) => {
    if (!room || !reportTarget || isReporting) return;
    setIsReporting(true);
    try {
      const res = await fetch('/api/rooms/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: room.id,
          messageId: reportTarget.id,
          reason,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        if (data?.autoRemoved) {
          setMessages((prev) => prev.filter((m) => m.id !== reportTarget.id));
          void channelRef.current?.send({
            type: 'broadcast',
            event: 'delete_message',
            payload: { id: reportTarget.id },
          });
          setReportNotice('Reporte guardado · mensaje retirado automáticamente.');
        } else {
          setReportNotice('Reporte guardado con evidencia para revisión.');
        }
        setTimeout(() => setReportNotice(null), 3500);
        setReportTarget(null);
      }
    } finally {
      setIsReporting(false);
    }
  };

  const handleMuteUser = (userId: string) => {
    setMutedUserIds((prev) => (prev.includes(userId) ? prev : [...prev, userId]));
    setReportTarget(null);
    setReportNotice('Usuario silenciado en tu pantalla.');
    setTimeout(() => setReportNotice(null), 2500);
  };

  const handleDeleteMessage = async (messageId: string) => {
    try {
      const res = await fetch(`/api/rooms/messages?id=${encodeURIComponent(messageId)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setMessages((prev) => prev.filter((m) => m.id !== messageId));
        void channelRef.current?.send({
          type: 'broadcast',
          event: 'delete_message',
          payload: { id: messageId },
        });
      }
    } catch {
      // ignore
    }
  };

  if (isLoadingInitial) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Loader2 className="w-6 h-6 text-[#c084fc] animate-spin" />
      </div>
    );
  }

  // ==================== LOBBY VIEW (MINIMALIST LUXURY) ====================
  if (!room) {
    return (
      <div className="max-w-xl mx-auto px-4 py-10 sm:py-14 space-y-7">
        <input
          ref={avatarInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => void handleAvatarChange(e)}
          className="hidden"
        />
        <div className="flex items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-mono text-zinc-500 hover:text-white transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Inicio</span>
          </Link>
          <div className="flex items-center gap-2.5">
            {(() => {
              const lobbyBadge = resolveAvatarBadge(myAvatarUrl);
              return (
                <button
                  type="button"
                  onClick={() => setShowAvatarPicker(true)}
                  disabled={isUploadingAvatar}
                  title="Elegir icono o foto"
                  className="inline-flex items-center gap-2 text-[11px] font-mono text-zinc-300 hover:text-white transition-colors cursor-pointer group"
                >
                  <span
                    className={`relative w-8 h-8 rounded-full overflow-hidden flex items-center justify-center ring-2 ${
                      lobbyBadge
                        ? `bg-gradient-to-br ${lobbyBadge.bg} text-base`
                        : 'bg-[#a855f7]/30 text-xs font-bold text-white'
                    } ${isVip ? 'ring-[#fbbf24]' : 'ring-white/15'}`}
                  >
                    {lobbyBadge ? (
                      <span>{lobbyBadge.emoji}</span>
                    ) : myAvatarUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img src={myAvatarUrl} alt={artistName || 'Icono'} className="w-full h-full object-cover" />
                    ) : (
                      (artistName || guestNameInput || '🎧').charAt(0).toUpperCase()
                    )}
                  </span>
                  {!isGuest && <span>{artistName}</span>}
                </button>
              );
            })()}
            {isGuest && (
              <Link
                href="/login?redirect=%2Frooms"
                className="text-[11px] font-mono text-[#c084fc] hover:text-white transition-colors"
              >
                Acceder
              </Link>
            )}
          </div>
        </div>

        <div className="text-center">
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white">
            RG ROOMS
          </h1>
        </div>

        {/* Frictionless Guest Name Input (no account required to enter & chat) */}
        {isGuest && (
          <div className="space-y-1.5">
            <input
              type="text"
              value={guestNameInput}
              maxLength={32}
              onChange={(e) => setGuestNameInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleJoinRoom({ mode: 'create' });
              }}
              placeholder="Tu nombre o alias..."
              className="w-full rounded-full bg-white/[0.04] border border-white/[0.12] focus:border-[#a855f7] px-5 py-3 text-sm text-white text-center placeholder:text-zinc-500 focus:outline-none transition-colors"
            />
          </div>
        )}

        {/* Standard Room 3 & Room 6 Cards */}
        <div className="grid grid-cols-2 gap-3">
          {([3, 6] as const).map((size) => {
            const active = selectedSize === size;
            return (
              <button
                key={size}
                type="button"
                onClick={() => setSelectedSize(size)}
                className={`p-5 rounded-2xl border text-left transition-all cursor-pointer bg-gradient-to-b from-[#15131c] to-[#0b0a0f] ${
                  active
                    ? 'border-[#a855f7] ring-1 ring-[#fbbf24]/70 shadow-[0_0_28px_rgba(168,85,247,0.22)]'
                    : 'border-white/[0.08] hover:border-[#a855f7]/45'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-2xl sm:text-3xl font-black font-mono text-white">
                    {size}
                  </span>
                  <Users className={`w-4 h-4 ${active ? 'text-[#fbbf24]' : 'text-zinc-600'}`} />
                </div>
                <div className="mt-3 text-xs font-mono font-bold tracking-wider uppercase text-[#c084fc]">
                  ROOM {size}
                </div>
              </button>
            );
          })}
        </div>

        {/* VIP Custom Size Picker (up to 23 people) */}
        {isVip && (
          <div className="rounded-2xl bg-white/[0.025] border border-[#fbbf24]/25 px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <Crown className="w-3.5 h-3.5 text-[#fbbf24]" />
              <span className="text-[11px] font-mono font-bold text-[#fbbf24] uppercase tracking-wider">
                VIP · {MAX_VIP_ROOM_SIZE}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {[12, 23].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setSelectedSize(preset)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-mono font-bold transition-colors cursor-pointer ${
                    selectedSize === preset
                      ? 'bg-[#a855f7] text-white'
                      : 'bg-white/[0.05] text-zinc-400 hover:text-white'
                  }`}
                >
                  {preset}
                </button>
              ))}
              <div className="inline-flex items-center gap-1 ml-1 rounded-full bg-black/50 border border-white/10 px-1.5 py-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedSize((s) => Math.max(2, s - 1))}
                  className="w-5 h-5 rounded-full flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
                  aria-label="Reducir capacidad"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span className="text-[11px] font-mono font-bold text-white min-w-[20px] text-center">
                  {selectedSize}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedSize((s) => Math.min(MAX_VIP_ROOM_SIZE, s + 1))}
                  className="w-5 h-5 rounded-full flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
                  aria-label="Aumentar capacidad"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>
        )}

        {reportNotice && (
        <p className="text-[11px] font-mono text-emerald-300 bg-emerald-950/50 border border-emerald-500/30 rounded-xl px-3 py-1.5 mb-2 text-center">
          {reportNotice}
        </p>
      )}

      {error && (
          <p className="text-xs font-mono text-red-300 bg-red-950/50 border border-red-500/40 rounded-xl px-4 py-2.5 text-center">
            {error}
          </p>
        )}

        {/* Optional Private Room Passcode Input (only shown when padlock icon is toggled ON) */}
        {usePasscode && (
          <input
            type="password"
            autoFocus
            value={createPasscode}
            maxLength={24}
            onChange={(e) => setCreatePasscode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleJoinRoom({ mode: 'create' });
            }}
            placeholder="🔑 ••••"
            aria-label="Clave de sala privada"
            className="w-full rounded-full bg-white/[0.04] border border-[#fbbf24]/50 focus:border-[#fbbf24] px-5 py-2.5 text-xs text-white text-center placeholder:text-zinc-500 focus:outline-none transition-colors font-mono"
          />
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isJoining}
            onClick={() => void handleJoinRoom({ mode: 'random' })}
            className="flex-1 py-3.5 px-4 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-[#a855f7]/45 text-white font-mono text-xs font-extrabold uppercase tracking-[0.14em] flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-[0.98] disabled:opacity-50"
          >
            {isJoining ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <Shuffle className="w-4 h-4 text-[#fbbf24]" />
                <span>Random</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={isJoining}
            onClick={() => void handleJoinRoom({ mode: 'create' })}
            className="flex-1 py-3.5 px-4 rounded-full bg-gradient-to-r from-[#a855f7] to-[#7c3aed] hover:from-[#c084fc] hover:to-[#a855f7] text-white font-mono text-xs font-extrabold uppercase tracking-[0.14em] shadow-[0_0_28px_rgba(168,85,247,0.4)] flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-[0.98] disabled:opacity-50"
          >
            {isJoining ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                {usePasscode ? (
                  <Lock className="w-4 h-4 text-[#fbbf24]" />
                ) : (
                  <MessageSquare className="w-4 h-4" />
                )}
                <span>Room {selectedSize}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setUsePasscode((v) => !v);
              setCreatePasscode('');
              setError(null);
            }}
            title={usePasscode ? 'Quitar clave' : 'Poner clave a la sala'}
            aria-label={usePasscode ? 'Quitar clave' : 'Poner clave a la sala'}
            aria-pressed={usePasscode}
            className={`shrink-0 w-12 h-12 rounded-full border flex items-center justify-center transition-all cursor-pointer active:scale-95 ${
              usePasscode
                ? 'bg-[#fbbf24]/20 border-[#fbbf24] text-[#fbbf24] shadow-[0_0_18px_rgba(251,191,36,0.35)]'
                : 'bg-white/[0.04] hover:bg-white/[0.1] border-white/[0.1] text-zinc-400 hover:text-white'
            }`}
          >
            {usePasscode ? <Lock className="w-4 h-4" /> : <LockOpen className="w-4 h-4" />}
          </button>
        </div>

        {/* Active Live Channels Strip */}
        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between px-1">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.2em] text-zinc-400">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>Canales activos</span>
            </span>
            <span className="text-[10px] font-mono text-zinc-500">
              {activeRooms.length} en vivo
            </span>
          </div>

          {activeRooms.length === 0 ? (
            <div className="rounded-2xl bg-white/[0.02] border border-white/[0.06] py-4 px-4 text-center text-xs font-mono text-zinc-500">
              Sin salas activas
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {activeRooms.map((ch) => {
                const isFull = ch.status === 'full' || ch.current_count >= ch.room_size;
                const label = ch.custom_name || `ROOM ${ch.current_count} ON`;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    disabled={isJoining || isFull}
                    onClick={() => {
                      if (ch.has_passcode) {
                        setError(null);
                        setJoinPasscodeDraft('');
                        setLockedRoomPrompt(ch);
                        return;
                      }
                      void handleJoinRoom({ mode: 'direct', roomId: ch.id });
                    }}
                    className={`px-3.5 py-2.5 rounded-2xl border flex items-center justify-between gap-2 text-left transition-all ${
                      isFull
                        ? 'bg-white/[0.02] border-white/[0.05] opacity-50 cursor-not-allowed'
                        : 'bg-white/[0.03] hover:bg-[#a855f7]/15 border-white/[0.08] hover:border-[#a855f7]/50 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          isFull ? 'bg-zinc-600' : 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                        }`}
                      />
                      <span className="text-xs font-mono font-bold text-white truncate">
                        {label}
                      </span>
                      {ch.has_passcode && (
                        <Lock className="w-3 h-3 text-[#fbbf24] shrink-0" aria-label="Sala con clave" />
                      )}
                      <span className="text-[10px] font-mono text-[#c084fc] shrink-0">
                        #{ch.room_number}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono font-bold text-[#fbbf24] shrink-0">
                      {ch.current_count}/{ch.room_size}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <p className="text-[10px] font-mono text-zinc-600 text-center pt-1">
          Solo +13 · Al entrar aceptas las{' '}
          <Link href="/terms" className="text-zinc-400 underline hover:text-white">
            Reglas de Comunidad
          </Link>
        </p>

        {lockedRoomPrompt && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-label="Clave de sala privada"
            onClick={() => setLockedRoomPrompt(null)}
          >
            <form
              onClick={(e) => e.stopPropagation()}
              onSubmit={(e) => {
                e.preventDefault();
                void handleJoinRoom({
                  mode: 'direct',
                  roomId: lockedRoomPrompt.id,
                  passcode: joinPasscodeDraft,
                });
              }}
              className="w-full max-w-xs rounded-t-3xl sm:rounded-3xl bg-[#111015]/95 backdrop-blur-xl border border-[#fbbf24]/35 shadow-[0_24px_80px_rgba(0,0,0,0.85)] p-5 text-white space-y-4"
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-mono font-extrabold uppercase tracking-[0.16em] text-[#fbbf24]">
                  <Lock className="w-3.5 h-3.5" />
                  <span>{lockedRoomPrompt.custom_name || `Sala #${lockedRoomPrompt.room_number}`}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setLockedRoomPrompt(null)}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
                  aria-label="Cerrar"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <input
                type="password"
                autoFocus
                value={joinPasscodeDraft}
                maxLength={24}
                onChange={(e) => setJoinPasscodeDraft(e.target.value)}
                placeholder="Clave de la sala..."
                className="w-full rounded-full bg-white/[0.05] border border-white/15 focus:border-[#fbbf24] px-4 py-2.5 text-xs text-white text-center font-mono placeholder:text-zinc-500 focus:outline-none"
              />
              {error && (
                <p className="text-[11px] font-mono text-red-300 text-center">{error}</p>
              )}
              <button
                type="submit"
                disabled={isJoining || joinPasscodeDraft.trim().length < 4}
                className="w-full py-2.5 rounded-full bg-gradient-to-r from-[#a855f7] to-[#7c3aed] text-white text-xs font-mono font-extrabold uppercase tracking-wider disabled:opacity-40 cursor-pointer"
              >
                {isJoining ? 'Entrando...' : 'Entrar'}
              </button>
            </form>
          </div>
        )}

        {showAvatarPicker && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-label="Elegir icono de perfil"
            onClick={() => setShowAvatarPicker(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-t-3xl sm:rounded-3xl bg-[#111015]/95 backdrop-blur-xl border border-white/10 shadow-[0_24px_80px_rgba(0,0,0,0.85)] p-5 text-white space-y-4"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono font-extrabold uppercase tracking-[0.18em] text-[#c084fc]">
                  Tu Icono
                </span>
                <button
                  type="button"
                  onClick={() => setShowAvatarPicker(false)}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
                  aria-label="Cerrar"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-4 gap-2.5">
                {RG_AVATAR_BADGES.map((b) => {
                  const selected = myAvatarUrl === toBadgeAvatarValue(b.id);
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => void handleSelectBadge(b.id)}
                      className={`aspect-square rounded-2xl border flex items-center justify-center transition-all cursor-pointer active:scale-95 ${
                        selected
                          ? 'bg-[#a855f7]/25 border-[#fbbf24] ring-1 ring-[#fbbf24]/70'
                          : 'bg-white/[0.03] hover:bg-white/[0.08] border-white/[0.07]'
                      }`}
                    >
                      <span
                        className={`w-10 h-10 rounded-full bg-gradient-to-br ${b.bg} border ${b.ring} flex items-center justify-center text-xl shadow-md`}
                      >
                        {b.emoji}
                      </span>
                    </button>
                  );
                })}
              </div>
              {!isGuest && (
                <button
                  type="button"
                  onClick={() => {
                    setShowAvatarPicker(false);
                    avatarInputRef.current?.click();
                  }}
                  className="w-full py-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-mono text-zinc-200 flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Camera className="w-3.5 h-3.5 text-[#c084fc]" />
                  <span>Subir foto propia</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ==================== ACTIVE ROOM CHAT VIEW (MINIMALIST LUXURY) ====================
  const hasUserMessages = messages.some((m) => m.message_type !== 'system');
  const displayRoomTitle = room.custom_name
    ? room.custom_name
    : `ROOM ${members.length} ON`;

  return (
    <div className="relative max-w-2xl mx-auto px-2 sm:px-4 py-2 sm:py-4 flex flex-col h-[calc(100dvh-5.25rem)]">
      {/* Hidden file inputs for profile avatar & ephemeral room sample */}
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => void handleAvatarChange(e)}
        className="hidden"
      />
      <input
        ref={sampleInputRef}
        type="file"
        accept="audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,audio/aac,audio/ogg,audio/webm"
        onChange={(e) => void handleUploadSample(e)}
        className="hidden"
      />

      {/* Hidden shared HTML5 audio elements (beats + protected ephemeral sample) */}
      <audio
        ref={beatAudioRef}
        controlsList="nodownload noplaybackrate"
        onContextMenu={(e) => e.preventDefault()}
        onEnded={(e) => {
          e.currentTarget.pause();
          e.currentTarget.currentTime = 0;
          setBeatPlaying(false);
        }}
        className="hidden"
      />
      <audio
        ref={sampleAudioRef}
        controlsList="nodownload noplaybackrate"
        onContextMenu={(e) => e.preventDefault()}
        onEnded={(e) => {
          e.currentTarget.pause();
          e.currentTarget.currentTime = 0;
          setSamplePlaying(false);
        }}
        className="hidden"
      />

      {/* Floating Live Reactions Overlay (centered right in the middle of the chat) */}
      <div className="pointer-events-none fixed inset-x-0 top-[18%] bottom-[22%] z-40 max-w-2xl mx-auto overflow-hidden">
        {floatingReactions.map((r) => (
          <span
            key={r.id}
            style={{ left: `${r.leftPct}%`, top: `${r.topPct}%` }}
            className="absolute text-4xl sm:text-5xl animate-bounce drop-shadow-[0_0_18px_rgba(168,85,247,0.85)] transition-all duration-1000"
          >
            {r.emoji}
          </span>
        ))}
      </div>

      {/* Clean 2-Row Mobile-First Top Bar: Row 1 = Room Identity & Exit, Row 2 = Audio / Beats / Stream */}
      <div className="shrink-0 rounded-2xl bg-[#121018]/90 backdrop-blur-md border border-white/[0.08] px-3 py-2.5 space-y-2 shadow-lg">
        {/* Row 1: Avatar + Room Name + Count + Share/Leave */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {/* Your Selectable Twitch-Style Badge or Profile Photo */}
            {(() => {
              const myBadge = resolveAvatarBadge(myAvatarUrl);
              return (
                <button
                  type="button"
                  onClick={() => setShowAvatarPicker(true)}
                  disabled={isUploadingAvatar}
                  title="Elegir icono o foto"
                  className={`relative w-8 h-8 rounded-full overflow-hidden flex items-center justify-center shrink-0 ring-2 cursor-pointer group ${
                    myBadge
                      ? `bg-gradient-to-br ${myBadge.bg} text-base`
                      : 'bg-[#a855f7]/35 text-xs font-bold text-white'
                  } ${isVip ? 'ring-[#fbbf24]' : 'ring-[#a855f7]/60'}`}
                >
                  {myBadge ? (
                    <span>{myBadge.emoji}</span>
                  ) : myAvatarUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={myAvatarUrl} alt={artistName} className="w-full h-full object-cover" />
                  ) : (
                    (artistName || 'A').charAt(0).toUpperCase()
                  )}
                  <span className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                    {isUploadingAvatar ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-[#fbbf24]" />
                    )}
                  </span>
                </button>
              );
            })()}

            {isEditingName ? (
              <form onSubmit={(e) => void handleSaveRoomName(e)} className="flex items-center gap-1.5 min-w-0 flex-1">
                <input
                  type="text"
                  value={nameDraft}
                  maxLength={32}
                  autoFocus
                  onChange={(e) => setNameDraft(e.target.value)}
                  placeholder={`ROOM ${members.length} ON`}
                  className="w-full max-w-[180px] rounded-full bg-black/70 border border-[#a855f7] px-2.5 py-1 text-xs font-mono text-white focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isSavingName}
                  className="p-1 rounded-full bg-[#a855f7] text-white cursor-pointer shrink-0"
                  aria-label="Guardar nombre"
                >
                  <Check className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditingName(false)}
                  className="p-1 rounded-full text-zinc-400 hover:text-white cursor-pointer shrink-0"
                  aria-label="Cancelar"
                >
                  <X className="w-3 h-3" />
                </button>
              </form>
            ) : (
              <div className="flex items-center gap-1.5 min-w-0">
                {room.has_passcode && (
                  <Lock className="w-3 h-3 text-[#fbbf24] shrink-0" aria-label="Sala privada" />
                )}
                {isRoomHost && (
                  <button
                    type="button"
                    onClick={() => setShowHostTransfer((v) => !v)}
                    title="Panel de Anfitrión (capacidad, sacar o delegar)"
                    className={`p-1 rounded-full transition-colors cursor-pointer shrink-0 ${
                      showHostTransfer
                        ? 'bg-[#fbbf24]/25 text-[#fbbf24]'
                        : 'text-[#fbbf24] hover:bg-[#fbbf24]/15'
                    }`}
                    aria-label="Panel de Anfitrión"
                  >
                    <Crown className="w-3.5 h-3.5" />
                  </button>
                )}
                <span className="text-xs sm:text-sm font-mono font-extrabold tracking-wide text-white truncate">
                  {displayRoomTitle}
                </span>
                {typeof room.room_number === 'number' && (
                  <span className="text-[11px] font-mono font-bold text-[#c084fc] shrink-0">
                    #{room.room_number}
                  </span>
                )}
                <span className="text-[11px] font-mono font-bold text-[#fbbf24] shrink-0">
                  {members.length}/{room.room_size}
                </span>
                {isVip && (
                  <button
                    type="button"
                    onClick={() => {
                      setNameDraft(room.custom_name || '');
                      setIsEditingName(true);
                    }}
                    title="Renombrar sala (VIP)"
                    className="p-1 rounded-full text-zinc-500 hover:text-[#fbbf24] transition-colors cursor-pointer shrink-0"
                  >
                    <Pencil className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyInvite()}
              title="Copiar enlace de invitación"
              className="w-8 h-8 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] flex items-center justify-center text-zinc-300 hover:text-white transition-colors cursor-pointer"
            >
              {copiedInvite ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Share2 className="w-3.5 h-3.5" />
              )}
            </button>

            <button
              type="button"
              disabled={isLeaving}
              onClick={() => void handleLeaveRoom()}
              title="Salir de la sala"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-white/[0.04] hover:bg-red-500/20 border border-white/[0.08] hover:border-red-500/40 text-zinc-300 hover:text-red-300 text-[11px] font-mono transition-colors cursor-pointer disabled:opacity-50"
            >
              {isLeaving ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <LogOut className="w-3 h-3" />
              )}
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>
        </div>

        {/* Row 2: Spacious Live Controls (Mic, Beats, Screen/DAW, OBS) + Member Avatars */}
        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/[0.06]">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={voice.isConnecting}
              onClick={() => void voice.toggleMic()}
              title={voice.micEnabled ? 'Apagar micrófono' : 'Abrir micrófono en vivo'}
              aria-label={voice.micEnabled ? 'Apagar micrófono' : 'Abrir micrófono en vivo'}
              className={`relative h-8 px-2.5 rounded-full border flex items-center gap-1.5 text-[11px] font-mono transition-all cursor-pointer ${
                voice.micEnabled
                  ? voice.isSpeaking
                    ? 'bg-emerald-400 border-emerald-300 text-black font-bold shadow-[0_0_16px_rgba(52,211,153,0.75)]'
                    : 'bg-emerald-500/90 border-emerald-400 text-black font-bold shadow-[0_0_10px_rgba(52,211,153,0.4)]'
                  : 'bg-white/[0.04] hover:bg-emerald-500/20 border-white/[0.08] hover:border-emerald-400/50 text-zinc-300 hover:text-emerald-300'
              }`}
            >
              {voice.isConnecting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : voice.micEnabled ? (
                <Mic className="w-3.5 h-3.5" />
              ) : (
                <MicOff className="w-3.5 h-3.5" />
              )}
              <span>Voz</span>
              {voice.activeSpeakers.length > 0 && (
                <span className="min-w-[15px] h-[15px] px-1 rounded-full bg-black/70 text-emerald-300 text-[9px] font-mono font-black flex items-center justify-center">
                  {voice.activeSpeakers.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowBeatPicker((v) => !v)}
              title="Beats y Sample en vivo"
              className={`h-8 px-2.5 rounded-full border flex items-center gap-1.5 text-[11px] font-mono transition-colors cursor-pointer ${
                activeBeat || activeSample || showBeatPicker
                  ? 'bg-[#a855f7]/25 border-[#a855f7] text-[#fbbf24] font-bold'
                  : 'bg-white/[0.04] hover:bg-white/[0.1] border-white/[0.08] text-zinc-300 hover:text-white'
              }`}
            >
              {isUploadingSample ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Music2 className="w-3.5 h-3.5" />
              )}
              <span>Beats</span>
            </button>

            {isRoomHost && screenShare.canShareScreen && (
              <button
                type="button"
                onClick={() => {
                  if (screenShare.isSharing) {
                    screenShare.stopSharing();
                  } else {
                    void screenShare.startSharing();
                  }
                }}
                title={screenShare.isSharing ? 'Detener pantalla / DAW' : 'Compartir pantalla / DAW (estéreo)'}
                aria-label={screenShare.isSharing ? 'Detener pantalla' : 'Compartir pantalla'}
                className={`w-8 h-8 rounded-full border flex items-center justify-center transition-all cursor-pointer ${
                  screenShare.isSharing
                    ? 'bg-[#a855f7] border-[#c084fc] text-white shadow-[0_0_16px_rgba(168,85,247,0.7)]'
                    : 'bg-white/[0.04] hover:bg-[#a855f7]/25 border-white/[0.08] hover:border-[#a855f7]/50 text-zinc-300 hover:text-white'
                }`}
              >
                {screenShare.isSharing ? (
                  <MonitorOff className="w-3.5 h-3.5" />
                ) : (
                  <Monitor className="w-3.5 h-3.5" />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleCopyObsLink()}
              title="Copiar link para OBS (fondo transparente)"
              className="w-8 h-8 rounded-full bg-white/[0.04] hover:bg-[#a855f7]/25 border border-white/[0.08] hover:border-[#a855f7]/50 flex items-center justify-center text-zinc-300 hover:text-white transition-colors cursor-pointer"
            >
              {copiedObs ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Tv className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center -space-x-1.5 overflow-hidden">
              {members.slice(0, 5).map((m) => {
                const isHost = hostUserId === m.user_id;
                const badge = resolveAvatarBadge(m.avatar_url);
                const canDelegateTo = isRoomHost && m.user_id !== actorId;
                return (
                  <div
                    key={m.id}
                    onClick={canDelegateTo ? () => setShowHostTransfer((v) => !v) : undefined}
                    title={
                      isHost
                        ? `${m.artist_name} · 👑 Anfitrión`
                        : canDelegateTo
                        ? `${m.artist_name} · Clic para gestionar`
                        : m.artist_name
                    }
                    className={`w-6 h-6 rounded-full ring-2 overflow-hidden flex items-center justify-center shrink-0 ${
                      badge
                        ? `bg-gradient-to-br ${badge.bg} text-xs`
                        : 'bg-[#a855f7]/35 text-[9px] font-bold text-white'
                    } ${isHost ? 'ring-[#fbbf24]' : 'ring-[#121018]'} ${
                      canDelegateTo ? 'cursor-pointer hover:ring-[#c084fc]' : ''
                    }`}
                  >
                    {badge ? (
                      <span>{badge.emoji}</span>
                    ) : m.avatar_url ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={m.avatar_url}
                        alt={m.artist_name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      m.artist_name.charAt(0).toUpperCase()
                    )}
                  </div>
                );
              })}
              {members.length > 5 && (
                <span className="w-6 h-6 rounded-full ring-2 ring-[#121018] bg-zinc-800 text-[9px] font-mono text-zinc-300 flex items-center justify-center shrink-0">
                  +{members.length - 5}
                </span>
              )}
            </div>

            <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-mono text-zinc-500">
              <Clock className="w-3 h-3" />
              {formatRemaining48h(room.expires_at)}
            </span>
          </div>
        </div>
      </div>

      {/* Live 1-Tap Snake Invite Banner (appears when someone in the room opens a Snake lobby) */}
      {snakeInvite?.active && !showSnakeGame && (
        <div className="shrink-0 mt-2 rounded-full bg-gradient-to-r from-[#a855f7]/20 to-[#fbbf24]/15 border border-[#a855f7]/50 px-3.5 py-1.5 flex items-center justify-between gap-2 shadow-md">
          <div className="flex items-center gap-2 min-w-0 text-xs font-mono">
            <span className="shrink-0">🐍</span>
            <span className="text-white font-bold truncate">{snakeInvite.hostName}</span>
            <span className="text-[#fbbf24] shrink-0">{snakeInvite.playerCount}/6</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowSnakeGame(true)}
              className="px-3 py-1 rounded-full bg-[#a855f7] hover:bg-[#c084fc] text-white text-[11px] font-mono font-extrabold uppercase tracking-wider cursor-pointer transition-colors"
            >
              Unirse
            </button>
            <button
              type="button"
              onClick={() => setSnakeInvite(null)}
              aria-label="Cerrar invitación"
              className="w-6 h-6 rounded-full flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Host Control Panel: Live Capacity (+/-) + Member Kick / Pass Host (works on phone & PC) */}
      {isRoomHost && showHostTransfer && (
        <div className="shrink-0 mt-2 rounded-2xl bg-[#161221]/95 border border-[#fbbf24]/35 p-3 space-y-2.5 shadow-lg">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Crown className="w-3.5 h-3.5 text-[#fbbf24]" />
              <div className="inline-flex items-center gap-1.5 rounded-full bg-black/50 border border-white/10 px-2 py-0.5 text-[11px] font-mono">
                <Users className="w-3 h-3 text-[#c084fc]" />
                <button
                  type="button"
                  disabled={isResizingRoom || room.room_size <= Math.max(2, members.length)}
                  onClick={() => void handleResizeRoom(room.room_size - 1)}
                  className="w-5 h-5 rounded-full flex items-center justify-center text-zinc-300 hover:text-white disabled:opacity-30 cursor-pointer"
                  aria-label="Reducir capacidad"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span className="font-bold text-white min-w-[34px] text-center">
                  {members.length}/{room.room_size}
                </span>
                <button
                  type="button"
                  disabled={isResizingRoom || room.room_size >= (isVip ? MAX_VIP_ROOM_SIZE : 6)}
                  onClick={() => void handleResizeRoom(room.room_size + 1)}
                  className="w-5 h-5 rounded-full flex items-center justify-center text-zinc-300 hover:text-white disabled:opacity-30 cursor-pointer"
                  aria-label="Aumentar capacidad"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
              {!isVip && room.room_size >= 6 && (
                <span className="text-[10px] font-mono text-[#fbbf24]/80">VIP · 23</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowHostTransfer(false)}
              className="text-zinc-500 hover:text-white cursor-pointer"
              aria-label="Cerrar panel"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {members.filter((m) => m.user_id !== actorId).length > 0 && (
            <div className="space-y-1.5 pt-1 border-t border-white/[0.06]">
              {members
                .filter((m) => m.user_id !== actorId)
                .map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-white/[0.03] border border-white/[0.06]"
                  >
                    <span className="text-xs font-mono text-white truncate">
                      {m.artist_name}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleTransferHost(m)}
                        title={`Pasar anfitrión a ${m.artist_name}`}
                        aria-label={`Pasar anfitrión a ${m.artist_name}`}
                        className="px-2 py-1 rounded-full bg-[#fbbf24]/15 hover:bg-[#fbbf24]/30 border border-[#fbbf24]/45 text-[#fbbf24] text-[10px] font-mono font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <Crown className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={kickingUserId === m.user_id}
                        onClick={() => void handleKickMember(m)}
                        title={`Sacar a ${m.artist_name}`}
                        aria-label={`Sacar a ${m.artist_name}`}
                        className="px-2 py-1 rounded-full bg-red-500/15 hover:bg-red-500/35 border border-red-500/40 text-red-300 text-[10px] font-mono font-bold inline-flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-40"
                      >
                        {kickingUserId === m.user_id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <X className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {/* Host Screen / DAW Stereo Share Stage (Discord-style, up to 6 viewers, $0 WebRTC) */}
      {(screenShare.isSharing || screenShare.remoteStream || screenShare.screenError) && (
        <div className="shrink-0 mt-2 rounded-2xl overflow-hidden bg-black/95 border border-[#a855f7]/45 shadow-xl">
          <div className="px-3 py-1.5 bg-gradient-to-r from-[#231538] to-[#111018] flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 min-w-0 text-[10px] font-mono">
              <span className="w-2 h-2 rounded-full bg-[#c084fc] animate-pulse shrink-0" />
              <span className="text-white font-bold shrink-0">
                {screenShare.isSharing ? 'Tu Pantalla' : screenShare.sharerInfo?.artistName || 'Pantalla'}
              </span>
              <span className="text-[#fbbf24] shrink-0">HD</span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {screenShare.isSharing && (
                <div className="flex items-center gap-1.5">
                  {screenShare.hasLocalAudio && (
                    <span
                      title={screenShare.localSignalActive ? 'Señal de audio entrando' : 'Sin señal en esta entrada'}
                      className={`w-2 h-2 rounded-full shrink-0 transition-all ${
                        screenShare.localSignalActive
                          ? 'bg-emerald-400 shadow-[0_0_10px_#34d399] scale-125'
                          : 'bg-zinc-600'
                      }`}
                    />
                  )}
                  <select
                    value={screenShare.attachedDawDeviceId}
                    onMouseDown={() => void screenShare.refreshAudioInputs()}
                    onFocus={() => void screenShare.refreshAudioInputs()}
                    onChange={(e) => void screenShare.attachDawAudioDevice(e.target.value)}
                    aria-label="Audio DAW estéreo"
                    className={`max-w-[140px] rounded-full bg-black/70 border px-2 py-0.5 text-[10px] font-mono focus:outline-none cursor-pointer ${
                      screenShare.hasLocalAudio
                        ? 'border-emerald-400/60 text-emerald-300'
                        : 'border-white/15 text-zinc-200'
                    }`}
                  >
                    <option value="">
                      {screenShare.hasLocalAudio ? '🎛️ Audio ON' : '🎛️ Audio DAW...'}
                    </option>
                    {screenShare.audioInputs.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {!screenShare.isSharing && screenShare.remoteStream && screenShare.viewerAudioBlocked && (
                <button
                  type="button"
                  onClick={screenShare.unlockViewerAudio}
                  className="px-2.5 py-0.5 rounded-full bg-emerald-400 text-black text-[10px] font-mono font-extrabold cursor-pointer"
                >
                  🔊 Escuchar
                </button>
              )}

              {!screenShare.isSharing && screenShare.remoteStream && !screenShare.viewerAudioBlocked && (
                <button
                  type="button"
                  onClick={() => screenShare.setViewerMuted((m) => !m)}
                  className="p-1 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-zinc-200 cursor-pointer"
                  aria-label={screenShare.viewerMuted ? 'Activar sonido' : 'Silenciar'}
                >
                  {screenShare.viewerMuted ? (
                    <VolumeX className="w-3 h-3 text-red-300" />
                  ) : (
                    <Volume2 className="w-3 h-3 text-emerald-300" />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  const el = screenVideoRef.current;
                  if (el && typeof el.requestFullscreen === 'function') {
                    void el.requestFullscreen().catch(() => {});
                  }
                }}
                className="p-1 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-zinc-200 cursor-pointer"
                title="Pantalla completa"
                aria-label="Pantalla completa"
              >
                <Maximize2 className="w-3 h-3" />
              </button>

              <button
                type="button"
                onClick={() => setScreenMinimized((v) => !v)}
                className="px-2 py-0.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-[10px] font-mono text-zinc-300 cursor-pointer"
              >
                {screenMinimized ? 'Ver' : 'Ocultar'}
              </button>

              {screenShare.isSharing && (
                <button
                  type="button"
                  onClick={screenShare.stopSharing}
                  aria-label="Detener pantalla"
                  className="p-1 rounded-full bg-red-500/25 hover:bg-red-500/45 text-red-200 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {screenShare.screenError && (
            <p className="px-3 py-1.5 text-[10px] font-mono text-amber-300 bg-amber-950/30">
              {screenShare.screenError}
            </p>
          )}

          {!screenMinimized && (screenShare.isSharing || screenShare.remoteStream) && (
            <div className="w-full aspect-video max-h-[220px] sm:max-h-[260px] bg-black flex items-center justify-center">
              <video
                ref={screenVideoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-contain"
              />
            </div>
          )}
        </div>
      )}

      {/* Live WebRTC Voice Strip (appears when 1+ people have open mic; max 6) */}
      {(voice.activeSpeakers.length > 0 || voice.voiceError) && (
        <div className="shrink-0 mt-2 rounded-2xl bg-emerald-950/35 border border-emerald-400/30 px-3 py-1.5 flex items-center justify-between gap-2">
          {voice.voiceError ? (
            <span className="text-[11px] font-mono text-amber-300 truncate">
              {voice.voiceError}
            </span>
          ) : (
            <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] min-w-0">
              {voice.micEnabled ? (
                /* Real-time 5-bar animated voice waveform reacting to micLevel */
                <div
                  className="flex items-center gap-[2px] h-4 px-1 shrink-0"
                  aria-label={voice.isSpeaking ? 'Transmitiendo voz' : 'Micrófono abierto'}
                >
                  {[0.55, 0.95, 1, 0.85, 0.5].map((weight, i) => {
                    const pct = Math.max(18, Math.round(voice.micLevel * weight * 100));
                    return (
                      <span
                        key={i}
                        style={{ height: `${pct}%` }}
                        className={`w-[3px] rounded-full transition-all duration-75 ${
                          voice.isSpeaking
                            ? 'bg-gradient-to-t from-[#a855f7] to-emerald-400 shadow-[0_0_8px_#34d399]'
                            : 'bg-emerald-400/35'
                        }`}
                      />
                    );
                  })}
                </div>
              ) : (
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              )}
              {voice.activeSpeakers.map((sp) => (
                <span
                  key={sp.userId}
                  className={`px-2 py-0.5 rounded-full border text-[10px] font-mono font-bold shrink-0 transition-colors ${
                    sp.userId === actorId && voice.isSpeaking
                      ? 'bg-emerald-400/25 border-emerald-300 text-white'
                      : 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200'
                  }`}
                >
                  🎙️ {sp.artistName}
                </span>
              ))}
              {voice.connectedPeers > 0 && (
                <span
                  title="Conexiones de voz activas"
                  className="text-[9px] font-mono text-emerald-400/80 shrink-0"
                >
                  ● {voice.connectedPeers}
                </span>
              )}
            </div>
          )}

          <div className="flex items-center gap-1.5 shrink-0">
            {voice.micEnabled && voice.audioInputs.length > 1 && (
              <select
                value={voice.selectedDeviceId}
                onChange={(e) => void voice.switchMicDevice(e.target.value)}
                aria-label="Seleccionar micrófono"
                className="max-w-[130px] rounded-full bg-black/60 border border-emerald-400/35 px-2 py-0.5 text-[10px] font-mono text-emerald-200 focus:outline-none cursor-pointer"
              >
                <option value="">🎙️ Predeterminado</option>
                {voice.audioInputs.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label}
                  </option>
                ))}
              </select>
            )}
            {voice.needsAudioUnlock && (
              <button
                type="button"
                onClick={voice.unlockRemoteAudio}
                className="px-2.5 py-1 rounded-full bg-emerald-400 text-black text-[10px] font-mono font-extrabold cursor-pointer"
              >
                Escuchar
              </button>
            )}
            <button
              type="button"
              onClick={() => voice.setDeafened((d) => !d)}
              title={voice.deafened ? 'Activar audio de voz' : 'Silenciar voz de la sala'}
              aria-label={voice.deafened ? 'Activar audio de voz' : 'Silenciar voz de la sala'}
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                voice.deafened
                  ? 'bg-red-500/20 text-red-300'
                  : 'bg-white/[0.06] text-emerald-300 hover:bg-white/[0.12]'
              }`}
            >
              {voice.deafened ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      )}

      {/* Host-Approved Synced YouTube Room Stage */}
      {roomYoutube && (
        <div className="shrink-0 mt-2 rounded-2xl overflow-hidden bg-black/90 border border-red-500/35 shadow-lg">
          <div className="px-3 py-1.5 bg-gradient-to-r from-red-950/60 to-[#14111c] flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0 text-[10px] font-mono">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse shrink-0" />
              <span className="text-white font-bold shrink-0">YouTube</span>
              <span className="text-[#fbbf24] truncate">
                👑 {roomYoutube.approvedBy}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setRoomYoutubeMinimized((v) => !v)}
                className="px-2 py-0.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-[10px] font-mono text-zinc-300 cursor-pointer"
              >
                {roomYoutubeMinimized ? 'Ver' : 'Ocultar'}
              </button>
              {isRoomHost && (
                <button
                  type="button"
                  onClick={handleHostStopYouTube}
                  aria-label="Quitar YouTube de la sala"
                  className="p-1 rounded-full bg-red-500/20 hover:bg-red-500/40 text-red-300 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
          {!roomYoutubeMinimized && (
            <div className="w-full max-w-md mx-auto aspect-video max-h-[190px] sm:max-h-[210px]">
              <iframe
                key={roomYoutube.videoId}
                src={`https://www.youtube.com/embed/${roomYoutube.videoId}?autoplay=1&rel=0`}
                title="YouTube en sala"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="w-full h-full border-0 block"
              />
            </div>
          )}
        </div>
      )}

      {/* Synced Mini Beat Player Bar (appears when a beat is loaded in the room) */}
      {activeBeat && (
        <div className="shrink-0 mt-2 rounded-2xl bg-gradient-to-r from-[#1a1326]/95 to-[#121018]/95 border border-[#a855f7]/35 px-3 py-2 flex items-center justify-between gap-2.5 shadow-md">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={handleToggleBeatPlay}
              aria-label={beatPlaying ? 'Pausar beat' : 'Reproducir beat'}
              className="w-8 h-8 rounded-full bg-white text-black flex items-center justify-center shrink-0 shadow-[0_0_16px_rgba(251,191,36,0.35)] cursor-pointer active:scale-95 transition-transform"
            >
              {beatPlaying ? (
                <Pause className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
              )}
            </button>
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate">
                {activeBeat.title}
              </div>
              <div className="text-[10px] font-mono text-zinc-400 truncate">
                <span className="text-[#fbbf24]">{activeBeat.bpm} BPM</span>
                {beatChangedBy ? ` · ${beatChangedBy}` : ''}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {beatNeedsUnlock && (
              <button
                type="button"
                onClick={() => applyBeatPlayback(activeBeat, true)}
                className="px-2.5 py-1 rounded-full bg-emerald-400 text-black text-[10px] font-mono font-extrabold cursor-pointer"
              >
                🔊 Escuchar
              </button>
            )}
            <Link
              href={`/studio?beat=${encodeURIComponent(activeBeat.slug)}`}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#a855f7]/20 hover:bg-[#a855f7]/35 border border-[#a855f7]/45 text-[10px] font-mono font-bold text-[#e9d5ff] transition-colors"
            >
              <Mic className="w-3 h-3" />
              <span>Studio</span>
            </Link>
            <button
              type="button"
              onClick={handleStopBeat}
              aria-label="Cerrar beat"
              className="p-1 rounded-full text-zinc-500 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Audio Compression / Upload Progress Banner with Live Progress Bar */}
      {sampleUploadStatus && (
        <div className="shrink-0 mt-2 rounded-2xl bg-[#181326]/95 border border-[#a855f7]/45 px-3.5 py-2.5 space-y-1.5 shadow-md">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Loader2 className="w-3.5 h-3.5 text-[#c084fc] animate-spin shrink-0" />
              <span className="text-[11px] font-mono text-[#e9d5ff] truncate">
                {sampleUploadStatus}
              </span>
            </div>
            <span className="text-[10px] font-mono font-bold text-[#fbbf24] shrink-0">
              {sampleUploadProgress}%
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              style={{ width: `${Math.max(8, Math.min(100, sampleUploadProgress))}%` }}
              className="h-full rounded-full bg-gradient-to-r from-[#a855f7] to-[#fbbf24] transition-all duration-300"
            />
          </div>
        </div>
      )}

      {/* Protected Ephemeral Live Sample Bar (Owner-Only Play/Pause/Remove; Deleted on Close) */}
      {activeSample && (
        <div
          onContextMenu={(e) => e.preventDefault()}
          className="shrink-0 mt-2 rounded-2xl bg-gradient-to-r from-[#1c132b]/95 to-[#121018]/95 border border-[#fbbf24]/35 px-3 py-2 flex items-center justify-between gap-2.5 shadow-md select-none"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {activeSample.ownerId === currentUserId ? (
              <button
                type="button"
                onClick={handleToggleSamplePlay}
                aria-label={samplePlaying ? 'Pausar sample' : 'Reproducir sample'}
                className="w-8 h-8 rounded-full bg-white text-black flex items-center justify-center shrink-0 shadow-[0_0_16px_rgba(251,191,36,0.4)] cursor-pointer active:scale-95 transition-transform"
              >
                {samplePlaying ? (
                  <Pause className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                )}
              </button>
            ) : (
              <div className="w-8 h-8 rounded-full bg-[#a855f7]/20 border border-[#a855f7]/45 flex items-center justify-center shrink-0">
                <AudioLines
                  className={`w-4 h-4 text-[#fbbf24] ${samplePlaying ? 'animate-pulse' : 'opacity-60'}`}
                />
              </div>
            )}
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate flex items-center gap-1.5">
                <span className="truncate">{activeSample.title}</span>
                <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />
                {activeSample.ownerId === currentUserId && (
                  <span className="text-[10px] font-mono text-[#fbbf24] shrink-0">
                    {Math.floor(sampleRemainingSec / 60)}:{String(sampleRemainingSec % 60).padStart(2, '0')}
                  </span>
                )}
              </div>
              <div className="text-[10px] font-mono text-zinc-400 truncate">
                {activeSample.ownerId === currentUserId
                  ? 'En vivo · 10 min'
                  : `${activeSample.ownerName} · en vivo`}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {activeSample.ownerId !== currentUserId && sampleNeedsUnlock && (
              <button
                type="button"
                onClick={() => applySamplePlayback(activeSample, true)}
                className="px-2.5 py-1 rounded-full bg-[#a855f7] text-white text-[10px] font-mono font-bold cursor-pointer"
              >
                Escuchar
              </button>
            )}
            {activeSample.ownerId === currentUserId && (
              <button
                type="button"
                onClick={() => void handleRemoveSample()}
                title="Quitar y borrar sample ahora"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-500/15 hover:bg-red-500/30 border border-red-500/35 text-[10px] font-mono text-red-300 cursor-pointer transition-colors"
              >
                <X className="w-3 h-3" />
                <span>Quitar</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Compact Beat & Ephemeral Sample Drawer */}
      {showBeatPicker && (
        <div className="shrink-0 mt-2 rounded-2xl bg-[#111016]/95 border border-white/10 p-2.5 max-h-56 overflow-y-auto space-y-1.5 shadow-xl">
          <div className="flex items-center justify-between px-1.5">
            <span className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#c084fc]">
              Audio en vivo
            </span>
            <button
              type="button"
              onClick={() => setShowBeatPicker(false)}
              className="text-zinc-500 hover:text-white cursor-pointer"
              aria-label="Cerrar selector"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Share Ephemeral Sample CTA */}
          <button
            type="button"
            disabled={isUploadingSample}
            onClick={() => {
              if (isGuest) {
                setShowBeatPicker(false);
                setSignupPromptReason('Para subir y mostrar tu música en vivo en la sala, crea tu cuenta gratis.');
                return;
              }
              sampleInputRef.current?.click();
            }}
            className="w-full px-3 py-2 rounded-xl bg-[#a855f7]/15 hover:bg-[#a855f7]/25 border border-[#a855f7]/40 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Upload className="w-3.5 h-3.5 text-[#fbbf24] shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">
                  Subir track
                </div>
                <div className="text-[10px] font-mono text-zinc-400 truncate">
                  MP3 / WAV · 10 min
                </div>
              </div>
            </div>
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          </button>

          {beats.length > 0 && (
            <div className="pt-1 space-y-0.5">
              <div className="px-1.5 text-[9px] font-mono uppercase tracking-wider text-zinc-500">
                Catálogo RGodBeat
              </div>
              {beats.map((b) => {
                const selected = activeBeat?.id === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => handleSelectBeat(b)}
                    className={`w-full px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#a855f7]/25 text-white'
                        : 'hover:bg-white/[0.05] text-zinc-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Play className="w-3 h-3 text-[#c084fc] shrink-0" />
                      <span className="text-xs font-medium truncate">{b.title}</span>
                    </div>
                    <span className="text-[10px] font-mono text-[#fbbf24] shrink-0">
                      {b.bpm} BPM
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Minimalist Streamlined Live Window Feed (max 40 rolling messages) */}
      <div className="flex-1 overflow-y-auto py-4 px-1 sm:px-2 space-y-1">
        <div className="flex justify-center pb-2">
          <span className="text-[10px] font-mono text-zinc-600">
            LIVE
          </span>
        </div>

        {messages.map((msg, idx) => {
          const prev = idx > 0 ? messages[idx - 1] : null;
          const isGrouped =
            prev !== null &&
            prev.message_type !== 'system' &&
            msg.message_type !== 'system' &&
            prev.user_id === msg.user_id;

          if (msg.message_type === 'system') {
            return (
              <div key={msg.id} className="flex justify-center py-2">
                <span className="text-[10px] font-mono tracking-wide text-zinc-500">
                  {msg.body}
                </span>
              </div>
            );
          }

          if (mutedUserIds.includes(msg.user_id)) {
            return null;
          }

          const isOwn = msg.user_id === actorId;
          const timeLabel = new Date(msg.created_at).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          });
          const ytId =
            msg.message_type === 'text' ? extractYouTubeVideoId(msg.body) : null;
          const isPlayingYt = ytId !== null && playingYoutubeMsgId === msg.id;

          return (
            <div
              key={msg.id}
              className={`group flex gap-2 ${isOwn ? 'flex-row-reverse' : 'flex-row'} ${
                isGrouped ? 'mt-0.5' : 'mt-3.5'
              }`}
            >
              {/* Twitch-style slightly larger Avatar Badge on first bubble of a sequence */}
              {!isOwn && (
                <div className="w-8 shrink-0 flex items-end">
                  {!isGrouped && (() => {
                    const msgBadge = resolveAvatarBadge(msg.avatar_url);
                    return (
                      <div
                        className={`w-8 h-8 rounded-full overflow-hidden border flex items-center justify-center shadow-sm ${
                          msgBadge
                            ? `bg-gradient-to-br ${msgBadge.bg} ${msgBadge.ring} text-base`
                            : 'bg-[#a855f7]/25 border-white/10 text-[11px] font-bold text-white'
                        }`}
                      >
                        {msgBadge ? (
                          <span>{msgBadge.emoji}</span>
                        ) : msg.avatar_url ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={msg.avatar_url}
                            alt={msg.artist_name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          msg.artist_name.charAt(0).toUpperCase()
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}

              <div
                className={`max-w-[78%] sm:max-w-[72%] flex flex-col ${
                  isOwn ? 'items-end' : 'items-start'
                }`}
              >
                {/* Artist name shown only on first bubble of a sequence */}
                {!isGrouped && !isOwn && (
                  <span className="text-[10px] font-medium text-zinc-400 px-2.5 mb-0.5">
                    {msg.artist_name}
                  </span>
                )}

                <div
                  className={`flex items-end gap-1.5 ${
                    isOwn ? 'flex-row-reverse' : 'flex-row'
                  }`}
                >
                  {msg.message_type === 'sticker' && msg.sticker_url ? (
                    /* Die-cut sticker floats cleanly with zero heavy box */
                    <div className="py-0.5">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={msg.sticker_url}
                        alt="RG Sticker"
                        className="w-32 h-32 sm:w-36 sm:h-36 object-contain drop-shadow-[0_10px_22px_rgba(0,0,0,0.65)] hover:scale-[1.03] transition-transform"
                        loading="lazy"
                      />
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      <div
                        className={`px-3.5 py-2 text-[13.5px] leading-snug break-words ${
                          isOwn
                            ? 'bg-gradient-to-br from-[#a855f7] to-[#7c3aed] text-white rounded-[20px] rounded-br-[6px] shadow-[0_4px_18px_rgba(168,85,247,0.22)]'
                            : 'bg-white/[0.06] text-zinc-100 border border-white/[0.07] rounded-[20px] rounded-bl-[6px]'
                        }`}
                      >
                        {msg.body}
                      </div>
                      {ytId && (
                        <div className="w-[240px] sm:w-[290px] rounded-2xl overflow-hidden bg-black/80 border border-white/15 shadow-lg">
                          {isPlayingYt ? (
                            <div className="relative">
                              <iframe
                                src={`https://www.youtube.com/embed/${ytId}?autoplay=1&rel=0`}
                                title="YouTube player"
                                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                allowFullScreen
                                className="w-full aspect-video border-0 block"
                              />
                              <button
                                type="button"
                                onClick={() => setPlayingYoutubeMsgId(null)}
                                className="w-full py-1 bg-black/90 hover:bg-zinc-900 text-[10px] font-mono text-zinc-400 hover:text-white transition-colors cursor-pointer"
                              >
                                Cerrar reproductor
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handlePlayYouTube(msg.id)}
                              className="group/yt relative block w-full aspect-video overflow-hidden cursor-pointer text-left"
                              aria-label="Reproducir video de YouTube"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={`https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`}
                                alt="Vista previa de YouTube"
                                loading="lazy"
                                className="w-full h-full object-cover group-hover/yt:scale-105 transition-transform duration-300"
                              />
                              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent flex items-center justify-center">
                                <span className="w-11 h-11 rounded-full bg-red-600/95 group-hover/yt:bg-red-500 text-white flex items-center justify-center shadow-[0_0_20px_rgba(220,38,38,0.55)] group-hover/yt:scale-110 transition-all">
                                  <Play className="w-5 h-5 fill-current ml-0.5" />
                                </span>
                              </div>
                              <span className="absolute bottom-2 left-2.5 px-2 py-0.5 rounded-full bg-black/75 border border-white/15 text-[10px] font-mono font-bold text-white">
                                YouTube
                              </span>
                            </button>
                          )}
                          {isRoomHost && (
                            <button
                              type="button"
                              onClick={() => handleHostApproveYouTube(ytId, msg.artist_name)}
                              className="w-full py-1.5 bg-[#fbbf24]/15 hover:bg-[#fbbf24]/25 border-t border-[#fbbf24]/30 text-[10px] font-mono font-extrabold text-[#fbbf24] flex items-center justify-center gap-1 cursor-pointer transition-colors"
                            >
                              <Crown className="w-3 h-3" />
                              <span>Poner en sala</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Subtle timestamp + hover-only delete */}
                  <div className="flex items-center gap-1 pb-0.5 shrink-0">
                    <span className="text-[9px] font-mono text-zinc-600 opacity-0 group-hover:opacity-100 transition-opacity">
                      {timeLabel}
                    </span>
                    {isOwn ? (
                      <button
                        type="button"
                        onClick={() => void handleDeleteMessage(msg.id)}
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-zinc-600 hover:text-red-400 transition-all cursor-pointer"
                        aria-label="Eliminar mensaje"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setReportTarget(msg)}
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-zinc-600 hover:text-amber-400 transition-all cursor-pointer"
                        aria-label="Reportar mensaje"
                        title="Reportar o silenciar"
                      >
                        <Flag className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}

        {/* Minimal Icebreakers only when chat is still empty */}
        {!hasUserMessages && (
          <div className="pt-8 flex flex-col items-center gap-3">
            <span className="text-[11px] font-mono text-zinc-500">
              Rompe el hielo
            </span>
            <div className="flex flex-wrap justify-center gap-1.5">
              {ICEBREAKERS.map((line) => (
                <button
                  key={line}
                  type="button"
                  onClick={() => handleDraftChange(line)}
                  className="px-3 py-1.5 rounded-full bg-white/[0.04] hover:bg-[#a855f7]/20 border border-white/[0.08] hover:border-[#a855f7]/50 text-xs text-zinc-300 hover:text-white transition-all cursor-pointer"
                >
                  {line}
                </button>
              ))}
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Live Typing Indicator */}
      <div className="h-4 px-3 flex items-center">
        {typingArtist && (
          <span className="text-[10px] font-mono text-[#c084fc] animate-pulse">
            {typingArtist} escribiendo...
          </span>
        )}
      </div>

      {reportNotice && (
        <p className="text-[11px] font-mono text-emerald-300 bg-emerald-950/50 border border-emerald-500/30 rounded-xl px-3 py-1.5 mb-2 text-center">
          {reportNotice}
        </p>
      )}

      {error && (
        <p className="text-[11px] font-mono text-red-300 bg-red-950/50 border border-red-500/30 rounded-xl px-3 py-1.5 mb-2 text-center">
          {error}
        </p>
      )}

      {/* Sleek Floating Pill Composer + Separate Games Pill */}
      <div className="shrink-0 space-y-1.5 pb-1">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-1">
            {REACTION_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => handleTriggerReaction(emoji)}
                aria-label={`Reaccionar ${emoji}`}
                className="w-7 h-7 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-sm transition-transform active:scale-125 cursor-pointer"
              >
                {emoji}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowSnakeGame(true)}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-mono font-bold transition-all cursor-pointer active:scale-95 ${
                snakeInvite?.active
                  ? 'bg-[#a855f7]/25 border-[#fbbf24]/70 text-[#fbbf24] shadow-[0_0_16px_rgba(168,85,247,0.45)] animate-pulse'
                  : 'bg-white/[0.04] hover:bg-[#a855f7]/20 border-white/[0.1] hover:border-[#a855f7]/50 text-[#fbbf24]'
              }`}
            >
              <Gamepad2 className="w-3.5 h-3.5" />
              <span>Snake</span>
              {snakeInvite?.active && (
                <span className="text-[10px] text-white">{snakeInvite.playerCount}/6</span>
              )}
            </button>
            <Link
              href="/playground?from=rooms"
              title="Explorar RG Playground"
              className="inline-flex items-center px-2.5 py-1 rounded-full border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.09] hover:border-[#a855f7]/40 text-[10px] font-mono text-zinc-400 hover:text-white transition-colors"
            >
              Playground
            </Link>
          </div>
        </div>

        <form
          onSubmit={(e) => void handleSendMessage(e)}
          className="flex items-center gap-1.5 rounded-full bg-[#14121b] border border-white/[0.1] focus-within:border-[#a855f7]/70 p-1.5 shadow-[0_8px_30px_rgba(0,0,0,0.45)] transition-colors"
        >
          <button
            type="button"
            onClick={() => {
              if (isGuest) {
                setSignupPromptReason('Para crear, guardar y enviar RG Stickers, crea tu cuenta gratis en segundos.');
                return;
              }
              setShowStickerModal(true);
            }}
            title="RG Stickers"
            className="shrink-0 w-9 h-9 rounded-full bg-white/[0.05] hover:bg-[#a855f7]/25 text-[#c084fc] flex items-center justify-center transition-colors cursor-pointer"
          >
            <Sticker className="w-4 h-4" />
          </button>

          <input
            type="text"
            value={draft}
            onChange={(e) => handleDraftChange(e.target.value)}
            maxLength={500}
            placeholder="Mensaje..."
            className="flex-1 min-w-0 bg-transparent px-2 py-1.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none"
          />

          <button
            type="submit"
            disabled={!draft.trim() || isSending}
            aria-label="Enviar mensaje"
            className="shrink-0 w-9 h-9 rounded-full bg-gradient-to-r from-[#a855f7] to-[#7c3aed] hover:from-[#c084fc] hover:to-[#a855f7] text-white flex items-center justify-center transition-all disabled:opacity-30 cursor-pointer active:scale-95"
          >
            {isSending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
          </button>
        </form>
      </div>

      {showAvatarPicker && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Elegir icono de perfil"
          onClick={() => setShowAvatarPicker(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-t-3xl sm:rounded-3xl bg-[#111015]/95 backdrop-blur-xl border border-white/10 shadow-[0_24px_80px_rgba(0,0,0,0.85)] p-5 text-white space-y-4"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono font-extrabold uppercase tracking-[0.18em] text-[#c084fc]">
                Tu Icono
              </span>
              <button
                type="button"
                onClick={() => setShowAvatarPicker(false)}
                className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setShowAvatarPicker(false);
                if (isGuest) {
                  setSignupPromptReason('Para crear tu icono sticker con tu propia foto, crea tu cuenta gratis.');
                  return;
                }
                avatarInputRef.current?.click();
              }}
              className="w-full py-2.5 rounded-full bg-gradient-to-r from-[#a855f7] to-[#7c3aed] hover:from-[#c084fc] hover:to-[#a855f7] text-xs font-mono font-bold text-white flex items-center justify-center gap-2 cursor-pointer transition-all shadow-md"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Crear icono con mi foto</span>
            </button>

            {savedStickersForAvatar.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                  Tus stickers
                </span>
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {savedStickersForAvatar.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => void handleSelectSavedStickerAsAvatar(st)}
                      className={`w-12 h-12 rounded-full overflow-hidden border-2 shrink-0 bg-black/50 p-0.5 cursor-pointer transition-transform active:scale-95 ${
                        myAvatarUrl === st.public_url ? 'border-[#fbbf24]' : 'border-white/15 hover:border-[#a855f7]'
                      }`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={st.public_url} alt="Sticker" className="w-full h-full object-contain" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-4 gap-2.5">
              {RG_AVATAR_BADGES.map((b) => {
                const selected = myAvatarUrl === toBadgeAvatarValue(b.id);
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => void handleSelectBadge(b.id)}
                    className={`aspect-square rounded-2xl border flex flex-col items-center justify-center gap-1 transition-all cursor-pointer active:scale-95 ${
                      selected
                        ? 'bg-[#a855f7]/25 border-[#fbbf24] ring-1 ring-[#fbbf24]/70'
                        : 'bg-white/[0.03] hover:bg-white/[0.08] border-white/[0.07]'
                    }`}
                  >
                    <span
                      className={`w-10 h-10 rounded-full bg-gradient-to-br ${b.bg} border ${b.ring} flex items-center justify-center text-xl shadow-md`}
                    >
                      {b.emoji}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Report & Mute Safety Modal (captures evidence snapshot) */}
      {reportTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Reportar mensaje"
          onClick={() => setReportTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-t-3xl sm:rounded-3xl bg-[#111015]/95 backdrop-blur-xl border border-white/10 shadow-[0_24px_80px_rgba(0,0,0,0.85)] p-5 text-white space-y-4"
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-mono font-extrabold uppercase tracking-[0.16em] text-amber-400">
                <Flag className="w-3.5 h-3.5" />
                <span>Reportar a {reportTarget.artist_name}</span>
              </span>
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              {(
                [
                  { id: 'acoso', label: 'Acoso / falta de respeto' },
                  { id: 'contenido_inapropiado', label: 'Contenido inapropiado' },
                  { id: 'menor_o_seguridad', label: 'Seguridad / posible menor' },
                  { id: 'spam', label: 'Spam o estafa' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={isReporting}
                  onClick={() => void handleSubmitReport(item.id)}
                  className="w-full px-4 py-2.5 rounded-xl bg-white/[0.04] hover:bg-red-500/20 border border-white/[0.08] hover:border-red-500/40 text-xs font-mono text-left text-zinc-200 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                >
                  {item.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => handleMuteUser(reportTarget.user_id)}
              className="w-full py-2.5 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[11px] font-mono text-zinc-400 hover:text-white cursor-pointer transition-colors"
            >
              Solo silenciar a {reportTarget.artist_name}
            </button>
          </div>
        </div>
      )}

      {showSnakeGame && (
        <RgSnakeArena
          roomId={room.id}
          currentUserId={actorId}
          artistName={artistName || 'Artista'}
          isGuest={isGuest}
          bonusAssets={snakeBonusAssets}
          onBroadcastInvite={(signal) => {
            void channelRef.current?.send({
              type: 'broadcast',
              event: 'snake_invite',
              payload: signal,
            });
          }}
          onClose={() => setShowSnakeGame(false)}
        />
      )}

      {showStickerModal && (
        <RgStickerCreatorModal
          roomId={room.id}
          isVip={isVip}
          onClose={() => setShowStickerModal(false)}
          onSent={(sentMsg) => {
            if (sentMsg) {
              setMessages((prev) =>
                prev.some((m) => m.id === sentMsg.id) ? prev : [...prev, sentMsg].slice(-40)
              );
              void channelRef.current?.send({
                type: 'broadcast',
                event: 'new_message',
                payload: sentMsg,
              });
            }
            setTimeout(scrollToBottom, 80);
          }}
        />
      )}

      {/* Sleek Guest-to-Account Conversion Modal (only when guest tries to upload) */}
      {signupPromptReason && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Crea tu cuenta gratis"
          onClick={() => setSignupPromptReason(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-t-3xl sm:rounded-3xl bg-[#111015]/95 backdrop-blur-xl border border-white/10 shadow-[0_24px_80px_rgba(0,0,0,0.85)] p-6 text-white space-y-5 text-center"
          >
            <div className="w-12 h-12 rounded-2xl bg-[#a855f7]/20 border border-[#a855f7]/45 flex items-center justify-center mx-auto">
              <Sparkles className="w-6 h-6 text-[#fbbf24]" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-base font-extrabold tracking-tight text-white">
                Crea tu cuenta gratis
              </h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                {signupPromptReason}
              </p>
            </div>
            <div className="space-y-2.5">
              <Link
                href="/login?mode=signup&redirect=%2Frooms"
                className="w-full py-3 rounded-full bg-gradient-to-r from-[#a855f7] to-[#7c3aed] hover:from-[#c084fc] hover:to-[#a855f7] text-white text-xs font-mono font-extrabold uppercase tracking-[0.14em] flex items-center justify-center shadow-[0_8px_24px_rgba(168,85,247,0.35)] transition-all"
              >
                Crear cuenta gratis →
              </Link>
              <Link
                href="/login?redirect=%2Frooms"
                className="block py-2 text-[11px] font-mono text-zinc-400 hover:text-white transition-colors"
              >
                Ya tengo cuenta · Iniciar sesión
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
