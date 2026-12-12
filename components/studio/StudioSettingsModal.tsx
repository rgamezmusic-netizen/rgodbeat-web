"use client";

import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { Activity, Check, CheckCircle2, Globe, HardDrive, Headphones, Leaf, Loader2, Mic, RefreshCw, Settings2, SlidersHorizontal, Sparkles, Trash2, Volume2, X } from 'lucide-react';
import { useModalFocus } from '@/hooks/useModalFocus';
import { clearStudioUICache } from '@/lib/browser/studio-settings';
import { useStudioI18n } from '@/lib/studio/i18n';
import {
  supportsOutputDeviceSelection,
  type AudioDeviceInfo,
  type AudioHardwareConfig,
  type AudioInputMeter,
  type InputChannelMode,
  type LatencyCalibrationResult,
} from '@/lib/studio/audio/audioDevices';

interface HardwareLatencyTelemetry {
  sampleRate: number;
  baseLatencyMs: number;
  outputLatencyMs: number;
  estimatedRoundTripMs: number;
  manualOffsetMs: number;
  effectiveOffsetMs: number;
}

interface Props {
  lightVisuals: boolean;
  onChangeLightVisuals: (enabled: boolean) => boolean;
  busyReason: string | null;
  returnFocusRef?: RefObject<HTMLElement | null>;
  onClose: () => void;
  audioHardwareConfig?: AudioHardwareConfig;
  audioInputDevices?: AudioDeviceInfo[];
  audioOutputDevices?: AudioDeviceInfo[];
  hasAudioDeviceLabels?: boolean;
  onRefreshAudioDevices?: (requestPermission?: boolean) => Promise<void>;
  onUpdateAudioHardware?: (patch: Partial<AudioHardwareConfig>) => void;
  monitoringEnabled?: boolean;
  onToggleMonitoring?: () => void;
  inputPreviewActive?: boolean;
  onToggleInputPreview?: () => void;
  getInputMeter?: () => AudioInputMeter;
  latencyTelemetry?: HardwareLatencyTelemetry | null;
  onCalibrateLatency?: () => Promise<LatencyCalibrationResult>;
  isMobileDevice?: boolean;
  deviceLabel?: string;
  hasExternalInterface?: boolean;
  isRecording?: boolean;
}

