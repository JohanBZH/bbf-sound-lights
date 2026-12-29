// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { queueHasUnsavedChanges, useAppStore, type PlaylistQueueState } from '../store/appStore'
import {
  NOTE_SAVE_DELAY_MS,
  checkTrackFiles,
  clearPlayedMarks,
  deleteSavedPlaylist,
  editTrackNote,
  flushPendingNoteSaves,
  loadPlaylistIntoDeck,
  renameSavedPlaylist,
  saveQueueAsPlaylist,
  setTrackPlayed
} from './playlistController'
import type { Playlist } from '../../../shared/types/playlist'

const saved: Playlist = {
  tracks: [
    { id: 'a', filePath: '/music/alpha.mp3' },
    { id: 'b', filePath: '/music/bravo.mp3', note: 'opener' },
    { id: 'c', filePath: '/music/charlie.mp3' }
  ]
}

const api = {
  listPlaylists: vi.fn(() => Promise.resolve<string[]>(['set'])),
  readPlaylist: vi.fn((): Promise<Playlist | null> => Promise.resolve(saved)),
  writePlaylist: vi.fn(() => Promise.resolve()),
  deletePlaylist: vi.fn(() => Promise.resolve()),
  renamePlaylist: vi.fn(() => Promise.resolve()),
  setPlaylistTrackNote: vi.fn<(name: string, trackId: string, note: string) => Promise<void>>(() =>
    Promise.resolve()
  ),
  setPlaylistTrackPlayed: vi.fn<(name: string, trackId: string, played: boolean) => Promise<void>>(
    () => Promise.resolve()
  ),
  clearPlaylistPlayed: vi.fn<(name: string) => Promise<void>>(() => Promise.resolve()),
  findMissingFiles: vi.fn(() => Promise.resolve<string[]>([]))
}

const emptyQueue: PlaylistQueueState = {
  tracks: [],
  focusIndex: null,
  playingIndex: null,
  playing: false,
  repeatMode: 'off',
  loadedPlaylistName: null
}

const state = (): ReturnType<typeof useAppStore.getState> => useAppStore.getState()
const ids = (queue: PlaylistQueueState): string[] => queue.tracks.map((track) => track.id)

