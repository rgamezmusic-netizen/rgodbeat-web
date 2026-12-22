"use client";

import React from 'react';
import { RgSnakeArena } from '@/components/rooms/minigames/RgSnakeArena';
import { GameShell } from './GameShell';

interface SnakePlaygroundClientProps {
  artistName?: string;
}

export function SnakePlaygroundClient({ artistName = 'Jugador' }: SnakePlaygroundClientProps) {
  return (
    <GameShell
      title="RG Snake"
      subtitle="Modo rápido en RG Playground · Para jugar multijugador en vivo entra a Rooms"
      backHref="/playground"
      backLabel="Playground"
    >
      <RgSnakeArena
        mode="solo"
        embedded
        artistName={artistName}
        isGuest
      />
    </GameShell>
  );
}