export function StudioSettingsModal({
  lightVisuals,
  onChangeLightVisuals,
  busyReason,
  returnFocusRef,
  onClose,
  audioHardwareConfig,
  audioInputDevices = [],
  audioOutputDevices = [],
  hasAudioDeviceLabels = false,
  onRefreshAudioDevices,
  onUpdateAudioHardware,
  monitoringEnabled = false,
  onToggleMonitoring,
  inputPreviewActive = false,
  onToggleInputPreview,
  getInputMeter,
  latencyTelemetry,
  onCalibrateLatency,
  isMobileDevice = false,
  deviceLabel,
  hasExternalInterface = false,
  isRecording = false,
}: Props) {
  const { locale, setLocale, t } = useStudioI18n();
  const isEn = locale === 'en';
  const dialog = useRef<HTMLElement>(null);
  const modeId = useId();
  const langId = useId();
  const [clearing, setClearing] = useState(false);
  const [refreshingDevices, setRefreshingDevices] = useState(false);
  const [calibrating, setCalibrating] = useState(false);
  const [calibrationNotice, setCalibrationNotice] = useState<{ text: string; ok: boolean } | null>(null);
  const [meter, setMeter] = useState<AudioInputMeter>({ peak: 0, rms: 0, peakDb: -100, rmsDb: -100, clipping: false });
  const canSelectOutput = supportsOutputDeviceSelection();
  const clearingRef = useRef(false);
  const mountedRef = useRef(false);
  const [cacheNotice, setCacheNotice] = useState('');
  const [cacheError, setCacheError] = useState(false);
  const [preferenceNotice, setPreferenceNotice] = useState(isEn ? 'Applied immediately.' : 'Se aplican al instante.');
  const [preferenceSaved, setPreferenceSaved] = useState<boolean | null>(null);
  useModalFocus(true, dialog, onClose, returnFocusRef);

  const getInputMeterRef = useRef(getInputMeter);
  useEffect(() => {
    getInputMeterRef.current = getInputMeter;
  }, [getInputMeter]);

  useEffect(() => {
    if (!inputPreviewActive && !isRecording) return;
    let rafId = 0;
    let lastTs = 0;
    const loop = (ts: number) => {
      if (ts - lastTs >= 33 && getInputMeterRef.current) {
        lastTs = ts;
        setMeter(getInputMeterRef.current());
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [inputPreviewActive, isRecording]);

  const handleRefreshDevices = async (requestPermission = false) => {
    if (!onRefreshAudioDevices || refreshingDevices) return;
    setRefreshingDevices(true);
    try {
      await onRefreshAudioDevices(requestPermission);
    } finally {
      if (mountedRef.current) setRefreshingDevices(false);
    }
  };

  const handleCalibrateLatency = async () => {
    if (!onCalibrateLatency || calibrating || isRecording) return;
    setCalibrating(true);
    setCalibrationNotice(null);
    try {
      const res = await onCalibrateLatency();
      if (!mountedRef.current) return;
      if (res.ok) {
        setCalibrationNotice({
          ok: true,
          text: isEn
            ? `Calibrated: ${res.recommendedOffsetMs} ms (${res.pulsesDetected}/3 pulses detected)`
            : `Calibrado: ${res.recommendedOffsetMs} ms (${res.pulsesDetected}/3 pulsos detectados)`,
        });
      } else if (res.reason === 'permission_denied') {
        setCalibrationNotice({
          ok: false,
          text: isEn ? 'Microphone permission required to calibrate.' : 'Permite acceso al micrófono para calibrar.',
        });
      } else {
        setCalibrationNotice({
          ok: false,
          text: isEn
            ? 'Could not hear test pulse. Hold one earbud near the mic or raise volume and retry.'
            : 'No se escuchó el pulso. Acerca un audífono al micrófono o sube el volumen y reintenta.',
        });
      }
    } finally {
      if (mountedRef.current) setCalibrating(false);
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      mountedRef.current = false;
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  const changeMode = (enabled: boolean) => {
    const saved = onChangeLightVisuals(enabled);
    setPreferenceSaved(saved);
    setPreferenceNotice(saved ? 'Cambios guardados en este dispositivo.' : 'Solo en esta ventana: el navegador no permite guardar el ajuste.');
  };

  const clearCache = async () => {
    if (busyReason || clearingRef.current) return;
    clearingRef.current = true;
    setClearing(true);
    setCacheNotice('');
    setCacheError(false);
    try {
      const result = await clearStudioUICache();
      if (!mountedRef.current) return;
      setCacheNotice(!result.supported ? 'Este navegador no permite limpiar esta caché.'
        : result.cleared ? 'Caché limpiada. Tus proyectos y grabaciones se conservan.'
        : 'Todo listo: la caché ya estaba vacía.');
    } catch {
      if (!mountedRef.current) return;
      setCacheError(true);
      setCacheNotice('No se pudo completar la limpieza. Inténtalo de nuevo.');
    } finally {
      clearingRef.current = false;
      if (mountedRef.current) setClearing(false);
    }
  };

  return <div className="fixed inset-0 z-[210] flex items-end justify-center bg-black/80 sm:items-center sm:p-5" onClick={onClose}>
    <section ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="studio-settings-title" aria-describedby="studio-settings-scope"
      onClick={event => event.stopPropagation()} className="studio-settings-panel flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-zinc-700/80 bg-gradient-to-b from-[#16141c] to-[#0c0b0f] text-white shadow-2xl sm:rounded-3xl">
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#a855f7]/10 text-[#c084fc] min-[360px]:flex"><Settings2 size={21} aria-hidden="true" /></span>
          <div className="min-w-0">
            <p id="studio-settings-scope" className="text-[10px] font-semibold tracking-[0.16em] text-zinc-400">
              {deviceLabel ? `${deviceLabel.toUpperCase()} · ${t.settings.onDevice}` : t.settings.onDevice}
            </p>
            <h2 id="studio-settings-title" className="mt-0.5 text-lg font-bold leading-tight">{t.settings.title}</h2>
          </div>
        </div>
        <button type="button" aria-label={t.common.close} onClick={onClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-zinc-400 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c084fc]"><X size={21} aria-hidden="true" /></button>
      </header>

      <div className="studio-settings-body min-h-0 overflow-y-auto overscroll-contain px-5 py-5 space-y-5">
        {/* Language Selection */}
        <fieldset>
          <legend className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
            <Globe size={16} className="text-[#c084fc]" />
            {t.settings.language}
          </legend>
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            {[
              { val: 'es' as const, title: 'Español', desc: 'Español (Latinoamérica)' },
              { val: 'en' as const, title: 'English', desc: 'English (US)' },
            ].map((item) => {
              const selected = locale === item.val;
              return (
                <label
                  key={item.val}
                  className={`relative flex cursor-pointer flex-col rounded-2xl border p-3.5 transition-all ${
                    selected
                      ? 'border-[#a855f7]/70 bg-[#a855f7]/[0.10]'
                      : 'border-zinc-700 bg-zinc-900/50 hover:border-zinc-500'
                  }`}
                >
                  <input
                    type="radio"
                    name={langId}
                    value={item.val}
                    checked={selected}
                    onChange={() => setLocale(item.val)}
                    className="sr-only"
                  />
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm text-zinc-200">{item.title}</span>
                    <span className={`flex h-4 w-4 items-center justify-center rounded-full border ${selected ? 'border-[#a855f7] bg-[#a855f7] text-white' : 'border-zinc-600'}`}>
                      {selected && <Check size={11} strokeWidth={3} />}
                    </span>
                  </div>
                  <span className="mt-1 text-xs text-zinc-400">{item.desc}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {/* Audio Interface / Hardware Section */}
        {audioHardwareConfig && onUpdateAudioHardware && (
          <section aria-labelledby="studio-audio-hw-title" className="border-t border-white/10 pt-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <SlidersHorizontal size={16} aria-hidden="true" className="text-[#c084fc]" />
                <h3 id="studio-audio-hw-title" className="text-sm font-semibold text-zinc-100">
                  {isMobileDevice
                    ? (isEn ? 'Phone Audio & Calibration' : 'Audio en tu Teléfono')
                    : (isEn ? 'Audio Interface & Hardware' : 'Interfaz de Audio (Computadora)')}
                </h3>
              </div>
              {onRefreshAudioDevices && (!isMobileDevice || hasExternalInterface) && (
                <button
                  type="button"
                  onClick={() => void handleRefreshDevices(!hasAudioDeviceLabels)}
                  disabled={refreshingDevices || isRecording}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-300 hover:border-[#a855f7]/60 hover:text-purple-200 disabled:opacity-45 cursor-pointer"
                >
                  <RefreshCw size={12} className={refreshingDevices ? 'animate-spin' : ''} />
                  <span>{hasAudioDeviceLabels ? (isEn ? 'Refresh' : 'Actualizar') : (isEn ? 'Detect devices' : 'Detectar placas')}</span>
                </button>
              )}
            </div>

            {isMobileDevice && !hasExternalInterface && (
              <p className="text-xs leading-relaxed text-zinc-400">
                {isEn
                  ? 'Optimized for recording directly with your phone mic or headphones. Use 1-click calibration if you record with Bluetooth earbuds.'
                  : 'Optimizado para grabar directo con el micrófono de tu teléfono o audífonos. Si usas audífonos Bluetooth, calibra la latencia en 1 clic.'}
              </p>
            )}

            <div className="rounded-2xl border border-zinc-700/80 bg-zinc-900/45 p-3.5 space-y-3.5">
              {/* Input device */}
              <div>
                <label htmlFor="studio-input-device" className="flex items-center gap-1.5 text-xs font-medium text-zinc-300 mb-1.5">
                  <Mic size={13} className="text-[#c084fc]" />
                  <span>{isEn ? 'Audio Input (Interface / Mic)' : 'Entrada de audio (Placa / Micrófono)'}</span>
                </label>
                <select
                  id="studio-input-device"
                  value={audioHardwareConfig.inputDeviceId}
                  disabled={isRecording}
                  onChange={(e) => onUpdateAudioHardware({ inputDeviceId: e.target.value })}
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-[#a855f7] focus:outline-none disabled:opacity-50"
                >
                  <option value="">{isEn ? 'System Default Input' : 'Predeterminado del sistema'}</option>
                  {audioInputDevices.map((dev) => (
                    <option key={dev.deviceId} value={dev.deviceId}>
                      {dev.label}
                    </option>
                  ))}
                </select>
                {!hasAudioDeviceLabels && (
                  <p className="mt-1 text-[11px] text-zinc-400">
                    {isEn
                      ? 'Click "Detect devices" to grant mic permission and display exact interface names (Apollo, Scarlett, etc.).'
                      : 'Toca "Detectar placas" para dar permiso y ver el nombre real de tu interfaz (Apollo, Scarlett, Behringer, etc.).'}
                  </p>
                )}
              </div>

              {/* Output device (Chrome/Edge setSinkId) */}
              <div>
                <label htmlFor="studio-output-device" className="flex items-center gap-1.5 text-xs font-medium text-zinc-300 mb-1.5">
                  <Volume2 size={13} className="text-[#c084fc]" />
                  <span>{isEn ? 'Audio Output (Monitors / Headphones)' : 'Salida de audio (Monitores / Audífonos)'}</span>
                </label>
                {canSelectOutput ? (
                  <select
                    id="studio-output-device"
                    value={audioHardwareConfig.outputDeviceId}
                    onChange={(e) => onUpdateAudioHardware({ outputDeviceId: e.target.value })}
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-[#a855f7] focus:outline-none"
                  >
                    <option value="">{isEn ? 'System Default Output' : 'Predeterminado del sistema'}</option>
                    {audioOutputDevices.map((dev) => (
                      <option key={dev.deviceId} value={dev.deviceId}>
                        {dev.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="text-[11px] text-zinc-400 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2">
                    {isEn
                      ? 'This browser routes output through macOS/OS System Sound settings.'
                      : 'Este navegador usa la salida configurada en Ajustes de Sonido de macOS / sistema.'}
                  </p>
                )}
              </div>

              {/* Channel selector: CH 1 (Mono) | CH 2 (Mono) | Stereo */}
              <div>
                <span className="block text-xs font-medium text-zinc-300 mb-1.5">
                  {isEn ? 'Input Channel Routing' : 'Canal de grabación'}
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {([
                    { mode: 'ch1' as InputChannelMode, label: 'CH 1 (Mono)', sub: isEn ? 'Mic / Preamp 1' : 'Mic / Preamp 1' },
                    { mode: 'ch2' as InputChannelMode, label: 'CH 2 (Mono)', sub: isEn ? 'Inst / Hi-Z' : 'Inst / Mic 2' },
                    { mode: 'stereo' as InputChannelMode, label: 'CH 1+2', sub: isEn ? 'Stereo' : 'Estéreo' },
                  ]).map((item) => {
                    const active = audioHardwareConfig.channelMode === item.mode;
                    return (
                      <button
                        key={item.mode}
                        type="button"
                        disabled={isRecording}
                        onClick={() => onUpdateAudioHardware({ channelMode: item.mode })}
                        className={`rounded-xl border px-2 py-2 text-center transition-all cursor-pointer disabled:opacity-45 ${
                          active
                            ? 'border-[#a855f7]/70 bg-[#a855f7]/10 text-purple-200'
                            : 'border-zinc-700 bg-zinc-950/70 text-zinc-400 hover:border-zinc-500 hover:text-zinc-200'
                        }`}
                      >
                        <div className="text-xs font-bold font-mono">{item.label}</div>
                        <div className="text-[10px] opacity-75">{item.sub}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Pro Interface Unity Gain & Direct Monitoring */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isRecording}
                  onClick={() => onUpdateAudioHardware({ proInterfaceMode: !audioHardwareConfig.proInterfaceMode })}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-all cursor-pointer disabled:opacity-45 ${
                    audioHardwareConfig.proInterfaceMode
                      ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-200'
                      : 'border-zinc-700 bg-zinc-950/60 text-zinc-300 hover:border-zinc-500'
                  }`}
                >
                  <div>
                    <div className="text-xs font-semibold">{isEn ? 'Pro Interface (0 dB)' : 'Modo Interfaz (0 dB)'}</div>
                    <div className="text-[10px] text-zinc-400">
                      {isEn ? 'Unity gain, no auto-level' : 'Ganancia pura sin auto-nivel'}
                    </div>
                  </div>
                  <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${audioHardwareConfig.proInterfaceMode ? 'bg-emerald-500 text-black' : 'bg-zinc-800 text-zinc-400'}`}>
                    {audioHardwareConfig.proInterfaceMode ? 'ON' : 'OFF'}
                  </span>
                </button>

                {onToggleMonitoring && (
                  <button
                    type="button"
                    onClick={onToggleMonitoring}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-all cursor-pointer ${
                      monitoringEnabled
                        ? 'border-purple-500/60 bg-purple-500/15 text-purple-200'
                        : 'border-zinc-700 bg-zinc-950/60 text-zinc-300 hover:border-zinc-500'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-semibold flex items-center gap-1">
                        <Headphones size={12} />
                        <span>{isEn ? 'App Monitor' : 'Monitor en App'}</span>
                      </div>
                      <div className="text-[10px] text-zinc-400">
                        {isEn ? 'OFF if using UA Console' : 'OFF si monitoreas en placa'}
                      </div>
                    </div>
                    <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${monitoringEnabled ? 'bg-purple-500 text-white' : 'bg-zinc-800 text-zinc-400'}`}>
                      {monitoringEnabled ? 'ON' : 'OFF'}
                    </span>
                  </button>
                )}
              </div>

              {/* Live Input Test Meter (Peak + RMS) */}
              {onToggleInputPreview && (
                <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono text-zinc-300 flex items-center gap-1.5">
                      <Activity size={13} className={inputPreviewActive || isRecording ? 'text-emerald-400' : 'text-zinc-500'} />
                      <span>
                        {isEn ? 'Live Input Meter' : 'Medidor de Entrada'}
                        {(inputPreviewActive || isRecording) && ` · ${meter.peakDb <= -90 ? '-∞ dB' : `${Math.round(meter.peakDb)} dBFS`}`}
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={isRecording}
                      onClick={onToggleInputPreview}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-all cursor-pointer disabled:opacity-45 ${
                        inputPreviewActive
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50'
                          : 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
                      }`}
                    >
                      {inputPreviewActive ? (isEn ? 'Stop test' : 'Detener prueba') : (isEn ? 'Test input' : 'Probar entrada')}
                    </button>
                  </div>
                  <div className="relative h-2 w-full rounded-full overflow-hidden bg-zinc-900 border border-zinc-800">
                    <div
                      className={`absolute inset-y-0 left-0 transition-all duration-75 ${
                        meter.clipping ? 'bg-red-500' : 'bg-gradient-to-r from-emerald-500 via-amber-400 to-red-500'
                      }`}
                      style={{ width: `${(inputPreviewActive || isRecording) ? Math.min(100, meter.peak * 100) : 0}%` }}
                    />
                    <div
                      className="absolute inset-y-0 left-0 bg-white/35 transition-all duration-75"
                      style={{ width: `${(inputPreviewActive || isRecording) ? Math.min(100, meter.rms * 100) : 0}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Latency Compensation & Telemetry */}
              <div className="space-y-2 border-t border-zinc-800 pt-2.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-zinc-300 font-medium">
                    {isEn ? 'Recording Latency Offset' : 'Compensación de latencia'}
                  </span>
                  <span className="font-mono text-[#c084fc]">
                    {audioHardwareConfig.latencyOffsetMs > 0 ? `+${audioHardwareConfig.latencyOffsetMs}` : audioHardwareConfig.latencyOffsetMs} ms
                  </span>
                </div>
                <input
                  type="range"
                  min={-150}
                  max={50}
                  step={1}
                  value={audioHardwareConfig.latencyOffsetMs}
                  disabled={isRecording}
                  onChange={(e) => onUpdateAudioHardware({ latencyOffsetMs: Number(e.target.value) })}
                  className="w-full accent-[#a855f7] cursor-pointer"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-zinc-400">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={audioHardwareConfig.autoLatencyCompensation}
                      disabled={isRecording}
                      onChange={(e) => onUpdateAudioHardware({ autoLatencyCompensation: e.target.checked })}
                      className="accent-[#a855f7]"
                    />
                    <span>{isEn ? 'Auto hardware latency' : 'Auto-latencia hardware'}</span>
                  </label>
                  {latencyTelemetry && (
                    <span>
                      {(latencyTelemetry.sampleRate / 1000).toFixed(1)} kHz · HW {latencyTelemetry.estimatedRoundTripMs} ms
                    </span>
                  )}
                </div>

                {onCalibrateLatency && (
                  <div className="pt-1 space-y-1.5">
                    <button
                      type="button"
                      disabled={calibrating || isRecording || Boolean(busyReason)}
                      onClick={() => void handleCalibrateLatency()}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#a855f7]/40 bg-[#a855f7]/10 px-3 py-2 text-xs font-bold text-purple-200 hover:bg-[#a855f7]/20 disabled:opacity-45 cursor-pointer transition-all"
                    >
                      {calibrating ? <Loader2 size={14} className="animate-spin" /> : <Activity size={14} />}
                      <span>
                        {calibrating
                          ? (isEn ? 'Measuring round-trip latency…' : 'Midiendo latencia real…')
                          : (isEn ? 'Auto-Calibrate Latency (1-Click)' : 'Calibrar latencia automático (1 clic)')}
                      </span>
                    </button>
                    {calibrationNotice && (
                      <p className={`text-[11px] leading-snug ${calibrationNotice.ok ? 'text-emerald-300' : 'text-purple-200'}`}>
                        {calibrationNotice.text}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        <fieldset>
          <legend className="text-sm font-semibold text-zinc-100">{t.settings.visualPerformance}</legend>
          <div className="mt-3 grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 7.5rem), 1fr))' }}>
            {[
              { value: false, title: t.settings.standard, text: t.settings.standardDesc, Icon: Sparkles },
              { value: true, title: t.settings.light, text: t.settings.lightDesc, Icon: Leaf },
            ].map(({ value, title, text, Icon }) => {
              const selected = lightVisuals === value;
              return <label key={title} className={`relative flex cursor-pointer flex-col rounded-2xl border p-3.5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#c084fc] ${selected ? 'border-[#a855f7]/70 bg-[#a855f7]/[0.10]' : 'border-zinc-700 bg-zinc-900/50 hover:border-zinc-500'}`}>
                <input type="radio" name={modeId} value={String(value)} checked={selected} onChange={() => changeMode(value)} aria-label={title} aria-describedby={`${modeId}-${value}-description`} className="absolute inset-0 z-10 m-0 h-full w-full cursor-pointer opacity-0" />
                <span className="flex items-center justify-between gap-2"><Icon size={20} aria-hidden="true" className={selected ? 'text-[#c084fc]' : 'text-zinc-500'} /><span aria-hidden="true" className={`flex h-4 w-4 items-center justify-center rounded-full border ${selected ? 'border-[#a855f7] bg-[#a855f7] text-white' : 'border-zinc-600'}`}>{selected && <Check size={11} strokeWidth={3} />}</span></span>
                <span className={`mt-3 text-sm font-semibold ${selected ? 'text-purple-200' : 'text-zinc-200'}`}>{title}</span>
                <span id={`${modeId}-${value}-description`} className="mt-1 text-xs leading-relaxed text-zinc-400">{text}</span>
              </label>;
            })}
          </div>
        </fieldset>

        <section aria-labelledby="studio-cache-title" className="studio-settings-storage border-t border-white/10 pt-5">
          <div className="flex items-center gap-2"><HardDrive size={17} aria-hidden="true" className="text-zinc-500" /><h3 id="studio-cache-title" className="text-sm font-semibold">{t.settings.storage}</h3></div>
          <div className="mt-3 rounded-2xl border border-zinc-700 bg-zinc-900/40 p-3.5">
            <h4 className="text-sm font-medium text-zinc-200">{t.settings.clearCache}</h4>
            <button type="button" onClick={() => void clearCache()} disabled={Boolean(busyReason) || clearing} aria-describedby={busyReason ? 'studio-cache-busy' : undefined}
              className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-zinc-600/80 bg-zinc-800 px-3 py-2 text-sm font-semibold text-zinc-200 hover:border-zinc-500 hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c084fc] disabled:cursor-not-allowed disabled:opacity-45">
              {clearing ? <Loader2 size={16} aria-hidden="true" className="animate-spin" /> : <Trash2 size={16} aria-hidden="true" />}{clearing ? t.common.loading : t.settings.clearCache}
            </button>
            {busyReason && <p id="studio-cache-busy" className="mt-2 text-xs leading-relaxed text-purple-200">{busyReason}</p>}
            <p role={cacheError ? 'alert' : 'status'} aria-atomic="true" className={`mt-2 text-xs leading-relaxed empty:hidden ${cacheError ? 'text-red-300' : 'text-emerald-300'}`}>{cacheNotice}</p>
          </div>
        </section>
      </div>

      <footer className="flex shrink-0 items-center gap-3 border-t border-white/10 px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <p role="status" aria-atomic="true" className={`flex min-w-0 flex-1 items-start gap-1.5 text-[11px] leading-relaxed ${preferenceSaved === false ? 'text-purple-200' : 'text-zinc-400'}`}>{preferenceSaved === true && <CheckCircle2 size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-emerald-400" />}<span>{preferenceNotice}</span></p>
        <button type="button" onClick={onClose} className="min-h-11 shrink-0 rounded-xl bg-[#a855f7] px-6 py-2.5 text-sm font-bold text-black hover:bg-[#c084fc] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c084fc]">Listo</button>
      </footer>
    </section>
  </div>;
}