beforeEach(() => {
  vi.useFakeTimers()
  Object.values(api).forEach((mock) => mock.mockClear())
  api.listPlaylists.mockImplementation(() => Promise.resolve(['set']))
  api.readPlaylist.mockImplementation(() => Promise.resolve(saved))
  api.writePlaylist.mockImplementation(() => Promise.resolve())
  api.renamePlaylist.mockImplementation(() => Promise.resolve())
  api.deletePlaylist.mockImplementation(() => Promise.resolve())
  api.setPlaylistTrackNote.mockImplementation(() => Promise.resolve())
  api.setPlaylistTrackPlayed.mockImplementation(() => Promise.resolve())
  api.clearPlaylistPlayed.mockImplementation(() => Promise.resolve())
  api.findMissingFiles.mockImplementation(() => Promise.resolve([]))
  Object.defineProperty(window, 'api', { configurable: true, value: api })
  useAppStore.setState({
    queue1: { ...emptyQueue },
    queue2: { ...emptyQueue },
    trackErrors: {},
    notices: [],
    playlistLibraryVersion: 0
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(async () => {
  await flushPendingNoteSaves()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('editing a note', () => {
  it('updates the store at once and the saved playlist after a pause in typing', async () => {
    state().loadQueueTracks(1, saved.tracks, 'set')

    editTrackNote(1, 0, 'p')
    editTrackNote(1, 0, 'pl')
    editTrackNote(1, 0, 'play late')

    expect(state().queue1.tracks[0].note).toBe('play late')
    expect(api.setPlaylistTrackNote).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(NOTE_SAVE_DELAY_MS)

    // One write for the burst, carrying the last text, addressed to the entry by id.
    expect(api.setPlaylistTrackNote).toHaveBeenCalledTimes(1)
    expect(api.setPlaylistTrackNote).toHaveBeenCalledWith('set', 'a', 'play late')
  })

  // The rule the user stated: editing updates the saved playlist, adding or removing does
  // not. The old code saved a note by rewriting the playlist with the deck's whole list,
  // which wrote the removal along with it.
  it('saves only the note when the deck has tracks removed and added since the load', async () => {
    state().loadQueueTracks(1, saved.tracks, 'set')
    state().removeQueueTrack(1, 2)
    state().addQueueTrack(1, '/music/new.mp3')

    editTrackNote(1, 0, 'still here')
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_DELAY_MS)

    expect(api.setPlaylistTrackNote).toHaveBeenCalledWith('set', 'a', 'still here')
    expect(api.writePlaylist).not.toHaveBeenCalled()
  })

  it('writes nothing for an ad hoc queue: the note stays in the deck until Save', async () => {
    state().loadQueueTracks(1, saved.tracks)

    editTrackNote(1, 0, 'ad hoc')
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_DELAY_MS * 2)

    expect(state().queue1.tracks[0].note).toBe('ad hoc')
    expect(api.setPlaylistTrackNote).not.toHaveBeenCalled()
  })

  it('flushPendingNoteSaves sends what is waiting without the delay, once', async () => {
    state().loadQueueTracks(1, saved.tracks, 'set')
    editTrackNote(1, 0, 'typed just before closing')
    editTrackNote(1, 1, 'another track')

    await flushPendingNoteSaves()

    expect(api.setPlaylistTrackNote).toHaveBeenCalledTimes(2)
    expect(api.setPlaylistTrackNote).toHaveBeenCalledWith('set', 'a', 'typed just before closing')
    expect(api.setPlaylistTrackNote).toHaveBeenCalledWith('set', 'b', 'another track')

    await vi.advanceTimersByTimeAsync(NOTE_SAVE_DELAY_MS * 2)
    expect(api.setPlaylistTrackNote).toHaveBeenCalledTimes(2)
  })

  it('still saves a note when the deck loads another playlist before the delay ends', async () => {
    state().loadQueueTracks(1, saved.tracks, 'set')
    editTrackNote(1, 0, 'do not lose me')

    state().loadQueueTracks(1, [{ id: 'z', filePath: '/music/z.mp3' }], 'other')
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_DELAY_MS)

    expect(api.setPlaylistTrackNote).toHaveBeenCalledWith('set', 'a', 'do not lose me')
  })

  it('with the same playlist on both decks, sends one patch and shows the note on both', async () => {
    state().loadQueueTracks(1, saved.tracks, 'set')
    state().loadQueueTracks(2, saved.tracks, 'set')

    editTrackNote(1, 1, 'from deck A')
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_DELAY_MS)

    expect(state().queue2.tracks[1].note).toBe('from deck A')
    expect(api.setPlaylistTrackNote).toHaveBeenCalledTimes(1)
    expect(api.writePlaylist).not.toHaveBeenCalled()
  })

  it('reports a failed save instead of dropping it silently', async () => {
    api.setPlaylistTrackNote.mockImplementation(() => Promise.reject(new Error('disk full')))
    state().loadQueueTracks(1, saved.tracks, 'set')

    editTrackNote(1, 0, 'x')
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_DELAY_MS)

    expect(state().notices).toHaveLength(1)
    expect(state().notices[0]).toMatchObject({
      kind: 'error',
      message: 'Could not save the note: disk full'
    })
  })
})

// Only notes are saved by themselves. Moving and sorting tracks are plain store actions, like
// adding and removing: the saved playlist hears of them when Save is clicked, not before.
describe('moving and sorting tracks', () => {
  it('writes nothing to the saved playlist', async () => {
    state().loadQueueTracks(1, saved.tracks, 'set')

    state().reorderQueueTrack(1, 0, 2)
    state().sortQueueTracks(1, 'desc')
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_DELAY_MS * 5)

    expect(ids(state().queue1)).toEqual(['c', 'b', 'a'])
    expect(api.writePlaylist).not.toHaveBeenCalled()
    expect(api.setPlaylistTrackNote).not.toHaveBeenCalled()
    expect(queueHasUnsavedChanges(state().queue1)).toBe(true)
  })

  // The note is sent as "this entry, this text": the order the deck is in does not travel
  // with it.
  it('a note is still saved on a rearranged deck, to the right track and without the order', async () => {
    state().loadQueueTracks(1, saved.tracks, 'set')
    state().sortQueueTracks(1, 'desc')

    editTrackNote(1, 0, 'closer')
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_DELAY_MS)

    expect(api.setPlaylistTrackNote).toHaveBeenCalledWith('set', 'c', 'closer')
    expect(api.writePlaylist).not.toHaveBeenCalled()
    expect(queueHasUnsavedChanges(state().queue1)).toBe(true)
  })

  it('Save writes the order on screen, and the deck has nothing unsaved after it', async () => {
    state().loadQueueTracks(1, saved.tracks, 'set')
    state().reorderQueueTrack(1, 0, 2)

    expect(await saveQueueAsPlaylist(1, 'set')).toBe('saved')

    const written = api.writePlaylist.mock.calls[0] as unknown as [string, Playlist]
    expect(written[1].tracks.map((track) => track.id)).toEqual(['b', 'c', 'a'])
    expect(queueHasUnsavedChanges(state().queue1)).toBe(false)
  })

  it('reloading the playlist brings back the saved order', async () => {
    state().loadQueueTracks(1, saved.tracks, 'set')
    state().sortQueueTracks(1, 'desc')

    await loadPlaylistIntoDeck(1, 'set')

    expect(ids(state().queue1)).toEqual(['a', 'b', 'c'])
    expect(queueHasUnsavedChanges(state().queue1)).toBe(false)
  })
})

