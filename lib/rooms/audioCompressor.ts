/**
 * Client-side Audio Auto-Compressor for RG Rooms live tracks.
 * Zero external dependencies; uses native Web Audio OfflineAudioContext so large WAV/MP3 files
 * (> 9.5 MB) are automatically optimized to a compact mono 16-bit WAV (< 9.5 MB) that plays
 * cleanly on Safari iOS, Android Chrome, macOS, and Windows.
 */

const TARGET_MAX_BYTES = 9.5 * 1024 * 1024; // 9.5 MB safe ceiling under 10 MB server limit
const MAX_INPUT_AUDIO_BYTES = 80 * 1024 * 1024; // Accept up to 80 MB raw WAV/MP3

function encodeMonoWav16(samples: Float32Array, sampleRate: number): Blob {
  const dataLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export async function compressTrackIfNeeded(
  file: File,
  onProgress?: (percent: number, stage: string) => void
): Promise<{ file: File; wasCompressed: boolean }> {
  if (file.size <= TARGET_MAX_BYTES) {
    onProgress?.(45, 'Preparando track...');
    return { file, wasCompressed: false };
  }
  if (file.size > MAX_INPUT_AUDIO_BYTES) {
    throw new Error('El archivo supera 80 MB. Exporta una versión más corta o en MP3.');
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx || typeof OfflineAudioContext === 'undefined') {
    throw new Error('Tu navegador no soporta compresión automática de audio. Usa un MP3 menor a 10 MB.');
  }

  const ctx = new AudioCtx();
  try {
    onProgress?.(12, 'Leyendo audio...');
    const rawBuf = await file.arrayBuffer();
    onProgress?.(28, 'Decodificando track...');
    const decoded = await ctx.decodeAudioData(rawBuf.slice(0));

    // Pick highest sample rate that fits cleanly under 9.5 MB (16-bit mono = 2 bytes/sample)
    const maxSamples = Math.floor((TARGET_MAX_BYTES - 1024) / 2);
    const maxDurationSec = Math.min(decoded.duration, 270); // Cap preview at 4m30s if huge
    const idealRate = Math.floor(maxSamples / Math.max(1, maxDurationSec));
    const targetRate =
      idealRate >= 24000 ? 24000 : idealRate >= 22050 ? 22050 : idealRate >= 16000 ? 16000 : 12000;

    onProgress?.(48, 'Optimizando tamaño...');
    const frameCount = Math.min(maxSamples, Math.ceil(maxDurationSec * targetRate));
    const offline = new OfflineAudioContext(1, frameCount, targetRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0);

    const rendered = await offline.startRendering();
    onProgress?.(68, 'Empaquetando audio ligero...');
    const wavBlob = encodeMonoWav16(rendered.getChannelData(0), targetRate);
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'track';
    const compactFile = new File([wavBlob], `${baseName}.wav`, { type: 'audio/wav' });
    onProgress?.(76, 'Subiendo a la sala...');
    return { file: compactFile, wasCompressed: true };
  } finally {
    await ctx.close().catch(() => {});
  }
}
