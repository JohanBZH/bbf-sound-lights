import { create } from 'zustand'
import { ALL_PAD_IDS, type PadId } from '../../../shared/types/padId'
import type { Channel, EqBand } from '../../../shared/types/midiEvents'
import type { PlaybackMode } from '../../../shared/types/playbackMode'
import type { PresetPadEntry } from '../../../shared/types/preset'
import type { PlaylistTrackEntry } from '../../../shared/types/playlist'
import { DECK_MODES, INITIAL_DECK_MODE, type DeckMode } from '../../../shared/types/deckMode'
import { DEFAULT_MIXER, DEFAULT_PAD_ENTRY } from '../../../shared/presetFormat'
import { newId } from '../../../shared/newId'
import { trackName } from '../lib/trackName'
import { createSoundcheckSlice, type SoundcheckSlice } from './soundcheckSlice'
import { createNoticesSlice, type NoticesSlice } from './noticesSlice'
import { createTargetSlice, type TargetSlice } from './targetSlice'
import { createAmbientSlice, type AmbientSlice } from './ambientSlice'
import { createWebVoteSlice, type WebVoteSlice } from './webVoteSlice'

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
  // Identity of this entry, stable for as long as it is in the queue (and, for a saved
  // playlist, stored in its file). Everything that must keep pointing at "this track" while
  // the list is reordered, sorted or shortened uses the id, never the index: the track
  // player (which track is in the audio element), the note auto-save, and the comparison
  // with the saved playlist.
  id: string
  filePath: string
  // Scoped to this (playlist, track) pairing, not global to the file -- the same file can
  // carry a different note in a different playlist. Saved automatically when the queue comes
  // from a saved playlist (see playlist/playlistController.ts).
  note?: string
  // Ticked by hand in Playlist A: played tonight. Saved like the note. Absent: not played.
  played?: boolean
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
  // The saved playlist this queue is bound to (loaded from it, or last saved as it), or null
  // for an ad hoc queue. While bound, a note edit is written to that playlist automatically.
  // Everything else (adding, removing, moving, sorting) is only written by the Save button.
  loadedPlaylistName: string | null
  // Ids of the tracks the saved playlist holds, in the order it holds them, as of the last
  // load or Save. Comparing them with `tracks` tells what the deck has that the file does not
  // (the functions below), and it is the order the sort button can go back to. Only
  // meaningful while `loadedPlaylistName` is set.
  savedTrackIds?: string[]
}

/** True when a bound queue no longer holds exactly the tracks of its saved playlist. */
export function queueTracksDifferFromSaved(queue: PlaylistQueueState): boolean {
  if (queue.loadedPlaylistName === null || queue.savedTrackIds === undefined) return false
  if (queue.savedTrackIds.length !== queue.tracks.length) return true
  const saved = new Set(queue.savedTrackIds)
  return queue.tracks.some((track) => !saved.has(track.id))
}

/**
 * True when a bound queue shows its tracks in another order than the saved playlist holds
 * them: tracks were moved, or the queue was sorted. Only the tracks both have are compared,
 * so a track added or removed does not count as a change of order.
 */
export function queueOrderDiffersFromSaved(queue: PlaylistQueueState): boolean {
  if (queue.loadedPlaylistName === null || queue.savedTrackIds === undefined) return false
  const inQueue = new Set(queue.tracks.map((track) => track.id))
  const inSaved = new Set(queue.savedTrackIds)
  const savedOrder = queue.savedTrackIds.filter((id) => inQueue.has(id))
  const queueOrder = queue.tracks.map((track) => track.id).filter((id) => inSaved.has(id))
  return queueOrder.some((id, index) => id !== savedOrder[index])
}

/** True when the Save button would change the saved playlist: its tracks, or their order. */
export function queueHasUnsavedChanges(queue: PlaylistQueueState): boolean {
  return queueTracksDifferFromSaved(queue) || queueOrderDiffersFromSaved(queue)
}

/** The orders the sort button puts a queue in: by name either way, or as its playlist was saved. */
export type QueueSortOrder = 'asc' | 'desc' | 'saved'

type TrackComparator = (a: PlaylistQueueTrack, b: PlaylistQueueTrack) => number

const compareByName: TrackComparator = (a, b) =>
  trackName(a.filePath).localeCompare(trackName(b.filePath))

/** Each order the sort button knows is one way of comparing two tracks of a queue. */
function comparatorFor(queue: PlaylistQueueState, order: QueueSortOrder): TrackComparator {
  if (order === 'asc') return compareByName
  if (order === 'desc') return (a, b) => compareByName(b, a)
  // A track the playlist does not hold (added since the last save) has no saved place: it
  // goes after the others. Sorting is stable, so several of them keep the order they are in.
  const savedIds = queue.savedTrackIds ?? []
  const savedPlace = new Map(savedIds.map((id, index) => [id, index]))
  const placeOf = (track: PlaylistQueueTrack): number => savedPlace.get(track.id) ?? savedIds.length
  return (a, b) => placeOf(a) - placeOf(b)
}

