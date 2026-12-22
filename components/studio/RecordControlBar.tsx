import React, { useEffect, useState, useRef } from 'react';
import { Square, Timer, AlertTriangle, Headphones, Radio, Smartphone, Undo2, Redo2, SlidersHorizontal, Activity } from 'lucide-react';
import { VocalTrack, VocalTrackId } from '@/lib/studio/types/audio';
import { useStudioI18n } from '@/lib/studio/i18n';
import type { AudioInputMeter, InputChannelMode } from '@/lib/studio/audio/audioDevices';

interface RecordControlBarProps {
  selectedTrack: VocalTrack;
  isRecording: boolean;
  recordingTrackId: VocalTrackId | null;
  countInEnabled: boolean;
  onToggleCountIn: () => void;
  bluetoothSyncEnabled?: boolean;
  bluetoothOffsetMs?: number;
  onToggleBluetoothSync?: () => void;
  monitoringEnabled?: boolean;
  onToggleMonitoring?: () => void;
  preferPhoneMic?: boolean;
  onTogglePhoneMic?: () => void;
  inputChannelMode?: InputChannelMode;
  onCycleInputChannelMode?: () => void;
  inputPreviewActive?: boolean;
  onToggleInputPreview?: () => void;
  getInputMeter?: () => AudioInputMeter;
  onOpenAudioSettings?: () => void;
  onStartRecord: (trackId: VocalTrackId) => void;
  onStopRecord: () => void;
  onGenerateTestTake?: (trackId: VocalTrackId) => void;
  getMicLevel?: () => number;
  getMicStatus?: () => { level: number; isSaturated: boolean; gainReductionDb: number };
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  tracks?: VocalTrack[];
  onSelectTrack?: (trackId: VocalTrackId) => void;
  undoCount?: number;
  redoCount?: number;
}