describe('adding and removing tracks', () => {
  it('writes nothing to the saved playlist', async () => {
    state().loadQueueTracks(1, saved.tracks, 'set')

    state().addQueueTrack(1, '/music/new.mp3')
    state().removeQueueTrack(1, 0)
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_DELAY_MS * 5)

    expect(api.writePlaylist).not.toHaveBeenCalled()
    expect(api.setPlaylistTrackNote).not.toHaveBeenCalled()
  })
})

describe('loadPlaylistIntoDeck', () => {
  it('fills the deck, binds it to the playlist and keeps the saved ids', async () => {
    await loadPlaylistIntoDeck(2, 'set')

    expect(api.readPlaylist).toHaveBeenCalledWith('set')
    expect(state().queue2.loadedPlaylistName).toBe('set')
    expect(ids(state().queue2)).toEqual(['a', 'b', 'c'])
    expect(state().queue1.tracks).toEqual([])
  })

  it('sends a note still waiting for that playlist before reading it', async () => {
    state().loadQueueTracks(1, saved.tracks, 'set')
    editTrackNote(1, 0, 'typed a moment ago')
    const order: string[] = []
    api.setPlaylistTrackNote.mockImplementation(() => {
      order.push('note saved')
      return Promise.resolve()
    })
    api.readPlaylist.mockImplementation(() => {
      order.push('playlist read')
      return Promise.resolve(saved)
    })

    await loadPlaylistIntoDeck(2, 'set')

    expect(order).toEqual(['note saved', 'playlist read'])
  })

  it('flags the tracks whose file is missing and tells the operator how many', async () => {
    api.findMissingFiles.mockImplementation(() => Promise.resolve(['/music/bravo.mp3']))

    await loadPlaylistIntoDeck(1, 'set')
    await vi.advanceTimersByTimeAsync(0)

    expect(api.findMissingFiles).toHaveBeenCalledWith(saved.tracks.map((track) => track.filePath))
    expect(state().trackErrors).toEqual({ '/music/bravo.mp3': 'File not found' })
    expect(state().notices[0]).toMatchObject({
      kind: 'warning',
      message: '1 track of "set" was not found on disk.'
    })
  })

  it('reports a damaged playlist and leaves the deck as it was', async () => {
    state().loadQueueTracks(1, [{ id: 'keep', filePath: '/music/keep.mp3' }])
    api.readPlaylist.mockImplementation(() =>
      Promise.reject(
        new Error(
          `Error invoking remote method 'playlist:read': Error: The playlist "set" is damaged and cannot be read.`
        )
      )
    )

    await loadPlaylistIntoDeck(1, 'set')

    expect(ids(state().queue1)).toEqual(['keep'])
    // The IPC wrapping is stripped: the operator reads what the main process said.
    expect(state().notices[0].message).toBe(
      'Could not load the playlist "set": The playlist "set" is damaged and cannot be read.'
    )
  })

  it('reports a playlist that no longer exists and refreshes the list', async () => {
    api.readPlaylist.mockImplementation(() => Promise.resolve(null))

    await loadPlaylistIntoDeck(1, 'set')

    expect(state().notices[0].message).toBe('The playlist "set" no longer exists.')
    expect(state().playlistLibraryVersion).toBe(1)
  })
})

