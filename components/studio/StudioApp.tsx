"use client";
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import {
  BeatAnalysisResult,
  BeatData,
  BeatSummary,
  BeatFX,
  LoopSettings,
  MusicalKey,
  PopularTonalityId,
  ScaleMode,
  VocalClip,
  VocalFX,
  VocalPresetId,
  VocalTrack,
  VocalTrackId,
} from '@/lib/studio/types/audio';
import { AudioEngine } from '@/lib/studio/audio/audioEngine';
import { applyVocalPreset, resetVocalFXToNatural } from '@/lib/studio/audio/vocalPresets';
import { analyzeBeatAudio } from '@/lib/studio/audio/beatAnalyzer';
import { punchInClips, extractWaveformPeaks, WAVEFORM_SAMPLE_COUNT } from '@/lib/studio/audio/wavEncoder';
import { consumePendingGalleryBeat } from '@/lib/studio/audio/pendingGalleryBeat';
import {
  getTrackClips,
  splitClip,
  trimClip,
  withTrackClips,
  resizeClipEdge,
  setClipFades,
  setClipTimeStretch,
} from '@/lib/studio/audio/clipEditing';
import { MAIN_SCALES } from '@/lib/studio/audio/pitchCorrection';
import {
  saveBeatToDatabase,
  listSavedBeats,
  loadSavedBeat,
  summarizeBeat,
  deleteSavedBeat,
  saveActiveBeatId,
  MAX_SAVED_BEATS,
} from '@/lib/studio/audio/beatStorage';
import {
  saveStudioSession as persistStudioSession,
  restoreLastStudioSession,
  restoreRecoverableStudioSession,
  clearSavedStudioSession,
  exportProjectToDeviceFile,
  importProjectFromDeviceFile,
  setSessionStorageUser,
  getSessionStorageKey,
  moveStudioSession,
  archiveSavedStudioSession,
  hasPreviousStudioSession,
} from '@/lib/studio/audio/sessionStorage';
import { signOutClient } from '@/lib/auth/client';
import { fetchAuth } from '@/lib/auth/request';
import { TopBar } from './TopBar';
import { ArtworkPlayer } from './ArtworkPlayer';
import { VocalTrackDropdown } from './VocalTrackDropdown';
import { TimelineWorkspace } from './TimelineWorkspace';
import { LoadBeatModal } from './LoadBeatModal';
import { getCatalogBeatId } from '@/lib/studio/audio/catalogBeat';
import { CountInOverlay } from './CountInOverlay';
import { useStudioVisualMode } from '@/hooks/useStudioVisualMode';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { maintainScreenWakeLock } from '@/lib/browser/screen-wake-lock';
import {
  enumerateAudioDevices,
  findBestExternalInterface,
  isLikelyBluetoothLabel,
  isLikelyExternalInterfaceLabel,
  loadAudioHardwareConfig,
  saveAudioHardwareConfig,
  subscribeAudioDeviceChanges,
  type AudioDeviceInfo,
  type AudioHardwareConfig,
  type AudioHealthStatus,
  type InputChannelMode,
} from '@/lib/studio/audio/audioDevices';
import { SignatureCollageBackdrop } from './SignatureCollageBackdrop';
import {
  saveUserChannelFXTemplate,
  applyUserFXTemplatesToTracks,
  adaptTracksTonalityToBeat,
} from '@/lib/studio/audio/userFXTemplates';
import { AlertCircle, CheckCircle, Info, AlertTriangle, Cloud, Download } from 'lucide-react';
import {
  saveProjectToCloud as persistCloudProject,
  loadProjectFromCloud,
  deleteProjectFromCloud,
  checkCloudProject,
  CloudProjectCheckResult,
  setCloudProjectUser,
  canResumeCloudProject,
  confirmCloudProject,
  selectCloudProjectSlot,
  alignCloudProjectSelection,
  CloudConnectionError,
  listCloudProjectSlots,
  getCloudProjectName,
  rememberCloudProjectName,
  hasConfirmedCloudProject,
  getCloudProjectSelection,
  CloudProjectSlot,
  CloudProjectSlotInfo,
} from '@/lib/studio/cloudProject';
import { verifyStudioAccount, shouldRetryCloud } from '@/lib/studio/accountConnection';
import { prefersDeviceWork, rememberDeviceWork } from '@/lib/studio/deviceWorkingMode';

import { appendRecordingCheckpoint } from '@/lib/studio/audio/recordingRecovery';
import { useAppInstallation } from '@/hooks/useAppInstallation';

// Keep both workspaces and the entry library in the initial bundle to avoid
// a download waterfall when restoring a project or choosing the first beat.
// Secondary dialogs load only when their existing conditions open them.
const VocalFXModal = dynamic(() => import('./VocalFXModal').then(mod => mod.VocalFXModal));
const VocalPresetModal = dynamic(() => import('./VocalPresetMenu').then(mod => mod.VocalPresetModal));
const BeatFXModal = dynamic(() => import('./BeatFXModal').then(mod => mod.BeatFXModal));
const LoopModal = dynamic(() => import('./LoopModal').then(mod => mod.LoopModal));
const ExportModal = dynamic(() => import('./ExportModal').then(mod => mod.ExportModal));
const UnlockPassModal = dynamic(() => import('./UnlockPassModal').then(mod => mod.UnlockPassModal));
const StudioSettingsModal = dynamic(() => import('./StudioSettingsModal').then(mod => mod.StudioSettingsModal));
const InstallAppModal = dynamic(() => import('./InstallAppModal').then(mod => mod.InstallAppModal));
const CloudProjectGalleryModal = dynamic(() => import('./CloudProjectGalleryModal').then(mod => mod.CloudProjectGalleryModal));
const CloudProjectSaveModal = dynamic(() => import('./CloudProjectSaveModal').then(mod => mod.CloudProjectSaveModal));

const defaultVocalFX = (): VocalFX => ({
  presetId: undefined,
  tune: {
    enabled: false,
    speed: 0.0, // 0 is clicked OFF detent
    tonalityId: 'Am_C',
    rootKey: 'A',
    scaleMode: 'minor',
    humanize: 0.1,
  },
  eq: {
    lowCut: false,
    lowCutFreq: 90,
    highCut: false,
    highCutFreq: 19000,
    low: 0,
    mid: 0,
    high: 0,
  },
  comp: {
    amount: 0, // 0% natural raw vocal by default
  },
  deEsser: {
    amount: 0, // 0% bypassed until user dials in
    frequency: 6500,
  },
  saturation: {
    amount: 0, // 0% clean by default
  },
  delay: {
    division: 'OFF',
    mix: 0,
    feedback: 0.25,
  },
  reverb: {
    preset: 'PLATE',
    mix: 0, // 0% dry by default
    lowCutFreq: 280,
    highCutFreq: 5500,
  },
});

// 6 Vocal Tracks: Lead 1, Lead 2, Double, Harmony 1, Harmony 2, Adlibs
// All start 100% natural/clean so the user dials in each effect gradually per channel.
const initialTracks: VocalTrack[] = [
  {
    id: 'lead1',
    name: 'Lead 1',
    buffer: null,
    duration: 0,
    startBeatOffset: 0,
    volume: 1.0,
    pan: 0,
    isMuted: false,
    isSolo: false,
    fx: defaultVocalFX(),
    clips: [],
  },
  {
    id: 'lead2',
    name: 'Lead 2',
    buffer: null,
    duration: 0,
    startBeatOffset: 0,
    volume: 1.0,
    pan: 0,
    isMuted: false,
    isSolo: false,
    fx: defaultVocalFX(),
    clips: [],
  },
  {
    id: 'double',
    name: 'Double',
    buffer: null,
    duration: 0,
    startBeatOffset: 0,
    volume: 0.85,
    pan: -0.3,
    isMuted: false,
    isSolo: false,
    fx: defaultVocalFX(),
    clips: [],
  },
  {
    id: 'harmony1',
    name: 'Harmony 1',
    buffer: null,
    duration: 0,
    startBeatOffset: 0,
    volume: 0.8,
    pan: -0.6,
    isMuted: false,
    isSolo: false,
    fx: defaultVocalFX(),
    clips: [],
  },
  {
    id: 'harmony2',
    name: 'Harmony 2',
    buffer: null,
    duration: 0,
    startBeatOffset: 0,
    volume: 0.8,
    pan: 0.6,
    isMuted: false,
    isSolo: false,
    fx: defaultVocalFX(),
    clips: [],
  },
  {
    id: 'adlibs',
    name: 'Adlibs',
    buffer: null,
    duration: 0,
    startBeatOffset: 0,
    volume: 0.9,
    pan: 0.35,
    isMuted: false,
    isSolo: false,
    fx: defaultVocalFX(),
    clips: [],
  },
];

async function fetchCatalogBeatById(audioCtx: AudioContext, catalogId: string | null | undefined): Promise<BeatData | null> {
  if (!catalogId) return null;
  try {
    const res = await fetch('/api/beats/ranking');
    if (!res.ok) return null;
    const data = await res.json();
    const match = Array.isArray(data?.beats)
      ? data.beats.find((b: { id?: string; previewUrl?: string }) => b?.id === catalogId && b?.previewUrl)
      : null;
    if (!match?.previewUrl) return null;
    const audioRes = await fetch(match.previewUrl);
    if (!audioRes.ok) return null;
    const arrayBuffer = await audioRes.arrayBuffer();
    const decodedBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    if (decodedBuffer.length <= 1) return null;
    return {
      id: `catalog-${match.id}`,
      catalogBeatId: match.id,
      title: match.title || 'Beat RG',
      producer: 'RGODBEAT',
      genre: match.genre,
      bpm: match.bpm || 140,
      key: match.key || 'C minor',
      scale: typeof match.key === 'string' && match.key.toLowerCase().includes('m') && !match.key.toLowerCase().includes('maj') ? 'Menor' : 'Mayor',
      duration: decodedBuffer.duration,
      buffer: decodedBuffer,
      waveformSample: extractWaveformPeaks(decodedBuffer, WAVEFORM_SAMPLE_COUNT),
      artworkGradient: 'linear-gradient(135deg, #1d102e 0%, #121018 50%, #09080d 100%)',
      coverUrl: match.coverUrl || undefined,
      isLocked: true,
    };
  } catch {
    return null;
  }
}

