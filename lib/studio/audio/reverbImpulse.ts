/**
 * Studio-Grade Algorithmic Stereo Reverb Impulse Generator
 * Architecture: 4-Stage All-Pass Input Diffuser + 8-Channel Hadamard Feedback Delay Network (FDN)
 * with mutually prime delay lengths, per-line frequency-dependent RT60 damping, subtle LFO
 * chorus modulation (plate/hall), and stereo acoustic Early Reflections.
 *
 * Pre-renders the true impulse response of the FDN network into a stereo AudioBuffer for
 * Web Audio's ConvolverNode — giving lush, 3D Ableton/Valhalla-class vocal reverb with zero
 * extra real-time CPU and 100% bit-identical playback and offline export.
 */

interface FdnPresetSpec {
  durationSec: number;
  rt60Sec: number;
  /** High-frequency damping inside each FDN feedback line (0 = bright, 0.7 = dark) */
  hfDamping: number;
  /** Modulated delay depth in samples (adds lush shimmer without metallic ringing) */
  modDepthSamples: number;
  modRateHz: number;
  preDelaySec: number;
  earlyMix: number;
  targetEnergy: number;
  /** 8 mutually prime base delay lengths in ms for dense, flutter-free modal distribution */
  delayMs: readonly [number, number, number, number, number, number, number, number];
  /** 4 all-pass input diffuser lengths in ms */
  allPassMs: readonly [number, number, number, number];
  allPassGain: number;
  earlyTapsMs: readonly number[];
}

const FDN_SPECS: Record<'ROOM' | 'PLATE' | 'HALL', FdnPresetSpec> = {
  ROOM: {
    durationSec: 0.95,
    rt60Sec: 0.75,
    hfDamping: 0.44,
    modDepthSamples: 0.6,
    modRateHz: 0.45,
    preDelaySec: 0.006,
    earlyMix: 0.34,
    targetEnergy: 0.22,
    delayMs: [19.3, 23.9, 29.3, 35.9, 41.9, 47.9, 53.3, 61.7],
    allPassMs: [3.7, 5.9, 8.3, 11.7],
    allPassGain: 0.58,
    earlyTapsMs: [4.3, 7.9, 12.7, 18.1, 24.7, 32.3],
  },
  PLATE: {
    // Classic EMT-style dense vocal plate: fast lush diffusion, silky midrange, zero metallic ring
    durationSec: 2.0,
    rt60Sec: 1.75,
    hfDamping: 0.30,
    modDepthSamples: 1.8,
    modRateHz: 0.62,
    preDelaySec: 0.012,
    earlyMix: 0.18,
    targetEnergy: 0.25,
    delayMs: [24.1, 31.3, 37.9, 44.3, 52.1, 61.3, 71.9, 83.1],
    allPassMs: [4.9, 7.7, 11.3, 15.7],
    allPassGain: 0.66,
    earlyTapsMs: [5.3, 9.1, 14.3, 20.9, 27.7, 36.1],
  },
  HALL: {
    // Spacious concert vocal hall: deep stereo early reflections + smooth long modulated tail
    durationSec: 3.1,
    rt60Sec: 2.85,
    hfDamping: 0.38,
    modDepthSamples: 2.6,
    modRateHz: 0.48,
    preDelaySec: 0.020,
    earlyMix: 0.28,
    targetEnergy: 0.27,
    delayMs: [33.7, 41.9, 51.1, 61.7, 73.3, 86.3, 99.7, 113.9],
    allPassMs: [6.1, 9.7, 14.9, 21.1],
    allPassGain: 0.64,
    earlyTapsMs: [10.7, 17.3, 26.9, 37.7, 51.3, 66.1, 82.9],
  },
};

