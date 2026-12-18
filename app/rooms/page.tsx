import React from 'react';
import { unstable_cache } from 'next/cache';
import { Navbar } from '@/components/layout';
import { getCurrentUser } from '@/lib/auth/server';
import { resolveRoomIdentity } from '@/lib/rooms/serverIdentity';
import { readGuestSession } from '@/lib/rooms/guestSession';
import { getPublishedBeats } from '@/lib/data/beats';
import type { RgRoomBeatItem } from '@/lib/rooms/types';
import { RgRoomsClient } from '@/components/rooms/RgRoomsClient';

export const dynamic = 'force-dynamic';

// Cache public beats list for 2 minutes so /rooms opens instantaneously
const getCachedRoomBeats = unstable_cache(
  async () => getPublishedBeats(),
  ['rg-rooms-beats-v1'],
  { revalidate: 120 }
);

export const metadata = {
  title: 'La Plaza · RG Rooms | RGodBeat',
  description: 'La Plaza de RGodBeat: entra con tu nombre, comparte música y chatea en vivo.',
};

export default async function RoomsPage() {
  const [user, guest, publishedBeats] = await Promise.all([
    getCurrentUser(),
    readGuestSession(),
    getCachedRoomBeats().catch(() => []),
  ]);

  const identity = user ? await resolveRoomIdentity(user) : null;

  const beats: RgRoomBeatItem[] = publishedBeats
    .filter((b) => Boolean(b.previewAudioUrl))
    .slice(0, 40)
    .map((b) => ({
      id: b.id,
      slug: b.slug,
      title: b.title,
      bpm: b.bpm || 140,
      key: b.key || 'C',
      cover: b.cover || '',
      previewUrl: b.previewAudioUrl || '',
    }));

  return (
    <div className="min-h-screen bg-[#08080a] text-white flex flex-col">
      <Navbar />
      <main className="flex-1 pt-20 sm:pt-24">
        <RgRoomsClient
          currentUserId={identity?.userId || guest?.guestId || ''}
          initialArtistName={identity?.artistName || guest?.artistName || ''}
          initialAvatarUrl={identity?.avatarUrl || guest?.avatarUrl || null}
          initialIsVip={Boolean(identity?.isVip)}
          initialIsGuest={!identity}
          beats={beats}
        />
      </main>
    </div>
  );
}
