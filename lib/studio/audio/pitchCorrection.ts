import { MusicalKey, PopularTonalityId, ScaleMode, VocalTuneFX } from '../types/audio';

// Chromatic note table: 0 = C, 1 = C#, 2 = D, ..., 11 = B
export const NOTE_NAMES: MusicalKey[] = [
  'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B',
];

export const SPANISH_KEY_NAMES: Record<MusicalKey, string> = {
  C: 'Do',
  'C#': 'Do#',
  D: 'Re',
  'D#': 'Re#',
  E: 'Mi',
  F: 'Fa',
  'F#': 'Fa#',
  G: 'Sol',
  'G#': 'Sol#',
  A: 'La',
  'A#': 'La#',
  B: 'Si',
};

export interface ScaleDefinition {
  id: ScaleMode;
  name: string;
  shortName: string;
  badge: string;
  description: string;
  intervals: number[]; // semitone offsets from root
}

// Las 5 Escalas Principales para corrección vocal profesional
export const MAIN_SCALES: ScaleDefinition[] = [
  {
    id: 'minor',
    name: 'Menor Natural',
    shortName: 'Menor Nat.',
    badge: '1. Trap / Drill',
    description: 'La escala reina del Trap, Drill, Rap y música urbana melancólica.',
    intervals: [0, 2, 3, 5, 7, 8, 10],
  },
  {
    id: 'major',
    name: 'Mayor',
    shortName: 'Mayor',
    badge: '2. Pop / Reggaeton',
    description: 'Brillante, enérgica y alegre. Ideal para Pop, Reggaeton bailable y melodías épicas.',
    intervals: [0, 2, 4, 5, 7, 9, 11],
  },
  {
    id: 'harmonic_minor',
    name: 'Menor Armónica',
    shortName: 'Armónica',
    badge: '3. Dark / Flamenco',
    description: 'Sonido oscuro, misterioso y exótico. Típica de trap latino oscuro y melodías orientales.',
    intervals: [0, 2, 3, 5, 7, 8, 11],
  },
  {
    id: 'pentatonic',
    name: 'Pentatónica Menor',
    shortName: 'Pentatónica',
    badge: '4. R&B / Flow',
    description: 'Fluidez y flow melódico estilo R&B. Cero notas disonantes: cualquier nota que cantes sonará bien.',
    intervals: [0, 3, 5, 7, 10],
  },
  {
    id: 'chromatic',
    name: 'Cromática',
    shortName: 'Cromática',
    badge: '5. Libre / 12T',
    description: 'Afinación a todos los 12 semitonos. Cuantiza a la nota más cercana sin excluir ninguna escala.',
    intervals: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  },
];

export interface PopularTonalityInfo {
  id: PopularTonalityId;
  name: string;
  shortName: string;
  notes: number[];
  description: string;
}

export const POPULAR_TONALITIES: PopularTonalityInfo[] = [
  {
    id: 'Am_C',
    name: 'La Menor / Do Mayor',
    shortName: 'Am / C',
    notes: [9, 11, 0, 2, 4, 5, 7],
    description: 'Tonalidad natural sin sostenidos. Ideal para Trap triste, Pop y Baladas.',
  },
  {
    id: 'Fsm_A',
    name: 'Fa# Menor / La Mayor',
    shortName: 'F#m / A',
    notes: [6, 8, 9, 11, 1, 2, 4],
    description: 'Energía urbana oscura y emotiva. Muy usada en Reggaeton y Melodic Drill.',
  },
  {
    id: 'Csm_E',
    name: 'Do# Menor / Mi Mayor',
    shortName: 'C#m / E',
    notes: [1, 3, 4, 6, 8, 9, 11],
    description: 'Profunda y brillante. Típica de hits de Travis Scott, Drake y The Weeknd.',
  },
  {
    id: 'Gm_Bb',
    name: 'Sol Menor / Si♭ Mayor',
    shortName: 'Gm / Bb',
    notes: [7, 9, 10, 0, 2, 3, 5],
    description: 'Tensión épica y agresiva. Estándar de Trap pesado, Drill y R&B.',
  },
  {
    id: 'Dm_F',
    name: 'Re Menor / Fa Mayor',
    shortName: 'Dm / F',
    notes: [2, 4, 5, 7, 9, 10, 0],
    description: 'Melancólica y resonante. Muy popular en Pop urbano y melodías vocales.',
  },
];