/** Fast 8-point normalized Hadamard orthogonal mixing transform (O(N log N), energy-preserving). */
function hadamard8(v: Float64Array) {
  const s = 0.3535533905932738; // 1 / sqrt(8)
  const a0 = v[0] + v[1], a1 = v[0] - v[1];
  const a2 = v[2] + v[3], a3 = v[2] - v[3];
  const a4 = v[4] + v[5], a5 = v[4] - v[5];
  const a6 = v[6] + v[7], a7 = v[6] - v[7];

  const b0 = a0 + a2, b1 = a1 + a3, b2 = a0 - a2, b3 = a1 - a3;
  const b4 = a4 + a6, b5 = a5 + a7, b6 = a4 - a6, b7 = a5 - a7;

  v[0] = (b0 + b4) * s;
  v[1] = (b1 + b5) * s;
  v[2] = (b2 + b6) * s;
  v[3] = (b3 + b7) * s;
  v[4] = (b0 - b4) * s;
  v[5] = (b1 - b5) * s;
  v[6] = (b2 - b6) * s;
  v[7] = (b3 - b7) * s;
}

export function createReverbImpulse(
  audioCtx: BaseAudioContext,
  preset: 'ROOM' | 'PLATE' | 'HALL'
): AudioBuffer {
  const spec = FDN_SPECS[preset];
  const sampleRate = audioCtx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * spec.durationSec));
  const impulseBuffer = audioCtx.createBuffer(2, length, sampleRate);
  const left = impulseBuffer.getChannelData(0);
  const right = impulseBuffer.getChannelData(1);

  const preDelaySamples = Math.floor(spec.preDelaySec * sampleRate);

  // 1. Setup 4-stage series All-Pass Input Diffuser (smears initial transient into lush density)
  const apBuffers = spec.allPassMs.map((ms) => new Float32Array(Math.max(16, Math.round((ms / 1000) * sampleRate))));
  const apIndices = new Int32Array(apBuffers.length);
  const apG = spec.allPassGain;

  // 2. Setup 8-channel Hadamard FDN delay lines + per-line feedback gain & HF damping state
  const N = 8;
  const delayLengths = spec.delayMs.map((ms) => Math.max(32, Math.round((ms / 1000) * sampleRate)));
  const maxDelayPad = Math.ceil(spec.modDepthSamples) + 4;
  const fdnBuffers = delayLengths.map((len) => new Float32Array(len + maxDelayPad));
  const fdnWriteIdx = new Int32Array(N);
  // Exact per-line feedback gain g_i = 10^(-3 * delay_i / RT60) for uniform frequency-balanced decay
  const fdnGains = delayLengths.map((len) =>
    Math.pow(10, (-3 * (len / sampleRate)) / Math.max(0.2, spec.rt60Sec))
  );
  const lpStates = new Float64Array(N);
  const damp = spec.hfDamping;
  const keep = 1 - damp;
  const tapVec = new Float64Array(N);
  const modPhaseStep = (2 * Math.PI * spec.modRateHz) / sampleRate;

  // Gentle 100 Hz DC/sub-bass blocker inside the IR to prevent low-end mud
  let hpStateL = 0;
  let hpStateR = 0;
  const hpAlpha = Math.exp((-2 * Math.PI * 100) / sampleRate);

  const tailFadeSamples = Math.max(1, Math.floor(0.09 * sampleRate));

  // Feed a band-limited 4-sample raised-cosine unit impulse into the diffuser + FDN
  const exciteLen = 4;

  for (let i = preDelaySamples; i < length; i++) {
    const active = i - preDelaySamples;

    // Input excitation
    let x = active < exciteLen ? 0.5 - 0.5 * Math.cos((Math.PI * (active + 0.5)) / exciteLen) : 0;

    // Pass through 4-stage All-Pass Input Diffuser
    for (let a = 0; a < apBuffers.length; a++) {
      const buf = apBuffers[a];
      const idx = apIndices[a];
      const delayed = buf[idx];
      const v = x + apG * delayed;
      buf[idx] = v;
      x = delayed - apG * v;
      apIndices[a] = idx + 1 >= buf.length ? 0 : idx + 1;
    }

    // Read all 8 FDN delay lines (with smooth linear-interpolated LFO modulation on odd/even lines)
    for (let ch = 0; ch < N; ch++) {
      const buf = fdnBuffers[ch];
      const bufLen = buf.length;
      const baseDelay = delayLengths[ch];
      const modOffset =
        spec.modDepthSamples * Math.sin(active * modPhaseStep * (1 + ch * 0.13) + ch * 0.785);
      const readDist = baseDelay + modOffset;
      const readPos = fdnWriteIdx[ch] - readDist;
      const wrapped = ((readPos % bufLen) + bufLen) % bufLen;
      const idx0 = Math.floor(wrapped);
      const idx1 = idx0 + 1 >= bufLen ? 0 : idx0 + 1;
      const frac = wrapped - idx0;
      const raw = buf[idx0] + (buf[idx1] - buf[idx0]) * frac;

      // Per-line one-pole air-absorption damping inside the loop
      lpStates[ch] = lpStates[ch] * damp + raw * keep;
      tapVec[ch] = lpStates[ch] * fdnGains[ch];
    }

    // Stereo output tap extraction (decorrelated alternating sign matrix for wide 3D image)
    const outL =
      (tapVec[0] - tapVec[1] + tapVec[2] - tapVec[3] + tapVec[4] - tapVec[5] + tapVec[6] - tapVec[7]) * 0.35;
    const outR =
      (tapVec[0] + tapVec[1] - tapVec[2] - tapVec[3] + tapVec[4] + tapVec[5] - tapVec[6] - tapVec[7]) * 0.35;

    // Mix via orthogonal 8x8 Hadamard matrix and write back with diffused input injection
    hadamard8(tapVec);
    for (let ch = 0; ch < N; ch++) {
      const buf = fdnBuffers[ch];
      const inject = ch % 2 === 0 ? x * 0.35 : -x * 0.35;
      buf[fdnWriteIdx[ch]] = tapVec[ch] + inject;
      fdnWriteIdx[ch] = fdnWriteIdx[ch] + 1 >= buf.length ? 0 : fdnWriteIdx[ch] + 1;
    }

    // Smooth tail fade-out + 100 Hz rumble cleanup
    const remaining = length - 1 - i;
    const tailFade = remaining < tailFadeSamples ? remaining / tailFadeSamples : 1.0;

    hpStateL = hpAlpha * hpStateL + (1 - hpAlpha) * outL;
    hpStateR = hpAlpha * hpStateR + (1 - hpAlpha) * outR;
    left[i] = (outL - hpStateL) * tailFade;
    right[i] = (outR - hpStateR) * tailFade;
  }

  // 3. Inject subtle stereo Early Reflections cluster for realistic room localization
  for (let idx = 0; idx < spec.earlyTapsMs.length; idx++) {
    const tapMs = spec.earlyTapsMs[idx];
    const baseSample = preDelaySamples + Math.floor((tapMs / 1000) * sampleRate);
    const amp = spec.earlyMix * Math.pow(0.76, idx) * (idx % 2 === 0 ? 1 : -1);
    const panRight = idx % 2 === 0 ? 0.72 : 0.28;
    const panLeft = 1 - panRight;
    const spread = Math.max(4, Math.floor(0.0011 * sampleRate));
    for (let k = 0; k < spread; k++) {
      const pos = baseSample + k;
      if (pos >= length) break;
      const win = Math.sin((Math.PI * (k + 0.5)) / spread) / Math.sqrt(spread);
      left[pos] += amp * panLeft * win;
      right[pos] += amp * panRight * win;
    }
  }

  // 4. RMS energy normalization so ROOM / PLATE / HALL have consistent, musical loudness
  let energySum = 0;
  for (let i = 0; i < length; i++) {
    energySum += left[i] * left[i] + right[i] * right[i];
  }
  const rmsEnergy = Math.sqrt(energySum / Math.max(1, 2 * sampleRate));
  const normGain = rmsEnergy > 1e-6 ? Math.min(3.0, spec.targetEnergy / rmsEnergy) : 1.0;

  for (let i = 0; i < length; i++) {
    left[i] *= normGain;
    right[i] *= normGain;
  }

  return impulseBuffer;
}
