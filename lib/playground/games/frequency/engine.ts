export interface FrequencyBandDef {
  id: 'sub' | 'low_mid' | 'mid' | 'presence' | 'air';
  label: string;
  hzLabel: string;
  hz: number;
  q: number;
  color: string;
}

export const FREQUENCY_BANDS: readonly FrequencyBandDef[] = [
  { id: 'sub', label: 'Graves', hzLabel: '100 Hz', hz: 100, q: 1.4, color: '#a855f7' },
  { id: 'low_mid', label: 'Cuerpo', hzLabel: '300 Hz', hz: 300, q: 1.6, color: '#38bdf8' },
  { id: 'mid', label: 'Medios', hzLabel: '1 kHz', hz: 1000, q: 1.8, color: '#34d399' },
  { id: 'presence', label: 'Presencia', hzLabel: '3 kHz', hz: 3000, q: 1.8, color: '#fbbf24' },
  { id: 'air', label: 'Brillo', hzLabel: '8 kHz', hz: 8000, q: 1.5, color: '#f472b6' },
] as const;

export interface FrequencyRound {
  round: number;
  targetBand: FrequencyBandDef;
  boostDb: number;
}

/**
 * Builds a progressive EQ ear-training round:
 * - Starts with a clear +12 dB peak boost so phone speakers make it obvious.
 * - Gradually reduces boost down to +6 dB as the player advances.
 */
export function buildFrequencyRound(
  round: number,
  rng: () => number = Math.random
): FrequencyRound {
  const safeRound = Math.max(1, Math.floor(round));
  const idx = Math.floor(rng() * FREQUENCY_BANDS.length) % FREQUENCY_BANDS.length;
  const boostDb = Math.max(6, 12 - Math.floor((safeRound - 1) / 2));

  return {
    round: safeRound,
    targetBand: FREQUENCY_BANDS[idx],
    boostDb,
  };
}

export function computeFrequencyPoints(round: number, streak: number): number {
  return 20 + Math.min(20, (Math.max(1, round) - 1) * 3) + Math.min(20, Math.max(0, streak) * 5);
}