/**
 * Returns the names of notes included in a chosen key & scale.
 */
export function getScaleNoteNames(rootKey: MusicalKey, scaleMode: ScaleMode): string[] {
  const rootIndex = NOTE_NAMES.indexOf(rootKey);
  const base = rootIndex >= 0 ? rootIndex : 0;
  const scale = MAIN_SCALES.find((s) => s.id === scaleMode) || MAIN_SCALES[0];
  return scale.intervals.map((semitone) => NOTE_NAMES[(base + semitone) % 12]);
}

/**
 * Returns the set of valid pitch classes (0-11) for a given key and scale mode.
 */
export function getScalePitchClasses(
  rootKey: MusicalKey,
  scaleMode: ScaleMode,
  tonalityId?: PopularTonalityId
): Set<number> {
  const rootIndex = NOTE_NAMES.indexOf(rootKey);
  const base = rootIndex >= 0 ? rootIndex : 0;

  if (scaleMode === 'chromatic') {
    return new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  }

  const scale = MAIN_SCALES.find((s) => s.id === scaleMode);
  if (scale) {
    const set = new Set<number>();
    for (const interval of scale.intervals) {
      set.add((base + interval) % 12);
    }
    return set;
  }

  // Fallback to legacy popular tonalities if needed
  if (tonalityId) {
    const popular = POPULAR_TONALITIES.find((t) => t.id === tonalityId);
    if (popular) {
      return new Set(popular.notes);
    }
  }

  // Default to Natural Minor
  return new Set([0, 2, 3, 5, 7, 8, 10].map((i) => (base + i) % 12));
}

/**
 * Quantizes a detected frequency (Hz) to the closest note in the scale.
 */
export function quantizeFrequencyToScale(
  freqHz: number,
  validPitchClasses: Set<number>,
  retuneSpeed: number // 0 to 1
): number {
  if (freqHz <= 60 || freqHz >= 1200) return freqHz;

  // MIDI note formula: midi = 69 + 12 * log2(freq / 440)
  const exactMidi = 69 + 12 * (Math.log(freqHz / 440) / Math.LN2);
  const roundedMidi = Math.round(exactMidi);

  // Search for the closest valid pitch class
  let bestMidi = roundedMidi;
  let minDiff = Infinity;

  // Search within +- 6 semitones
  for (let offset = -6; offset <= 6; offset++) {
    const candidateMidi = roundedMidi + offset;
    const pitchClass = ((candidateMidi % 12) + 12) % 12;
    if (validPitchClasses.has(pitchClass)) {
      const diff = Math.abs(candidateMidi - exactMidi);
      if (diff < minDiff) {
        minDiff = diff;
        bestMidi = candidateMidi;
      }
    }
  }

  // Calculate target frequency: targetFreq = 440 * 2^((bestMidi - 69)/12)
  const targetFreq = 440 * Math.pow(2, (bestMidi - 69) / 12);

  // At high retune speed (>= 0.85), lock 100% onto the exact target scale note for crisp Auto-Tune jumps
  const pullFactor = retuneSpeed >= 0.85 ? 1.0 : Math.min(1, Math.max(0, Math.pow(retuneSpeed, 0.8)));
  return freqHz * Math.pow(targetFreq / freqHz, pullFactor);
}

/**
 * Plays an authentic tactile mechanical click sound via Web Audio API
 * when the Tune knob crosses the 0 / OFF detent threshold.
 */
export function playKnobClickSound(audioCtx?: AudioContext | null, isTurningOn: boolean = true) {
  if (!audioCtx) return;
  try {
    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    osc.type = 'triangle';
    if (isTurningOn) {
      // Engaging click
      osc.frequency.setValueAtTime(1200, t);
      osc.frequency.exponentialRampToValueAtTime(180, t + 0.012);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.012);
    } else {
      // Disengaging click (softer)
      osc.frequency.setValueAtTime(800, t);
      osc.frequency.exponentialRampToValueAtTime(120, t + 0.015);
      gain.gain.setValueAtTime(0.14, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.015);
    }

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + 0.015);

    // Haptic feedback for tactile click on mobile devices
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(isTurningOn ? [12] : [8]);
    }
  } catch (e) {
    console.debug('Knob click audio not available:', e);
  }
}

