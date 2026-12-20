import React from 'react';
import { X, Sliders } from 'lucide-react';
import { BeatFX } from '@/lib/studio/types/audio';

interface BeatFXModalProps {
  fx: BeatFX;
  onClose: () => void;
  onChangeFX: (newFX: BeatFX) => void;
  onReset: () => void;
}

export const BeatFXModal: React.FC<BeatFXModalProps> = ({
  fx,
  onClose,
  onChangeFX,
  onReset,
}) => {
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="w-full max-w-md bg-[#111115] border border-zinc-800 rounded-t-3xl sm:rounded-2xl shadow-2xl p-5 text-white">
        <div className="flex items-center justify-between pb-3 border-b border-zinc-850">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#c084fc]" />
            <h3 className="text-base font-bold font-display uppercase tracking-wide">
              BEAT FILTER & FX
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {/* BEAT PITCH / TRANSPOSER (Tempo-Preserving) */}
          <div className="p-3.5 rounded-xl bg-purple-950/25 border border-purple-500/30">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-bold font-mono uppercase tracking-wider text-[#c084fc]">
                BEAT PITCH (SAME BPM)
              </p>
              <span className="text-[11px] font-mono text-amber-300 font-bold tabular-nums">
                {(fx.pitchSemitones ?? 0) === 0
                  ? '0 st (Original)'
                  : `${(fx.pitchSemitones ?? 0) > 0 ? '+' : ''}${fx.pitchSemitones} st`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onChangeFX({
                    ...fx,
                    pitchSemitones: Math.max(-6, (fx.pitchSemitones ?? 0) - 1),
                  })
                }
                className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-mono font-bold text-white cursor-pointer"
              >
                -1
              </button>
              <input
                type="range"
                min="-6"
                max="6"
                step="1"
                value={fx.pitchSemitones ?? 0}
                onChange={(e) =>
                  onChangeFX({ ...fx, pitchSemitones: parseInt(e.target.value, 10) })
                }
                className="w-full accent-[#a855f7]"
              />
              <button
                type="button"
                onClick={() =>
                  onChangeFX({
                    ...fx,
                    pitchSemitones: Math.min(6, (fx.pitchSemitones ?? 0) + 1),
                  })
                }
                className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-mono font-bold text-white cursor-pointer"
              >
                +1
              </button>
            </div>
            <div className="flex justify-between items-center text-[9px] font-mono text-zinc-500 mt-1.5">
              <span>-6 st (Lower)</span>
              {(fx.pitchSemitones ?? 0) !== 0 && (
                <button
                  type="button"
                  onClick={() => onChangeFX({ ...fx, pitchSemitones: 0 })}
                  className="text-purple-300 hover:text-white underline cursor-pointer"
                >
                  Reset 0 st
                </button>
              )}
              <span>+6 st (Higher)</span>
            </div>
          </div>

          {/* LOW PASS FILTER */}
          <div className="p-3.5 rounded-xl bg-zinc-900/80 border border-zinc-800">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-bold font-mono uppercase tracking-wider text-[#c084fc]">
                LOW PASS FILTER
              </p>
              <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                {fx.lowPass >= 19000 ? 'OPEN' : `${Math.round(fx.lowPass)} Hz`}
              </span>
            </div>
            <input
              type="range"
              min="200"
              max="20000"
              step="100"
              value={fx.lowPass}
              onChange={(e) =>
                onChangeFX({ ...fx, lowPass: parseFloat(e.target.value) })
              }
              className="w-full"
            />
            <div className="flex justify-between text-[9px] font-mono text-zinc-500 mt-1">
              <span>Deep Muffled (200Hz)</span>
              <span>Open (20kHz)</span>
            </div>
          </div>

          {/* HIGH PASS FILTER */}
          <div className="p-3.5 rounded-xl bg-zinc-900/80 border border-zinc-800">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-bold font-mono uppercase tracking-wider text-[#c084fc]">
                HIGH PASS FILTER
              </p>
              <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                {fx.highPass <= 25 ? 'FLAT' : `${Math.round(fx.highPass)} Hz`}
              </span>
            </div>
            <input
              type="range"
              min="20"
              max="2000"
              step="20"
              value={fx.highPass}
              onChange={(e) =>
                onChangeFX({ ...fx, highPass: parseFloat(e.target.value) })
              }
              className="w-full"
            />
            <div className="flex justify-between text-[9px] font-mono text-zinc-500 mt-1">
              <span>Full Bass (20Hz)</span>
              <span>Thin / Radio (2kHz)</span>
            </div>
          </div>

          {/* BEAT VOLUME */}
          <div className="p-3.5 rounded-xl bg-zinc-900/80 border border-zinc-800">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold font-mono uppercase tracking-wider text-[#c084fc]">
                BEAT MASTER VOLUME
              </span>
              <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                {Math.round(fx.volume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="1.5"
              step="0.05"
              value={fx.volume}
              onChange={(e) =>
                onChangeFX({ ...fx, volume: parseFloat(e.target.value) })
              }
              className="w-full"
            />
          </div>
        </div>

        {/* Buttons */}
        <div className="mt-5 flex gap-2">
          <button
            onClick={onReset}
            className="flex-1 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-mono text-xs font-semibold transition-all"
          >
            Reset Filters
          </button>
          <button
            onClick={onClose}
            className="flex-1 py-2 rounded-xl bg-gradient-to-r from-[#a855f7] to-[#7c3aed] hover:from-[#c084fc] hover:to-[#a855f7] text-white font-mono text-xs font-bold transition-all shadow-md"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