/** True when the queue is already in that order: sorting it that way would change nothing. */
function isInOrder(queue: PlaylistQueueState, order: QueueSortOrder): boolean {
  const compare = comparatorFor(queue, order)
  return queue.tracks.every(
    (track, index) => index === 0 || compare(queue.tracks[index - 1], track) <= 0
  )
}

/**
 * What the next click on the sort button does. The cycle is ascending, descending, back to
 * the saved order; an ad hoc queue has no saved order, so it only alternates between the two.
 *
 * Worked out from the order the tracks are in, not remembered: whatever rearranged the queue
 * since the last click (a track moved by hand, a playlist loaded, a Save), the button cannot
 * be out of step with what is on screen. It also skips a step that would change nothing, such
 * as going "back" to a saved order the queue is already in.
 */
export function nextQueueSortOrder(queue: PlaylistQueueState): QueueSortOrder {
  const ascending = isInOrder(queue, 'asc')
  const descending = isInOrder(queue, 'desc')
  if (ascending && !descending) return 'desc'
  const hasSavedOrder = queue.loadedPlaylistName !== null && queue.savedTrackIds !== undefined
  if (descending && !ascending && hasSavedOrder && !isInOrder(queue, 'saved')) return 'saved'
  return 'asc'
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
  ALL_PAD_IDS.map((padId) => [padId, { ...DEFAULT_PAD_ENTRY, pressed: false, playing: false }])
) as Record<PadId, PadState>