describe('checkTrackFiles', () => {
  it('clears the flag of a file that is back', async () => {
    state().setTrackErrors({ '/music/alpha.mp3': 'File not found' })

    await checkTrackFiles(['/music/alpha.mp3'], 'set')

    expect(state().trackErrors).toEqual({})
    expect(state().notices).toEqual([])
  })

  it('stays silent if the check itself fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    api.findMissingFiles.mockImplementation(() => Promise.reject(new Error('ipc down')))

    await expect(checkTrackFiles(['/music/alpha.mp3'], 'set')).resolves.toBeUndefined()

    expect(state().notices).toEqual([])
  })
})

describe('saveQueueAsPlaylist', () => {
  it('keeping the bound name replaces that playlist with the whole queue, without asking', async () => {
    state().loadQueueTracks(1, saved.tracks, 'set')
    state().removeQueueTrack(1, 2)
    state().addQueueTrack(1, '/music/new.mp3')
    const tracks = state().queue1.tracks

    const outcome = await saveQueueAsPlaylist(1, 'set')

    expect(outcome).toBe('saved')
    expect(api.listPlaylists).not.toHaveBeenCalled()
    expect(api.writePlaylist).toHaveBeenCalledWith('set', { tracks })
    expect(state().queue1.loadedPlaylistName).toBe('set')
    expect(state().playlistLibraryVersion).toBe(1)
  })

  it('a new name creates a playlist and binds the deck to it, leaving the old one alone', async () => {
    state().loadQueueTracks(1, saved.tracks, 'set')

    const outcome = await saveQueueAsPlaylist(1, 'set (short version)')

    expect(outcome).toBe('saved')
    expect(api.writePlaylist).toHaveBeenCalledTimes(1)
    expect(api.writePlaylist).toHaveBeenCalledWith('set (short version)', {
      tracks: state().queue1.tracks
    })
    expect(api.deletePlaylist).not.toHaveBeenCalled()
    expect(state().queue1.loadedPlaylistName).toBe('set (short version)')
  })

  // Regression: saving did not bind the deck. A queue built by hand and saved stayed "ad
  // hoc", so its notes were never written, although the playlist existed.
  it('binds an ad hoc queue, so later note edits are saved to the new playlist', async () => {
    api.listPlaylists.mockImplementation(() => Promise.resolve([]))
    state().addQueueTrack(1, '/music/alpha.mp3')
    const trackId = state().queue1.tracks[0].id

    await saveQueueAsPlaylist(1, 'fresh')
    editTrackNote(1, 0, 'noted after saving')
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_DELAY_MS)

    expect(api.setPlaylistTrackNote).toHaveBeenCalledWith('fresh', trackId, 'noted after saving')
  })

  it('a name used by another playlist is not written until overwrite is confirmed', async () => {
    api.listPlaylists.mockImplementation(() => Promise.resolve(['set', 'precious']))
    state().loadQueueTracks(1, saved.tracks, 'set')

    expect(await saveQueueAsPlaylist(1, 'precious')).toBe('name-taken')
    expect(api.writePlaylist).not.toHaveBeenCalled()
    expect(state().queue1.loadedPlaylistName).toBe('set')

    expect(await saveQueueAsPlaylist(1, 'precious', true)).toBe('saved')
    expect(api.writePlaylist).toHaveBeenCalledWith('precious', { tracks: state().queue1.tracks })
  })

  it('a failed write is reported and leaves the deck bound as it was', async () => {
    api.writePlaylist.mockImplementation(() =>
      Promise.reject(new Error('A name cannot contain / \\ : * ? " < > |'))
    )
    state().loadQueueTracks(1, saved.tracks, 'set')

    expect(await saveQueueAsPlaylist(1, 'a/b', true)).toBe('failed')

    expect(state().queue1.loadedPlaylistName).toBe('set')
    expect(state().notices[0].message).toContain('Could not save the playlist: A name cannot')
    expect(state().playlistLibraryVersion).toBe(0)
  })
})

