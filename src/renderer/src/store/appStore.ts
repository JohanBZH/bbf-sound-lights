import { create } from 'zustand'
import { ALL_PAD_IDS, type PadId } from '../../../shared/types/padId'
import type { Channel, EqBand } from '../../../shared/types/midiEvents'
import type { PlaybackMode } from '../../../shared/types/playbackMode'
import type { PresetPadEntry } from '../../../shared/types/preset'
import { DECK_MODES, type DeckMode } from '../../../shared/types/deckMode'
import { trackName } from '../lib/trackName'
import { createSoundcheckSlice, type SoundcheckSlice } from './soundcheckSlice'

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

export interface PlaylistQueueTrack {
  filePath: string
  // Scoped to this (playlist, track) pairing, not global to the file -- the same file can
  // carry a different note in a different playlist. Persisted by writing the whole playlist
  // back to disk (see Notes.tsx), so it only survives if `loadedPlaylistName` is set below.
  note?: string
}

export interface PlaylistQueueState {
  tracks: PlaylistQueueTrack[]
  // "focus" is which track fast-forward/rewind and row-clicks move -- independent of which
  // track is actually loaded/playing in the audio element. A press of the single Play/Stop
  // control always acts on the FOCUSED track; the PLAYING track keeps playing regardless of
  // where focus wanders in the meantime (confirmed via user-provided walkthrough scenarios).
  focusIndex: number | null
  playingIndex: number | null
  playing: boolean
  repeatMode: 'off' | 'queue' | 'track'
  // The saved playlist this queue was last loaded from (via PlaylistLibrary's Load button),
  // or null for an ad hoc queue (built via drag-and-drop or the add-track button). Notes.tsx
  // uses this to know which file to silently write back to when a note is edited.
  loadedPlaylistName: string | null
}

