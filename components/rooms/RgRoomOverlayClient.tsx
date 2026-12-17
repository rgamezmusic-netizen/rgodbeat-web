"use client";

import React, { useCallback, useEffect, useState } from 'react';
import { AudioLines, Music2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { resolveAvatarBadge } from '@/lib/rooms/badges';
import type { RgRoomBeatItem, RgRoomMessage } from '@/lib/rooms/types';

interface RgRoomOverlayClientProps {
  roomId: string;
  initialRoomLabel: string;
  initialMessages: RgRoomMessage[];
}

export function RgRoomOverlayClient({
  roomId,
  initialRoomLabel,
  initialMessages,
}: RgRoomOverlayClientProps) {
  const [roomLabel, setRoomLabel] = useState(initialRoomLabel);
  const [messages, setMessages] = useState<RgRoomMessage[]>(initialMessages.slice(-10));
  const [nowPlaying, setNowPlaying] = useState<{ title: string; subtitle: string; isSample?: boolean } | null>(null);
  const [floatingReactions, setFloatingReactions] = useState<
    Array<{ id: string; emoji: string; leftPct: number; topPct: number }>
  >([]);

  const spawnReaction = useCallback((emoji: string) => {
    const id = `${Math.random().toString(36).slice(2, 9)}`;
    const leftPct = 20 + Math.round(Math.random() * 60);
    const topPct = 24 + Math.round(Math.random() * 44);
    setFloatingReactions((prev) => [...prev.slice(-12), { id, emoji, leftPct, topPct }]);
    setTimeout(() => {
      setFloatingReactions((prev) => prev.filter((r) => r.id !== id));
    }, 1800);
  }, []);

  // Force pure transparent background for OBS Browser Source
  useEffect(() => {
    const prevHtmlBg = document.documentElement.style.background;
    const prevBodyBg = document.body.style.background;
    const prevOverflow = document.body.style.overflow;
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    document.body.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.background = prevHtmlBg;
      document.body.style.background = prevBodyBg;
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`rg-room:${roomId}`)
      .on('broadcast', { event: 'new_message' }, ({ payload }) => {
        const incoming = payload as RgRoomMessage | null;
        if (!incoming?.id || incoming.message_type === 'system') return;
        setMessages((prev) =>
          prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming].slice(-10)
        );
      })
      .on('broadcast', { event: 'delete_message' }, ({ payload }) => {
        const removedId = (payload as { id?: string })?.id;
        if (!removedId) return;
        setMessages((prev) => prev.filter((m) => m.id !== removedId));
      })
      .on('broadcast', { event: 'reaction' }, ({ payload }) => {
        const p = payload as { emoji?: string };
        if (p?.emoji) spawnReaction(p.emoji);
      })
      .on('broadcast', { event: 'room_renamed' }, ({ payload }) => {
        const p = payload as { customName?: string | null };
        if (p?.customName) setRoomLabel(p.customName);
      })
      .on('broadcast', { event: 'beat_sync' }, ({ payload }) => {
        const p = payload as { beat?: RgRoomBeatItem | null; isPlaying?: boolean };
        if (!p?.beat || !p.isPlaying) {
          setNowPlaying(null);
          return;
        }
        setNowPlaying({ title: p.beat.title, subtitle: `${p.beat.bpm} BPM` });
      })
      .on('broadcast', { event: 'sample_sync' }, ({ payload }) => {
        const p = payload as { sample?: { title?: string; ownerName?: string } | null; isPlaying?: boolean };
        if (!p?.sample || !p.isPlaying) {
          setNowPlaying(null);
          return;
        }
        setNowPlaying({
          title: p.sample.title || 'Track en vivo',
          subtitle: p.sample.ownerName || 'En vivo',
          isSample: true,
        });
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [roomId, spawnReaction]);

  return (
    <div className="fixed inset-0 flex flex-col justify-end p-3 pointer-events-none select-none overflow-hidden bg-transparent">
      {/* Subtle Top Live Pill + Now Playing */}
      <div className="mb-auto flex flex-col gap-1.5 items-start">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-black/70 backdrop-blur-md border border-white/15 shadow-lg">
          <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399] animate-pulse" />
          <span className="text-[11px] font-mono font-extrabold tracking-wider text-white">
            {roomLabel}
          </span>
          <span className="text-[10px] font-mono text-[#c084fc]">
            rgodbeat.com/rooms
          </span>
        </div>

        {nowPlaying && (
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#1a1326]/85 backdrop-blur-md border border-[#a855f7]/50 shadow-lg max-w-full">
            {nowPlaying.isSample ? (
              <AudioLines className="w-3.5 h-3.5 text-[#fbbf24] animate-pulse shrink-0" />
            ) : (
              <Music2 className="w-3.5 h-3.5 text-[#c084fc] shrink-0" />
            )}
            <span className="text-[11px] font-bold text-white truncate">
              {nowPlaying.title}
            </span>
            <span className="text-[10px] font-mono text-[#fbbf24] shrink-0">
              {nowPlaying.subtitle}
            </span>
          </div>
        )}
      </div>

      {/* Floating Live Reactions (centered in middle of screen) */}
      <div className="pointer-events-none fixed inset-x-0 top-[18%] bottom-[22%] z-30 overflow-hidden">
        {floatingReactions.map((r) => (
          <span
            key={r.id}
            style={{ left: `${r.leftPct}%`, top: `${r.topPct}%` }}
            className="absolute text-4xl sm:text-5xl animate-bounce drop-shadow-[0_6px_18px_rgba(0,0,0,0.85)]"
          >
            {r.emoji}
          </span>
        ))}
      </div>

      {/* Clean Transparent-Safe Chat Stream */}
      <div className="flex flex-col gap-2 justify-end overflow-hidden pt-4">
        {messages.map((msg) => {
          const badge = resolveAvatarBadge(msg.avatar_url);
          return (
          <div key={msg.id} className="flex items-end gap-2 max-w-full">
            <div
              className={`w-8 h-8 rounded-full overflow-hidden border flex items-center justify-center shrink-0 shadow-md ${
                badge
                  ? `bg-gradient-to-br ${badge.bg} ${badge.ring} text-base`
                  : 'bg-[#a855f7]/70 border-white/25 text-[11px] font-bold text-white'
              }`}
            >
              {badge ? (
                <span>{badge.emoji}</span>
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

            <div className="flex flex-col items-start min-w-0">
              <span className="text-[10px] font-mono font-bold text-[#e9d5ff] drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)] px-1.5 mb-0.5">
                {msg.artist_name}
              </span>

              {msg.message_type === 'sticker' && msg.sticker_url ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={msg.sticker_url}
                  alt="RG Sticker"
                  className="w-28 h-28 object-contain drop-shadow-[0_8px_18px_rgba(0,0,0,0.85)]"
                />
              ) : (
                <div className="px-3.5 py-2 rounded-[18px] rounded-bl-[6px] bg-black/75 backdrop-blur-md border border-white/15 text-[13.5px] leading-snug text-white shadow-[0_6px_24px_rgba(0,0,0,0.65)] break-words max-w-[340px]">
                  {msg.body}
                </div>
              )}
            </div>
          </div>
          );
        })}
      </div>
    </div>
  );
}