describe('renameSavedPlaylist', () => {
  it('renames in the main process and moves the decks bound to it', async () => {
    state().loadQueueTracks(1, saved.tracks, 'set')

    expect(await renameSavedPlaylist('set', 'saturday')).toBe('renamed')

    expect(api.renamePlaylist).toHaveBeenCalledWith('set', 'saturday', false)
    // Not the old "write a copy, then delete the original".
    expect(api.writePlaylist).not.toHaveBeenCalled()
    expect(api.deletePlaylist).not.toHaveBeenCalled()
    expect(state().queue1.loadedPlaylistName).toBe('saturday')
  })

  // Regression: a note typed just before a rename was written to the OLD name after the
  // rename, which created the old playlist again next to the renamed one.
  it('sends waiting notes before renaming, so none is written to the old name afterwards', async () => {
    state().loadQueueTracks(1, saved.tracks, 'set')
    editTrackNote(1, 0, 'typed just before renaming')
    const order: string[] = []
    api.setPlaylistTrackNote.mockImplementation((name: string) => {
      order.push(`note -> ${name}`)
      return Promise.resolve()
    })
    api.renamePlaylist.mockImplementation(() => {
      order.push('rename')
      return Promise.resolve()
    })

    await renameSavedPlaylist('set', 'saturday')
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_DELAY_MS * 2)

    expect(order).toEqual(['note -> set', 'rename'])
  })

  // Regression: renaming onto an existing name silently replaced that playlist.
  it('does not replace another playlist unless told to', async () => {
    api.listPlaylists.mockImplementation(() => Promise.resolve(['set', 'precious']))

    expect(await renameSavedPlaylist('set', 'precious')).toBe('name-taken')
    expect(api.renamePlaylist).not.toHaveBeenCalled()

    expect(await renameSavedPlaylist('set', 'precious', true)).toBe('renamed')
    expect(api.renamePlaylist).toHaveBeenCalledWith('set', 'precious', true)
  })

  it('reports a failure and keeps the decks bound to the old name', async () => {
    api.renamePlaylist.mockImplementation(() => Promise.reject(new Error('EACCES')))
    state().loadQueueTracks(1, saved.tracks, 'set')

    expect(await renameSavedPlaylist('set', 'saturday')).toBe('failed')

    expect(state().queue1.loadedPlaylistName).toBe('set')
    expect(state().notices[0].message).toBe('Could not rename the playlist "set": EACCES')
  })
})

describe('deleteSavedPlaylist', () => {
  // Regression: a playlist deleted while loaded in a deck came back the next time that deck
  // saved its notes (on blur, or when the app closed).
  it('unbinds the decks holding it, so nothing they do afterwards writes to it', async () => {
    state().loadQueueTracks(1, saved.tracks, 'set')
    editTrackNote(1, 0, 'typed before deleting')

    expect(await deleteSavedPlaylist('set')).toBe(true)
    editTrackNote(1, 1, 'typed after deleting')
    state().reorderQueueTrack(1, 0, 2)
    await flushPendingNoteSaves()
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_DELAY_MS * 2)

    expect(api.deletePlaylist).toHaveBeenCalledWith('set')
    expect(state().queue1.loadedPlaylistName).toBeNull()
    expect(state().queue1.tracks).toHaveLength(3)
    expect(api.setPlaylistTrackNote).not.toHaveBeenCalled()
    expect(api.writePlaylist).not.toHaveBeenCalled()
  })

  it('reports a failure and keeps the decks bound', async () => {
    api.deletePlaylist.mockImplementation(() => Promise.reject(new Error('EBUSY')))
    state().loadQueueTracks(1, saved.tracks, 'set')

    expect(await deleteSavedPlaylist('set')).toBe(false)

    expect(state().queue1.loadedPlaylistName).toBe('set')
    expect(state().notices[0].message).toBe('Could not delete the playlist "set": EBUSY')
  })
})

