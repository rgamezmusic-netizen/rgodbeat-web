/**
 * Hardware Audio I/O & Interface Management for RGodBeat Studio.
 * Supports USB/Thunderbolt audio interfaces (Universal Audio Apollo Twin X,
 * Focusrite Scarlett, Behringer, Audient, etc.) as well as built-in mics.
 */

export type InputChannelMode = 'ch1' | 'ch2' | 'stereo';

export interface AudioDeviceInfo {
  deviceId: string;
  label: string;
  kind: 'audioinput' | 'audiooutput';
  groupId: string;
}

export interface AudioHardwareConfig {
  inputDeviceId: string; // '' = system default
  outputDeviceId: string; // '' = system default
  channelMode: InputChannelMode;
  proInterfaceMode: boolean; // Unity gain (0 dB), bypasses mobile auto-gain/soft-clipping
  latencyOffsetMs: number; // Fine manual alignment offset (-200 to +100 ms), null/auto handled separately
  autoLatencyCompensation: boolean;
  manualDeviceSelection: boolean; // false = auto-pick external interface on entry/plug-in
}

export interface AudioInputMeter {
  peak: number; // 0..1+
  rms: number; // 0..1
  peakDb: number; // -60..0+
  rmsDb: number; // -60..0
  clipping: boolean;
}

export type AudioInterruptionReason = 'call_or_os' | 'device_disconnected' | 'bluetooth_change' | null;

export interface AudioHealthStatus {
  state: 'idle' | 'running' | 'suspended' | 'interrupted';
  sampleRate: number;
  interruptionReason: AudioInterruptionReason;
}

export interface LatencyCalibrationResult {
  ok: boolean;
  measuredRoundTripMs: number;
  recommendedOffsetMs: number;
  pulsesDetected: number;
  reason?: 'no_signal' | 'permission_denied' | 'busy' | 'unavailable';
}

const STORAGE_KEY = 'rgodbeat_studio_audio_hw_v1';

export const DEFAULT_AUDIO_HARDWARE_CONFIG: AudioHardwareConfig = {
  inputDeviceId: '',
  outputDeviceId: '',
  channelMode: 'ch1',
  proInterfaceMode: false,
  latencyOffsetMs: -25,
  autoLatencyCompensation: true,
  manualDeviceSelection: false,
};

export function loadAudioHardwareConfig(): AudioHardwareConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_AUDIO_HARDWARE_CONFIG };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AUDIO_HARDWARE_CONFIG };
    const parsed = JSON.parse(raw) as Partial<AudioHardwareConfig>;
    const channelMode: InputChannelMode =
      parsed.channelMode === 'ch2' || parsed.channelMode === 'stereo' ? parsed.channelMode : 'ch1';
    const latencyOffsetMs =
      typeof parsed.latencyOffsetMs === 'number' && Number.isFinite(parsed.latencyOffsetMs)
        ? Math.max(-250, Math.min(150, Math.round(parsed.latencyOffsetMs)))
        : DEFAULT_AUDIO_HARDWARE_CONFIG.latencyOffsetMs;
    return {
      inputDeviceId: typeof parsed.inputDeviceId === 'string' ? parsed.inputDeviceId : '',
      outputDeviceId: typeof parsed.outputDeviceId === 'string' ? parsed.outputDeviceId : '',
      channelMode,
      proInterfaceMode: Boolean(parsed.proInterfaceMode),
      latencyOffsetMs,
      autoLatencyCompensation:
        typeof parsed.autoLatencyCompensation === 'boolean'
          ? parsed.autoLatencyCompensation
          : true,
      manualDeviceSelection: Boolean(parsed.manualDeviceSelection),
    };
  } catch {
    return { ...DEFAULT_AUDIO_HARDWARE_CONFIG };
  }
}

export function saveAudioHardwareConfig(config: AudioHardwareConfig): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    return true;
  } catch {
    return false;
  }
}