export default function App() {
  const router = useRouter();
  const [engine, setEngine] = useState<AudioEngine | null>(null);
  const [savedCustomBeats, setSavedCustomBeats] = useState<BeatSummary[]>([]);
  const [currentBeat, setCurrentBeat] = useState<BeatData | null>(null);
  const currentBeatRef = useRef<BeatData | null>(null);

  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const isRecordingRef = useRef<boolean>(false);
  const recordingPreparationRef = useRef(0);

  const [activeRecordingTrackId, setActiveRecordingTrackId] = useState<VocalTrackId | null>(null);
  const [selectedTrackId, setSelectedTrackId] = useState<VocalTrackId>('lead1');
  const [countInBeat, setCountInBeat] = useState<number>(0);
  const [countInEnabled, setCountInEnabled] = useState<boolean>(true);
  const [isAnalyzingBeat, setIsAnalyzingBeat] = useState<boolean>(false);

  // View state: 'studio' (Player & Strips) | 'editor' (Timeline Multitrack with moveable takes)
  const [activeView, setActiveView] = useState<'studio' | 'editor'>('studio');
  const activeViewRef = useRef<'studio' | 'editor'>('studio');

  // Vocal Tracks with 2 Leads (Applying user's saved channel FX templates)
  const [tracks, setTracks] = useState<VocalTrack[]>(() => applyUserFXTemplatesToTracks(initialTracks, null));
  const tracksRef = useRef<VocalTrack[]>(tracks);
  const { lightVisuals, setLightVisuals } = useStudioVisualMode();
  const [showAppSettings, setShowAppSettings] = useState(false);
  const [showInstallModal, setShowInstallModal] = useState(false);
  const installation = useAppInstallation();
  const projectMenuTriggerRef = useRef<HTMLButtonElement>(null);

  // Include body decoration and installation portals; restore the store on exit.
  useEffect(() => {
    const body = document.body;
    const previous = body.getAttribute('data-studio-rendering');
    body.setAttribute('data-studio-rendering', lightVisuals ? 'light' : 'standard');
    return () => {
      if (previous === null) body.removeAttribute('data-studio-rendering');
      else body.setAttribute('data-studio-rendering', previous);
    };
  }, [lightVisuals]);

  // Recovery runs before the workspace can autosave or offer beat selection.
  const [isStartupResolved, setIsStartupResolved] = useState<boolean>(false);
  const startupResolvedRef = useRef(false);
  useEffect(() => { startupResolvedRef.current = isStartupResolved; }, [isStartupResolved]);
  const [needsFirstBeat, setNeedsFirstBeat] = useState(false);

  // Covers the whole visible session, including the export/upload modal.
  useEffect(() => maintainScreenWakeLock({ document, window, navigator }), []);

  // Fixed latency presets; actual Bluetooth delay depends on the device.
  const [bluetoothSyncEnabled, setBluetoothSyncEnabled] = useState<boolean>(false);
  const [bluetoothOffsetMs] = useState<number>(185);

  // Audio Hardware / External Interface state (Apollo Twin X, Scarlett, Behringer, etc.)
  const deviceProfile = useDeviceProfile();
  const isMobileDevice = deviceProfile?.mobile ?? false;
  const deviceShortName = deviceProfile?.os === 'macos'
    ? 'tu Mac'
    : deviceProfile?.os === 'ios'
    ? 'tu iPhone'
    : deviceProfile?.os === 'android'
    ? 'tu teléfono'
    : deviceProfile?.os === 'windows'
    ? 'tu PC'
    : 'tu equipo';
  const [audioHardwareConfig, setAudioHardwareConfig] = useState<AudioHardwareConfig>(() => loadAudioHardwareConfig());
  const [audioInputDevices, setAudioInputDevices] = useState<AudioDeviceInfo[]>([]);
  const [audioOutputDevices, setAudioOutputDevices] = useState<AudioDeviceInfo[]>([]);
  const [hasAudioDeviceLabels, setHasAudioDeviceLabels] = useState<boolean>(false);
  const [hasExternalInterface, setHasExternalInterface] = useState<boolean>(false);
  const [inputPreviewActive, setInputPreviewActive] = useState<boolean>(false);
  const [bluetoothDetected, setBluetoothDetected] = useState<boolean>(false);
  const [audioHealth, setAudioHealth] = useState<AudioHealthStatus>({
    state: 'idle',
    sampleRate: 48000,
    interruptionReason: null,
  });

  const lastAnnouncedDeviceRef = useRef<string>('');
  const showToastRef = useRef<((text: string, type?: 'info' | 'success' | 'error') => void) | null>(null);
  const refreshAudioDevices = useCallback(async (requestPermission = false, notifyOnChange = false) => {
    if (requestPermission && typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      try {
        const tempStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            channelCount: { ideal: 2 },
          },
        });
        tempStream.getTracks().forEach((t) => t.stop());
      } catch {
        // Permission denied or unavailable; still enumerate whatever browser exposes
      }
    }
    const { inputs, outputs, hasLabels } = await enumerateAudioDevices();
    setAudioInputDevices(inputs);
    setAudioOutputDevices(outputs);
    setHasAudioDeviceLabels(hasLabels);

    const bestExternal = hasLabels ? findBestExternalInterface(inputs, outputs) : null;
    setHasExternalInterface(Boolean(bestExternal));
    const btActive = hasLabels && !bestExternal && (
      inputs.some((d) => isLikelyBluetoothLabel(d.label)) ||
      outputs.some((d) => isLikelyBluetoothLabel(d.label))
    );
    setBluetoothDetected(btActive);
    let toastMessage: string | null = null;

    setAudioHardwareConfig((prev) => {
      const next = { ...prev };
      let changed = false;

      // 1. If previously selected device was unplugged, fall back cleanly
      const inputStillPresent = !next.inputDeviceId || inputs.some((d) => d.deviceId === next.inputDeviceId);
      const outputStillPresent = !next.outputDeviceId || outputs.some((d) => d.deviceId === next.outputDeviceId);
      if (!inputStillPresent) {
        next.inputDeviceId = '';
        next.manualDeviceSelection = false;
        next.proInterfaceMode = false;
        changed = true;
        if (notifyOnChange) {
          toastMessage = `Interfaz desconectada de ${deviceShortName} — usando entrada predeterminada.`;
        }
      }
      if (!outputStillPresent) {
        next.outputDeviceId = '';
        changed = true;
      }

      // 2. Auto-configure external interface (Apollo Twin X, Scarlett, Behringer, etc.)
      //    when no manual override is active (on entry, after permission, or on hot-plug)
      if (bestExternal && (!next.manualDeviceSelection || !next.inputDeviceId)) {
        if (next.inputDeviceId !== bestExternal.input.deviceId) {
          next.inputDeviceId = bestExternal.input.deviceId;
          next.proInterfaceMode = true;
          changed = true;
          if (lastAnnouncedDeviceRef.current !== bestExternal.input.deviceId) {
            lastAnnouncedDeviceRef.current = bestExternal.input.deviceId;
            toastMessage = `Interfaz lista en ${deviceShortName}: ${bestExternal.input.label} (CH 1 Mono · 0 dB)`;
          }
        }
        if (bestExternal.output && !next.manualDeviceSelection && next.outputDeviceId !== bestExternal.output.deviceId) {
          next.outputDeviceId = bestExternal.output.deviceId;
          changed = true;
        }
      }

      if (!changed) return prev;
      saveAudioHardwareConfig(next);
      return next;
    });

    if (toastMessage) {
      showToastRef.current?.(toastMessage, 'info');
    }
  }, [deviceShortName]);

  useEffect(() => {
    const initialTimer = setTimeout(() => {
      void refreshAudioDevices(false, false);
    }, 0);
    const unsubscribe = subscribeAudioDeviceChanges(() => {
      void refreshAudioDevices(false, true);
    });
    return () => {
      clearTimeout(initialTimer);
      unsubscribe();
    };
  }, [refreshAudioDevices]);

  // Auto-recover AudioContext when returning from a phone call, Siri, or OS audio interruption
  useEffect(() => {
    const onVisible = () => {
      if (document.hidden || !engine) return;
      if (audioHealth.state === 'interrupted' || audioHealth.interruptionReason !== null) {
        void engine.recoverAudioSession().then((ok) => {
          if (ok) {
            void refreshAudioDevices(false, false);
          }
        });
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [engine, audioHealth.state, audioHealth.interruptionReason, refreshAudioDevices]);

  const handleRecoverAudio = useCallback(async () => {
    if (!engine) return;
    const ok = await engine.recoverAudioSession();
    void refreshAudioDevices(false, false);
    if (ok) {
      showToastRef.current?.('Audio reanudado correctamente.', 'success');
    }
  }, [engine, refreshAudioDevices]);

  const handleCalibrateLatency = useCallback(async () => {
    if (!engine) {
      return { ok: false, measuredRoundTripMs: 0, recommendedOffsetMs: 0, pulsesDetected: 0, reason: 'unavailable' as const };
    }
    const result = await engine.calibrateRoundTripLatency();
    if (result.ok) {
      setBluetoothSyncEnabled(false);
      setAudioHardwareConfig((prev) => {
        const next: AudioHardwareConfig = {
          ...prev,
          latencyOffsetMs: result.recommendedOffsetMs,
          autoLatencyCompensation: false,
        };
        saveAudioHardwareConfig(next);
        return next;
      });
      engine.setAutoLatencyCompensation(false);
      engine.setLatencyCompensation(result.recommendedOffsetMs);
      showToastRef.current?.(`Latencia calibrada: ${result.recommendedOffsetMs} ms`, 'success');
    }
    return result;
  }, [engine]);

  useEffect(() => {
    if (!engine) return;
    void engine.setInputDevice(audioHardwareConfig.inputDeviceId);
    void engine.setOutputDevice(audioHardwareConfig.outputDeviceId);
    engine.setInputChannelMode(audioHardwareConfig.channelMode);
    engine.setProInterfaceMode(audioHardwareConfig.proInterfaceMode);
    engine.setAutoLatencyCompensation(audioHardwareConfig.autoLatencyCompensation);
    if (!bluetoothSyncEnabled) {
      engine.setLatencyCompensation(audioHardwareConfig.latencyOffsetMs);
    }
  }, [engine, audioHardwareConfig, bluetoothSyncEnabled]);

  const handleUpdateAudioHardware = useCallback((patch: Partial<AudioHardwareConfig>) => {
    if (isRecordingRef.current && (patch.inputDeviceId !== undefined || patch.channelMode !== undefined || patch.proInterfaceMode !== undefined)) {
      return;
    }
    setAudioHardwareConfig((prev) => {
      const next: AudioHardwareConfig = { ...prev, ...patch };
      if (patch.inputDeviceId !== undefined || patch.outputDeviceId !== undefined) {
        if (patch.manualDeviceSelection === undefined) {
          // Choosing a specific device locks manual selection; choosing '' returns to auto-detect
          next.manualDeviceSelection = Boolean(next.inputDeviceId);
        }
      }
      if (patch.inputDeviceId !== undefined && patch.proInterfaceMode === undefined) {
        const picked = audioInputDevices.find((d) => d.deviceId === patch.inputDeviceId);
        next.proInterfaceMode = Boolean(picked && isLikelyExternalInterfaceLabel(picked.label));
      }
      saveAudioHardwareConfig(next);
      return next;
    });
  }, [audioInputDevices]);

  const handleCycleInputChannelMode = () => {
    if (isRecordingRef.current) return;
    const order: InputChannelMode[] = ['ch1', 'ch2', 'stereo'];
    const nextMode = order[(order.indexOf(audioHardwareConfig.channelMode) + 1) % order.length];
    handleUpdateAudioHardware({ channelMode: nextMode });
    const label = nextMode === 'ch1' ? 'CH 1 (Mono)' : nextMode === 'ch2' ? 'CH 2 (Mono)' : 'CH 1+2 (Estéreo)';
    showToast(`Canal de entrada: ${label}`, 'info');
  };

  const handleToggleInputPreview = useCallback(async () => {
    if (!engine || isRecordingRef.current) return;
    if (inputPreviewActive) {
      engine.stopInputPreview();
      setInputPreviewActive(false);
      return;
    }
    const started = await engine.startInputPreview();
    setInputPreviewActive(started);
    if (started && !hasAudioDeviceLabels) {
      void refreshAudioDevices(false);
    }
  }, [engine, inputPreviewActive, hasAudioDeviceLabels, refreshAudioDevices]);

  const activeInputLabel = (() => {
    if (audioHardwareConfig.inputDeviceId) {
      const found = audioInputDevices.find((d) => d.deviceId === audioHardwareConfig.inputDeviceId);
      if (found?.label) return found.label;
    }
    if (hasAudioDeviceLabels && audioInputDevices[0]?.label) {
      return audioInputDevices[0].label;
    }
    return undefined;
  })();

  const handleToggleBluetoothSync = () => {
    if (isRecordingRef.current) return;
    const nextState = !bluetoothSyncEnabled;
    setBluetoothSyncEnabled(nextState);
    if (engine) {
      engine.setLatencyCompensation(nextState ? -bluetoothOffsetMs : audioHardwareConfig.latencyOffsetMs);
    }
    showToast(
      nextState
        ? `Compensación Bluetooth: -${bluetoothOffsetMs}ms. Es un ajuste fijo; el retraso puede variar según tus audífonos.`
        : `🎧 Modo normal (Cable / Interfaz). Compensación activa (${audioHardwareConfig.latencyOffsetMs}ms).`,
      'info'
    );
  };

  // History stack for Undo and Redo
  interface HistorySnapshot {
    tracks: VocalTrack[];
    description: string;
  }
  const [undoStack, setUndoStack] = useState<HistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);

  const cloneTracks = (source: VocalTrack[]): VocalTrack[] => {
    return source.map((t) => ({
      ...t,
      fx: {
        ...t.fx,
        tune: { ...t.fx.tune },
        eq: { ...t.fx.eq },
        comp: { ...t.fx.comp },
        saturation: { ...t.fx.saturation },
        delay: { ...t.fx.delay },
        reverb: { ...t.fx.reverb },
      },
      clips: t.clips ? t.clips.map((c) => ({ ...c })) : [],
    }));
  };

  const pushUndoSnapshot = (description: string) => {
    const snapshot = cloneTracks(tracksRef.current);
    setUndoStack((prev) => [...prev.slice(-25), { tracks: snapshot, description }]);
    setRedoStack([]); // Clears redo future upon new action
  };

  // Dedicated drag-and-drop snapshot handling so Undo/Redo moves samples back and forth cleanly
  const preDragTracksSnapshotRef = useRef<VocalTrack[] | null>(null);

  const handleStartDragMove = () => {
    // Capture the pristine state BEFORE the user moves the sample
    preDragTracksSnapshotRef.current = cloneTracks(tracksRef.current);
  };

  const handleCommitDragMove = (trackId: VocalTrackId, initialOffset: number, clipId?: string) => {
    if (!preDragTracksSnapshotRef.current) return;
    const currentTrack = tracksRef.current.find((t) => t.id === trackId);
    const clip = currentTrack?.clips?.find((c) => !clipId || c.id === clipId);
    const currentOffset = clip ? clip.startBeatOffset : currentTrack?.startBeatOffset || 0;

    // Only commit if the clip actually moved more than 0.5ms
    if (Math.abs(currentOffset - initialOffset) >= 0.0005) {
      const snapshot = preDragTracksSnapshotRef.current;
      setUndoStack((prev) => [
        ...prev.slice(-25),
        { tracks: snapshot, description: 'Mover toma' },
      ]);
      setRedoStack([]); // Reset redo stack on new action
      const settings = sessionSettingsRef.current;
      void saveStudioSession(
        tracksRef.current,
        currentBeatRef.current,
        settings.loopSettings,
        settings.currentTime,
        settings.beatVolume,
        activeViewRef.current
      );
      if (engine?.getIsPlaying()) {
        engine.seek(engine.getCurrentPlaybackPosition(), tracksRef.current);
      }
    }
    preDragTracksSnapshotRef.current = null;
  };

  const handleUndo = () => {
    if (isRecordingRef.current) return;
    if (undoStack.length === 0) {
      showToast('No hay más acciones para deshacer', 'info');
      return;
    }
    const currentSnapshot = cloneTracks(tracksRef.current);
    const lastEntry = undoStack[undoStack.length - 1];
    const nextUndo = undoStack.slice(0, -1);

    setRedoStack((prev) => [...prev, { tracks: currentSnapshot, description: lastEntry.description }]);
    setUndoStack(nextUndo);
    lastEntry.tracks.forEach((track) => saveUserChannelFXTemplate(track.id, track.fx, accessStatus.email));
    setTracks(lastEntry.tracks);
    tracksRef.current = lastEntry.tracks;
    if (engine?.getIsPlaying()) {
      engine.seek(engine.getCurrentPlaybackPosition(), lastEntry.tracks);
    }
    showToast(`Deshecho: ${lastEntry.description}`, 'info');
  };

  const handleRedo = () => {
    if (isRecordingRef.current) return;
    if (redoStack.length === 0) {
      showToast('No hay más acciones para rehacer', 'info');
      return;
    }
    const currentSnapshot = cloneTracks(tracksRef.current);
    const nextEntry = redoStack[redoStack.length - 1];
    const nextRedo = redoStack.slice(0, -1);

    setUndoStack((prev) => [...prev, { tracks: currentSnapshot, description: nextEntry.description }]);
    setRedoStack(nextRedo);
    nextEntry.tracks.forEach((track) => saveUserChannelFXTemplate(track.id, track.fx, accessStatus.email));
    setTracks(nextEntry.tracks);
    tracksRef.current = nextEntry.tracks;
    if (engine?.getIsPlaying()) {
      engine.seek(engine.getCurrentPlaybackPosition(), nextEntry.tracks);
    }
    showToast(`Rehecho: ${nextEntry.description}`, 'info');
  };

  const undoRedoRef = useRef({ undo: handleUndo, redo: handleRedo });
  useEffect(() => {
    undoRedoRef.current = { undo: handleUndo, redo: handleRedo };
  });

  // Global Keyboard shortcuts for Undo (Ctrl+Z) and Redo (Ctrl+Y / Ctrl+Shift+Z)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) {
          e.preventDefault();
          undoRedoRef.current.redo();
        } else {
          e.preventDefault();
          undoRedoRef.current.undo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        undoRedoRef.current.redo();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Settings & FX
  const [loopSettings, setLoopSettings] = useState<LoopSettings>({
    enabled: false,
    bars: 8,
    startBar: 0,
    startSec: 0,
    endSec: 0,
  });

  const [beatFX, setBeatFX] = useState<BeatFX>({
    lowPass: 20000,
    highPass: 20,
    volume: 0.80,
  });
  const [isBeatMuted, setIsBeatMuted] = useState<boolean>(false);
  const [isRecArmed, setIsRecArmed] = useState<boolean>(false);
  const isRecArmedRef = useRef<boolean>(false);
  const setRecArmedState = useCallback((next: boolean) => {
    isRecArmedRef.current = next;
    setIsRecArmed(next);
  }, []);
  const [monitoringEnabled, setMonitoringEnabled] = useState<boolean>(false);
  const [preferPhoneMic, setPreferPhoneMic] = useState<boolean>(false);

  const beatMixRef = useRef({ beatFX, isBeatMuted });
  useEffect(() => { beatMixRef.current = { beatFX, isBeatMuted }; }, [beatFX, isBeatMuted]);
  const sessionOwnerRef = useRef<string | null | undefined>(undefined);
  const activeProjectIdRef = useRef(crypto.randomUUID());
  const cloudSaveDialogRef = useRef(false);
  const cloudSlotsRequestRef = useRef(0);
  const replacingProjectRef = useRef(false);
  const startingNewProjectRef = useRef(false);
  const [isStartingNewProject, setIsStartingNewProject] = useState(false);
  const [deletingCloudSlot, setDeletingCloudSlot] = useState<CloudProjectSlot | null>(null);
  const cloudAutoClaimSuppressedRef = useRef<string | null>(null);
  const cloudDirtyRef = useRef(false);
  const cloudConflictRef = useRef(false);
  const cloudVerificationPendingRef = useRef(false);
  const cloudCheckRequestRef = useRef<Promise<boolean> | null>(null);
  const cloudRetryAttemptsRef = useRef(0);
  const cloudRetryableRef = useRef(true);
  const cloudWorkPausedRef = useRef(false);
  const [cloudWorkPaused, setCloudWorkPaused] = useState(false);
  const setDeviceWorkingMode = useCallback((paused: boolean) => {
    cloudWorkPausedRef.current = paused;
    setCloudWorkPaused(paused);
    rememberDeviceWork(accessStatusRef.current.email, activeProjectIdRef.current, paused);
  }, []);
  const [cloudRequiresSignIn, setCloudRequiresSignIn] = useState(false);
  const [cloudNeedsCheck, setCloudNeedsCheck] = useState(false);
  const [isCheckingCloud, setIsCheckingCloud] = useState(false);
  const [cloudBackupNotice, setCloudBackupNotice] = useState('');
  const [cloudBackupDiagnostic, setCloudBackupDiagnostic] = useState('');
  const workspaceChangeRef = useRef(0);
  const localSaveRequestRef = useRef(0);
  const cloudSaveRequestRef = useRef(0);
  const [localBackupStatus, setLocalBackupStatus] = useState('Preparando respaldo…');
  const [cloudBackupStatus, setCloudBackupStatus] = useState('');
  const [startupError, setStartupError] = useState<string | null>(null);
  const [hasLocalPrevious, setHasLocalPrevious] = useState(false);
  const [recoveryNotice, setRecoveryNotice] = useState('');
  const pauseCloudVerification = useCallback((message?: string, retryable = true, code?: string, reference?: string) => {
    cloudVerificationPendingRef.current = true;
    cloudRetryableRef.current = retryable;
    setCloudRequiresSignIn(code === 'SESSION_REQUIRED');
    setCloudNeedsCheck(true);
    setCloudBackupStatus(code === 'SESSION_REQUIRED' ? 'Vuelve a iniciar sesión' : 'Nube no disponible');
    setCloudBackupNotice(message || 'No se pudo conectar con tu respaldo de cuenta. Puedes seguir trabajando y guardar una copia en este dispositivo.');
    setCloudBackupDiagnostic([code, reference && `Referencia: ${reference}`].filter(Boolean).join(' · '));
  }, []);
  async function saveStudioSession(...args: Parameters<typeof persistStudioSession>) {
    if (sessionOwnerRef.current === undefined || replacingProjectRef.current) return false;
    const request = ++localSaveRequestRef.current;
    const change = workspaceChangeRef.current;
    const owner = sessionOwnerRef.current;
    const projectId = activeProjectIdRef.current;
    setLocalBackupStatus('Guardando cambios…');
    const saved = await persistStudioSession(args[0], args[1], args[2], args[3], args[4], args[5],
      args[6] === undefined ? sessionOwnerRef.current : args[6], args[7] ?? beatMixRef.current, args[8] ?? activeProjectIdRef.current);
    if (request === localSaveRequestRef.current && owner === sessionOwnerRef.current
      && projectId === activeProjectIdRef.current && !replacingProjectRef.current) {
      setLocalBackupStatus(!saved ? 'No se pudo guardar la copia local. Descarga tu proyecto.'
        : change === workspaceChangeRef.current ? 'Copia local guardada' : 'Guardando cambios…');
    }
    return saved;
  }
  // Reconnect without reloading the tab or replacing the open audio workspace.
  const retryCloudBackup = useCallback((manual = false): Promise<boolean> => {
    if (cloudSaveDialogRef.current) return Promise.resolve(false);
    if (manual) setDeviceWorkingMode(false);
    else if (cloudWorkPausedRef.current) return Promise.resolve(false);
    if (cloudCheckRequestRef.current) return cloudCheckRequestRef.current;
    const owner = accessStatusRef.current.email;
    if (!owner || replacingProjectRef.current) return Promise.resolve(false);
    if (!navigator.onLine) {
      pauseCloudVerification('Sin conexión. Puedes seguir trabajando en este dispositivo; la cuenta se comprobará cuando vuelva la conexión.');
      return Promise.resolve(false);
    }
    const projectId = activeProjectIdRef.current;
    if (manual) cloudRetryAttemptsRef.current = 0;
    ++cloudRetryAttemptsRef.current;
    setIsCheckingCloud(true);
    const request = (async () => {
      try {
        await verifyStudioAccount(owner);
        const remote = await checkCloudProject();
        if (cloudWorkPausedRef.current || owner !== accessStatusRef.current.email || projectId !== activeProjectIdRef.current
          || replacingProjectRef.current) return false;
        setCloudProjectInfo(remote);
        if (remote.unavailable) { pauseCloudVerification(remote.message, remote.retryable, remote.code, remote.requestId); return false; }
        cloudVerificationPendingRef.current = false;
        cloudRetryAttemptsRef.current = 0;
        setCloudRequiresSignIn(false);
        setCloudBackupDiagnostic('');
        setCloudNeedsCheck(false);
        if (!canResumeCloudProject(remote, projectId)) {
          // Its relationship to the local workspace was not verified at startup.
          // Offer it for loading; never overwrite it merely because Wi-Fi returned.
          cloudConflictRef.current = true;
          setCloudBackupStatus('Cuenta conectada · Hay otro respaldo');
          setCloudBackupNotice('Puedes cargarlo o guardar este proyecto desde Proyectos. Descarga una copia para conservarlo en tu dispositivo.');
          return false;
        }
        if (sessionOwnerRef.current === owner) cloudConflictRef.current = false;
        if (!cloudConflictRef.current) {
          cloudDirtyRef.current = true;
          setCloudBackupNotice(remote.recoveryNotice || '');
          setCloudBackupStatus('Cuenta conectada. Respaldo pendiente');
        }
        return !cloudConflictRef.current;
      } catch (error) {
        if (!cloudWorkPausedRef.current && owner === accessStatusRef.current.email && projectId === activeProjectIdRef.current) {
          pauseCloudVerification(error instanceof Error ? error.message : undefined,
            error instanceof CloudConnectionError ? error.retryable : true,
            error instanceof CloudConnectionError ? error.code : undefined,
            error instanceof CloudConnectionError ? error.reference : undefined);
        }
        return false;
      } finally { setIsCheckingCloud(false); }
    })();
    cloudCheckRequestRef.current = request;
    void request.finally(() => {
      if (cloudCheckRequestRef.current === request) cloudCheckRequestRef.current = null;
    }).catch(() => {});
    return request;
  }, [pauseCloudVerification, setDeviceWorkingMode]);

  const saveProjectToCloud = useCallback(async (...args: Parameters<typeof persistCloudProject>) => {
    if (cloudSaveDialogRef.current || !hasConfirmedCloudProject(activeProjectIdRef.current)) {
      return { success: false, error: 'Elige un espacio desde Guardar en la nube.' };
    }
    if (cloudWorkPausedRef.current) return { success: false, error: 'Nube pausada. El proyecto se guarda en este dispositivo.' };
    if (replacingProjectRef.current) return { success: false, error: 'Se está cambiando de proyecto.' };
    if (cloudVerificationPendingRef.current) {
      // Reconnection belongs to the bounded timer or an explicit user action.
      // Every edit must still save locally without starting another cloud retry.
      return { success: false, error: 'Nube pendiente. Tu proyecto local se conserva.' };
    }
    if (replacingProjectRef.current) return { success: false, error: 'Se está cambiando de proyecto.' };
    if (cloudConflictRef.current) return { success: false, conflict: true, error: 'Descarga tu copia local y carga la cuenta para resolver el cambio de otra sesión.' };
    const request = ++cloudSaveRequestRef.current;
    const change = workspaceChangeRef.current;
    const owner = accessStatusRef.current.email;
    const projectId = activeProjectIdRef.current;
    cloudDirtyRef.current = true;
    setCloudBackupStatus('Respaldando en tu cuenta…');
    const result = await persistCloudProject(args[0], args[1], args[2], args[3] ?? beatMixRef.current, projectId, getCloudProjectName(projectId));
    if (request === cloudSaveRequestRef.current && owner === accessStatusRef.current.email
      && projectId === activeProjectIdRef.current && !replacingProjectRef.current) {
      cloudDirtyRef.current = !result.success || change !== workspaceChangeRef.current || isRecordingRef.current;
      cloudConflictRef.current = Boolean(result.conflict);
      if (!result.success && !result.conflict) pauseCloudVerification(result.error, result.retryable, result.code, result.requestId);
      setCloudBackupStatus(result.conflict
        ? 'El proyecto cambió en otra sesión. Descarga tu copia antes de cargar la cuenta.'
        : cloudDirtyRef.current ? 'Respaldo de cuenta pendiente. Tu copia local se conserva.'
        : 'Respaldo de cuenta actualizado');
    }
    return result;
  }, [pauseCloudVerification]);
  function restoreBeatMix(mix: { beatFX?: BeatFX; isBeatMuted?: boolean }) {
    if (mix.beatFX) setBeatFX(mix.beatFX);
    else setBeatFX(previous => ({ ...previous, lowPass: 20000, highPass: 20 }));
    setIsBeatMuted(mix.isBeatMuted ?? false);
    beatMixRef.current = { beatFX: mix.beatFX ?? beatMixRef.current.beatFX, isBeatMuted: mix.isBeatMuted ?? false };
  }

  // Notification / Toast
  const [toastMessage, setToastMessage] = useState<{
    text: string;
    type: 'info' | 'success' | 'error';
  } | null>(null);
  const [isExporting] = useState<boolean>(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current);
  }, []);

  const showToast = useCallback((text: string, type: 'info' | 'success' | 'error' = 'info') => {
    if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current);
    setToastMessage({ text, type });
    toastTimerRef.current = setTimeout(() => {
      toastTimerRef.current = null;
      setToastMessage(null);
    }, Math.min(10000, Math.max(4500, text.length * 45)));
  }, []);
  useEffect(() => {
    showToastRef.current = showToast;
  }, [showToast]);

  const monitorConfirmedRef = useRef(false);

  const handleToggleMonitoring = useCallback(() => {
    const next = !monitoringEnabled;
    if (next && isMobileDevice && !hasExternalInterface && !monitorConfirmedRef.current) {
      const ok = typeof window === 'undefined'
        ? true
        : window.confirm('Usa audífonos antes de activar el monitoreo en vivo para evitar acople (pitido) con el altavoz del teléfono. ¿Activar monitoreo?');
      if (!ok) return;
      monitorConfirmedRef.current = true;
    }
    setMonitoringEnabled(next);
    if (engine) {
      engine.setMonitoringEnabled(next);
      // Open live input preview immediately when enabling monitoring while idle so the artist hears themselves right away
      if (next && !isRecordingRef.current) {
        void engine.startInputPreview().then((started) => {
          if (started) setInputPreviewActive(true);
        });
      }
    }
    if (next) {
      if (bluetoothSyncEnabled) {
        showToast(
          'Monitoreo directo ACTIVO. Aviso: audífonos Bluetooth añaden retraso por antena; usa cable o interfaz para latencia mínima.',
          'info'
        );
      } else {
        showToast(
          'Monitoreo directo ACTIVO (voz natural, sin compresión y mínima latencia).',
          'info'
        );
      }
    } else {
      showToast('Monitoreo en vivo DESACTIVADO.', 'info');
    }
  }, [monitoringEnabled, bluetoothSyncEnabled, isMobileDevice, hasExternalInterface, engine, showToast]);

  const handleTogglePhoneMic = useCallback(() => {
    const next = !preferPhoneMic;
    setPreferPhoneMic(next);
    if (engine) {
      engine.setPreferPhoneMic(next);
    }
    showToast(
      next
        ? 'Modo MIC DEL TELÉFONO activo: Canta hacia la parte inferior del móvil.'
        : 'Modo MIC DE AUDÍFONOS / AUTOMÁTICO activo.',
      'info'
    );
  }, [preferPhoneMic, engine, showToast]);

  // Studio Access & Subscription state
  const [accessStatus, setAccessStatus] = useState<{
    isDemo: boolean;
    isLoggedIn: boolean;
    hasActivePass: boolean;
    daysRemaining: number;
    expiresAt: string | null;
    email: string | null;
    name: string;
  }>({
    isDemo: true,
    isLoggedIn: false,
    hasActivePass: false,
    daysRemaining: 0,
    expiresAt: null,
    email: null,
    name: 'Artista',
  });
  const accessStatusRef = useRef(accessStatus);
  useEffect(() => {
    accessStatusRef.current = accessStatus;
  }, [accessStatus]);

  const [isUnlockModalOpen, setIsUnlockModalOpen] = useState(false);
  // Preserve entered form data when closing/reopening, without loading the
  // account dialog during startup. Render-time adjustment avoids an extra effect.
  const [unlockWasOpened, setUnlockWasOpened] = useState(false);
  if (isUnlockModalOpen && !unlockWasOpened) setUnlockWasOpened(true);
  const [unlockModalReason, setUnlockModalReason] = useState<'export' | 'tracks' | 'general'>('general');

  const accessRequestRef = useRef<Promise<string | null> | null>(null);
  const allowAccountChangeRef = useRef(false);
  const refreshStudioAccess = useCallback((allowAccountChange = false) => {
    if (allowAccountChange) allowAccountChangeRef.current = true;
    if (accessRequestRef.current) return accessRequestRef.current;
    const request = (async () => {
      let res: Response | undefined;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          res = await fetchAuth('/api/studio/access', { cache: 'no-store' });
        } catch (error) {
          if (attempt === 1) throw error;
          await new Promise(resolve => setTimeout(resolve, 500));
          continue;
        }
        if (attempt === 0 && (res.status === 429 || res.status >= 500)) {
          await new Promise(resolve => setTimeout(resolve, 500));
          continue;
        }
        break;
      }
      if (!res) throw new Error('No se pudo verificar tu cuenta. Reintenta para recuperar el proyecto correcto.');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.code === 'SESSION_REQUIRED') pauseCloudVerification(data.error, false, data.code);
        throw new Error(data.error || 'No se pudo verificar tu cuenta. Reintenta para recuperar el proyecto correcto.');
      }
      const email = data.email?.trim().toLowerCase() || null;
      let localSessionOwner = email;
      if (sessionOwnerRef.current !== undefined && sessionOwnerRef.current !== email) {
        if (!allowAccountChangeRef.current) {
          throw new Error('La cuenta cambió. Descarga tu proyecto y vuelve a abrir Studio.');
        }
        const previousOwner = sessionOwnerRef.current;
        const settings = sessionSettingsRef.current;
        const saved = await persistStudioSession(tracksRef.current, currentBeatRef.current, settings.loopSettings,
          settings.currentTime, settings.beatVolume, activeViewRef.current, previousOwner,
          beatMixRef.current, activeProjectIdRef.current);
        if (!saved) throw new Error('No se pudo proteger tu proyecto actual en este dispositivo. Descárgalo antes de cambiar de cuenta.');
        // When a guest signs in, re-key the existing local session in one
        // IndexedDB transaction instead of storing a second copy of all audio.
        // If the account already has a local project, leave this active project
        // in its guest scope so recording can continue without overwriting it.
        if (previousOwner === null && email) {
          const moved = await moveStudioSession(previousOwner, email);
          if (moved) localSessionOwner = email;
          else {
            localSessionOwner = previousOwner;
            cloudConflictRef.current = true;
            setCloudBackupStatus('Tu proyecto local se conserva. Hay datos guardados para esta cuenta; cárgalos o descarga una copia antes de reemplazarlos.');
          }
        } else {
          localSessionOwner = previousOwner;
          cloudConflictRef.current = true;
          setCloudBackupStatus('Tu proyecto local se conserva bajo la cuenta anterior. Descárgalo antes de cambiarlo.');
        }
      }
      sessionOwnerRef.current = localSessionOwner;
      setSessionStorageUser(localSessionOwner);
      setCloudProjectUser(email);
      const deviceWork = prefersDeviceWork(email, activeProjectIdRef.current);
      cloudWorkPausedRef.current = deviceWork;
      setCloudWorkPaused(deviceWork);
      // A failed query is not proof that the account has no project.
      cloudVerificationPendingRef.current = Boolean(email);
      cloudRetryAttemptsRef.current = 0;
      cloudRetryableRef.current = true;
      setCloudRequiresSignIn(false);
      setCloudNeedsCheck(Boolean(email));
      if (!email) {
        setCloudBackupNotice('');
        setCloudBackupStatus(typeof data.serviceMessage === 'string' ? data.serviceMessage : '');
      }
      if (allowAccountChangeRef.current && !deviceWork) {
        try {
          const remote = await checkCloudProject();
          setCloudProjectInfo(remote);
          if (remote.unavailable) {
            pauseCloudVerification(remote.message, remote.retryable, remote.code, remote.requestId);
          } else {
            cloudVerificationPendingRef.current = false;
            setCloudNeedsCheck(false);
            setCloudBackupNotice('');
          }
          if (remote.hasProject && !canResumeCloudProject(remote, activeProjectIdRef.current)) {
            cloudConflictRef.current = true;
            setCloudBackupStatus('Hay un respaldo en esta cuenta. Cárgalo o conserva tu proyecto local antes de sincronizar.');
          } else if (localSessionOwner === email && !remote.unavailable) {
            cloudConflictRef.current = false;
            setCloudBackupStatus('Cuenta conectada');
          }
        } catch (error) {
          pauseCloudVerification(error instanceof Error ? error.message : undefined);
        }
      }
      const next = {
        isDemo: data.isDemo, isLoggedIn: Boolean(data.isLoggedIn || email), hasActivePass: data.hasActivePass,
        daysRemaining: data.daysRemaining || 0, expiresAt: data.expiresAt, email, name: data.name || 'Artista',
      };
      if (next.email !== accessStatusRef.current.email) {
        // Invalidate the gallery before committing another account's identity.
        ++cloudGalleryRequestRef.current;
        cloudGalleryOpenRef.current = false;
        setShowCloudGallery(false);
        setCloudGallerySlots(null);
        setCloudGalleryError('');
        setCloudGalleryLoading(false);
      }
      accessStatusRef.current = next;
      setAccessStatus(next);
      return email;
    })();
    accessRequestRef.current = request;
    void request.finally(() => {
      if (accessRequestRef.current === request) {
        accessRequestRef.current = null;
        allowAccountChangeRef.current = false;
      }
    }).catch(() => {});
    return request;
  }, [pauseCloudVerification]);

  const handleLogout = useCallback(async () => {
    try {
      // Signing out before recovery is allowed, but initial empty tracks must
      // never replace the account's existing backup.
      if (startupResolvedRef.current) {
        if (engine?.getIsRecording()) await engine.stopRecording();
        const settings = sessionSettingsRef.current;
        if (!await saveStudioSession(tracksRef.current, currentBeatRef.current, settings.loopSettings, settings.currentTime, settings.beatVolume, activeViewRef.current)) {
          showToast('Guarda una copia del proyecto antes de cerrar sesión.', 'error'); return;
        }
        if (accessStatusRef.current.isLoggedIn) await saveProjectToCloud(tracksRef.current, currentBeatRef.current, settings.loopSettings);
      }
      const { error } = await signOutClient();
      if (error) throw error;
      setSessionStorageUser(null);
      setAccessStatus({
        isDemo: true,
        isLoggedIn: false,
        hasActivePass: false,
        daysRemaining: 0,
        expiresAt: null,
        email: null,
        name: 'Artista',
      });
      showToast('Sesión cerrada. Memoria desconectada.', 'info');
      // Reload window so audio context and session re-initialize cleanly for fresh state
      window.location.reload();
    } catch (logoutErr) {
      console.error('Error during logout:', logoutErr);
      showToast('Error al cerrar sesión', 'error');
    }
  }, [engine, showToast, saveProjectToCloud]);

  // Two retained cloud projects per account: current and previous.
  const [cloudProjectInfo, setCloudProjectInfo] = useState<CloudProjectCheckResult | null>(null);
  const cloudProjectInfoRef = useRef<CloudProjectCheckResult | null>(null);
  useEffect(() => {
    cloudProjectInfoRef.current = cloudProjectInfo;
  }, [cloudProjectInfo]);
  const [isSavingCloud, setIsSavingCloud] = useState<boolean>(false);
  const [showCloudSaveDialog, setShowCloudSaveDialog] = useState(false);
  const [showCloudGallery, setShowCloudGallery] = useState(false);
  const [cloudGallerySlots, setCloudGallerySlots] = useState<CloudProjectSlotInfo[] | null>(null);
  const [cloudGalleryLoading, setCloudGalleryLoading] = useState(false);
  const [cloudGalleryError, setCloudGalleryError] = useState('');
  const [cloudGalleryRequiresSignIn, setCloudGalleryRequiresSignIn] = useState(false);
  const cloudGalleryOpenRef = useRef(false);
  const cloudGalleryRequestRef = useRef(0);
  const [cloudSaveSlots, setCloudSaveSlots] = useState<CloudProjectSlotInfo[] | null>(null);
  const [cloudSaveSlotsLoading, setCloudSaveSlotsLoading] = useState(false);
  const [cloudSaveError, setCloudSaveError] = useState('');
  const [isSavingDevice, setIsSavingDevice] = useState<boolean>(false);
  const [isSavingAndExiting, setIsSavingAndExiting] = useState<boolean>(false);
  const [isLoadingCloud, setIsLoadingCloud] = useState<boolean>(false);
  const [isOpeningDeviceProject, setIsOpeningDeviceProject] = useState(false);
  const [dismissExpirationBanner, setDismissExpirationBanner] = useState<boolean>(false);

  const refreshCloudProjectStatus = useCallback(async () => {
    try {
      const status = await checkCloudProject();
      setCloudProjectInfo(status);
      if (!status.unavailable && hasConfirmedCloudProject(activeProjectIdRef.current)
        && !canResumeCloudProject(status, activeProjectIdRef.current)) {
        cloudConflictRef.current = true;
        setCloudBackupStatus('El espacio cambió en otra sesión');
        setCloudBackupNotice('Tu copia local se conserva. Elige de nuevo un espacio antes de reemplazarlo.');
      }
      if (status.expired) {
        showToast(status.message || 'Tu proyecto en la nube fue eliminado porque tu suscripción expiró.', 'error');
      }
    } catch (err) {
      console.warn('Error checking cloud project:', err);
    }
  }, [showToast]);


  useEffect(() => {
    if (!cloudNeedsCheck || !isStartupResolved || cloudWorkPaused) return;
    const retry = () => {
      if (navigator.onLine && !document.hidden) void retryCloudBackup().catch(() => {});
    };
    const retryBounded = () => {
      if (shouldRetryCloud(cloudRetryAttemptsRef.current, cloudRetryableRef.current, navigator.onLine)) retry();
    };
    const timer = setInterval(retryBounded, 15000);
    window.addEventListener('online', retryBounded);
    document.addEventListener('visibilitychange', retryBounded);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', retryBounded);
      document.removeEventListener('visibilitychange', retryBounded);
    };
  }, [cloudNeedsCheck, isStartupResolved, cloudWorkPaused, retryCloudBackup]);

  // Modals state
  const [activeFXTrackId, setActiveFXTrackId] = useState<VocalTrackId | null>(null);
  const [activePresetTrackId, setActivePresetTrackId] = useState<VocalTrackId | null>(null);
  const [showBeatFXModal, setShowBeatFXModal] = useState<boolean>(false);
  const [showLoopModal, setShowLoopModal] = useState<boolean>(false);
  const [showLoadBeatModal, setShowLoadBeatModal] = useState<boolean>(false);
  const [showExportModal, setShowExportModal] = useState<boolean>(false);

  // Open beat selector directly on an empty workspace; existing projects open directly.
  useEffect(() => {
    if (!isStartupResolved || !needsFirstBeat) return;
    const timer = setTimeout(() => {
      setNeedsFirstBeat(false);
      setShowLoadBeatModal(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [isStartupResolved, needsFirstBeat]);

  // Initialize AudioEngine
  const sessionSettingsRef = useRef({ loopSettings, currentTime, beatVolume: beatFX.volume });
  useEffect(() => {
    sessionSettingsRef.current = { loopSettings, currentTime, beatVolume: beatFX.volume };
    currentBeatRef.current = currentBeat;
    activeViewRef.current = activeView;
    isRecordingRef.current = isRecording;
  }, [loopSettings, currentTime, beatFX.volume, currentBeat, activeView, isRecording]);

  useEffect(() => {
    tracksRef.current = tracks;
  }, [tracks]);

  const startupCallbacksRef = useRef<{
    clearActiveProjectBackup: () => Promise<boolean>;
    handleSelectBeat: (beat: BeatData) => Promise<void>;
    pushUndoSnapshot: (description: string) => void;
    refreshCloudProjectStatus: () => Promise<void>;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const audioEngine = new AudioEngine({
      onTimeUpdate: (time) => {
        setCurrentTime(time);
      },
      onAudioStateChange: (status) => {
        if (!cancelled) setAudioHealth(status);
      },
      onPlaybackEnded: () => {
        setIsPlaying(false);
        if (audioEngine.getIsRecording()) {
          audioEngine.stopRecording();
        }
      },
      onCountInBeat: (beat) => {
        setCountInBeat(beat);
      },
      onRecordingCheckpoint: (checkpoint) => {
        const key = getSessionStorageKey(sessionOwnerRef.current);
        const projectId = activeProjectIdRef.current;
        void appendRecordingCheckpoint(key, { ...checkpoint, projectId }).then(saved => {
          if (isRecordingRef.current && key === getSessionStorageKey(sessionOwnerRef.current)
            && projectId === activeProjectIdRef.current) {
            setLocalBackupStatus(saved ? 'Voz en curso protegida en este dispositivo' : 'No se pudo proteger la voz. Detén y descarga tu proyecto.');
          }
        });
      },
      onRecordingFinished: (trackId, buffer, waveform, explicitOffset, takeId) => {
        const stillRecording = audioEngine.getIsRecording();
        setIsRecording(stillRecording);
        isRecordingRef.current = stillRecording;
        if (!stillRecording) {
          isRecArmedRef.current = false;
          setIsRecArmed(false);
        }
        setActiveRecordingTrackId(audioEngine.getRecordingTrackId());
        setIsPlaying(audioEngine.getIsPlaying());
        startupCallbacksRef.current?.pushUndoSnapshot('Grabación de voz');
        const start = Math.max(0, explicitOffset ?? audioEngine.getRecordingStartBeatTime());
        const ctx = audioEngine.getAudioContext();
        if (!ctx) return;
        const clip: VocalClip = {
          id: takeId || `clip-${trackId}-${crypto.randomUUID()}`,
          buffer,
          sourceBuffer: buffer,
          sourceOffsetSec: 0,
          sourceDurationSec: buffer.duration,
          timeStretchRatio: 1,
          fadeInSec: 0,
          fadeOutSec: 0,
          tunedBuffer: null,
          startBeatOffset: start,
          duration: buffer.duration,
          waveformSample: waveform,
          name: 'Toma',
          isLocked: false,
        };
        const updated = tracksRef.current.map(track => track.id === trackId
          ? withTrackClips(track, punchInClips(ctx, getTrackClips(track), clip)) : track);
        tracksRef.current = updated;
        setTracks(updated);
        const name = updated.find(track => track.id === trackId)?.name ?? trackId;
        showToast(`Toma grabada en ${name}.`, 'success');
        {
          const settings = sessionSettingsRef.current;
          const owner = sessionOwnerRef.current;
          const projectId = activeProjectIdRef.current;
          void (async () => {
            const saved = await saveStudioSession(updated, currentBeatRef.current, settings.loopSettings,
              settings.currentTime, settings.beatVolume, activeViewRef.current);
            if (owner !== sessionOwnerRef.current || projectId !== activeProjectIdRef.current || replacingProjectRef.current) return;
            if (accessStatusRef.current.isLoggedIn && !cloudWorkPausedRef.current && !cloudVerificationPendingRef.current) {
              const info = cloudProjectInfoRef.current;
              const autoClaimSuppressed = cloudAutoClaimSuppressedRef.current === projectId;
              if (!autoClaimSuppressed && !hasConfirmedCloudProject(projectId) && info && !info.unavailable) {
                if (!info.hasActiveProject && !info.hasProject) {
                  selectCloudProjectSlot('active', null);
                  confirmCloudProject(projectId, '');
                  cloudConflictRef.current = false;
                } else if (!info.hasPreviousProject) {
                  selectCloudProjectSlot('previous', null);
                  confirmCloudProject(projectId, '');
                  cloudConflictRef.current = false;
                }
              }
              if (hasConfirmedCloudProject(projectId) && !cloudConflictRef.current) {
                const result = await saveProjectToCloud(tracksRef.current, currentBeatRef.current, sessionSettingsRef.current.loopSettings);
                if (result.success) {
                  void startupCallbacksRef.current?.refreshCloudProjectStatus();
                  return;
                }
              }
            }
            if (saved) return;
            showToast('La toma quedó en Studio, pero no se pudo respaldar. Descarga el archivo del proyecto antes de cerrar o recargar.', 'error');
          })();
        }
      },
      onRecordingAborted: () => {
        isRecordingRef.current = false;
        isRecArmedRef.current = false;
        setIsRecording(false);
        setIsRecArmed(false);
        setActiveRecordingTrackId(null);
        setIsPlaying(audioEngine.getIsPlaying());
        setCountInBeat(0);
      },
      onError: (msg) => {
        isRecordingRef.current = false;
        isRecArmedRef.current = false;
        setIsRecording(false);
        setIsRecArmed(false);
        setActiveRecordingTrackId(null);
        setIsPlaying(audioEngine.getIsPlaying());
        setCountInBeat(0);
        showToast(msg, 'error');
      },
    });

    setEngine(audioEngine);

    // Restore only the open project; keep the library as lightweight metadata.
    (async () => {
      try {
        const pendingGalleryBeat = consumePendingGalleryBeat();
        const owner = await refreshStudioAccess();
        if (cancelled) return;
        const audioCtx = await audioEngine.ensureAudioContext({ resume: false });
        if (cancelled) return;

        const openStartupProject = async (session: {
          tracks: VocalTrack[];
          beat: BeatData | null;
          catalogBeatId?: string | null;
          beatVolume?: number;
          loopSettings?: LoopSettings;
          beatFX?: BeatFX;
          isBeatMuted?: boolean;
          currentTime?: number;
          activeView?: 'studio' | 'editor';
        }) => {
          let resolvedBeat = session.beat;
          if ((!resolvedBeat || !resolvedBeat.buffer || resolvedBeat.buffer.length <= 1) && !pendingGalleryBeat) {
            const catId = getCatalogBeatId(resolvedBeat?.id, resolvedBeat?.catalogBeatId ?? session.catalogBeatId);
            if (catId) {
              const fetched = await fetchCatalogBeatById(audioCtx, catId);
              if (cancelled) return;
              if (fetched) resolvedBeat = fetched;
            }
          }
          const defaults = applyUserFXTemplatesToTracks(initialTracks, resolvedBeat, owner);
          const mergedTracks = defaults.map(track => session.tracks.find(saved => saved.id === track.id) || track);
          const customTracks = session.tracks.filter(track => !initialTracks.some(initial => initial.id === track.id));
          // Saved project FX take precedence over templates from other sessions.
          const finalTracks = [...mergedTracks, ...customTracks];
          const nextLoop = session.loopSettings || sessionSettingsRef.current.loopSettings;
          const nextMix = {
            beatFX: session.beatFX || { lowPass: 20000, highPass: 20, volume: session.beatVolume ?? 1 },
            isBeatMuted: session.isBeatMuted ?? false,
          };
          const nextTime = session.currentTime ?? 0;
          const nextView = pendingGalleryBeat ? 'studio' : (session.activeView || 'studio');
          setCurrentBeat(resolvedBeat);
          currentBeatRef.current = resolvedBeat;
          audioEngine.setBeat(resolvedBeat);
          setBeatFX(nextMix.beatFX);
          setIsBeatMuted(nextMix.isBeatMuted);
          beatMixRef.current = nextMix;
          setTracks(finalTracks);
          tracksRef.current = finalTracks;
          setLoopSettings(nextLoop);
          audioEngine.setLoopSettings(nextLoop);
          setCurrentTime(nextTime);
          // A suspended context can be positioned without requesting playback.
          if (nextTime) audioEngine.seek(nextTime, finalTracks);
          setActiveView(nextView);
          activeViewRef.current = nextView;
          sessionSettingsRef.current = { loopSettings: nextLoop, currentTime: nextTime, beatVolume: nextMix.beatFX.volume };
          // Commit interrupted-take recovery using the restored mix, never stale UI state.
          await saveStudioSession(finalTracks, resolvedBeat, nextLoop, nextTime,
            nextMix.beatFX.volume, nextView, owner, nextMix);
          if (cancelled) return;
          if (!resolvedBeat && !pendingGalleryBeat) setShowLoadBeatModal(true);
        };

        // Restore the verified owner's project without a startup confirmation.
        let hasPreviousSession = false;
        let cloudCheck: CloudProjectCheckResult | null = null;

        const recoveredSession = await restoreRecoverableStudioSession(audioCtx, owner, initialTracks);
        const lastSession = recoveredSession.session;
        if (lastSession?.projectId) activeProjectIdRef.current = lastSession.projectId;
        if (lastSession) alignCloudProjectSelection(activeProjectIdRef.current);
        const deviceWork = Boolean(lastSession && prefersDeviceWork(owner, activeProjectIdRef.current));
        cloudWorkPausedRef.current = deviceWork;
        setCloudWorkPaused(deviceWork);
        setHasLocalPrevious(await hasPreviousStudioSession(owner));
        if (lastSession?.losses.length) setRecoveryNotice(`Se perdió audio local (${lastSession.losses.length}). Se recuperó lo disponible.`);
        if (recoveredSession.recovered) {
          setLocalBackupStatus('Se rescató una grabación interrumpida');
        }
        if (recoveredSession.pending) setRecoveryNotice(previous => [previous,
          'Hay fragmentos pendientes conservados en este dispositivo. No se han eliminado.'].filter(Boolean).join(' '));

        if (owner && !deviceWork) {
          const projectId = activeProjectIdRef.current;
          const localTimestamp = lastSession?.timestamp;
          const verifyAccount = async (): Promise<CloudProjectCheckResult | null> => {
            try {
              // Revalidate the same account before checking its cloud project.
              // A stale auth cookie must not leave startup showing “Conectando…” forever.
              await verifyStudioAccount(owner);
              const remote = await checkCloudProject();
              if (cancelled || cloudWorkPausedRef.current || owner !== accessStatusRef.current.email
                || projectId !== activeProjectIdRef.current || replacingProjectRef.current) return null;
              setCloudProjectInfo(remote);
              if (remote.unavailable) { pauseCloudVerification(remote.message, remote.retryable, remote.code, remote.requestId); return remote; }
              cloudVerificationPendingRef.current = false;
              setCloudNeedsCheck(false);
              setCloudBackupNotice(remote.recoveryNotice || '');
              if (remote.hasProject && localTimestamp !== undefined && !canResumeCloudProject(remote, projectId)) {
                // A late account response must never replace the open local audio.
                cloudConflictRef.current = true;
                const remoteIsOlder = Boolean(remote.projectMeta?.savedAt && remote.projectMeta.savedAt < localTimestamp);
                setCloudBackupStatus(
                  remoteIsOlder
                    ? 'Tu proyecto local es más reciente que la copia en tu cuenta. Tu proyecto local se conserva.'
                    : 'Hay una copia más reciente en tu cuenta. Tu proyecto local se conserva.'
                );
              } else if (!cloudConflictRef.current) {
                setCloudBackupStatus('Cuenta conectada');
                const localHasClips = Boolean(lastSession?.tracks?.some(t => getTrackClips(t).length > 0));
                if (!remote.hasProject && !remote.hasActiveProject && !remote.hasPreviousProject && localHasClips && !hasConfirmedCloudProject(projectId)) {
                  selectCloudProjectSlot('active', null);
                  confirmCloudProject(projectId, '');
                  cloudDirtyRef.current = true;
                  setTimeout(() => {
                    if (!cancelled && !cloudWorkPausedRef.current && projectId === activeProjectIdRef.current) {
                      void saveProjectToCloud(tracksRef.current, currentBeatRef.current, sessionSettingsRef.current.loopSettings).then(res => {
                        if (res.success) void startupCallbacksRef.current?.refreshCloudProjectStatus();
                      }).catch(() => {});
                    }
                  }, 300);
                }
              }
              return remote;
            } catch (error) {
              if (!cancelled && !cloudWorkPausedRef.current && owner === accessStatusRef.current.email
                && projectId === activeProjectIdRef.current && !replacingProjectRef.current) {
                pauseCloudVerification(error instanceof Error ? error.message : undefined,
                  error instanceof CloudConnectionError ? error.retryable : true,
                  error instanceof CloudConnectionError ? error.code : undefined,
                  error instanceof CloudConnectionError ? error.reference : undefined);
              }
              return null;
            }
          };
          if (lastSession || pendingGalleryBeat) {
            // The verified owner's local project or selected gallery beat can open while the account reconnects.
            // Pending verification still prevents cloud writes or backup deletion.
            setIsCheckingCloud(true);
            setCloudBackupStatus('Conectando con tu cuenta…');
            const request = verifyAccount().then(remote => Boolean(remote && !remote.unavailable && !cloudConflictRef.current));
            cloudCheckRequestRef.current = request;
            void request.finally(() => {
              if (cloudCheckRequestRef.current === request) {
                cloudCheckRequestRef.current = null;
                if (!cancelled) setIsCheckingCloud(false);
              }
            }).catch(() => {});
          } else {
            cloudCheck = await verifyAccount();
          }
        }
        if (cancelled) return;
        if (lastSession) {
          hasPreviousSession = true;
          await openStartupProject({ ...lastSession, beat: lastSession.beat || null });
        } else {
          // Use the query already made above. An unavailable account pauses
          // cloud writes while the device workspace and beat library still open.
          try {
            if (cloudCheck?.hasProject) {
              const cloudData = await loadProjectFromCloud(audioCtx);
              if (cancelled) return;
              if (cloudData) {
                activeProjectIdRef.current = cloudData.projectId;
                selectCloudProjectSlot(cloudData.slot, cloudData.revision);
                confirmCloudProject(cloudData.projectId, cloudData.revision);
                rememberCloudProjectName(cloudData.projectId, cloudData.projectName);
                if (cloudData.losses.length) setRecoveryNotice(`Se perdió audio de la nube (${cloudData.losses.length}). Se recuperó lo disponible.`);
                const cloudTakes = (cloudData.tracks || []).reduce(
                  (acc, t) => acc + (t.clips?.length || (t.buffer ? 1 : 0)),
                  0
                );
                let cloudBeat: BeatData | null = null;
                const customBuf = cloudData.beatData?.customBeatBuffer;
                if (cloudData.beatData && customBuf) {
                  const b = cloudData.beatData;
                  cloudBeat = {
                    id: b.id || `custom-${Date.now()}`,
                    catalogBeatId: getCatalogBeatId(b.id, b.catalogBeatId),
                    title: b.title || 'Mi Beat Guardado',
                    producer: b.producer || 'Custom Beat',
                    genre: b.genre,
                    bpm: b.bpm || 140,
                    key: b.key || 'C',
                    scale: b.scale || 'Menor',
                    duration: customBuf.duration,
                    buffer: customBuf,
                    artworkGradient: b.artworkGradient || 'linear-gradient(135deg, #1e1b4b 0%, #312e81 50%, #4338ca 100%)',
                    isCustomUpload: Boolean(b.isCustomUpload),
                    waveformSample: b.waveformSample,
                    detectedBpm: b.detectedBpm,
                    detectedKey: b.detectedKey,
                    isLocked: true,
                  };
                }

                if (!cloudBeat && cloudData.beatData?.id) {
                  cloudBeat = await loadSavedBeat(audioCtx, cloudData.beatData.id);
                  if (cancelled) return;
                }
                if (!cloudBeat && cloudData.beatData) {
                  const catId = getCatalogBeatId(cloudData.beatData.id, cloudData.beatData.catalogBeatId);
                  if (catId) {
                    cloudBeat = await fetchCatalogBeatById(audioCtx, catId);
                    if (cancelled) return;
                  }
                }
                if (cloudTakes > 0 || cloudBeat) {
                  hasPreviousSession = true;
                  await openStartupProject({
                    tracks: cloudData.tracks || [],
                    beat: cloudBeat,
                    catalogBeatId: getCatalogBeatId(cloudData.beatData?.id, cloudData.beatData?.catalogBeatId),
                    loopSettings: cloudData.loopSettings,
                    beatFX: cloudData.beatFX,
                    isBeatMuted: cloudData.isBeatMuted,
                  });
                }
              }
            }
          } catch (cloudErr) {
            if (cancelled) return;
            console.warn('Account backup could not be restored at startup:', cloudErr);
            pauseCloudVerification(cloudErr instanceof Error ? cloudErr.message : undefined,
              cloudErr instanceof CloudConnectionError ? cloudErr.retryable : true,
              cloudErr instanceof CloudConnectionError ? cloudErr.code : undefined);
          }


        }

        if (cancelled) return;
        setNeedsFirstBeat(!hasPreviousSession && !pendingGalleryBeat);
        setIsStartupResolved(true);

        if (pendingGalleryBeat) {
          const targetBeatId = `catalog-${pendingGalleryBeat.id}`;
          const alreadyOpenSameBeat = currentBeatRef.current?.id === targetBeatId && Boolean(currentBeatRef.current?.buffer && currentBeatRef.current.buffer.length > 1);
          if (!alreadyOpenSameBeat) {
            const existingHasTakes = tracksRef.current.some(t => getTrackClips(t).length > 0);
            if (existingHasTakes && currentBeatRef.current && currentBeatRef.current.id !== targetBeatId) {
              const archived = await archiveSavedStudioSession(owner, true);
              if (archived.success) {
                setHasLocalPrevious(Boolean(archived.hasPrevious));
                await startupCallbacksRef.current?.clearActiveProjectBackup();
                activeProjectIdRef.current = crypto.randomUUID();
                alignCloudProjectSelection(activeProjectIdRef.current);
                const cleanTracks = applyUserFXTemplatesToTracks(
                  initialTracks.map(track => ({
                    ...track,
                    buffer: null,
                    clips: [],
                    duration: 0,
                    startBeatOffset: 0,
                    waveformSample: undefined,
                    tunedBuffer: null,
                  })),
                  null,
                  owner
                );
                setTracks(cleanTracks);
                tracksRef.current = cleanTracks;
                setCurrentTime(0);
                showToast('Tu grabación anterior quedó protegida en "Abrir grabación anterior".', 'info');
              }
            }
            const initialGalleryBeat: BeatData = {
              id: targetBeatId,
              catalogBeatId: pendingGalleryBeat.id,
              title: pendingGalleryBeat.title,
              producer: 'RGODBEAT',
              genre: pendingGalleryBeat.genre,
              bpm: pendingGalleryBeat.bpm || 140,
              key: pendingGalleryBeat.key || 'C minor',
              scale: pendingGalleryBeat.key?.toLowerCase().includes('m') && !pendingGalleryBeat.key?.toLowerCase().includes('maj') ? 'Menor' : 'Mayor',
              duration: 0,
              buffer: audioCtx.createBuffer(2, 1, audioCtx.sampleRate),
              artworkGradient: 'linear-gradient(135deg, #1d102e 0%, #121018 50%, #09080d 100%)',
              coverUrl: pendingGalleryBeat.coverUrl,
            };
            currentBeatRef.current = initialGalleryBeat;
            setCurrentBeat(initialGalleryBeat);
            const adaptedTracks = adaptTracksTonalityToBeat(tracksRef.current, initialGalleryBeat);
            setTracks(adaptedTracks);
            tracksRef.current = adaptedTracks;
            if (!cancelled && pendingGalleryBeat.previewUrl) {
              void (async () => {
                try {
                  const res = await fetch(pendingGalleryBeat.previewUrl!);
                  if (!res.ok || cancelled) return;
                  const arrayBuffer = await res.arrayBuffer();
                  if (cancelled) return;
                  const decodedBuffer = await audioCtx.decodeAudioData(arrayBuffer);
                  if (cancelled) return;
                  const waveform = extractWaveformPeaks(decodedBuffer, WAVEFORM_SAMPLE_COUNT);
                  const galleryBeat: BeatData = {
                    ...initialGalleryBeat,
                    duration: decodedBuffer.duration,
                    buffer: decodedBuffer,
                    waveformSample: waveform,
                  };
                  await startupCallbacksRef.current?.handleSelectBeat(galleryBeat);
                } catch (err) {
                  console.warn('Could not auto-load gallery beat audio:', err);
                }
              })();
            }
          }
        }

        // Only lightweight library metadata lives in React state. The open
        // project's beat/voices were restored above; no unrelated audio or demos.
        const storedBeats = await listSavedBeats();
        if (cancelled) return;
        setSavedCustomBeats(storedBeats);
      } catch (err) {
        console.error('Initial project/library restore error:', err);
        setStartupError(err instanceof Error ? err.message : 'No se pudo recuperar el respaldo. Se conserva sin modificar.');
      }
    })();

    return () => {
      cancelled = true;
      audioEngine.dispose();
    };
  }, [showToast, refreshStudioAccess, pauseCloudVerification, saveProjectToCloud]);

  useEffect(() => {
      if (engine) tracks.forEach(track => engine.updateVocalFX(track, tracks));
  }, [tracks, engine]);

  // Debounce tuning and merge only results for the same raw clip and settings.
  // A completed older job must never restore a deleted clip or overwrite a newer edit.
  const tuneKey = (track: VocalTrack) => JSON.stringify(track.fx.tune);
  const tuneSignature = tracks.map(track => `${track.id}:${tuneKey(track)}:${getTrackClips(track).map(clip => `${clip.id}:${clip.buffer.length}:${clip.buffer.sampleRate}`).join(',')}`).join('|');
  useEffect(() => {
    if (!engine || isRecording) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        for (const track of tracksRef.current) {
          const job = { ...track, clips: getTrackClips(track).map(clip => ({ ...clip })) };
          if (!job.fx.tune.enabled || job.fx.tune.speed <= 0.01 || !job.clips.length) continue;
          await engine.updateTuneForTrack(job, controller.signal);
          if (controller.signal.aborted) return;
          const updated = tracksRef.current.map(current => {
            if (current.id !== job.id || tuneKey(current) !== tuneKey(job)) return current;
            const clips = getTrackClips(current).map(clip => {
              const result = job.clips.find(candidate => candidate.id === clip.id && candidate.buffer === clip.buffer);
              return result ? { ...clip, tunedBuffer: result.tunedBuffer } : clip;
            });
            return withTrackClips(current, clips);
          });
          tracksRef.current = updated;
          setTracks(updated);
        }
        if (engine.getIsPlaying()) engine.seek(engine.getCurrentPlaybackPosition(), tracksRef.current);
      } catch (error) {
        if (!controller.signal.aborted) showToast(`Error al afinar: ${error instanceof Error ? error.message : String(error)}`, 'error');
      }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [tuneSignature, engine, isRecording, showToast]);

  // Update beat loop bounds when beat or loop settings change
  useEffect(() => {
    if (engine) {
      engine.setLoopSettings(loopSettings);
    }
  }, [loopSettings, engine]);

  // Update beat FX when parameters change
  useEffect(() => {
    if (engine) {
      engine.setBeatFX(beatFX);
    }
  }, [beatFX, engine]);

  useEffect(() => { engine?.setBeatMuted(isBeatMuted); }, [engine, isBeatMuted]);

  // Hardware audio unlock on first user interaction (touch/click) for iOS Safari / Chrome
  useEffect(() => {
    if (!engine) return;
    const handleFirstGesture = () => {
      removeGestureListeners();
      void engine.unlockAudio().catch(() => { /* Play/REC reports activation failures. */ });
    };
    const removeGestureListeners = () => {
      window.removeEventListener('touchstart', handleFirstGesture);
      window.removeEventListener('touchend', handleFirstGesture);
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('click', handleFirstGesture);
    };
    window.addEventListener('touchstart', handleFirstGesture, { passive: true, once: true });
    window.addEventListener('touchend', handleFirstGesture, { passive: true, once: true });
    window.addEventListener('pointerdown', handleFirstGesture, { passive: true, once: true });
    window.addEventListener('click', handleFirstGesture, { passive: true, once: true });
    return removeGestureListeners;
  }, [engine]);

  // Remember the selected library beat; the workspace autosave below owns backups.
  useEffect(() => {
    if (!isStartupResolved || !currentBeat) return;
    saveActiveBeatId(currentBeat.id, true);
  }, [currentBeat, isStartupResolved]);

  // One debounce for workspace edits. Playback position alone must not rewrite audio every frame.
  useEffect(() => {
    if (!isStartupResolved || replacingProjectRef.current) return;
    ++workspaceChangeRef.current;
    if (accessStatusRef.current.isLoggedIn) cloudDirtyRef.current = true;
    if (isRecording) return;
    const statusTimer = setTimeout(() => setLocalBackupStatus('Guardando cambios…'), 0);
    const timer = setTimeout(async () => {
      const settings = sessionSettingsRef.current;
      const saved = await saveStudioSession(tracksRef.current, currentBeatRef.current, settings.loopSettings, settings.currentTime, settings.beatVolume, activeViewRef.current);
      if (saved && accessStatusRef.current.isLoggedIn) {
        saveProjectToCloud(tracksRef.current, currentBeatRef.current, sessionSettingsRef.current.loopSettings).catch(() => {});
      }
    }, 600);
    return () => { clearTimeout(statusTimer); clearTimeout(timer); };
  }, [tracks, currentBeat, activeView, loopSettings, beatFX, isBeatMuted, isStartupResolved, isRecording, cloudNeedsCheck, saveProjectToCloud]);

  // Local PCM is journaled continuously; publish a recoverable in-progress take periodically.
  useEffect(() => {
    if (!isStartupResolved || !engine) return;
    let syncing = false;
    let disposed = false;
    const sync = async () => {
      // Defer heavy cloud WAV encoding/upload while actively recording so mobile CPU/RAM stays 100% focused on capture.
      // Local IndexedDB journaling already protects in-progress takes against crashes.
      if (isRecordingRef.current || syncing || disposed || !navigator.onLine || !accessStatusRef.current.isLoggedIn
        || cloudWorkPausedRef.current || replacingProjectRef.current || cloudConflictRef.current || cloudVerificationPendingRef.current) return;
      syncing = true;
      try {
        const recording = engine.getRecordingCheckpointClip();
        if (!recording && !cloudDirtyRef.current) return;
        const ctx = engine.getAudioContext();
        let snapshot = tracksRef.current;
        if (recording && ctx) snapshot = snapshot.map(track => track.id === recording.trackId
          ? withTrackClips(track, punchInClips(ctx, getTrackClips(track), recording.clip)) : track);
        await saveProjectToCloud(snapshot, currentBeatRef.current, sessionSettingsRef.current.loopSettings);
      } catch (error) {
        console.warn('Periodic studio backup failed:', error);
      } finally { syncing = false; }
    };
    const timer = setInterval(() => void sync(), 20000);
    window.addEventListener('online', sync);
    return () => { disposed = true; clearInterval(timer); window.removeEventListener('online', sync); };
  }, [isStartupResolved, engine, saveProjectToCloud]);

  async function clearActiveProjectBackup() {
    if (replacingProjectRef.current) return false;
    // Creating a workspace leaves both cloud slots intact. The next cloud save
    // requires an explicit name and destination; local history is archived first.
    if (!cloudWorkPausedRef.current && !cloudVerificationPendingRef.current && !cloudConflictRef.current
      && accessStatusRef.current.isLoggedIn && navigator.onLine && hasConfirmedCloudProject(activeProjectIdRef.current)) {
      await saveProjectToCloud(tracksRef.current,
        currentBeatRef.current,
        sessionSettingsRef.current.loopSettings,
        beatMixRef.current);
    }
    replacingProjectRef.current = true;
    try {
      if (!await clearSavedStudioSession(sessionOwnerRef.current)) {
        showToast('No se pudo limpiar la memoria local. Tu proyecto sigue abierto.', 'error'); return false;
      }
      activeProjectIdRef.current = crypto.randomUUID();
      cloudAutoClaimSuppressedRef.current = null;
      if (cloudWorkPausedRef.current) setDeviceWorkingMode(true);
      cloudDirtyRef.current = false;
      cloudConflictRef.current = false;
      selectCloudProjectSlot('active');
      setCloudBackupStatus(accessStatusRef.current.isLoggedIn ? 'Proyecto local · Elige un espacio en la nube' : '');
      setLocalBackupStatus('Proyecto anterior protegido en este dispositivo');
      return true;
    } finally { replacingProjectRef.current = false; }
  }

  // A new project is an explicit menu action; archive the current workspace first.
  const handleNewProject = async () => {
    if (!engine || isRecordingRef.current || replacingProjectRef.current
      || startingNewProjectRef.current || sessionOwnerRef.current === undefined || startupError) return;
    const hasTakes = tracksRef.current.some(track => getTrackClips(track).length);
    if (hasTakes && !window.confirm('¿Nuevo proyecto? El actual se conservará como anterior.')) return;

    startingNewProjectRef.current = true;
    setIsStartingNewProject(true);
    try {
      const settings = sessionSettingsRef.current;
      if (!await saveStudioSession(tracksRef.current, currentBeatRef.current,
        settings.loopSettings, settings.currentTime,
        settings.beatVolume, activeViewRef.current, undefined,
        beatMixRef.current)) {
        showToast('No se pudo proteger el proyecto. Descarga una copia antes de continuar.', 'error'); return;
      }
      let localArchive = await archiveSavedStudioSession(sessionOwnerRef.current);
      if (localArchive.requiresConfirmation) {
        if (!window.confirm('Se reemplazará la copia local anterior. ¿Continuar?')) return;
        localArchive = await archiveSavedStudioSession(sessionOwnerRef.current, true);
      }
      if (!localArchive.success) { showToast('No se pudo proteger la copia anterior. Descarga tu proyecto.', 'error'); return; }
      setHasLocalPrevious(Boolean(localArchive.hasPrevious));
      if (!await clearActiveProjectBackup()) return;
      engine.setBeat(null);
      setCurrentBeat(null);
      currentBeatRef.current = null;
      const cleanTracks = applyUserFXTemplatesToTracks(
        initialTracks.map((track) => ({
          ...track,
          buffer: null,
          clips: [],
          duration: 0,
          startBeatOffset: 0,
          waveformSample: undefined,
          tunedBuffer: null,
        })),
        currentBeatRef.current,
        accessStatusRef.current.email
      );
      const cleanLoop: LoopSettings = { enabled: false, bars: 8, startBar: 0, startSec: 0, endSec: 0 };
      engine.setLoopSettings(cleanLoop);
      setLoopSettings(cleanLoop);
      setCurrentTime(0);
      setIsPlaying(false);
      sessionSettingsRef.current = { ...sessionSettingsRef.current, currentTime: 0, loopSettings: cleanLoop };
      setTracks(cleanTracks);
      tracksRef.current = cleanTracks;
      setRecoveryNotice('');
      setSelectedTrackId('lead1');
      setUndoStack([]);
      setRedoStack([]);
      setIsStartupResolved(true);
      setShowLoadBeatModal(true);
      showToast('Nuevo proyecto iniciado', 'success');
    } catch (error) {
      console.error('Error starting new project:', error);
      showToast('No se pudo iniciar el proyecto. Reintenta.', 'error');
    } finally {
      startingNewProjectRef.current = false;
      setIsStartingNewProject(false);
    }
  };

  const handleRestoreLocalPrevious = async () => {
    if (!engine || isRecordingRef.current || replacingProjectRef.current || startingNewProjectRef.current) return;
    if (!startupResolvedRef.current) { showToast('Elige primero cómo abrir el proyecto actual.', 'info'); return; }
    if (!window.confirm('¿Abrir la copia anterior? El proyecto actual se conservará.')) return;
    startingNewProjectRef.current = true;
    setIsOpeningDeviceProject(true);
    const owner = sessionOwnerRef.current;
    try {
      const ctx = await engine.ensureAudioContext({ resume: false });
      const restored = await restoreLastStudioSession(ctx, owner, 'previous');
      if (!restored) { setHasLocalPrevious(false); showToast('La copia local anterior ya no está disponible.', 'info'); return; }
      if ((!restored.beat || !restored.beat.buffer || restored.beat.buffer.length <= 1) && restored.catalogBeatId) {
        const fetchedBeat = await fetchCatalogBeatById(ctx, restored.catalogBeatId);
        if (fetchedBeat) {
          restored.beat = fetchedBeat;
          const missingIdx = restored.losses.indexOf('beat');
          if (missingIdx >= 0) restored.losses.splice(missingIdx, 1);
        }
      }
      const settings = sessionSettingsRef.current;
      if (!await saveStudioSession(tracksRef.current, currentBeatRef.current, settings.loopSettings,
        settings.currentTime, settings.beatVolume, activeViewRef.current)) throw new Error('No se pudo proteger el proyecto actual.');
      if (!(await archiveSavedStudioSession(owner, true)).success) throw new Error('No se pudo conservar el proyecto actual.');
      replacingProjectRef.current = true;
      const projectId = restored.projectId || crypto.randomUUID();
      const nextLoop = restored.loopSettings || { enabled: false, bars: 8 as const, startBar: 0, startSec: 0, endSec: 0 };
      if (!await persistStudioSession(restored.tracks, restored.beat || null, nextLoop, 0,
        restored.beatVolume, activeViewRef.current, owner,
        { beatFX: restored.beatFX || beatMixRef.current.beatFX, isBeatMuted: restored.isBeatMuted || false }, projectId)) {
        throw new Error('No se pudo abrir la copia local. El proyecto actual sigue abierto.');
      }
      engine.stop(); engine.setBeat(restored.beat || null); engine.setLoopSettings(nextLoop);
      activeProjectIdRef.current = projectId;
      if (cloudWorkPausedRef.current) setDeviceWorkingMode(true);
      alignCloudProjectSelection(projectId);
      setTracks(restored.tracks); tracksRef.current = restored.tracks;
      setCurrentBeat(restored.beat || null); currentBeatRef.current = restored.beat || null;
      restoreBeatMix(restored); setLoopSettings(nextLoop); setCurrentTime(0); setIsPlaying(false);
      setUndoStack([]); setRedoStack([]);
      const emptyVerifiedCloud = Boolean(
        accessStatusRef.current.isLoggedIn
        && !cloudWorkPausedRef.current
        && cloudProjectInfoRef.current
        && !cloudProjectInfoRef.current.unavailable
        && !cloudProjectInfoRef.current.hasProject
        && !cloudProjectInfoRef.current.hasActiveProject
        && !cloudProjectInfoRef.current.hasPreviousProject
      );
      if (emptyVerifiedCloud) {
        selectCloudProjectSlot('active', null);
        confirmCloudProject(projectId, '');
        cloudVerificationPendingRef.current = false;
        setCloudNeedsCheck(false);
        cloudConflictRef.current = false;
        cloudDirtyRef.current = true;
      } else {
        cloudVerificationPendingRef.current = accessStatusRef.current.isLoggedIn;
        setCloudNeedsCheck(accessStatusRef.current.isLoggedIn);
        cloudConflictRef.current = accessStatusRef.current.isLoggedIn;
      }
      setRecoveryNotice(restored.losses.length ? `Se perdió audio local (${restored.losses.length}). Se recuperó lo disponible.` : '');
      if (!restored.beat) setShowLoadBeatModal(true);
      showToast('Copia local anterior recuperada.', 'success');
    } catch (error) { showToast(error instanceof Error ? error.message : 'No se pudo recuperar la copia local.', 'error'); }
    finally { replacingProjectRef.current = false; startingNewProjectRef.current = false; setIsOpeningDeviceProject(false); }
  };

  // Phone call interruption & backgrounding protector
  // Handles incoming phone calls, WhatsApp calls, screen lock, and app switching
  // without losing timeline synchronization or recorded takes!
  useEffect(() => {
    const handleInterruption = async (event: Event) => {
      if (document.hidden || event.type === 'pagehide' || event.type === 'beforeunload') {
        // Initial empty tracks are not a workspace until recovery was resolved.
        // Backgrounding during startup must never overwrite the stored project.
        if (!startupResolvedRef.current || replacingProjectRef.current) return;
        // Phone call ringing, screen turned off, or app sent to background
        if (engine && engine.getIsRecording()) {
          // Finalize and save active vocal take cleanly to prevent data corruption or loss
          await engine.stopRecording();
          setIsRecording(false);
        } else if (engine && engine.getIsPlaying() && (event.type === 'pagehide' || event.type === 'beforeunload')) {
          // Only pause non-recording beat playback on actual page exit so artists can switch apps/notes while listening
          engine.pause();
          setIsPlaying(false);
        }
        // Persist complete session to IndexedDB
        const settings = sessionSettingsRef.current;
        await saveStudioSession(tracksRef.current, currentBeatRef.current, settings.loopSettings, settings.currentTime, settings.beatVolume, activeViewRef.current);
        // A closing page cannot complete uploads. Its local checkpoint is kept;
        // foreground edits and periodic saves own cloud publishing.
      } else {
        // User returned to browser after call or app switch
        if (engine) {
          try {
            await engine.ensureAudioContext();
          } catch {}
        }
      }
    };

    document.addEventListener('visibilitychange', handleInterruption);
    window.addEventListener('pagehide', handleInterruption);
    window.addEventListener('beforeunload', handleInterruption);
    return () => {
      document.removeEventListener('visibilitychange', handleInterruption);
      window.removeEventListener('pagehide', handleInterruption);
      window.removeEventListener('beforeunload', handleInterruption);
    };
  }, [engine, saveProjectToCloud]);

  // Automatic Beat BPM & Key Detection on demand
  const handleDetectCurrentBeat = async () => {
    if (isRecordingRef.current || replacingProjectRef.current || isAnalyzingBeat) return;
    if (!currentBeat || !currentBeat.buffer) {
      showToast('Carga un beat para analizarlo', 'info');
      return;
    }

    try {
      setIsAnalyzingBeat(true);
      showToast('Analizando tempo y tonalidad del beat con motor DSP...', 'info');

      const result = await analyzeBeatAudio(currentBeat.buffer);
      if (currentBeatRef.current?.buffer !== currentBeat.buffer || replacingProjectRef.current) return;
      if (isRecordingRef.current) await handleStopRecord();

      const updatedBeat: BeatData = {
        ...currentBeatRef.current,
        bpm: result.bpm,
        key: result.key,
        scale: result.scaleMode === 'minor' ? 'Menor Natural' : 'Mayor',
        detectedBpm: result.bpm,
        detectedKey: result.key,
        detectedConfidence: result.confidence,
      };

      setCurrentBeat(updatedBeat);
      currentBeatRef.current = updatedBeat;
      if (engine) engine.setBeat(updatedBeat);

      // Auto-sync vocal tune root key & scale mode to all tracks
      const newTracks = tracksRef.current.map((t) => ({
        ...t,
        fx: {
          ...t.fx,
          tune: {
            ...(t.fx.tune || defaultVocalFX().tune),
            rootKey: result.rootKey,
            scaleMode: result.scaleMode,
            tonalityId: result.matchingPopularTonality,
          },
        },
        tunedBuffer: null,
      }));
      setTracks(newTracks);
      tracksRef.current = newTracks;

      setIsAnalyzingBeat(false);
      showToast(
        `⚡ ¡Beat detectado!: ${result.bpm} BPM • ${result.tonalityName} (${result.confidence}% confianza)`,
        'success'
      );
    } catch (err) {
      console.error('Beat analysis error:', err);
      showToast('No se pudo analizar el beat', 'error');
    } finally {
      setIsAnalyzingBeat(false);
    }
  };

  // Manual key and scale change handler - Automatically syncs AutoTune on all tracks
  const handleChangeTonality = (rootKey: MusicalKey, scaleMode: ScaleMode) => {
    if (!currentBeat) return;
    const scaleDef = MAIN_SCALES.find((s) => s.id === scaleMode);
    const scaleName = scaleDef ? scaleDef.name : scaleMode;
    const matchingTonalityId = `${rootKey.toLowerCase().replace('#', 's')}_${scaleMode}` as PopularTonalityId;

    const updatedBeat: BeatData = {
      ...currentBeat,
      key: rootKey,
      scale: scaleName,
      detectedKey: rootKey,
    };

    setCurrentBeat(updatedBeat);
    currentBeatRef.current = updatedBeat;
    if (engine?.getBeat()) Object.assign(engine.getBeat()!, { key: rootKey, scale: scaleName });

    // Auto-sync vocal tune root key & scale mode to all tracks and re-tune active takes
    setTracks((prev) => {
      const next = prev.map((t) => ({
        ...t,
        tunedBuffer: null,
        clips: t.clips?.map(clip => ({ ...clip, tunedBuffer: null })),
        fx: {
          ...t.fx,
          tune: {
            ...(t.fx.tune || defaultVocalFX().tune),
            rootKey,
            scaleMode,
            tonalityId: matchingTonalityId,
          },
        },
      }));
      tracksRef.current = next;

      return next;
    });

    showToast(`Escala actualizada: ${rootKey} ${scaleName} (Aplicada a todas las pistas)`, 'success');
  };

  // Transport Handlers (DAW state machine: Play/Stop + explicit Record Arm that resets to OFF after recording)
  const handlePlayPause = async () => {
    if (!engine) return;
    if (isRecordingRef.current) {
      await handleStopRecord();
      return;
    }
    if (engine.getIsPlaying() || isPlaying) {
      engine.pause();
      setIsPlaying(false);
      return;
    }

    let activeBeat = currentBeatRef.current;
    let hasPlayableBeat = Boolean(activeBeat?.buffer && activeBeat.buffer.length > 1);
    const hasVocalClips = tracksRef.current.some(t => getTrackClips(t).length > 0);

    if (!activeBeat && !hasVocalClips) {
      setShowLoadBeatModal(true);
      return;
    }

    // Unlock audio hardware immediately within user gesture before any beat audio fetch
    try {
      await engine.unlockAudio();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Toca Play nuevamente para activar el audio.', 'error');
      return;
    }

    if (!hasPlayableBeat && activeBeat) {
      const ctx = engine.getAudioContext();
      if (ctx) {
        const catId = getCatalogBeatId(activeBeat.id, activeBeat.catalogBeatId);
        const restoredAudio = catId
          ? await fetchCatalogBeatById(ctx, catId).catch(() => null)
          : await loadSavedBeat(ctx, activeBeat.id).catch(() => null);
        if (restoredAudio && restoredAudio.buffer.length > 1 && currentBeatRef.current?.id === activeBeat.id) {
          activeBeat = restoredAudio;
          currentBeatRef.current = restoredAudio;
          setCurrentBeat(restoredAudio);
          engine.setBeat(restoredAudio);
          hasPlayableBeat = true;
        }
      }
    } else if (!engine.getBeat() && activeBeat && hasPlayableBeat) {
      engine.setBeat(activeBeat);
    }

    if (!hasPlayableBeat && !hasVocalClips) {
      showToast('Selecciona o vuelve a cargar el beat para reproducirlo.', 'info');
      setShowLoadBeatModal(true);
      return;
    }

    // If REC is explicitly armed (red), pressing Play starts recording AFTER beat & audio are ready
    if (isRecArmedRef.current) {
      await handleStartRecord(selectedTrackId);
      return;
    }

    await engine.play(tracksRef.current);
    setIsPlaying(engine.getIsPlaying());
  };

  const handleSeek = async (timeSec: number) => {
    if (!engine) return;
    if (isRecordingRef.current) {
      await handleStopRecord();
    }
    engine.seek(timeSec, tracksRef.current);
  };

  const handleToggleLoop = () => {
    setLoopSettings((prev) => {
      const nextEnabled = !prev.enabled;
      if (!nextEnabled || !currentBeat || prev.endSec > prev.startSec) {
        return { ...prev, enabled: nextEnabled };
      }
      const secPerBeat = 60 / Math.max(30, currentBeat.bpm || 140);
      const secPerBar = secPerBeat * 4;
      const startSec = prev.bars === 'all' ? 0 : Math.max(0, prev.startBar * secPerBar);
      const endSec = prev.bars === 'all'
        ? currentBeat.duration
        : Math.min(currentBeat.duration, startSec + prev.bars * secPerBar);
      return { ...prev, enabled: true, startSec, endSec };
    });
  };

  const handleToggleBeatMute = useCallback(() => {
    setIsBeatMuted((prev) => {
      const next = !prev;
      if (engine) {
        engine.setBeatMuted(next);
      }
      showToast(next ? 'Pista del Beat silenciada (Muted)' : 'Pista del Beat activada', 'info');
      return next;
    });
  }, [engine, showToast]);

  const handleToggleRecArmed = async () => {
    if (isRecordingRef.current) {
      await handleStopRecord();
      return;
    }
    const next = !isRecArmedRef.current;
    setRecArmedState(next);
    if (!next) {
      engine?.releaseMicrophone();
      showToast('REC desactivado', 'info');
    } else {
      showToast('REC activado — pulsa Play para grabar', 'info');
    }
  };

  // Channel selection with live recording migration:
  // If user taps another track while recording is active, cleanly commit the take on the current track
  // and immediately switch recording to the new track without stopping the beat!
  const handleSelectTrack = async (newTrackId: VocalTrackId) => {
    if (selectedTrackId === newTrackId) return;

    if (isRecordingRef.current && engine) {
      if (accessStatus.isDemo && newTrackId !== 'lead1') {
        setUnlockModalReason('tracks'); setIsUnlockModalOpen(true); return;
      }
      const switched = await engine.switchRecordingTrack(newTrackId, tracksRef.current);
      if (!switched) return;
      setSelectedTrackId(newTrackId);
      setActiveRecordingTrackId(newTrackId);
      showToast(`Grabando en ${tracksRef.current.find(t => t.id === newTrackId)?.name ?? newTrackId}.`, 'info');
      return;
    }

    setSelectedTrackId(newTrackId);
  };

  // Recording workflow
  const handleStartRecord = async (trackId: VocalTrackId) => {
    if (!engine || isRecordingRef.current || !isStartupResolved || startupError || replacingProjectRef.current) return;

    // In Demo Mode: only lead1 can record
    if (accessStatus.isDemo && trackId !== 'lead1') {
      showToast('En Modo Demo solo puedes grabar 1 pista (Lead 1). Activa tu pase para desbloquear las pistas vocales.', 'info');
      setUnlockModalReason('tracks');
      setIsUnlockModalOpen(true);
      return;
    }

    // Ensure beat buffer is hydrated on engine before starting recording
    const activeBeat = currentBeatRef.current;
    if (!engine.getBeat() && activeBeat) {
      if (activeBeat.buffer && activeBeat.buffer.length > 1) {
        engine.setBeat(activeBeat);
      } else {
        const ctx = await engine.ensureAudioContext({ resume: true });
        const catId = getCatalogBeatId(activeBeat.id, activeBeat.catalogBeatId);
        const restoredAudio = catId
          ? await fetchCatalogBeatById(ctx, catId).catch(() => null)
          : await loadSavedBeat(ctx, activeBeat.id).catch(() => null);
        if (restoredAudio && restoredAudio.buffer.length > 1 && currentBeatRef.current?.id === activeBeat.id) {
          currentBeatRef.current = restoredAudio;
          setCurrentBeat(restoredAudio);
          engine.setBeat(restoredAudio);
        }
      }
    }

    if (!engine.getBeat()) {
      showToast('Carga un beat primero para grabar.', 'info');
      setShowLoadBeatModal(true);
      setRecArmedState(false);
      return;
    }

    if (!isRecArmedRef.current) {
      setRecArmedState(true);
    }

    // Check if punching in over existing take
    const targetTrack = tracks.find((t) => t.id === trackId);
    if (targetTrack?.buffer || (targetTrack?.clips && targetTrack.clips.length > 0)) {
      showToast(`Pinchando toma en ${targetTrack.name}...`, 'info');
    }

    // In professional DAW punch-in recording:
    // Silence this track's audio output in the audio engine so previous takes don't play into the mic or monitor
    engine.clearTrackSources(trackId);

    setSelectedTrackId(trackId);
    setActiveRecordingTrackId(trackId);
    isRecordingRef.current = true;
    setIsRecording(true);
    const preparation = ++recordingPreparationRef.current;

    // Ask for microphone access immediately from the REC click. Waiting for the
    // IndexedDB safety snapshot first can delay or suppress the browser prompt.
    const microphoneReady = await engine.prepareMicrophone();
    if (microphoneReady && !hasAudioDeviceLabels) {
      void refreshAudioDevices(false, false);
    }
    if (preparation !== recordingPreparationRef.current || !isRecordingRef.current) {
      engine.releaseMicrophone();
      return;
    }
    if (!microphoneReady) {
      isRecordingRef.current = false;
      setIsRecording(false);
      setActiveRecordingTrackId(null);
      return;
    }

    // Do not make a full-project IndexedDB rewrite a prerequisite for REC.
    // The current project is already autosaved, and the new take is checkpointed
    // while recording then persisted when it finishes. Re-encoding every old
    // audio buffer here can stall or reject REC on large/account-linked sessions.
    const started = await engine.startRecording(trackId, tracksRef.current, countInEnabled);
    if (started) {
      setIsPlaying(true);
    } else {
      isRecordingRef.current = false;
      setIsRecording(false);
      setActiveRecordingTrackId(null);
    }
  };

  async function handleStopRecord() {
    ++recordingPreparationRef.current;
    isRecordingRef.current = false;
    setRecArmedState(false);
    setCountInBeat(0);
    if (!engine) {
      setIsRecording(false);
      setIsPlaying(false);
      setActiveRecordingTrackId(null);
      return;
    }
    engine.abortCountIn();
    await engine.stopRecording();
    if (engine.getIsPlaying()) {
      engine.pause();
    }
    setIsRecording(false);
    setIsPlaying(false);
    setActiveRecordingTrackId(null);
  };

  const handleCancelCountIn = useCallback(() => {
    ++recordingPreparationRef.current;
    isRecordingRef.current = false;
    setRecArmedState(false);
    if (engine) {
      engine.abortCountIn();
    }
    setCountInBeat(0);
    setIsRecording(false);
    setIsPlaying(false);
    setActiveRecordingTrackId(null);
    showToast('Conteo cancelado', 'info');
  }, [engine, setRecArmedState, showToast]);

  useEffect(() => {
    const handleTransportKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest('input, textarea, select, button, a, [contenteditable="true"]') ||
        document.querySelector('[role="dialog"]') || showLoadBeatModal || showExportModal || activeFXTrackId || activePresetTrackId || showBeatFXModal) return;
      if (event.code === 'Space' && !event.repeat) { event.preventDefault(); void handlePlayPause(); }
    };
    window.addEventListener('keydown', handleTransportKey);
    return () => window.removeEventListener('keydown', handleTransportKey);
  });

  // Move / Edit take position along timeline (supports both positive and negative lead-in offsets)
  const handleMoveTake = (
    trackId: VocalTrackId,
    newOffsetSec: number,
    clipId?: string,
    recordHistory: boolean = false
  ) => {
    if (isRecordingRef.current) return;
    const selected = tracksRef.current.find(track => track.id === trackId);
    if (selected && getTrackClips(selected).some(clip => (!clipId || clip.id === clipId) && clip.isLocked)) return;
    if (recordHistory) {
      pushUndoSnapshot('Mover toma');
    }
    const updated = tracksRef.current.map((t) => {
      if (t.id !== trackId) return t;
      const existingClips = getTrackClips(t);
      if (existingClips.length === 0) return t;
      const nextClips = existingClips.map((c) => {
        if (!clipId || c.id === clipId) {
          const minOffset = -Math.max(0, (c.buffer?.duration || c.duration || 0) - 0.05);
          const clampedOffset = Math.max(minOffset, newOffsetSec);
          return { ...c, startBeatOffset: clampedOffset };
        }
        return c;
      });
      return withTrackClips(t, nextClips);
    });

    tracksRef.current = updated;
    setTracks(updated);
    if (recordHistory) {
      void saveStudioSession(updated, currentBeatRef.current, loopSettings, currentTime, beatFX.volume, activeViewRef.current);
      if (engine?.getIsPlaying()) {
        engine.seek(engine.getCurrentPlaybackPosition(), updated);
      }
    }
  };

  // Duplicate take across tracks (e.g. Lead 1 -> Lead 2)
  const handleDuplicateTake = (
    sourceTrackId: VocalTrackId,
    targetTrackId: VocalTrackId,
    clipId?: string
  ) => {
    if (isRecordingRef.current) return;
    const source = tracksRef.current.find((t) => t.id === sourceTrackId);
    if (!source) {
      showToast('No hay toma para duplicar', 'error');
      return;
    }

    const clips = (source.clips && source.clips.length > 0)
      ? source.clips
      : source.buffer
      ? [{
          id: `clip-${source.id}-init`,
          buffer: source.buffer,
          tunedBuffer: source.tunedBuffer,
          startBeatOffset: source.startBeatOffset,
          duration: source.duration,
          waveformSample: source.waveformSample,
          name: 'Toma 1',
        }]
      : [];

    const targetClip = (clipId ? clips.find((c) => c.id === clipId) : null) || clips[clips.length - 1];
    if (!targetClip || !targetClip.buffer) {
      showToast('No hay toma para duplicar', 'error');
      return;
    }

    pushUndoSnapshot(`Duplicar toma a ${targetTrackId}`);

    const duplicatedClip: VocalClip = {
      id: `clip-${targetTrackId}-${Date.now()}`,
      buffer: targetClip.buffer,
      sourceBuffer: targetClip.sourceBuffer || targetClip.buffer,
      sourceOffsetSec: targetClip.sourceOffsetSec ?? 0,
      sourceDurationSec: targetClip.sourceDurationSec ?? (targetClip.sourceBuffer?.duration || targetClip.buffer.duration),
      timeStretchRatio: targetClip.timeStretchRatio ?? 1,
      fadeInSec: targetClip.fadeInSec ?? 0,
      fadeOutSec: targetClip.fadeOutSec ?? 0,
      tunedBuffer: null,
      startBeatOffset: targetClip.startBeatOffset,
      duration: targetClip.duration,
      waveformSample: targetClip.waveformSample ? [...targetClip.waveformSample] : undefined,
      name: `${targetClip.name || 'Toma'} (Copia)`,
      isLocked: false,
    };

    const target = tracksRef.current.find((t) => t.id === targetTrackId);
    const updated = tracksRef.current.map((t) => {
      if (t.id !== targetTrackId) return t;

      const existingClips = (t.clips && t.clips.length > 0)
        ? [...t.clips]
        : t.buffer
        ? [{
            id: `clip-${t.id}-init`,
            buffer: t.buffer,
            tunedBuffer: t.tunedBuffer,
            startBeatOffset: t.startBeatOffset,
            duration: t.duration,
            waveformSample: t.waveformSample,
            name: 'Toma 1',
          }]
        : [];

      const newClips = [...existingClips, duplicatedClip];
      return {
        ...t,
        clips: newClips,
        buffer: duplicatedClip.buffer,
        duration: Math.max(t.duration, duplicatedClip.startBeatOffset + duplicatedClip.duration),
        startBeatOffset: duplicatedClip.startBeatOffset,
        waveformSample: duplicatedClip.waveformSample,
        tunedBuffer: null,
      };
    });

    setTracks(updated);
    tracksRef.current = updated;
    saveStudioSession(updated, currentBeatRef.current, loopSettings, currentTime, beatFX.volume, activeViewRef.current);
    if (engine?.getIsPlaying()) engine.seek(engine.getCurrentPlaybackPosition(), updated);
    showToast(`Toma de ${source.name} duplicada a ${target?.name || targetTrackId}`, 'success');
  };

  // Track Mixer actions
  const handleToggleMute = (trackId: VocalTrackId) => {
    const updated = tracksRef.current.map((t) =>
      t.id === trackId ? { ...t, isMuted: !t.isMuted } : t
    );
    tracksRef.current = updated;
    setTracks(updated);
    if (engine) {
      const target = updated.find((t) => t.id === trackId);
      if (target) engine.updateVocalFX(target, updated);
    }
  };

  const handleToggleSolo = (trackId: VocalTrackId) => {
    const updated = tracksRef.current.map((t) =>
      t.id === trackId ? { ...t, isSolo: !t.isSolo } : t
    );
    tracksRef.current = updated;
    setTracks(updated);
    if (engine) {
      updated.forEach((t) => engine.updateVocalFX(t, updated));
    }
  };

  const handleChangeTrackVolume = (trackId: VocalTrackId, volume: number) => {
    const updated = tracksRef.current.map((t) =>
      t.id === trackId ? { ...t, volume } : t
    );
    tracksRef.current = updated;
    setTracks(updated);
    if (engine) {
      const target = updated.find((t) => t.id === trackId);
      if (target) engine.updateVocalFX(target, updated);
    }
  };

  const handleChangeTrackPan = (trackId: VocalTrackId, pan: number) => {
    const clampedPan = Math.max(-1, Math.min(1, pan));
    const updated = tracksRef.current.map((t) =>
      t.id === trackId ? { ...t, pan: clampedPan } : t
    );
    tracksRef.current = updated;
    setTracks(updated);
    if (engine) {
      const target = updated.find((t) => t.id === trackId);
      if (target) engine.updateVocalFX(target, updated);
    }
  };

  const handleAddBackingTrack = () => {
    const hasBacking1 = tracks.some((t) => t.id === 'backing1');
    const hasBacking2 = tracks.some((t) => t.id === 'backing2');
    if (hasBacking1 && hasBacking2) {
      showToast('Ya has alcanzado el límite de 2 pistas de apoyo adicionales.', 'info');
      return;
    }

    pushUndoSnapshot('Agregar pista adicional');

    const newId: VocalTrackId = !hasBacking1 ? 'backing1' : 'backing2';
    const newName = !hasBacking1 ? 'Coro 1 (Apoyo)' : 'Coro 2 (Apoyo)';
    const defaultPan = !hasBacking1 ? -0.45 : 0.45;

    const newTrack: VocalTrack = {
      id: newId,
      name: newName,
      buffer: null,
      duration: 0,
      startBeatOffset: 0,
      volume: 0.85,
      pan: defaultPan,
      isMuted: false,
      isSolo: false,
      isCustom: true,
      fx: {
        ...defaultVocalFX(),
        reverb: { preset: 'PLATE', mix: 0.25 },
        comp: { amount: 0.4 },
      },
    };

    const trackWithSavedFX = applyUserFXTemplatesToTracks(
      [newTrack],
      currentBeatRef.current,
      accessStatus.email
    )[0];
    const nextTracks = [...tracks, trackWithSavedFX];
    setTracks(nextTracks);
    tracksRef.current = nextTracks;
    showToast(`¡Pista "${newName}" agregada con éxito!`, 'success');
  };

  const handleDeleteCustomTrack = (trackId: VocalTrackId) => {
    if (isRecordingRef.current) return;
    engine?.clearTrackSources(trackId);
    pushUndoSnapshot('Eliminar pista adicional');
    const nextTracks = tracks.filter((t) => t.id !== trackId);
    setTracks(nextTracks);
    tracksRef.current = nextTracks;
    if (selectedTrackId === trackId) {
      setSelectedTrackId('lead1');
    }
    showToast('Pista adicional eliminada.', 'info');
  };

  const canAddMoreTracks = tracks.filter((t) => t.id === 'backing1' || t.id === 'backing2').length < 2;

  const handleDeleteTake = (trackId: VocalTrackId, clipId?: string) => {
    if (isRecordingRef.current) return;
    const target = tracksRef.current.find(track => track.id === trackId);
    if (!target || (clipId && !getTrackClips(target).some(clip => clip.id === clipId))) return;
    pushUndoSnapshot(clipId ? 'Borrar pedazo seleccionado' : 'Eliminar toma');
    const updated = tracksRef.current.map((t) => {
      if (t.id !== trackId) return t;

      if (clipId && t.clips && t.clips.length > 0) {
        const remaining = t.clips.filter((c) => c.id !== clipId);
        if (remaining.length > 0) {
          const maxDur = Math.max(...remaining.map((c) => c.startBeatOffset + c.duration));
          const minStart = Math.min(...remaining.map((c) => c.startBeatOffset));
          const last = remaining[remaining.length - 1];
          return {
            ...t,
            clips: remaining,
            buffer: last.buffer,
            duration: maxDur,
            startBeatOffset: minStart,
            waveformSample: last.waveformSample,
            tunedBuffer: last.tunedBuffer,
          };
        }
      }

      return {
        ...t,
        clips: [],
        buffer: null,
        duration: 0,
        startBeatOffset: 0,
        waveformSample: undefined,
        tunedBuffer: null,
      };
    });

    setTracks(updated);
    tracksRef.current = updated;
    if (engine?.getIsPlaying()) engine.seek(engine.getCurrentPlaybackPosition(), updated);
    saveStudioSession(updated, currentBeatRef.current, loopSettings, currentTime, beatFX.volume, activeViewRef.current);
    const targetName = tracks.find((t) => t.id === trackId)?.name || trackId;
    showToast(clipId ? `🗑️ Pedazo seleccionado eliminado en ${targetName}` : `Toma eliminada en ${targetName}`, 'info');
  };

  // Toggle Lock/Hold on a specific vocal take to prevent accidental drag or displacement
  const handleToggleLockTake = (trackId: VocalTrackId, clipId?: string) => {
    let nowLocked = false;
    const updated = tracksRef.current.map((t) => {
      if (t.id !== trackId) return t;
      const existingClips = getTrackClips(t);
      if (existingClips.length > 0) {
        const updatedClips = existingClips.map((c) => {
          if (!clipId || c.id === clipId) {
            nowLocked = !c.isLocked;
            return { ...c, isLocked: !c.isLocked };
          }
          return c;
        });
        return withTrackClips(t, updatedClips);
      }
      return t;
    });

    tracksRef.current = updated;
    setTracks(updated);
    void saveStudioSession(updated, currentBeatRef.current, loopSettings, currentTime, beatFX.volume, activeViewRef.current);
    showToast(
      nowLocked
        ? 'Seguro activado (Hold)'
        : 'Seguro desactivado: puedes mover la toma',
      'info'
    );
  };

  const applyClipEdit = (trackId: VocalTrackId, clips: VocalClip[], description: string) => {
    pushUndoSnapshot(description);
    const updated = tracksRef.current.map(track => track.id === trackId ? withTrackClips(track, clips) : track);
    tracksRef.current = updated;
    setTracks(updated);
    if (engine?.getIsPlaying()) engine.seek(engine.getCurrentPlaybackPosition(), updated);
    void saveStudioSession(updated, currentBeatRef.current, loopSettings, currentTime, beatFX.volume, activeViewRef.current);
  };

  const handleSplitTake = async (trackId: VocalTrackId, clipId?: string, splitTimeSec = currentTime) => {
    if (!engine || isRecordingRef.current) return;
    const projectId = activeProjectIdRef.current;
    const exactSplitTime = engine.getIsPlaying()
      ? engine.getCurrentPlaybackPosition()
      : splitTimeSec;
    const ctx = await engine.ensureAudioContext();
    if (isRecordingRef.current || replacingProjectRef.current || activeProjectIdRef.current !== projectId) return;

    const isInside = (c: VocalClip) =>
      exactSplitTime > c.startBeatOffset + 0.01 &&
      exactSplitTime < c.startBeatOffset + c.duration - 0.01;

    let resolvedTrackId = trackId;
    let resolvedTrack = tracksRef.current.find(t => t.id === trackId);
    let clips = resolvedTrack ? getTrackClips(resolvedTrack) : [];
    let clip = (clipId ? clips.find(c => c.id === clipId && isInside(c)) : undefined)
      || clips.find(isInside);

    if (!clip) {
      for (const tr of tracksRef.current) {
        const trClips = getTrackClips(tr);
        const hit = trClips.find(isInside);
        if (hit) {
          resolvedTrackId = tr.id;
          resolvedTrack = tr;
          clips = trClips;
          clip = hit;
          break;
        }
      }
    }

    const parts = clip ? splitClip(ctx, clip, exactSplitTime) : null;
    if (!clip || !parts) { showToast('Coloca el cabezal dentro de la toma para cortarla.', 'info'); return; }
    applyClipEdit(resolvedTrackId, clips.flatMap(c => c.id === clip.id ? parts : [c]), 'Cortar toma');
    showToast('Toma dividida. Puedes deshacer el corte.', 'success');
  };

  const handleTrimTake = async (trackId: VocalTrackId, clipId: string, edge: 'start' | 'end') => {
    if (!engine || isRecordingRef.current) return;
    const projectId = activeProjectIdRef.current;
    const ctx = await engine.ensureAudioContext();
    if (isRecordingRef.current || replacingProjectRef.current || activeProjectIdRef.current !== projectId) return;
    const track = tracksRef.current.find(t => t.id === trackId);
    const clips = track ? getTrackClips(track) : [];
    const clip = clips.find(c => c.id === clipId);
    if (!clip || currentTime <= clip.startBeatOffset || currentTime >= clip.startBeatOffset + clip.duration) {
      showToast('Coloca el cabezal dentro de la toma para recortar.', 'info'); return;
    }
    const trimmed = trimClip(ctx, clip, edge === 'start' ? currentTime : clip.startBeatOffset,
      edge === 'end' ? currentTime : clip.startBeatOffset + clip.duration);
    if (!trimmed) return;
    applyClipEdit(trackId, clips.map(c => c.id === clip.id ? trimmed : c), 'Recortar toma');
    showToast('Toma recortada al cabezal. Puedes deshacer.', 'success');
  };

  const handleResizeClipEdge = async (
    trackId: VocalTrackId,
    clipId: string,
    edge: 'start' | 'end',
    deltaSec: number,
    mode: 'trim' | 'stretch' = 'trim'
  ) => {
    if (!engine || isRecordingRef.current) return;
    const ctx = await engine.ensureAudioContext();
    const track = tracksRef.current.find(t => t.id === trackId);
    if (!track) return;
    const clips = getTrackClips(track);
    const clip = clips.find(c => c.id === clipId);
    if (!clip || clip.isLocked) return;

    const resized = resizeClipEdge(ctx, clip, edge, deltaSec, mode);
    if (!resized) return;

    applyClipEdit(
      trackId,
      clips.map(c => (c.id === clipId ? resized : c)),
      mode === 'stretch' ? 'Estirar / Comprimir toma' : 'Ajustar borde de toma'
    );
  };

  const handleSetClipFades = async (
    trackId: VocalTrackId,
    clipId: string,
    fadeInSec?: number,
    fadeOutSec?: number
  ) => {
    if (!engine || isRecordingRef.current) return;
    const ctx = await engine.ensureAudioContext();
    const track = tracksRef.current.find(t => t.id === trackId);
    if (!track) return;
    const clips = getTrackClips(track);
    const clip = clips.find(c => c.id === clipId);
    if (!clip) return;

    const updatedClip = setClipFades(
      ctx,
      clip,
      fadeInSec !== undefined ? fadeInSec : (clip.fadeInSec || 0),
      fadeOutSec !== undefined ? fadeOutSec : (clip.fadeOutSec || 0)
    );
    applyClipEdit(trackId, clips.map(c => (c.id === clipId ? updatedClip : c)), 'Ajustar fundido (Fade)');
  };

  const handleSetClipStretch = async (
    trackId: VocalTrackId,
    clipId: string,
    ratio: number
  ) => {
    if (!engine || isRecordingRef.current) return;
    const ctx = await engine.ensureAudioContext();
    const track = tracksRef.current.find(t => t.id === trackId);
    if (!track) return;
    const clips = getTrackClips(track);
    const clip = clips.find(c => c.id === clipId);
    if (!clip || clip.isLocked) return;

    const stretched = setClipTimeStretch(ctx, clip, ratio);
    applyClipEdit(trackId, clips.map(c => (c.id === clipId ? stretched : c)), `Time stretch ${ratio.toFixed(2)}x`);
  };

  const handleMoveClipToTrack = (
    sourceTrackId: VocalTrackId,
    targetTrackId: VocalTrackId,
    clipId: string,
    newOffsetSec?: number
  ) => {
    if (isRecordingRef.current) return;
    const sourceTrack = tracksRef.current.find(t => t.id === sourceTrackId);
    if (!sourceTrack) return;
    const sourceClips = getTrackClips(sourceTrack);
    const clipToMove = sourceClips.find(c => c.id === clipId);
    if (!clipToMove || clipToMove.isLocked) return;

    pushUndoSnapshot(`Mover toma a ${targetTrackId}`);

    const targetOffset = newOffsetSec !== undefined
      ? Math.max(-Math.max(0, clipToMove.duration - 0.05), newOffsetSec)
      : clipToMove.startBeatOffset;
    const movedClip = { ...clipToMove, startBeatOffset: targetOffset };

    const remainingSourceClips = sourceClips.filter(c => c.id !== clipId);
    const targetTrack = tracksRef.current.find(t => t.id === targetTrackId);
    const existingTargetClips = targetTrack ? getTrackClips(targetTrack) : [];
    const newTargetClips = [...existingTargetClips, movedClip].sort((a, b) => a.startBeatOffset - b.startBeatOffset);

    const updated = tracksRef.current.map(t => {
      if (t.id === sourceTrackId) {
        return withTrackClips(t, remainingSourceClips);
      }
      if (t.id === targetTrackId) {
        return withTrackClips(t, newTargetClips);
      }
      return t;
    });

    tracksRef.current = updated;
    setTracks(updated);
    void saveStudioSession(updated, currentBeatRef.current, loopSettings, currentTime, beatFX.volume, activeViewRef.current);
    if (engine?.getIsPlaying()) {
      engine.seek(engine.getCurrentPlaybackPosition(), updated);
    }
  };

  // Update Vocal FX (including Pitch Tune) and persist channel template
  const applyTrackFXUpdate = (
    targetTrackId: VocalTrackId,
    transform: (prevFX: VocalFX) => VocalFX
  ) => {
    const updated = tracksRef.current.map((track) => {
      if (track.id !== targetTrackId) return track;
      const nextFX = transform(track.fx);
      saveUserChannelFXTemplate(targetTrackId, nextFX, accessStatus.email);
      const tuneChanged = tuneKey(track) !== JSON.stringify(nextFX.tune);
      return {
        ...track,
        fx: nextFX,
        tunedBuffer: tuneChanged ? null : track.tunedBuffer,
        clips: tuneChanged ? track.clips?.map((clip) => ({ ...clip, tunedBuffer: null })) : track.clips,
      };
    });
    tracksRef.current = updated;
    setTracks(updated);
    void saveStudioSession(
      updated,
      currentBeatRef.current,
      loopSettings,
      currentTime,
      beatFX.volume,
      activeViewRef.current
    );
  };

  const handleChangeVocalFX = (newFX: VocalFX) => {
    if (!activeFXTrackId) return;
    applyTrackFXUpdate(activeFXTrackId, () => newFX);
  };

  const handleApplyVocalPreset = (trackId: VocalTrackId, presetId: VocalPresetId) => {
    applyTrackFXUpdate(trackId, (prevFX) => applyVocalPreset(prevFX, presetId));
  };

  const handleResetVocalPreset = (trackId: VocalTrackId) => {
    applyTrackFXUpdate(trackId, (prevFX) => resetVocalFXToNatural(prevFX));
  };

  // Explicitly select only the requested library/catalog beat
  const handleSelectBeat = async (beat: BeatData) => {
    if (isRecordingRef.current) await handleStopRecord();
    if (replacingProjectRef.current) return;
    currentBeatRef.current = beat;
    setCurrentBeat(beat);
    if (engine) engine.setBeat(beat);
    saveActiveBeatId(beat.id, true);

    // Adapt only the pitch tune musical scale/key to the new beat, preserving all other FX settings
    const adapted = adaptTracksTonalityToBeat(tracksRef.current, beat);
    setTracks(adapted);
    tracksRef.current = adapted;

    showToast(`Beat seleccionado: "${beat.title}"`, 'info');
  };

  useEffect(() => {
    startupCallbacksRef.current = {
      clearActiveProjectBackup,
      handleSelectBeat,
      pushUndoSnapshot,
      refreshCloudProjectStatus,
    };
  });

  // Handle uploaded beat with persistent storage and auto-lock
  const handleUploadBeat = async (
    uploadedBeat: BeatData,
    detectedAnalysis?: BeatAnalysisResult,
    rawBuffer?: ArrayBuffer
  ) => {
    if (isRecordingRef.current) await handleStopRecord();
    if (replacingProjectRef.current) return;
    if (savedCustomBeats.length >= MAX_SAVED_BEATS) {
      showToast(`Capacidad máxima de ${MAX_SAVED_BEATS} beats alcanzada. Elimina uno para liberar espacio.`, 'error');
      return;
    }

    // 1. Mark as locked by default so it stays protected
    uploadedBeat.isLocked = true;

    // 2. Set ref and current state immediately
    currentBeatRef.current = uploadedBeat;
    setCurrentBeat(uploadedBeat);
    if (engine) engine.setBeat(uploadedBeat);

    // Adapt only the pitch tune musical scale/key to the uploaded beat
    const adapted = adaptTracksTonalityToBeat(tracksRef.current, uploadedBeat);
    setTracks(adapted);
    tracksRef.current = adapted;

    // 3. Persist to browser's IndexedDB and localStorage so it survives refreshes
    if (!await saveBeatToDatabase(uploadedBeat, rawBuffer, true)) {
      showToast('El beat está abierto, pero no se pudo guardar en la biblioteca. Conserva el archivo original.', 'error');
      return;
    }
    await saveActiveBeatId(uploadedBeat.id, true);

    // 4. Update state preserving slot sequence up to 23
    const nextSaved = [...savedCustomBeats.filter((b) => b.id !== uploadedBeat.id), summarizeBeat(uploadedBeat)].slice(0, MAX_SAVED_BEATS);
    setSavedCustomBeats(nextSaved);

    const slotNumber = nextSaved.findIndex((b) => b.id === uploadedBeat.id) + 1;

    if (detectedAnalysis && currentBeatRef.current?.buffer === uploadedBeat.buffer) {
      showToast(
        `⚡ ¡Beat asignado a Slot #${slotNumber} de ${MAX_SAVED_BEATS}!: ${detectedAnalysis.bpm} BPM • ${detectedAnalysis.tonalityName}`,
        'success'
      );
      const newTracks = tracksRef.current.map((t) => ({
        ...t,
        fx: {
          ...t.fx,
          tune: {
            ...(t.fx.tune || defaultVocalFX().tune),
            rootKey: detectedAnalysis.rootKey,
            scaleMode: detectedAnalysis.scaleMode,
            tonalityId: detectedAnalysis.matchingPopularTonality,
          },
        },
        tunedBuffer: null,
      }));
      setTracks(newTracks);
      tracksRef.current = newTracks;
    } else {
      showToast(`¡Beat "${uploadedBeat.title}" guardado en el Slot #${slotNumber} de ${MAX_SAVED_BEATS}!`, 'success');
    }
  };

  // Delete saved beat from IndexedDB
  const handleDeleteSavedBeat = async (beatId: string) => {
    const targetSlot = savedCustomBeats.findIndex((b) => b.id === beatId) + 1;
    if (!await deleteSavedBeat(beatId)) {
      showToast('No se pudo liberar el slot. El beat se conserva.', 'error'); return;
    }
    const nextSaved = savedCustomBeats.filter((b) => b.id !== beatId);
    setSavedCustomBeats(nextSaved);

    // Removing a library slot must not replace the open project's beat with
    // unrelated audio. Its loaded copy remains part of this workspace.
    showToast(`Slot #${targetSlot || 1} liberado (${nextSaved.length}/${MAX_SAVED_BEATS} beats ocupados)`, 'info');
  };

  // Export Modal trigger
  const handleExport = () => {
    if (isRecordingRef.current) return;
    if (!engine || !currentBeat) {
      showToast('Carga un beat antes de exportar.', 'error');
      return;
    }
    setShowExportModal(true);
  };

  const closeCloudSaveDialog = () => {
    if (isSavingCloud) return;
    ++cloudSlotsRequestRef.current;
    cloudSaveDialogRef.current = false;
    setShowCloudSaveDialog(false);
  };

  const loadCloudSaveSlots = async () => {
    const request = ++cloudSlotsRequestRef.current;
    const owner = accessStatusRef.current.email;
    const projectId = activeProjectIdRef.current;
    setCloudSaveSlots(null);
    setCloudSaveSlotsLoading(true);
    setCloudSaveError('');
    try {
      if (!owner) throw new CloudConnectionError('Inicia sesión para conectar la nube.', 'SESSION_REQUIRED', false);
      // Finish any existing check before listing revisions used for replacement.
      await cloudCheckRequestRef.current;
      await verifyStudioAccount(owner);
      const slots = await listCloudProjectSlots();
      if (request !== cloudSlotsRequestRef.current || !cloudSaveDialogRef.current || owner !== accessStatusRef.current.email || projectId !== activeProjectIdRef.current) return;
      setCloudSaveSlots(slots);
      setCloudRequiresSignIn(false);
    } catch (error) {
      if (request !== cloudSlotsRequestRef.current || !cloudSaveDialogRef.current || owner !== accessStatusRef.current.email || projectId !== activeProjectIdRef.current) return;
      const message = error instanceof Error ? error.message : 'No se pudo consultar la nube. Tu copia local se conserva.';
      setCloudSaveError(message);
      pauseCloudVerification(message, error instanceof CloudConnectionError ? error.retryable : true,
        error instanceof CloudConnectionError ? error.code : undefined,
        error instanceof CloudConnectionError ? error.reference : undefined);
    } finally { if (request === cloudSlotsRequestRef.current) setCloudSaveSlotsLoading(false); }
  };

  const handleSaveCloudProject = async () => {
    if (isRecordingRef.current || replacingProjectRef.current) return;
    if (!accessStatusRef.current.isLoggedIn) {
      setUnlockModalReason('general'); setIsUnlockModalOpen(true); return;
    }
    if (!currentBeatRef.current && !tracksRef.current.some(t => getTrackClips(t).length)) {
      showToast('Carga un beat o graba una voz antes de guardar.', 'info'); return;
    }
    cloudSaveDialogRef.current = true;
    setShowCloudSaveDialog(true);
    await loadCloudSaveSlots();
  };

  const confirmCloudSave = async (destination: CloudProjectSlotInfo, name: string) => {
    if (isSavingCloud || !cloudSaveDialogRef.current || isRecordingRef.current) return;
    const owner = accessStatusRef.current.email;
    const projectId = activeProjectIdRef.current;
    const selection = getCloudProjectSelection();
    setIsSavingCloud(true);
    setCloudSaveError('');
    try {
      const settings = sessionSettingsRef.current;
      if (!await saveStudioSession(tracksRef.current, currentBeatRef.current, settings.loopSettings, settings.currentTime, settings.beatVolume, activeViewRef.current)) {
        throw new Error('No se pudo proteger la copia local. Guarda en dispositivo.');
      }
      if (owner !== accessStatusRef.current.email || projectId !== activeProjectIdRef.current) throw new Error('La cuenta o el proyecto cambió. Abre de nuevo Guardar en la nube.');
      // Use the revision shown to the user. Never silently replace a newer save.
      selectCloudProjectSlot(destination.slot, destination.revision);
      const result = await persistCloudProject(tracksRef.current, currentBeatRef.current, settings.loopSettings, beatMixRef.current, projectId, name);
      if (owner !== accessStatusRef.current.email || projectId !== activeProjectIdRef.current) return;
      if (!result.success) {
        selectCloudProjectSlot(selection.slot, selection.revision);
        if (result.conflict) {
          cloudConflictRef.current = true;
          setCloudSaveSlots(null);
          throw new Error('Ese espacio cambió en otra sesión. Consulta los espacios y vuelve a elegir.');
        }
        if (result.requiresPass) { setUnlockModalReason('general'); setIsUnlockModalOpen(true); }
        pauseCloudVerification(result.error, result.retryable, result.code, result.requestId);
        throw new Error(result.error || 'No se pudo guardar. Tu copia local se conserva.');
      }
      setDeviceWorkingMode(false);
      cloudAutoClaimSuppressedRef.current = null;
      cloudDirtyRef.current = false;
      cloudConflictRef.current = false;
      cloudVerificationPendingRef.current = false;
      setCloudNeedsCheck(false);
      setCloudRequiresSignIn(false);
      setCloudBackupNotice('');
      setCloudBackupDiagnostic('');
      setCloudBackupStatus(`Guardado en la nube · Espacio ${destination.slot === 'active' ? 1 : 2}`);
      cloudSaveDialogRef.current = false;
      setShowCloudSaveDialog(false);
      showToast('Proyecto guardado en la nube.', 'success');
      await refreshCloudProjectStatus();
    } catch (error) {
      setCloudSaveError(error instanceof Error ? error.message : 'No se pudo guardar. Tu copia local se conserva.');
    } finally { setIsSavingCloud(false); }
  };

  // Load Saved Project from User Account Cloud
  const closeCloudGallery = () => {
    if (replacingProjectRef.current || deletingCloudSlot) return;
    ++cloudGalleryRequestRef.current;
    cloudGalleryOpenRef.current = false;
    setShowCloudGallery(false);
  };

  const handleDeleteCloudProject = async (slotInfo: CloudProjectSlotInfo) => {
    if (isRecordingRef.current || replacingProjectRef.current || deletingCloudSlot) return;
    const owner = accessStatusRef.current.email;
    if (!owner) {
      setCloudGalleryRequiresSignIn(true);
      setCloudGalleryError('Inicia sesión para administrar tus proyectos en la nube.');
      return;
    }

    setDeletingCloudSlot(slotInfo.slot);
    setCloudGalleryError('');
    try {
      await cloudCheckRequestRef.current;
      await verifyStudioAccount(owner);
      const ok = await deleteProjectFromCloud(slotInfo.slot, slotInfo.revision, slotInfo.projectId);
      if (!ok) {
        throw new Error('No se pudo eliminar el proyecto de la nube. Revisa tu conexión o actualiza la galería.');
      }

      const deletedOpenProject = Boolean(slotInfo.projectId && slotInfo.projectId === activeProjectIdRef.current);
      const hasOpenContent = Boolean(currentBeatRef.current) || tracksRef.current.some(t => getTrackClips(t).length > 0);
      if (deletedOpenProject) {
        cloudAutoClaimSuppressedRef.current = activeProjectIdRef.current;
        cloudDirtyRef.current = false;
        cloudConflictRef.current = false;
        setCloudBackupStatus('Eliminado de la nube · Copia abierta en este dispositivo');
        showToast('Proyecto eliminado de la nube. Tu sesión local sigue abierta hasta que inicies un proyecto nuevo.', 'success');
      } else if (hasOpenContent && !hasConfirmedCloudProject(activeProjectIdRef.current) && !cloudWorkPausedRef.current) {
        cloudAutoClaimSuppressedRef.current = null;
        selectCloudProjectSlot(slotInfo.slot, null);
        confirmCloudProject(activeProjectIdRef.current, '');
        cloudConflictRef.current = false;
        const autoName = getCloudProjectName(activeProjectIdRef.current) || currentBeatRef.current?.title || 'Mi Proyecto';
        rememberCloudProjectName(activeProjectIdRef.current, autoName);
        const saved = await saveProjectToCloud(
          tracksRef.current,
          currentBeatRef.current,
          sessionSettingsRef.current.loopSettings,
          beatMixRef.current,
          activeProjectIdRef.current,
          autoName
        );
        showToast(
          saved.success
            ? `Proyecto eliminado y el actual quedó guardado en Espacio ${slotInfo.slot === 'active' ? 1 : 2}.`
            : 'Proyecto eliminado de la nube. Ya puedes guardar el actual en ese espacio.',
          'success'
        );
      } else {
        showToast('Proyecto eliminado de la nube.', 'success');
      }
      await Promise.all([refreshCloudProjectStatus(), loadCloudGallery()]);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'No se pudo eliminar el proyecto de la nube.';
      setCloudGalleryError(msg);
      showToast(msg, 'error');
    } finally {
      setDeletingCloudSlot(null);
    }
  };

  const loadCloudGallery = async () => {
    const request = ++cloudGalleryRequestRef.current;
    const owner = accessStatusRef.current.email;
    setCloudGallerySlots(null);
    setCloudGalleryLoading(true);
    setCloudGalleryError('');
    setCloudGalleryRequiresSignIn(false);
    try {
      if (!owner) throw new CloudConnectionError('Inicia sesión para ver los proyectos de tu cuenta.', 'SESSION_REQUIRED', false);
      await cloudCheckRequestRef.current;
      await verifyStudioAccount(owner);
      const slots = await listCloudProjectSlots();
      if (request !== cloudGalleryRequestRef.current || !cloudGalleryOpenRef.current || owner !== accessStatusRef.current.email) return;
      setCloudGallerySlots(slots);
    } catch (error) {
      if (request !== cloudGalleryRequestRef.current || !cloudGalleryOpenRef.current || owner !== accessStatusRef.current.email) return;
      setCloudGalleryError(error instanceof Error ? error.message : 'No se pudo consultar la nube. Reintenta la conexión.');
      setCloudGalleryRequiresSignIn(error instanceof CloudConnectionError && error.code === 'SESSION_REQUIRED');
    } finally { if (request === cloudGalleryRequestRef.current) setCloudGalleryLoading(false); }
  };

  const openCloudGallery = () => {
    if (isRecordingRef.current || replacingProjectRef.current) return;
    cloudGalleryOpenRef.current = true;
    setShowCloudGallery(true);
    void loadCloudGallery();
  };

  const handleLoadCloudProject = async (slot: 'active' | 'previous' = 'active') => {
    if (isRecordingRef.current || replacingProjectRef.current) return;
    const expectedOwner = accessStatusRef.current.email;
    if (tracksRef.current.some(track => getTrackClips(track).length) && !window.confirm('¿Abrir el respaldo? El proyecto actual se conservará en este dispositivo.')) return;
    if (!engine) return;
    replacingProjectRef.current = true;
    setIsLoadingCloud(true);
    try {
      if (startupResolvedRef.current) {
        const settings = sessionSettingsRef.current;
        if (!await persistStudioSession(tracksRef.current, currentBeatRef.current, settings.loopSettings, settings.currentTime,
          settings.beatVolume, activeViewRef.current, sessionOwnerRef.current, beatMixRef.current, activeProjectIdRef.current)) {
          showToast('No se pudo proteger el proyecto local. Descarga una copia.', 'error'); return;
        }
        let archived = await archiveSavedStudioSession(sessionOwnerRef.current);
        if (archived.requiresConfirmation) {
          if (!window.confirm('Se reemplazará la copia local anterior. ¿Continuar?')) return;
          archived = await archiveSavedStudioSession(sessionOwnerRef.current, true);
        }
        if (!archived.success) { showToast('No se pudo proteger la copia local anterior.', 'error'); return; }
        setHasLocalPrevious(Boolean(archived.hasPrevious));
      }
      engine.stop();
      setIsPlaying(false);
      showToast('Descargando tu proyecto desde la nube...', 'info');
      const audioCtx = await engine.ensureAudioContext();
      const cloudData = await loadProjectFromCloud(audioCtx, slot);
      if (expectedOwner !== accessStatusRef.current.email) throw new Error('La cuenta cambió durante la recuperación. El proyecto abierto se conserva.');

      if (!cloudData) {
        if (cloudGalleryOpenRef.current) void loadCloudGallery();
        cloudVerificationPendingRef.current = false;
        setCloudNeedsCheck(false);
        setCloudBackupNotice('');
        setCloudBackupStatus('Cuenta conectada · Espacio vacío');
        showToast('Este espacio no tiene proyecto. Tu proyecto local se conserva.', 'info');
        return;
      }

      // 1. Restore beat
      let loadedBeat: BeatData | null = null;
      if (cloudData.beatData) {
        const beat = cloudData.beatData;
        if (beat.customBeatBuffer) {
          const fullCustomBeat: BeatData = {
            id: beat.id || `custom-${Date.now()}`,
            title: beat.title || 'Mi Beat Guardado',
            producer: beat.producer || 'Custom Beat',
            genre: beat.genre,
            bpm: beat.bpm || 140,
            key: beat.key || 'C',
            scale: beat.scale || 'Menor',
            duration: beat.customBeatBuffer.duration,
            buffer: beat.customBeatBuffer,
            artworkGradient: beat.artworkGradient || 'linear-gradient(135deg, #1e1b4b 0%, #312e81 50%, #4338ca 100%)',
            isCustomUpload: Boolean(beat.isCustomUpload),
            detectedBpm: beat.detectedBpm,
            detectedKey: beat.detectedKey,
            isLocked: true,
          };
          loadedBeat = fullCustomBeat;
        } else if (beat.id) {
          loadedBeat = await loadSavedBeat(audioCtx, beat.id);
        }
        if (!loadedBeat) {
          const catId = getCatalogBeatId(beat.id, beat.catalogBeatId);
          if (catId) loadedBeat = await fetchCatalogBeatById(audioCtx, catId);
        }
        if (!loadedBeat) cloudData.losses.push('beat');
      }
      const cloudTracks = applyUserFXTemplatesToTracks(cloudData.tracks, loadedBeat, accessStatusRef.current.email);
      const targetOwner = expectedOwner;
      const nextLoop = cloudData.loopSettings || { enabled: false, bars: 8 as const, startBar: 0, startSec: 0, endSec: 0 };
      const nextMix = { beatFX: cloudData.beatFX || { lowPass: 20000, highPass: 20, volume: 1 }, isBeatMuted: cloudData.isBeatMuted || false };
      // Commit the fully decoded recovery locally before changing the open workspace.
      const locallySaved = await persistStudioSession(
        cloudTracks, loadedBeat, nextLoop, 0, nextMix.beatFX.volume,
        activeViewRef.current, targetOwner, nextMix, cloudData.projectId
      );

      if (!locallySaved) throw new Error('No se pudo proteger el respaldo en este dispositivo. El proyecto abierto se conserva.');
      if (expectedOwner !== accessStatusRef.current.email) throw new Error('La cuenta cambió durante la recuperación. El proyecto abierto se conserva.');
      activeProjectIdRef.current = cloudData.projectId;
      setDeviceWorkingMode(false);
      sessionOwnerRef.current = targetOwner;
      setSessionStorageUser(targetOwner);
      selectCloudProjectSlot(cloudData.slot, cloudData.revision);
      confirmCloudProject(cloudData.projectId, cloudData.revision);
      rememberCloudProjectName(cloudData.projectId, cloudData.projectName);
      setCurrentBeat(loadedBeat); currentBeatRef.current = loadedBeat; engine.setBeat(loadedBeat);
      restoreBeatMix(nextMix);
      setTracks(cloudTracks); tracksRef.current = cloudTracks;
      setLoopSettings(nextLoop); engine.setLoopSettings(nextLoop); setCurrentTime(0);
      setUndoStack([]); setRedoStack([]);
      if (cloudData.missingBeat || !loadedBeat) setShowLoadBeatModal(true);
      setRecoveryNotice(cloudData.losses.length ? `Se perdió audio de la nube (${cloudData.losses.length}). Se recuperó lo disponible.` : '');
      cloudConflictRef.current = false;
      cloudVerificationPendingRef.current = false;
      setCloudNeedsCheck(false);
      setCloudBackupNotice('');
      cloudDirtyRef.current = false;
      setCloudBackupStatus(slot === 'previous' ? 'Proyecto guardado anterior cargado' : 'Respaldo de cuenta cargado');
      setLocalBackupStatus('Copia local guardada');
      ++cloudGalleryRequestRef.current;
      cloudGalleryOpenRef.current = false;
      setShowCloudGallery(false);
      // The committed local save retires only matching audio from this project.
      setIsStartupResolved(true);
      showToast(cloudData.losses.length ? 'Respaldo recuperado con audio faltante.' : 'Proyecto recuperado.', cloudData.losses.length ? 'info' : 'success');
    } catch (err: unknown) {
      console.error('Error loading cloud project:', err);
      if (cloudGalleryOpenRef.current) {
        setCloudGalleryError(err instanceof Error ? err.message : 'No se pudo abrir este proyecto.');
        setCloudGalleryRequiresSignIn(err instanceof CloudConnectionError && err.code === 'SESSION_REQUIRED');
      }
      showToast(err instanceof Error ? err.message : 'Error al procesar proyecto de la nube.', 'error');
    } finally {
      replacingProjectRef.current = false;
      setIsLoadingCloud(false);
    }
  };

  // Export active project bundle directly to phone/device file (.rgodbeat)
  const handleExportDeviceProject = async () => {
    if (isRecordingRef.current) return;
    const hasAnyContent = currentBeat || tracksRef.current.some((t) => (t.clips && t.clips.length > 0) || t.buffer);
    if (!hasAnyContent) {
      showToast('Carga un beat o graba una voz antes de guardar tu proyecto.', 'info');
      return;
    }

    setIsSavingDevice(true);
    const exportedProjectId = activeProjectIdRef.current;
    const exportedOwner = accessStatusRef.current.email;
    showToast('💾 Generando archivo de proyecto para tu móvil...', 'info');

    try {
      await saveStudioSession(tracksRef.current, currentBeatRef.current, loopSettings, currentTime, beatFX.volume, activeViewRef.current);
      const result = await exportProjectToDeviceFile(
        tracksRef.current,
        currentBeatRef.current,
        loopSettings,
        currentTime,
        beatFX.volume,
        beatMixRef.current
      );
      if (!result.success) throw new Error(result.error || 'No se pudo guardar el archivo.');
      if (cloudVerificationPendingRef.current && exportedProjectId === activeProjectIdRef.current
        && exportedOwner === accessStatusRef.current.email) setDeviceWorkingMode(true);
      showToast(`Descarga iniciada: ${result.filename}. Comprueba el archivo antes de abrir un proyecto nuevo.`, 'success');
    } catch (err: unknown) {
      console.error('Error exporting project to device:', err);
      showToast('Error al guardar el archivo en tu dispositivo.', 'error');
    } finally {
      setIsSavingDevice(false);
    }
  };

  // Safe Exit and Auto-Save (returns to main store cleanly)
  const handleSaveAndExit = async () => {
    if (!startupResolvedRef.current || replacingProjectRef.current) {
      showToast('Termina de recuperar o elegir el proyecto antes de guardar y salir.', 'info');
      return;
    }
    try {
      if (engine && isRecordingRef.current) await engine.stopRecording();
      setIsSavingAndExiting(true);
      showToast('💾 Guardando proyecto antes de salir...', 'info');

      if (engine && isPlaying) {
        engine.pause();
        setIsPlaying(false);
      }

      // Always save local session in IndexedDB
      const saved = await saveStudioSession(
        tracksRef.current, currentBeatRef.current, loopSettings, currentTime,
        beatFX.volume, activeViewRef.current
      );
      if (!saved) {
        showToast('No se pudo guardar el proyecto. Descarga una copia antes de salir.', 'error');
        return;
      }

      let cloudPending = accessStatusRef.current.isLoggedIn && (cloudVerificationPendingRef.current || cloudConflictRef.current || !navigator.onLine);
      if (accessStatusRef.current.isLoggedIn && !cloudPending) {
        const remote = await saveProjectToCloud(tracksRef.current, currentBeatRef.current, loopSettings);
        cloudPending = !remote.success;
      }

      showToast(cloudPending ? 'Guardado en este dispositivo. Nube pendiente.' : 'Proyecto guardado.', cloudPending ? 'info' : 'success');

      setTimeout(() => {
        router.push('/');
      }, 500);
    } catch (err) {
      console.error('Error in handleSaveAndExit:', err);
      showToast('No se pudo guardar. Tu proyecto sigue abierto.', 'error');
    } finally {
      setIsSavingAndExiting(false);
    }
  };

  // Open Project File (.rgodbeat) from Device (phone or PC)
  const handleImportDeviceProject = async (file: File) => {
    if (isRecordingRef.current || replacingProjectRef.current) return;
    if (sessionOwnerRef.current === undefined || startupError) return;
    if (tracksRef.current.some(track => getTrackClips(track).length) && !window.confirm('¿Abrir archivo? El actual se conservará en este dispositivo.')) return;
    if (!engine) return;
    const settings = sessionSettingsRef.current;
    if (!await saveStudioSession(tracksRef.current, currentBeatRef.current,
      settings.loopSettings, settings.currentTime, settings.beatVolume, activeViewRef.current)) {
      showToast('No se pudo proteger el proyecto actual. Descarga una copia.', 'error'); return;
    }
    let archived = await archiveSavedStudioSession(sessionOwnerRef.current);
    if (archived.requiresConfirmation) {
      if (!window.confirm('Se reemplazará la copia local anterior. ¿Continuar?')) return;
      archived = await archiveSavedStudioSession(sessionOwnerRef.current, true);
    }
    if (!archived.success) { showToast('No se pudo conservar el proyecto actual.', 'error'); return; }
    setHasLocalPrevious(Boolean(archived.hasPrevious));
    replacingProjectRef.current = true;
    setIsOpeningDeviceProject(true);
    engine.stop();
    setIsPlaying(false);

    try {
      showToast('Abriendo archivo de proyecto desde tu dispositivo...', 'info');
      const audioCtx = await engine.ensureAudioContext();
      const restored = await importProjectFromDeviceFile(file, audioCtx, crypto.randomUUID(), sessionOwnerRef.current,
        currentBeatRef.current ? [currentBeatRef.current] : [],
        id => loadSavedBeat(audioCtx, id));

      if (!restored) {
        showToast('No se pudo leer el archivo de proyecto.', 'error');
        return;
      }

      activeProjectIdRef.current = restored.projectId;
      if (cloudWorkPausedRef.current) setDeviceWorkingMode(true);
      selectCloudProjectSlot('active');
      cloudVerificationPendingRef.current = accessStatusRef.current.isLoggedIn;
      setCloudNeedsCheck(accessStatusRef.current.isLoggedIn);
      cloudConflictRef.current = accessStatusRef.current.isLoggedIn;
      setCurrentBeat(restored.beat);
      currentBeatRef.current = restored.beat;
      engine.setBeat(restored.beat);

      currentBeatRef.current = engine.getBeat();
      restoreBeatMix(restored);
      const importedTracks = applyUserFXTemplatesToTracks(restored.tracks, restored.beat, accessStatusRef.current.email);
      setTracks(importedTracks);
      tracksRef.current = importedTracks;
      setRecoveryNotice('');
      setUndoStack([]); setRedoStack([]);

      if (restored.loopSettings) {
        setLoopSettings(restored.loopSettings);
        engine.setLoopSettings(restored.loopSettings);
      }

      if (restored.beatVolume !== undefined) {
        const nextVol = restored.beatVolume;
        setBeatFX((prev) => {
          const updated = { ...prev, volume: nextVol };
          engine.setBeatFX(updated);
          return updated;
        });
      }

      // The imported workspace is now ready.
      setIsStartupResolved(true);

      showToast('✅ Proyecto cargado con éxito desde tu dispositivo.', 'success');
    } catch (err: unknown) {
      console.error('Error importing project from device:', err);
      showToast(err instanceof Error ? err.message : 'Error al abrir el archivo de proyecto. Formato incompatible o dañado.', 'error');
    } finally {
      replacingProjectRef.current = false;
      setIsOpeningDeviceProject(false);
    }
  };

  const selectedTrack = tracks.find((t) => t.id === selectedTrackId) || tracks[0];
  const activeFXTrack = tracks.find((t) => t.id === activeFXTrackId) || null;
  const activePresetTrack = tracks.find((t) => t.id === activePresetTrackId) || null;
  const hasRecordings = tracks.some((t) => t.buffer !== null);
  const currentBeatSlotIndex = currentBeat?.isCustomUpload
    ? Math.max(1, savedCustomBeats.findIndex((b) => b.id === currentBeat.id) + 1)
    : 1;

  return (
    <div data-studio-visual-mode={lightVisuals ? 'light' : 'standard'} data-studio-ready={isStartupResolved && !startupError ? 'true' : 'false'} className={`w-full max-w-[100vw] ${
      activeView === 'editor'
        ? 'bg-[var(--studio-bg)] text-white h-dvh max-h-dvh overflow-hidden'
        : 'bg-[var(--studio-bg)] text-white h-dvh max-h-dvh overflow-hidden justify-between'
    } flex flex-col selection:bg-purple-500/30 selection:text-purple-100 transition-colors duration-200`}>
      {/* 1-Bar Count In Metronome Visual Overlay */}
      <CountInOverlay beatNumber={countInBeat} onCancel={handleCancelCountIn} />
      {isStartingNewProject && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/80 backdrop-blur-sm"
          role="dialog" aria-modal="true" aria-label="Creando proyecto" aria-busy="true">
          <p className="rounded-2xl border border-[#a855f7]/35 bg-gradient-to-b from-[#16141c] to-[#0c0b0f] p-6 text-white shadow-[0_24px_60px_rgba(0,0,0,0.72)]" role="status">
            Creando proyecto…
          </p>
        </div>
      )}
      {(isLoadingCloud || isOpeningDeviceProject) && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/80 backdrop-blur-sm"
          role="dialog" aria-modal="true" aria-label="Abriendo proyecto" aria-busy="true">
          <p className="rounded-2xl border border-[#a855f7]/40 bg-zinc-950 p-6 text-white" role="status">
            Abriendo proyecto…
          </p>
        </div>
      )}

      {/* Top Bar Header */}
      <TopBar
        onOpenLoadBeat={() => setShowLoadBeatModal(true)}
        onExport={handleExport}
        isExporting={isExporting}
        countInEnabled={countInEnabled}
        onToggleCountIn={() => setCountInEnabled(!countInEnabled)}
        hasRecordings={hasRecordings}
        isRecording={isRecording}
        activeView={activeView}
        onChangeView={setActiveView}
        canUndo={!isRecording && undoStack.length > 0}
        canRedo={!isRecording && redoStack.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        undoCount={undoStack.length}
        redoCount={redoStack.length}
        currentBeatTitle={currentBeat?.title}
        currentBeatBpm={currentBeat?.bpm}
        onOpenSettings={() => setShowAppSettings(true)}
        onOpenInstallModal={!installation.isInstalled ? () => setShowInstallModal(true) : undefined}
        projectMenuTriggerRef={projectMenuTriggerRef}
        accessStatus={accessStatus}
        onOpenUnlockModal={() => {
          setUnlockModalReason('general');
          setIsUnlockModalOpen(true);
        }}
        onLogout={handleLogout}
        onSaveCloudProject={handleSaveCloudProject}
        onLoadCloudProject={() => void handleLoadCloudProject()}
        onOpenCloudGallery={openCloudGallery}
        onLoadPreviousCloudProject={() => void handleLoadCloudProject('previous')}
        onNewProject={handleNewProject}
        onSaveDeviceProject={handleExportDeviceProject}
        onLoadDeviceProject={handleImportDeviceProject}
        isSavingDevice={isSavingDevice}
        isSavingCloud={isSavingCloud}
        isLoadingCloud={isLoadingCloud}
        hasCloudProject={Boolean(cloudProjectInfo?.hasActiveProject ?? cloudProjectInfo?.hasProject)}
        hasPreviousCloudProject={Boolean(cloudProjectInfo?.hasPreviousProject)}
        cloudSlots={cloudProjectInfo?.slots}
        onSaveAndExit={handleSaveAndExit}
        isSavingAndExiting={isSavingAndExiting}
      />

      {/* Keep cloud status compact; recovery details and device actions stay available on demand. */}
      <div className="shrink-0 border-b border-zinc-800 bg-zinc-950 px-3 py-1.5 text-[11px] leading-relaxed text-zinc-300" role="status" aria-live="polite">
        <div className="flex min-w-0 items-center justify-between gap-3">
          <p className="min-w-0 truncate">
            <span>{localBackupStatus}</span><span className="text-zinc-600"> · </span>
            <span className={cloudBackupNotice ? 'text-purple-200' : 'text-zinc-400'}>
              {cloudWorkPaused ? 'Nube pausada' : cloudBackupStatus || (isCheckingCloud ? 'Conectando…' : accessStatus.isLoggedIn ? 'Nube conectada' : 'Inicia sesión para usar la nube')}
            </span>
          </p>
          {(cloudWorkPaused || cloudNeedsCheck) && <button type="button" disabled={isCheckingCloud}
            className="shrink-0 underline underline-offset-2 text-purple-200 cursor-pointer disabled:cursor-wait disabled:opacity-60"
            onClick={() => {
              if (cloudRequiresSignIn) { setUnlockModalReason('general'); setIsUnlockModalOpen(true); }
              else void retryCloudBackup(true);
            }}>{isCheckingCloud ? 'Conectando…' : cloudRequiresSignIn ? 'Iniciar sesión' : 'Conectar'}</button>}
        </div>
        <details className="mt-0.5 text-zinc-500">
          <summary className="w-fit cursor-pointer">Estado y opciones</summary>
          <div className="mt-1 space-y-1.5">
            {cloudBackupNotice && <p className="text-purple-200">{cloudBackupNotice}</p>}
            {cloudBackupDiagnostic && <p className="break-all">{cloudBackupDiagnostic}</p>}
            {cloudNeedsCheck && !cloudWorkPaused && <button type="button" className="underline underline-offset-2 cursor-pointer"
              onClick={() => setDeviceWorkingMode(true)}>Trabajar en dispositivo</button>}
            {recoveryNotice && <p className="text-purple-200">{recoveryNotice}</p>}
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              <button type="button" disabled={isRecording || isSavingDevice || !isStartupResolved}
                className="underline underline-offset-2 text-zinc-200 disabled:opacity-50 cursor-pointer"
                onClick={handleExportDeviceProject}>{isSavingDevice ? 'Preparando archivo…' : 'Guardar en dispositivo'}</button>
              {hasLocalPrevious && <button type="button" disabled={isRecording || !isStartupResolved}
                className="underline underline-offset-2 text-zinc-400 disabled:opacity-50 cursor-pointer"
                onClick={handleRestoreLocalPrevious}>Recuperar anterior local</button>}
            </div>
            {startupError && <p className="text-[#c084fc]">{startupError} <button className="underline cursor-pointer" onClick={() => window.location.reload()}>Reintentar</button></p>}
          </div>
        </details>
      </div>
      {accessStatus.hasActivePass &&
        accessStatus.daysRemaining <= 3 &&
        !dismissExpirationBanner &&
        !['admin@rgodbeat.com', 'rgamezmusic@gmail.com', 'rgodbeat@gmail.com'].includes(
          accessStatus.email?.toLowerCase() || ''
        ) && (
          <div className="bg-gradient-to-r from-red-950/95 via-[#16141c]/90 to-red-950/95 border-b border-[#a855f7]/40 px-3 sm:px-6 py-2.5 flex items-center justify-between text-xs text-purple-100 z-20 shadow-lg shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <AlertTriangle className="w-4 h-4 text-[#c084fc] shrink-0 animate-bounce" />
              <span className="truncate sm:whitespace-normal font-sans">
                Tu pase vence en{' '}
                <span className="text-[#c084fc] font-bold underline font-mono">
                  {accessStatus.daysRemaining} {accessStatus.daysRemaining === 1 ? 'día' : 'días'}
                </span>
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0 ml-3">
              <button
                onClick={() => {
                  setUnlockModalReason('general');
                  setIsUnlockModalOpen(true);
                }}
                className="px-3 py-1 rounded-lg bg-gradient-to-r from-[#a855f7] to-[#7c3aed] hover:from-[#c084fc] hover:to-[#a855f7] text-white font-extrabold active:scale-95 text-xs transition-all cursor-pointer shadow-md"
              >
                Renovar Pase ($10)
              </button>
              <button
                onClick={() => setDismissExpirationBanner(true)}
                className="text-zinc-400 hover:text-white px-1 text-xs cursor-pointer"
                title="Ocultar aviso"
              >
                ✕
              </button>
            </div>
          </div>
        )}

      {/* Local Previous Recording Available Banner (when current project has no takes) */}
      {hasLocalPrevious && !hasRecordings && (
        <div className="bg-[#16141c]/90 border-b border-[#a855f7]/30 px-3 sm:px-6 py-2 flex items-center justify-between text-xs text-purple-100 z-20 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-[#fbbf24] shrink-0" />
            <span className="truncate">
              Tienes una <strong>grabación anterior guardada en este dispositivo</strong>.
            </span>
          </div>
          <button
            type="button"
            onClick={handleRestoreLocalPrevious}
            disabled={isRecording || !isStartupResolved}
            className="px-3 py-1 rounded-lg bg-gradient-to-r from-[#a855f7] to-[#7c3aed] hover:from-[#c084fc] hover:to-[#a855f7] text-white font-bold active:scale-95 text-xs transition-all shrink-0 ml-3 cursor-pointer"
          >
            Abrir grabación anterior
          </button>
        </div>
      )}

      {/* Cloud Project Available Notification Banner (if saved project exists and workspace is fresh) */}
      {cloudProjectInfo?.hasProject && !hasRecordings && (
        <div className="bg-emerald-950/40 border-b border-emerald-500/30 px-3 sm:px-6 py-2 flex items-center justify-between text-xs text-emerald-200 z-20 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Cloud className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="truncate">
              Proyecto actual guardado en tu cuenta:{' '}
              <strong className="text-white font-mono">{cloudProjectInfo.projectMeta?.beatTitle}</strong>
              {cloudProjectInfo.projectMeta?.takesCount ? ` (${cloudProjectInfo.projectMeta.takesCount} tomas)` : ''}
            </span>
          </div>
          <button
            onClick={openCloudGallery}
            disabled={isLoadingCloud}
            className="px-3 py-1 rounded-lg bg-emerald-500 text-black font-bold hover:bg-emerald-400 active:scale-95 text-xs transition-all shrink-0 ml-3 cursor-pointer"
          >
            {isLoadingCloud ? 'Cargando...' : 'Ver proyectos'}
          </button>
        </div>
      )}

      {/* Main Studio Viewport Canvas */}
      <main className={`flex-1 min-h-0 flex flex-col items-center w-full mx-auto ${
        activeView === 'editor'
          ? 'overflow-y-auto px-1 sm:px-4 pb-1 pt-1 bg-[#09090b]'
          : 'overflow-hidden px-2 pb-1 pt-0.5 bg-[var(--studio-bg)] justify-between'
      }`}>
        {activeView === 'studio' ? (
          <div className="w-full max-w-xl flex-1 min-h-0 flex flex-col items-center justify-between">
            {/* Core Artwork & Unified Transport Player (1 Play, 1 Rec, Tempo & Escalas) */}
            <ArtworkPlayer
              lightVisuals={lightVisuals}
              beat={currentBeat}
              isPlaying={isPlaying}
              currentTime={currentTime}
              loopSettings={loopSettings}
              onPlayPause={handlePlayPause}
              onSeek={handleSeek}
              onToggleLoop={handleToggleLoop}
              onOpenLoopSettings={() => setShowLoopModal(true)}
              onOpenBeatFX={() => setShowBeatFXModal(true)}
              onOpenLoadBeat={() => setShowLoadBeatModal(true)}
              beatVolume={beatFX.volume}
              onChangeBeatVolume={(vol) => setBeatFX({ ...beatFX, volume: vol })}
              isBeatMuted={isBeatMuted}
              onToggleBeatMute={() => setIsBeatMuted((m) => !m)}
              beatPitchSemitones={beatFX.pitchSemitones ?? 0}
              onDetectKeyAndBpm={handleDetectCurrentBeat}
              isAnalyzingBeat={isAnalyzingBeat}
              isRecording={isRecording}
              isRecArmed={isRecArmed}
              onToggleRecArmed={handleToggleRecArmed}
              selectedTrack={selectedTrack}
              onStartRecord={handleStartRecord}
              onStopRecord={handleStopRecord}
              countInEnabled={countInEnabled}
              onToggleCountIn={() => setCountInEnabled(!countInEnabled)}
              bluetoothSyncEnabled={bluetoothSyncEnabled}
              bluetoothOffsetMs={bluetoothOffsetMs}
              onToggleBluetoothSync={handleToggleBluetoothSync}
              monitoringEnabled={monitoringEnabled}
              onToggleMonitoring={handleToggleMonitoring}
              preferPhoneMic={preferPhoneMic}
              onTogglePhoneMic={handleTogglePhoneMic}
              getMicLevel={() => (engine ? engine.getMicInputLevel() : 0)}
              getMicStatus={() => (engine ? engine.getMicInputStatus() : { level: 0, isSaturated: false, gainReductionDb: 0 })}
              getInputMeter={() => (engine ? engine.getInputMeter() : { peak: 0, rms: 0, peakDb: -100, rmsDb: -100, clipping: false })}
              getLiveRecordingWaveform={() => (engine ? engine.getLiveRecordingWaveform() : null)}
              inputChannelMode={audioHardwareConfig.channelMode}
              onCycleInputChannelMode={handleCycleInputChannelMode}
              inputPreviewActive={inputPreviewActive}
              onToggleInputPreview={() => void handleToggleInputPreview()}
              activeInputLabel={activeInputLabel}
              audioHealth={audioHealth}
              bluetoothDetected={bluetoothDetected}
              isMobileDevice={isMobileDevice}
              hasExternalInterface={hasExternalInterface}
              onRecoverAudio={() => void handleRecoverAudio()}
              onOpenAudioSettings={() => {
                void refreshAudioDevices(false);
                setShowAppSettings(true);
              }}
              onChangeBpm={(newBpm) => {
                if (currentBeat) {
                  const updated = { ...currentBeat, bpm: newBpm };
                  setCurrentBeat(updated);
                  currentBeatRef.current = updated;
                  if (engine) engine.updateBeatBpm(newBpm);
                }
              }}
              onChangeTonality={handleChangeTonality}
            />

            {/* Vocal Track Selector Dropdown (Lista Desplegable - minimal space) */}
            <VocalTrackDropdown
              tracks={tracks}
              selectedTrackId={selectedTrackId}
              onSelectTrack={handleSelectTrack}
              onToggleMute={handleToggleMute}
              onToggleSolo={handleToggleSolo}
              onChangeVolume={handleChangeTrackVolume}
              onChangePan={handleChangeTrackPan}
              onOpenFX={(trackId) => setActiveFXTrackId(trackId)}
              onOpenPresets={(trackId) => setActivePresetTrackId(trackId)}
              onAddBackingTrack={handleAddBackingTrack}
              canAddMoreTracks={canAddMoreTracks}
              isRecording={isRecording}
              activeRecordingTrackId={activeRecordingTrackId}
              canUndo={!isRecording && undoStack.length > 0}
              canRedo={!isRecording && redoStack.length > 0}
              onUndo={handleUndo}
              onRedo={handleRedo}
            />
          </div>
        ) : (
          /* Dedicated Editing Workspace (Timeline with Beat + Vocal Tracks, moveable clips, micro-latency nudge, 2 leads) */
          <div className="w-full max-w-4xl flex flex-col items-center shrink-0 relative">
            {/* Signature collage watermark pattern */}
            {!lightVisuals && <SignatureCollageBackdrop />}

            {/* Multitrack Workspace: Action buttons fixed above, and tracks independently scrolling below */}
            <div className="w-full flex flex-col relative z-10">
              <TimelineWorkspace
                beat={currentBeat}
              tracks={tracks}
              currentTime={currentTime}
              isPlaying={isPlaying}
              onPlayPause={handlePlayPause}
              onSeek={handleSeek}
              onMoveTake={handleMoveTake}
              onStartDragMove={handleStartDragMove}
              onCommitDragMove={handleCommitDragMove}
              onDuplicateTake={handleDuplicateTake}
              onDeleteTake={handleDeleteTake}
              onToggleMute={handleToggleMute}
              onToggleSolo={handleToggleSolo}
              onChangeVolume={handleChangeTrackVolume}
              onChangePan={handleChangeTrackPan}
              beatVolume={beatFX.volume}
              onChangeBeatVolume={(vol) => setBeatFX((prev) => ({ ...prev, volume: vol }))}
              isBeatMuted={isBeatMuted}
              onToggleBeatMute={handleToggleBeatMute}
              onAddBackingTrack={handleAddBackingTrack}
              canAddMoreTracks={canAddMoreTracks}
              onDeleteTrack={handleDeleteCustomTrack}
              onOpenFX={(trackId) => setActiveFXTrackId(trackId)}
              onOpenPresets={(trackId) => setActivePresetTrackId(trackId)}
              selectedTrackId={selectedTrackId}
              onSelectTrack={handleSelectTrack}
              canUndo={!isRecording && undoStack.length > 0}
              canRedo={!isRecording && redoStack.length > 0}
              onUndo={handleUndo}
              onRedo={handleRedo}
              undoCount={undoStack.length}
              redoCount={redoStack.length}
              onOpenLoadBeat={() => setShowLoadBeatModal(true)}
              currentBeatSlotIndex={currentBeatSlotIndex}
              totalSavedBeatsCount={savedCustomBeats.length}
              loopSettings={loopSettings}
              onOpenLoopModal={() => setShowLoopModal(true)}
              isRecording={isRecording}
              isRecArmed={isRecArmed}
              onToggleRecArmed={handleToggleRecArmed}
              activeRecordingTrackId={activeRecordingTrackId}
              getLiveRecordingWaveform={() => (engine ? engine.getLiveRecordingWaveform() : null)}
              onStartRecord={handleStartRecord}
              onStopRecord={handleStopRecord}
              onSplitTake={handleSplitTake}
              onTrimTake={handleTrimTake}
              onToggleLockTake={handleToggleLockTake}
              onResizeClipEdge={handleResizeClipEdge}
              onSetClipFades={handleSetClipFades}
              onSetClipStretch={handleSetClipStretch}
              onMoveClipToTrack={handleMoveClipToTrack}
            />
            </div>
          </div>
        )}
      </main>

      {/* Bottom Screen Export Action Dock: Spacious, easy to reach on mobile & desktop */}
      <footer className="shrink-0 z-40 bg-[#0c0b0f]/95 backdrop-blur-md border-t border-[#a855f7]/25 px-4 py-2 flex items-center justify-between pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-12px_40px_rgba(0,0,0,0.75)]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2.5 h-2.5 rounded-full bg-[#fbbf24] shrink-0 shadow-[0_0_8px_rgba(251,191,36,0.7)]" />
          <div className="flex flex-col min-w-0">
            <span className="text-xs font-mono font-bold text-white truncate">
              {currentBeat?.title || 'Mi Proyecto'}
            </span>
            <span className="text-[10px] font-mono text-white/70 truncate">
              {tracks.reduce((acc, t) => acc + (t.clips?.length || (t.buffer ? 1 : 0)), 0)} tomas de voz
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleExport}
          disabled={isRecording}
          className="flex items-center gap-2 px-4 py-2 sm:px-5 sm:py-2.5 rounded-xl bg-gradient-to-r from-[#a855f7] to-[#7c3aed] hover:from-[#c084fc] hover:to-[#a855f7] text-white font-mono font-bold text-xs sm:text-sm tracking-wide shadow-lg shadow-purple-500/30 active:scale-95 transition-all cursor-pointer shrink-0"
          title="Publicar en YouTube o descargar tu canción"
        >
          <Download className="w-4 h-4 stroke-[2.5]" />
          <span>EXPORTAR</span>
        </button>
      </footer>

      {/* Toast Notification Container */}
      {toastMessage && (
        <div role="status" aria-live="polite" aria-atomic="true" className="pointer-events-none fixed bottom-20 left-1/2 -translate-x-1/2 z-[210] flex items-start gap-2 px-4 py-2.5 rounded-2xl bg-[#16141c]/95 text-white border border-[#a855f7]/35 shadow-2xl backdrop-blur-md animate-in slide-in-from-bottom duration-200 text-xs leading-relaxed font-mono w-max max-w-[90vw]">
          {toastMessage.type === 'error' && (
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
          )}
          {toastMessage.type === 'success' && (
            <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          {toastMessage.type === 'info' && (
            <Info className="w-4 h-4 text-[#c084fc] shrink-0" />
          )}
          <span className="min-w-0 whitespace-normal break-words">{toastMessage.text}</span>
        </div>
      )}

      {/* Vocal FX Bottom Sheet / Modal (with Auto-Tune & 5 Tonalities) */}
      {activeFXTrackId && (
        <VocalFXModal
          track={activeFXTrack}
          bpm={currentBeat?.bpm || 140}
          beatKey={currentBeat?.key}
          onClose={() => setActiveFXTrackId(null)}
          onChangeFX={handleChangeVocalFX}
          onChangePan={(pan) => activeFXTrackId && handleChangeTrackPan(activeFXTrackId, pan)}
          audioCtx={engine ? engine.getAudioContext() : null}
        />
      )}

      {/* Channel Presets Quick Picker Modal */}
      {activePresetTrackId && (
        <VocalPresetModal
          track={activePresetTrack}
          onClose={() => setActivePresetTrackId(null)}
          onSelectPreset={(presetId) => handleApplyVocalPreset(activePresetTrackId, presetId)}
          onResetNatural={() => handleResetVocalPreset(activePresetTrackId)}
        />
      )}

      {/* Beat FX Modal */}
      {showBeatFXModal && (
        <BeatFXModal
          fx={beatFX}
          onClose={() => setShowBeatFXModal(false)}
          onChangeFX={setBeatFX}
          onReset={() =>
            setBeatFX({
              lowPass: 20000,
              highPass: 20,
              volume: 1.0,
              pitchSemitones: 0,
            })
          }
        />
      )}

      {/* Loop Settings Modal */}
      {showLoopModal && (
        <LoopModal
          loopSettings={loopSettings}
          bpm={currentBeat?.bpm || 140}
          duration={currentBeat?.duration || 0}
          onClose={() => setShowLoopModal(false)}
          onChangeLoop={setLoopSettings}
        />
      )}

      {/* Load Beat & Audio File Upload Modal with Auto BPM & Key Detection */}
      {showLoadBeatModal && (
        <LoadBeatModal
          currentBeat={currentBeat}
          savedCustomBeats={savedCustomBeats}
          onSelectBeat={handleSelectBeat}
          onUploadBeat={handleUploadBeat}
          onDeleteSavedBeat={handleDeleteSavedBeat}
          onClose={() => setShowLoadBeatModal(false)}
          audioCtx={engine ? engine.getAudioContext() : null}
        />
      )}

      {showCloudGallery && <CloudProjectGalleryModal
        slots={cloudGallerySlots}
        loading={cloudGalleryLoading}
        opening={isLoadingCloud}
        deletingSlot={deletingCloudSlot}
        error={cloudGalleryError}
        requiresSignIn={cloudGalleryRequiresSignIn}
        owner={accessStatus.email}
        projectId={activeProjectIdRef.current}
        onClose={closeCloudGallery}
        onRefresh={() => void loadCloudGallery()}
        onSignIn={() => { closeCloudGallery(); setCloudRequiresSignIn(true); setUnlockModalReason('general'); setIsUnlockModalOpen(true); }}
        onOpen={(slot) => void handleLoadCloudProject(slot)}
        onDelete={(slotInfo) => void handleDeleteCloudProject(slotInfo)}
      />}

      {/* Export and YouTube publication */}
      {showCloudSaveDialog && <CloudProjectSaveModal
        initialName={getCloudProjectName(activeProjectIdRef.current) || currentBeat?.title || 'Mi Proyecto'}
        projectId={activeProjectIdRef.current}
        slots={cloudSaveSlots}
        loading={cloudSaveSlotsLoading}
        saving={isSavingCloud}
        error={cloudSaveError}
        requiresSignIn={cloudRequiresSignIn}
        onClose={closeCloudSaveDialog}
        onRetry={() => void loadCloudSaveSlots()}
        onSignIn={() => { closeCloudSaveDialog(); setUnlockModalReason('general'); setIsUnlockModalOpen(true); }}
        onSaveDevice={() => { closeCloudSaveDialog(); void handleExportDeviceProject(); }}
        onSave={(slot, name) => void confirmCloudSave(slot, name)}
      />}

      {showExportModal && <ExportModal
        isOpen={showExportModal}
        onClose={() => setShowExportModal(false)}
        engine={engine}
        beat={currentBeat}
        tracks={tracks}
        beatPitchSemitones={beatFX.pitchSemitones ?? 0}
        onShowToast={showToast}
        accountArtistName={accessStatus.isLoggedIn && accessStatus.name !== 'Artista' ? accessStatus.name : ''}
        isDemo={accessStatus.isDemo}
        onOpenUnlockModal={() => {
          setShowExportModal(false);
          setUnlockModalReason('export');
          setIsUnlockModalOpen(true);
        }}
      />}

      {unlockWasOpened && <UnlockPassModal
        isOpen={isUnlockModalOpen}
        onClose={() => setIsUnlockModalOpen(false)}
        reason={unlockModalReason}
        userEmail={cloudRequiresSignIn ? null : accessStatus.email}
        key={cloudRequiresSignIn ? 'reconnect' : 'access'}
        onAuthSuccess={async () => {
          await refreshStudioAccess(true);
          if (startupError) window.location.reload();
        }}
      />}

      {showAppSettings && <StudioSettingsModal lightVisuals={lightVisuals} onChangeLightVisuals={setLightVisuals}
        returnFocusRef={projectMenuTriggerRef}
        busyReason={isRecording ? 'Termina la grabación antes de limpiar.'
          : isPlaying ? 'Pausa la reproducción antes de limpiar.'
          : isLoadingCloud || isOpeningDeviceProject || isStartingNewProject || !isStartupResolved ? 'Espera a que el proyecto esté listo antes de limpiar.' : null}
        audioHardwareConfig={audioHardwareConfig}
        audioInputDevices={audioInputDevices}
        audioOutputDevices={audioOutputDevices}
        hasAudioDeviceLabels={hasAudioDeviceLabels}
        onRefreshAudioDevices={refreshAudioDevices}
        onUpdateAudioHardware={handleUpdateAudioHardware}
        monitoringEnabled={monitoringEnabled}
        onToggleMonitoring={handleToggleMonitoring}
        inputPreviewActive={inputPreviewActive}
        onToggleInputPreview={() => void handleToggleInputPreview()}
        getInputMeter={() => (engine ? engine.getInputMeter() : { peak: 0, rms: 0, peakDb: -100, rmsDb: -100, clipping: false })}
        latencyTelemetry={engine ? engine.getHardwareLatencyInfo() : null}
        onCalibrateLatency={handleCalibrateLatency}
        isMobileDevice={isMobileDevice}
        deviceLabel={deviceProfile?.label}
        hasExternalInterface={hasExternalInterface}
        isRecording={isRecording}
        onClose={() => setShowAppSettings(false)} />}

      {showInstallModal && (
        <InstallAppModal
          isOpen={showInstallModal}
          onClose={() => setShowInstallModal(false)}
        />
      )}

    </div>
  );
}

export { App as StudioApp };
