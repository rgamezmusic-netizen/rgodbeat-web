import type {
  PlaygroundCategoryId,
  PlaygroundCategoryMeta,
  PlaygroundGameEntry,
} from './types';

export const PLAYGROUND_CATEGORIES: readonly PlaygroundCategoryMeta[] = [
  {
    id: 'arcade_relax',
    title: 'ARCADE & RELAX',
    subtitle: 'Partidas rápidas para desconectar y competir sin complicaciones.',
    accentColor: '#a855f7',
  },
  {
    id: 'music_games',
    title: 'MUSIC GAMES',
    subtitle: 'Retos de oído, ritmo y musicalidad hechos para productores y artistas.',
    accentColor: '#fbbf24',
  },
] as const;

/**
 * Centralized RG Playground game registry.
 * To add or toggle a game, update this single typed list.
 * Future games remain marked as `coming_soon` (non-playable) until fully implemented.
 */
export const PLAYGROUND_GAMES: readonly PlaygroundGameEntry[] = [
  {
    id: 'snake',
    name: 'RG Snake',
    shortDescription: 'Arena 360° fluida con poderes, turbo y récords. Juega solo o en sala.',
    category: 'arcade_relax',
    status: 'available',
    route: '/playground/snake',
    icon: 'snake',
    accentColor: '#a855f7',
    difficulty: 'facil',
    supportsSolo: true,
    supportsRoomMultiplayer: true,
    quickHint: 'Desliza el pad 360° en móvil o usa flechas / WASD + Espacio para Turbo.',
  },
  {
    id: 'daily-puzzle',
    name: 'RG Daily Puzzle',
    shortDescription: 'Una palabra musical de 5 letras al día en 6 intentos.',
    category: 'arcade_relax',
    status: 'available',
    route: '/playground/daily-puzzle',
    icon: 'puzzle',
    accentColor: '#34d399',
    difficulty: 'medio',
    supportsSolo: true,
    supportsRoomMultiplayer: false,
    quickHint: 'Misma palabra diaria para toda la comunidad. Comparte tu cuadrícula sin spoilers.',
  },
  {
    id: 'rg-rhythm',
    name: 'RG Rhythm',
    shortDescription: 'Escucha el patrón de golpes y repítelo a tiempo en los 4 pads.',
    category: 'music_games',
    status: 'available',
    route: '/playground/rhythm',
    icon: 'rhythm',
    accentColor: '#fbbf24',
    difficulty: 'medio',
    supportsSolo: true,
    supportsRoomMultiplayer: false,
    quickHint: 'Escucha el ritmo y repítelo tocando los pads (o teclas 1-4 en PC).',
  },
  {
    id: 'rg-pitch',
    name: 'RG Pitch',
    shortDescription: 'Entrena tu oído reconociendo si la segunda nota sube o baja.',
    category: 'music_games',
    status: 'available',
    route: '/playground/pitch',
    icon: 'pitch',
    accentColor: '#38bdf8',
    difficulty: 'medio',
    supportsSolo: true,
    supportsRoomMultiplayer: false,
    quickHint: 'Escucha 2 notas y elige Más aguda o Más grave.',
  },
  {
    id: 'rg-frequency',
    name: 'RG Frequency',
    shortDescription: 'Identifica bandas de EQ y frecuencias como ingeniero de mezcla.',
    category: 'music_games',
    status: 'available',
    route: '/playground/frequency',
    icon: 'frequency',
    accentColor: '#f472b6',
    difficulty: 'reto',
    supportsSolo: true,
    supportsRoomMultiplayer: false,
    quickHint: 'Compara Original vs Con EQ y toca la banda resaltada.',
  },
  {
    id: 'rg-harmony',
    name: 'RG Harmony',
    shortDescription: 'Reconoce acordes Mayor, Menor, Maj7 y Sus4 de oído.',
    category: 'music_games',
    status: 'available',
    route: '/playground/harmony',
    icon: 'harmony',
    accentColor: '#fb923c',
    difficulty: 'reto',
    supportsSolo: true,
    supportsRoomMultiplayer: false,
    quickHint: 'Escucha el acorde y elige su color musical.',
  },
] as const;

export function getVisiblePlaygroundGames(): PlaygroundGameEntry[] {
  return PLAYGROUND_GAMES.filter((g) => g.status !== 'hidden');
}

export function getAvailablePlaygroundGames(): PlaygroundGameEntry[] {
  return PLAYGROUND_GAMES.filter((g) => g.status === 'available' && Boolean(g.route));
}

export function getPlaygroundGamesByCategory(
  category: PlaygroundCategoryId,
  options?: { onlyAvailable?: boolean }
): PlaygroundGameEntry[] {
  return PLAYGROUND_GAMES.filter((g) => {
    if (g.category !== category) return false;
    if (g.status === 'hidden') return false;
    if (options?.onlyAvailable) return g.status === 'available' && Boolean(g.route);
    return true;
  });
}

export function getPlaygroundGameById(id: string): PlaygroundGameEntry | undefined {
  return PLAYGROUND_GAMES.find((g) => g.id === id);
}
