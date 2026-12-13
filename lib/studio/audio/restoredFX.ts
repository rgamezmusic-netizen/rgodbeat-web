import type { VocalFX } from '../types/audio';

/** Preserve available settings; older files may omit an effects section. */
export function restoredVocalFX(fx?: Partial<VocalFX> | null): VocalFX {
  return {
    presetId: fx?.presetId,
    tune: { enabled: false, speed: 0, rootKey: 'A', scaleMode: 'minor', humanize: 0.1, ...fx?.tune },
    eq: { lowCut: false, lowCutFreq: 90, highCut: false, highCutFreq: 19000, low: 0, mid: 0, high: 0, ...fx?.eq },
    comp: { amount: 0, ...fx?.comp },
    deEsser: { amount: 0, frequency: 6500, ...fx?.deEsser },
    saturation: { amount: 0, ...fx?.saturation },
    delay: { division: 'OFF', mix: 0, feedback: 0.25, ...fx?.delay },
    reverb: { preset: 'PLATE', mix: 0, lowCutFreq: 280, highCutFreq: 5500, ...fx?.reverb },
  };
}
