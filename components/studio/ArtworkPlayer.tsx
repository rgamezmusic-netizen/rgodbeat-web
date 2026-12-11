import React, { useRef, useState, useEffect } from 'react';
import {
  Play,
  Pause,
  Square,
  MicOff,
  ChevronLeft,
  ChevronRight,
  Sliders,
  Volume2,
  Sparkles,
  Timer,
  Headphones,
  Radio,
  Smartphone,
  AlertTriangle,
  SlidersHorizontal,
  Activity,
} from 'lucide-react';
import { BeatData, LoopSettings, MusicalKey, ScaleMode, VocalTrack, VocalTrackId } from '@/lib/studio/types/audio';
import { parseKeyAndGetRelative, getRelativeKey, NOTE_NAMES } from '@/lib/studio/audio/beatAnalyzer';
import { MAIN_SCALES } from '@/lib/studio/audio/pitchCorrection';
import { useStudioI18n } from '@/lib/studio/i18n';
import type { AudioHealthStatus, AudioInputMeter, InputChannelMode } from '@/lib/studio/audio/audioDevices';

interface ArtworkPlayerProps {
  lightVisuals?: boolean;
  beat: BeatData | null;
  isPlaying: boolean;
  currentTime: number;
  loopSettings: LoopSettings;
  onPlayPause: () => void;
  onSeek: (seconds: number) => void;
  onToggleLoop: () => void;
  onOpenLoopSettings: () => void;
  onOpenBeatFX: () => void;
  onOpenLoadBeat?: () => void;
  onNextBeat?: () => void;
  onPrevBeat?: () => void;
  beatVolume: number;
  onChangeBeatVolume: (vol: number) => void;
  onDetectKeyAndBpm?: () => void;
  isAnalyzingBeat?: boolean;
  onChangeBpm?: (bpm: number) => void;
  onChangeTonality?: (rootKey: MusicalKey, scaleMode: ScaleMode) => void;
  // Unified recording controls
  isRecording?: boolean;
  selectedTrack?: VocalTrack;
  onStartRecord?: (trackId: VocalTrackId) => void;
  onStopRecord?: () => void;
  countInEnabled?: boolean;
  onToggleCountIn?: () => void;
  bluetoothSyncEnabled?: boolean;
  bluetoothOffsetMs?: number;
  onToggleBluetoothSync?: () => void;
  monitoringEnabled?: boolean;
  onToggleMonitoring?: () => void;
  preferPhoneMic?: boolean;
  onTogglePhoneMic?: () => void;
  isRecArmed?: boolean;
  onToggleRecArmed?: () => void;
  getMicLevel?: () => number;
  getMicStatus?: () => { level: number; isSaturated: boolean; gainReductionDb: number };
  getInputMeter?: () => AudioInputMeter;
  inputChannelMode?: InputChannelMode;
  onCycleInputChannelMode?: () => void;
  inputPreviewActive?: boolean;
  onToggleInputPreview?: () => void;
  activeInputLabel?: string;
  onOpenAudioSettings?: () => void;
  audioHealth?: AudioHealthStatus;
  bluetoothDetected?: boolean;
  isMobileDevice?: boolean;
  hasExternalInterface?: boolean;
  onRecoverAudio?: () => void;
}

