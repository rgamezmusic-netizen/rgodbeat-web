import { BeatData, MusicalKey, PopularTonalityId, VocalFX, VocalTrack, VocalTrackId } from '../types/audio';

const STORAGE_PREFIX = 'rgodbeat_user_channel_fx_';

/**
 * Persists the user's custom FX settings for a specific channel (Lead 1, Lead 2, etc.)
 * Remembers EQ, Compression, Reverb, Delay, Saturation, AutoTune speed & enabled status,
 * scoped per account so their sweet spot is never lost across project resets or new projects,
 * while leaving musical key/scale independent so it automatically adapts to each beat.
 */
export function saveUserChannelFXTemplate(trackId: VocalTrackId, fx: VocalFX, userEmail?: string | null) {
  if (typeof window === 'undefined') return;
  try {
    const templateToSave = {
      // Explicitly persist null when cleared so an older preset is never resurrected
      presetId: fx.presetId ?? null,
      tune: {
        enabled: Boolean(fx.tune?.enabled),
        speed: fx.tune?.speed ?? 0,
        humanize: fx.tune?.humanize ?? 0.1,
      },
      eq: { ...fx.eq },
      comp: { ...fx.comp },
      deEsser: {
        amount: fx.deEsser?.amount ?? 0,
        frequency: fx.deEsser?.frequency ?? 6500,
      },
      saturation: { ...fx.saturation },
      delay: { ...fx.delay },
      reverb: {
        preset: fx.reverb?.preset ?? 'PLATE',
        mix: fx.reverb?.mix ?? 0,
        lowCutFreq: fx.reverb?.lowCutFreq ?? 280,
        highCutFreq: fx.reverb?.highCutFreq ?? 5500,
      },
    };
    const serialized = JSON.stringify(templateToSave);
    const cleanEmail = userEmail?.trim().toLowerCase();
    // Always mirror to the local channel key so initial mount before auth resolves keeps the exact last move
    localStorage.setItem(`${STORAGE_PREFIX}${trackId}`, serialized);
    if (cleanEmail) {
      localStorage.setItem(`${STORAGE_PREFIX}${cleanEmail}_${trackId}`, serialized);
    }
  } catch (err) {
    console.warn(`Error saving FX template for track ${trackId}:`, err);
  }
}

/**
 * Loads the user's custom FX template for a channel, injecting the active beat's tonality.
 */
export function loadUserChannelFXTemplate(
  trackId: VocalTrackId,
  currentBeat: BeatData | null,
  fallbackFX: VocalFX,
  userEmail?: string | null
): VocalFX {
  if (typeof window === 'undefined') return fallbackFX;
  try {
    const cleanEmail = userEmail?.trim().toLowerCase();
    const raw = (cleanEmail
      ? localStorage.getItem(`${STORAGE_PREFIX}${cleanEmail}_${trackId}`)
      : null) ?? localStorage.getItem(`${STORAGE_PREFIX}${trackId}`);
    if (!raw) return fallbackFX;
    const parsed = JSON.parse(raw);

    // Determine musical key from the current beat (or detected key)
    const rawKey = currentBeat?.detectedKey || currentBeat?.key || 'A';
    const beatKey = (rawKey.replace(/m|maj|min|minor|major/gi, '').trim() || 'A') as MusicalKey;
    const beatScale = (currentBeat?.scale || rawKey).toLowerCase().includes('maj')
      ? 'major'
      : 'minor';
    const tonalityId = fallbackFX.tune?.tonalityId || 'Am_C';

    const resolvedPresetId =
      'presetId' in parsed
        ? (parsed.presetId || undefined)
        : fallbackFX.presetId;

    return {
      presetId: resolvedPresetId,
      tune: {
        enabled: parsed.tune?.enabled ?? fallbackFX.tune?.enabled ?? false,
        speed: parsed.tune?.speed ?? fallbackFX.tune?.speed ?? 0,
        humanize: parsed.tune?.humanize ?? fallbackFX.tune?.humanize ?? 0.1,
        tonalityId,
        rootKey: beatKey,
        scaleMode: beatScale as 'minor' | 'major',
      },
      eq: {
        lowCut: parsed.eq?.lowCut ?? fallbackFX.eq.lowCut,
        lowCutFreq: parsed.eq?.lowCutFreq ?? fallbackFX.eq.lowCutFreq,
        highCut: parsed.eq?.highCut ?? fallbackFX.eq.highCut ?? false,
        highCutFreq: parsed.eq?.highCutFreq ?? fallbackFX.eq.highCutFreq ?? 19000,
        low: parsed.eq?.low ?? fallbackFX.eq.low,
        mid: parsed.eq?.mid ?? fallbackFX.eq.mid,
        high: parsed.eq?.high ?? fallbackFX.eq.high,
      },
      comp: {
        amount: parsed.comp?.amount ?? fallbackFX.comp.amount,
      },
      deEsser: {
        amount: parsed.deEsser?.amount ?? fallbackFX.deEsser?.amount ?? 0,
        frequency: parsed.deEsser?.frequency ?? fallbackFX.deEsser?.frequency ?? 6500,
      },
      saturation: {
        amount: parsed.saturation?.amount ?? fallbackFX.saturation.amount,
      },
      delay: {
        division: parsed.delay?.division ?? fallbackFX.delay.division,
        mix: parsed.delay?.mix ?? fallbackFX.delay.mix,
        feedback: parsed.delay?.feedback ?? fallbackFX.delay.feedback,
      },
      reverb: {
        preset: parsed.reverb?.preset ?? fallbackFX.reverb.preset,
        mix: parsed.reverb?.mix ?? fallbackFX.reverb.mix,
        lowCutFreq: parsed.reverb?.lowCutFreq ?? fallbackFX.reverb.lowCutFreq ?? 280,
        highCutFreq: parsed.reverb?.highCutFreq ?? fallbackFX.reverb.highCutFreq ?? 5500,
      },
    };
  } catch (err) {
    console.warn(`Error loading FX template for track ${trackId}:`, err);
    return fallbackFX;
  }
}

/**
 * Applies saved channel FX templates across all vocal tracks for a new project or startup.
 */
export function applyUserFXTemplatesToTracks(
  tracks: VocalTrack[],
  currentBeat: BeatData | null,
  userEmail?: string | null
): VocalTrack[] {
  return tracks.map((track) => ({
    ...track,
    fx: loadUserChannelFXTemplate(track.id, currentBeat, track.fx, userEmail),
  }));
}

/**
 * Updates only the musical tonality (key/scale) across all vocal tracks without changing
 * other FX (compressor, EQ, reverb, delay, autotune speed/humanize).
 */
export function adaptTracksTonalityToBeat(
  tracks: VocalTrack[],
  currentBeat: BeatData | null
): VocalTrack[] {
  if (!currentBeat) return tracks;
  const rawKey = currentBeat.detectedKey || currentBeat.key || 'A';
  const beatKey = (rawKey.replace(/m|maj|min|minor|major/gi, '').trim() || 'A') as MusicalKey;
  const beatScale = (currentBeat.scale || rawKey).toLowerCase().includes('maj')
    ? 'major'
    : 'minor';

  return tracks.map((track) => {
    if (!track.fx.tune) return track;
    const tonalityId = (track.fx.tune.tonalityId || 'auto_beat') as PopularTonalityId;
    return {
      ...track,
      fx: {
        ...track.fx,
        tune: {
          ...track.fx.tune,
          rootKey: beatKey,
          scaleMode: beatScale as 'minor' | 'major',
          tonalityId,
        },
      },
    };
  });
}
