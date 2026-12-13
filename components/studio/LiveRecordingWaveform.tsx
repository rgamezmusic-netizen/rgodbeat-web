import React, { useEffect, useRef } from 'react';
import type { VocalTrackId } from '@/lib/studio/types/audio';

export interface LiveRecordingWaveformData {
  trackId: VocalTrackId;
  startSec: number;
  bucketSec: number;
  peaks: number[];
  rms: number[];
  durationSec: number;
}

/**
 * 60fps Retina Canvas renderer for audio currently being written during recording.
 *
 * Modes:
 * - 'timeline': Anchored directly on the recording track at `startSec` and grows smoothly
 *   rightward to the live playhead, writing Peak + RMS waves in real time.
 * - 'strip': Compact scrolling live waveform strip inside the Recorder view HUD.
 *
 * Uses soft perceptual compression (x^0.62) on the visual amplitude so even whispers and
 * subtle studio vocals visibly write across the track while loud transients remain crisp.
 */
export const LiveRecordingWaveform: React.FC<{
  mode: 'timeline' | 'strip';
  getLiveRecordingWaveform: () => LiveRecordingWaveformData | null;
  pixelsPerSec?: number;
  gutterPx?: number;
  currentTime?: number;
}> = ({
  mode,
  getLiveRecordingWaveform,
  pixelsPerSec = 50,
  gutterPx = 20,
  currentTime = 0,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const currentTimeRef = useRef(currentTime);
  const pixelsPerSecRef = useRef(pixelsPerSec);
  const getterRef = useRef(getLiveRecordingWaveform);

  useEffect(() => {
    currentTimeRef.current = currentTime;
    pixelsPerSecRef.current = pixelsPerSec;
    getterRef.current = getLiveRecordingWaveform;
  }, [currentTime, pixelsPerSec, getLiveRecordingWaveform]);

  useEffect(() => {
    let rafId = 0;

    const draw = () => {
      const data = getterRef.current();
      const canvas = canvasRef.current;
      const box = containerRef.current;

      if (data && canvas && box) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const pxPerSec = pixelsPerSecRef.current;

        if (mode === 'timeline') {
          const liveDur = Math.max(
            data.durationSec,
            Math.max(0, currentTimeRef.current - data.startSec)
          );
          const leftPx = gutterPx + data.startSec * pxPerSec;
          const widthPx = Math.max(6, Math.min(4096, Math.round(liveDur * pxPerSec)));
          box.style.left = `${leftPx}px`;
          box.style.width = `${widthPx}px`;
          box.style.opacity = '1';

          const heightCss = Math.max(36, box.clientHeight || 56);
          const targetW = Math.max(2, Math.round(widthPx * dpr));
          const targetH = Math.max(2, Math.round(heightCss * dpr));
          if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
          }

          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.save();
            ctx.scale(dpr, dpr);
            ctx.clearRect(0, 0, widthPx, heightCss);

            const midY = heightCss * 0.5;
            const maxAmp = heightCss * 0.44;

            // Center reference line
            ctx.strokeStyle = 'rgba(248, 113, 113, 0.35)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(0, midY);
            ctx.lineTo(widthPx, midY);
            ctx.stroke();

            const count = data.peaks.length;
            if (count > 0) {
              const colWidth = Math.max(1.2, data.bucketSec * pxPerSec);
              for (let i = 0; i < count; i++) {
                const x = (i + 0.5) * data.bucketSec * pxPerSec;
                if (x > widthPx) break;
                // Perceptual visual boost so even gentle singing/whispers clearly write on the track
                const p = Math.min(1, Math.pow(Math.max(0, data.peaks[i]), 0.62));
                const r = Math.min(1, Math.pow(Math.max(0, data.rms[i]), 0.65));
                const pH = Math.max(1.2, p * maxAmp);
                const rH = Math.max(0.8, r * maxAmp);

                // Outer Peak bar
                ctx.fillStyle = 'rgba(248, 113, 113, 0.45)';
                ctx.fillRect(x - colWidth * 0.45, midY - pH, Math.max(1, colWidth * 0.9), pH * 2);

                // Inner bright RMS core
                ctx.fillStyle = 'rgba(254, 202, 202, 0.92)';
                ctx.fillRect(x - colWidth * 0.35, midY - rH, Math.max(1, colWidth * 0.7), rH * 2);
              }
            }

            // Glowing live write-head edge
            ctx.fillStyle = '#f87171';
            ctx.fillRect(Math.max(0, widthPx - 2), 0, 2, heightCss);
            ctx.restore();
          }
        } else {
          // Compact scrolling strip mode for Recorder view HUD
          const widthCss = Math.max(120, box.clientWidth || 260);
          const heightCss = Math.max(28, box.clientHeight || 36);
          const targetW = Math.round(widthCss * dpr);
          const targetH = Math.round(heightCss * dpr);
          if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
          }

          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.save();
            ctx.scale(dpr, dpr);
            ctx.clearRect(0, 0, widthCss, heightCss);

            const midY = heightCss * 0.5;
            const maxAmp = heightCss * 0.44;

            ctx.strokeStyle = 'rgba(168, 85, 247, 0.28)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(0, midY);
            ctx.lineTo(widthCss, midY);
            ctx.stroke();

            const barStep = 3;
            const visibleBars = Math.floor((widthCss - 4) / barStep);
            const total = data.peaks.length;
            const startIdx = Math.max(0, total - visibleBars);

            for (let i = startIdx; i < total; i++) {
              const slot = i - startIdx;
              const x = 2 + slot * barStep;
              const p = Math.min(1, Math.pow(Math.max(0, data.peaks[i]), 0.62));
              const r = Math.min(1, Math.pow(Math.max(0, data.rms[i]), 0.65));
              const pH = Math.max(1.2, p * maxAmp);
              const rH = Math.max(0.8, r * maxAmp);

              ctx.fillStyle = 'rgba(239, 68, 68, 0.45)';
              ctx.fillRect(x, midY - pH, 2, pH * 2);

              ctx.fillStyle = 'rgba(254, 202, 202, 0.95)';
              ctx.fillRect(x, midY - rH, 2, rH * 2);
            }

            // Active write cursor at the tip of the waveform
            const tipX = Math.min(widthCss - 2, 2 + (total - startIdx) * barStep);
            ctx.fillStyle = '#ef4444';
            ctx.fillRect(tipX, 2, 2, heightCss - 4);
            ctx.restore();
          }
        }
      } else if (mode === 'timeline' && box) {
        box.style.opacity = '0';
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [mode, gutterPx]);

  if (mode === 'timeline') {
    return (
      <div
        ref={containerRef}
        style={{ opacity: 0 }}
        className="absolute top-1.5 bottom-1.5 rounded-lg bg-red-950/55 border border-red-500/80 shadow-[0_0_16px_rgba(239,68,68,0.35)] overflow-hidden pointer-events-none z-20"
      >
        <canvas ref={canvasRef} className="w-full h-full block" />
        <span className="absolute left-1.5 top-0.5 text-[8px] font-mono font-extrabold tracking-wider text-red-200 uppercase drop-shadow">
          ● GRABANDO...
        </span>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="w-full h-9 rounded-lg bg-zinc-950/90 border border-red-500/40 overflow-hidden shadow-inner"
    >
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
};
