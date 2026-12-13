// AudioBuffers are immutable once attached to a take. Weak keys let deleted
// takes release this cache along with their PCM, without a global memory leak.
const BLOCK_SIZE = 128;

interface CachedWaveformEnvelope {
  peaks: Float32Array;
  rms: Float32Array;
  maximum: number;
}

const envelopes = new WeakMap<AudioBuffer, CachedWaveformEnvelope>();

function getOrBuildEnvelope(buffer: AudioBuffer): {
  envelope: CachedWaveformEnvelope;
  channels: Float32Array[];
} {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, ch) =>
    buffer.getChannelData(ch)
  );
  let envelope = envelopes.get(buffer);
  if (!envelope) {
    const blockCount = Math.max(1, Math.ceil(buffer.length / BLOCK_SIZE));
    const peaks = new Float32Array(blockCount);
    const rms = new Float32Array(blockCount);
    const channelCount = Math.max(1, channels.length);
    let maximum = 0;

    for (let b = 0; b < blockCount; b++) {
      const start = b * BLOCK_SIZE;
      const end = Math.min(buffer.length, start + BLOCK_SIZE);
      const count = Math.max(1, end - start);
      let blockPeak = 0;
      let sumSq = 0;
      for (const ch of channels) {
        for (let i = start; i < end; i++) {
          const s = ch[i];
          const abs = Math.abs(s);
          if (abs > blockPeak) blockPeak = abs;
          sumSq += s * s;
        }
      }
      peaks[b] = blockPeak;
      rms[b] = Math.sqrt(sumSq / (count * channelCount));
      if (blockPeak > maximum) maximum = blockPeak;
    }

    envelope = { peaks, rms, maximum };
    envelopes.set(buffer, envelope);
  }
  return { envelope, channels };
}

export interface WaveformColumn {
  peak: number;
  rms: number;
}

/**
 * High-precision Peak + RMS waveform envelope for DAW-grade vocal editing.
 * Uses soft visual scaling so silent room-noise clips stay flat instead of stretching
 * to full height, while normal vocal takes display clear consonants, syllables, and pauses.
 */
export function getBufferWaveformDetailed(
  buffer: AudioBuffer,
  requestedPoints: number,
  startRatio = 0,
  endRatio = 1
): WaveformColumn[] {
  const rangeStart =
    startRatio <= 0
      ? 0
      : Math.max(0, Math.min(buffer.length - 1, Math.floor(startRatio * buffer.length)));
  const rangeEnd =
    endRatio >= 1
      ? buffer.length
      : Math.max(rangeStart + 1, Math.min(buffer.length, Math.ceil(endRatio * buffer.length)));
  const rangeLength = Math.max(1, rangeEnd - rangeStart);
  const points = Math.max(1, Math.min(rangeLength, Math.ceil(requestedPoints)));
  const { envelope, channels } = getOrBuildEnvelope(buffer);
  const { peaks, rms, maximum } = envelope;

  if (maximum < 1e-5) {
    return Array.from({ length: points }, () => ({ peak: 0, rms: 0 }));
  }

  // Soft visual normalization floor (0.08 = -22 dBFS) prevents pure background noise from
  // blowing up to 100% height while keeping quiet vocal takes clearly visible.
  const visualScale = 1 / Math.max(0.08, maximum);
  const channelCount = Math.max(1, channels.length);

  return Array.from({ length: points }, (_, point) => {
    const start = rangeStart + Math.floor((point * rangeLength) / points);
    const end = Math.max(
      start + 1,
      rangeStart + Math.floor(((point + 1) * rangeLength) / points)
    );
    const firstBlock = Math.ceil(start / BLOCK_SIZE);
    const lastBlock = Math.floor(end / BLOCK_SIZE);

    let peak = 0;
    let rmsVal = 0;

    if (firstBlock >= lastBlock) {
      let sumSq = 0;
      const count = Math.max(1, end - start);
      for (const ch of channels) {
        for (let i = start; i < end; i++) {
          const s = ch[i];
          const abs = Math.abs(s);
          if (abs > peak) peak = abs;
          sumSq += s * s;
        }
      }
      rmsVal = Math.sqrt(sumSq / (count * channelCount));
    } else {
      let rmsSqSum = 0;
      const fullBlocks = lastBlock - firstBlock;
      for (let i = firstBlock; i < lastBlock; i++) {
        if (peaks[i] > peak) peak = peaks[i];
        rmsSqSum += rms[i] * rms[i];
      }
      rmsVal = Math.sqrt(rmsSqSum / Math.max(1, fullBlocks));
      // Measure partial edge blocks directly so transients never smear across cut boundaries
      for (const ch of channels) {
        for (let i = start; i < firstBlock * BLOCK_SIZE; i++) {
          const abs = Math.abs(ch[i]);
          if (abs > peak) peak = abs;
        }
        for (let i = lastBlock * BLOCK_SIZE; i < end; i++) {
          const abs = Math.abs(ch[i]);
          if (abs > peak) peak = abs;
        }
      }
    }

    return {
      peak: Math.min(1, peak * visualScale),
      rms: Math.min(1, rmsVal * visualScale * 1.15),
    };
  });
}

/** Peak envelope of the actual PCM, in equal time windows, including stereo. */
export function getBufferWaveform(
  buffer: AudioBuffer,
  requestedPoints: number,
  startRatio = 0,
  endRatio = 1
): number[] {
  return getBufferWaveformDetailed(buffer, requestedPoints, startRatio, endRatio).map(
    (col) => col.peak
  );
}

/** For legacy callers without PCM: preserve transients instead of interpolating them away. */
export function resampleWaveformPeaks(
  peaks: number[] | undefined,
  requestedPoints: number
): number[] {
  const count = Math.max(1, Math.ceil(requestedPoints));
  if (!peaks?.length) return Array(count).fill(0);
  return Array.from({ length: count }, (_, i) => {
    const start = Math.floor((i * peaks.length) / count);
    const end = Math.min(
      peaks.length,
      Math.max(start + 1, Math.ceil(((i + 1) * peaks.length) / count))
    );
    let peak = 0;
    for (let j = start; j < end; j++) {
      if (Number.isFinite(peaks[j])) peak = Math.max(peak, Math.abs(peaks[j]));
    }
    return peak;
  });
}
