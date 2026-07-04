import type { PadId } from './padId'
import type { PlaybackMode } from './playbackMode'

export interface PresetPadEntry {
  filePath: string | null
  sampleName: string | null
  playbackMode: PlaybackMode
  gainTrim: number
}

export interface PresetChannelMixerState {
  volume: number
  eqHigh: number
  eqMid: number
  eqLow: number
}

export interface PresetMixerState {
  channel1: PresetChannelMixerState
  channel2: PresetChannelMixerState
  crossfader: number
}

export interface Preset {
  pads: Record<PadId, PresetPadEntry>
  mixer: PresetMixerState
}
