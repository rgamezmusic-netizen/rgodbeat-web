import type { VocalFX, VocalPresetId } from '../types/audio';

export type SaturationCharacterMode = 'tape' | 'glass' | 'radio';

export interface VocalPresetDspProfile {
  bandpassSlope24: boolean;
  mudFreqHz: number;
  mudGainDb: number;
  bodyFreqHz: number;
  bodyGainDb: number;
  intimacyFreqHz: number;
  intimacyQ: number;
  intimacyGainDb: number;
  presenceFreqHz: number;
  presenceQ: number;
  presenceGainDb: number;
  airFreqHz: number;
  airGainDb: number;
  saturationMode: SaturationCharacterMode;
  doublerMix: number;
  reverbPreDelaySec: number;
  outputMakeup: number;
}

export interface VocalFXPreset {
  id: VocalPresetId;
  label: string;
  badge: string;
  role: 'Principal' | 'Efecto';
  summary: string;
  /** Default channel FX parameter snapshot (excludes post-FX 3-band balance and tune). */
  fx: {
    eq: {
      lowCut: boolean;
      lowCutFreq: number;
      highCut: boolean;
      highCutFreq: number;
    };
    comp: { amount: number };
    deEsser: { amount: number; frequency: number };
    saturation: { amount: number };
    delay: { division: VocalFX['delay']['division']; mix: number; feedback: number };
    reverb: {
      preset: VocalFX['reverb']['preset'];
      mix: number;
      lowCutFreq: number;
      highCutFreq: number;
    };
  };
  profile: VocalPresetDspProfile;
}

/**
 * 100% transparent, flat neutral DSP profile used whenever NO preset is active.
 * Guarantees the raw vocal enters completely natural and untouched until the user dials in FX.
 */
export const DEFAULT_VOCAL_DSP_PROFILE: VocalPresetDspProfile = {
  bandpassSlope24: false,
  mudFreqHz: 300,
  mudGainDb: 0,
  bodyFreqHz: 185,
  bodyGainDb: 0,
  intimacyFreqHz: 1550,
  intimacyQ: 0.9,
  intimacyGainDb: 0,
  presenceFreqHz: 3300,
  presenceQ: 1.0,
  presenceGainDb: 0,
  airFreqHz: 11500,
  airGainDb: 0,
  saturationMode: 'tape',
  doublerMix: 0,
  reverbPreDelaySec: 0.025,
  outputMakeup: 1.0,
};

/**
 * Five refined, ear-safe studio vocal presets calibrated for musicality and natural clarity.
 * Zero harsh resonant peaks, zero aggressive clipping, controlled reverb EQ on every preset.
 */
