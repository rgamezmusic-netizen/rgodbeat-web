import React from 'react';
import { Navbar } from '@/components/layout';
import { SnakePlaygroundClient } from '@/components/playground/SnakePlaygroundClient';

export const metadata = {
  title: 'RG Snake · RG Playground | RGodBeat',
  description:
    'Juega RG Snake en 360° desde móvil o escritorio. Controles táctiles suaves, turbo, poderes y récord personal.',
};

export default function PlaygroundSnakePage() {
  return (
    <div className="min-h-screen bg-[#08080a] text-white flex flex-col">
      <Navbar />
      <main className="flex-1 pt-20 sm:pt-24">
        <SnakePlaygroundClient />
      </main>
    </div>
  );
}