const initialQueue: PlaylistQueueState = {
  tracks: [],
  focusIndex: null,
  playingIndex: null,
  playing: false,
  repeatMode: 'off',
  loadedPlaylistName: null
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

export interface AppState extends SoundcheckSlice {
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

  deck1Mode: DeckMode
  deck2Mode: DeckMode
  setDeckMode: (deck: 1 | 2, mode: DeckMode) => void
  cycleDeckMode: (deck: 1 | 2) => void
  turnDeckModeWheel: (deck: 1 | 2, direction: 1 | -1) => void

  queue1: PlaylistQueueState
  queue2: PlaylistQueueState
  loadQueueTracks: (
    channel: Channel,
    tracks: PlaylistQueueTrack[],
    loadedPlaylistName?: string
  ) => void
  addQueueTrack: (channel: Channel, filePath: string) => void
  removeQueueTrack: (channel: Channel, index: number) => void
  sortQueueTracksByName: (channel: Channel, direction: 'asc' | 'desc') => void
  setQueueFocus: (channel: Channel, index: number | null) => void
  moveQueueFocus: (channel: Channel, delta: number) => void
  focusFirstQueueTrack: (channel: Channel) => void
  togglePlayStop: (channel: Channel) => void
  queueTrackEnded: (channel: Channel) => void
  playQueueTrackAt: (channel: Channel, index: number) => void
  skipQueueTrack: (channel: Channel, direction: 1 | -1) => void
  reorderQueueTrack: (channel: Channel, fromIndex: number, toIndex: number) => void
  cycleRepeatMode: (channel: Channel) => void
  setTrackNote: (channel: Channel, index: number, note: string) => void

  // Which deck's queue had its focusIndex changed most recently -- lets the single, shared
  // Notes block (in the sidebar) show the right deck's focused-track note even though both
  // decks' queues can have a non-null focusIndex at the same time.
  lastFocusedChannel: Channel | null

  trackDurations: Record<string, number>
  trackPositions: Record<string, number>
  setTrackPosition: (filePath: string, seconds: number) => void
  setTrackDuration: (filePath: string, seconds: number) => void
  setTrackDurations: (durations: Record<string, number>) => void

  // Bumped whenever a playlist is saved/renamed/deleted, so PlaylistLibrary (which lists
  // saved playlists) knows to re-fetch even though the write happens in a sibling
  // component (PlaylistPanel's Save dialog) it has no other reference to.
  playlistLibraryVersion: number
  refreshPlaylistLibrary: () => void

  // Same pattern as playlistLibraryVersion above, but for presets: the Save button lives in
  // the top bar (next to ConnectionStatus) while the preset list/combobox lives in
  // PresetManager -- this is how the sibling refetches after a save.
  presetLibraryVersion: number
  refreshPresetLibrary: () => void

  mixer: MixerState
  setChannelVolume: (channel: Channel, value: number) => void
  setEq: (channel: Channel, band: EqBand, value: number) => void
  setCrossfader: (value: number) => void
}

const channelKey = (channel: Channel): 'channel1' | 'channel2' =>
  channel === 1 ? 'channel1' : 'channel2'

const queueKey = (channel: Channel): 'queue1' | 'queue2' => (channel === 1 ? 'queue1' : 'queue2')

const eqBandKey = (band: EqBand): 'eqHigh' | 'eqMid' | 'eqLow' =>
  band === 'high' ? 'eqHigh' : band === 'mid' ? 'eqMid' : 'eqLow'

export const useAppStore = create<AppState>()((set) => ({
  ...createSoundcheckSlice(set),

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

  deck1Mode: 'sampler',
  deck2Mode: 'sampler',
  setDeckMode: (deck, mode) => set(() => (deck === 1 ? { deck1Mode: mode } : { deck2Mode: mode })),
  // Deck 1's Vinyl hardware button cycles to the next mode rather than jumping to a specific
  // one -- it's a plain momentary press with no distinct byte per mode (confirmed empirically
  // 2026-07-05; see controllerProfile.ts). Deck 2 has no working equivalent button (see
  // turnDeckModeWheel below for its real hardware mode-switch control).
  cycleDeckMode: (deck) =>
    set((state) => {
      const current = deck === 1 ? state.deck1Mode : state.deck2Mode
      const nextIndex = (DECK_MODES.indexOf(current) + 1) % DECK_MODES.length
      const next = DECK_MODES[nextIndex]
      return deck === 1 ? { deck1Mode: next } : { deck2Mode: next }
    }),
  // The mode wheel (a relative encoder, one per deck) -- deck 2's real, working hardware
  // mode-switch control, since its Mode button sends nothing at all. Cycles through
  // DECK_MODES (same order as the UI tabs and Vinyl), wrapping in either direction.
  turnDeckModeWheel: (deck, direction) =>
    set((state) => {
      const current = deck === 1 ? state.deck1Mode : state.deck2Mode
      const nextIndex =
        (DECK_MODES.indexOf(current) + direction + DECK_MODES.length) % DECK_MODES.length
      const next = DECK_MODES[nextIndex]
      return deck === 1 ? { deck1Mode: next } : { deck2Mode: next }
    }),

  queue1: { ...initialQueue },
  queue2: { ...initialQueue },
  loadQueueTracks: (channel, tracks, loadedPlaylistName) =>
    set((state) => ({
      [queueKey(channel)]: {
        tracks,
        focusIndex: null,
        playingIndex: null,
        playing: false,
        // repeatMode is a deck-level playback preference, not tied to a specific playlist --
        // loading a new one shouldn't silently turn off a repeat setting the user had on.
        repeatMode: state[queueKey(channel)].repeatMode,
        loadedPlaylistName: loadedPlaylistName ?? null
      }
    })),
  addQueueTrack: (channel, filePath) =>
    set((state) => {
      const queue = state[queueKey(channel)]
      return { [queueKey(channel)]: { ...queue, tracks: [...queue.tracks, { filePath }] } }
    }),
  removeQueueTrack: (channel, index) =>
    set((state) => {
      const queue = state[queueKey(channel)]
      const tracks = queue.tracks.filter((_, i) => i !== index)

      const adjust = (i: number | null): number | null => {
        if (i === index) return null
        if (i !== null && index < i) return i - 1
        return i
      }
      const focusIndex = adjust(queue.focusIndex)
      const playingIndex = adjust(queue.playingIndex)
      const playing = playingIndex === null ? false : queue.playing

      return { [queueKey(channel)]: { ...queue, tracks, focusIndex, playingIndex, playing } }
    }),
  // Re-orders the actual queue (not just how it's displayed) -- unlike SampleLibrary's
  // display-only sort, track order here IS the playback order (next/previous, autoplay),
  // so a view-only sort would desync from focus/playingIndex. Both indices are remapped to
  // keep following the same track object after the reorder.
  sortQueueTracksByName: (channel, direction) =>
    set((state) => {
      const queue = state[queueKey(channel)]
      const focusedTrack = queue.focusIndex !== null ? queue.tracks[queue.focusIndex] : null
      const playingTrack = queue.playingIndex !== null ? queue.tracks[queue.playingIndex] : null

      const tracks = [...queue.tracks].sort((a, b) => {
        const comparison = trackName(a.filePath).localeCompare(trackName(b.filePath))
        return direction === 'asc' ? comparison : -comparison
      })

      const focusIndex = focusedTrack ? tracks.indexOf(focusedTrack) : null
      const playingIndex = playingTrack ? tracks.indexOf(playingTrack) : null

      return { [queueKey(channel)]: { ...queue, tracks, focusIndex, playingIndex } }
    }),
  setQueueFocus: (channel, index) =>
    set((state) => ({
      [queueKey(channel)]: { ...state[queueKey(channel)], focusIndex: index },
      lastFocusedChannel: channel
    })),
  moveQueueFocus: (channel, delta) =>
    set((state) => {
      const queue = state[queueKey(channel)]
      if (queue.tracks.length === 0) return {}
      const base = queue.focusIndex ?? 0
      const clamped = Math.min(Math.max(base + delta, 0), queue.tracks.length - 1)
      return { [queueKey(channel)]: { ...queue, focusIndex: clamped }, lastFocusedChannel: channel }
    }),
  // A freshly loaded playlist has no focus (loadQueueTracks resets it to null), so Play has
  // nothing to act on until something is focused -- this gives the hardware "load" button (and
  // any future on-screen equivalent) a direct way to focus the first track.
  focusFirstQueueTrack: (channel) =>
    set((state) => {
      const queue = state[queueKey(channel)]
      if (queue.tracks.length === 0) return {}
      return { [queueKey(channel)]: { ...queue, focusIndex: 0 } }
    }),
  // The single Play/Stop control (software or, later, hardware) always acts on whichever
  // track currently has FOCUS: toggling play/pause if that's already the playing track
  // (position preserved by trackPlayer's native HTMLAudioElement pause, not reset), or
  // switching playback to the focused track (starting fresh) if a different track was
  // playing or nothing was.
  togglePlayStop: (channel) =>
    set((state) => {
      const queue = state[queueKey(channel)]
      if (queue.focusIndex === null) return {}

      if (queue.playingIndex === queue.focusIndex) {
        return { [queueKey(channel)]: { ...queue, playing: !queue.playing } }
      }
      return { [queueKey(channel)]: { ...queue, playingIndex: queue.focusIndex, playing: true } }
    }),
  // Note: repeatMode === 'track' never reaches this action -- trackPlayer.ts's onended
  // handler intercepts that case and restarts the same track directly (see its comment),
  // since queueTrackEnded advancing playingIndex wouldn't trigger a reload for an unchanged
  // index. This action only ever sees 'off' or 'queue'.
  queueTrackEnded: (channel) =>
    set((state) => {
      const queue = state[queueKey(channel)]
      const rawNextIndex = queue.playingIndex !== null ? queue.playingIndex + 1 : null
      const hasNext = rawNextIndex !== null && rawNextIndex < queue.tracks.length
      const wraps = !hasNext && queue.repeatMode === 'queue' && queue.tracks.length > 0
      const playingIndex = hasNext ? rawNextIndex : wraps ? 0 : queue.playingIndex
      // Focus follows playback automatically only if it was already tracking it (the
      // common "just let the playlist play through" case) -- if focus had already been
      // moved elsewhere (fast-forward/rewind), it stays put per the user-confirmed model.
      const focusIndex = queue.focusIndex === queue.playingIndex ? playingIndex : queue.focusIndex
      return {
        [queueKey(channel)]: {
          ...queue,
          playingIndex,
          focusIndex,
          playing: hasNext || wraps
        }
      }
    }),
  playQueueTrackAt: (channel, index) =>
    set((state) => {
      const queue = state[queueKey(channel)]
      if (index < 0 || index >= queue.tracks.length) return {}
      return {
        [queueKey(channel)]: { ...queue, focusIndex: index, playingIndex: index, playing: true },
        lastFocusedChannel: channel
      }
    }),
  skipQueueTrack: (channel, direction) =>
    set((state) => {
      const queue = state[queueKey(channel)]
      if (queue.tracks.length === 0) return {}
      const base = queue.playingIndex ?? queue.focusIndex ?? 0
      const next = base + direction
      if (next < 0 || next >= queue.tracks.length) return {}
      return {
        [queueKey(channel)]: { ...queue, focusIndex: next, playingIndex: next, playing: true },
        lastFocusedChannel: channel
      }
    }),
  // Mirrors sortQueueTracksByName's remap approach: capture the focused/playing track
  // objects before mutating the array, then recompute both indices via indexOf so they keep
  // following the same track through the reorder (including when the moved track IS the
  // focused/playing one).
  reorderQueueTrack: (channel, fromIndex, toIndex) =>
    set((state) => {
      const queue = state[queueKey(channel)]
      if (
        fromIndex < 0 ||
        fromIndex >= queue.tracks.length ||
        toIndex < 0 ||
        toIndex >= queue.tracks.length ||
        fromIndex === toIndex
      ) {
        return {}
      }
      const focusedTrack = queue.focusIndex !== null ? queue.tracks[queue.focusIndex] : null
      const playingTrack = queue.playingIndex !== null ? queue.tracks[queue.playingIndex] : null

      const tracks = [...queue.tracks]
      const [moved] = tracks.splice(fromIndex, 1)
      tracks.splice(toIndex, 0, moved)

      const focusIndex = focusedTrack ? tracks.indexOf(focusedTrack) : null
      const playingIndex = playingTrack ? tracks.indexOf(playingTrack) : null

      return { [queueKey(channel)]: { ...queue, tracks, focusIndex, playingIndex } }
    }),
  cycleRepeatMode: (channel) =>
    set((state) => {
      const queue = state[queueKey(channel)]
      const next =
        queue.repeatMode === 'off' ? 'queue' : queue.repeatMode === 'queue' ? 'track' : 'off'
      return { [queueKey(channel)]: { ...queue, repeatMode: next } }
    }),
  setTrackNote: (channel, index, note) =>
    set((state) => {
      const queue = state[queueKey(channel)]
      if (index < 0 || index >= queue.tracks.length) return {}
      const tracks = queue.tracks.map((track, i) => (i === index ? { ...track, note } : track))
      return { [queueKey(channel)]: { ...queue, tracks } }
    }),

  lastFocusedChannel: null,

  trackDurations: {},
  setTrackDuration: (filePath, seconds) =>
    set((state) => ({ trackDurations: { ...state.trackDurations, [filePath]: seconds } })),
  setTrackDurations: (durations) =>
    set((state) => ({ trackDurations: { ...state.trackDurations, ...durations } })),
  trackPositions: {},
  setTrackPosition: (filePath, seconds) =>
    set((state) => ({ trackPositions: { ...state.trackPositions, [filePath]: seconds } })),

  playlistLibraryVersion: 0,
  refreshPlaylistLibrary: () =>
    set((state) => ({ playlistLibraryVersion: state.playlistLibraryVersion + 1 })),

  presetLibraryVersion: 0,
  refreshPresetLibrary: () =>
    set((state) => ({ presetLibraryVersion: state.presetLibraryVersion + 1 })),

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
