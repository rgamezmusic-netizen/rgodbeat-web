import React from 'react';
import { Navbar } from '@/components/layout';
import { PitchGameClient } from '@/components/playground/PitchGameClient';

export const metadata = {
  title: 'RG Pitch · RG Playground | RGodBeat',
  description:
    'Entrena tu oído musical identificando si la segunda nota es más aguda o más grave.',
};

export default function PlaygroundPitchPage() {
  return (
    <div className="min-h-screen bg-[#08080a] text-white flex flex-col">
      <Navbar />
      <main className="flex-1 pt-20 sm:pt-24">
        <PitchGameClient />
      </main>
    </div>
  );
}
