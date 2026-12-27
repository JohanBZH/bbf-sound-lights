import { ALL_PAD_IDS, type PadId } from './types/padId'
import type { PlaybackMode } from './types/playbackMode'
import type {
  Preset,
  PresetChannelMixerState,
  PresetMixerState,
  PresetPadEntry
} from './types/preset'

// The state of a pad and of the mixer before the user touches anything. The store starts
// from these, and a preset file falls back to them field by field.
export const DEFAULT_PAD_ENTRY: PresetPadEntry = {
  filePath: null,
  sampleName: null,
  playbackMode: 'toggle-play-stop',
  gainTrim: 1
}

export const DEFAULT_CHANNEL_MIXER: PresetChannelMixerState = {
  volume: 1,
  eqHigh: 0.5,
  eqMid: 0.5,
  eqLow: 0.5
}

export const DEFAULT_MIXER: PresetMixerState = {
  channel1: { ...DEFAULT_CHANNEL_MIXER },
  channel2: { ...DEFAULT_CHANNEL_MIXER },
  crossfader: 0.5
}

const PLAYBACK_MODES: PlaybackMode[] = ['one-shot-retrigger', 'toggle-play-stop', 'loop']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A 0..1 control value, or the fallback when the stored value is missing or not a number. */
function unit(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(1, Math.max(0, value))
}

function normalizePad(raw: unknown): PresetPadEntry {
  if (!isRecord(raw)) return { ...DEFAULT_PAD_ENTRY }
  const filePath = typeof raw.filePath === 'string' && raw.filePath !== '' ? raw.filePath : null
  return {
    filePath,
    // A name without a file would show a pad that looks assigned but cannot play.
    sampleName: filePath !== null && typeof raw.sampleName === 'string' ? raw.sampleName : null,
    playbackMode: PLAYBACK_MODES.includes(raw.playbackMode as PlaybackMode)
      ? (raw.playbackMode as PlaybackMode)
      : DEFAULT_PAD_ENTRY.playbackMode,
    gainTrim: unit(raw.gainTrim, DEFAULT_PAD_ENTRY.gainTrim)
  }
}

function normalizeChannel(raw: unknown): PresetChannelMixerState {
  const input = isRecord(raw) ? raw : {}
  return {
    volume: unit(input.volume, DEFAULT_CHANNEL_MIXER.volume),
    eqHigh: unit(input.eqHigh, DEFAULT_CHANNEL_MIXER.eqHigh),
    eqMid: unit(input.eqMid, DEFAULT_CHANNEL_MIXER.eqMid),
    eqLow: unit(input.eqLow, DEFAULT_CHANNEL_MIXER.eqLow)
  }
}

/**
 * Turns whatever was parsed from a preset file into a complete preset: every pad this version
 * of the app knows, and a full mixer. A preset saved before a pad existed, or edited by hand,
 * loads with defaults in the gaps instead of failing. Pad ids the app no longer knows are
 * dropped.
 *
 * Throws when the top level is not an object: that is a damaged file, not an old one.
 */
export function normalizePreset(raw: unknown): Preset {
  if (!isRecord(raw)) {
    throw new Error('not a preset')
  }
  const rawPads = isRecord(raw.pads) ? raw.pads : {}
  const rawMixer = isRecord(raw.mixer) ? raw.mixer : {}
  return {
    pads: Object.fromEntries(
      ALL_PAD_IDS.map((padId) => [padId, normalizePad(rawPads[padId])])
    ) as Record<PadId, PresetPadEntry>,
    mixer: {
      channel1: normalizeChannel(rawMixer.channel1),
      channel2: normalizeChannel(rawMixer.channel2),
      crossfader: unit(rawMixer.crossfader, DEFAULT_MIXER.crossfader)
    }
  }
}