export function isLikelyBluetoothLabel(label: string): boolean {
  const lower = label.toLowerCase();
  return (
    lower.includes('bluetooth') ||
    lower.includes('airpods') ||
    lower.includes('beats ') ||
    lower.includes('powerbeats') ||
    lower.includes('galaxy buds') ||
    lower.includes('pixel buds') ||
    lower.includes('freebuds') ||
    lower.includes('wh-1000') ||
    lower.includes('wf-1000') ||
    lower.includes('bose') ||
    lower.includes('jbl') ||
    lower.includes('hands-free') ||
    lower.includes('wireless')
  );
}

export function isLikelyExternalInterfaceLabel(label: string): boolean {
  const lower = label.toLowerCase();
  return (
    lower.includes('apollo') ||
    lower.includes('universal audio') ||
    lower.includes('uad') ||
    lower.includes('scarlett') ||
    lower.includes('focusrite') ||
    lower.includes('behringer') ||
    lower.includes('umc') ||
    lower.includes('audient') ||
    lower.includes('motu') ||
    lower.includes('presonus') ||
    lower.includes('steinberg') ||
    lower.includes('m-audio') ||
    lower.includes('volt') ||
    lower.includes('ssl') ||
    lower.includes('rme') ||
    lower.includes('antelope') ||
    lower.includes('komplete') ||
    lower.includes('tascam') ||
    lower.includes('zoom') ||
    lower.includes('usb audio') ||
    lower.includes('thunderbolt')
  );
}

export function supportsOutputDeviceSelection(): boolean {
  if (typeof window === 'undefined') return false;
  const AudioCtxClass =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtxClass) return false;
  return typeof (AudioCtxClass.prototype as unknown as { setSinkId?: unknown }).setSinkId === 'function';
}

export async function enumerateAudioDevices(): Promise<{
  inputs: AudioDeviceInfo[];
  outputs: AudioDeviceInfo[];
  hasLabels: boolean;
}> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return { inputs: [], outputs: [], hasLabels: false };
  }
  try {
    const raw = await navigator.mediaDevices.enumerateDevices();
    const inputs: AudioDeviceInfo[] = [];
    const outputs: AudioDeviceInfo[] = [];
    let hasLabels = false;
    let inputIdx = 1;
    let outputIdx = 1;

    for (const dev of raw) {
      if (dev.kind === 'audioinput') {
        if (dev.label) hasLabels = true;
        inputs.push({
          deviceId: dev.deviceId,
          label: dev.label || `Entrada de audio ${inputIdx}`,
          kind: 'audioinput',
          groupId: dev.groupId,
        });
        inputIdx++;
      } else if (dev.kind === 'audiooutput') {
        if (dev.label) hasLabels = true;
        outputs.push({
          deviceId: dev.deviceId,
          label: dev.label || `Salida de audio ${outputIdx}`,
          kind: 'audiooutput',
          groupId: dev.groupId,
        });
        outputIdx++;
      }
    }

    return { inputs, outputs, hasLabels };
  } catch {
    return { inputs: [], outputs: [], hasLabels: false };
  }
}

export function subscribeAudioDeviceChanges(onChange: () => void): () => void {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.addEventListener) {
    return () => {};
  }
  const handler = () => onChange();
  navigator.mediaDevices.addEventListener('devicechange', handler);
  return () => {
    try {
      navigator.mediaDevices.removeEventListener('devicechange', handler);
    } catch {
      // ignore
    }
  };
}

export function findBestExternalInterface(
  inputs: AudioDeviceInfo[],
  outputs: AudioDeviceInfo[]
): { input: AudioDeviceInfo; output: AudioDeviceInfo | null } | null {
  const externalInput = inputs.find(
    (d) => d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications' && isLikelyExternalInterfaceLabel(d.label)
  );
  if (!externalInput) return null;
  const matchingOutput =
    outputs.find(
      (d) =>
        d.deviceId &&
        d.deviceId !== 'default' &&
        d.deviceId !== 'communications' &&
        ((externalInput.groupId && d.groupId === externalInput.groupId) ||
          isLikelyExternalInterfaceLabel(d.label))
    ) || null;
  return { input: externalInput, output: matchingOutput };
}

export function linearToDbfs(linear: number): number {
  if (linear <= 0.00001) return -100;
  return Math.max(-100, 20 * Math.log10(linear));
}