export const RecordControlBar: React.FC<RecordControlBarProps> = ({
  selectedTrack,
  isRecording,
  recordingTrackId: _recordingTrackId,
  countInEnabled,
  onToggleCountIn,
  bluetoothSyncEnabled = false,
  bluetoothOffsetMs = 185,
  onToggleBluetoothSync,
  monitoringEnabled = false,
  onToggleMonitoring,
  preferPhoneMic = false,
  onTogglePhoneMic,
  inputChannelMode = 'ch1',
  onCycleInputChannelMode,
  inputPreviewActive = false,
  onToggleInputPreview,
  getInputMeter,
  onOpenAudioSettings,
  onStartRecord,
  onStopRecord,
  getMicLevel,
  getMicStatus,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  tracks,
  onSelectTrack,
}) => {
  const { t, locale } = useStudioI18n();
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
    let interval: ReturnType<typeof setInterval> | null = null;
    let animId: number | null = null;
    const meterActive = isRecording || inputPreviewActive;

    if (meterActive) {
      const start = Date.now();
      if (isRecording) {
        interval = setInterval(() => {
          setElapsedSec(Math.floor((Date.now() - start) / 1000));
        }, 200);
      }

      let lastMeterUpdate = 0;
      const trackStatus = (ts: number) => {
        if (ts - lastMeterUpdate >= 33) {
          lastMeterUpdate = ts;
          if (getInputMeterRef.current) {
            const meter = getInputMeterRef.current();
            setMicLevel(meter.peak);
            setRmsLevel(meter.rms);
            setPeakDb(meter.peakDb);
            setIsSaturated(meter.clipping);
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
    } else {
      const resetTimer = setTimeout(() => {
        setElapsedSec(0);
        setMicLevel(0);
        setRmsLevel(0);
        setPeakDb(-100);
        setIsSaturated(false);
      }, 0);
      return () => clearTimeout(resetTimer);
    }

    return () => {
      if (interval) clearInterval(interval);
      if (animId) cancelAnimationFrame(animId);
    };
  }, [isRecording, inputPreviewActive]);

  const channelLabel = inputChannelMode === 'ch2' ? 'CH2' : inputChannelMode === 'stereo' ? 'ST' : 'CH1';

  const formatElapsed = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const s = sec % 60;
    return `${mins}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="w-full max-w-md mx-auto px-2 my-1">
      <div
        className={`p-2 rounded-xl border shadow-lg backdrop-blur-md transition-colors ${
          isSaturated && isRecording
            ? 'bg-red-950/40 border-red-500/60 shadow-red-500/20'
            : 'bg-gradient-to-b from-[#16141c]/95 to-[#0c0b0f]/95 border-zinc-800'
        }`}
      >
        {/* Row 1: Track Selector Pills & Tools (Single compact line) */}
        <div className="flex items-center justify-between gap-1 mb-1.5 px-0.5">
          {/* Track selector pills */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5">
            {tracks &&
              onSelectTrack &&
              tracks.map((t) => {
                const isSelected = t.id === selectedTrack.id;
                const isRecThis = isRecording && _recordingTrackId === t.id;
                const hasClips = Boolean(t.buffer || (t.clips && t.clips.length > 0));
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onSelectTrack(t.id)}
                    className={`flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-bold transition-all shrink-0 cursor-pointer active:scale-95 ${
                      isRecThis
                        ? 'bg-red-500 text-white animate-pulse shadow-sm shadow-red-500/40'
                        : isSelected
                        ? 'bg-[#a855f7] text-white shadow-sm font-extrabold'
                        : 'bg-zinc-800/90 text-zinc-400 hover:text-white border border-zinc-750'
                    }`}
                    title={`Pista ${t.name}`}
                  >
                    {isRecThis ? (
                      <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping shrink-0" />
                    ) : hasClips ? (
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                    ) : null}
                    <span>{t.name}</span>
                  </button>
                );
              })}
          </div>

          {/* Compact utility controls: Channel, Input Meter, Monitoring, BT Sync, Count-in, Audio HW, Undo, Redo */}
          <div className="flex items-center gap-0.5 shrink-0">
            {onCycleInputChannelMode && (
              <button
                type="button"
                onClick={onCycleInputChannelMode}
                disabled={isRecording}
                className={`hidden sm:inline-flex px-1.5 py-0.5 rounded-md text-[9px] font-mono font-bold transition-all cursor-pointer disabled:opacity-45 ${
                  inputChannelMode === 'stereo'
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    : inputChannelMode === 'ch2'
                    ? 'bg-[#a855f7]/20 text-[#c084fc] border border-[#a855f7]/40'
                    : 'bg-zinc-800/80 text-zinc-300 border border-zinc-700/80 hover:text-white'
                }`}
                title={
                  locale === 'en'
                    ? `Input channel: ${channelLabel} (click to switch CH1 / CH2 / Stereo)`
                    : `Canal de entrada: ${channelLabel} (toca para cambiar CH1 / CH2 / Estéreo)`
                }
              >
                {channelLabel}
              </button>
            )}

            {onToggleInputPreview && (
              <button
                type="button"
                onClick={onToggleInputPreview}
                disabled={isRecording}
                className={`hidden sm:inline-flex p-1 rounded-md text-[10px] font-mono font-bold transition-all cursor-pointer disabled:opacity-45 ${
                  inputPreviewActive
                    ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/50'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
                title={
                  locale === 'en'
                    ? (inputPreviewActive ? 'Input level meter ON (click to disarm)' : 'Arm input meter before recording')
                    : (inputPreviewActive ? 'Medidor de entrada ACTIVO (toca para desactivar)' : 'Probar nivel de entrada (Peak/RMS) antes de grabar')
                }
              >
                <Activity className="w-3.5 h-3.5" />
              </button>
            )}

            {onToggleMonitoring && (
              <button
                type="button"
                onClick={onToggleMonitoring}
                className={`p-1 rounded-md text-[10px] font-mono font-bold transition-all cursor-pointer ${
                  monitoringEnabled
                    ? 'bg-purple-600 text-white border border-purple-400 shadow-sm shadow-purple-500/40'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
                title={
                  monitoringEnabled
                    ? t.player.monitoringActive
                    : t.player.monitoringInactive
                }
              >
                <Headphones className="w-3.5 h-3.5" />
              </button>
            )}

            {onToggleBluetoothSync && (
              <button
                type="button"
                onClick={onToggleBluetoothSync}
                className={`p-1 rounded-md text-[10px] font-mono font-bold transition-all cursor-pointer ${
                  bluetoothSyncEnabled
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
                title={
                  bluetoothSyncEnabled
                    ? `${t.player.btSyncActive} (-${bluetoothOffsetMs}ms)`
                    : t.player.btSyncInactive
                }
              >
                <Radio className="w-3.5 h-3.5" />
              </button>
            )}

            {onTogglePhoneMic && (
              <button
                type="button"
                onClick={onTogglePhoneMic}
                disabled={isRecording}
                className={`hidden sm:inline-flex p-1 rounded-md text-[10px] font-mono font-bold transition-all cursor-pointer ${
                  preferPhoneMic
                    ? 'bg-purple-600 text-white border border-purple-400 shadow-sm shadow-purple-500/40'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
                title={
                  preferPhoneMic
                    ? t.player.phoneMicActive
                    : t.player.phoneMicInactive
                }
              >
                <Smartphone className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={onToggleCountIn}
              className={`p-1 rounded-md text-[10px] font-mono transition-all cursor-pointer ${
                countInEnabled
                  ? 'text-[#c084fc] bg-[#a855f7]/15 border border-[#a855f7]/30'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
              title={countInEnabled ? t.player.countInActive : t.player.countInInactive}
            >
              <Timer className="w-3.5 h-3.5" />
            </button>

            {onOpenAudioSettings && (
              <button
                type="button"
                onClick={onOpenAudioSettings}
                className="p-1 rounded-md text-zinc-500 hover:text-[#c084fc] transition-all cursor-pointer"
                title={locale === 'en' ? 'Audio Interface & Hardware Settings' : 'Interfaz de Audio y Hardware'}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </button>
            )}

            {(onUndo || onRedo) && (
              <>
                <button
                  type="button"
                  onClick={onUndo}
                  disabled={!canUndo}
                  className={`p-1 rounded-md transition-all ${
                    canUndo
                      ? 'text-[#c084fc] hover:text-purple-200 cursor-pointer'
                      : 'text-zinc-650 opacity-30 cursor-not-allowed'
                  }`}
                  title={t.topBar.undo}
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onRedo}
                  disabled={!canRedo}
                  className={`p-1 rounded-md transition-all ${
                    canRedo
                      ? 'text-[#c084fc] hover:text-purple-200 cursor-pointer'
                      : 'text-zinc-650 opacity-30 cursor-not-allowed'
                  }`}
                  title={t.topBar.redo}
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Row 2: The Primary Recording Action Button (Compact, centered, not spanning corner to corner) */}
        <div className="flex flex-col items-center justify-center pt-0.5">
          {isRecording ? (
            <div className="flex flex-col items-center gap-1 w-full max-w-[280px]">
              <button
                type="button"
                onClick={onStopRecord}
                className="px-5 py-2 rounded-full bg-red-600 hover:bg-red-500 text-white font-mono text-xs font-bold flex items-center justify-center gap-2 shadow-[0_0_16px_rgba(239,68,68,0.5)] active:scale-95 transition-all animate-pulse cursor-pointer border border-red-400/50"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>{t.player.stop} ({formatElapsed(elapsedSec)}) · {selectedTrack.name.toUpperCase()}</span>
              </button>

              {/* Real-time Peak + RMS audio level meter */}
              <div className="w-full space-y-0.5">
                <div className="relative w-full h-1.5 rounded-full overflow-hidden bg-zinc-950 border border-zinc-800/80">
                  <div
                    className={`absolute inset-y-0 left-0 transition-all duration-75 ${
                      isSaturated
                        ? 'bg-red-500 shadow-[0_0_8px_rgba(239,68,68,1)]'
                        : 'bg-gradient-to-r from-emerald-500 via-amber-400 to-red-500'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(2, micLevel * 100))}%` }}
                  />
                  <div
                    className="absolute inset-y-0 left-0 bg-white/30 transition-all duration-75"
                    style={{ width: `${Math.min(100, Math.max(0, rmsLevel * 100))}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[9px] font-mono text-zinc-400">
                  <span>{channelLabel} · {peakDb <= -90 ? '-∞ dB' : `${Math.round(peakDb)} dBFS`}</span>
                  {isSaturated && (
                    <span className="text-red-400 font-bold animate-pulse flex items-center gap-0.5">
                      <AlertTriangle className="w-2.5 h-2.5" />
                      CLIP
                    </span>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1.5 w-full max-w-[280px]">
              <button
                type="button"
                onClick={() => onStartRecord(selectedTrack.id)}
                className="px-5 py-2 rounded-full font-mono text-xs font-bold inline-flex items-center justify-center gap-2 active:scale-95 transition-all shadow-md bg-red-600 hover:bg-red-500 text-white shadow-red-600/30 cursor-pointer border border-red-500/40"
                title="Punch-in REC"
              >
                <span className="w-2 h-2 rounded-full bg-white shadow-inner animate-pulse" />
                <span>{t.player.rec} · {selectedTrack.name.toUpperCase()}</span>
              </button>

              {inputPreviewActive && (
                <div className="w-full space-y-0.5">
                  <div className="relative w-full h-1.5 rounded-full overflow-hidden bg-zinc-950 border border-zinc-800/80">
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
                  <div className="flex items-center justify-between text-[9px] font-mono text-zinc-400">
                    <span>IN {channelLabel} · {peakDb <= -90 ? '-∞ dB' : `${Math.round(peakDb)} dBFS`}</span>
                    <span className={isSaturated ? 'text-red-400 font-bold' : 'text-emerald-400'}>
                      {isSaturated ? 'CLIP' : 'OK'}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