export const VOCAL_FX_PRESETS: readonly VocalFXPreset[] = [
  {
    id: 'lead_pro',
    label: 'Voz Estudio',
    badge: 'PRO',
    role: 'Principal',
    summary: 'Limpia, presente y natural',
    fx: {
      eq: {
        lowCut: true,
        lowCutFreq: 90,
        highCut: false,
        highCutFreq: 19000,
      },
      comp: { amount: 0.36 },
      deEsser: { amount: 0.25, frequency: 6500 },
      saturation: { amount: 0.12 },
      delay: { division: 'OFF', mix: 0, feedback: 0.2 },
      reverb: { preset: 'PLATE', mix: 0.12, lowCutFreq: 300, highCutFreq: 5200 },
    },
    profile: {
      bandpassSlope24: false,
      mudFreqHz: 290,
      mudGainDb: -1.4,
      bodyFreqHz: 180,
      bodyGainDb: 0.6,
      intimacyFreqHz: 1500,
      intimacyQ: 0.85,
      intimacyGainDb: 0.8,
      presenceFreqHz: 3200,
      presenceQ: 0.9,
      presenceGainDb: 1.5,
      airFreqHz: 11500,
      airGainDb: 1.2,
      saturationMode: 'tape',
      doublerMix: 0,
      reverbPreDelaySec: 0.028,
      outputMakeup: 1.0,
    },
  },
  {
    id: 'urban_air',
    label: 'Aire Urbano',
    badge: 'URBANO',
    role: 'Principal',
    summary: 'Brillo suave + leve espacio',
    fx: {
      eq: {
        lowCut: true,
        lowCutFreq: 105,
        highCut: false,
        highCutFreq: 19000,
      },
      comp: { amount: 0.46 },
      deEsser: { amount: 0.35, frequency: 6500 },
      saturation: { amount: 0.16 },
      delay: { division: '1/4', mix: 0.11, feedback: 0.22 },
      reverb: { preset: 'PLATE', mix: 0.16, lowCutFreq: 340, highCutFreq: 5800 },
    },
    profile: {
      bandpassSlope24: false,
      mudFreqHz: 310,
      mudGainDb: -1.8,
      bodyFreqHz: 190,
      bodyGainDb: 0,
      intimacyFreqHz: 1650,
      intimacyQ: 0.85,
      intimacyGainDb: 0.6,
      presenceFreqHz: 3800,
      presenceQ: 0.9,
      presenceGainDb: 1.8,
      airFreqHz: 11000,
      airGainDb: 2.0,
      saturationMode: 'glass',
      doublerMix: 0,
      reverbPreDelaySec: 0.032,
      outputMakeup: 1.0,
    },
  },
  {
    id: 'radio',
    label: 'Radio',
    badge: 'RADIO',
    role: 'Efecto',
    summary: 'Filtro 380–3.1k Hz suave y limpio',
    fx: {
      eq: {
        lowCut: true,
        lowCutFreq: 380,
        highCut: true,
        highCutFreq: 3100,
      },
      comp: { amount: 0.48 },
      deEsser: { amount: 0.25, frequency: 5500 },
      saturation: { amount: 0.28 },
      delay: { division: 'OFF', mix: 0, feedback: 0.12 },
      reverb: { preset: 'ROOM', mix: 0.08, lowCutFreq: 420, highCutFreq: 3000 },
    },
    profile: {
      bandpassSlope24: false,
      mudFreqHz: 480,
      mudGainDb: -1.2,
      bodyFreqHz: 240,
      bodyGainDb: 0,
      intimacyFreqHz: 1350,
      intimacyQ: 0.85,
      intimacyGainDb: 1.8,
      presenceFreqHz: 2200,
      presenceQ: 0.9,
      presenceGainDb: 0.6,
      airFreqHz: 12000,
      airGainDb: 0,
      saturationMode: 'radio',
      doublerMix: 0,
      reverbPreDelaySec: 0.015,
      outputMakeup: 0.96,
    },
  },
  {
    id: 'space_hall',
    label: 'Espacio Hall',
    badge: 'HALL',
    role: 'Efecto',
    summary: 'Hall sedoso filtrado + eco suave',
    fx: {
      eq: {
        lowCut: true,
        lowCutFreq: 120,
        highCut: false,
        highCutFreq: 19000,
      },
      comp: { amount: 0.34 },
      deEsser: { amount: 0.3, frequency: 6500 },
      saturation: { amount: 0.1 },
      delay: { division: '1/4', mix: 0.2, feedback: 0.32 },
      reverb: { preset: 'HALL', mix: 0.3, lowCutFreq: 340, highCutFreq: 4600 },
    },
    profile: {
      bandpassSlope24: false,
      mudFreqHz: 330,
      mudGainDb: -1.6,
      bodyFreqHz: 200,
      bodyGainDb: 0,
      intimacyFreqHz: 1500,
      intimacyQ: 0.8,
      intimacyGainDb: 0.4,
      presenceFreqHz: 3400,
      presenceQ: 0.9,
      presenceGainDb: 1.0,
      airFreqHz: 11500,
      airGainDb: 1.2,
      saturationMode: 'tape',
      doublerMix: 0,
      reverbPreDelaySec: 0.038,
      outputMakeup: 1.0,
    },
  },
  {
    id: 'slap_tape',
    label: 'Cálida / Slap',
    badge: 'SLAP',
    role: 'Efecto',
    summary: 'Calidez analógica + slap corto',
    fx: {
      eq: {
        lowCut: true,
        lowCutFreq: 95,
        highCut: true,
        highCutFreq: 11500,
      },
      comp: { amount: 0.4 },
      deEsser: { amount: 0.25, frequency: 6500 },
      saturation: { amount: 0.24 },
      delay: { division: 'SLAP', mix: 0.18, feedback: 0.1 },
      reverb: { preset: 'ROOM', mix: 0.12, lowCutFreq: 280, highCutFreq: 4800 },
    },
    profile: {
      bandpassSlope24: false,
      mudFreqHz: 320,
      mudGainDb: -1.2,
      bodyFreqHz: 185,
      bodyGainDb: 1.2,
      intimacyFreqHz: 1600,
      intimacyQ: 0.9,
      intimacyGainDb: 1.0,
      presenceFreqHz: 3000,
      presenceQ: 0.9,
      presenceGainDb: 0.8,
      airFreqHz: 9500,
      airGainDb: -0.8,
      saturationMode: 'tape',
      doublerMix: 0,
      reverbPreDelaySec: 0.02,
      outputMakeup: 1.0,
    },
  },
];

