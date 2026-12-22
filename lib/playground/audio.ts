/**
 * Shared Pro Web Audio & Haptics Engine for RG Playground.
 * - Single iOS-Safari-safe AudioContext unlocked inside direct user gestures.
 * - Master Bus: Gain -> DynamicsCompressor -> AnalyserNode -> Destination (punchy, zero clipping).
 * - Exposes AnalyserNode for real-time 60fps Canvas visualizers.
 * - 0 KB external audio files, $0 cost.
 */

interface PlaygroundAudioGraph {
  ctx: AudioContext;
  masterGain: GainNode;
  compressor: DynamicsCompressorNode;
  analyser: AnalyserNode;
}

let graph: PlaygroundAudioGraph | null = null;

export function ensurePlaygroundAudio(): PlaygroundAudioGraph | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!graph) {
      const ctx = new AudioCtx();
      const masterGain = ctx.createGain();
      masterGain.gain.value = 0.88;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.14;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.78;

      masterGain.connect(compressor);
      compressor.connect(analyser);
      analyser.connect(ctx.destination);

      graph = { ctx, masterGain, compressor, analyser };
    }

    if (graph.ctx.state === 'suspended') {
      void graph.ctx.resume();
    }
    return graph;
  } catch {
    return null;
  }
}

export function getPlaygroundAnalyser(): AnalyserNode | null {
  return graph?.analyser ?? null;
}

export function triggerHaptic(kind: 'tap' | 'success' | 'combo' | 'miss') {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    if (kind === 'tap') navigator.vibrate(10);
    else if (kind === 'success') navigator.vibrate([14, 24, 18]);
    else if (kind === 'combo') navigator.vibrate([16, 20, 22, 20, 28]);
    else navigator.vibrate([45, 30, 45]);
  } catch {
    /* ignore unsupported devices */
  }
}

/**
 * Punchy MPC-style synthesized drum voices for RG Rhythm.
 */
export function playStudioDrum(
  kind: 'kick' | 'snare' | 'hihat' | 'perc',
  muted = false
) {
  if (muted) return;
  const g = ensurePlaygroundAudio();
  if (!g) return;
  const { ctx, masterGain } = g;
  const now = ctx.currentTime;

  if (kind === 'kick') {
    const osc = ctx.createOscillator();
    const click = ctx.createOscillator();
    const gain = ctx.createGain();
    const clickGain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.12);

    gain.gain.setValueAtTime(0.75, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    click.type = 'triangle';
    click.frequency.setValueAtTime(1200, now);
    click.frequency.exponentialRampToValueAtTime(180, now + 0.02);
    clickGain.gain.setValueAtTime(0.25, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);

    osc.connect(gain);
    click.connect(clickGain);
    clickGain.connect(gain);
    gain.connect(masterGain);

    osc.start(now);
    click.start(now);
    osc.stop(now + 0.26);
    click.stop(now + 0.03);
    return;
  }

  if (kind === 'snare') {
    const len = Math.floor(ctx.sampleRate * 0.14);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.32));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1100;

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.45, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    noise.connect(hp);
    hp.connect(nGain);
    nGain.connect(masterGain);
    noise.start(now);

    const body = ctx.createOscillator();
    const bGain = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(220, now);
    body.frequency.exponentialRampToValueAtTime(125, now + 0.07);
    bGain.gain.setValueAtTime(0.32, now);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    body.connect(bGain);
    bGain.connect(masterGain);
    body.start(now);
    body.stop(now + 0.1);
    return;
  }

  if (kind === 'hihat') {
    const len = Math.floor(ctx.sampleRate * 0.06);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.22));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6200;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

    noise.connect(hp);
    hp.connect(gain);
    gain.connect(masterGain);
    noise.start(now);
    return;
  }

  // Deep gliding 808 bass
  const osc = ctx.createOscillator();
  const sub = ctx.createOscillator();
  const lp = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  osc.type = 'triangle';
  osc.frequency.setValueAtTime(110, now);
  osc.frequency.exponentialRampToValueAtTime(55, now + 0.22);

  sub.type = 'sine';
  sub.frequency.setValueAtTime(55, now);

  lp.type = 'lowpass';
  lp.frequency.value = 420;

  gain.gain.setValueAtTime(0.55, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

  osc.connect(lp);
  sub.connect(lp);
  lp.connect(gain);
  gain.connect(masterGain);
  osc.start(now);
  sub.start(now);
  osc.stop(now + 0.3);
  sub.stop(now + 0.3);
}

/**
 * Warm Rhodes-style electric piano note for RG Pitch & RG Harmony.
 */
