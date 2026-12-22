import React from 'react';
import { Navbar } from '@/components/layout';
import { PlaygroundCatalogClient } from '@/components/playground/PlaygroundCatalogClient';

export const metadata = {
  title: 'RG Playground | RGodBeat',
  description:
    'Minijuegos rápidos, arcade y retos musicales dentro de RGodBeat. Juega desde tu teléfono o computadora.',
};

interface PlaygroundPageProps {
  searchParams?: Promise<{ from?: string }>;
}

export default async function PlaygroundPage({ searchParams }: PlaygroundPageProps) {
  const params = searchParams ? await searchParams : undefined;
  const cameFromRooms = params?.from === 'rooms';

  return (
    <div className="min-h-screen bg-[#08080a] text-white flex flex-col">
      <Navbar />
      <main className="flex-1 pt-20 sm:pt-24">
        <PlaygroundCatalogClient cameFromRooms={cameFromRooms} />
      </main>
    </div>
  );
}
