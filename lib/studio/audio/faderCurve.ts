/**
 * Ableton Live–inspired logarithmic dB fader taper.
 *
 * Maps normalized slider position [0..1] <-> decibels [-∞..+6 dB] <-> linear WebAudio gain [0..~2.0].
 * - pos = 0.00  -> -∞ dB  (gain 0.000, true silence)
 * - pos = 0.50  -> -15.9 dB (gain 0.160, natural mid-fader attenuation)
 * - pos = 0.70  -> -6.4 dB  (gain 0.478, half perceived loudness)
 * - pos = 0.85  ->  0.0 dB  (gain 1.000, unity gain detent)
 * - pos = 1.00  -> +6.0 dB  (gain 1.995, headroom boost)
 *
 * Stored track/beat volume values remain linear gain (1.0 = 0 dB) for 100% compatibility
 * with existing saved projects and AudioEngine GainNodes.
 */

export const UNITY_FADER_POS = 0.85;
export const MAX_FADER_DB = 6.0;
export const MIN_FADER_DB = -60.0;
const TAPER_EXPONENT = 0.58;
const SILENCE_POS_THRESHOLD = 0.002;
const SILENCE_GAIN_THRESHOLD = 0.0008;

/** Converts normalized fader position (0..1) to dB (-Infinity or -60..+6). */
export function faderPositionToDb(pos: number): number {
  const clamped = Math.max(0, Math.min(1, pos));
  if (clamped <= SILENCE_POS_THRESHOLD) return -Infinity;
  if (clamped >= UNITY_FADER_POS) {
    return ((clamped - UNITY_FADER_POS) / (1 - UNITY_FADER_POS)) * MAX_FADER_DB;
  }
  const u = clamped / UNITY_FADER_POS;
  return MIN_FADER_DB * (1 - Math.pow(u, TAPER_EXPONENT));
}

/** Converts normalized fader position (0..1) to linear WebAudio gain (0..~1.995). */
export function faderPositionToGain(pos: number): number {
  const db = faderPositionToDb(pos);
  if (!Number.isFinite(db)) return 0;
  // Snap softly to exact unity (0.0 dB) when within ±0.15 dB of the 85% detent
  if (Math.abs(db) < 0.15) return 1.0;
  return Math.pow(10, db / 20);
}

/** Converts linear WebAudio gain (0..~2.0) to normalized fader position (0..1). */
export function gainToFaderPosition(gain: number): number {
  if (!Number.isFinite(gain) || gain <= SILENCE_GAIN_THRESHOLD) return 0;
  const db = Math.max(MIN_FADER_DB, Math.min(MAX_FADER_DB, 20 * Math.log10(gain)));
  if (db >= 0) {
    return UNITY_FADER_POS + (db / MAX_FADER_DB) * (1 - UNITY_FADER_POS);
  }
  const normalized = Math.max(0, 1 - db / MIN_FADER_DB);
  return Math.pow(normalized, 1 / TAPER_EXPONENT) * UNITY_FADER_POS;
}

/** Converts linear gain to dB for UI readouts. */
export function gainToDb(gain: number): number {
  if (!Number.isFinite(gain) || gain <= SILENCE_GAIN_THRESHOLD) return -Infinity;
  return Math.max(MIN_FADER_DB, Math.min(MAX_FADER_DB, 20 * Math.log10(gain)));
}

/** Formats linear gain as an Ableton-style dB readout (e.g. "-∞ dB", "-6.2 dB", "0.0 dB", "+2.5 dB"). */
export function formatGainDb(gain: number): string {
  const db = gainToDb(gain);
  if (!Number.isFinite(db)) return '-∞ dB';
  if (Math.abs(db) < 0.05) return '0.0 dB';
  return `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`;
}