export const ArtworkPlayer: React.FC<ArtworkPlayerProps> = ({
  lightVisuals = false,
  beat,
  isPlaying,
  currentTime,
  loopSettings,
  onPlayPause,
  onSeek,
  onOpenBeatFX,
  onOpenLoadBeat,
  beatVolume,
  onChangeBeatVolume,
  onDetectKeyAndBpm,
  isAnalyzingBeat = false,
  onChangeBpm,
  onChangeTonality,
  isRecording = false,
  selectedTrack,
  onStartRecord,
  onStopRecord,
  countInEnabled = false,
  onToggleCountIn,
  bluetoothSyncEnabled = false,
  bluetoothOffsetMs = 185,
  onToggleBluetoothSync,
  monitoringEnabled = false,
  onToggleMonitoring,
  preferPhoneMic = false,
  onTogglePhoneMic,
  isRecArmed = true,
  onToggleRecArmed,
  getMicLevel,
  getMicStatus,
  getInputMeter,
  inputChannelMode = 'ch1',
  onCycleInputChannelMode,
  inputPreviewActive = false,
  onToggleInputPreview,
  activeInputLabel,
  onOpenAudioSettings,
  audioHealth,
  bluetoothDetected = false,
  isMobileDevice = false,
  hasExternalInterface = false,
  onRecoverAudio,
}) => {
  const { t, locale } = useStudioI18n();
  const isEn = locale === 'en';
  const progressBarRef = useRef<HTMLDivElement>(null);
  const [isEditingBpm, setIsEditingBpm] = useState(false);
  const [tempBpm, setTempBpm] = useState('');

  const [elapsedSec, setElapsedSec] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [rmsLevel, setRmsLevel] = useState(0);
  const [peakDb, setPeakDb] = useState(-100);
  const [isSaturated, setIsSaturated] = useState(false);
  const getMicStatusRef = useRef(getMicStatus);
  const getMicLevelRef = useRef(getMicLevel);
  const getInputMeterRef = useRef(getInputMeter);
  useEffect(() => {
    getMicStatusRef.current = getMicStatus;
    getMicLevelRef.current = getMicLevel;
    getInputMeterRef.current = getInputMeter;
  }, [getMicStatus, getMicLevel, getInputMeter]);

  useEffect(() => {
    let animId: number | null = null;
    const active = isRecording || inputPreviewActive;

    if (active) {
      const start = Date.now();
      let lastUpdate = -Infinity;

      const trackStatus = (timestamp: number) => {
        // Meter updates at 20 Hz leave more main-thread time for mobile editing and storage.
        if (timestamp - lastUpdate >= 50) {
          lastUpdate = timestamp;
          if (isRecording) setElapsedSec(Math.floor((Date.now() - start) / 1000));
          if (getInputMeterRef.current) {
            const m = getInputMeterRef.current();
            setMicLevel(m.peak);
            setRmsLevel(m.rms);
            setPeakDb(m.peakDb);
            setIsSaturated(m.clipping);
          } else if (getMicStatusRef.current) {
            const status = getMicStatusRef.current();
            setMicLevel(status.level);
            setRmsLevel(status.level * 0.7);
            setIsSaturated(status.isSaturated);
          } else if (getMicLevelRef.current) {
            const lvl = getMicLevelRef.current();
            setMicLevel(lvl);
            setRmsLevel(lvl * 0.7);
            setIsSaturated(lvl >= 0.88);
          }
        }
        animId = requestAnimationFrame(trackStatus);
      };
      animId = requestAnimationFrame(trackStatus);
    }

    return () => {
      if (animId) cancelAnimationFrame(animId);
    };
  }, [isRecording, inputPreviewActive]);

  const channelLabel = inputChannelMode === 'ch2' ? 'CH2' : inputChannelMode === 'stereo' ? 'ST' : 'CH1';

  const formatElapsed = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const s = sec % 60;
    return `${mins}:${s.toString().padStart(2, '0')}`;
  };

  const [isScrubbingProgress, setIsScrubbingProgress] = useState(false);
  const [scrubPreviewTime, setScrubPreviewTime] = useState<number | null>(null);

  const duration = beat ? beat.duration : 0;
  const displayTime = isScrubbingProgress && scrubPreviewTime !== null ? scrubPreviewTime : currentTime;
  const progressPercent = duration > 0 ? Math.min(100, (displayTime / duration) * 100) : 0;

  const formatTime = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const secs = Math.floor(sec % 60);
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const startScrubbing = (clientX: number) => {
    if (!progressBarRef.current || duration <= 0) return;
    setIsScrubbingProgress(true);

    const updateTimeFromX = (x: number) => {
      if (!progressBarRef.current || duration <= 0) return;
      const rect = progressBarRef.current.getBoundingClientRect();
      const clickX = x - rect.left;
      const ratio = Math.max(0, Math.min(1, clickX / rect.width));
      const targetTime = ratio * duration;
      setScrubPreviewTime(targetTime);
      onSeek(targetTime);
    };

    updateTimeFromX(clientX);

    const onMove = (e: MouseEvent | TouchEvent) => {
      const curX = 'touches' in e ? e.touches[0].clientX : e.clientX;
      updateTimeFromX(curX);
    };

    const onEnd = () => {
      setIsScrubbingProgress(false);
      setScrubPreviewTime(null);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onEnd);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onEnd);
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onEnd);
  };

  const keyInfo = parseKeyAndGetRelative(beat?.key, beat?.scale);
  const currentBpm = beat?.bpm || 140;
  const isDoubleTime = currentBpm >= 115;
  const halfTimeBpm = isDoubleTime ? Math.round(currentBpm / 2) : currentBpm;
  const doubleTimeBpm = isDoubleTime ? currentBpm : Math.round(currentBpm * 2);

  return (
    <div className="w-full max-w-md mx-auto flex flex-col items-center px-2 pt-0.5 pb-1">
      {/* 1. FLOW IPOD: Focal Disc & Album Art flanked by Discreet Seek Buttons */}
      <div className="relative w-full max-w-xs sm:max-w-md mx-auto flex items-center justify-between px-1 my-0.5 select-none">
        {/* Rewind 5s (Discreta flecha izquierda al lado del plato) */}
        <button
          type="button"
          onClick={() => onSeek(Math.max(0, currentTime - 5))}
          className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-zinc-600 hover:text-zinc-950 hover:bg-black/10 active:scale-90 transition-all cursor-pointer shrink-0"
          title="Retroceder 5 segundos"
        >
          <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.2]" />
        </button>

        {/* Plato Negro Carbón Vinyl Disc */}
        <div className="relative group w-36 h-36 xs:w-44 xs:h-44 sm:w-52 sm:h-52 flex items-center justify-center shrink-0">
          {/* Deep Platter Ambient Shadow */}
          {!lightVisuals && <div data-studio-decoration="platter-shadow" className="absolute inset-0 rounded-full blur-2xl opacity-40 bg-black pointer-events-none" />}

          {/* Outer Vinyl Disc (Negro Carbón) */}
          <div
            role={!beat && onOpenLoadBeat ? 'button' : undefined}
            tabIndex={!beat && onOpenLoadBeat ? 0 : undefined}
            aria-label={!beat && onOpenLoadBeat ? 'Seleccionar un beat' : undefined}
            onClick={!beat && onOpenLoadBeat ? onOpenLoadBeat : undefined}
            onKeyDown={
              !beat && onOpenLoadBeat
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenLoadBeat();
                    }
                  }
                : undefined
            }
            title={!beat && onOpenLoadBeat ? t.player.tapDisc : undefined}
            className={`relative w-full h-full rounded-full p-2 sm:p-2.5 shadow-2xl border-2 transition-all ${
              !beat && onOpenLoadBeat
                ? 'border-amber-500/60 hover:border-amber-400 hover:scale-[1.02] active:scale-95 cursor-pointer'
                : 'border-zinc-800/90'
            } bg-[#121216] ${
              isPlaying ? 'animate-vinyl-spin' : 'animate-vinyl-spin-paused'
            }`}
            style={{
              boxShadow: '0 20px 45px -10px rgba(0,0,0,0.7), inset 0 0 16px rgba(0,0,0,0.95)',
              backgroundImage: `
                radial-gradient(circle at center, #1c1c24 0%, #121217 35%, #0d0d12 40%, #1a1a22 42%, #0a0a0e 55%, #181820 58%, #0d0d12 70%, #181820 73%, #09090d 100%),
                repeating-radial-gradient(circle at center, rgba(255,255,255,0.02) 0, rgba(255,255,255,0.02) 1px, transparent 2px, transparent 4px)
              `,
            }}
          >
            {/* Inner Carbon Black Label */}
            <div
              className="w-full h-full rounded-full flex flex-col items-center justify-center relative overflow-hidden shadow-inner border border-zinc-700/50"
              style={{
                background: 'radial-gradient(circle at center, #22222a 0%, #141419 65%, #0c0c10 100%)',
              }}
            >
              {/* Center Spindle Hole */}
              <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-[#0a0a0e] border-2 border-zinc-600 shadow-inner flex items-center justify-center z-10">
                <div className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-zinc-950" />
              </div>

              {/* Label Typography */}
              <div className="absolute top-3 sm:top-4 text-center px-4 pointer-events-none">
                <p className="text-[8px] sm:text-[9px] tracking-widest uppercase font-mono text-zinc-400 font-bold opacity-90">
                  RGODBEAT
                </p>
              </div>
              <div className="absolute bottom-3 sm:bottom-4 text-center px-3 pointer-events-none">
                <p className="text-[8px] sm:text-[9px] tracking-wider uppercase font-mono text-amber-400 font-extrabold drop-shadow">
                  {beat ? `${currentBpm} BPM` : '+ BEAT'}
                </p>
              </div>
            </div>
          </div>

          {/* Quick Beat FX Floating Pill */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenBeatFX();
            }}
            title={t.player.beatFx}
            className="absolute -bottom-1 -right-1 flex items-center gap-1.5 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full bg-zinc-950 hover:bg-zinc-900 text-zinc-200 hover:text-white border border-zinc-750 shadow-xl text-[9px] sm:text-[10px] font-mono backdrop-blur-md transition-all active:scale-95 cursor-pointer"
          >
            <Sliders className="w-3 h-3 text-amber-400" />
            <span>Beat FX</span>
          </button>
        </div>

        {/* Forward 5s (Discreta flecha derecha al lado del plato) */}
        <button
          type="button"
          onClick={() => onSeek(Math.min(duration, currentTime + 5))}
          className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-zinc-600 hover:text-zinc-950 hover:bg-black/10 active:scale-90 transition-all cursor-pointer shrink-0"
          title="Avanzar 5s"
        >
          <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.2]" />
        </button>
      </div>

      {/* 2. Beat Title */}
      <div className="w-full text-center my-0.5 px-4">
        {beat ? (
          <h2 className="text-sm sm:text-base md:text-lg font-black tracking-tight text-zinc-950 truncate drop-shadow-[0_1px_1px_rgba(255,255,255,0.4)]">
            {beat.title}
          </h2>
        ) : (
          <button
            type="button"
            onClick={onOpenLoadBeat}
            className="text-sm sm:text-base md:text-lg font-black tracking-tight text-zinc-950 truncate drop-shadow-[0_1px_1px_rgba(255,255,255,0.4)] hover:opacity-75 transition-opacity cursor-pointer"
          >
            {t.player.selectABeat}
          </button>
        )}
      </div>

      {/* 3. THE "TEMPO & ESCALAS" HUD CARD (Simple, crystal-clear, functional) */}
      <div className="w-full bg-[#0e0e14]/95 border border-zinc-800 rounded-xl p-2 my-1 shadow-xl backdrop-blur-md">
        <div className="grid grid-cols-2 gap-2 divide-x divide-zinc-800/80">
          {/* LEFT: TEMPO (BPM) WITH SMOOTH DRAGGABLE SLIDER */}
          <div className="flex flex-col items-center justify-center px-1 space-y-1.5">
            <span className="text-[10px] font-mono text-zinc-400 font-bold tracking-wider uppercase">
              {t.player.tempo}
            </span>

            {/* BPM Value & Precision Steppers */}
            <div className="flex items-center gap-1.5">
              {onChangeBpm && beat && (
                <button
                  type="button"
                  onClick={() => onChangeBpm(Math.max(40, currentBpm - 1))}
                  className="w-7 h-7 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-amber-400 font-bold text-sm flex items-center justify-center transition-colors cursor-pointer select-none active:scale-95 shadow-sm"
                  title="Reducir 1 BPM"
                >
                  -
                </button>
              )}

              {isEditingBpm ? (
                <input
                  type="number"
                  min="40"
                  max="300"
                  value={tempBpm}
                  autoFocus
                  onChange={(e) => setTempBpm(e.target.value)}
                  onBlur={() => {
                    const val = parseInt(tempBpm);
                    if (!isNaN(val) && val >= 40 && val <= 300 && onChangeBpm) {
                      onChangeBpm(val);
                    }
                    setIsEditingBpm(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const val = parseInt(tempBpm);
                      if (!isNaN(val) && val >= 40 && val <= 300 && onChangeBpm) {
                        onChangeBpm(val);
                      }
                      setIsEditingBpm(false);
                    } else if (e.key === 'Escape') {
                      setIsEditingBpm(false);
                    }
                  }}
                  className="w-16 bg-zinc-950 text-amber-400 font-mono font-extrabold text-sm text-center border border-amber-500 rounded-md px-1 py-0.5 focus:outline-none"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (onChangeBpm && beat) {
                      setTempBpm(String(currentBpm));
                      setIsEditingBpm(true);
                    }
                  }}
                  className="text-base sm:text-lg font-mono font-extrabold text-amber-400 hover:text-amber-300 cursor-pointer select-none px-1.5 py-0.5 rounded-lg hover:bg-zinc-800/60 transition-all tracking-tight"
                  title="Toca para ingresar el BPM numérico o usa la barra deslizante abajo"
                >
                  {currentBpm} <span className="text-[11px] font-medium text-zinc-400">BPM</span>
                </button>
              )}

              {onChangeBpm && beat && (
                <button
                  type="button"
                  onClick={() => onChangeBpm(Math.min(300, currentBpm + 1))}
                  className="w-7 h-7 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-amber-400 font-bold text-sm flex items-center justify-center transition-colors cursor-pointer select-none active:scale-95 shadow-sm"
                  title="Aumentar 1 BPM"
                >
                  +
                </button>
              )}
            </div>

            {/* Quick 1x / 2x Double-time Toggle */}
            {onChangeBpm && beat && (
              <div className="flex items-center gap-1 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    if (isDoubleTime) {
                      onChangeBpm(Math.max(40, halfTimeBpm));
                    }
                  }}
                  className={`text-[9px] px-2 py-0.5 rounded font-mono font-bold transition-all cursor-pointer ${
                    !isDoubleTime
                      ? 'bg-amber-500 text-black shadow-sm font-extrabold'
                      : 'bg-zinc-800 text-zinc-400 hover:text-white'
                  }`}
                  title={`Modo 1x tiempo base (${halfTimeBpm} BPM)`}
                >
                  1x ({halfTimeBpm})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!isDoubleTime) {
                      onChangeBpm(Math.min(300, doubleTimeBpm));
                    }
                  }}
                  className={`text-[9px] px-2 py-0.5 rounded font-mono font-bold transition-all cursor-pointer ${
                    isDoubleTime
                      ? 'bg-amber-500 text-black shadow-sm font-extrabold'
                      : 'bg-zinc-800 text-zinc-400 hover:text-white'
                  }`}
                  title={`Modo x2 tiempo doble (${doubleTimeBpm} BPM)`}
                >
                  2x ({doubleTimeBpm})
                </button>
              </div>
            )}
          </div>

          {/* RIGHT: AFINACIÓN */}
          <div className="flex flex-col items-center justify-center px-1 space-y-1.5">
            <span className="text-[10px] font-mono text-zinc-400 font-bold tracking-wider uppercase">
              {t.player.tuning}
            </span>

            {/* Note & Scale Mode Selector (Encuadrado proporcional sin desborde) */}
            {onChangeTonality ? (
              <div className="flex flex-col items-center w-full max-w-[170px] space-y-1">
                <div className="flex items-center gap-1.5 w-full justify-center">
                  {/* Root Note Selector */}
                  <select
                    value={keyInfo.rootKey}
                    onChange={(e) => {
                      const newRoot = e.target.value as MusicalKey;
                      onChangeTonality(newRoot, keyInfo.scaleMode);
                    }}
                    className="w-14 bg-zinc-800 text-amber-300 font-extrabold font-mono text-xs px-1.5 py-1 rounded-lg border border-zinc-700 focus:outline-none focus:border-amber-400 cursor-pointer text-center shrink-0 shadow-sm"
                    title="Fundamental"
                  >
                    {NOTE_NAMES.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>

                  {/* Scale Mode (5 Escalas Conectadas) */}
                  <select
                    value={keyInfo.scaleMode}
                    onChange={(e) => {
                      const newMode = e.target.value as ScaleMode;
                      onChangeTonality(keyInfo.rootKey, newMode);
                    }}
                    className="flex-1 min-w-0 bg-zinc-800 text-zinc-200 font-bold font-mono text-xs px-2 py-1 rounded-lg border border-zinc-700 focus:outline-none focus:border-amber-400 cursor-pointer truncate shadow-sm"
                    title="Scale"
                  >
                    {MAIN_SCALES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.shortName}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Subtitle with relative key */}
                <span className="text-[9px] font-mono text-zinc-400 tracking-tight truncate">
                  {t.player.relative}: <strong className="text-amber-400">{getRelativeKey(keyInfo.rootKey, keyInfo.scaleMode).relativeRoot}</strong>
                </span>
              </div>
            ) : (
              <span className="text-zinc-100 font-bold text-xs">{keyInfo.tonalityName}</span>
            )}

            {/* Auto-detect button (subtle) */}
            {onDetectKeyAndBpm && beat && (
              <button
                type="button"
                onClick={onDetectKeyAndBpm}
                disabled={isAnalyzingBeat || isRecording}
                className="text-[9px] font-mono text-zinc-500 hover:text-amber-400 flex items-center gap-1 transition-colors cursor-pointer"
                title="DSP Analyzer"
              >
                <Sparkles className={`w-2.5 h-2.5 ${isAnalyzingBeat ? 'animate-spin text-amber-400' : ''}`} />
                <span>{isAnalyzingBeat ? t.player.analyzing : t.player.autoDetect}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 4. Scrubber & Progress Bar (Suave, Deslizable y Fácil de Manipular) */}
      <div className="w-full px-2 mt-1">
        <div
          ref={progressBarRef}
          onMouseDown={(e) => {
            e.preventDefault();
            startScrubbing(e.clientX);
          }}
          onTouchStart={(e) => {
            startScrubbing(e.touches[0].clientX);
          }}
          className="relative w-full h-8 flex items-center cursor-pointer group select-none touch-none"
        >
          {/* Background Track */}
          <div className="w-full h-2 bg-black/30 rounded-full overflow-hidden relative shadow-inner">
            {/* Loop Region highlight */}
            {loopSettings.enabled && duration > 0 && (
              <div
                className="absolute top-0 bottom-0 bg-black/40 border-x border-black"
                style={{
                  left: `${(loopSettings.startSec / duration) * 100}%`,
                  width: `${((loopSettings.endSec - loopSettings.startSec) / duration) * 100}%`,
                }}
              />
            )}

            {/* Progress Fill */}
            <div
              className="h-full bg-zinc-950 rounded-full transition-all duration-75 relative shadow"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          {/* Scrubber Thumb (Deslizable suavemente) */}
          <div
            className={`absolute top-1/2 -translate-y-1/2 w-4.5 h-4.5 rounded-full shadow-md border-2 border-white pointer-events-none transition-transform duration-75 ${
              isScrubbingProgress
                ? 'scale-125 bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.8)]'
                : 'bg-zinc-950 group-hover:scale-125'
            }`}
            style={{ left: `calc(${progressPercent}% - 9px)` }}
          />
        </div>

        {/* Timestamps */}
        <div className="flex items-center justify-between text-[11px] font-mono font-bold text-zinc-950 px-0.5">
          {isRecording ? (
            <span className="flex items-center gap-1.5 text-red-600 font-extrabold font-mono animate-pulse">
              <span className="w-1.5 h-1.5 rounded-full bg-red-600 animate-ping" />
              🔴 REC {formatTime(displayTime)}
            </span>
          ) : (
            <span>{formatTime(displayTime)}</span>
          )}
          <span>{formatTime(duration)}</span>
        </div>
      </div>

      {/* 5. Main Transport Player Controls: UNIFIED DECK (1 Play, 1 Rec) - Perfectly Centered */}
      <div className="w-full flex flex-col items-center px-1 mt-1.5">
        <div className="w-full flex items-center justify-between gap-1 sm:gap-2">
          {/* Left tools: Monitoring & Bluetooth Sync (2 buttons) */}
          <div className="flex items-center justify-start gap-1 sm:gap-2 w-1/3">
            {/* Live Headphone Monitoring (BandLab style feedback) */}
            {onToggleMonitoring && (
              <button
                type="button"
                onClick={onToggleMonitoring}
                className={`flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-full transition-all cursor-pointer active:scale-90 ${
                  monitoringEnabled
                    ? 'bg-purple-600 text-white border border-purple-400 shadow-[0_0_12px_rgba(168,85,247,0.5)]'
                    : 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800'
                }`}
                title={
                  monitoringEnabled
                    ? t.player.monitoringActive
                    : t.player.monitoringInactive
                }
              >
                <Headphones className="w-4 h-4" />
              </button>
            )}

            {/* Bluetooth Latency Compensation */}
            {onToggleBluetoothSync && (
              <button
                type="button"
                onClick={onToggleBluetoothSync}
                disabled={isRecording}
                className={`flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-full transition-all cursor-pointer active:scale-90 ${
                  bluetoothSyncEnabled
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 shadow-sm'
                    : 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800'
                }`}
                title={
                  bluetoothSyncEnabled
                    ? `${t.player.btSyncActive} (-${bluetoothOffsetMs}ms)`
                    : t.player.btSyncInactive
                }
              >
                <Radio className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Center: THE TWO UNIFIED BUTTONS: 1 PLAY & 1 REC (100% DEAD CENTERED) */}
          <div className="flex items-center justify-center gap-2 sm:gap-3 shrink-0">
            {/* 1. PLAY / PAUSE BUTTON */}
            <button
              type="button"
              onClick={onPlayPause}
              className={`h-12 w-12 sm:h-14 sm:w-14 rounded-full flex items-center justify-center transition-all cursor-pointer shadow-lg active:scale-90 ${
                isPlaying
                  ? 'bg-amber-400 text-zinc-950 shadow-amber-400/20'
                  : 'bg-white text-zinc-950 hover:bg-amber-300 shadow-[0_4px_20px_rgba(255,255,255,0.18)]'
              }`}
              title={isPlaying ? t.player.pause : t.player.play}
            >
              {isPlaying ? (
                <Pause className="w-5 h-5 sm:w-6 sm:h-6 fill-current" />
              ) : (
                <Play className="w-5 h-5 sm:w-6 sm:h-6 fill-current ml-0.5" />
              )}
            </button>

            {/* 2. REC / STOP BUTTON (With Arm/Disarm Hi-Fi Toggle) */}
            {onStartRecord && (
              isRecording ? (
                <button
                  type="button"
                  onClick={onStopRecord}
                  className="h-12 sm:h-14 px-3 sm:px-4 rounded-full flex items-center justify-center gap-1.5 bg-red-600 hover:bg-red-500 text-white font-mono text-xs font-extrabold shadow-[0_0_20px_rgba(239,68,68,0.6)] border border-red-300 animate-pulse active:scale-95 transition-all cursor-pointer select-none"
                  title={t.player.stop}
                >
                  <Square className="w-4 h-4 fill-current shrink-0" />
                  <span className="truncate">{t.player.stop} ({formatElapsed(elapsedSec)})</span>
                </button>
              ) : (
                <div className="relative flex items-center">
                  <button
                    type="button"
                    onClick={() => {
                      if (!isRecArmed) {
                        onToggleRecArmed?.();
                      } else {
                        if (selectedTrack) onStartRecord(selectedTrack.id);
                      }
                    }}
                    className={`h-12 w-12 sm:h-14 sm:w-14 rounded-full flex items-center justify-center transition-all cursor-pointer active:scale-90 ${
                      isRecArmed
                        ? 'bg-red-600 hover:bg-red-500 text-white shadow-[0_4px_20px_rgba(239,68,68,0.35)] border border-red-400/50'
                        : 'bg-zinc-900 border border-zinc-700 text-zinc-400 hover:border-amber-400/50 hover:text-white'
                    }`}
                    title={
                      isRecArmed
                        ? `${t.player.rec}: ${selectedTrack?.name || 'Vocal'}`
                        : t.player.rec
                    }
                  >
                    {isRecArmed ? (
                      <span className="w-4 h-4 sm:w-5 sm:h-5 rounded-full bg-white shadow-inner" />
                    ) : (
                      <MicOff className="w-5 h-5 text-zinc-400" />
                    )}
                  </button>
                </div>
              )
            )}
          </div>

          {/* Right tools: Phone Mic & Count-In (2 buttons) */}
          <div className="flex items-center justify-end gap-1 sm:gap-2 w-1/3">
            {/* Phone Microphone Preference Toggle */}
            {onTogglePhoneMic && (
              <button
                type="button"
                onClick={onTogglePhoneMic}
                disabled={isRecording}
                className={`flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-full transition-all cursor-pointer active:scale-90 ${
                  preferPhoneMic
                    ? 'bg-purple-600 text-white border border-purple-400 shadow-[0_0_12px_rgba(168,85,247,0.5)]'
                    : 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800'
                }`}
                title={
                  preferPhoneMic
                    ? t.player.phoneMicActive
                    : t.player.phoneMicInactive
                }
              >
                <Smartphone className="w-4 h-4" />
              </button>
            )}

            {/* Count-In Toggle (1-Bar Timer) */}
            {onToggleCountIn && (
              <button
                type="button"
                onClick={onToggleCountIn}
                className={`flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-full transition-all cursor-pointer active:scale-90 ${
                  countInEnabled
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-sm'
                    : 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800'
                }`}
                title={countInEnabled ? t.player.countInActive : t.player.countInInactive}
              >
                <Timer className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Audio Interface & Input Strip:
            - On Desktop (Mac/PC): always shown for pro interface control (Apollo, Scarlett, etc.).
            - On Mobile: hidden by default to keep phones ultra-simple & lightweight;
              appears automatically ONLY if an external USB/Lightning interface is plugged in
              OR if OS/call/Bluetooth interrupted audio and needs 1-tap recovery. */}
        {(() => {
          const isInterrupted = Boolean(audioHealth?.interruptionReason || audioHealth?.state === 'interrupted');
          const showStrip = (!isMobileDevice || hasExternalInterface || isInterrupted)
            && Boolean(onOpenAudioSettings || onCycleInputChannelMode || onToggleInputPreview || isInterrupted);
          if (!showStrip) return null;
          return (
          <div className="w-full max-w-[320px] mt-2 flex items-center justify-between gap-1.5 rounded-full bg-zinc-950/75 border border-black/30 px-2 py-1 text-[10px] font-mono text-zinc-200">
            {isInterrupted ? (
              <button
                type="button"
                onClick={onRecoverAudio}
                className="flex items-center gap-1.5 min-w-0 flex-1 text-left text-amber-300 hover:text-amber-200 transition-colors cursor-pointer"
                title={isEn ? 'Audio interrupted by OS/call/Bluetooth — tap to resume' : 'Audio interrumpido por llamada/Bluetooth — toca para reanudar'}
              >
                <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping shrink-0" />
                <span className="truncate font-bold">
                  {audioHealth?.interruptionReason === 'device_disconnected'
                    ? (isEn ? 'Mic disconnected · Tap' : 'Mic desconectado · Reanudar')
                    : (isEn ? 'Audio paused · Tap to resume' : 'Audio pausado · Reanudar')}
                </span>
              </button>
            ) : (
              onOpenAudioSettings && (
                <button
                  type="button"
                  onClick={onOpenAudioSettings}
                  className="flex items-center gap-1.5 min-w-0 flex-1 text-left hover:text-amber-300 transition-colors cursor-pointer"
                  title={isEn ? 'Select audio interface & hardware settings' : 'Seleccionar placa de audio y ajustes de hardware'}
                >
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${audioHealth?.state === 'running' ? 'bg-emerald-400' : 'bg-zinc-500'}`} />
                  <SlidersHorizontal className="w-3 h-3 text-amber-400 shrink-0" />
                  <span className="truncate">{activeInputLabel || (isEn ? 'Audio Interface' : 'Interfaz de Audio')}</span>
                  {audioHealth && (
                    <span className="text-[9px] text-zinc-400 shrink-0">
                      {(audioHealth.sampleRate / 1000).toFixed(audioHealth.sampleRate % 1000 === 0 ? 0 : 1)}k{bluetoothDetected ? '·BT' : ''}
                    </span>
                  )}
                </button>
              )
            )}
            {!isInterrupted && (
            <div className="flex items-center gap-1 shrink-0">
              {onCycleInputChannelMode && (
                <button
                  type="button"
                  disabled={isRecording}
                  onClick={onCycleInputChannelMode}
                  className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold transition-all cursor-pointer disabled:opacity-45 ${
                    inputChannelMode === 'stereo'
                      ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/50'
                      : inputChannelMode === 'ch2'
                      ? 'bg-amber-500/25 text-amber-200 border border-amber-400/50'
                      : 'bg-zinc-800 text-zinc-200 border border-zinc-700'
                  }`}
                  title={isEn ? 'Input channel: CH1 (Mono) / CH2 (Mono) / Stereo' : 'Canal de entrada: CH1 (Mono) / CH2 (Mono) / Estéreo'}
                >
                  {channelLabel}
                </button>
              )}
              {onToggleInputPreview && (
                <button
                  type="button"
                  disabled={isRecording}
                  onClick={onToggleInputPreview}
                  className={`p-1 rounded-full transition-all cursor-pointer disabled:opacity-45 ${
                    inputPreviewActive
                      ? 'bg-emerald-500 text-black'
                      : 'bg-zinc-800 text-zinc-300 hover:text-white'
                  }`}
                  title={
                    isEn
                      ? (inputPreviewActive ? 'Stop input level meter' : 'Test input level (Peak/RMS)')
                      : (inputPreviewActive ? 'Detener medidor de entrada' : 'Probar nivel de entrada (Peak/RMS)')
                  }
                >
                  <Activity className="w-3 h-3" />
                </button>
              )}
            </div>
            )}
          </div>
          );
        })()}

        {/* Dynamic Peak + RMS Mic Level Meter when recording or testing input */}
        {(isRecording || inputPreviewActive) && (
          <div className="w-full max-w-[310px] mt-1.5 flex flex-col items-center gap-0.5 animate-in fade-in duration-200">
            <div className="relative w-full h-1.5 rounded-full overflow-hidden bg-zinc-950 border border-zinc-800">
              <div
                className={`absolute inset-y-0 left-0 transition-all duration-75 ${
                  isSaturated
                    ? 'bg-red-500 shadow-[0_0_8px_rgba(239,68,68,1)]'
                    : 'bg-gradient-to-r from-emerald-500 via-amber-400 to-red-500'
                }`}
                style={{ width: `${Math.min(100, Math.max(2, micLevel * 100))}%` }}
              />
              <div
                className="absolute inset-y-0 left-0 bg-white/35 transition-all duration-75"
                style={{ width: `${Math.min(100, Math.max(0, rmsLevel * 100))}%` }}
              />
            </div>
            <div className="w-full flex items-center justify-between text-[9px] font-mono text-zinc-950/90 font-bold px-0.5">
              <span>{channelLabel} · {peakDb <= -90 ? '-∞ dB' : `${Math.round(peakDb)} dBFS`}</span>
              {isSaturated ? (
                <span className="text-red-900 bg-red-300/90 px-1.5 rounded flex items-center gap-0.5 animate-pulse">
                  <AlertTriangle className="w-2.5 h-2.5" />
                  CLIP
                </span>
              ) : (
                <span>{isRecording ? 'REC' : 'TEST'}</span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 6. Beat Volume Slider */}
      <div className="w-full flex items-center gap-2 px-3 mt-3 pt-2 border-t border-black/20">
        <Volume2 className="w-3.5 h-3.5 text-zinc-950 shrink-0" />
        <input
          type="range"
          min="0"
          max="1.5"
          step="0.02"
          value={beatVolume}
          onChange={(e) => onChangeBeatVolume(parseFloat(e.target.value))}
          className="w-full accent-zinc-950 cursor-pointer h-1.5 bg-black/25 rounded-lg appearance-none"
          title={t.player.beatVolume}
        />
        <span className="text-[10px] font-mono text-zinc-950 font-bold w-8 text-right tabular-nums">
          {Math.round(beatVolume * 100)}%
        </span>
      </div>
    </div>
  );
};
