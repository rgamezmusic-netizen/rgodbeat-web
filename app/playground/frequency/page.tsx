import React from 'react';
import { Navbar } from '@/components/layout';
import { FrequencyGameClient } from '@/components/playground/FrequencyGameClient';

export const metadata = {
  title: 'RG Frequency · RG Playground | RGodBeat',
  description:
    'Entrena tu oído de mezcla identificando bandas de EQ en segundos.',
};

export default function PlaygroundFrequencyPage() {
  return (
    <div className="min-h-screen bg-[#08080a] text-white flex flex-col">
      <Navbar />
      <main className="flex-1 pt-20 sm:pt-24">
        <FrequencyGameClient />
      </main>
    </div>
  );
}