/**
 * YIN Pitch Detection with voiced/unvoiced confidence check (skips sibilants, breaths & noise).
 */
function detectPitchInFrame(frame: Float32Array, sampleRate: number): number {
  const frameSize = frame.length;
  const minLag = Math.floor(sampleRate / 850); // ~850 Hz max vocal F0
  const maxLag = Math.floor(sampleRate / 70);  // ~70 Hz min vocal F0

  if (maxLag >= frameSize) return 0;

  // Energy & zero-crossing rate check: skip silence and unvoiced sibilants ("S", "SH", "F", "T")
  let energy = 0;
  let zeroCrossings = 0;
  for (let i = 0; i < frameSize; i++) {
    const s = frame[i];
    energy += s * s;
    if (i > 0 && ((s >= 0 && frame[i - 1] < 0) || (s < 0 && frame[i - 1] >= 0))) {
      zeroCrossings++;
    }
  }
  const rms = Math.sqrt(energy / frameSize);
  if (rms < 0.008) return 0; // silence / room noise
  const zcrHz = (zeroCrossings * sampleRate) / (2 * frameSize);
  if (zcrHz > 2400) return 0; // unvoiced fricative/sibilant consonant — pass untouched!

  // Difference function d(tau)
  const halfLen = frameSize - maxLag;
  const d = new Float32Array(maxLag + 1);
  for (let tau = 1; tau <= maxLag; tau++) {
    let sum = 0;
    for (let i = 0; i < halfLen; i++) {
      const diff = frame[i] - frame[i + tau];
      sum += diff * diff;
    }
    d[tau] = sum;
  }

  // Cumulative mean normalized difference function d'(tau)
  const dPrime = new Float32Array(maxLag + 1);
  dPrime[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau <= maxLag; tau++) {
    runningSum += d[tau];
    dPrime[tau] = runningSum > 0 ? (d[tau] * tau) / runningSum : 1;
  }

  // Find first local minimum below strict voiced threshold (prevents octave/flanger errors)
  const threshold = 0.14;
  let bestTau = 0;
  for (let tau = minLag; tau <= maxLag; tau++) {
    if (dPrime[tau] < threshold) {
      while (tau + 1 <= maxLag && dPrime[tau + 1] < dPrime[tau]) {
        tau++;
      }
      bestTau = tau;
      break;
    }
  }

  if (bestTau === 0) {
    let minVal = Infinity;
    for (let tau = minLag; tau <= maxLag; tau++) {
      if (dPrime[tau] < minVal) {
        minVal = dPrime[tau];
        bestTau = tau;
      }
    }
    if (minVal > 0.28) return 0; // unvoiced / breathy noise
  }

  if (bestTau <= 0) return 0;

  // Parabolic interpolation for sub-sample period accuracy
  const x0 = bestTau > 1 ? bestTau - 1 : bestTau;
  const x2 = bestTau < maxLag ? bestTau + 1 : bestTau;
  let refinedTau = bestTau;
  if (x0 !== bestTau && x2 !== bestTau) {
    const s0 = dPrime[x0];
    const s1 = dPrime[bestTau];
    const s2 = dPrime[x2];
    const bottom = 2 * (s0 - 2 * s1 + s2);
    if (Math.abs(bottom) > 1e-9) {
      refinedTau = bestTau + (s0 - s2) / bottom;
    }
  }

  return sampleRate / refinedTau;
}

/**
 * 3-point median filter on detected F0 contour to eliminate single-frame octave glitches.
 */
function medianSmoothPitchContour(freqs: Float32Array): Float32Array {
  const n = freqs.length;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = freqs[Math.max(0, i - 1)];
    const b = freqs[i];
    const c = freqs[Math.min(n - 1, i + 1)];
    if (a > 0 && b > 0 && c > 0) {
      out[i] = a + b + c - Math.min(a, b, c) - Math.max(a, b, c);
    } else if (b > 0 && (a > 0 || c > 0)) {
      out[i] = b;
    } else {
      out[i] = 0;
    }
  }
  return out;
}

