import { create } from 'zustand'
import { ALL_PAD_IDS, type PadId } from '../../../shared/types/padId'
import type { Channel, EqBand } from '../../../shared/types/midiEvents'
import type { PlaybackMode } from '../../../shared/types/playbackMode'
import type { PresetPadEntry } from '../../../shared/types/preset'

export type MidiConnectionStatus = 'connected' | 'disconnected'

export interface MidiConnectionState {
  status: MidiConnectionStatus
  deviceName: string | null
}

export interface PadState {
  pressed: boolean
  filePath: string | null
  sampleName: string | null
  playbackMode: PlaybackMode
  gainTrim: number
  playing: boolean
}

export interface ChannelMixerState {
  volume: number
  eqHigh: number
  eqMid: number
  eqLow: number
}

export interface MixerState {
  channel1: ChannelMixerState
  channel2: ChannelMixerState
  crossfader: number
}

const initialPads: Record<PadId, PadState> = Object.fromEntries(
  ALL_PAD_IDS.map((padId) => [
    padId,
    {
      pressed: false,
      filePath: null,
      sampleName: null,
      playbackMode: 'toggle-play-stop',
      gainTrim: 1,
      playing: false
    }
  ])
) as Record<PadId, PadState>

const initialChannelMixer: ChannelMixerState = {
  volume: 1,
  eqHigh: 0.5,
  eqMid: 0.5,
  eqLow: 0.5
}

export interface AppState {
  midiConnection: MidiConnectionState
  setMidiConnection: (status: MidiConnectionStatus, deviceName: string | null) => void

  pads: Record<PadId, PadState>
  padPressed: (padId: PadId) => void
  padReleased: (padId: PadId) => void
  assignSample: (padId: PadId, filePath: string, sampleName: string) => void
  renamePad: (padId: PadId, sampleName: string) => void
  setPlaybackMode: (padId: PadId, mode: PlaybackMode) => void
  setGainTrim: (padId: PadId, value: number) => void
  padPlaybackEnded: (padId: PadId) => void
  loadPreset: (pads: Record<PadId, PresetPadEntry>, mixer: MixerState) => void

  mixer: MixerState
  setChannelVolume: (channel: Channel, value: number) => void
  setEq: (channel: Channel, band: EqBand, value: number) => void
  setCrossfader: (value: number) => void
}

const channelKey = (channel: Channel): 'channel1' | 'channel2' =>
  channel === 1 ? 'channel1' : 'channel2'

const eqBandKey = (band: EqBand): 'eqHigh' | 'eqMid' | 'eqLow' =>
  band === 'high' ? 'eqHigh' : band === 'mid' ? 'eqMid' : 'eqLow'

export const useAppStore = create<AppState>()((set) => ({
  midiConnection: { status: 'disconnected', deviceName: null },
  setMidiConnection: (status, deviceName) => set({ midiConnection: { status, deviceName } }),

  pads: initialPads,
  padPressed: (padId) =>
    set((state) => {
      const pad = state.pads[padId]
      const nextPlaying = pad.filePath
        ? pad.playbackMode === 'one-shot-retrigger'
          ? true
          : !pad.playing
        : false
      return {
        pads: { ...state.pads, [padId]: { ...pad, pressed: true, playing: nextPlaying } }
      }
    }),
  padReleased: (padId) =>
    set((state) => ({
      pads: { ...state.pads, [padId]: { ...state.pads[padId], pressed: false } }
    })),
  assignSample: (padId, filePath, sampleName) =>
    set((state) => ({
      pads: { ...state.pads, [padId]: { ...state.pads[padId], filePath, sampleName } }
    })),
  renamePad: (padId, sampleName) =>
    set((state) => ({
      pads: { ...state.pads, [padId]: { ...state.pads[padId], sampleName } }
    })),
  setPlaybackMode: (padId, mode) =>
    set((state) => ({
      pads: { ...state.pads, [padId]: { ...state.pads[padId], playbackMode: mode } }
    })),
  setGainTrim: (padId, value) =>
    set((state) => ({
      pads: { ...state.pads, [padId]: { ...state.pads[padId], gainTrim: value } }
    })),
  padPlaybackEnded: (padId) =>
    set((state) => ({
      pads: { ...state.pads, [padId]: { ...state.pads[padId], playing: false } }
    })),
  loadPreset: (pads, mixer) =>
    set(() => ({
      pads: Object.fromEntries(
        (Object.entries(pads) as [PadId, PresetPadEntry][]).map(([padId, entry]) => [
          padId,
          { ...entry, pressed: false, playing: false }
        ])
      ) as Record<PadId, PadState>,
      mixer
    })),

  mixer: {
    channel1: { ...initialChannelMixer },
    channel2: { ...initialChannelMixer },
    crossfader: 0.5
  },
  setChannelVolume: (channel, value) =>
    set((state) => ({
      mixer: {
        ...state.mixer,
        [channelKey(channel)]: { ...state.mixer[channelKey(channel)], volume: value }
      }
    })),
  setEq: (channel, band, value) =>
    set((state) => ({
      mixer: {
        ...state.mixer,
        [channelKey(channel)]: {
          ...state.mixer[channelKey(channel)],
          [eqBandKey(band)]: value
        }
      }
    })),
  setCrossfader: (value) => set((state) => ({ mixer: { ...state.mixer, crossfader: value } }))
}))
