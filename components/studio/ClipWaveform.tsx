import React, { memo, useEffect, useRef } from 'react';
import { getBufferWaveformDetailed } from '@/lib/studio/audio/waveform';

/**
 * High-DPI DAW-grade Canvas Waveform Renderer (Ableton / Logic style).
 * - Renders dual-layer Peak (outer translucent transient silhouette) + RMS (bright vocal body core).
 * - Fills the full clip height cleanly at devicePixelRatio (Retina razor-sharp).
 * - Uses cached WeakMap PCM block envelopes for 60/120fps zoom, trim, and split responsiveness.
 */
export const ClipWaveform = memo(function ClipWaveform({
  buffer,
  width,
  locked = false,
  selected = false,
  startRatio = 0,
  endRatio = 1,
}: {
  buffer: AudioBuffer;
  width: number;
  locked?: boolean;
  selected?: boolean;
  startRatio?: number;
  endRatio?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const safeWidth = Math.max(2, Math.round(width));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    const heightCss = Math.max(36, canvas.clientHeight || 48);
    // Cap backing store width to stay well within GPU texture limits on extreme zoom
    const renderWidthCss = Math.min(4096, safeWidth);
    const targetW = Math.max(2, Math.round(renderWidthCss * dpr));
    const targetH = Math.max(2, Math.round(heightCss * dpr));

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, renderWidthCss, heightCss);

    const midY = heightCss * 0.5;
    const maxAmp = heightCss * 0.44;

    // Subtle zero-crossing center reference line
    ctx.strokeStyle = locked
      ? 'rgba(251, 191, 36, 0.22)'
      : selected
      ? 'rgba(192, 132, 252, 0.28)'
      : 'rgba(52, 211, 153, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(renderWidthCss, midY);
    ctx.stroke();

    // Sample 1 column per CSS pixel (clamped for performance)
    const points = Math.max(2, Math.min(2048, Math.round(renderWidthCss)));
    const columns = getBufferWaveformDetailed(buffer, points, startRatio, endRatio);
    const stepX = renderWidthCss / columns.length;

    // Color palette tuned for high-contrast obsidian Studio UI
    const peakFill = locked
      ? 'rgba(251, 191, 36, 0.34)'
      : selected
      ? 'rgba(192, 132, 252, 0.38)'
      : 'rgba(52, 211, 153, 0.34)';
    const peakStroke = locked
      ? 'rgba(251, 191, 36, 0.82)'
      : selected
      ? 'rgba(216, 180, 254, 0.9)'
      : 'rgba(110, 231, 183, 0.85)';
    const rmsFill = locked
      ? 'rgba(251, 191, 36, 0.72)'
      : selected
      ? 'rgba(168, 85, 247, 0.78)'
      : 'rgba(16, 185, 129, 0.74)';

    // 1. Outer Peak Silhouette (filled polygon top -> bottom)
    ctx.beginPath();
    for (let i = 0; i < columns.length; i++) {
      const x = (i + 0.5) * stepX;
      const y = midY - Math.max(0.5, columns[i].peak * maxAmp);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let i = columns.length - 1; i >= 0; i--) {
      const x = (i + 0.5) * stepX;
      const y = midY + Math.max(0.5, columns[i].peak * maxAmp);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = peakFill;
    ctx.fill();
    ctx.strokeStyle = peakStroke;
    ctx.lineWidth = 0.85;
    ctx.stroke();

    // 2. Inner RMS Core (vocal loudness & body visibility)
    ctx.beginPath();
    for (let i = 0; i < columns.length; i++) {
      const x = (i + 0.5) * stepX;
      const y = midY - Math.max(0.3, columns[i].rms * maxAmp);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let i = columns.length - 1; i >= 0; i--) {
      const x = (i + 0.5) * stepX;
      const y = midY + Math.max(0.3, columns[i].rms * maxAmp);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = rmsFill;
    ctx.fill();

    ctx.restore();
  }, [buffer, safeWidth, locked, selected, startRatio, endRatio]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-audio-waveform="true"
      className="absolute inset-x-0 inset-y-0.5 w-full h-[calc(100%-4px)] pointer-events-none"
    />
  );
});