/**
 * True Time-Domain Pitch-Synchronous Overlap-Add (TD-PSOLA) Studio Auto-Tune Engine.
 *
 * Why this eliminates flanger completely & gives authentic note-snapping:
 * 1. Tracks exact vocal glottal pitch marks (phase-locked waveform peaks) per pitch period.
 * 2. Quantizes voiced periods to the exact target note in the chosen Key & Scale with
 *    authentic retune-speed response (crisp hard-tune note jumps at high speed, natural glide at low).
 * 3. Overlaps 2-period Hann grains synchronously at the new target period T_target WITHOUT
 *    resampling grains — preserving natural vocal formants with ZERO comb-filtering/flanger!
 * 4. Passes unvoiced consonants ("S", "T", "K", breaths) through 100% untouched via smooth crossfade.
 */
export async function processVocalTune(
  audioCtx: BaseAudioContext,
  inputBuffer: AudioBuffer,
  tuneFX: VocalTuneFX,
  signal?: AbortSignal
): Promise<AudioBuffer> {
  if (!tuneFX.enabled || tuneFX.speed <= 0.01) {
    return inputBuffer;
  }

  const sampleRate = inputBuffer.sampleRate;
  const numChannels = inputBuffer.numberOfChannels;
  const length = inputBuffer.length;

  const validPitchClasses = getScalePitchClasses(
    tuneFX.rootKey,
    tuneFX.scaleMode,
    tuneFX.tonalityId
  );

  const outBuffer = audioCtx.createBuffer(numChannels, length, sampleRate);
  const analysisWin = Math.max(1024, Math.min(2048, Math.round(sampleRate * 0.032))); // ~32ms analysis window
  const analysisHop = Math.max(128, Math.round(sampleRate * 0.008)); // 8ms hop for crisp note-jump tracking
  const numFrames = Math.max(1, Math.ceil(length / analysisHop));

  // Speed controls how fast the target pitch locks onto the quantized note:
  // speed = 1.0 -> instant crisp Auto-Tune note jump
  // speed = 0.5 -> smooth natural vocal tuning
  const retuneSpeed = Math.max(0.01, Math.min(1, tuneFX.speed));
  const retuneAlpha = retuneSpeed >= 0.92
    ? 0.92
    : Math.min(0.85, Math.max(0.08, Math.pow(retuneSpeed, 1.8) * 0.85));

  for (let ch = 0; ch < numChannels; ch++) {
    const input = inputBuffer.getChannelData(ch);
    const output = outBuffer.getChannelData(ch);

    // 1. Analyze F0 pitch contour across the take
    const rawFreqs = new Float32Array(numFrames);
    const frameBuf = new Float32Array(analysisWin);
    const halfWin = analysisWin >> 1;

    for (let f = 0; f < numFrames; f++) {
      if (signal?.aborted) throw new DOMException('Afinación cancelada', 'AbortError');
      if (f > 0 && f % 48 === 0) await new Promise<void>((resolve) => setTimeout(resolve, 0));
      const center = f * analysisHop;
      const start = center - halfWin;
      for (let i = 0; i < analysisWin; i++) {
        const idx = start + i;
        frameBuf[i] = idx >= 0 && idx < length ? input[idx] : 0;
      }
      rawFreqs[f] = detectPitchInFrame(frameBuf, sampleRate);
    }

    const freqs = medianSmoothPitchContour(rawFreqs);

    const getF0At = (pos: number): number => {
      const fIdx = Math.max(0, Math.min(numFrames - 1, Math.round(pos / analysisHop)));
      return freqs[fIdx];
    };

    // 2. Build phase-locked glottal pitch marks (analysis epochs) across voiced segments
    const markPos: number[] = [];
    const markPeriod: number[] = [];
    const markVoiced: boolean[] = [];

    let cursor = 0;
    while (cursor < length) {
      const f0 = getF0At(cursor);
      if (f0 >= 70 && f0 <= 850) {
        const period = Math.round(sampleRate / f0);
        // Snap pitch mark to local positive peak (glottal closure epoch) for exact phase lock
        const searchHalf = Math.max(4, Math.floor(period * 0.25));
        const lo = Math.max(0, cursor - searchHalf);
        const hi = Math.min(length - 1, cursor + searchHalf);
        let bestIdx = cursor;
        let bestVal = -Infinity;
        for (let i = lo; i <= hi; i++) {
          if (input[i] > bestVal) {
            bestVal = input[i];
            bestIdx = i;
          }
        }
        const lastMark = markPos.length > 0 ? markPos[markPos.length - 1] : -period;
        const clampedMark = Math.max(lastMark + Math.max(16, Math.floor(period * 0.55)), bestIdx);
        if (clampedMark >= length) break;
        markPos.push(clampedMark);
        markPeriod.push(period);
        markVoiced.push(true);
        cursor = clampedMark + period;
      } else {
        const step = Math.round(sampleRate * 0.01);
        markPos.push(cursor);
        markPeriod.push(step);
        markVoiced.push(false);
        cursor += step;
      }
    }

    if (markPos.length < 3) {
      output.set(input);
      continue;
    }

    // 3. True TD-PSOLA Synthesis: overlap-add phase-locked grains at exact quantized target period
    const psolaBuf = new Float32Array(length);
    const psolaNorm = new Float32Array(length);
    const voicedMask = new Float32Array(length);

    let synthPos = markPos[0];
    let markIdx = 0;
    let smoothedTargetFreq = 0;

    while (synthPos < length) {
      while (markIdx + 1 < markPos.length && markPos[markIdx + 1] <= synthPos) {
        markIdx++;
      }
      let nearest = markIdx;
      if (
        markIdx + 1 < markPos.length &&
        Math.abs(markPos[markIdx + 1] - synthPos) < Math.abs(markPos[markIdx] - synthPos)
      ) {
        nearest = markIdx + 1;
      }

      if (!markVoiced[nearest]) {
        smoothedTargetFreq = 0;
        synthPos += markPeriod[nearest];
        continue;
      }

      const origPeriod = markPeriod[nearest];
      const origFreq = sampleRate / Math.max(1, origPeriod);
      const quantizedFreq = quantizeFrequencyToScale(origFreq, validPitchClasses, retuneSpeed);

      if (smoothedTargetFreq <= 0) {
        smoothedTargetFreq = quantizedFreq;
      } else {
        smoothedTargetFreq =
          smoothedTargetFreq + (quantizedFreq - smoothedTargetFreq) * retuneAlpha;
      }

      const clampedTargetFreq = Math.max(
        origFreq * 0.67,
        Math.min(origFreq * 1.5, smoothedTargetFreq)
      );
      const targetPeriod = Math.max(
        Math.round(sampleRate / 900),
        Math.min(Math.round(sampleRate / 65), Math.round(sampleRate / clampedTargetFreq))
      );

      // Extract a 2-period Hann-windowed grain centered on the exact analysis pitch mark
      const analysisCenter = markPos[nearest];
      const halfGrain = Math.max(16, origPeriod);
      const synthCenter = Math.round(synthPos);

      for (let k = -halfGrain; k <= halfGrain; k++) {
        const outIdx = synthCenter + k;
        if (outIdx < 0 || outIdx >= length) continue;
        const srcIdx = analysisCenter + k;
        if (srcIdx < 0 || srcIdx >= length) continue;
        const w = 0.5 * (1 + Math.cos((Math.PI * k) / halfGrain));
        psolaBuf[outIdx] += input[srcIdx] * w;
        psolaNorm[outIdx] += w;
        if (w > voicedMask[outIdx]) voicedMask[outIdx] = w;
      }

      synthPos += targetPeriod;
    }

    // 4. Smoothly blend phase-locked TD-PSOLA voiced regions with 100% untouched unvoiced consonants
    const smoothSamples = Math.max(32, Math.round(sampleRate * 0.006));
    let maskAvg = 0;
    const maskAlpha = 1 / smoothSamples;
    for (let i = 0; i < length; i++) {
      const targetMask = voicedMask[i] > 0.05 && psolaNorm[i] > 0.05 ? 1 : 0;
      maskAvg += (targetMask - maskAvg) * maskAlpha;
      const tunedSample = psolaNorm[i] > 0.05 ? psolaBuf[i] / psolaNorm[i] : input[i];
      output[i] = Math.max(-1.0, Math.min(1.0, input[i] * (1 - maskAvg) + tunedSample * maskAvg));
    }
  }

  return outBuffer;
}
