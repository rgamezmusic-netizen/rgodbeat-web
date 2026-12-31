import {
  BeatData,
  BeatFX,
  LoopSettings,
  VocalClip,
  VocalFX,
  VocalTrack,
  VocalTrackId,
} from '../types/audio';
import { createReverbImpulse } from './reverbImpulse';
import { audioBufferToWav, extractWaveformPeaks, WAVEFORM_SAMPLE_COUNT } from './wavEncoder';
import { processVocalTune } from './pitchCorrection';
import { pitchShiftAudioBuffer } from './timeStretch';
import { getProjectDuration, getRenderDuration, getTrackClips } from './clipEditing';
import type { RecordingCheckpoint } from './recordingRecovery';
import {
  analyzeAudioBufferRms,
  computeNoiseGateCurveSlice,
  enhanceVocalAudioBuffer,
  type AudioRmsAnalysis,
} from './vocalEnhance';
import {
  getVocalPresetProfile,
  makeVocalSaturationCurve,
  type VocalPresetDspProfile,
} from './vocalPresets';
import {
  isLikelyExternalInterfaceLabel,
  linearToDbfs,
  type AudioHealthStatus,
  type AudioInputMeter,
  type AudioInterruptionReason,
  type InputChannelMode,
  type LatencyCalibrationResult,
} from './audioDevices';

function isVocalFXTransparent(fx: VocalFX): boolean {
  if (fx.presetId) return false;
  if (fx.eq.lowCut || fx.eq.highCut) return false;
  if (Math.abs(fx.eq.low) > 0.05 || Math.abs(fx.eq.mid) > 0.05 || Math.abs(fx.eq.high) > 0.05) return false;
  if ((fx.comp?.amount ?? 0) > 0.005) return false;
  if ((fx.deEsser?.amount ?? 0) > 0.005) return false;
  if ((fx.saturation?.amount ?? 0) > 0.005) return false;
  if ((fx.delay?.mix ?? 0) > 0.005 && fx.delay?.division !== 'OFF') return false;
  if ((fx.reverb?.mix ?? 0) > 0.005) return false;
  return true;
}

interface VocalChannelNodes {
  lowCut: BiquadFilterNode;
  lowCut2: BiquadFilterNode;
  mudCut: BiquadFilterNode;
  bodyWarmth: BiquadFilterNode;
  intimacyBoost: BiquadFilterNode;
  presenceBoost: BiquadFilterNode;
  deEsserPre: BiquadFilterNode;
  deEsserComp: DynamicsCompressorNode;
  deEsserPost: BiquadFilterNode;
  deEsser: BiquadFilterNode;
  deEsser2: BiquadFilterNode;
  airSheen: BiquadFilterNode;
  highCut: BiquadFilterNode;
  highCut2: BiquadFilterNode;
  compressor: DynamicsCompressorNode;
  levelerCompressor: DynamicsCompressorNode;
  saturation: WaveShaperNode;
  // Post-FX 3-band general voice balance (after preset character, comp & saturation)
  lowEq: BiquadFilterNode;
  midEq: BiquadFilterNode;
  highEq: BiquadFilterNode;
  // Stereo micro-doubler texture send
  doublerHp: BiquadFilterNode;
  doublerLp: BiquadFilterNode;
  doublerDelayL: DelayNode;
  doublerDelayR: DelayNode;
  doublerLfo: OscillatorNode;
  doublerLfoGainL: GainNode;
  doublerLfoGainR: GainNode;
  doublerPanL: StereoPannerNode | null;
  doublerPanR: StereoPannerNode | null;
  doublerMix: GainNode;
  // Delay & Reverb sends (True Stereo Ping-Pong Analog Delay + Abbey-Road FDN Reverb)
  delay: DelayNode;
  delayR: DelayNode;
  delayFeedback: GainNode;
  delayMix: GainNode;
  delayFilterHp: BiquadFilterNode;
  delayFilterLp: BiquadFilterNode;
  delayPanL: StereoPannerNode | null;
  delayPanR: StereoPannerNode | null;
  reverbPreDelay: DelayNode;
  reverbConvolver: ConvolverNode;
  reverbFilterHp: BiquadFilterNode;
  reverbFilterLp: BiquadFilterNode;
  reverbMix: GainNode;
  trackGain: GainNode;
  panner: StereoPannerNode | null;
}

export interface AudioEngineCallbacks {
  onTimeUpdate: (currentTime: number) => void;
  onPlaybackEnded: () => void;
  onCountInBeat: (beat: number) => void;
  onRecordingFinished: (
    trackId: VocalTrackId,
    buffer: AudioBuffer,
    waveform: number[],
    explicitStartOffset?: number,
    takeId?: string
  ) => void;
  onRecordingAborted: () => void;
  onRecordingCheckpoint?: (checkpoint: RecordingCheckpoint) => void;
  onError: (msg: string) => void;
  onAudioStateChange?: (status: AudioHealthStatus) => void;
}

// 1-second silent WAV base64 data URI (valid PCM 16-bit 44.1kHz mono silence)
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

/**
 * Analog Tape-Style Soft-Knee Saturation (mathematically prevents digital square-wave clipping).
 * - Linear pass-through (|x| <= 0.78) ensures 100% bit-exact recording for normal dynamics.
 * - C1-continuous hyperbolic tangent smooth knee above 0.78 curves loud transients smoothly.
 * - Strict asymptotic ceiling at 0.94 (-0.54 dBFS) guarantees zero digital distortion / harsh crackling.
 */