export interface AppState
  extends SoundcheckSlice, NoticesSlice, TargetSlice, AmbientSlice, WebVoteSlice {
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
  // Replaces a deck's queue. Entries without an id (an ad hoc list) are given one. With
  // `loadedPlaylistName`, the queue is bound to that saved playlist.
  loadQueueTracks: (
    channel: Channel,
    tracks: PlaylistTrackEntry[],
    loadedPlaylistName?: string
  ) => void
  addQueueTrack: (channel: Channel, filePath: string) => void
  // Copies a track of one deck into the other deck's queue, at index `toIndex` or at the end.
  // The copy is a new entry (its own id) that starts with the same note. Like any added
  // track it is not in the receiving deck's saved playlist until Save. The source deck is
  // not touched.
  copyQueueTrack: (from: Channel, trackId: string, to: Channel, toIndex?: number) => void
  removeQueueTrack: (channel: Channel, index: number) => void
  sortQueueTracks: (channel: Channel, order: QueueSortOrder) => void
  setQueueFocus: (channel: Channel, index: number | null) => void
  moveQueueFocus: (channel: Channel, delta: number) => void
  focusFirstQueueTrack: (channel: Channel) => void
  togglePlayStop: (channel: Channel) => void
  queueTrackEnded: (channel: Channel) => void
  // The playing track could not be loaded or decoded. With `advance`, playback moves on to
  // the next track (never wrapping, so a queue of unreadable files stops instead of looping);
  // without it, playback stops on that track. Ignored if that track is no longer the playing
  // one. See trackPlayer.ts for which case uses which.
  queueTrackFailed: (channel: Channel, trackId: string, advance: boolean) => void
  playQueueTrackAt: (channel: Channel, index: number) => void
  skipQueueTrack: (channel: Channel, direction: 1 | -1) => void
  reorderQueueTrack: (channel: Channel, fromIndex: number, toIndex: number) => void
  cycleRepeatMode: (channel: Channel) => void
  // Also updates the same entry in the other deck when both are bound to the same playlist.
  setTrackNote: (channel: Channel, index: number, note: string) => void
  // The "played" marks of a show. Like the note, a mark belongs to the playlist entry: the
  // other deck's copy follows when both are bound to the same playlist.
  setTrackPlayed: (channel: Channel, index: number, played: boolean) => void
  clearPlayedMarks: (channel: Channel) => void

  // Bookkeeping for the saved-playlist binding, called by playlistController once the main
  // process has confirmed the file operation.
  queueSaved: (channel: Channel, name: string) => void
  playlistRenamed: (from: string, to: string) => void
  playlistDeleted: (name: string) => void

  // Which deck's queue had its focusIndex changed most recently -- lets the single, shared
  // Notes block (in the sidebar) show the right deck's focused-track note even though both
  // decks' queues can have a non-null focusIndex at the same time.
  lastFocusedChannel: Channel | null

  // Why a file cannot be played (missing, unreadable, undecodable), keyed by file path. Set
  // when a queue is filled and when a load fails; cleared when the file plays after all.
  trackErrors: Record<string, string>
  setTrackErrors: (errors: Record<string, string | null>) => void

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

/** Queue entries from playlist entries: every entry ends up with an id unique in the list. */
function toQueueTracks(entries: PlaylistTrackEntry[]): PlaylistQueueTrack[] {
  const seen = new Set<string>()
  return entries.map((entry) => {
    const id = entry.id !== undefined && !seen.has(entry.id) ? entry.id : newId()
    seen.add(id)
    return { ...entry, id }
  })
}

/** The same entry with its "played" mark set, or without the field when it is not played. */
function withPlayed(track: PlaylistQueueTrack, played: boolean): PlaylistQueueTrack {
  if ((track.played === true) === played) return track
  const next: PlaylistQueueTrack = { ...track }
  if (played) next.played = true
  else delete next.played
  return next
}

/**
 * Applies a change to the entries of a deck, and to the same entries of the other deck when
 * both are bound to the same playlist: what is saved with the playlist entry (its note, its
 * "played" mark) belongs to the entry, so both copies must show the same thing.
 */
function changeEntries(
  state: AppState,
  channel: Channel,
  change: (track: PlaylistQueueTrack) => PlaylistQueueTrack
): Partial<Pick<AppState, 'queue1' | 'queue2'>> {
  const queue = state[queueKey(channel)]
  const changes: Partial<Pick<AppState, 'queue1' | 'queue2'>> = {
    [queueKey(channel)]: { ...queue, tracks: queue.tracks.map(change) }
  }
  const otherKey = queueKey(channel === 1 ? 2 : 1)
  const other = state[otherKey]
  if (queue.loadedPlaylistName !== null && other.loadedPlaylistName === queue.loadedPlaylistName) {
    const ids = new Set(queue.tracks.map((track) => track.id))
    changes[otherKey] = {
      ...other,
      tracks: other.tracks.map((track) => (ids.has(track.id) ? change(track) : track))
    }
  }
  return changes
}

export const useAppStore = create<AppState>()((set) => ({
  ...createSoundcheckSlice(set),
  ...createNoticesSlice(set),
  ...createTargetSlice(set),
  ...createAmbientSlice(set),
  ...createWebVoteSlice(set),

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
  // Built from the app's own list of pads, not from the preset's keys: the store must hold
  // every pad whatever the preset contains (the main process already completes presets it
  // reads, this keeps the store's shape independent of that).
  loadPreset: (pads, mixer) =>
    set(() => ({
      pads: Object.fromEntries(
        ALL_PAD_IDS.map((padId) => [
          padId,
          { ...(pads[padId] ?? DEFAULT_PAD_ENTRY), pressed: false, playing: false }
        ])
      ) as Record<PadId, PadState>,
      mixer
    })),

  deck1Mode: INITIAL_DECK_MODE,
  deck2Mode: INITIAL_DECK_MODE,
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
  loadQueueTracks: (channel, entries, loadedPlaylistName) =>
    set((state) => {
      const tracks = toQueueTracks(entries)
      const queue: PlaylistQueueState = {
        tracks,
        focusIndex: null,
        playingIndex: null,
        playing: false,
        // repeatMode is a deck-level playback preference, not tied to a specific playlist --
        // loading a new one shouldn't silently turn off a repeat setting the user had on.
        repeatMode: state[queueKey(channel)].repeatMode,
        loadedPlaylistName: loadedPlaylistName ?? null
      }
      if (loadedPlaylistName !== undefined) {
        queue.savedTrackIds = tracks.map((track) => track.id)
      }
      return { [queueKey(channel)]: queue }
    }),
  addQueueTrack: (channel, filePath) =>
    set((state) => {
      const queue = state[queueKey(channel)]
      return {
        [queueKey(channel)]: { ...queue, tracks: [...queue.tracks, { id: newId(), filePath }] }
      }
    }),
  copyQueueTrack: (from, trackId, to, toIndex) =>
    set((state) => {
      if (from === to) return {}
      const source = state[queueKey(from)].tracks.find((track) => track.id === trackId)
      if (!source) return {}

      const queue = state[queueKey(to)]
      const end = queue.tracks.length
      const index =
        toIndex === undefined || !Number.isFinite(toIndex)
          ? end
          : Math.min(Math.max(Math.trunc(toIndex), 0), end)
      const copy: PlaylistQueueTrack = { ...source, id: newId() }
      // The mark says "this entry was played tonight": the copy is another entry.
      delete copy.played
      const tracks = [...queue.tracks.slice(0, index), copy, ...queue.tracks.slice(index)]

      // The mirror image of removeQueueTrack: whatever sat at or after the new entry moved
      // down by one, and focus and playback have to keep pointing at the same tracks.
      const adjust = (i: number | null): number | null => (i !== null && i >= index ? i + 1 : i)

      return {
        [queueKey(to)]: {
          ...queue,
          tracks,
          focusIndex: adjust(queue.focusIndex),
          playingIndex: adjust(queue.playingIndex)
        }
      }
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
  // Re-orders the actual queue, not just how it is displayed: track order here IS the
  // playback order (next/previous, autoplay), so a view-only sort would desync from
  // focus/playingIndex. Both indices are remapped to keep following the same track object
  // after the reorder. Like every change of order, it stays in the deck until Save.
  sortQueueTracks: (channel, order) =>
    set((state) => {
      const queue = state[queueKey(channel)]
      const focusedTrack = queue.focusIndex !== null ? queue.tracks[queue.focusIndex] : null
      const playingTrack = queue.playingIndex !== null ? queue.tracks[queue.playingIndex] : null

      const tracks = [...queue.tracks].sort(comparatorFor(queue, order))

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
  queueTrackFailed: (channel, trackId, advance) =>
    set((state) => {
      const queue = state[queueKey(channel)]
      const index = queue.playingIndex
      if (index === null || queue.tracks[index]?.id !== trackId) return {}
      const nextIndex = index + 1
      if (!advance || nextIndex >= queue.tracks.length) {
        return { [queueKey(channel)]: { ...queue, playing: false } }
      }
      return {
        [queueKey(channel)]: {
          ...queue,
          playingIndex: nextIndex,
          // Same rule as queueTrackEnded: focus follows only if it was on the playing track.
          focusIndex: queue.focusIndex === index ? nextIndex : queue.focusIndex,
          playing: true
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
  // Mirrors sortQueueTracks's remap approach: capture the focused/playing track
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
      const trackId = queue.tracks[index].id
      return changeEntries(state, channel, (track) =>
        track.id === trackId ? { ...track, note } : track
      )
    }),
  setTrackPlayed: (channel, index, played) =>
    set((state) => {
      const queue = state[queueKey(channel)]
      if (index < 0 || index >= queue.tracks.length) return {}
      const trackId = queue.tracks[index].id
      return changeEntries(state, channel, (track) =>
        track.id === trackId ? withPlayed(track, played) : track
      )
    }),
  clearPlayedMarks: (channel) =>
    set((state) => changeEntries(state, channel, (track) => withPlayed(track, false))),

  queueSaved: (channel, name) =>
    set((state) => {
      const savedTrackIds = state[queueKey(channel)].tracks.map((track) => track.id)
      const changes: Partial<Pick<AppState, 'queue1' | 'queue2'>> = {}
      for (const key of ['queue1', 'queue2'] as const) {
        const queue = state[key]
        if (key === queueKey(channel)) {
          changes[key] = { ...queue, loadedPlaylistName: name, savedTrackIds }
        } else if (queue.loadedPlaylistName === name) {
          // The other deck is bound to the playlist that was just overwritten: what it
          // compares itself against is the new content.
          changes[key] = { ...queue, savedTrackIds }
        }
      }
      return changes
    }),
  playlistRenamed: (from, to) =>
    set((state) => {
      const changes: Partial<Pick<AppState, 'queue1' | 'queue2'>> = {}
      for (const key of ['queue1', 'queue2'] as const) {
        const queue = state[key]
        if (queue.loadedPlaylistName === from) {
          changes[key] = { ...queue, loadedPlaylistName: to }
        } else if (queue.loadedPlaylistName === to) {
          // This deck was bound to a playlist the rename replaced: its tracks are no longer
          // those of any saved playlist.
          changes[key] = { ...queue, loadedPlaylistName: null, savedTrackIds: undefined }
        }
      }
      return changes
    }),
  playlistDeleted: (name) =>
    set((state) => {
      const changes: Partial<Pick<AppState, 'queue1' | 'queue2'>> = {}
      for (const key of ['queue1', 'queue2'] as const) {
        const queue = state[key]
        if (queue.loadedPlaylistName === name) {
          // The queue stays as it is (the show goes on); it is just no longer saved anywhere.
          changes[key] = { ...queue, loadedPlaylistName: null, savedTrackIds: undefined }
        }
      }
      return changes
    }),

  lastFocusedChannel: null,

  trackErrors: {},
  setTrackErrors: (errors) =>
    set((state) => {
      const next = { ...state.trackErrors }
      let changed = false
      for (const [filePath, message] of Object.entries(errors)) {
        if (message === null) {
          if (filePath in next) {
            delete next[filePath]
            changed = true
          }
        } else if (next[filePath] !== message) {
          next[filePath] = message
          changed = true
        }
      }
      return changed ? { trackErrors: next } : {}
    }),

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
    channel1: { ...DEFAULT_MIXER.channel1 },
    channel2: { ...DEFAULT_MIXER.channel2 },
    crossfader: DEFAULT_MIXER.crossfader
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