describe('the "played" marks', () => {
  const played = (queue: PlaylistQueueState): boolean[] =>
    queue.tracks.map((track) => track.played === true)

  it('a tick is in the store at once and sent as a patch, with no delay and no full write', () => {
    state().loadQueueTracks(1, saved.tracks, 'set')

    setTrackPlayed(1, 1, true)

    expect(played(state().queue1)).toEqual([false, true, false])
    expect(api.setPlaylistTrackPlayed).toHaveBeenCalledExactlyOnceWith('set', 'b', true)
    expect(api.writePlaylist).not.toHaveBeenCalled()
    expect(queueHasUnsavedChanges(state().queue1)).toBe(false)
  })

  it('unticking removes the field, so the track is as if never ticked', () => {
    state().loadQueueTracks(1, saved.tracks, 'set')
    setTrackPlayed(1, 0, true)

    setTrackPlayed(1, 0, false)

    expect(state().queue1.tracks[0]).toEqual({ id: 'a', filePath: '/music/alpha.mp3' })
    expect(api.setPlaylistTrackPlayed).toHaveBeenLastCalledWith('set', 'a', false)
  })

  it('writes nothing for an ad hoc queue: the mark stays in the deck until Save', async () => {
    state().loadQueueTracks(1, saved.tracks)

    setTrackPlayed(1, 2, true)
    expect(api.setPlaylistTrackPlayed).not.toHaveBeenCalled()

    await saveQueueAsPlaylist(1, 'tonight')
    expect(api.writePlaylist).toHaveBeenCalledWith('tonight', {
      tracks: [saved.tracks[0], saved.tracks[1], { ...saved.tracks[2], played: true }]
    })
  })

  it('a loaded playlist comes back with its marks', async () => {
    api.readPlaylist.mockImplementation(() =>
      Promise.resolve({
        tracks: [{ ...saved.tracks[0], played: true }, saved.tracks[1], saved.tracks[2]]
      })
    )
    await loadPlaylistIntoDeck(1, 'set')
    expect(played(state().queue1)).toEqual([true, false, false])
  })

  it('playing, skipping and finishing tracks never ticks anything', () => {
    state().loadQueueTracks(1, saved.tracks, 'set')

    state().playQueueTrackAt(1, 0)
    state().queueTrackEnded(1)
    state().skipQueueTrack(1, 1)

    expect(played(state().queue1)).toEqual([false, false, false])
    expect(api.setPlaylistTrackPlayed).not.toHaveBeenCalled()
  })

  it('with the same playlist on both decks, the other copy shows the mark too', () => {
    state().loadQueueTracks(1, saved.tracks, 'set')
    state().loadQueueTracks(2, saved.tracks, 'set')

    setTrackPlayed(1, 1, true)

    expect(played(state().queue2)).toEqual([false, true, false])
    expect(api.setPlaylistTrackPlayed).toHaveBeenCalledTimes(1)
  })

  it('a track copied to the other deck does not carry the mark', () => {
    state().loadQueueTracks(1, saved.tracks, 'set')
    setTrackPlayed(1, 1, true)

    state().copyQueueTrack(1, 'b', 2)

    expect(state().queue2.tracks[0]).toMatchObject({ filePath: '/music/bravo.mp3', note: 'opener' })
    expect(played(state().queue2)).toEqual([false])
  })

  it('clearPlayedMarks unticks the whole deck and asks the main process once', () => {
    state().loadQueueTracks(1, saved.tracks, 'set')
    setTrackPlayed(1, 0, true)
    setTrackPlayed(1, 2, true)

    clearPlayedMarks(1)

    expect(played(state().queue1)).toEqual([false, false, false])
    expect(state().queue1.tracks[1].note).toBe('opener')
    expect(api.clearPlaylistPlayed).toHaveBeenCalledExactlyOnceWith('set')
  })

  it('reports a failed save instead of dropping it silently', async () => {
    api.setPlaylistTrackPlayed.mockImplementation(() => Promise.reject(new Error('disk full')))
    state().loadQueueTracks(1, saved.tracks, 'set')

    setTrackPlayed(1, 0, true)
    await vi.advanceTimersByTimeAsync(0)

    expect(state().notices).toHaveLength(1)
    expect(state().notices[0].message).toContain('Could not save the played mark')
  })
})
