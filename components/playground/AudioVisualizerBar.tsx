"use client";

import React, { useEffect, useRef } from 'react';
import { getPlaygroundAnalyser } from '@/lib/playground/audio';

interface AudioVisualizerBarProps {
  accentColor?: string;
  height?: number;
}

/**
 * Ultra-lightweight 60fps Canvas audio-reactive spectrum strip.
 * Reads directly from the shared Playground Web Audio AnalyserNode (zero React re-renders).
 */
export function AudioVisualizerBar({
  accentColor = '#a855f7',
  height = 36,
}: AudioVisualizerBarProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let rafId = 0;
    const dataArray = new Uint8Array(64);

    const draw = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const cssW = Math.max(180, canvas.clientWidth || 280);
        const cssH = height;
        if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
          canvas.width = Math.round(cssW * dpr);
          canvas.height = Math.round(cssH * dpr);
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);
          ctx.clearRect(0, 0, cssW, cssH);

          const analyser = getPlaygroundAnalyser();
          if (analyser) {
            analyser.getByteFrequencyData(dataArray);
          } else {
            dataArray.fill(0);
          }

          const bars = 28;
          const gap = 3;
          const barW = Math.max(2, (cssW - gap * (bars - 1)) / bars);

          for (let i = 0; i < bars; i++) {
            const raw = dataArray[i] ?? 0;
            const norm = raw / 255;
            const h = Math.max(3, norm * (cssH - 4));
            const x = i * (barW + gap);
            const y = (cssH - h) / 2;

            ctx.fillStyle = norm > 0.08 ? accentColor : 'rgba(255,255,255,0.12)';
            ctx.globalAlpha = norm > 0.08 ? Math.min(1, 0.45 + norm * 0.65) : 1;
            ctx.beginPath();
            ctx.roundRect(x, y, barW, h, 99);
            ctx.fill();
          }

          ctx.restore();
        }
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [accentColor, height]);

  return (
    <canvas
      ref={canvasRef}
      style={{ height }}
      aria-hidden="true"
      className="w-full block pointer-events-none select-none"
    />
  );
}