function softSaturateSample(val: number): number {
  if (val >= -0.78 && val <= 0.78) return val;
  const sign = val < 0 ? -1 : 1;
  const abs = Math.abs(val);
  const knee = 0.78;
  const headroom = 0.16;
  return sign * (knee + headroom * Math.tanh((abs - knee) / headroom));
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private silentAudioEl: HTMLAudioElement | null = null;
  private callbacks: AudioEngineCallbacks;

  // Beat Nodes
  private beatData: BeatData | null = null;
  private beatSource: AudioBufferSourceNode | null = null;
  private beatHighPassNode: BiquadFilterNode | null = null;
  private beatLowPassNode: BiquadFilterNode | null = null;
  private beatGainNode: GainNode | null = null;
  private isBeatMuted: boolean = false;

  // Master Chain with 80 Hz LR4 Sidechain Crossover & Dynamic Glue
  private masterGainNode: GainNode | null = null;
  private masterBassFilter: BiquadFilterNode | null = null;
  private masterBassFilter2: BiquadFilterNode | null = null;
  private masterMidHighFilter: BiquadFilterNode | null = null;
  private masterMidHighFilter2: BiquadFilterNode | null = null;
  private masterCompressorNode: DynamicsCompressorNode | null = null;
  private masterLimiterNode: DynamicsCompressorNode | null = null;
  private masterAnalyserNode: AnalyserNode | null = null;
  private rmsAnalysisCache: WeakMap<AudioBuffer, AudioRmsAnalysis> = new WeakMap();

  // Vocal Track Source Nodes (keyed by `${trackId}-${clipId}`)
  private vocalSources: Map<string, AudioBufferSourceNode> = new Map();
  private vocalSourceId = 0;
  private vocalNodes: Map<VocalTrackId, VocalChannelNodes> = new Map();

  // State
  private isPlaying = false;
  private isRecording = false;
  private recordingTrackId: VocalTrackId | null = null;
  private currentPlaybackPosition = 0; // seconds into the beat
  private playbackStartCtxTime = 0;
  private playbackScheduledCtxTime = 0;
  private playbackDisplayOrigin = 0;
  private animationFrameId: number | null = null;
  private playbackRequestId = 0;
  private playbackLoop: { start: number; end: number; nextStart: number } | null = null;
  private loopScheduler: ReturnType<typeof setTimeout> | null = null;
  private recordingVocalEnd = Infinity;

  // Recording
  private micStream: MediaStream | null = null;
  private microphoneRequest: Promise<MediaStream> | null = null;
  private microphoneRequestId = 0;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micChannelSplitter: ChannelSplitterNode | null = null;
  private micChannelMerger: ChannelMergerNode | null = null;
  private micHighPassFilter: BiquadFilterNode | null = null;
  private micInputGain: GainNode | null = null;
  private micInputGainValue = 1.65;
  private micIsClipping = false;
  private micClipTimestamp = 0;
  private micAnalyser: AnalyserNode | null = null;
  private micLevelSamples = new Float32Array(2048);
  private monitoringGainNode: GainNode | null = null;
  private isMonitoringEnabled: boolean = false;
  private monitoringVolume: number = 1.0;
  private preferPhoneMic: boolean = false;
  private selectedInputDeviceId: string = '';
  private selectedOutputDeviceId: string = '';
  private inputChannelMode: InputChannelMode = 'ch1';
  private proInterfaceMode: boolean = false;
  private autoLatencyCompensation: boolean = true;
  private isInputPreviewActive: boolean = false;
  private isCalibratingLatency: boolean = false;
  private lastInterruptionReason: AudioInterruptionReason = null;
  private currentRecordingChannels: 1 | 2 = 1;
  private recordedPCMChunksR: Float32Array[] = [];
  private scriptProcessor: ScriptProcessorNode | null = null;
  private pcmRecorder: AudioWorkletNode | null = null;
  private recorderModule: Promise<void> | null = null;
  private recorderSilentGain: GainNode | null = null;
  private captureStartFrame = Infinity;
  private capturedFirstFrame: number | null = null;
  private captureNextFrame: number | null = null;
  private captureEndFrame = Infinity;
  private recorderCommandId = 0;
  private recorderAcks = new Map<number, (frame: number) => void>();
  private compatibilityStopAck: (() => void) | null = null;
  private recordingRequestId = 0;
  private startingRecording = false;
  private switchingRecording = false;
  private latestVocalTracks: VocalTrack[] = [];
  private disposed = false;
  private recordedPCMChunks: Float32Array[] = [];
  private liveRecPeaks: number[] = [];
  private liveRecRms: number[] = [];
  private liveRecSampleAcc = 0;
  private liveRecPeakAcc = 0;
  private liveRecSqSumAcc = 0;
  private readonly liveRecBucketSec = 0.025; // 40 waveform columns/sec for crisp live writing
  private recordingTakeId = '';
  private recordingStartBeatTime = 0;
  private recordingLatencyCompensation = -0.025; // -25ms default pocket calibration
  private recordingTimelineOrigin = 0;
  private takeLatencyCompensation = -0.025;
  private finalizingRecording: Promise<void> | null = null;

  // Settings
  private loopSettings: LoopSettings = {
    enabled: false,
    bars: 8,
    startBar: 0,
    startSec: 0,
    endSec: 0,
  };

  private beatFX: BeatFX = {
    lowPass: 20000,
    highPass: 20,
    volume: 0.80,
    pitchSemitones: 0,
  };

  private pitchedBeatCache: { beatId: string; semitones: number; buffer: AudioBuffer } | null = null;

  // Reverb Impulse Buffers cache
  private reverbImpulses: Map<string, AudioBuffer> = new Map();

  constructor(callbacks: AudioEngineCallbacks) {
    this.callbacks = callbacks;
  }

  /**
   * Prepare buffers while suspended; resume playback only on user interaction.
   */
  public async ensureAudioContext({ resume = true }: { resume?: boolean } = {}): Promise<AudioContext> {
    if (!this.ctx) {
      const AudioCtxClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      try {
        // Optimal audio sweet spot: 'interactive' latency requests the smallest hardware
        // buffer (128-256 samples). Omitting hardcoded sampleRate allows CoreAudio (iOS/Mac)
        // and AAudio (Android) to use the device DAC's native hardware rate directly,
        // eliminating heavy CPU and memory bandwidth kernel resampling.
        this.ctx = new AudioCtxClass({
          latencyHint: 'interactive',
        });
      } catch {
        this.ctx = new AudioCtxClass();
      }
      this.setupMasterGraph();

      if (this.selectedOutputDeviceId) {
        void this.applyOutputSinkId(this.selectedOutputDeviceId);
      }

      // Listen for mobile OS hardware interruptions (incoming phone calls, Siri, alarms, Bluetooth switches)
      this.ctx.onstatechange = () => {
        if (!this.ctx) return;
        const stateStr = this.ctx.state as string;
        if (stateStr === 'interrupted' || stateStr === 'suspended') {
          if (this.isRecording || this.isPlaying) {
            this.lastInterruptionReason = 'call_or_os';
          }
          if (this.isRecording) {
            this.stopRecording();
          } else if (this.isPlaying) {
            this.pause();
          }
        } else if (stateStr === 'running') {
          this.lastInterruptionReason = null;
        }
        this.emitAudioHealth();
      };
      this.emitAudioHealth();
    }
    if (resume && (this.ctx.state === 'suspended' || (this.ctx.state as string) === 'interrupted')) {
      await this.ctx.resume();
      if (this.ctx.state === 'running') {
        this.lastInterruptionReason = null;
      }
      this.emitAudioHealth();
    }
    return this.ctx;
  }

  private emitAudioHealth() {
    if (!this.callbacks.onAudioStateChange) return;
    if (!this.ctx) {
      this.callbacks.onAudioStateChange({
        state: 'idle',
        sampleRate: 48000,
        interruptionReason: this.lastInterruptionReason,
      });
      return;
    }
    const rawState = this.ctx.state as string;
    const state: AudioHealthStatus['state'] =
      rawState === 'running'
        ? 'running'
        : rawState === 'interrupted'
          ? 'interrupted'
          : 'suspended';
    this.callbacks.onAudioStateChange({
      state,
      sampleRate: this.ctx.sampleRate,
      interruptionReason: this.lastInterruptionReason,
    });
  }

  public getAudioHealth(): AudioHealthStatus {
    if (!this.ctx) {
      return { state: 'idle', sampleRate: 48000, interruptionReason: this.lastInterruptionReason };
    }
    const rawState = this.ctx.state as string;
    return {
      state: rawState === 'running' ? 'running' : rawState === 'interrupted' ? 'interrupted' : 'suspended',
      sampleRate: this.ctx.sampleRate,
      interruptionReason: this.lastInterruptionReason,
    };
  }

  public async recoverAudioSession(): Promise<boolean> {
    try {
      await this.ensureAudioContext({ resume: true });
      this.lastInterruptionReason = null;
      this.emitAudioHealth();
      return this.ctx?.state === 'running';
    } catch {
      this.emitAudioHealth();
      return false;
    }
  }

  /**
   * Forces mobile OS (iOS Safari & Android) to elevate the Web Audio session to
   * high-priority Media Playback (Loudspeaker). Bypasses the iPhone physical mute
   * switch and prevents audio from being muted or routed to the earpiece when
   * headphones are not connected.
   *
   * CRITICAL FOR RECORDING STUDIO:
   * When playing audio (and not actively recording), ALWAYS use 'playback' mode.
   * 'playback' routes audio to the high-power stereo loudspeakers at full fidelity,
   * completely bypassing the earpiece/telephone call filter and physical silent switch.
   */
  public triggerMobileSpeakerRouting() {
    if (typeof window === 'undefined') return;
    if (this.isRecording || this.startingRecording || this.microphoneRequest || this.micStream?.active) return;
    try {
      if (typeof navigator !== 'undefined' && 'audioSession' in navigator) {
        try {
          const session = (navigator as unknown as { audioSession: { type: string } }).audioSession;
          if (session.type !== 'playback') {
            session.type = 'playback';
          }
        } catch { }
        return; // W3C AudioSession API directly elevates OS hardware, no media tag needed
      }

      // Legacy fallback only for old iOS versions (< 16.4) without navigator.audioSession
      if (!this.silentAudioEl) {
        this.silentAudioEl = new Audio(SILENT_WAV_DATA_URI);
        this.silentAudioEl.loop = false;
        this.silentAudioEl.volume = 0.01;
        this.silentAudioEl.setAttribute('playsinline', 'true');
        this.silentAudioEl.setAttribute('webkit-playsinline', 'true');
      }

      const p = this.silentAudioEl.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => { });
      }
    } catch { }
  }

  /**
   * Hardware audio unlock for mobile Safari / Chrome.
   * Plays a silent 1-sample buffer and resumes AudioContext synchronously on user gesture.
   */
  public async unlockAudio(): Promise<void> {
    this.triggerMobileSpeakerRouting();
    if (!this.ctx) await this.ensureAudioContext({ resume: false });
    if (!this.ctx || this.disposed) throw new Error('El audio no está disponible. Vuelve a abrir Studio.');
    if (this.ctx.state === 'suspended' || (this.ctx.state as string) === 'interrupted') {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        // Called from Play/REC's real gesture; do not let a stalled browser resume
        // leave transport controls claiming to play or record indefinitely.
        await Promise.race([
          this.ctx.resume(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('No se pudo activar el audio. Toca Play o REC para reintentar.')), 5000);
          }),
        ]);
      } catch (error) {
        if (error instanceof DOMException && error.name === 'NotAllowedError') {
          throw new Error('El navegador bloqueó el audio. Toca Play o REC y permite el sonido para este sitio.');
        }
        throw error;
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    if (this.ctx.state !== 'running') throw new Error('No se pudo activar el audio. Toca Play o REC para reintentar.');
    try {
      const buffer = this.ctx.createBuffer(1, 1, 22050);
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.ctx.destination);
      source.start(0);
    } catch {
      // ignore
    }
  }

  public getAudioContext(): AudioContext | null {
    return this.ctx;
  }

  private getCachedBufferAnalysis(buffer: AudioBuffer): AudioRmsAnalysis {
    let cached = this.rmsAnalysisCache.get(buffer);
    if (!cached) {
      cached = analyzeAudioBufferRms(buffer);
      this.rmsAnalysisCache.set(buffer, cached);
    }
    return cached;
  }

  private setupMasterGraph() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // Clean studio mixing headroom (-2.0 dB) before master safety limiter
    this.masterGainNode = this.ctx.createGain();
    this.masterGainNode.gain.setValueAtTime(0.80, t);

    // Clear unused legacy split-band nodes (splitting around DynamicsCompressorNode caused a 6ms phase mismatch)
    this.masterBassFilter = null;
    this.masterBassFilter2 = null;
    this.masterMidHighFilter = null;
    this.masterMidHighFilter2 = null;
    this.masterCompressorNode = null;

    // Single phase-coherent True-Peak Safety Limiter (-2.0 dBFS threshold) + -1.2 dBFS output ceiling
    // Guarantees zero phase smear and keeps hardware interfaces (e.g. Apollo Twin X) cleanly out of the red.
    this.masterLimiterNode = this.ctx.createDynamicsCompressor();
    this.masterLimiterNode.threshold.setValueAtTime(-2.0, t);
    this.masterLimiterNode.knee.setValueAtTime(4.0, t);
    this.masterLimiterNode.ratio.setValueAtTime(16.0, t);
    this.masterLimiterNode.attack.setValueAtTime(0.002, t);
    this.masterLimiterNode.release.setValueAtTime(0.070, t);

    const masterCeilingGain = this.ctx.createGain();
    masterCeilingGain.gain.setValueAtTime(0.86, t); // -1.3 dBFS safe ceiling

    this.masterAnalyserNode = this.ctx.createAnalyser();
    this.masterAnalyserNode.fftSize = 128;
    this.masterAnalyserNode.smoothingTimeConstant = 0.8;

    // Direct, 100% phase-coherent serial master chain
    this.masterGainNode.connect(this.masterLimiterNode);
    this.masterLimiterNode.connect(masterCeilingGain);
    masterCeilingGain.connect(this.masterAnalyserNode);
    this.masterAnalyserNode.connect(this.ctx.destination);

    // Setup Beat FX Chain
    this.beatHighPassNode = this.ctx.createBiquadFilter();
    this.beatHighPassNode.type = 'highpass';
    this.beatHighPassNode.frequency.setValueAtTime(this.beatFX.highPass, this.ctx.currentTime);

    this.beatLowPassNode = this.ctx.createBiquadFilter();
    this.beatLowPassNode.type = 'lowpass';
    this.beatLowPassNode.frequency.setValueAtTime(this.beatFX.lowPass, this.ctx.currentTime);

    this.beatGainNode = this.ctx.createGain();
    this.beatGainNode.gain.setValueAtTime(this.beatFX.volume, this.ctx.currentTime);

    this.beatHighPassNode.connect(this.beatLowPassNode);
    this.beatLowPassNode.connect(this.beatGainNode);
    this.beatGainNode.connect(this.masterGainNode);
  }

  private getReverbImpulse(preset: 'ROOM' | 'PLATE' | 'HALL'): AudioBuffer | null {
    if (!this.ctx) return null;
    if (!this.reverbImpulses.has(preset)) {
      const impulse = createReverbImpulse(this.ctx, preset);
      this.reverbImpulses.set(preset, impulse);
    }
    return this.reverbImpulses.get(preset) || null;
  }

  public setBeat(beat: BeatData | null) {
    const wasPlaying = this.isPlaying;
    this.stop();
    this.beatData = beat;
    this.pitchedBeatCache = null;
    this.currentPlaybackPosition = 0;
    this.callbacks.onTimeUpdate(0);
    this.updateLoopBounds();
    if (wasPlaying && beat) {
      this.play();
    }
  }

  public updateBeatBpm(bpm: number) {
    if (!this.beatData) return;
    const position = this.readPlaybackPosition();
    const previousStart = this.loopSettings.startSec;
    const previousEnd = this.loopSettings.endSec;
    this.beatData = { ...this.beatData, bpm };
    for (const track of this.latestVocalTracks) this.updateVocalFX(track, this.latestVocalTracks);
    this.updateLoopBounds();
    this.extendRecordingVocals();
    if (this.isPlaying && !this.isRecording && this.loopSettings.enabled
      && (previousStart !== this.loopSettings.startSec || previousEnd !== this.loopSettings.endSec)) {
      this.seek(position, this.latestVocalTracks);
    }
  }

  public getBeat(): BeatData | null {
    return this.beatData;
  }

  public setLoopSettings(loop: LoopSettings) {
    const previous = { ...this.loopSettings };
    const position = this.readPlaybackPosition();
    this.loopSettings = { ...loop };
    this.updateLoopBounds();
    this.extendRecordingVocals();
    if (this.isPlaying && !this.isRecording && (previous.enabled !== this.loopSettings.enabled
      || previous.startSec !== this.loopSettings.startSec || previous.endSec !== this.loopSettings.endSec)) {
      this.seek(position, this.latestVocalTracks);
    }
  }

  private extendRecordingVocals() {
    if (!this.ctx || !this.isPlaying || !this.isRecording || !Number.isFinite(this.recordingVocalEnd)) return;
    const end = this.loopSettings.enabled ? this.loopSettings.endSec : Infinity;
    if (end <= this.recordingVocalEnd) return;
    this.scheduleVocalRange(Math.max(this.recordingVocalEnd, this.ctx.currentTime - this.playbackStartCtxTime),
      end, this.playbackStartCtxTime, this.latestVocalTracks);
    this.recordingVocalEnd = end;
  }

  private updateLoopBounds() {
    if (!this.beatData) return;
    const secPerBeat = 60 / Math.max(30, this.beatData.bpm);
    const secPerBar = secPerBeat * 4;

    if (this.loopSettings.bars === 'all') {
      this.loopSettings.startSec = 0;
      this.loopSettings.endSec = this.beatData.duration;
    } else {
      const barCount = this.loopSettings.bars;
      const lastBar = Math.max(0, Math.ceil(this.beatData.duration / secPerBar) - 1);
      this.loopSettings.startBar = Math.max(0, Math.min(lastBar, Math.floor(this.loopSettings.startBar)));
      this.loopSettings.startSec = this.loopSettings.startBar * secPerBar;
      this.loopSettings.endSec = Math.min(
        this.beatData.duration,
        this.loopSettings.startSec + barCount * secPerBar
      );
    }
  }

  private getTargetBeatVolume(): number {
    if (this.isBeatMuted) return 0;
    const base = typeof this.beatFX?.volume === 'number' ? Math.max(0, Math.min(2.0, this.beatFX.volume)) : 0.80;
    // Give pre-mastered 0 dBFS beats -2.6 dB internal mix headroom so vocals sit cleanly on top without clipping
    const beatWithHeadroom = base * 0.74;
    if (this.isRecording && this.isMonitoringEnabled) {
      return beatWithHeadroom * 0.75;
    }
    return beatWithHeadroom;
  }

  private syncBeatVolume(timeConstant = 0.05) {
    if (!this.ctx || !this.beatGainNode) return;
    const vol = this.getTargetBeatVolume();
    try {
      this.beatGainNode.gain.cancelScheduledValues(this.ctx.currentTime);
      this.beatGainNode.gain.setTargetAtTime(vol, this.ctx.currentTime, timeConstant);
    } catch {
      this.beatGainNode.gain.value = vol;
    }
  }

  public setBeatMuted(muted: boolean) {
    this.isBeatMuted = muted;
    this.syncBeatVolume(0.03);
  }

  private syncMediaSession(state: 'playing' | 'paused' | 'none') {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      const ms = navigator.mediaSession;
      ms.playbackState = state;
      if (state === 'playing' && this.beatData && typeof window !== 'undefined' && 'MediaMetadata' in window) {
        ms.metadata = new MediaMetadata({
          title: this.beatData.title || 'Beat RG',
          artist: this.beatData.producer || 'RGodbeat Studio',
          album: 'RGODBEAT STUDIO',
        });
      }
      ms.setActionHandler('play', () => {
        if (!this.isPlaying && !this.isRecording) void this.play(this.latestVocalTracks);
      });
      ms.setActionHandler('pause', () => {
        if (this.isPlaying && !this.isRecording) this.pause();
      });
      ms.setActionHandler('seekbackward', (details) => {
        if (!this.isRecording) {
          this.seek(Math.max(0, this.getCurrentPlaybackPosition() - (details.seekOffset || 5)), this.latestVocalTracks);
        }
      });
      ms.setActionHandler('seekforward', (details) => {
        if (!this.isRecording) {
          const maxDur = getProjectDuration(this.beatData?.duration ?? 0, this.latestVocalTracks);
          this.seek(Math.min(maxDur, this.getCurrentPlaybackPosition() + (details.seekOffset || 5)), this.latestVocalTracks);
        }
      });
    } catch {
      // Unsupported browser mediaSession action handlers are safely ignored.
    }
  }

  private getEffectiveBeatBuffer(targetCtx?: BaseAudioContext): AudioBuffer | null {
    if (!this.beatData?.buffer) return null;
    const semitones = Math.max(-6, Math.min(6, Math.round(this.beatFX.pitchSemitones ?? 0)));
    if (semitones === 0) return this.beatData.buffer;
    if (
      this.pitchedBeatCache &&
      this.pitchedBeatCache.beatId === this.beatData.id &&
      this.pitchedBeatCache.semitones === semitones
    ) {
      return this.pitchedBeatCache.buffer;
    }
    const ctx = targetCtx || this.ctx;
    if (!ctx) return this.beatData.buffer;
    const shifted = pitchShiftAudioBuffer(ctx, this.beatData.buffer, semitones);
    this.pitchedBeatCache = { beatId: this.beatData.id, semitones, buffer: shifted };
    return shifted;
  }

  public setBeatFX(fx: BeatFX) {
    const prevPitch = Math.round(this.beatFX.pitchSemitones ?? 0);
    const nextPitch = Math.max(-6, Math.min(6, Math.round(fx.pitchSemitones ?? 0)));
    this.beatFX = { ...fx, pitchSemitones: nextPitch };
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.beatHighPassNode) {
      this.beatHighPassNode.frequency.setTargetAtTime(
        Math.max(20, Math.min(2000, fx.highPass)),
        t,
        0.05
      );
    }
    if (this.beatLowPassNode) {
      this.beatLowPassNode.frequency.setTargetAtTime(
        Math.max(200, Math.min(20000, fx.lowPass)),
        t,
        0.05
      );
    }
    if (this.beatGainNode) {
      this.syncBeatVolume(0.05);
    }
    // Live-swap beat buffer seamlessly when pitch changes during active playback (never during recording)
    if (prevPitch !== nextPitch && this.isPlaying && !this.isRecording && this.beatSource && this.beatData?.buffer) {
      let pos = Math.max(0, this.ctx.currentTime - this.playbackStartCtxTime);
      if (this.playbackLoop) {
        const loopDur = this.playbackLoop.end - this.playbackLoop.start;
        if (loopDur > 0 && pos >= this.playbackLoop.end) {
          pos = this.playbackLoop.start + ((pos - this.playbackLoop.start) % loopDur);
        }
      }
      const shifted = this.getEffectiveBeatBuffer(this.ctx);
      if (shifted && pos < shifted.duration) {
        try {
          this.beatSource.stop();
          this.beatSource.disconnect();
        } catch { /* ignore */ }
        const nextSource = this.ctx.createBufferSource();
        nextSource.buffer = shifted;
        if (this.playbackLoop) {
          nextSource.loop = true;
          nextSource.loopStart = this.playbackLoop.start;
          nextSource.loopEnd = this.playbackLoop.end;
        }
        if (this.beatHighPassNode) nextSource.connect(this.beatHighPassNode);
        else if (this.beatGainNode) nextSource.connect(this.beatGainNode);
        else if (this.masterGainNode) nextSource.connect(this.masterGainNode);
        else nextSource.connect(this.ctx.destination);
        nextSource.start(this.ctx.currentTime, pos);
        this.beatSource = nextSource;
      }
    }
  }

  private resolveVocalBandpass(fx: VocalFX, sampleRate: number, profile: VocalPresetDspProfile) {
    const lowCutFreq = fx.eq.lowCut ? Math.max(40, Math.min(2000, fx.eq.lowCutFreq || 120)) : 80;
    const nyquistSafe = Math.max(8000, Math.min(19500, sampleRate * 0.45));
    const hasHighCut = Boolean(fx.eq.highCut);
    const highCutFreq = hasHighCut
      ? Math.max(800, Math.min(nyquistSafe, fx.eq.highCutFreq || 3100))
      : nyquistSafe;
    const isBandLimited = hasHighCut && highCutFreq <= 5000;
    return {
      lowCutFreq,
      lowCut2Freq: profile.bandpassSlope24 ? lowCutFreq : 24,
      lowCutQ: lowCutFreq >= 300 ? 0.9 : 0.7071,
      highCutFreq,
      highCut2Freq: profile.bandpassSlope24 ? highCutFreq : nyquistSafe,
      highCutQ: isBandLimited ? 1.05 : 0.7071,
    };
  }

  /**
   * Builds the 4-stage vocal DSP graph:
   * Preset Character + Filters -> 2-Stage Comp & Mode Saturation -> Post-FX 3-Band Balance -> Spatial Sends.
   */
  private createVocalChannelNodes(
    ctx: BaseAudioContext,
    track: VocalTrack,
    t: number,
    outputDest: AudioNode,
    reverbImpulse: AudioBuffer | null,
    wetSendDest?: AudioNode
  ): VocalChannelNodes {
    const lowCut = ctx.createBiquadFilter();
    lowCut.type = 'highpass';
    lowCut.Q.setValueAtTime(0.7071, t);

    const lowCut2 = ctx.createBiquadFilter();
    lowCut2.type = 'highpass';
    lowCut2.Q.setValueAtTime(0.7071, t);

    const mudCut = ctx.createBiquadFilter();
    mudCut.type = 'peaking';
    mudCut.Q.setValueAtTime(1.2, t);

    const bodyWarmth = ctx.createBiquadFilter();
    bodyWarmth.type = 'peaking';
    bodyWarmth.Q.setValueAtTime(1.0, t);

    const intimacyBoost = ctx.createBiquadFilter();
    intimacyBoost.type = 'peaking';

    const presenceBoost = ctx.createBiquadFilter();
    presenceBoost.type = 'peaking';

    // Dynamic Emphasis/De-Emphasis De-Esser (0 phase/comb artifacts, bit-transparent at 0%)
    const deEsserPre = ctx.createBiquadFilter();
    deEsserPre.type = 'peaking';
    deEsserPre.frequency.setValueAtTime(6500, t);
    deEsserPre.Q.setValueAtTime(2.0, t);
    deEsserPre.gain.setValueAtTime(0, t);

    const deEsserComp = ctx.createDynamicsCompressor();
    deEsserComp.threshold.setValueAtTime(0, t);
    deEsserComp.ratio.setValueAtTime(1, t);
    deEsserComp.knee.setValueAtTime(6, t);
    deEsserComp.attack.setValueAtTime(0.0015, t);
    deEsserComp.release.setValueAtTime(0.045, t);

    const deEsserPost = ctx.createBiquadFilter();
    deEsserPost.type = 'peaking';
    deEsserPost.frequency.setValueAtTime(6500, t);
    deEsserPost.Q.setValueAtTime(2.0, t);
    deEsserPost.gain.setValueAtTime(0, t);

    const deEsser = ctx.createBiquadFilter();
    deEsser.type = 'peaking';
    deEsser.frequency.setValueAtTime(6800, t);
    deEsser.Q.setValueAtTime(2.6, t);
    deEsser.gain.setValueAtTime(0, t);

    const deEsser2 = ctx.createBiquadFilter();
    deEsser2.type = 'peaking';
    deEsser2.frequency.setValueAtTime(8200, t);
    deEsser2.Q.setValueAtTime(1.8, t);
    deEsser2.gain.setValueAtTime(0, t);

    const airSheen = ctx.createBiquadFilter();
    airSheen.type = 'highshelf';

    const highCut = ctx.createBiquadFilter();
    highCut.type = 'lowpass';
    highCut.Q.setValueAtTime(0.7071, t);

    const highCut2 = ctx.createBiquadFilter();
    highCut2.type = 'lowpass';
    highCut2.Q.setValueAtTime(0.7071, t);

    // Stage 2: Classic 2-Stage Vocal Compression (1176 peak catcher -> LA-2A optical leveler) + 4x Oversampled Saturator
    const compressor = ctx.createDynamicsCompressor();
    compressor.knee.setValueAtTime(10, t);
    compressor.attack.setValueAtTime(0.008, t);
    compressor.release.setValueAtTime(0.085, t);

    const levelerCompressor = ctx.createDynamicsCompressor();
    levelerCompressor.knee.setValueAtTime(18, t);
    levelerCompressor.attack.setValueAtTime(0.025, t);
    levelerCompressor.release.setValueAtTime(0.22, t);

    const saturation = ctx.createWaveShaper();
    saturation.oversample = '4x';

    // Stage 3: Post-FX 3-Band Musical Studio Vocal EQ (Neve / SSL / Maag asymmetric voicing)
    const lowEq = ctx.createBiquadFilter();
    lowEq.type = 'lowshelf';
    lowEq.frequency.setValueAtTime(220, t);
    lowEq.Q.setValueAtTime(0.7071, t);

    const midEq = ctx.createBiquadFilter();
    midEq.type = 'peaking';
    midEq.frequency.setValueAtTime(3200, t);
    midEq.Q.setValueAtTime(0.72, t);

    const highEq = ctx.createBiquadFilter();
    highEq.type = 'highshelf';
    highEq.frequency.setValueAtTime(12000, t);
    highEq.Q.setValueAtTime(0.7071, t);

    // Stage 4A: Stereo Micro-Doubler (keeps center solid while widening sides smoothly)
    const doublerHp = ctx.createBiquadFilter();
    doublerHp.type = 'highpass';
    doublerHp.frequency.setValueAtTime(300, t);
    doublerHp.Q.setValueAtTime(0.7071, t);

    const doublerLp = ctx.createBiquadFilter();
    doublerLp.type = 'lowpass';
    doublerLp.frequency.setValueAtTime(6200, t);
    doublerLp.Q.setValueAtTime(0.7071, t);

    const doublerDelayL = ctx.createDelay(0.1);
    doublerDelayL.delayTime.setValueAtTime(0.013, t);
    const doublerDelayR = ctx.createDelay(0.1);
    doublerDelayR.delayTime.setValueAtTime(0.021, t);

    const doublerLfo = ctx.createOscillator();
    doublerLfo.type = 'sine';
    doublerLfo.frequency.setValueAtTime(0.55, t);
    const doublerLfoGainL = ctx.createGain();
    doublerLfoGainL.gain.setValueAtTime(0.0008, t);
    const doublerLfoGainR = ctx.createGain();
    doublerLfoGainR.gain.setValueAtTime(-0.0008, t);
    doublerLfo.connect(doublerLfoGainL);
    doublerLfo.connect(doublerLfoGainR);
    doublerLfoGainL.connect(doublerDelayL.delayTime);
    doublerLfoGainR.connect(doublerDelayR.delayTime);
    doublerLfo.start(t);

    const doublerPanL = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const doublerPanR = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (doublerPanL) doublerPanL.pan.setValueAtTime(-0.75, t);
    if (doublerPanR) doublerPanR.pan.setValueAtTime(0.75, t);
    const doublerMix = ctx.createGain();
    doublerMix.gain.setValueAtTime(0, t);

    doublerHp.connect(doublerLp);
    doublerLp.connect(doublerDelayL);
    doublerLp.connect(doublerDelayR);
    if (doublerPanL && doublerPanR) {
      doublerDelayL.connect(doublerPanL);
      doublerDelayR.connect(doublerPanR);
      doublerPanL.connect(doublerMix);
      doublerPanR.connect(doublerMix);
    } else {
      doublerDelayL.connect(doublerMix);
      doublerDelayR.connect(doublerMix);
    }

    // Stage 4B: Ableton-Style Stereo Ping-Pong Analog Tape Vocal Delay
    // Echoes bounce Left -> Right -> Left cleanly around the vocal center while getting warmer each repeat
    const delay = ctx.createDelay(4.0);
    const delayR = ctx.createDelay(4.0);
    const delayFeedback = ctx.createGain();
    const delayMix = ctx.createGain();

    const delayFilterHp = ctx.createBiquadFilter();
    delayFilterHp.type = 'highpass';
    delayFilterHp.frequency.setValueAtTime(320, t);
    delayFilterHp.Q.setValueAtTime(0.7071, t);

    const delayFilterLp = ctx.createBiquadFilter();
    delayFilterLp.type = 'lowpass';
    delayFilterLp.frequency.setValueAtTime(3600, t);
    delayFilterLp.Q.setValueAtTime(0.7071, t);

    const delayPanL = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const delayPanR = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (delayPanL) delayPanL.pan.setValueAtTime(-0.68, t);
    if (delayPanR) delayPanR.pan.setValueAtTime(0.68, t);

    // Ping-Pong cross-feedback routing: input -> delay (L) -> filters -> delayR (R) -> feedback -> delay (L)
    delay.connect(delayFilterHp);
    delayFilterHp.connect(delayFilterLp);
    delayFilterLp.connect(delayR);
    delayR.connect(delayFeedback);
    delayFeedback.connect(delay);

    if (delayPanL && delayPanR) {
      delayFilterLp.connect(delayPanL);
      delayR.connect(delayPanR);
      delayPanL.connect(delayMix);
      delayPanR.connect(delayMix);
    } else {
      delayFilterLp.connect(delayMix);
      delayR.connect(delayMix);
    }

    // Stage 4C: Abbey-Road Filtered Pre-Delayed Reverb
    const reverbPreDelay = ctx.createDelay(0.1);
    const reverbConvolver = ctx.createConvolver();
    if (reverbImpulse) {
      reverbConvolver.buffer = reverbImpulse;
    }

    const reverbFilterHp = ctx.createBiquadFilter();
    reverbFilterHp.type = 'highpass';
    reverbFilterHp.frequency.setValueAtTime(280, t);
    reverbFilterHp.Q.setValueAtTime(0.7071, t);

    const reverbFilterLp = ctx.createBiquadFilter();
    reverbFilterLp.type = 'lowpass';
    reverbFilterLp.frequency.setValueAtTime(5500, t);
    reverbFilterLp.Q.setValueAtTime(0.7071, t);

    reverbPreDelay.connect(reverbConvolver);
    reverbConvolver.connect(reverbFilterHp);
    reverbFilterHp.connect(reverbFilterLp);

    const reverbMix = ctx.createGain();
    reverbFilterLp.connect(reverbMix);

    const trackGain = ctx.createGain();
    const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const spatialTarget = wetSendDest || trackGain;

    // Wire Stage 1 -> Stage 2 -> Stage 3 -> Stage 4
    lowCut.connect(lowCut2);
    lowCut2.connect(mudCut);
    mudCut.connect(bodyWarmth);
    bodyWarmth.connect(intimacyBoost);
    intimacyBoost.connect(presenceBoost);
    presenceBoost.connect(deEsserPre);
    deEsserPre.connect(deEsserComp);
    deEsserComp.connect(deEsserPost);
    deEsserPost.connect(deEsser);
    deEsser.connect(deEsser2);
    deEsser2.connect(airSheen);
    airSheen.connect(highCut);
    highCut.connect(highCut2);
    highCut2.connect(compressor);
    compressor.connect(levelerCompressor);
    levelerCompressor.connect(saturation);
    saturation.connect(lowEq);
    lowEq.connect(midEq);
    midEq.connect(highEq);

    // Post-balance sends feed dry path, doubler, delay, and reverb cleanly
    highEq.connect(trackGain);
    highEq.connect(doublerHp);
    doublerMix.connect(trackGain);
    highEq.connect(delay);
    delayMix.connect(spatialTarget);
    highEq.connect(reverbPreDelay);
    reverbMix.connect(spatialTarget);

    if (panner) {
      trackGain.connect(panner);
      panner.connect(outputDest);
    } else {
      trackGain.connect(outputDest);
    }

    return {
      lowCut,
      lowCut2,
      mudCut,
      bodyWarmth,
      intimacyBoost,
      presenceBoost,
      deEsserPre,
      deEsserComp,
      deEsserPost,
      deEsser,
      deEsser2,
      airSheen,
      highCut,
      highCut2,
      compressor,
      levelerCompressor,
      saturation,
      lowEq,
      midEq,
      highEq,
      doublerHp,
      doublerLp,
      doublerDelayL,
      doublerDelayR,
      doublerLfo,
      doublerLfoGainL,
      doublerLfoGainR,
      doublerPanL,
      doublerPanR,
      doublerMix,
      delay,
      delayR,
      delayFeedback,
      delayMix,
      delayFilterHp,
      delayFilterLp,
      delayPanL,
      delayPanR,
      reverbPreDelay,
      reverbConvolver,
      reverbFilterHp,
      reverbFilterLp,
      reverbMix,
      trackGain,
      panner,
    };
  }

  private applyVocalChannelParameters(
    nodes: VocalChannelNodes,
    track: VocalTrack,
    sampleRate: number,
    bpm: number,
    t: number,
    smooth: boolean,
    effectiveGain: number,
    deEsser6800Db: number,
    deEsser8200Db: number
  ) {
    const setParam = (param: AudioParam, value: number, tau = 0.05) => {
      if (smooth) {
        param.setTargetAtTime(value, t, tau);
      } else {
        param.setValueAtTime(value, t);
      }
    };

    const profile = getVocalPresetProfile(track.fx);
    const bp = this.resolveVocalBandpass(track.fx, sampleRate, profile);

    // Stage 1: Preset Character EQ & Filters
    setParam(nodes.lowCut.frequency, bp.lowCutFreq);
    setParam(nodes.lowCut.Q, bp.lowCutQ);
    setParam(nodes.lowCut2.frequency, bp.lowCut2Freq);
    setParam(nodes.lowCut2.Q, bp.lowCutQ);

    setParam(nodes.mudCut.frequency, profile.mudFreqHz);
    setParam(nodes.mudCut.gain, profile.mudGainDb);

    setParam(nodes.bodyWarmth.frequency, profile.bodyFreqHz);
    setParam(nodes.bodyWarmth.gain, profile.bodyGainDb);

    setParam(nodes.intimacyBoost.frequency, profile.intimacyFreqHz);
    setParam(nodes.intimacyBoost.Q, profile.intimacyQ);
    setParam(nodes.intimacyBoost.gain, profile.intimacyGainDb);

    setParam(nodes.presenceBoost.frequency, profile.presenceFreqHz);
    setParam(nodes.presenceBoost.Q, profile.presenceQ);
    setParam(nodes.presenceBoost.gain, profile.presenceGainDb);

    // Dynamic De-Esser: 100% transparent bypass at 0%, smooth emphasis/de-emphasis sibilance taming when active
    const deEsserAmount = Math.max(0, Math.min(1, track.fx.deEsser?.amount ?? 0));
    const deEsserFreq = Math.max(4500, Math.min(9500, track.fx.deEsser?.frequency ?? 6500));
    setParam(nodes.deEsserPre.frequency, deEsserFreq, 0.03);
    setParam(nodes.deEsserPost.frequency, deEsserFreq, 0.03);
    if (deEsserAmount <= 0.005) {
      setParam(nodes.deEsserPre.gain, 0, 0.03);
      setParam(nodes.deEsserPost.gain, 0, 0.03);
      setParam(nodes.deEsserComp.threshold, 0, 0.03);
      setParam(nodes.deEsserComp.ratio, 1, 0.03);
      setParam(nodes.deEsser.gain, 0, 0.03);
      setParam(nodes.deEsser2.gain, 0, 0.03);
    } else {
      const emphasisDb = deEsserAmount * 12;
      setParam(nodes.deEsserPre.gain, emphasisDb, 0.03);
      setParam(nodes.deEsserPost.gain, -emphasisDb, 0.03);
      setParam(nodes.deEsserComp.threshold, -10 - deEsserAmount * 18, 0.03);
      setParam(nodes.deEsserComp.ratio, 1.5 + deEsserAmount * 6.5, 0.03);
      // Complementary gentle adaptive sibilance polish scaled by user amount
      setParam(nodes.deEsser.gain, deEsser6800Db * deEsserAmount * 0.65, 0.04);
      setParam(nodes.deEsser2.gain, deEsser8200Db * deEsserAmount * 0.55, 0.04);
    }

    setParam(nodes.airSheen.frequency, profile.airFreqHz);
    setParam(nodes.airSheen.gain, profile.airGainDb);

    setParam(nodes.highCut.frequency, bp.highCutFreq);
    setParam(nodes.highCut.Q, bp.highCutQ);
    setParam(nodes.highCut2.frequency, bp.highCut2Freq);
    setParam(nodes.highCut2.Q, bp.highCutQ);

    // Stage 2: 2-Stage Compression (1176 peak catcher + LA-2A optical glue) & 4x Oversampled Saturator
    // True transparent bypass at 0%, smooth tight vocal glue from 1% to 100% with zero pumping
    const compAmount = Math.max(0, Math.min(1, track.fx.comp.amount));
    if (compAmount <= 0.005) {
      setParam(nodes.compressor.threshold, 0);
      setParam(nodes.compressor.ratio, 1);
      setParam(nodes.levelerCompressor.threshold, 0);
      setParam(nodes.levelerCompressor.ratio, 1);
    } else {
      setParam(nodes.compressor.threshold, -10 - compAmount * 18);
      setParam(nodes.compressor.ratio, 2.0 + compAmount * 3.5);
      setParam(nodes.levelerCompressor.threshold, -12 - compAmount * 14);
      setParam(nodes.levelerCompressor.ratio, 1.5 + compAmount * 2.0);
    }

    const satAmount = Math.max(0, Math.min(1, track.fx.saturation.amount));
    nodes.saturation.oversample = satAmount <= 0.005 ? 'none' : '4x';
    nodes.saturation.curve =
      satAmount <= 0.005 ? null : makeVocalSaturationCurve(satAmount, profile.saturationMode);

    // Stage 3: Musical Asymmetric 3-Band Studio Vocal EQ (smooth cuts vs silky boosts)
    const lowVal = Math.max(-12, Math.min(12, track.fx.eq.low));
    const midVal = Math.max(-12, Math.min(12, track.fx.eq.mid));
    const highVal = Math.max(-12, Math.min(12, track.fx.eq.high));

    if (lowVal < -0.05) {
      if (nodes.lowEq.type !== 'peaking') nodes.lowEq.type = 'peaking';
      setParam(nodes.lowEq.frequency, 250, 0.03);
      setParam(nodes.lowEq.Q, 0.85, 0.03);
      setParam(nodes.lowEq.gain, lowVal * 0.75, 0.03);
    } else {
      if (nodes.lowEq.type !== 'lowshelf') nodes.lowEq.type = 'lowshelf';
      setParam(nodes.lowEq.frequency, 220, 0.03);
      setParam(nodes.lowEq.gain, lowVal * 0.7, 0.03);
    }

    if (midVal < -0.05) {
      // Cutting MID clears nasal/boxy congestion around 1.65 kHz
      setParam(nodes.midEq.frequency, 1650, 0.03);
      setParam(nodes.midEq.Q, 1.05, 0.03);
      setParam(nodes.midEq.gain, midVal * 0.72, 0.03);
    } else {
      // Boosting MID adds silky vocal clarity & presence at 3.2 kHz (never nasal 2.1 kHz)
      setParam(nodes.midEq.frequency, 3200, 0.03);
      setParam(nodes.midEq.Q, 0.72, 0.03);
      setParam(nodes.midEq.gain, midVal * 0.68, 0.03);
    }

    if (highVal < -0.05) {
      // Cutting HIGH gently tames harshness from 7.5 kHz upward
      setParam(nodes.highEq.frequency, 7500, 0.03);
      setParam(nodes.highEq.gain, highVal * 0.72, 0.03);
    } else {
      // Boosting HIGH adds Maag-style silky studio Air at 12 kHz without brittle sibilance
      setParam(nodes.highEq.frequency, 12000, 0.03);
      setParam(nodes.highEq.gain, highVal * 0.68, 0.03);
    }

    // Stage 4: Stereo Doubler, Delay & Reverb Sends
    setParam(nodes.doublerMix.gain, profile.doublerMix);

    if (track.fx.delay.division !== 'OFF' && track.fx.delay.mix > 0) {
      const secPerBeat = 60 / Math.max(30, bpm);
      let delayTimeSec = secPerBeat;
      let isSlap = false;
      switch (track.fx.delay.division) {
        case 'SLAP':
          delayTimeSec = 0.105;
          isSlap = true;
          break;
        case '1/8':
          delayTimeSec = secPerBeat * 0.5;
          break;
        case '1/4':
          delayTimeSec = secPerBeat;
          break;
        case '1/2':
          delayTimeSec = secPerBeat * 2;
          break;
        case '1 BAR':
          delayTimeSec = secPerBeat * 4;
          break;
      }
      setParam(nodes.delay.delayTime, isSlap ? 0.095 : delayTimeSec, 0.08);
      setParam(nodes.delayR.delayTime, isSlap ? 0.118 : delayTimeSec, 0.08);
      setParam(nodes.delayFeedback.gain, isSlap ? 0.08 : Math.max(0, Math.min(0.72, track.fx.delay.feedback)), 0.04);
      setParam(nodes.delayMix.gain, Math.max(0, Math.min(1, track.fx.delay.mix)), 0.04);
    } else {
      setParam(nodes.delayMix.gain, 0, 0.03);
      setParam(nodes.delayFeedback.gain, 0, 0.03);
    }

    const reverbHpFreq = Math.max(80, Math.min(1200, track.fx.reverb?.lowCutFreq ?? 280));
    const reverbLpFreq = Math.max(1500, Math.min(14000, track.fx.reverb?.highCutFreq ?? 5500));
    setParam(nodes.reverbFilterHp.frequency, reverbHpFreq, 0.04);
    setParam(nodes.reverbFilterLp.frequency, reverbLpFreq, 0.04);
    setParam(nodes.reverbPreDelay.delayTime, profile.reverbPreDelaySec, 0.04);
    setParam(nodes.reverbMix.gain, Math.max(0, Math.min(1, track.fx.reverb.mix)), 0.05);

    const compMakeupGain = compAmount <= 0.005 ? 1.0 : 1.0 + Math.pow(compAmount, 1.1) * 0.28;
    setParam(nodes.trackGain.gain, effectiveGain * compMakeupGain * profile.outputMakeup);
    if (nodes.panner) {
      setParam(nodes.panner.pan, Math.max(-1, Math.min(1, track.pan ?? 0)));
    }
  }

  public updateVocalFX(track: VocalTrack, allTracks: VocalTrack[]) {
    if (!this.ctx || !this.masterGainNode) return;
    try {
      this.latestVocalTracks = allTracks;
      const t = this.ctx.currentTime;

      let nodes = this.vocalNodes.get(track.id);
      // Empty channels need no DSP graph or convolution buffers on mobile.
      if (!nodes && !getTrackClips(track).length) return;
      if (!nodes) {
        const initialImpulse = this.getReverbImpulse(track.fx.reverb?.preset || 'ROOM');
        nodes = this.createVocalChannelNodes(this.ctx, track, t, this.masterGainNode, initialImpulse);
        this.vocalNodes.set(track.id, nodes);
      }

      const impulse = this.getReverbImpulse(track.fx.reverb.preset);
      if (impulse && nodes.reverbConvolver.buffer !== impulse) {
        // Replace the convolver when changing reverb impulse presets; keep its wet routing.
        try {
          nodes.reverbPreDelay.disconnect(nodes.reverbConvolver);
          nodes.reverbConvolver.disconnect();
        } catch {
          // ignore
        }
        const freshConvolver = this.ctx.createConvolver();
        freshConvolver.buffer = impulse;
        freshConvolver.connect(nodes.reverbFilterHp);
        nodes.reverbPreDelay.connect(freshConvolver);
        nodes.reverbConvolver = freshConvolver;
      }

      const clips = getTrackClips(track).filter(c => c.buffer && c.buffer.length > 1);
      let trackAutoGain = 1.0;
      let deEsser6800Db = -2.4;
      let deEsser8200Db = -1.2;
      if (clips.length > 0) {
        let maxPeak = 0;
        let sib6800Sum = 0;
        let sib8200Sum = 0;
        for (const c of clips) {
          const a = this.getCachedBufferAnalysis(c.buffer);
          if (a.peak > maxPeak) maxPeak = a.peak;
          sib6800Sum += a.deEsser6800Db;
          sib8200Sum += a.deEsser8200Db;
        }
        // Honest studio gain staging: unity 1.0 for healthy takes (Apollo / normal mics),
        // and only a gentle peak-safe lift (capped so peak never exceeds 0.65) for ultra-quiet phone takes.
        if (maxPeak > 0.005 && maxPeak < 0.25) {
          trackAutoGain = Math.min(1.8, 0.55 / maxPeak);
        }
        deEsser6800Db = sib6800Sum / clips.length;
        deEsser8200Db = sib8200Sum / clips.length;
      }

      const hasAnySolo = allTracks.some((tr) => tr.isSolo && getTrackClips(tr).length > 0);
      let effectiveVolume = track.volume;
      if (track.isMuted || (this.isRecording && this.recordingTrackId === track.id)) {
        effectiveVolume = 0;
      } else if (hasAnySolo && !track.isSolo) {
        effectiveVolume = 0;
      }
      const bpm = this.beatData?.bpm || 140;

      this.applyVocalChannelParameters(
        nodes,
        track,
        this.ctx.sampleRate,
        bpm,
        t,
        true,
        effectiveVolume * trackAutoGain,
        deEsser6800Db,
        deEsser8200Db
      );
    } catch (err) {
      console.warn('Error in updateVocalFX, handled gracefully:', err);
    }
  }

  public async play(vocalTracks: VocalTrack[] = this.latestVocalTracks) {
    const requestId = ++this.playbackRequestId;
    this.latestVocalTracks = vocalTracks;
    const hasVocalClips = vocalTracks.some(track => getTrackClips(track).length > 0);
    if (!this.beatData && !hasVocalClips) {
      console.warn('AudioEngine: cannot play, no beatData loaded');
      return;
    }

    try {
      await this.unlockAudio();
    } catch (error) {
      if (requestId !== this.playbackRequestId || this.disposed) return;
      this.pause();
      this.callbacks.onError(error instanceof Error ? error.message : 'No se pudo activar el audio.');
      return;
    }
    if (!this.ctx || this.disposed || requestId !== this.playbackRequestId) return;

    if (this.isPlaying) {
      this.currentPlaybackPosition = this.readPlaybackPosition();
      this.stopSources();
    }

    // Build effects before choosing the common start time. Convolver setup can
    // exceed the scheduling lead on slower phones and otherwise stagger tracks.
    for (const track of vocalTracks) this.updateVocalFX(track, vocalTracks);

    // Ensure beat gain and master gain nodes are configured and audible
    if (this.beatGainNode) {
      const vol = this.getTargetBeatVolume();
      try {
        this.beatGainNode.gain.cancelScheduledValues(this.ctx.currentTime);
        this.beatGainNode.gain.setValueAtTime(vol, this.ctx.currentTime);
      } catch {
        this.beatGainNode.gain.value = vol;
      }
    }
    if (this.masterGainNode) {
      try {
        this.masterGainNode.gain.cancelScheduledValues(this.ctx.currentTime);
        this.masterGainNode.gain.setValueAtTime(0.80, this.ctx.currentTime);
      } catch {
        this.masterGainNode.gain.value = 0.80;
      }
    }

    const hasPlayableBeat = Boolean(this.beatData?.buffer && this.beatData.buffer.length > 1);
    const beatDur = hasPlayableBeat ? this.beatData!.buffer.duration : (this.beatData?.duration || 0);
    const projectDur = getProjectDuration(beatDur, vocalTracks);

    let maxVocalEnd = 0;
    for (const track of vocalTracks) {
      for (const clip of getTrackClips(track)) {
        const end = (clip.startBeatOffset || 0) + (clip.buffer?.duration || clip.duration || 0);
        if (end > maxVocalEnd) maxVocalEnd = end;
      }
    }

    // If playhead was at or beyond duration (or past all recorded vocals when starting normal playback),
    // restart from loop start or 0 so the artist immediately hears their recorded vocals.
    if (
      (projectDur > 0 && this.currentPlaybackPosition >= projectDur - 0.001) ||
      (!this.isRecording && maxVocalEnd > 0 && this.currentPlaybackPosition >= maxVocalEnd - 0.05)
    ) {
      this.currentPlaybackPosition = this.loopSettings.enabled ? this.loopSettings.startSec : 0;
    }

    if (this.loopSettings.enabled && (this.currentPlaybackPosition < this.loopSettings.startSec || this.currentPlaybackPosition >= this.loopSettings.endSec)) {
      this.currentPlaybackPosition = this.loopSettings.startSec;
    }
    const startPos = this.currentPlaybackPosition;
    // Give the audio renderer a common start time for the prepared tracks.
    const scheduleLeadTime = 0.045;
    const startTime = this.ctx.currentTime + scheduleLeadTime;
    this.playbackScheduledCtxTime = startTime;
    this.playbackStartCtxTime = startTime - startPos;
    this.playbackDisplayOrigin = this.playbackStartCtxTime;
    const loopEnd = hasPlayableBeat
      ? Math.min(this.loopSettings.endSec, this.beatData!.buffer.duration)
      : this.loopSettings.endSec;
    const looping = this.loopSettings.enabled && loopEnd > this.loopSettings.startSec;
    if (looping && !this.isRecording) {
      this.playbackLoop = {
        start: this.loopSettings.startSec, end: loopEnd,
        nextStart: this.playbackStartCtxTime + loopEnd,
      };
    }

    // 1. Start Beat Source (with multi-stage routing fallback)
    if (hasPlayableBeat && startPos < this.beatData!.buffer.duration) {
      this.beatSource = this.ctx.createBufferSource();
      this.beatSource.buffer = this.getEffectiveBeatBuffer(this.ctx) || this.beatData!.buffer;
      if (this.playbackLoop) {
        // Repeat on the audio rendering clock, even when screen animation stalls.
        this.beatSource.loop = true;
        this.beatSource.loopStart = this.playbackLoop.start;
        this.beatSource.loopEnd = this.playbackLoop.end;
      }
      if (this.beatHighPassNode) {
        this.beatSource.connect(this.beatHighPassNode);
      } else if (this.beatGainNode) {
        this.beatSource.connect(this.beatGainNode);
      } else if (this.masterGainNode) {
        this.beatSource.connect(this.masterGainNode);
      } else {
        this.beatSource.connect(this.ctx.destination);
      }
      this.beatSource.start(startTime, startPos);
    } else {
      console.warn('AudioEngine: beatData exists but has no AudioBuffer');
    }

    this.scheduleVocalRange(startPos, this.playbackLoop ? loopEnd : Infinity, this.playbackStartCtxTime, vocalTracks);
    this.isPlaying = true;
    this.syncMediaSession('playing');
    this.scheduleLoopVocals();
    this.startPositionTracker(vocalTracks);
  }

  private connectVocalClipWithNoiseGate(
    ctx: BaseAudioContext,
    source: AudioBufferSourceNode,
    buffer: AudioBuffer,
    destination: AudioNode,
    startTime: number,
    offsetSec: number,
    durationSec: number
  ): GainNode | null {
    const curve = computeNoiseGateCurveSlice(buffer, offsetSec, durationSec);
    if (!curve || curve.length < 2 || durationSec <= 0.02) {
      source.connect(destination);
      return null;
    }

    const gateGain = ctx.createGain();
    try {
      gateGain.gain.setValueCurveAtTime(curve, Math.max(0, startTime), durationSec);
    } catch {
      gateGain.gain.setValueAtTime(1, Math.max(0, startTime));
    }
    source.connect(gateGain);
    gateGain.connect(destination);
    return gateGain;
  }

  private scheduleVocalRange(from: number, to: number, origin: number, vocalTracks: VocalTrack[]) {
    if (!this.ctx) return;
    for (const track of vocalTracks) {
      try {
        // In professional DAWs (Pro Tools, Logic Pro, Ableton, FL Studio):
        // If this track is the one currently recording, its previous take is MUTED from playback
        // so the artist does NOT hear their old take clashing with their live singing!
        if (this.isRecording && this.recordingTrackId === track.id) {
          continue;
        }

        const trackNodes = this.vocalNodes.get(track.id);
        if (!trackNodes) continue;

        // Schedule every track; gains implement mute/solo so toggles work during playback.
        // Extract all clips for this track line (or fallback to track.buffer)
        const clips = getTrackClips(track);

        for (const clip of clips) {
          if (!clip.buffer) continue;
          const trackOffset = clip.startBeatOffset || 0;

          const playBuffer = (track.fx.tune?.enabled && track.fx.tune.speed > 0.01 && clip.tunedBuffer)
            ? clip.tunedBuffer
            : clip.buffer;
          // Decoded samples are authoritative; old project metadata can be stale.
          const trackDur = playBuffer.duration;

          const begin = Math.max(from, trackOffset);
          const end = Math.min(to, trackOffset + trackDur);
          if (end <= begin) continue;
          const sourceKey = `${track.id}-${clip.id}-${++this.vocalSourceId}`;
          const source = this.ctx.createBufferSource();
          source.buffer = playBuffer;
          const isDry = isVocalFXTransparent(track.fx);
          let gateNode: GainNode | null = null;
          if (isDry) {
            // 100% bit-transparent direct path: skips 3 DynamicsCompressorNodes (18ms lookahead),
            // all filters, waveshaper, and hidden noise gate so studio mics (e.g. Apollo) stay pure.
            source.connect(trackNodes.trackGain);
          } else if (this.proInterfaceMode) {
            // On studio interfaces (Apollo, Scarlett, etc.), preserve natural breaths & quiet tails.
            source.connect(trackNodes.lowCut);
          } else {
            gateNode = this.connectVocalClipWithNoiseGate(
              this.ctx,
              source,
              playBuffer,
              trackNodes.lowCut,
              origin + begin,
              begin - trackOffset,
              end - begin
            );
          }
          source.onended = () => {
            source.disconnect();
            gateNode?.disconnect();
            if (this.vocalSources.get(sourceKey) === source) this.vocalSources.delete(sourceKey);
          };
          source.start(origin + begin, begin - trackOffset, end - begin);
          this.vocalSources.set(sourceKey, source);
        }
      } catch (trackPlayErr) {
        console.warn(`Error playing vocal track ${track.id}, skipping clip to keep beat playing:`, trackPlayErr);
      }
    }
  }

  private scheduleLoopVocals() {
    if (!this.isPlaying || !this.ctx || !this.playbackLoop) return;
    const loop = this.playbackLoop;
    const duration = loop.end - loop.start;
    const now = this.ctx.currentTime;
    // Keep at least one full cycle (and two seconds) scheduled in advance.
    // Reuse decoded clips and FX nodes instead of copying long silent buffers.
    if (loop.nextStart + duration <= now) {
      loop.nextStart += Math.floor((now - loop.nextStart) / duration) * duration;
    }
    while (loop.nextStart < now + Math.max(2, duration)) {
      const origin = loop.nextStart - loop.start;
      this.scheduleVocalRange(Math.max(loop.start, now - origin), loop.end, origin, this.latestVocalTracks);
      loop.nextStart += duration;
    }
    this.loopScheduler = setTimeout(() => this.scheduleLoopVocals(), 100);
  }

  private readPlaybackPosition(): number {
    if (!this.isPlaying || !this.ctx) return this.currentPlaybackPosition;
    const now = this.ctx.currentTime;
    let position = now - this.playbackStartCtxTime;
    if (this.playbackLoop && position >= this.playbackLoop.end) {
      const duration = this.playbackLoop.end - this.playbackLoop.start;
      const cycles = Math.floor((position - this.playbackLoop.start) / duration);
      this.playbackStartCtxTime += cycles * duration;
      position -= cycles * duration;
    }
    return now < this.playbackScheduledCtxTime
      ? this.currentPlaybackPosition : Math.max(0, position);
  }

  /** UI follows samples reaching the output device, rather than the render-ahead clock. */
  private readAudiblePlaybackPosition(): number {
    if (!this.ctx || !this.isPlaying) return this.currentPlaybackPosition;
    let now = this.ctx.currentTime;
    if (this.ctx.state === 'running') {
      const stamp = this.ctx.getOutputTimestamp?.();
      if (stamp && typeof stamp.contextTime === 'number' && Number.isFinite(stamp.contextTime) && stamp.contextTime > 0
        && typeof stamp.performanceTime === 'number' && Number.isFinite(stamp.performanceTime) && stamp.performanceTime > 0) {
        now = Math.min(now, stamp.contextTime + Math.max(0, performance.now() - stamp.performanceTime) / 1000);
      }
    }
    let position = Math.max(this.playbackScheduledCtxTime, now) - this.playbackDisplayOrigin;
    if (this.playbackLoop && position >= this.playbackLoop.end) {
      const { start, end } = this.playbackLoop;
      position = start + (position - start) % (end - start);
    }
    return Math.max(0, position);
  }

  private isFinalizingRecording = false;

  public pause() {
    ++this.playbackRequestId;
    if (this.isRecording && !this.isFinalizingRecording) {
      this.stopRecording();
    }
    if (!this.isPlaying) return;
    this.currentPlaybackPosition = this.readPlaybackPosition();
    this.callbacks.onTimeUpdate(this.currentPlaybackPosition);
    this.stopSources();
    this.isPlaying = false;
    this.syncMediaSession('paused');
    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
  }

  public stop() {
    if (this.isRecording || this.isFinalizingRecording) {
      void this.stopRecording();
    } else {
      ++this.recordingRequestId;
      this.releaseMicrophone();
    }
    this.pause();
    this.currentPlaybackPosition = 0;
    this.callbacks.onTimeUpdate(0);
  }

  public seek(positionSec: number, vocalTracks: VocalTrack[] = []) {
    const wasPlaying = this.isPlaying;
    if (this.isRecording && !this.isFinalizingRecording) {
      this.stopRecording();
    }
    if (wasPlaying) {
      this.pause();
    }
    const maxDur = getProjectDuration(this.beatData?.duration ?? 0, vocalTracks);
    this.currentPlaybackPosition = Math.max(0, Math.min(maxDur, positionSec));
    this.callbacks.onTimeUpdate(this.currentPlaybackPosition);
    if (wasPlaying) {
      this.play(vocalTracks);
    }
  }

  private stopSources() {
    if (this.loopScheduler !== null) clearTimeout(this.loopScheduler);
    this.loopScheduler = null;
    this.playbackLoop = null;
    if (this.beatSource) {
      try {
        this.beatSource.stop();
        this.beatSource.disconnect();
      } catch {
        // ignore
      }
      this.beatSource = null;
    }

    this.vocalSources.forEach((source) => {
      try {
        source.stop();
        source.disconnect();
      } catch {
        // ignore
      }
    });
    this.vocalSources.clear();
    for (const nodes of this.vocalNodes.values()) {
      for (const node of Object.values(nodes)) {
        if (!node) continue;
        if ('stop' in node && typeof node.stop === 'function') {
          try { node.stop(); } catch { /* Already stopped. */ }
        }
        try { node.disconnect(); } catch { /* Already disconnected. */ }
      }
    }
    this.vocalNodes.clear();
  }

  /**
   * Immediately stops and disconnects all active audio buffer sources for a specific track.
   * Essential for clean take replacement when punch-in or re-recording on a channel.
   */
  public clearTrackSources(trackId: VocalTrackId) {
    for (const [key, source] of this.vocalSources.entries()) {
      if (key.startsWith(`${trackId}-`)) {
        try {
          source.stop();
          source.disconnect();
        } catch {
          // ignore
        }
        this.vocalSources.delete(key);
      }
    }
  }

  private startPositionTracker(vocalTracks: VocalTrack[]) {
    this.latestVocalTracks = vocalTracks;
    let lastUpdate = -Infinity;
    const trackLoop = (timestamp: number) => {
      if (!this.isPlaying || !this.ctx) return;
      const elapsed = this.readPlaybackPosition();
      this.currentPlaybackPosition = elapsed;
      if (timestamp - lastUpdate >= 1000 / 30) {
        lastUpdate = timestamp;
        this.callbacks.onTimeUpdate(this.readAudiblePlaybackPosition());
      }

      if (this.loopSettings.enabled && !this.playbackLoop && elapsed >= this.loopSettings.endSec) {
        if (this.isRecording) {
          void this.stopRecording();
          this.callbacks.onPlaybackEnded();
        } else {
          this.seek(this.loopSettings.startSec, this.latestVocalTracks);
        }
        return;
      }

      const beatDur = this.beatData?.buffer && this.beatData.buffer.length > 1
        ? this.beatData.buffer.duration
        : (this.beatData?.duration || 0);
      const beatBpm = this.beatData?.bpm || 120;
      if (elapsed >= (this.isRecording ? getProjectDuration(beatDur, this.latestVocalTracks) : getRenderDuration(beatDur, this.latestVocalTracks, beatBpm))) {
        if (this.loopSettings.enabled) {
          this.seek(this.loopSettings.startSec, this.latestVocalTracks);
        } else {
          this.stop();
          this.callbacks.onPlaybackEnded();
        }
        return;
      }

      this.animationFrameId = requestAnimationFrame(trackLoop);
    };

    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
    }
    this.animationFrameId = requestAnimationFrame(trackLoop);
  }

  public playClick(freq: number = 880, duration: number = 0.05, when?: number) {
    if (!this.ctx) return;
    try {
      const startAt = typeof when === 'number' ? Math.max(this.ctx.currentTime, when) : this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, startAt);
      gain.gain.setValueAtTime(0.5, startAt);
      gain.gain.exponentialRampToValueAtTime(0.001, startAt + duration);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(startAt);
      osc.stop(startAt + duration);
    } catch {
      // ignore
    }
  }

  /**
   * Request microphone stream with multi-level browser fallback.
   * Explicitly disables mobile OS communication processing (echoCancellation, noiseSuppression, autoGainControl)
   * so recording captures pure audio and doesn't duck or squash playback.
   */
  public async getMicrophoneStream(): Promise<MediaStream> {
    if (this.micStream && this.micStream.active) {
      const liveTracks = this.micStream.getAudioTracks().filter((t) => t.readyState === 'live');
      if (liveTracks.length > 0) {
        return this.micStream;
      }
    }

    if (this.disposed) throw new DOMException('Grabación cancelada.', 'AbortError');
    if (this.microphoneRequest) return this.microphoneRequest;
    const requestId = this.microphoneRequestId;
    const request = this.acquireMicrophone(requestId);
    this.microphoneRequest = request;
    try {
      return await request;
    } finally {
      if (this.microphoneRequest === request) this.microphoneRequest = null;
    }
  }

  private async acquireMicrophone(requestId: number): Promise<MediaStream> {
    // 1. Completely release any legacy silent audio element so it cannot tie up the audio session
    if (this.silentAudioEl) {
      try {
        this.silentAudioEl.pause();
        this.silentAudioEl.removeAttribute('src');
        this.silentAudioEl.load();
        this.silentAudioEl = null;
      } catch { }
    }

    // 2. iOS WebKit AudioSession MUST be in 'play-and-record' mode before calling getUserMedia
    // NEVER allow it to stay in 'playback' because WebKit throws 'Cannot connect to audio session'
    if (typeof navigator !== 'undefined' && 'audioSession' in navigator) {
      try {
        const audioSession = (navigator as unknown as { audioSession: { type: string } }).audioSession;
        if (audioSession.type !== 'play-and-record') {
          audioSession.type = 'play-and-record';
          // Keep the microphone request in the REC gesture; no arbitrary delay.
        }
      } catch (e) {
        console.warn('Could not set audioSession to play-and-record:', e);
      }
    }

    let stream: MediaStream;
    let exactDeviceId: string | undefined = this.selectedInputDeviceId || undefined;
    let idealDeviceId: string | undefined = undefined;
    if (!exactDeviceId && this.preferPhoneMic && typeof navigator !== 'undefined' && navigator.mediaDevices?.enumerateDevices) {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const audioInputs = devices.filter((d) => d.kind === 'audioinput');
        const builtIn = audioInputs.find((d) => {
          const lbl = (d.label || '').toLowerCase();
          const isExternal = lbl.includes('headset') || lbl.includes('wired') || lbl.includes('cable') ||
            lbl.includes('auricular') || lbl.includes('bluetooth') || lbl.includes('airpods') ||
            lbl.includes('external') || lbl.includes('usb');
          const isPhone = lbl.includes('phone') || lbl.includes('iphone') || lbl.includes('built-in') ||
            lbl.includes('internal') || lbl.includes('integrado') || lbl.includes('dispositivo') ||
            lbl.includes('default');
          return isPhone && !isExternal;
        });
        if (builtIn?.deviceId) {
          idealDeviceId = builtIn.deviceId;
        }
      } catch (err) {
        console.warn('Could not enumerate audio devices for built-in mic preference:', err);
      }
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      const legacyGetUserMedia =
        (navigator as unknown as { getUserMedia?: (c: unknown, s: (st: MediaStream) => void, e: (er: unknown) => void) => void }).getUserMedia ||
        (navigator as unknown as { webkitGetUserMedia?: (c: unknown, s: (st: MediaStream) => void, e: (er: unknown) => void) => void }).webkitGetUserMedia;
      if (!legacyGetUserMedia) throw new Error('Este navegador no permite grabar. Abre Studio por HTTPS en un navegador actualizado.');
      stream = await new Promise<MediaStream>((resolve, reject) => {
        legacyGetUserMedia.call(navigator, { audio: true }, resolve, reject);
      });
    } else {
      const deviceConstraint = exactDeviceId
        ? { exact: exactDeviceId }
        : idealDeviceId
          ? { ideal: idealDeviceId }
          : undefined;
      try {
        // Strict studio-grade capture: disable all browser voice-call DSP
        // (echoCancellation, noiseSuppression, autoGainControl) and request stereo
        // capability so Channel 1 / Channel 2 / Stereo routing works on any USB/Thunderbolt interface.
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            ...(deviceConstraint ? { deviceId: deviceConstraint } : {}),
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            channelCount: { ideal: 2 },
            // Hint lowest possible CoreAudio / WASAPI hardware capture buffer
            latency: { ideal: 0.005 },
          } as MediaTrackConstraints,
        });
      } catch (error) {
        // Retry only unsupported constraints, never permission/hardware failures.
        if (!(error instanceof DOMException) || (error.name !== 'OverconstrainedError' && error.name !== 'NotFoundError')
          || this.disposed || requestId !== this.microphoneRequestId) throw error;
        exactDeviceId = undefined;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            },
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        }
      }
    }
    if (this.disposed || requestId !== this.microphoneRequestId) {
      stream.getTracks().forEach(track => track.stop());
      throw new DOMException('Grabación cancelada.', 'AbortError');
    }
    this.micStream = stream;
    for (const track of stream.getAudioTracks()) {
      track.onended = () => {
        if (this.micStream !== stream) return;
        this.lastInterruptionReason = 'device_disconnected';
        this.emitAudioHealth();
        if (!this.isRecording) return;
        this.callbacks.onError('El micrófono se desconectó. Se conservará la voz recibida.');
        void this.stopRecording();
      };
    }
    return stream;
  }

  private beginRecordingAudio() {
    if (!this.ctx) void this.ensureAudioContext({ resume: false }).catch(() => { });
    if (this.ctx && (this.ctx.state === 'suspended' || (this.ctx.state as string) === 'interrupted')) {
      // Begin activation in the real gesture, but let the user take their time
      // answering the microphone dialog. Verify/bound audio after permission.
      void this.ctx.resume().catch(() => { });
    }
  }

  /** Request microphone access directly from the REC gesture, before any async backup work. */
  public async prepareMicrophone(): Promise<boolean> {
    try {
      // Both requests begin synchronously in the REC gesture. Waiting for the
      // permission dialog first can lose Safari's AudioContext activation.
      const microphone = this.getMicrophoneStream();
      this.beginRecordingAudio();
      await microphone;
      await this.unlockAudio();
      return true;
    } catch (error) {
      this.releaseMicrophone();
      if (error instanceof DOMException && error.name === 'AbortError') return false;
      const denied = error instanceof DOMException && error.name === 'NotAllowedError';
      this.callbacks.onError(denied
        ? 'Permiso de micrófono denegado. Permite el acceso en los ajustes del navegador.'
        : `No se pudo iniciar la grabación: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  /**
   * Releases hardware microphone tracks immediately so iOS and Android exit
   * Voice-Communication / Call mode and instantly restore uncompressed Hi-Fi stereo playback.
   */
  public releaseMicrophone() {
    if (this.isFinalizingRecording && !this.disposed) return;
    ++this.microphoneRequestId;
    this.isInputPreviewActive = false;
    if (this.scriptProcessor) this.scriptProcessor.onaudioprocess = null;
    if (this.pcmRecorder) this.pcmRecorder.port.onmessage = null;
    for (const node of [this.micSource, this.micChannelSplitter, this.micChannelMerger,
    this.micHighPassFilter, this.micInputGain,
    this.micAnalyser, this.monitoringGainNode, this.scriptProcessor,
    this.pcmRecorder, this.recorderSilentGain]) {
      try { node?.disconnect(); } catch { /* Already disconnected. */ }
    }
    this.micSource = null;
    this.micChannelSplitter = null;
    this.micChannelMerger = null;
    this.micHighPassFilter = null;
    this.micInputGain = null;
    this.micAnalyser = null;
    this.monitoringGainNode = null;
    this.scriptProcessor = null;
    this.pcmRecorder = null;
    this.recorderSilentGain = null;
    for (const resolve of this.recorderAcks.values()) resolve(this.ctx?.currentTime ? Math.round(this.ctx.currentTime * this.ctx.sampleRate) : 0);
    this.recorderAcks.clear();

    if (this.micStream) {
      try {
        this.micStream.getTracks().forEach((track) => {
          track.onended = null;
          track.stop();
        });
      } catch (err) {
        console.warn('Error releasing microphone tracks:', err);
      }
      this.micStream = null;
    }

    // Immediately restore uncompressed, full-frequency Hi-Fi playback through main speakers.
    // Exits the phone call / earpiece routing mode so everything sounds crystal clear!
    if (typeof navigator !== 'undefined' && 'audioSession' in navigator) {
      try {
        const session = (navigator as unknown as { audioSession: { type: string } }).audioSession;
        session.type = 'playback';
      } catch {
        // ignore
      }
    }
  }

  private collectPCM(samples: Float32Array, frame: number, samplesR?: Float32Array) {
    if (!this.ctx || !Number.isFinite(this.captureStartFrame) || !Number.isFinite(frame)) return;
    const earliest = Math.max(this.captureStartFrame,
      Math.ceil((this.recordingTimelineOrigin - this.takeLatencyCompensation) * this.ctx.sampleRate));
    const from = Math.max(frame, earliest, this.captureNextFrame ?? earliest);
    const to = Math.min(frame + samples.length, this.captureEndFrame);
    if (to <= from) return;
    const sliceStart = from - frame;
    const sliceEnd = to - frame;
    samples = samples.slice(sliceStart, sliceEnd);
    const rightSamples = samplesR ? samplesR.slice(sliceStart, sliceEnd) : undefined;
    // Keep the capture clock fixed for the whole recording, including late worklet messages.
    if (this.capturedFirstFrame === null) {
      this.capturedFirstFrame = from;
      this.recordingStartBeatTime = Math.max(0, from / this.ctx.sampleRate - this.recordingTimelineOrigin + this.takeLatencyCompensation);
    } else if (this.captureNextFrame !== null && from > this.captureNextFrame) {
      // A missing compatibility-capture block must not pull every later phrase
      // earlier on the timeline. Keep its duration as silence, including recovery.
      let remaining = from - this.captureNextFrame;
      while (remaining > 0) {
        const length = Math.min(4096, remaining);
        this.appendPCMChunk(new Float32Array(length), this.currentRecordingChannels === 2 ? new Float32Array(length) : undefined);
        remaining -= length;
      }
    }
    this.captureNextFrame = to;
    let peak = 0;
    for (let i = 0; i < samples.length; i++) {
      const absL = Math.abs(samples[i]);
      if (absL > peak) peak = absL;
      if (rightSamples) {
        const absR = Math.abs(rightSamples[i]);
        if (absR > peak) peak = absR;
      }
    }
    if (this.proInterfaceMode) {
      // Pro Interface Mode (Unity Gain): never alter preamp gain or apply artificial soft-clipping.
      if (peak >= 0.98) {
        this.micIsClipping = true;
        this.micClipTimestamp = Date.now();
      } else if (Date.now() - this.micClipTimestamp > 1400) {
        this.micIsClipping = false;
      }
      this.appendPCMChunk(samples, rightSamples);
      return;
    }

    if (peak >= 0.96) {
      this.micIsClipping = true;
      this.micClipTimestamp = Date.now();
    } else if (Date.now() - this.micClipTimestamp > 1400) {
      this.micIsClipping = false;
    }

    // Preserve pristine natural vocal dynamics without auto-gain pumping;
    // only apply transparent true-peak soft-knee protection if a sample actually clips (> 0.96).
    if (peak > 0.96) {
      const saturated = new Float32Array(samples.length);
      for (let i = 0; i < samples.length; i++) {
        saturated[i] = softSaturateSample(samples[i]);
      }
      let saturatedR: Float32Array | undefined;
      if (rightSamples) {
        saturatedR = new Float32Array(rightSamples.length);
        for (let i = 0; i < rightSamples.length; i++) {
          saturatedR[i] = softSaturateSample(rightSamples[i]);
        }
      }
      this.appendPCMChunk(saturated, saturatedR);
    } else {
      this.appendPCMChunk(samples, rightSamples);
    }
  }

  private appendPCMChunk(samples: Float32Array, samplesR?: Float32Array) {
    if (!this.ctx) return;
    this.recordedPCMChunks.push(samples);
    if (this.currentRecordingChannels === 2) {
      this.recordedPCMChunksR.push(samplesR ?? samples);
    }

    // Feed real-time 25ms Peak + RMS buckets so the UI draws the waveform being written live
    const bucketSamples = Math.max(64, Math.round(this.ctx.sampleRate * this.liveRecBucketSec));
    for (let i = 0; i < samples.length; i++) {
      const sL = samples[i];
      const absL = Math.abs(sL);
      let abs = absL;
      let sq = sL * sL;
      if (samplesR) {
        const sR = samplesR[i];
        const absR = Math.abs(sR);
        if (absR > abs) abs = absR;
        sq = (sq + sR * sR) * 0.5;
      }
      if (abs > this.liveRecPeakAcc) this.liveRecPeakAcc = abs;
      this.liveRecSqSumAcc += sq;
      this.liveRecSampleAcc++;
      if (this.liveRecSampleAcc >= bucketSamples) {
        this.liveRecPeaks.push(this.liveRecPeakAcc);
        this.liveRecRms.push(Math.sqrt(this.liveRecSqSumAcc / this.liveRecSampleAcc));
        this.liveRecPeakAcc = 0;
        this.liveRecSqSumAcc = 0;
        this.liveRecSampleAcc = 0;
      }
    }

    if (this.recordingTrackId) this.callbacks.onRecordingCheckpoint?.({
      takeId: this.recordingTakeId, trackId: this.recordingTrackId,
      start: this.recordingStartBeatTime, sampleRate: this.ctx.sampleRate,
      index: this.recordedPCMChunks.length - 1, samples,
    });
  }

  private resetLiveRecordingWaveform() {
    this.liveRecPeaks = [];
    this.liveRecRms = [];
    this.liveRecSampleAcc = 0;
    this.liveRecPeakAcc = 0;
    this.liveRecSqSumAcc = 0;
  }

  /**
   * Returns the live Peak + RMS waveform currently being written during recording.
   * Zero-copy direct read for 60fps Canvas rendering in Timeline and Recorder views.
   */
  public getLiveRecordingWaveform(): {
    trackId: VocalTrackId;
    startSec: number;
    bucketSec: number;
    peaks: number[];
    rms: number[];
    durationSec: number;
  } | null {
    if (!this.isRecording || !this.recordingTrackId) return null;
    const durationSec =
      this.liveRecPeaks.length * this.liveRecBucketSec +
      (this.ctx ? this.liveRecSampleAcc / this.ctx.sampleRate : 0);
    return {
      trackId: this.recordingTrackId,
      startSec: this.recordingStartBeatTime,
      bucketSec: this.liveRecBucketSec,
      peaks: this.liveRecPeaks,
      rms: this.liveRecRms,
      durationSec,
    };
  }

  private readonly pcmRecorderWorkletUrl = '/studio/pcm-recorder.js?v=2';

  private getDefaultMicInputGain(): number {
    if (this.proInterfaceMode) return 1.0;
    const isIOS = typeof navigator !== 'undefined' && (
      /iPhone|iPad|iPod/i.test(navigator.userAgent || '') ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    );
    return isIOS ? 1.35 : 1.65;
  }

  private async setupPCMRecorder() {
    if (!this.ctx || !this.micInputGain) throw new Error('Micrófono no inicializado.');
    const ctx = this.ctx;
    const channels: 1 | 2 = this.currentRecordingChannels;
    this.recorderSilentGain = ctx.createGain();
    this.recorderSilentGain.gain.value = 0;
    this.recorderSilentGain.connect(ctx.destination);
    if (ctx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
      try {
        this.recorderModule ??= ctx.audioWorklet.addModule(this.pcmRecorderWorkletUrl);
        await this.recorderModule;
        if (this.disposed || !this.isRecording) return;
        this.pcmRecorder = new AudioWorkletNode(ctx, 'rgodbeat-pcm-recorder', {
          channelCount: channels,
          channelCountMode: 'explicit',
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [channels],
          processorOptions: { channels },
        });
        this.pcmRecorder.port.onmessage = ({ data }) => {
          if (data.type === 'chunk') this.collectPCM(data.samples, data.frame, data.samplesR);
          else if (data.type === 'ack') {
            this.recorderAcks.get(data.id)?.(data.frame);
            this.recorderAcks.delete(data.id);
          }
        };
        this.pcmRecorder.onprocessorerror = () => {
          this.callbacks.onError('El capturador de audio se interrumpió. Se guardará la toma recibida.');
          void this.stopRecording();
        };
        this.micInputGain.connect(this.pcmRecorder);
        this.pcmRecorder.connect(this.recorderSilentGain);
        return;
      } catch (error) {
        this.recorderModule = null;
        console.warn('AudioWorklet unavailable; using PCM compatibility capture:', error);
      }
    }
    this.scriptProcessor = ctx.createScriptProcessor(4096, channels, channels);
    this.scriptProcessor.onaudioprocess = (event) => {
      if (!this.isRecording && !this.isFinalizingRecording) return;
      const inputL = event.inputBuffer.getChannelData(0);
      const inputR = channels === 2 && event.inputBuffer.numberOfChannels > 1
        ? event.inputBuffer.getChannelData(1)
        : undefined;
      const frame = Math.round((event.playbackTime - inputL.length / ctx.sampleRate) * ctx.sampleRate);
      const skip = Math.max(0, this.captureStartFrame - frame);
      if (skip < inputL.length) {
        this.collectPCM(inputL.slice(skip), frame + skip, inputR ? inputR.slice(skip) : undefined);
      }
      if (frame + inputL.length >= this.captureEndFrame) this.compatibilityStopAck?.();
    };
    this.micInputGain.connect(this.scriptProcessor);
    this.scriptProcessor.connect(this.recorderSilentGain);
  }

  private async flushRecorder(type: 'boundary' | 'stop'): Promise<number> {
    if (!this.ctx) return 0;
    const frame = Math.round(this.ctx.currentTime * this.ctx.sampleRate);
    if (!this.pcmRecorder) {
      if (type === 'stop' && this.scriptProcessor && this.ctx.state === 'running') {
        // Preserve the final input block, cropped at the STOP gesture.
        await new Promise<void>((resolve) => {
          const done = () => { clearTimeout(timer); this.compatibilityStopAck = null; resolve(); };
          const timer = setTimeout(done, 250);
          this.compatibilityStopAck = done;
        });
      }
      return frame;
    }
    const node = this.pcmRecorder;
    const id = ++this.recorderCommandId;
    return new Promise<number>((resolve) => {
      const timer = setTimeout(() => {
        this.recorderAcks.delete(id);
        this.callbacks.onError('El capturador no respondió a tiempo. Se conservará el audio recibido.');
        resolve(frame);
      }, 1500);
      this.recorderAcks.set(id, (boundaryFrame) => { clearTimeout(timer); resolve(boundaryFrame); });
      node.port.postMessage({ type, id });
    });
  }

  private commitRecordedPCM(
    trackId: VocalTrackId,
    start: number,
    chunks: Float32Array[],
    takeId = this.recordingTakeId,
    maximumLength = Infinity,
    chunksR: Float32Array[] = []
  ) {
    if (!this.ctx) return;
    const length = Math.min(maximumLength, chunks.reduce((sum, chunk) => sum + chunk.length, 0));
    if (!length) return;
    const isStereo = this.currentRecordingChannels === 2 && chunksR.length > 0;
    const buffer = this.ctx.createBuffer(isStereo ? 2 : 1, length, this.ctx.sampleRate);
    const outputL = buffer.getChannelData(0);
    let offset = 0;
    for (const chunk of chunks) {
      const retained = chunk.subarray(0, Math.max(0, length - offset));
      outputL.set(retained, offset);
      offset += retained.length;
      if (offset === length) break;
    }
    const outputR = isStereo ? buffer.getChannelData(1) : null;
    if (outputR) {
      let offsetR = 0;
      for (const chunk of chunksR) {
        const retained = chunk.subarray(0, Math.max(0, length - offsetR));
        outputR.set(retained, offsetR);
        offsetR += retained.length;
        if (offsetR === length) break;
      }
    }

    // Preserve bit-exact natural 32-bit float PCM dynamics on all interfaces and mics.
    // Only apply transparent true-peak soft-knee protection if a sample actually clips (> 0.98).
    if (!this.proInterfaceMode) {
      let peak = 0;
      for (let i = 0; i < length; i++) {
        const absL = Math.abs(outputL[i]);
        if (absL > peak) peak = absL;
        if (outputR) {
          const absR = Math.abs(outputR[i]);
          if (absR > peak) peak = absR;
        }
      }
      if (peak > 0.98) {
        for (let i = 0; i < length; i++) {
          outputL[i] = softSaturateSample(outputL[i]);
          if (outputR) outputR[i] = softSaturateSample(outputR[i]);
        }
      }
    }

    this.callbacks.onRecordingFinished(trackId, buffer, extractWaveformPeaks(buffer, WAVEFORM_SAMPLE_COUNT), start, takeId);
  }

  public getRecordingCheckpointClip() {
    if (!this.ctx || !this.recordingTrackId || !this.recordedPCMChunks.length) return null;
    const length = this.recordedPCMChunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    let offset = 0;
    for (const chunk of this.recordedPCMChunks) { buffer.getChannelData(0).set(chunk, offset); offset += chunk.length; }
    return {
      trackId: this.recordingTrackId, clip: {
        id: this.recordingTakeId, name: 'Toma en curso', buffer, tunedBuffer: null,
        startBeatOffset: this.recordingStartBeatTime, duration: buffer.duration, isLocked: true,
      }
    };
  }

  private buildMicInputGraph(stream: MediaStream) {
    if (!this.ctx) return;
    const ctx = this.ctx;

    // Tear down any previous mic DSP nodes while keeping stream alive
    for (const node of [this.micSource, this.micChannelSplitter, this.micChannelMerger,
    this.micHighPassFilter, this.micInputGain, this.micAnalyser,
    this.monitoringGainNode]) {
      try { node?.disconnect(); } catch { /* ignore */ }
    }

    // CoreAudio multi-channel interfaces (e.g. Universal Audio Apollo Twin X with 8–10+ inputs)
    // require discrete channelInterpretation and a splitter matching the interface's channel count
    // so Preamp 1 (ch 0) and Preamp 2 (ch 1) are never muted or speaker-downmixed.
    this.micSource = ctx.createMediaStreamSource(stream);
    this.micSource.channelInterpretation = 'discrete';
    const trackSettings = stream.getAudioTracks()[0]?.getSettings?.();
    const detectedChannels = Math.max(
      2,
      Math.min(32, Number(trackSettings?.channelCount) || this.micSource.channelCount || 2)
    );
    this.micChannelSplitter = ctx.createChannelSplitter(detectedChannels);
    this.micChannelSplitter.channelInterpretation = 'discrete';
    this.micSource.connect(this.micChannelSplitter);

    // Auto-detect external pro audio interface directly from the live MediaStreamTrack label
    // (e.g. "Universal Audio Thunderbolt", "Apollo Twin") even before the user opens Settings.
    const liveTrackLabel = stream.getAudioTracks()[0]?.label || '';
    const isExternalHardware = this.proInterfaceMode || isLikelyExternalInterfaceLabel(liveTrackLabel);
    if (isExternalHardware && !this.proInterfaceMode) {
      this.proInterfaceMode = true;
    }

    this.micHighPassFilter = ctx.createBiquadFilter();
    this.micHighPassFilter.type = 'highpass';
    this.micHighPassFilter.frequency.value = isExternalHardware ? 20 : 35;
    this.micHighPassFilter.Q.value = 0.7071;

    // Unified gain calculation: 1.0 unity (0 dB) on external interfaces (Apollo/Scarlett),
    // 1.35 on iOS built-in mic, 1.65 on desktop built-in mic
    this.micInputGainValue = isExternalHardware ? 1.0 : this.getDefaultMicInputGain();
    this.micInputGain = ctx.createGain();
    this.micInputGain.gain.setValueAtTime(this.micInputGainValue, ctx.currentTime);

    if (this.inputChannelMode === 'stereo') {
      this.micChannelMerger = ctx.createChannelMerger(2);
      this.micChannelSplitter.connect(this.micChannelMerger, 0, 0);
      this.micChannelSplitter.connect(this.micChannelMerger, 1, 1);
      this.micChannelMerger.connect(this.micHighPassFilter);
      this.micHighPassFilter.channelCount = 2;
      this.micHighPassFilter.channelCountMode = 'explicit';
      this.micInputGain.channelCount = 2;
      this.micInputGain.channelCountMode = 'explicit';
    } else {
      this.micChannelMerger = null;
      const sourceChannel = this.inputChannelMode === 'ch2' ? 1 : 0;
      this.micChannelSplitter.connect(this.micHighPassFilter, sourceChannel, 0);
      this.micHighPassFilter.channelCount = 1;
      this.micHighPassFilter.channelCountMode = 'explicit';
      this.micInputGain.channelCount = 1;
      this.micInputGain.channelCountMode = 'explicit';
    }

    this.micAnalyser = ctx.createAnalyser();
    this.micAnalyser.fftSize = 2048;
    this.micHighPassFilter.connect(this.micInputGain);
    this.micInputGain.connect(this.micAnalyser);

    // Ultra-Low-Latency Natural Direct Monitoring:
    // Routes micInputGain -> monitoringGainNode -> ctx.destination directly.
    // Bypasses DynamicsCompressorNode (~6ms lookahead) AND master limiter (~6ms lookahead),
    // giving 100% natural uncompressed voice at the shortest latency possible in Web Audio.
    this.monitoringGainNode = ctx.createGain();
    const initialGain = this.isMonitoringEnabled ? this.monitoringVolume : 0;
    this.monitoringGainNode.gain.setValueAtTime(initialGain, ctx.currentTime);
    this.micInputGain.connect(this.monitoringGainNode);
    this.monitoringGainNode.connect(ctx.destination);
  }

  private getEffectiveLatencyCompensationSec(): number {
    if (!this.autoLatencyCompensation || !this.ctx) {
      return this.recordingLatencyCompensation;
    }
    const base = typeof this.ctx.baseLatency === 'number' && Number.isFinite(this.ctx.baseLatency) ? this.ctx.baseLatency : 0;
    const output = typeof (this.ctx as AudioContext & { outputLatency?: number }).outputLatency === 'number'
      && Number.isFinite((this.ctx as AudioContext & { outputLatency?: number }).outputLatency)
      ? (this.ctx as AudioContext & { outputLatency?: number }).outputLatency!
      : 0;
    // iOS Safari / WebKit does not report ctx.outputLatency (returns 0/undefined), even though
    // CoreAudio play-and-record speaker/wired + mic ADC round-trip is ~36-45ms on iPhone/iPad.
    const isIOS = typeof navigator !== 'undefined' && (
      /iPhone|iPad|iPod/i.test(navigator.userAgent || '') ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    );
    const effectiveOutput = output > 0 ? output : (isIOS ? 0.036 : 0);
    // Hardware round-trip compensation: negate reported output/base latency plus user fine offset
    const hwCompensation = -(base + effectiveOutput);
    return hwCompensation + this.recordingLatencyCompensation;
  }

  public async startRecording(trackId: VocalTrackId, vocalTracks: VocalTrack[], withCountIn = true): Promise<boolean> {
    if (this.startingRecording || this.isRecording || this.isFinalizingRecording || this.disposed) return false;
    if (!this.beatData) { this.callbacks.onError('Por favor carga un beat primero.'); return false; }
    this.startingRecording = true;
    this.captureStartFrame = Infinity;
    const requestId = ++this.recordingRequestId;
    try {
      const microphone = this.getMicrophoneStream();
      this.beginRecordingAudio();
      const stream = await microphone;
      await this.unlockAudio();
      if (requestId !== this.recordingRequestId || this.disposed) { this.releaseMicrophone(); return false; }
      if (!this.ctx || requestId !== this.recordingRequestId) return false;
      const wasPlaying = this.isPlaying;
      this.recordingVocalEnd = Infinity;
      if (wasPlaying && this.playbackLoop) {
        this.currentPlaybackPosition = this.readPlaybackPosition();
        const endTime = this.playbackStartCtxTime + this.playbackLoop.end;
        this.recordingVocalEnd = this.playbackLoop.end;
        // Punch-in keeps the current cycle, then stops at its original boundary.
        // Future loop voices must not play into the new recording.
        if (this.loopScheduler !== null) clearTimeout(this.loopScheduler);
        this.loopScheduler = null;
        this.playbackLoop = null;
        this.playbackDisplayOrigin = this.playbackStartCtxTime;
        if (this.beatSource) {
          this.beatSource.loop = false;
        }
        for (const source of this.vocalSources.values()) source.stop(endTime);
      }
      this.recordingTrackId = trackId;
      this.recordingTakeId = `take-${crypto.randomUUID()}`;
      this.isRecording = true;
      this.currentRecordingChannels = this.inputChannelMode === 'stereo' ? 2 : 1;
      this.recordedPCMChunks = [];
      this.recordedPCMChunksR = [];
      this.resetLiveRecordingWaveform();
      this.capturedFirstFrame = null;
      this.captureNextFrame = null;
      this.captureEndFrame = Infinity;
      this.captureStartFrame = Infinity;
      this.micInputGainValue = this.getDefaultMicInputGain();
      this.micIsClipping = false;
      this.micClipTimestamp = 0;
      // Pre-warm mic input graph + AudioWorklet BEFORE count-in so beat 1 drops with zero stall after click 4
      this.buildMicInputGraph(stream);
      await this.setupPCMRecorder();
      if (requestId !== this.recordingRequestId || !this.isRecording) return false;
      if (withCountIn && !wasPlaying) {
        const intervalSec = 60 / this.beatData.bpm;
        const countOriginCtx = this.ctx.currentTime + 0.03;
        // Sample-accurate scheduling on the WebAudio hardware clock (zero main-thread jitter)
        for (let beat = 1; beat <= 4; beat++) {
          this.playClick(beat === 1 ? 1200 : 800, 0.06, countOriginCtx + (beat - 1) * intervalSec);
        }
        for (let beat = 1; beat <= 4; beat++) {
          if (requestId !== this.recordingRequestId || !this.isRecording) return false;
          this.callbacks.onCountInBeat(beat);
          const beatEndCtx = countOriginCtx + beat * intervalSec;
          while (this.ctx && this.ctx.currentTime < beatEndCtx - 0.008) {
            if (requestId !== this.recordingRequestId || !this.isRecording) return false;
            const remainingMs = Math.max(4, Math.min(25, (beatEndCtx - this.ctx.currentTime) * 1000));
            await new Promise(resolve => setTimeout(resolve, remainingMs));
          }
        }
      }
      this.callbacks.onCountInBeat(0);
      if (requestId !== this.recordingRequestId || !this.isRecording) return false;
      this.clearTrackSources(trackId);
      if (!wasPlaying) await this.play(vocalTracks);
      if (!this.isPlaying) throw new Error('No se pudo reproducir el beat. Toca Play o REC para reintentar.');
      this.syncBeatVolume(0.05);
      if (requestId !== this.recordingRequestId || !this.isRecording) return false;
      const start = Math.max(this.ctx.currentTime, this.playbackStartCtxTime + this.currentPlaybackPosition);
      this.recordingTimelineOrigin = this.playbackStartCtxTime;
      this.takeLatencyCompensation = this.getEffectiveLatencyCompensationSec();
      this.captureStartFrame = Math.ceil(start * this.ctx.sampleRate);
      this.recordingStartBeatTime = Math.max(0, start - this.recordingTimelineOrigin + this.takeLatencyCompensation);
      this.pcmRecorder?.port.postMessage({ type: 'start', startFrame: this.captureStartFrame });
      return true;
    } catch (error) {
      const denied = error instanceof DOMException && error.name === 'NotAllowedError';
      this.callbacks.onError(denied
        ? 'Permiso de micrófono denegado. Permite el acceso en los ajustes del navegador.'
        : `No se pudo iniciar la grabación: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    } finally {
      this.startingRecording = false;
      if (requestId !== this.recordingRequestId || this.captureStartFrame === Infinity) {
        if (this.finalizingRecording) await this.finalizingRecording;
        this.isRecording = false;
        this.recordingTrackId = null;
        this.releaseMicrophone();
        this.callbacks.onCountInBeat(0);
        this.callbacks.onRecordingAborted();
      }
    }
  }

  public async switchRecordingTrack(newTrackId: VocalTrackId, vocalTracks: VocalTrack[]): Promise<boolean> {
    if (!this.isRecording || !this.ctx || !this.recordingTrackId || this.startingRecording || this.switchingRecording) return false;
    if (this.recordingTrackId === newTrackId) return true;
    this.switchingRecording = true;
    try {
      const previousTrackId = this.recordingTrackId;
      const boundary = await this.flushRecorder('boundary');
      if (!this.isRecording || this.isFinalizingRecording) return false;
      const start = this.recordingStartBeatTime;
      const chunks = this.recordedPCMChunks;
      const chunksR = this.recordedPCMChunksR;
      const takeId = this.recordingTakeId;
      this.recordedPCMChunks = [];
      this.recordedPCMChunksR = [];
      this.resetLiveRecordingWaveform();
      this.capturedFirstFrame = null;
      this.captureNextFrame = null;
      this.recordingTrackId = newTrackId;
      this.recordingTakeId = `take-${crypto.randomUUID()}`;
      this.recordingStartBeatTime = Math.max(0, boundary / this.ctx.sampleRate - this.recordingTimelineOrigin + this.takeLatencyCompensation);
      this.clearTrackSources(newTrackId);
      this.latestVocalTracks = vocalTracks;
      this.commitRecordedPCM(previousTrackId, start, chunks, takeId, Infinity, chunksR);
      return true;
    } finally { this.switchingRecording = false; }
  }

  public abortCountIn(): void {
    if (!this.startingRecording) return;
    ++this.recordingRequestId;
    this.isRecording = false;
    this.recordingTrackId = null;
    this.callbacks.onCountInBeat(0);
    this.releaseMicrophone();
    this.callbacks.onRecordingAborted();
  }

  public stopRecording(): Promise<void> {
    ++this.recordingRequestId;
    if (this.finalizingRecording) return this.finalizingRecording;
    // Freeze the stop at the gesture/interruption, not the later worklet ACK.
    if (this.ctx) {
      const end = this.loopSettings.enabled ? this.loopSettings.endSec
        : getProjectDuration(this.beatData?.duration ?? 0, this.latestVocalTracks);
      this.captureEndFrame = Math.round(Math.min(this.ctx.currentTime,
        this.recordingTimelineOrigin + end - this.takeLatencyCompensation) * this.ctx.sampleRate);
    }
    this.isFinalizingRecording = true;
    this.finalizingRecording = this.finishRecording().finally(() => {
      this.finalizingRecording = null;
    });
    return this.finalizingRecording;
  }

  private async finishRecording(): Promise<void> {
    try {
      this.callbacks.onCountInBeat(0);
      const trackId = this.recordingTrackId;
      this.isRecording = false;
      this.syncBeatVolume(0.1);
      this.pause();
      await this.flushRecorder('stop');
      this.recordingTrackId = null;
      const chunks = this.recordedPCMChunks;
      const chunksR = this.recordedPCMChunksR;
      this.recordedPCMChunks = [];
      this.recordedPCMChunksR = [];
      this.resetLiveRecordingWaveform();
      if (trackId && chunks.some(chunk => chunk.length > 0)) {
        this.commitRecordedPCM(trackId, this.recordingStartBeatTime, chunks, this.recordingTakeId,
          this.capturedFirstFrame === null ? 0 : Math.max(0, this.captureEndFrame - this.capturedFirstFrame), chunksR);
      } else {
        this.callbacks.onRecordingAborted();
      }
    } finally {
      this.captureStartFrame = Infinity;
      this.isFinalizingRecording = false;
      if (this.isInputPreviewActive && !this.disposed) {
        // Detach recorder nodes only; keep mic stream & analyser alive for live pre-roll metering.
        if (this.scriptProcessor) this.scriptProcessor.onaudioprocess = null;
        if (this.pcmRecorder) this.pcmRecorder.port.onmessage = null;
        for (const node of [this.scriptProcessor, this.pcmRecorder, this.recorderSilentGain]) {
          try { node?.disconnect(); } catch { /* ignore */ }
        }
        this.scriptProcessor = null;
        this.pcmRecorder = null;
        this.recorderSilentGain = null;
      } else {
        this.releaseMicrophone();
      }
    }
  }

  public dispose() {
    this.disposed = true;
    ++this.playbackRequestId;
    ++this.recordingRequestId;
    this.isRecording = false;
    this.stopSources();
    this.isPlaying = false;
    if (this.animationFrameId !== null) cancelAnimationFrame(this.animationFrameId);
    this.releaseMicrophone();
    if (this.ctx) { this.ctx.onstatechange = null; void this.ctx.close(); }
  }

  /**
   * Generates a synthetic melodious vocal take for testing or demo purposes
   * when microphone hardware is unavailable or in restricted sandboxes.
   */
  public generateTestVocalTake(trackId: VocalTrackId): { buffer: AudioBuffer; waveform: number[] } {
    if (!this.ctx) {
      const AudioCtxClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtxClass();
      this.setupMasterGraph();
    }

    const sampleRate = this.ctx.sampleRate;
    const bpm = this.beatData?.bpm || 140;
    const secPerBeat = 60 / bpm;
    const durSec = secPerBeat * 16; // 4 bars phrase
    const totalSamples = Math.floor(sampleRate * durSec);

    const buffer = this.ctx.createBuffer(1, totalSamples, sampleRate);
    const data = buffer.getChannelData(0);

    // Minor pentatonic vocal notes with variations per track type (lead 1, lead 2, double, harmonies)
    let melodyNotes = [220, 261.63, 293.66, 329.63, 392, 440, 392, 329.63];
    let pitchMultiplier = 1.0;

    if (trackId === 'lead2') {
      // Lead 2: Complementary melody line higher in octave for dual-lead layering
      melodyNotes = [329.63, 392, 440, 523.25, 440, 392, 329.63, 293.66];
    } else if (trackId === 'double') {
      pitchMultiplier = 1.004; // slight chorusing detune for wide double
    } else if (trackId === 'harmony1') {
      pitchMultiplier = 1.25; // Major 3rd interval
    } else if (trackId === 'harmony2') {
      pitchMultiplier = 1.5; // Perfect 5th interval
    } else if (trackId === 'adlibs') {
      melodyNotes = [440, 523.25, 392, 440, 587.33, 523.25, 440, 392];
    } else if (trackId === 'backing1') {
      pitchMultiplier = 1.334;
      melodyNotes = [293.66, 329.63, 392, 440, 392, 329.63, 293.66, 261.63];
    } else if (trackId === 'backing2') {
      pitchMultiplier = 1.6;
      melodyNotes = [329.63, 392, 440, 523.25, 440, 392, 329.63, 293.66];
    }

    for (let noteIdx = 0; noteIdx < 8; noteIdx++) {
      const noteFreq = melodyNotes[noteIdx] * pitchMultiplier;
      const startSample = Math.floor(noteIdx * (secPerBeat * 2) * sampleRate);
      const noteLen = Math.floor(secPerBeat * 1.8 * sampleRate);

      for (let i = 0; i < noteLen && startSample + i < totalSamples; i++) {
        const t = i / sampleRate;
        // Vocal formant simulation (fundamental + warm 2nd harmonic + vibrato)
        const vibrato = Math.sin(2 * Math.PI * 5.5 * t) * 4;
        const f = noteFreq + vibrato;
        const env = Math.sin((Math.PI * i) / noteLen);
        const sample =
          (Math.sin(2 * Math.PI * f * t) * 0.6 +
            Math.sin(2 * Math.PI * f * 2 * t) * 0.25 +
            Math.sin(2 * Math.PI * f * 3 * t) * 0.15) *
          env;
        data[startSample + i] += sample * 0.7;
      }
    }

    const waveform = extractWaveformPeaks(buffer, WAVEFORM_SAMPLE_COUNT);
    return { buffer, waveform };
  }

  public getMicInputLevel(): number {
    if (!this.micAnalyser) return 0;
    this.micAnalyser.getFloatTimeDomainData(this.micLevelSamples);
    let peak = 0;
    for (const sample of this.micLevelSamples) peak = Math.max(peak, Math.abs(sample));
    return Math.min(1, peak);
  }

  /**
   * Returns current real-time microphone status including anti-saturation protection state.
   */
  public getMicInputStatus(): { level: number; isSaturated: boolean; gainReductionDb: number } {
    const isSaturated = this.micIsClipping || (Date.now() - this.micClipTimestamp < 1200);
    const level = this.getMicInputLevel();
    const gainReductionDb = this.micInputGainValue < 0.99
      ? Math.round(20 * Math.log10(this.micInputGainValue) * 10) / 10
      : 0;

    return {
      level,
      isSaturated,
      gainReductionDb,
    };
  }

  public getRecordingStartBeatTime(): number {
    return this.recordingStartBeatTime;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public getIsRecording(): boolean {
    return this.isRecording;
  }

  public getRecordingTrackId(): VocalTrackId | null {
    return this.recordingTrackId;
  }

  public getCurrentPlaybackPosition(): number {
    return this.readPlaybackPosition();
  }

  /**
   * Toggles or updates ultra-low-latency natural direct headphone monitoring.
   * Feeds clean, uncompressed vocal input straight to ctx.destination (zero compressor lookahead).
   */
  public setMonitoringEnabled(enabled: boolean, volume = 1.0) {
    this.isMonitoringEnabled = enabled;
    this.monitoringVolume = Math.max(0, Math.min(1.5, volume));
    if (this.monitoringGainNode && this.ctx) {
      const targetGain = this.isMonitoringEnabled ? this.monitoringVolume : 0;
      try {
        this.monitoringGainNode.gain.cancelScheduledValues(this.ctx.currentTime);
        this.monitoringGainNode.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.012);
      } catch {
        this.monitoringGainNode.gain.value = targetGain;
      }
    }
    this.syncBeatVolume(0.05);
  }

  public getIsMonitoringEnabled(): boolean {
    return this.isMonitoringEnabled;
  }

  public setPreferPhoneMic(prefer: boolean) {
    if (this.preferPhoneMic === prefer) return;
    this.preferPhoneMic = prefer;
    if (!this.isRecording && this.micStream) {
      this.releaseMicrophone();
    }
  }

  private lastExportDolbyEnhanced = false;

  public getPreferPhoneMic(): boolean {
    return this.preferPhoneMic;
  }

  public wasLastExportDolbyEnhanced(): boolean {
    return this.lastExportDolbyEnhanced;
  }

  /** Target 48 kHz standard for video, YouTube and mobile broadcast performance. */
  public getExportSampleRate(vocalTracks: VocalTrack[] = []): number {
    void vocalTracks;
    return 48000;
  }

  public async exportMix(
    vocalTracks: VocalTrack[],
    options?: {
      sidechainDb?: number;
      enableSidechain?: boolean;
      enableDolbyEnhance?: boolean;
      enableNativeEnhance?: boolean;
      onStageChange?: (label: string) => void;
    }
  ): Promise<Blob> {
    if (!this.beatData) {
      throw new Error('No hay beat cargado para exportar');
    }

    this.lastExportDolbyEnhanced = false;

    // Standard 48 kHz / 16-bit PCM master for maximum performance, mobile stability and headroom
    const TARGET_SAMPLE_RATE = 48000;
    const duration = getRenderDuration(this.beatData.duration, vocalTracks, this.beatData.bpm);
    const length = Math.max(1, Math.ceil(TARGET_SAMPLE_RATE * duration));

    const offlineCtx = new OfflineAudioContext(2, length, TARGET_SAMPLE_RATE);

    // 1. Master Bus with Sub-DC Cut (24 Hz), 80 Hz LR4 Sidechain Crossover on Master Compressor & Limiter
    const masterGain = offlineCtx.createGain();
    masterGain.gain.setValueAtTime(0.92, 0);

    const masterSubCut = offlineCtx.createBiquadFilter();
    masterSubCut.type = 'highpass';
    masterSubCut.frequency.setValueAtTime(24, 0);
    masterSubCut.Q.setValueAtTime(0.7071, 0);
    masterGain.connect(masterSubCut);

    // Branch A: Sub-bass & Kick fundamental (<= 80 Hz, Linkwitz-Riley 24 dB/oct) bypasses masterCompressor
    const masterBassLp1 = offlineCtx.createBiquadFilter();
    masterBassLp1.type = 'lowpass';
    masterBassLp1.frequency.setValueAtTime(80, 0);
    masterBassLp1.Q.setValueAtTime(0.7071, 0);

    const masterBassLp2 = offlineCtx.createBiquadFilter();
    masterBassLp2.type = 'lowpass';
    masterBassLp2.frequency.setValueAtTime(80, 0);
    masterBassLp2.Q.setValueAtTime(0.7071, 0);

    masterSubCut.connect(masterBassLp1);
    masterBassLp1.connect(masterBassLp2);

    // Branch B: Mids & Highs (> 80 Hz, Linkwitz-Riley 24 dB/oct) feed the Master Glue Compressor (80 Hz HP sidechain)
    const masterMidHp1 = offlineCtx.createBiquadFilter();
    masterMidHp1.type = 'highpass';
    masterMidHp1.frequency.setValueAtTime(80, 0);
    masterMidHp1.Q.setValueAtTime(0.7071, 0);

    const masterMidHp2 = offlineCtx.createBiquadFilter();
    masterMidHp2.type = 'highpass';
    masterMidHp2.frequency.setValueAtTime(80, 0);
    masterMidHp2.Q.setValueAtTime(0.7071, 0);

    masterSubCut.connect(masterMidHp1);
    masterMidHp1.connect(masterMidHp2);

    const masterCompressor = offlineCtx.createDynamicsCompressor();
    masterCompressor.threshold.value = -3.5;
    masterCompressor.knee.value = 6.0;
    masterCompressor.ratio.value = 2.2;
    masterCompressor.attack.value = 0.022;
    masterCompressor.release.value = 0.095;
    masterMidHp2.connect(masterCompressor);

    // True-Peak Safety Ceiling Limiter (-0.4 dBFS)
    const limiter = offlineCtx.createDynamicsCompressor();
    limiter.threshold.value = -0.4;
    limiter.knee.value = 2.0;
    limiter.ratio.value = 20.0;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.045;

    masterBassLp2.connect(limiter);
    masterCompressor.connect(limiter);
    limiter.connect(offlineCtx.destination);

    // 2. Analyze Beat RMS + Pre-condition & Auto-Calibrate Every Active Vocal Track (Native DSP Enhance)
    const beatAnalysis = this.beatData.buffer && this.beatData.buffer.length > 1
      ? this.getCachedBufferAnalysis(this.beatData.buffer)
      : { activeRms: 0.16, peak: 0.9, activeRmsDb: -15.9, peakDb: -0.9, noiseFloor: 0, noiseFloorDb: -120, sibilanceRatio: 0.4, deEsser6800Db: -2.0, deEsser8200Db: -1.0 };

    const enableNativeEnhance = options?.enableNativeEnhance ?? options?.enableDolbyEnhance ?? true;
    const hasAnySolo = vocalTracks.some((tr) => tr.isSolo && getTrackClips(tr).length > 0);

    interface PreparedTrackExport {
      track: VocalTrack;
      effectiveVol: number;
      deEsser6800Db: number;
      deEsser8200Db: number;
      clips: Array<{ startSec: number; buffer: AudioBuffer }>;
    }
    const preparedTracks: PreparedTrackExport[] = [];
    const activeClipsForEnvelope: Array<{ isLead: boolean; startSec: number; endSec: number; buffer: AudioBuffer }> = [];

    if (vocalTracks.some((t) => !t.isMuted && getTrackClips(t).length > 0)) {
      options?.onStageChange?.('Analizando RMS y limpiando voces…');
    }

    for (const track of vocalTracks) {
      const clips = getTrackClips(track);
      if (clips.length === 0) continue;

      let effectiveVol = track.volume;
      if (track.isMuted) effectiveVol = 0;
      else if (hasAnySolo && !track.isSolo) effectiveVol = 0;
      if (effectiveVol <= 0.001) continue;

      const resolvedClips: Array<{ startSec: number; buffer: AudioBuffer }> = [];
      let sib6800Sum = 0;
      let sib8200Sum = 0;

      for (const clip of clips) {
        if (!clip.buffer || clip.buffer.length <= 1) continue;
        let playBuffer = clip.buffer;
        if (track.fx.tune?.enabled && track.fx.tune.speed > 0.01) {
          if (clip.tunedBuffer) {
            playBuffer = clip.tunedBuffer;
          } else {
            try {
              playBuffer = await processVocalTune(this.ctx || (offlineCtx as unknown as AudioContext), clip.buffer, track.fx.tune);
            } catch {
              playBuffer = clip.buffer;
            }
          }
        }

        if (enableNativeEnhance) {
          const enhanced = enhanceVocalAudioBuffer(offlineCtx, playBuffer, beatAnalysis.activeRms);
          playBuffer = enhanced.buffer;
          sib6800Sum += enhanced.calibration.analysis.deEsser6800Db;
          sib8200Sum += enhanced.calibration.analysis.deEsser8200Db;
        } else {
          const a = this.getCachedBufferAnalysis(playBuffer);
          sib6800Sum += a.deEsser6800Db;
          sib8200Sum += a.deEsser8200Db;
        }

        resolvedClips.push({ startSec: clip.startBeatOffset, buffer: playBuffer });
        activeClipsForEnvelope.push({
          isLead: track.id === 'lead1' || track.id === 'lead2',
          startSec: clip.startBeatOffset,
          endSec: clip.startBeatOffset + playBuffer.duration,
          buffer: playBuffer,
        });
      }

      if (resolvedClips.length > 0) {
        preparedTracks.push({
          track,
          effectiveVol,
          deEsser6800Db: sib6800Sum / resolvedClips.length,
          deEsser8200Db: sib8200Sum / resolvedClips.length,
          clips: resolvedClips,
        });
      }
    }

    // 3. Beat Chain: -1.5 dB Headroom + LR4 175 Hz Crossover + Dynamic Vocal-Pocket EQ (2.85 kHz) + Sidechain
    const BEAT_MIX_HEADROOM = 0.84; // -1.5 dB leaves breathing room so mastered beats don't crush vocals in limiter
    const beatEffectiveVol = this.isBeatMuted ? 0 : this.beatFX.volume * BEAT_MIX_HEADROOM;

    const beatHighPass = offlineCtx.createBiquadFilter();
    beatHighPass.type = 'highpass';
    beatHighPass.frequency.setValueAtTime(this.beatFX.highPass, 0);

    const beatLowPass = offlineCtx.createBiquadFilter();
    beatLowPass.type = 'lowpass';
    beatLowPass.frequency.setValueAtTime(this.beatFX.lowPass, 0);

    beatHighPass.connect(beatLowPass);

    const bassCrossoverFreq = 175;

    // Branch A: Sub-bass & 808 (<= 175 Hz, LR4 24 dB/oct, untouched)
    const beatBassLp1 = offlineCtx.createBiquadFilter();
    beatBassLp1.type = 'lowpass';
    beatBassLp1.frequency.setValueAtTime(bassCrossoverFreq, 0);
    beatBassLp1.Q.setValueAtTime(0.7071, 0);

    const beatBassLp2 = offlineCtx.createBiquadFilter();
    beatBassLp2.type = 'lowpass';
    beatBassLp2.frequency.setValueAtTime(bassCrossoverFreq, 0);
    beatBassLp2.Q.setValueAtTime(0.7071, 0);

    const beatBassGain = offlineCtx.createGain();
    beatBassGain.gain.setValueAtTime(beatEffectiveVol, 0);

    beatLowPass.connect(beatBassLp1);
    beatBassLp1.connect(beatBassLp2);
    beatBassLp2.connect(beatBassGain);
    beatBassGain.connect(masterGain);

    // Branch B: Mids & Highs (> 175 Hz, LR4 24 dB/oct) with Dynamic Vocal-Pocket EQ (2.85 kHz) + Sidechain Gain
    const beatMidHp1 = offlineCtx.createBiquadFilter();
    beatMidHp1.type = 'highpass';
    beatMidHp1.frequency.setValueAtTime(bassCrossoverFreq, 0);
    beatMidHp1.Q.setValueAtTime(0.7071, 0);

    const beatMidHp2 = offlineCtx.createBiquadFilter();
    beatMidHp2.type = 'highpass';
    beatMidHp2.frequency.setValueAtTime(bassCrossoverFreq, 0);
    beatMidHp2.Q.setValueAtTime(0.7071, 0);

    const beatVocalPocketEq = offlineCtx.createBiquadFilter();
    beatVocalPocketEq.type = 'peaking';
    beatVocalPocketEq.frequency.setValueAtTime(2850, 0);
    beatVocalPocketEq.Q.setValueAtTime(0.85, 0);
    beatVocalPocketEq.gain.setValueAtTime(0, 0);

    const beatMidHighGain = offlineCtx.createGain();
    beatMidHighGain.gain.setValueAtTime(beatEffectiveVol, 0);

    beatLowPass.connect(beatMidHp1);
    beatMidHp1.connect(beatMidHp2);
    beatMidHp2.connect(beatVocalPocketEq);
    beatVocalPocketEq.connect(beatMidHighGain);
    beatMidHighGain.connect(masterGain);

    // Compute calibrated vocal presence envelope (10ms steps) used for:
    // a) Beat mid-high ducking (-2.5 dB) + Beat vocal-pocket 2.85 kHz dip (-3.5 dB)
    // b) Vocal Reverb/Delay wet-send ducking (-3.6 dB while singing, blooms in pauses)
    const stepSec = 0.01;
    const numSteps = Math.max(2, Math.ceil(duration / stepSec));
    const activityEnvelope = new Float32Array(numSteps);
    const enableSidechain = options?.enableSidechain ?? true;

    if (activeClipsForEnvelope.length > 0) {
      const rawActivity = new Float32Array(numSteps);
      for (let s = 0; s < numSteps; s++) {
        const t = s * stepSec;
        let vocalActivity = 0;

        for (const clip of activeClipsForEnvelope) {
          if (t >= clip.startSec && t <= clip.endSec) {
            const clipSampleIdx = Math.floor((t - clip.startSec) * clip.buffer.sampleRate);
            if (clipSampleIdx >= 0 && clipSampleIdx < clip.buffer.length) {
              const chData = clip.buffer.getChannelData(0);
              let sqSum = 0;
              const maxInspect = Math.min(256, clip.buffer.length - clipSampleIdx);
              for (let j = 0; j < maxInspect; j++) {
                const sample = chData[clipSampleIdx + j];
                sqSum += sample * sample;
              }
              const rmsVal = Math.sqrt(sqSum / Math.max(1, maxInspect));
              const weight = clip.isLead ? 1.0 : 0.65;
              vocalActivity = Math.max(vocalActivity, rmsVal * weight);
            }
          }
        }

        // Normalize vocal activity into [0..1] over -36 dBFS (0.015) .. -18 dBFS (0.125)
        rawActivity[s] = vocalActivity > 0.015 ? Math.min(1.0, (vocalActivity - 0.015) / 0.11) : 0;
      }

      const attackCoeff = Math.exp(-stepSec / 0.012);
      const releaseCoeff = Math.exp(-stepSec / 0.155);
      let env = 0;
      for (let s = 0; s < numSteps; s++) {
        const target = rawActivity[s];
        env = target > env
          ? attackCoeff * env + (1 - attackCoeff) * target
          : releaseCoeff * env + (1 - releaseCoeff) * target;
        activityEnvelope[s] = env;
      }

      if (enableSidechain) {
        const sidechainDb = options?.sidechainDb ?? 2.5;
        const targetGainDucked = Math.pow(10, -Math.abs(sidechainDb) / 20);
        const midGainCurve = new Float32Array(numSteps);
        const pocketDbCurve = new Float32Array(numSteps);

        for (let s = 0; s < numSteps; s++) {
          const e = activityEnvelope[s];
          midGainCurve[s] = (1.0 - (1.0 - targetGainDucked) * e) * beatEffectiveVol;
          pocketDbCurve[s] = -3.5 * e;
        }

        beatMidHighGain.gain.setValueCurveAtTime(midGainCurve, 0, duration);
        beatVocalPocketEq.gain.setValueCurveAtTime(pocketDbCurve, 0, duration);
      }
    }

    const beatSource = offlineCtx.createBufferSource();
    beatSource.buffer = this.getEffectiveBeatBuffer(offlineCtx) || this.beatData.buffer;
    beatSource.connect(beatHighPass);
    beatSource.start(0);

    // 4. Vocal Master Bus with Parallel Compression (New York style)
    const vocalBus = offlineCtx.createGain();
    vocalBus.gain.setValueAtTime(1.0, 0);

    const vocalDirectGain = offlineCtx.createGain();
    vocalDirectGain.gain.setValueAtTime(1.0, 0);
    vocalBus.connect(vocalDirectGain);
    vocalDirectGain.connect(masterGain);

    const vocalParallelComp = offlineCtx.createDynamicsCompressor();
    vocalParallelComp.threshold.setValueAtTime(-20, 0);
    vocalParallelComp.ratio.setValueAtTime(6.0, 0);
    vocalParallelComp.knee.setValueAtTime(6.0, 0);
    vocalParallelComp.attack.setValueAtTime(0.003, 0);
    vocalParallelComp.release.setValueAtTime(0.060, 0);

    const vocalParallelSat = offlineCtx.createWaveShaper();
    vocalParallelSat.curve = null;
    vocalParallelSat.oversample = '2x';

    const vocalParallelGain = offlineCtx.createGain();
    vocalParallelGain.gain.setValueAtTime(0.12, 0);

    vocalBus.connect(vocalParallelComp);
    vocalParallelComp.connect(vocalParallelSat);
    vocalParallelSat.connect(vocalParallelGain);
    vocalParallelGain.connect(masterGain);

    // Build shared FX ducking curve (ducks reverb & delay wet tails by -3.6 dB during singing, opens in pauses)
    const fxDuckCurve = new Float32Array(numSteps);
    for (let s = 0; s < numSteps; s++) {
      fxDuckCurve[s] = 1.0 - 0.34 * activityEnvelope[s];
    }

    for (const prepared of preparedTracks) {
      const { track, effectiveVol, deEsser6800Db, deEsser8200Db, clips } = prepared;

      // Calibrated with pre-conditioned vocal RMS + -1.5 dB beat headroom
      const VOCAL_EXPORT_CALIBRATION = 1.32;
      const fxSendDuckGain = offlineCtx.createGain();
      fxSendDuckGain.gain.setValueCurveAtTime(fxDuckCurve, 0, duration);

      const reverbImpulse = track.fx.reverb.mix > 0
        ? createReverbImpulse(offlineCtx, track.fx.reverb.preset)
        : null;

      const trackNodes = this.createVocalChannelNodes(
        offlineCtx,
        track,
        0,
        vocalBus,
        reverbImpulse,
        fxSendDuckGain
      );
      fxSendDuckGain.connect(trackNodes.trackGain);

      this.applyVocalChannelParameters(
        trackNodes,
        track,
        offlineCtx.sampleRate,
        this.beatData.bpm,
        0,
        false,
        effectiveVol * VOCAL_EXPORT_CALIBRATION,
        deEsser6800Db,
        deEsser8200Db
      );

      for (const item of clips) {
        const vSource = offlineCtx.createBufferSource();
        vSource.buffer = item.buffer;
        const startAt = item.startSec < 0 ? 0 : item.startSec;
        const offsetInClip = item.startSec < 0 ? -item.startSec : 0;
        const playDur = Math.max(0, item.buffer.duration - offsetInClip);
        if (!enableNativeEnhance && playDur > 0.02) {
          this.connectVocalClipWithNoiseGate(offlineCtx, vSource, item.buffer, trackNodes.lowCut, startAt, offsetInClip, playDur);
        } else {
          vSource.connect(trackNodes.lowCut);
        }
        if (item.startSec < 0) {
          if (offsetInClip < item.buffer.duration) {
            vSource.start(0, offsetInClip);
          }
        } else {
          vSource.start(item.startSec);
        }
      }
    }

    const renderedBuffer = await offlineCtx.startRendering();
    let peak = 0;
    for (let ch = 0; ch < renderedBuffer.numberOfChannels; ch++) {
      for (const sample of renderedBuffer.getChannelData(ch)) peak = Math.max(peak, Math.abs(sample));
    }
    if (peak > 0.99) {
      const gain = 0.99 / peak;
      for (let ch = 0; ch < renderedBuffer.numberOfChannels; ch++) {
        const data = renderedBuffer.getChannelData(ch);
        for (let i = 0; i < data.length; i++) data[i] *= gain;
      }
    }
    return audioBufferToWav(renderedBuffer, 16);
  }

  /**
   * Exports Raw Vocal Stems (Dry, without pitch correction or effects).
   * Aligned from 00:00:00 at the recording's sample rate, without PCM quantization.
   */
  public async exportVocalRawStems(
    vocalTracks: VocalTrack[]
  ): Promise<{ trackId: VocalTrackId; name: string; filename: string; blob: Blob }[]> {
    if (!this.beatData) {
      throw new Error('No hay beat cargado');
    }

    const sampleRate = this.getExportSampleRate(vocalTracks);
    const duration = getRenderDuration(this.beatData.duration, vocalTracks, this.beatData.bpm);
    const length = Math.max(1, Math.ceil(sampleRate * duration));
    const cleanBeatTitle = this.beatData.title.replace(/[^a-zA-Z0-9]/g, '_');

    const stems: { trackId: VocalTrackId; name: string; filename: string; blob: Blob }[] = [];

    for (const track of vocalTracks) {
      const clips = getTrackClips(track);

      if (clips.length === 0 || !clips.some((c) => c.buffer)) continue;

      // Phone recordings stay mono; imported clips retain their channel count.
      const channels = clips.reduce((max, clip) => Math.max(max, clip.buffer?.numberOfChannels ?? 1), 1);
      const offlineCtx = new OfflineAudioContext(channels, length, sampleRate);
      const stemGain = offlineCtx.createGain();
      stemGain.gain.setValueAtTime(1.0, 0);
      stemGain.connect(offlineCtx.destination);

      for (const clip of clips) {
        if (!clip.buffer) continue;
        const source = offlineCtx.createBufferSource();
        source.buffer = clip.buffer;
        source.connect(stemGain);
        if (clip.startBeatOffset < 0) {
          const offsetInClip = -clip.startBeatOffset;
          if (offsetInClip < clip.buffer.duration) {
            source.start(0, offsetInClip);
          }
        } else {
          source.start(clip.startBeatOffset);
        }
      }

      const renderedBuffer = await offlineCtx.startRendering();
      const blob = audioBufferToWav(renderedBuffer, 32);
      const cleanTrackName = track.name.replace(/[^a-zA-Z0-9]/g, '_');
      const filename = `RGODBEAT_${cleanBeatTitle}_STEM_${cleanTrackName}_RAW_DRY_32bit_float_${sampleRate}Hz.wav`;

      stems.push({
        trackId: track.id,
        name: `${track.name} (Raw Dry)`,
        filename,
        blob,
      });
    }

    return stems;
  }


  /**
   * Exports processed vocal stems as float WAV to preserve FX headroom at the recorded rate.
   */
  public async exportProcessedStems(
    vocalTracks: VocalTrack[]
  ): Promise<{ trackId: VocalTrackId; name: string; filename: string; blob: Blob }[]> {
    if (!this.beatData) {
      throw new Error('No hay beat cargado');
    }

    const sampleRate = this.getExportSampleRate(vocalTracks);
    const duration = getRenderDuration(this.beatData.duration, vocalTracks, this.beatData.bpm);
    const cleanBeatTitle = this.beatData.title.replace(/[^a-zA-Z0-9]/g, '_');

    const stems: { trackId: VocalTrackId; name: string; filename: string; blob: Blob }[] = [];

    for (const track of vocalTracks) {
      const clips = getTrackClips(track);

      if (clips.length === 0 || !clips.some((c) => c.buffer)) continue;

      const offlineCtx = new OfflineAudioContext(2, Math.max(1, Math.ceil(sampleRate * duration)), sampleRate);
      const masterGain = offlineCtx.createGain();
      masterGain.gain.setValueAtTime(1.0, 0);
      masterGain.connect(offlineCtx.destination);

      const reverbImpulse = track.fx.reverb.mix > 0
        ? createReverbImpulse(offlineCtx, track.fx.reverb.preset)
        : null;

      const trackNodes = this.createVocalChannelNodes(
        offlineCtx,
        track,
        0,
        masterGain,
        reverbImpulse
      );
      this.applyVocalChannelParameters(
        trackNodes,
        track,
        sampleRate,
        this.beatData.bpm,
        0,
        false,
        track.volume,
        -2.4,
        -1.2
      );

      for (const clip of clips) {
        if (!clip.buffer) continue;
        let playBuffer = clip.buffer;
        if (track.fx.tune?.enabled && track.fx.tune.speed > 0.01) {
          if (clip.tunedBuffer) {
            playBuffer = clip.tunedBuffer;
          } else {
            try {
              playBuffer = await processVocalTune(this.ctx || (offlineCtx as unknown as AudioContext), clip.buffer, track.fx.tune);
            } catch {
              playBuffer = clip.buffer;
            }
          }
        }

        const vSource = offlineCtx.createBufferSource();
        vSource.buffer = playBuffer;
        const startAt = clip.startBeatOffset < 0 ? 0 : clip.startBeatOffset;
        const offsetInClip = clip.startBeatOffset < 0 ? -clip.startBeatOffset : 0;
        const playDur = Math.max(0, playBuffer.duration - offsetInClip);
        if (playDur > 0.02) {
          this.connectVocalClipWithNoiseGate(offlineCtx, vSource, playBuffer, trackNodes.lowCut, startAt, offsetInClip, playDur);
        } else {
          vSource.connect(trackNodes.lowCut);
        }
        if (clip.startBeatOffset < 0) {
          if (offsetInClip < playBuffer.duration) {
            vSource.start(0, offsetInClip);
          }
        } else {
          vSource.start(clip.startBeatOffset);
        }
      }

      const renderedBuffer = await offlineCtx.startRendering();
      const blob = audioBufferToWav(renderedBuffer, 32);
      const cleanTrackName = track.name.replace(/[^a-zA-Z0-9]/g, '_');
      const filename = `RGODBEAT_${cleanBeatTitle}_STEM_${cleanTrackName}_PROCESSED_WET_32bit_float_${sampleRate}Hz.wav`;

      stems.push({
        trackId: track.id,
        name: `${track.name} (Wet FX)`,
        filename,
        blob,
      });
    }

    return stems;
  }


  /**
   * Exports the isolated beat with active FX as float WAV at the project rate.
   */
  public async exportBeatStem(vocalTracks: VocalTrack[] = []): Promise<{ name: string; filename: string; blob: Blob }> {
    if (!this.beatData) {
      throw new Error('No hay beat cargado');
    }

    const sampleRate = this.getExportSampleRate(vocalTracks);
    const duration = this.beatData.duration;
    const offlineCtx = new OfflineAudioContext(2, Math.max(1, Math.ceil(sampleRate * duration)), sampleRate);

    const masterGain = offlineCtx.createGain();
    masterGain.gain.setValueAtTime(1.0, 0);
    masterGain.connect(offlineCtx.destination);

    const beatHighPass = offlineCtx.createBiquadFilter();
    beatHighPass.type = 'highpass';
    beatHighPass.frequency.setValueAtTime(this.beatFX.highPass, 0);

    const beatLowPass = offlineCtx.createBiquadFilter();
    beatLowPass.type = 'lowpass';
    beatLowPass.frequency.setValueAtTime(this.beatFX.lowPass, 0);

    const beatGain = offlineCtx.createGain();
    beatGain.gain.setValueAtTime(this.beatFX.volume, 0);

    beatHighPass.connect(beatLowPass);
    beatLowPass.connect(beatGain);
    beatGain.connect(masterGain);

    const beatSource = offlineCtx.createBufferSource();
    beatSource.buffer = this.getEffectiveBeatBuffer(offlineCtx) || this.beatData.buffer;
    beatSource.connect(beatHighPass);
    beatSource.start(0);

    const renderedBuffer = await offlineCtx.startRendering();
    const blob = audioBufferToWav(renderedBuffer, 32);
    const cleanBeatTitle = this.beatData.title.replace(/[^a-zA-Z0-9]/g, '_');

    return {
      name: 'Beat Instrumental',
      filename: `RGODBEAT_${cleanBeatTitle}_STEM_BEAT_32bit_float_${sampleRate}Hz.wav`,
      blob,
    };
  }

  public async updateTuneForTrack(track: VocalTrack, signal?: AbortSignal): Promise<AudioBuffer | null> {
    if (!this.ctx || !track.fx.tune.enabled || track.fx.tune.speed <= 0.01) return null;
    const clips = getTrackClips(track);
    for (const clip of clips) {
      if (signal?.aborted) return null;
      clip.tunedBuffer = await processVocalTune(this.ctx, clip.buffer, track.fx.tune, signal);
    }
    track.tunedBuffer = clips.at(-1)?.tunedBuffer ?? null;
    return track.tunedBuffer ?? null;
  }

  public getMasterAnalyser(): AnalyserNode | null {
    return this.masterAnalyserNode;
  }

  public setLatencyCompensation(ms: number) {
    this.recordingLatencyCompensation = ms / 1000;
  }

  public setAutoLatencyCompensation(enabled: boolean) {
    this.autoLatencyCompensation = enabled;
  }

  public getHardwareLatencyInfo(): {
    sampleRate: number;
    baseLatencyMs: number;
    outputLatencyMs: number;
    estimatedRoundTripMs: number;
    manualOffsetMs: number;
    effectiveOffsetMs: number;
  } {
    const sampleRate = this.ctx?.sampleRate ?? 48000;
    const baseSec = this.ctx && typeof this.ctx.baseLatency === 'number' && Number.isFinite(this.ctx.baseLatency)
      ? this.ctx.baseLatency
      : 0;
    const outSec = this.ctx && typeof (this.ctx as AudioContext & { outputLatency?: number }).outputLatency === 'number'
      && Number.isFinite((this.ctx as AudioContext & { outputLatency?: number }).outputLatency)
      ? (this.ctx as AudioContext & { outputLatency?: number }).outputLatency!
      : 0;
    const baseLatencyMs = Math.round(baseSec * 1000 * 10) / 10;
    const outputLatencyMs = Math.round(outSec * 1000 * 10) / 10;
    const estimatedRoundTripMs = Math.round((baseSec + outSec) * 1000 * 10) / 10;
    const manualOffsetMs = Math.round(this.recordingLatencyCompensation * 1000);
    const effectiveOffsetMs = Math.round(this.getEffectiveLatencyCompensationSec() * 1000);
    return {
      sampleRate,
      baseLatencyMs,
      outputLatencyMs,
      estimatedRoundTripMs,
      manualOffsetMs,
      effectiveOffsetMs,
    };
  }

  public async setInputDevice(deviceId: string): Promise<void> {
    const normalizedId = deviceId === 'default' ? '' : deviceId;
    if (this.selectedInputDeviceId === normalizedId) return;
    this.selectedInputDeviceId = normalizedId;
    if (this.isRecording) return;
    const wasPreviewing = this.isInputPreviewActive;
    if (this.micStream) {
      this.releaseMicrophone();
    }
    if (wasPreviewing) {
      await this.startInputPreview();
    }
  }

  public getInputDeviceId(): string {
    return this.selectedInputDeviceId;
  }

  private async applyOutputSinkId(deviceId: string): Promise<boolean> {
    if (!this.ctx) return false;
    const ctxWithSink = this.ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
    if (typeof ctxWithSink.setSinkId !== 'function') return false;
    // Chrome requires '' (empty string) for system default; passing 'default' can fail/mute on macOS CoreAudio
    const normalizedId = !deviceId || deviceId === 'default' ? '' : deviceId;
    try {
      await ctxWithSink.setSinkId(normalizedId);
      // Switching CoreAudio output sinks (e.g. Mac speakers -> Universal Audio Apollo) can suspend AudioContext
      if (this.ctx.state !== 'running') {
        await this.ctx.resume().catch(() => { });
      }
      return true;
    } catch (err) {
      console.warn('Could not switch audio output device (setSinkId), falling back to system default:', err);
      if (normalizedId !== '') {
        try {
          await ctxWithSink.setSinkId('');
          if (this.ctx.state !== 'running') {
            await this.ctx.resume().catch(() => { });
          }
        } catch {
          // ignore
        }
      }
      return false;
    }
  }

  public async setOutputDevice(deviceId: string): Promise<boolean> {
    const normalizedId = !deviceId || deviceId === 'default' ? '' : deviceId;
    this.selectedOutputDeviceId = normalizedId;
    if (!this.ctx) return true;
    return this.applyOutputSinkId(normalizedId);
  }

  public setInputChannelMode(mode: InputChannelMode): void {
    if (this.inputChannelMode === mode) return;
    this.inputChannelMode = mode;
    if (!this.isRecording && this.isInputPreviewActive && this.micStream && this.ctx) {
      this.buildMicInputGraph(this.micStream);
    }
  }

  public getInputChannelMode(): InputChannelMode {
    return this.inputChannelMode;
  }

  public setProInterfaceMode(enabled: boolean): void {
    if (this.proInterfaceMode === enabled) return;
    this.proInterfaceMode = enabled;
    this.micInputGainValue = this.getDefaultMicInputGain();
    if (this.ctx && this.micInputGain) {
      this.micInputGain.gain.setTargetAtTime(this.micInputGainValue, this.ctx.currentTime, 0.015);
    }
    if (!this.isRecording && this.isInputPreviewActive && this.micStream && this.ctx) {
      this.buildMicInputGraph(this.micStream);
    }
  }

  public setMasterVolume(volume: number): void {
    if (!this.ctx || !this.masterGainNode) return;
    const clamped = Math.max(0, Math.min(1.25, volume));
    this.masterGainNode.gain.setTargetAtTime(clamped, this.ctx.currentTime, 0.02);
  }

  /**
   * Arms the audio interface input for real-time Peak/RMS metering and optional
   * Direct Monitoring BEFORE recording, so preamp gain can be dialed in cleanly.
   */
  public async startInputPreview(): Promise<boolean> {
    if (this.disposed) return false;
    if (this.isInputPreviewActive && this.micStream?.active && this.micAnalyser) return true;
    try {
      await this.ensureAudioContext({ resume: true });
      const stream = await this.getMicrophoneStream();
      if (this.disposed || !this.ctx) return false;
      this.isInputPreviewActive = true;
      this.buildMicInputGraph(stream);
      return true;
    } catch (error) {
      this.isInputPreviewActive = false;
      if (error instanceof DOMException && error.name === 'AbortError') return false;
      const denied = error instanceof DOMException && error.name === 'NotAllowedError';
      this.callbacks.onError(
        denied
          ? 'Permiso de micrófono denegado. Permite el acceso en los ajustes del navegador.'
          : `No se pudo activar la entrada de audio: ${error instanceof Error ? error.message : String(error)}`
      );
      return false;
    }
  }

  public stopInputPreview(): void {
    this.isInputPreviewActive = false;
    if (!this.isRecording && !this.isFinalizingRecording) {
      this.releaseMicrophone();
    }
  }

  public getIsInputPreviewActive(): boolean {
    return this.isInputPreviewActive || this.isRecording;
  }

  /**
   * Zero-allocation Peak & RMS input level meter for requestAnimationFrame UI loops.
   */
  public getInputMeter(): AudioInputMeter {
    if (!this.micAnalyser) {
      return { peak: 0, rms: 0, peakDb: -100, rmsDb: -100, clipping: false };
    }
    this.micAnalyser.getFloatTimeDomainData(this.micLevelSamples);
    let peak = 0;
    let sumSq = 0;
    const len = this.micLevelSamples.length;
    for (let i = 0; i < len; i++) {
      const sample = this.micLevelSamples[i];
      const abs = Math.abs(sample);
      if (abs > peak) peak = abs;
      sumSq += sample * sample;
    }
    const rms = Math.sqrt(sumSq / len);
    const clipping = peak >= 0.98 || this.micIsClipping;
    return {
      peak,
      rms,
      peakDb: linearToDbfs(peak),
      rmsDb: linearToDbfs(rms),
      clipping,
    };
  }

  /**
   * 1-Click Acoustic Loopback Latency Calibrator:
   * Plays 3 crisp 10ms high-contrast pulses scheduled on ctx.currentTime while
   * recording incoming audio to measure exact round-trip latency (ideal for
   * Bluetooth earbuds, wired headsets, and external audio interfaces).
   */
  public async calibrateRoundTripLatency(): Promise<LatencyCalibrationResult> {
    if (this.isRecording || this.isPlaying || this.isCalibratingLatency || this.disposed) {
      return { ok: false, measuredRoundTripMs: 0, recommendedOffsetMs: 0, pulsesDetected: 0, reason: 'busy' };
    }
    this.isCalibratingLatency = true;
    const wasPreviewing = this.isInputPreviewActive;
    let tempSource: MediaStreamAudioSourceNode | null = null;
    let tempSplitter: ChannelSplitterNode | null = null;
    let tempWorklet: AudioWorkletNode | null = null;
    let tempScript: ScriptProcessorNode | null = null;
    let tempSilent: GainNode | null = null;

    try {
      const ctx = await this.ensureAudioContext({ resume: true });
      const stream = await this.getMicrophoneStream();
      if (this.disposed) {
        return { ok: false, measuredRoundTripMs: 0, recommendedOffsetMs: 0, pulsesDetected: 0, reason: 'unavailable' };
      }

      const sr = ctx.sampleRate;
      const chunks: Array<{ frame: number; samples: Float32Array }> = [];

      tempSource = ctx.createMediaStreamSource(stream);
      tempSplitter = ctx.createChannelSplitter(2);
      tempSource.connect(tempSplitter);
      const sourceCh = this.inputChannelMode === 'ch2' ? 1 : 0;

      tempSilent = ctx.createGain();
      tempSilent.gain.value = 0;
      tempSilent.connect(ctx.destination);

      let captureReady = false;
      if (ctx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
        try {
          this.recorderModule ??= ctx.audioWorklet.addModule(this.pcmRecorderWorkletUrl);
          await this.recorderModule;
          tempWorklet = new AudioWorkletNode(ctx, 'rgodbeat-pcm-recorder', {
            channelCount: 1,
            channelCountMode: 'explicit',
            numberOfInputs: 1,
            numberOfOutputs: 1,
            outputChannelCount: [1],
            processorOptions: { channels: 1 },
          });
          tempWorklet.port.onmessage = ({ data }) => {
            if (data.type === 'chunk' && data.samples) {
              chunks.push({ frame: data.frame, samples: data.samples });
            }
          };
          tempSplitter.connect(tempWorklet, sourceCh, 0);
          tempWorklet.connect(tempSilent);
          captureReady = true;
        } catch {
          tempWorklet = null;
        }
      }

      if (!captureReady) {
        tempScript = ctx.createScriptProcessor(1024, 1, 1);
        tempScript.onaudioprocess = (ev) => {
          const input = ev.inputBuffer.getChannelData(0);
          const frame = Math.round((ev.playbackTime - input.length / sr) * sr);
          chunks.push({ frame, samples: input.slice() });
        };
        tempSplitter.connect(tempScript, sourceCh, 0);
        tempScript.connect(tempSilent);
      }

      const startTime = ctx.currentTime + 0.14;
      const startFrame = Math.floor(ctx.currentTime * sr);
      tempWorklet?.port.postMessage({ type: 'start', startFrame });

      // Schedule 3 short 10ms high-contrast pulses spaced 420ms apart
      const pulseTimes = [startTime + 0.15, startTime + 0.57, startTime + 0.99];
      for (const pTime of pulseTimes) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(2200, pTime);
        osc.frequency.exponentialRampToValueAtTime(1100, pTime + 0.01);
        gain.gain.setValueAtTime(0.0001, pTime);
        gain.gain.linearRampToValueAtTime(0.85, pTime + 0.0015);
        gain.gain.exponentialRampToValueAtTime(0.0001, pTime + 0.012);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(pTime);
        osc.stop(pTime + 0.015);
      }

      // Wait until 360ms after final pulse
      const totalWaitMs = Math.ceil((pulseTimes[pulseTimes.length - 1] + 0.36 - ctx.currentTime) * 1000);
      await new Promise((resolve) => setTimeout(resolve, Math.max(200, totalWaitMs)));

      if (tempWorklet) {
        await new Promise<void>((resolve) => {
          const done = setTimeout(resolve, 250);
          const prevHandler = tempWorklet!.port.onmessage;
          tempWorklet!.port.onmessage = (ev) => {
            prevHandler?.call(tempWorklet!.port, ev);
            if (ev.data?.type === 'ack') {
              clearTimeout(done);
              resolve();
            }
          };
          tempWorklet!.port.postMessage({ type: 'stop', id: 999999 });
        });
      }

      if (!chunks.length) {
        return { ok: false, measuredRoundTripMs: 0, recommendedOffsetMs: 0, pulsesDetected: 0, reason: 'no_signal' };
      }

      // Stitch into contiguous timeline starting at minFrame
      const minFrame = chunks[0].frame;
      const maxFrame = chunks.reduce((m, c) => Math.max(m, c.frame + c.samples.length), minFrame);
      const totalSamples = maxFrame - minFrame;
      if (totalSamples <= 0 || totalSamples > sr * 6) {
        return { ok: false, measuredRoundTripMs: 0, recommendedOffsetMs: 0, pulsesDetected: 0, reason: 'no_signal' };
      }
      const timeline = new Float32Array(totalSamples);
      for (const c of chunks) {
        const idx = c.frame - minFrame;
        if (idx >= 0 && idx + c.samples.length <= timeline.length) {
          timeline.set(c.samples, idx);
        }
      }

      // Measure ambient noise floor before first pulse
      const firstPulseIdx = Math.round(pulseTimes[0] * sr) - minFrame;
      const baselineStart = Math.max(0, firstPulseIdx - Math.round(0.12 * sr));
      const baselineEnd = Math.max(baselineStart + 1, firstPulseIdx - Math.round(0.01 * sr));
      let noisePeak = 0;
      for (let i = baselineStart; i < Math.min(timeline.length, baselineEnd); i++) {
        const a = Math.abs(timeline[i]);
        if (a > noisePeak) noisePeak = a;
      }
      const threshold = Math.max(0.025, noisePeak * 4.0);

      // Measure round-trip delay for each of the 3 pulses
      const measuredMsList: number[] = [];
      for (const pTime of pulseTimes) {
        const pIdx = Math.round(pTime * sr) - minFrame;
        const winStart = Math.max(0, pIdx + Math.round(0.005 * sr));
        const winEnd = Math.min(timeline.length, pIdx + Math.round(0.35 * sr));
        let maxVal = 0;
        let maxIdx = -1;
        for (let i = winStart; i < winEnd; i++) {
          const a = Math.abs(timeline[i]);
          if (a > maxVal) {
            maxVal = a;
            maxIdx = i;
          }
        }
        if (maxIdx >= 0 && maxVal >= threshold) {
          // Walk back slightly to find onset edge (35% of peak) for sharper transient accuracy
          const onsetLevel = maxVal * 0.35;
          let onsetIdx = maxIdx;
          const lookbackLimit = Math.max(winStart, maxIdx - Math.round(0.015 * sr));
          for (let i = maxIdx; i >= lookbackLimit; i--) {
            if (Math.abs(timeline[i]) >= onsetLevel) onsetIdx = i;
          }
          const delayMs = ((onsetIdx - pIdx) / sr) * 1000;
          if (delayMs >= 4 && delayMs <= 340) {
            measuredMsList.push(delayMs);
          }
        }
      }

      if (measuredMsList.length === 0) {
        return { ok: false, measuredRoundTripMs: 0, recommendedOffsetMs: 0, pulsesDetected: 0, reason: 'no_signal' };
      }

      measuredMsList.sort((a, b) => a - b);
      const medianMs = measuredMsList[Math.floor(measuredMsList.length / 2)];
      const roundedMs = Math.round(medianMs);
      const recommendedOffsetMs = Math.max(-250, Math.min(50, -roundedMs));
      return {
        ok: true,
        measuredRoundTripMs: roundedMs,
        recommendedOffsetMs,
        pulsesDetected: measuredMsList.length,
      };
    } catch (error) {
      const denied = error instanceof DOMException && error.name === 'NotAllowedError';
      return {
        ok: false,
        measuredRoundTripMs: 0,
        recommendedOffsetMs: 0,
        pulsesDetected: 0,
        reason: denied ? 'permission_denied' : 'unavailable',
      };
    } finally {
      for (const node of [tempSource, tempSplitter, tempWorklet, tempScript, tempSilent]) {
        try { node?.disconnect(); } catch { /* ignore */ }
      }
      this.isCalibratingLatency = false;
      if (!wasPreviewing && !this.isRecording) {
        this.releaseMicrophone();
      }
    }
  }

  /**
   * Renders a lightweight, high-speech-intelligibility mono WAV buffer
   * containing all active vocal takes combined (isolated from the beat),
   * trimmed to the active singing bounds to eliminate silence and prevent
   * Vercel 4.5MB serverless payload limit rejections.
   * Perfectly optimized for Google Gemini AI speech-to-text lyric transcription.
   */
  public async exportVocalTranscriptionStem(vocalTracks: VocalTrack[]): Promise<{ blob: Blob; startOffsetSec: number } | null> {
    if (!this.beatData) return null;
    const activeTracks = vocalTracks.filter((t) => !t.isMuted && (t.buffer || (t.clips && t.clips.length > 0)));
    if (activeTracks.length === 0) return null;

    // 1. Gather all active clips across tracks
    const allClips: { clip: VocalClip; track: VocalTrack }[] = [];
    for (const track of activeTracks) {
      for (const clip of getTrackClips(track)) {
        if (clip.buffer) allClips.push({ clip, track });
      }
    }
    if (allClips.length === 0) return null;

    // 2. Compute bounding timeline range where vocals actually occur
    let minStart = Infinity;
    let maxEnd = 0;
    for (const { clip } of allClips) {
      const start = Math.max(0, clip.startBeatOffset);
      const dur = clip.duration || clip.buffer!.duration;
      const end = start + dur;
      if (start < minStart) minStart = start;
      if (end > maxEnd) maxEnd = end;
    }
    if (!isFinite(minStart) || maxEnd <= minStart) return null;

    // Start 0.25s before first phrase to preserve attack transient, and end 0.5s after
    const startOffsetSec = Math.max(0, minStart - 0.25);
    const renderDuration = Math.max(0.5, maxEnd - startOffsetSec + 0.5);

    // Keep payload well under Vercel serverless 4.5 MB body limit:
    // <= 100s -> 16 kHz mono 16-bit (~3.2 MB max)
    // <= 160s -> 12 kHz mono 16-bit (~3.8 MB max)
    // > 160s  -> 8 kHz mono 16-bit  (~2.8 MB max for a full 3min take)
    let sampleRate = 16000;
    if (renderDuration > 160) {
      sampleRate = 8000;
    } else if (renderDuration > 100) {
      sampleRate = 12000;
    }

    const length = Math.max(1, Math.ceil(sampleRate * renderDuration));
    const offlineCtx = new OfflineAudioContext(1, length, sampleRate);
    const mixGain = offlineCtx.createGain();
    mixGain.gain.setValueAtTime(1.0, 0);
    mixGain.connect(offlineCtx.destination);

    let hasAnyClip = false;
    for (const { clip } of allClips) {
      if (!clip.buffer) continue;
      const source = offlineCtx.createBufferSource();
      source.buffer = clip.buffer;
      source.connect(mixGain);
      const relativeStart = clip.startBeatOffset - startOffsetSec;
      if (relativeStart < 0) {
        const offsetInClip = -relativeStart;
        if (offsetInClip < clip.buffer.duration) {
          source.start(0, offsetInClip);
          hasAnyClip = true;
        }
      } else {
        source.start(relativeStart);
        hasAnyClip = true;
      }
    }

    if (!hasAnyClip) return null;
    const rendered = await offlineCtx.startRendering();
    const blob = audioBufferToWav(rendered, 16);
    return { blob, startOffsetSec };
  }
}