export function getVocalPresetById(presetId?: string | null): VocalFXPreset | undefined {
  if (!presetId) return undefined;
  return VOCAL_FX_PRESETS.find((preset) => preset.id === presetId);
}

/**
 * Generates smooth, musical, unity-normalized WaveShaper curves with strict zero DC offset.
 * - At amount <= 0.005, returns an exact linear identity curve (and AudioEngine sets curve = null).
 * - Progressive soft-knee hyperbolic warmth: never blasts volume or creates harsh digital buzz.
 */
export function makeVocalSaturationCurve(
  amount: number,
  mode: SaturationCharacterMode = 'tape'
): Float32Array<ArrayBuffer> {
  const safeAmount = Math.max(0, Math.min(1, amount));
  const n = 4097; // Odd length places exact x=0 at index (n-1)/2
  const curve = new Float32Array(new ArrayBuffer(n * 4));

  // Pure linear bypass when effectively zero
  if (safeAmount <= 0.005) {
    for (let i = 0; i < n; i++) {
      curve[i] = (i * 2) / (n - 1) - 1;
    }
    return curve;
  }

  // Smooth perceptual response so the entire 0%..100% range stays musical and warm — never harsh or broken
  const shaped = Math.pow(safeAmount, 1.25);

  if (mode === 'radio') {
    // Warm vintage broadcast saturation — musical soft clipping, strictly unity-normalized
    const drive = 1.0 + shaped * 2.2;
    const norm = Math.tanh(drive);
    const asym = 0.03 * shaped;
    const zeroOffset = Math.tanh(asym * drive);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / (n - 1) - 1;
      if (Math.abs(x) < 1e-7) {
        curve[i] = 0;
      } else {
        const sat = (Math.tanh((x + asym) * drive) - zeroOffset) / norm;
        const blended = x * (1 - shaped * 0.65) + sat * (shaped * 0.65);
        curve[i] = Math.max(-1, Math.min(1, blended * 0.96));
      }
    }
    return curve;
  }

  if (mode === 'glass') {
    // Subtle crystalline sheen — gentle harmonic polish without harshness even at 100%
    const drive = 1.0 + shaped * 1.45;
    const norm = Math.tanh(drive);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / (n - 1) - 1;
      const sat = Math.tanh(x * drive) / norm;
      const blended = x * (1 - shaped * 0.48) + sat * (shaped * 0.48);
      curve[i] = Math.max(-1, Math.min(1, blended));
    }
    return curve;
  }

  // 'tape': Warm Analog Tube/Tape Saturator (parallel linear core + smooth C1 soft-knee warmth)
  // Stays rich, thick, and pleasing from 1% all the way to 100% — zero fizz or harsh clipping.
  const knee = 0.34 * (1 - shaped * 0.42);
  const drive = 1.0 + shaped * 1.75;
  const headroom = Math.max(0.1, 1 - knee);
  const norm = knee + headroom * Math.tanh(drive);
  const wetMix = shaped * 0.72;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    const absX = Math.abs(x);
    let sat: number;
    if (absX <= knee) {
      sat = x / Math.max(0.5, norm);
    } else {
      const excess = (absX - knee) / headroom;
      const curved = knee + headroom * Math.tanh(excess * drive);
      sat = (Math.sign(x) * curved) / Math.max(0.5, norm);
    }
    const out = x * (1 - wetMix) + sat * wetMix;
    curve[i] = Math.max(-1, Math.min(1, out));
  }
  return curve;
}

