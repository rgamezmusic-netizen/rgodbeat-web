import React from 'react';
import { Navbar } from '@/components/layout';
import { DailyPuzzleClient } from '@/components/playground/DailyPuzzleClient';

export const metadata = {
  title: 'RG Daily Puzzle · RG Playground | RGodBeat',
  description:
    'Adivina la palabra musical de 5 letras del día en 6 intentos y comparte tu resultado en RGodBeat.',
};

export default function PlaygroundDailyPuzzlePage() {
  return (
    <div className="min-h-screen bg-[#08080a] text-white flex flex-col">
      <Navbar />
      <main className="flex-1 pt-20 sm:pt-24">
        <DailyPuzzleClient />
      </main>
    </div>
  );
}
