"use client";

import React from 'react';
import Link from 'next/link';
import { ArrowLeft, MessageCircle } from 'lucide-react';

interface GameShellProps {
  title: string;
  subtitle?: string;
  backHref?: string;
  backLabel?: string;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Shared layout shell for standalone RG Playground games.
 * Keeps mobile framing clean, dark, and consistent with RGodBeat Studio & Rooms.
 */
export function GameShell({
  title,
  subtitle,
  backHref = '/playground',
  backLabel = 'RG Playground',
  rightSlot,
  children,
}: GameShellProps) {
  return (
    <div className="w-full max-w-4xl mx-auto px-3 sm:px-6 pb-8 pt-2 flex flex-col gap-3">
      <header className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-mono text-zinc-200 transition-colors shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{backLabel}</span>
          </Link>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-extrabold tracking-tight text-white truncate">
              {title}
            </h1>
            {subtitle && (
              <p className="text-[11px] text-zinc-400 truncate hidden sm:block">{subtitle}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {rightSlot}
          <Link
            href="/rooms"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#a855f7]/15 hover:bg-[#a855f7]/25 border border-[#a855f7]/40 text-[11px] font-mono font-bold text-[#e9d5ff] transition-colors"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>Rooms</span>
          </Link>
        </div>
      </header>

      <section>{children}</section>
    </div>
  );
}