export function playStudioKey(
  hz: number,
  startOffsetSec = 0,
  durationSec = 0.6,
  volume = 0.28
) {
  const g = ensurePlaygroundAudio();
  if (!g) return;
  const { ctx, masterGain } = g;
  const start = ctx.currentTime + startOffsetSec;

  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const lp = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  osc1.type = 'sine';
  osc1.frequency.setValueAtTime(hz, start);

  osc2.type = 'triangle';
  osc2.frequency.setValueAtTime(hz * 2, start);
  osc2.detune.setValueAtTime(4, start);

  const osc2Gain = ctx.createGain();
  osc2Gain.gain.setValueAtTime(0.22, start);
  osc2Gain.gain.exponentialRampToValueAtTime(0.02, start + durationSec * 0.5);

  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(Math.min(4800, hz * 6), start);
  lp.frequency.exponentialRampToValueAtTime(Math.max(600, hz * 2.2), start + durationSec);

  gain.gain.setValueAtTime(0.001, start);
  gain.gain.linearRampToValueAtTime(volume, start + 0.018);
  gain.gain.exponentialRampToValueAtTime(0.001, start + durationSec);

  osc1.connect(lp);
  osc2.connect(osc2Gain);
  osc2Gain.connect(lp);
  lp.connect(gain);
  gain.connect(masterGain);

  osc1.start(start);
  osc2.start(start);
  osc1.stop(start + durationSec + 0.03);
  osc2.stop(start + durationSec + 0.03);
}

/**
 * Musical full-spectrum mix sample (warm synth chord + pink air texture) passed through a peaking EQ
 * for RG Frequency so mixing practice feels musical rather than harsh static.
 */
export function playStudioEqMix(hz: number | null, q: number, boostDb: number) {
  const g = ensurePlaygroundAudio();
  if (!g) return;
  const { ctx, masterGain } = g;
  const now = ctx.currentTime;
  const duration = 1.25;

  const eq = ctx.createBiquadFilter();
  eq.type = 'peaking';
  eq.frequency.value = hz ?? 1000;
  eq.Q.value = q;
  eq.gain.value = hz ? boostDb : 0;

  const busGain = ctx.createGain();
  busGain.gain.setValueAtTime(0.001, now);
  busGain.gain.linearRampToValueAtTime(0.42, now + 0.04);
  busGain.gain.setValueAtTime(0.42, now + duration - 0.14);
  busGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

  eq.connect(busGain);
  busGain.connect(masterGain);

  // Layer 1: Full-spectrum soft pink noise bed (gives clear energy across 100Hz - 10kHz)
  const bufLen = Math.floor(ctx.sampleRate * duration);
  const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < bufLen; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.95 * b2 + white * 0.048;
    data[i] = (b0 + b1 + b2 + white * 0.09) * 0.34;
  }
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = buf;
  noiseSrc.connect(eq);
  noiseSrc.start(now);

  // Layer 2: Warm low-mid musical synth triad (A2 + E3 + C4) so it sounds like a studio mix
  [110, 164.81, 261.63].forEach((noteHz) => {
    const osc = ctx.createOscillator();
    const nGain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(noteHz, now);
    nGain.gain.value = 0.07;
    osc.connect(nGain);
    nGain.connect(eq);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  });
}

/**
 * Rewarding arcade feedback chimes (zero fatigue, high dopamine loop).
 */
export function playUiSfx(kind: 'tap' | 'win' | 'combo' | 'miss' | 'new_best', muted = false) {
  if (muted) return;
  const g = ensurePlaygroundAudio();
  if (!g) return;
  const { ctx, masterGain } = g;
  const now = ctx.currentTime;

  const scheduleTone = (
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    offset: number,
    dur: number,
    vol: number
  ) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now + offset);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(freqEnd, now + offset + dur);
    }
    gain.gain.setValueAtTime(vol, now + offset);
    gain.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(now + offset);
    osc.stop(now + offset + dur + 0.01);
  };

  if (kind === 'tap') {
    scheduleTone('sine', 480, 620, 0, 0.045, 0.08);
  } else if (kind === 'win') {
    scheduleTone('triangle', 523.25, 523.25, 0, 0.1, 0.14);
    scheduleTone('triangle', 659.25, 659.25, 0.07, 0.14, 0.14);
  } else if (kind === 'combo') {
    scheduleTone('triangle', 587.33, 587.33, 0, 0.09, 0.14);
    scheduleTone('triangle', 783.99, 783.99, 0.06, 0.09, 0.15);
    scheduleTone('triangle', 1046.5, 1046.5, 0.12, 0.16, 0.16);
  } else if (kind === 'new_best') {
    scheduleTone('triangle', 523.25, 523.25, 0, 0.1, 0.15);
    scheduleTone('triangle', 659.25, 659.25, 0.08, 0.1, 0.15);
    scheduleTone('triangle', 783.99, 783.99, 0.16, 0.1, 0.16);
    scheduleTone('triangle', 1046.5, 1046.5, 0.24, 0.26, 0.18);
  } else {
    scheduleTone('sawtooth', 180, 95, 0, 0.18, 0.12);
  }
}
