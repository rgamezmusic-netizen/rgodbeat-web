import React from 'react';
import { Navbar } from '@/components/layout';
import { HarmonyGameClient } from '@/components/playground/HarmonyGameClient';

export const metadata = {
  title: 'RG Harmony · RG Playground | RGodBeat',
  description:
    'Reconoce acordes Mayor, Menor, Maj7 y Sus4 de oído en rondas rápidas.',
};

export default function PlaygroundHarmonyPage() {
  return (
    <div className="min-h-screen bg-[#08080a] text-white flex flex-col">
      <Navbar />
      <main className="flex-1 pt-20 sm:pt-24">
        <HarmonyGameClient />
      </main>
    </div>
  );
}
