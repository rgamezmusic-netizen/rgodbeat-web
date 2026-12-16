"use client";

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  AudioLines,
  Camera,
  Check,
  Clock,
  Crown,
  Gamepad2,
  Loader2,
  LogOut,
  MessageSquare,
  Mic,
  Minus,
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
  X,
} from 'lucide-react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import {
  getRoomUserBadge,
  MAX_VIP_ROOM_SIZE,
  type RgActiveRoomSummary,
  type RgRoom,
  type RgRoomBeatItem,
  type RgRoomMember,
  type RgRoomMessage,
  type RgRoomSize,
  type RgRoomUserStats,
} from '@/lib/rooms/types';
import { RgStickerCreatorModal } from './RgStickerCreatorModal';
import { RgSnakeArena } from './minigames/RgSnakeArena';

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
    const side = Math.min(bmp.width, bmp.height);
    const sx = (bmp.width - side) / 2;
    const sy = (bmp.height - side) / 2;
    ctx.drawImage(bmp, sx, sy, side, side, 0, 0, size, size);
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
  const [isVip, setIsVip] = useState<boolean>(initialIsVip);
  const [myAvatarUrl, setMyAvatarUrl] = useState<string | null>(initialAvatarUrl);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [room, setRoom] = useState<RgRoom | null>(null);
  const [activeRooms, setActiveRooms] = useState<RgActiveRoomSummary[]>([]);
  const [members, setMembers] = useState<RgRoomMember[]>([]);
  const [messages, setMessages] = useState<RgRoomMessage[]>([]);
  const [stats, setStats] = useState<RgRoomUserStats | null>(null);
  const [isLoadingInitial, setIsLoadingInitial] = useState(true);
  const [isJoining, setIsJoining] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [showStickerModal, setShowStickerModal] = useState(false);
  const [showSnakeGame, setShowSnakeGame] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [copiedObs, setCopiedObs] = useState(false);
  const [typingArtist, setTypingArtist] = useState<string | null>(null);
  const [floatingReactions, setFloatingReactions] = useState<
    Array<{ id: string; emoji: string; leftPct: number }>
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
  const [beatChangedBy, setBeatChangedBy] = useState<string | null>(null);
  const beatAudioRef = useRef<HTMLAudioElement | null>(null);

  // Ephemeral Live Sample state (owner-only Play/Pause/Remove; deleted on remove/leave)
  const [activeSample, setActiveSample] = useState<RgRoomLiveSample | null>(null);
  const [samplePlaying, setSamplePlaying] = useState(false);
  const [sampleNeedsUnlock, setSampleNeedsUnlock] = useState(false);
  const [sampleRemainingSec, setSampleRemainingSec] = useState<number>(600);
  const [isUploadingSample, setIsUploadingSample] = useState(false);
  const sampleAudioRef = useRef<HTMLAudioElement | null>(null);
  const sampleInputRef = useRef<HTMLInputElement>(null);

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
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !room || isUploadingSample) return;
    if (file.size > 10 * 1024 * 1024) {
      setError('El track debe pesar máximo 10 MB (ideal para MP3/M4A).');
      return;
    }
    setIsUploadingSample(true);
    setShowBeatPicker(false);
    setError(null);
    try {
      // Remove any previous sample owned by this user first
      if (activeSample && activeSample.ownerId === currentUserId) {
        await deleteSampleFromServer(activeSample);
      }
      // Pause any catalog beat while showing a sample
      applyBeatPlayback(null, false);

      const cleanTitle = file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Track en vivo';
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
    const leftPct = 15 + Math.round(Math.random() * 70);
    setFloatingReactions((prev) => [...prev.slice(-10), { id, emoji, leftPct }]);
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
        return;
      }
      setActiveBeat(beat);
      if (audio) {
        if (audio.src !== beat.previewUrl) {
          audio.src = beat.previewUrl;
          audio.currentTime = 0;
        }
        if (shouldPlay) {
          audio
            .play()
            .then(() => setBeatPlaying(true))
            .catch(() => setBeatPlaying(false));
        } else {
          audio.pause();
          setBeatPlaying(false);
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
        if (data.stats) setStats(data.stats);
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
  ]);

  const handleJoinRoom = async (
    opts?: { mode?: 'create' | 'random' | 'direct'; roomId?: string }
  ) => {
    if (isJoining) return;
    if (isGuest && guestNameInput.trim().length < 2) {
      setError('Escribe tu nombre o alias (mínimo 2 letras).');
      return;
    }
    setIsJoining(true);
    setError(null);
    try {
      const res = await fetch('/api/rooms/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: opts?.mode || 'create',
          roomId: opts?.roomId,
          roomSize: selectedSize,
          guestName: isGuest ? guestNameInput.trim() : undefined,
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
      if (data.stats) setStats(data.stats);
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
      setShowBeatPicker(false);
      setIsEditingName(false);
      setRoom(null);
      setMembers([]);
      setMessages([]);
      setDraft('');
      fetch('/api/rooms/join', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.stats) setStats(d.stats);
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
          {isGuest ? (
            <Link
              href="/login?redirect=%2Frooms"
              className="text-[11px] font-mono text-[#c084fc] hover:text-white transition-colors"
            >
              Iniciar sesión
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => avatarInputRef.current?.click()}
              disabled={isUploadingAvatar}
              title="Cambiar tu icono de perfil"
              className="inline-flex items-center gap-2 text-[11px] font-mono text-zinc-300 hover:text-white transition-colors cursor-pointer group"
            >
              <span
                className={`relative w-7 h-7 rounded-full overflow-hidden bg-[#a855f7]/30 flex items-center justify-center text-[11px] font-bold text-white ring-2 ${
                  isVip ? 'ring-[#fbbf24]' : 'ring-white/15'
                }`}
              >
                {myAvatarUrl ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img src={myAvatarUrl} alt={artistName} className="w-full h-full object-cover" />
                ) : (
                  (artistName || 'A').charAt(0).toUpperCase()
                )}
                <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                  <Camera className="w-3 h-3 text-white" />
                </span>
              </span>
              <span>{artistName}</span>
            </button>
          )}
        </div>

        <div className="space-y-2 text-center">
          <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.25em] text-[#c084fc]">
            <Sparkles className="w-3 h-3" />
            <span>LA PLAZA</span>
          </span>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white">
            RG ROOMS
          </h1>
          <p className="text-xs font-mono text-zinc-400">
            Beats · Chat en vivo · Stickers
          </p>
          {stats && (
            <div className="pt-2 flex items-center justify-center">
              <div className="inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-3.5 py-1.5 rounded-full bg-white/[0.03] border border-white/[0.07] text-[11px] font-mono">
                <span className="inline-flex items-center gap-1 text-[#fbbf24] font-bold">
                  <Crown className="w-3 h-3" />
                  <span>{getRoomUserBadge(stats)}</span>
                </span>
                <span className="text-zinc-700">·</span>
                <span className="text-zinc-400">
                  <strong className="text-white">{stats.rooms_created}</strong> creadas
                </span>
                <span className="text-zinc-700">·</span>
                <span className="text-zinc-400">
                  <strong className="text-white">{stats.rooms_joined}</strong> sesiones
                </span>
                <span className="text-zinc-700">·</span>
                <span className="text-zinc-400">
                  <strong className="text-white">{stats.stickers_sent}</strong> stickers
                </span>
              </div>
            </div>
          )}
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
                <div className="text-[11px] text-zinc-500 mt-0.5">
                  {size === 3 ? 'Íntima' : 'Grupal'}
                </div>
              </button>
            );
          })}
        </div>

        {/* VIP Custom Size Picker (up to 23 people) */}
        {isVip ? (
          <div className="rounded-2xl bg-white/[0.025] border border-[#fbbf24]/25 px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <Crown className="w-3.5 h-3.5 text-[#fbbf24]" />
              <span className="text-[11px] font-mono font-bold text-[#fbbf24] uppercase tracking-wider">
                VIP · Hasta {MAX_VIP_ROOM_SIZE}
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
        ) : (
          <div className="rounded-full bg-white/[0.025] border border-white/[0.06] px-4 py-2 flex items-center justify-center gap-2 text-[11px] font-mono text-zinc-400">
            <Crown className="w-3.5 h-3.5 text-[#fbbf24]" />
            <span>VIP: salas hasta 23 · renombrar sala · 30 stickers</span>
          </div>
        )}

        {error && (
          <p className="text-xs font-mono text-red-300 bg-red-950/50 border border-red-500/40 rounded-xl px-4 py-2.5 text-center">
            {error}
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={isJoining}
            onClick={() => void handleJoinRoom({ mode: 'random' })}
            className="w-full py-3.5 px-6 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-[#a855f7]/45 text-white font-mono text-xs font-extrabold uppercase tracking-[0.16em] flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-[0.98] disabled:opacity-50"
          >
            {isJoining ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <Shuffle className="w-4 h-4 text-[#fbbf24]" />
                <span>Encontrar Room</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={isJoining}
            onClick={() => void handleJoinRoom({ mode: 'create' })}
            className="w-full py-3.5 px-6 rounded-full bg-gradient-to-r from-[#a855f7] to-[#7c3aed] hover:from-[#c084fc] hover:to-[#a855f7] text-white font-mono text-xs font-extrabold uppercase tracking-[0.16em] shadow-[0_0_28px_rgba(168,85,247,0.4)] flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-[0.98] disabled:opacity-50"
          >
            {isJoining ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <MessageSquare className="w-4 h-4" />
                <span>Abrir Room {selectedSize}</span>
              </>
            )}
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
            <div className="rounded-2xl bg-white/[0.02] border border-white/[0.06] py-5 px-4 text-center text-xs font-mono text-zinc-500">
              Ningún canal activo ahora · Abre el primero arriba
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
                    onClick={() => void handleJoinRoom({ mode: 'direct', roomId: ch.id })}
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
        loop
        controlsList="nodownload noplaybackrate"
        onContextMenu={(e) => e.preventDefault()}
        onEnded={() => setBeatPlaying(false)}
        className="hidden"
      />
      <audio
        ref={sampleAudioRef}
        controlsList="nodownload noplaybackrate"
        onContextMenu={(e) => e.preventDefault()}
        onEnded={() => setSamplePlaying(false)}
        className="hidden"
      />

      {/* Floating Live Reactions Overlay */}
      <div className="pointer-events-none fixed inset-x-0 bottom-24 z-40 h-44 max-w-2xl mx-auto overflow-hidden">
        {floatingReactions.map((r) => (
          <span
            key={r.id}
            style={{ left: `${r.leftPct}%` }}
            className="absolute bottom-2 text-2xl sm:text-3xl animate-bounce drop-shadow-[0_0_12px_rgba(168,85,247,0.85)] transition-all duration-1000"
          >
            {r.emoji}
          </span>
        ))}
      </div>

      {/* Ultra-Clean Minimal Top Bar (with User's Web Profile Icon at the Head of the Chat) */}
      <div className="shrink-0 rounded-2xl bg-[#121018]/90 backdrop-blur-md border border-white/[0.08] px-3 py-2.5 flex items-center justify-between gap-2 shadow-lg">
        <div className="flex items-center gap-2 min-w-0">
          {/* Your Unified Web Profile Avatar Icon */}
          <button
            type="button"
            onClick={() => {
              if (isGuest) {
                setSignupPromptReason('Para poner tu foto de perfil en toda la web, crea tu cuenta gratis en segundos.');
                return;
              }
              avatarInputRef.current?.click();
            }}
            disabled={isUploadingAvatar}
            title={isGuest ? 'Crea cuenta para subir tu foto' : 'Tu icono de perfil (toca para cambiar)'}
            className={`relative w-8 h-8 rounded-full overflow-hidden bg-[#a855f7]/35 flex items-center justify-center text-xs font-bold text-white shrink-0 ring-2 cursor-pointer group ${
              isVip ? 'ring-[#fbbf24]' : 'ring-[#a855f7]/60'
            }`}
          >
            {myAvatarUrl ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={myAvatarUrl} alt={artistName} className="w-full h-full object-cover" />
            ) : (
              (artistName || 'A').charAt(0).toUpperCase()
            )}
            <span className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
              {isUploadingAvatar ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
              ) : (
                <Camera className="w-3.5 h-3.5 text-white" />
              )}
            </span>
          </button>
          {isEditingName ? (
            <form onSubmit={(e) => void handleSaveRoomName(e)} className="flex items-center gap-1.5">
              <input
                type="text"
                value={nameDraft}
                maxLength={32}
                autoFocus
                onChange={(e) => setNameDraft(e.target.value)}
                placeholder={`ROOM ${members.length} ON`}
                className="w-32 sm:w-44 rounded-full bg-black/70 border border-[#a855f7] px-2.5 py-1 text-xs font-mono text-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={isSavingName}
                className="p-1 rounded-full bg-[#a855f7] text-white cursor-pointer"
                aria-label="Guardar nombre"
              >
                <Check className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => setIsEditingName(false)}
                className="p-1 rounded-full text-zinc-400 hover:text-white cursor-pointer"
                aria-label="Cancelar"
              >
                <X className="w-3 h-3" />
              </button>
            </form>
          ) : (
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs font-mono font-extrabold tracking-wider text-white truncate">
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

          {/* Compact Overlapping Avatar Stack */}
          <div className="hidden xs:flex sm:flex items-center -space-x-1.5 overflow-hidden pl-1">
            {members.slice(0, 6).map((m) => {
              const isHost = room.created_by === m.user_id;
              return (
                <div
                  key={m.id}
                  title={isHost ? `${m.artist_name} · Host` : m.artist_name}
                  className={`w-6 h-6 rounded-full ring-2 overflow-hidden bg-[#a855f7]/35 flex items-center justify-center text-[10px] font-bold text-white shrink-0 ${
                    isHost ? 'ring-[#fbbf24]' : 'ring-[#121018]'
                  }`}
                >
                  {m.avatar_url ? (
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
            {members.length > 6 && (
              <span className="w-6 h-6 rounded-full ring-2 ring-[#121018] bg-zinc-800 text-[9px] font-mono text-zinc-300 flex items-center justify-center shrink-0">
                +{members.length - 6}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-mono text-zinc-500 mr-1">
            <Clock className="w-3 h-3" />
            {formatRemaining48h(room.expires_at)}
          </span>

          <button
            type="button"
            onClick={() => setShowBeatPicker((v) => !v)}
            title="Beats y Sample en vivo"
            className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
              activeBeat || activeSample || showBeatPicker
                ? 'bg-[#a855f7]/25 border-[#a855f7] text-[#fbbf24]'
                : 'bg-white/[0.04] hover:bg-white/[0.1] border-white/[0.08] text-zinc-300 hover:text-white'
            }`}
          >
            {isUploadingSample ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Music2 className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowSnakeGame(true)}
            title="Minijuego RG Snake"
            className="w-8 h-8 rounded-full bg-white/[0.04] hover:bg-[#a855f7]/25 border border-white/[0.08] hover:border-[#a855f7]/50 flex items-center justify-center text-[#fbbf24] hover:text-white transition-colors cursor-pointer"
          >
            <Gamepad2 className="w-3.5 h-3.5" />
          </button>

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
                  ? 'Solo tú controlas Play · se borra al quitar'
                  : `De ${activeSample.ownerName} · en vivo`}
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
                  Mostrar tu track en vivo
                </div>
                <div className="text-[10px] font-mono text-zinc-400 truncate">
                  Máx 10 MB · solo tú das Play · se borra en 10 min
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
            En vivo · últimos 40 · se borra al cerrar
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

          const isOwn = msg.user_id === actorId;
          const timeLabel = new Date(msg.created_at).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          });

          return (
            <div
              key={msg.id}
              className={`group flex gap-2 ${isOwn ? 'flex-row-reverse' : 'flex-row'} ${
                isGrouped ? 'mt-0.5' : 'mt-3.5'
              }`}
            >
              {/* Avatar only on first bubble of a grouped sequence for other artists */}
              {!isOwn && (
                <div className="w-7 shrink-0 flex items-end">
                  {!isGrouped && (
                    <div className="w-7 h-7 rounded-full overflow-hidden bg-[#a855f7]/25 border border-white/10 flex items-center justify-center text-[10px] font-bold text-white">
                      {msg.avatar_url ? (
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
                  )}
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
                    <div
                      className={`px-3.5 py-2 text-[13.5px] leading-snug break-words ${
                        isOwn
                          ? 'bg-gradient-to-br from-[#a855f7] to-[#7c3aed] text-white rounded-[20px] rounded-br-[6px] shadow-[0_4px_18px_rgba(168,85,247,0.22)]'
                          : 'bg-white/[0.06] text-zinc-100 border border-white/[0.07] rounded-[20px] rounded-bl-[6px]'
                      }`}
                    >
                      {msg.body}
                    </div>
                  )}

                  {/* Subtle timestamp + hover-only delete */}
                  <div className="flex items-center gap-1 pb-0.5 shrink-0">
                    <span className="text-[9px] font-mono text-zinc-600 opacity-0 group-hover:opacity-100 transition-opacity">
                      {timeLabel}
                    </span>
                    {isOwn && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteMessage(msg.id)}
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-zinc-600 hover:text-red-400 transition-all cursor-pointer"
                        aria-label="Eliminar mensaje"
                      >
                        <Trash2 className="w-3 h-3" />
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

      {error && (
        <p className="text-[11px] font-mono text-red-300 bg-red-950/50 border border-red-500/30 rounded-xl px-3 py-1.5 mb-2 text-center">
          {error}
        </p>
      )}

      {/* Sleek Floating Pill Composer */}
      <div className="shrink-0 space-y-1.5 pb-1">
        <div className="flex items-center justify-center gap-1">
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

      {showSnakeGame && (
        <RgSnakeArena
          roomId={room.id}
          currentUserId={actorId}
          artistName={artistName || 'Artista'}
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
