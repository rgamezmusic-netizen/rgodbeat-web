import React from 'react';
import { Navbar } from '@/components/layout';
import { RhythmGameClient } from '@/components/playground/RhythmGameClient';

export const metadata = {
  title: 'RG Rhythm · RG Playground | RGodBeat',
  description:
    'Escucha la secuencia rítmica y repítela a tiempo en los pads de RGodBeat Playground.',
};

export default function PlaygroundRhythmPage() {
  return (
    <div className="min-h-screen bg-[#08080a] text-white flex flex-col">
      <Navbar />
      <main className="flex-1 pt-20 sm:pt-24">
        <RhythmGameClient />
      </main>
    </div>
  );
}