/**
 * Resolves the upstream preset DSP profile for playback and export.
 * When no preset is selected, returns the 100% flat DEFAULT_VOCAL_DSP_PROFILE.
 */
export function getVocalPresetProfile(fx: VocalFX): VocalPresetDspProfile {
  const preset = getVocalPresetById(fx.presetId);
  if (preset) return preset.profile;

  const isNarrowBand = Boolean(fx.eq.highCut) && (fx.eq.highCutFreq || 3100) <= 5000;
  return {
    ...DEFAULT_VOCAL_DSP_PROFILE,
    saturationMode: isNarrowBand ? 'radio' : 'tape',
    reverbPreDelaySec:
      fx.reverb?.preset === 'ROOM'
        ? 0.015
        : fx.reverb?.preset === 'HALL'
          ? 0.036
          : 0.026,
  };
}

/**
 * Applies a vocal preset while preserving BOTH pitch correction AND the post-FX 3-band voice balance.
 */
export function applyVocalPreset(prevFX: VocalFX, presetId: VocalPresetId): VocalFX {
  const preset = getVocalPresetById(presetId);
  if (!preset) return prevFX;

  return {
    presetId: preset.id,
    tune: {
      enabled: prevFX.tune?.enabled ?? false,
      speed: prevFX.tune?.speed ?? 0,
      rootKey: prevFX.tune?.rootKey ?? 'A',
      scaleMode: prevFX.tune?.scaleMode ?? 'minor',
      humanize: prevFX.tune?.humanize ?? 0.1,
      tonalityId: prevFX.tune?.tonalityId,
    },
    eq: {
      lowCut: preset.fx.eq.lowCut,
      lowCutFreq: preset.fx.eq.lowCutFreq,
      highCut: preset.fx.eq.highCut,
      highCutFreq: preset.fx.eq.highCutFreq,
      // Post-FX 3-band general voice balance remains untouched
      low: prevFX.eq?.low ?? 0,
      mid: prevFX.eq?.mid ?? 0,
      high: prevFX.eq?.high ?? 0,
    },
    comp: { ...preset.fx.comp },
    deEsser: { ...preset.fx.deEsser },
    saturation: { ...preset.fx.saturation },
    delay: { ...preset.fx.delay },
    reverb: { ...preset.fx.reverb },
  };
}

/**
 * Resets the channel back to 100% Natural / Clean (zero coloration, all FX at 0)
 * while preserving Auto-Tune configuration and 3-band user balance.
 */
export function resetVocalFXToNatural(prevFX: VocalFX): VocalFX {
  return {
    presetId: undefined,
    tune: {
      enabled: prevFX.tune?.enabled ?? false,
      speed: prevFX.tune?.speed ?? 0,
      rootKey: prevFX.tune?.rootKey ?? 'A',
      scaleMode: prevFX.tune?.scaleMode ?? 'minor',
      humanize: prevFX.tune?.humanize ?? 0.1,
      tonalityId: prevFX.tune?.tonalityId,
    },
    eq: {
      lowCut: false,
      lowCutFreq: 90,
      highCut: false,
      highCutFreq: 19000,
      low: prevFX.eq?.low ?? 0,
      mid: prevFX.eq?.mid ?? 0,
      high: prevFX.eq?.high ?? 0,
    },
    comp: { amount: 0 },
    deEsser: { amount: 0, frequency: 6500 },
    saturation: { amount: 0 },
    delay: { division: 'OFF', mix: 0, feedback: 0.25 },
    reverb: { preset: 'PLATE', mix: 0, lowCutFreq: 280, highCutFreq: 5500 },
  };
}
