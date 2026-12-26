import { beforeEach, describe, expect, it } from 'vitest'
import {
  nextQueueSortOrder,
  queueHasUnsavedChanges,
  queueOrderDiffersFromSaved,
  queueTracksDifferFromSaved,
  useAppStore,
  type PlaylistQueueState
} from './appStore'
import { ALL_PAD_IDS } from '../../../shared/types/padId'
import { DEFAULT_MIXER, DEFAULT_PAD_ENTRY } from '../../../shared/presetFormat'
import type { Preset } from '../../../shared/types/preset'

const emptyQueue: PlaylistQueueState = {
  tracks: [],
  focusIndex: null,
  playingIndex: null,
  playing: false,
  repeatMode: 'off',
  loadedPlaylistName: null
}

const saved = [
  { id: 'a', filePath: '/music/a.mp3' },
  { id: 'b', filePath: '/music/b.mp3', note: 'opener' },
  { id: 'c', filePath: '/music/c.mp3' }
]

const state = (): ReturnType<typeof useAppStore.getState> => useAppStore.getState()
const ids = (queue: PlaylistQueueState): string[] => queue.tracks.map((track) => track.id)

beforeEach(() => {
  useAppStore.setState({
    queue1: { ...emptyQueue },
    queue2: { ...emptyQueue },
    trackErrors: {},
    notices: []
  })
})

describe('queue track ids', () => {
  it('loadQueueTracks keeps the ids a saved playlist provides', () => {
    state().loadQueueTracks(1, saved, 'set')

    expect(ids(state().queue1)).toEqual(['a', 'b', 'c'])
  })

  it('loadQueueTracks gives an id to entries that have none, and replaces a duplicate', () => {
    state().loadQueueTracks(1, [
      { filePath: '/music/a.mp3' },
      { id: 'x', filePath: '/music/b.mp3' },
      { id: 'x', filePath: '/music/c.mp3' }
    ])

    const queueIds = ids(state().queue1)
    expect(queueIds[1]).toBe('x')
    expect(queueIds.every((id) => typeof id === 'string' && id.length > 0)).toBe(true)
    expect(new Set(queueIds).size).toBe(3)
  })

  it('addQueueTrack gives every added track its own id, even for the same file twice', () => {
    state().addQueueTrack(1, '/music/a.mp3')
    state().addQueueTrack(1, '/music/a.mp3')

    const [first, second] = ids(state().queue1)
    expect(first).not.toBe(second)
  })

  it('sorting and reordering keep each track id with its track', () => {
    state().loadQueueTracks(1, saved, 'set')

    state().sortQueueTracks(1, 'desc')
    expect(ids(state().queue1)).toEqual(['c', 'b', 'a'])

    state().reorderQueueTrack(1, 0, 2)
    expect(ids(state().queue1)).toEqual(['b', 'a', 'c'])
  })
})

describe('queueHasUnsavedChanges', () => {
  it('is false for an ad hoc queue, whatever it holds', () => {
    state().addQueueTrack(1, '/music/a.mp3')

    expect(queueHasUnsavedChanges(state().queue1)).toBe(false)
  })

  it('is false right after a load, and after a note edit', () => {
    state().loadQueueTracks(1, saved, 'set')
    expect(queueHasUnsavedChanges(state().queue1)).toBe(false)

    state().setTrackNote(1, 0, 'changed')
    expect(queueHasUnsavedChanges(state().queue1)).toBe(false)
  })

  it('is true once the deck is in another order than the saved one, sorted or moved by hand', () => {
    state().loadQueueTracks(1, saved, 'set')

    state().sortQueueTracks(1, 'desc')

    expect(queueHasUnsavedChanges(state().queue1)).toBe(true)
    // It is the order that differs, not the tracks: the panel's tooltip tells the two apart.
    expect(queueOrderDiffersFromSaved(state().queue1)).toBe(true)
    expect(queueTracksDifferFromSaved(state().queue1)).toBe(false)

    state().loadQueueTracks(2, saved, 'set')
    state().reorderQueueTrack(2, 0, 2)
    expect(queueHasUnsavedChanges(state().queue2)).toBe(true)
  })

  it('is true once a track was added or removed', () => {
    state().loadQueueTracks(1, saved, 'set')
    state().addQueueTrack(1, '/music/new.mp3')
    expect(queueHasUnsavedChanges(state().queue1)).toBe(true)

    state().loadQueueTracks(2, saved, 'set')
    state().removeQueueTrack(2, 1)
    expect(queueHasUnsavedChanges(state().queue2)).toBe(true)
  })

  it('is false again when the added track is removed', () => {
    state().loadQueueTracks(1, saved, 'set')
    state().addQueueTrack(1, '/music/new.mp3')
    state().removeQueueTrack(1, 3)

    expect(queueHasUnsavedChanges(state().queue1)).toBe(false)
  })
})

describe('queueOrderDiffersFromSaved', () => {
  it('is false for an ad hoc queue, sorted or not', () => {
    state().loadQueueTracks(1, saved)
    state().sortQueueTracks(1, 'desc')

    expect(queueOrderDiffersFromSaved(state().queue1)).toBe(false)
  })

  it('compares only the tracks the deck and the file both have', () => {
    state().loadQueueTracks(1, saved, 'set')

    state().removeQueueTrack(1, 1) // a c: b is missing, the rest is in the saved order
    state().addQueueTrack(1, '/music/new.mp3') // a c new
    expect(queueOrderDiffersFromSaved(state().queue1)).toBe(false)
    expect(queueTracksDifferFromSaved(state().queue1)).toBe(true)

    state().reorderQueueTrack(1, 2, 0) // new a c: the added track moved, a and c did not swap
    expect(queueOrderDiffersFromSaved(state().queue1)).toBe(false)

    state().reorderQueueTrack(1, 1, 2) // new c a
    expect(queueOrderDiffersFromSaved(state().queue1)).toBe(true)
  })

  it('a Save makes the order on screen the saved one', () => {
    state().loadQueueTracks(1, saved, 'set')
    state().sortQueueTracks(1, 'desc')

    state().queueSaved(1, 'set')

    expect(queueHasUnsavedChanges(state().queue1)).toBe(false)
  })
})

describe('sorting back to the saved order', () => {
  it('puts the tracks back as the playlist holds them, after a sort or after moves by hand', () => {
    state().loadQueueTracks(1, saved, 'set')
    state().sortQueueTracks(1, 'desc')
    state().sortQueueTracks(1, 'saved')
    expect(ids(state().queue1)).toEqual(['a', 'b', 'c'])
    expect(queueHasUnsavedChanges(state().queue1)).toBe(false)

    state().reorderQueueTrack(1, 0, 2) // b c a
    state().sortQueueTracks(1, 'saved')
    expect(ids(state().queue1)).toEqual(['a', 'b', 'c'])
  })

  it('leaves a removed track out and puts added ones last, in the order they are in', () => {
    state().loadQueueTracks(1, saved, 'set')
    state().removeQueueTrack(1, 1) // a c
    state().addQueueTrack(1, '/music/yankee.mp3')
    state().addQueueTrack(1, '/music/zulu.mp3') // a c yankee zulu
    const [, , yankee, zulu] = ids(state().queue1)
    state().sortQueueTracks(1, 'desc') // zulu yankee c a

    state().sortQueueTracks(1, 'saved')

    // The two added tracks have no saved place: they keep the order the sort left them in.
    expect(ids(state().queue1)).toEqual(['a', 'c', zulu, yankee])
    expect(queueOrderDiffersFromSaved(state().queue1)).toBe(false)
    expect(queueTracksDifferFromSaved(state().queue1)).toBe(true)
  })

  it('keeps focus and playback on the same tracks', () => {
    state().loadQueueTracks(1, saved, 'set')
    state().sortQueueTracks(1, 'desc') // c b a
    state().playQueueTrackAt(1, 0) // c
    state().setQueueFocus(1, 2) // a

    state().sortQueueTracks(1, 'saved') // a b c

    expect(state().queue1.playingIndex).toBe(2)
    expect(state().queue1.focusIndex).toBe(0)
    expect(state().queue1.playing).toBe(true)
  })

  it('follows the last Save, not the load', () => {
    state().loadQueueTracks(1, saved, 'set')
    state().sortQueueTracks(1, 'desc')
    state().queueSaved(1, 'set') // the playlist is now c b a
    state().sortQueueTracks(1, 'asc')

    state().sortQueueTracks(1, 'saved')

    expect(ids(state().queue1)).toEqual(['c', 'b', 'a'])
  })

  it('does nothing to an ad hoc queue, which has no saved order', () => {
    state().loadQueueTracks(1, saved)
    state().sortQueueTracks(1, 'desc')

    state().sortQueueTracks(1, 'saved')

    expect(ids(state().queue1)).toEqual(['c', 'b', 'a'])
  })
})

// What the next click on the sort button does: ascending, descending, back to the saved order.
describe('nextQueueSortOrder', () => {
  const next = (): ReturnType<typeof nextQueueSortOrder> => nextQueueSortOrder(state().queue1)
  const click = (): void => state().sortQueueTracks(1, next())
  const handMade = [saved[1], saved[2], saved[0]] // b c a: sorted neither way

  it('cycles through the three orders on a bound queue', () => {
    state().loadQueueTracks(1, handMade, 'set')

    expect(next()).toBe('asc')
    click()
    expect(ids(state().queue1)).toEqual(['a', 'b', 'c'])

    expect(next()).toBe('desc')
    click()
    expect(ids(state().queue1)).toEqual(['c', 'b', 'a'])

    expect(next()).toBe('saved')
    click()
    expect(ids(state().queue1)).toEqual(['b', 'c', 'a'])

    expect(next()).toBe('asc')
  })

  it('only alternates on an ad hoc queue, which has no saved order to go back to', () => {
    state().loadQueueTracks(1, handMade)

    expect(next()).toBe('asc')
    click()
    expect(next()).toBe('desc')
    click()
    expect(next()).toBe('asc')
  })

  // A click that changes nothing would look like a broken button.
  it('never offers the order the queue is already in', () => {
    // Saved ascending: ascending is skipped, and "saved" is what leads back to it.
    state().loadQueueTracks(1, saved, 'set')
    expect(next()).toBe('desc')
    click()
    expect(next()).toBe('saved')
    click()
    expect(ids(state().queue1)).toEqual(['a', 'b', 'c'])
    expect(next()).toBe('desc')

    // Saved descending: once back in it by sorting, there is no "saved" step left to offer.
    state().loadQueueTracks(1, [...saved].reverse(), 'set')
    expect(next()).toBe('asc')
    click()
    expect(next()).toBe('desc')
    click()
    expect(ids(state().queue1)).toEqual(['c', 'b', 'a'])
    expect(next()).toBe('asc')
  })

  // The step is worked out from the order on screen, so nothing has to reset it.
  it('starts over at ascending when a track is moved by hand in the middle of the cycle', () => {
    state().loadQueueTracks(1, saved, 'set')
    click() // c b a
    expect(next()).toBe('saved')

    state().reorderQueueTrack(1, 0, 1) // b c a

    expect(next()).toBe('asc')
  })

  it('goes by the new saved order after a Save', () => {
    state().loadQueueTracks(1, handMade, 'set')
    click() // a b c
    state().queueSaved(1, 'set')

    expect(next()).toBe('desc')
    click()
    expect(next()).toBe('saved')
    click()
    expect(ids(state().queue1)).toEqual(['a', 'b', 'c'])
  })

  it('goes back to the saved order of the tracks still there when some were added or removed', () => {
    state().loadQueueTracks(1, handMade, 'set') // b c a
    state().removeQueueTrack(1, 1) // b a
    state().addQueueTrack(1, '/music/d.mp3') // b a d
    const added = ids(state().queue1)[2]

    click() // a b d
    click() // d b a
    expect(next()).toBe('saved')
    click()

    expect(ids(state().queue1)).toEqual(['b', 'a', added])
  })
})

// A track dragged from one deck onto the other is copied: the deck it comes from keeps it.
describe('copyQueueTrack', () => {
  const other = [
    { id: 'x', filePath: '/music/x.mp3' },
    { id: 'y', filePath: '/music/y.mp3' },
    { id: 'z', filePath: '/music/z.mp3' }
  ]
  const files = (queue: PlaylistQueueState): string[] =>
    queue.tracks.map((track) => track.filePath.slice(7, -4))

  it('adds the track to the other deck as a new entry and leaves the source deck alone', () => {
    state().loadQueueTracks(1, saved, 'set')
    state().loadQueueTracks(2, other)
    const sourceTracks = state().queue1.tracks

    state().copyQueueTrack(1, 'b', 2)

    expect(files(state().queue2)).toEqual(['x', 'y', 'z', 'b'])
    const copy = state().queue2.tracks[3]
    // Its own id: it is another entry, which may end up in another playlist.
    expect(copy.id).not.toBe('b')
    expect(copy.id.length).toBeGreaterThan(0)
    expect(state().queue1.tracks).toBe(sourceTracks)
    expect(queueHasUnsavedChanges(state().queue1)).toBe(false)
  })

  it('takes the note along as a starting value, then the two notes live apart', () => {
    state().loadQueueTracks(1, saved, 'set')
    state().loadQueueTracks(2, other)

    state().copyQueueTrack(1, 'b', 2)
    expect(state().queue2.tracks[3].note).toBe('opener')

    state().setTrackNote(2, 3, 'second set')
    expect(state().queue1.tracks[1].note).toBe('opener')
    expect(state().queue2.tracks[3].note).toBe('second set')
  })

  it('inserts at the index given, from the very start to the very end', () => {
    state().loadQueueTracks(1, saved)
    state().loadQueueTracks(2, other)

    state().copyQueueTrack(1, 'a', 2, 0)
    expect(files(state().queue2)).toEqual(['a', 'x', 'y', 'z'])

    state().copyQueueTrack(1, 'b', 2, 2)
    expect(files(state().queue2)).toEqual(['a', 'x', 'b', 'y', 'z'])

    state().copyQueueTrack(1, 'c', 2, 5)
    expect(files(state().queue2)).toEqual(['a', 'x', 'b', 'y', 'z', 'c'])
  })

  it('keeps an index that makes no sense inside the list', () => {
    state().loadQueueTracks(1, saved)
    state().loadQueueTracks(2, other)

    state().copyQueueTrack(1, 'a', 2, 99)
    state().copyQueueTrack(1, 'b', 2, -3)
    state().copyQueueTrack(1, 'c', 2, Number.NaN)

    expect(files(state().queue2)).toEqual(['b', 'x', 'y', 'z', 'a', 'c'])
  })

  it('keeps focus and playback on the same tracks when the copy lands above them', () => {
    state().loadQueueTracks(1, saved)
    state().loadQueueTracks(2, other)
    state().playQueueTrackAt(2, 1) // y
    state().setQueueFocus(2, 2) // z

    state().copyQueueTrack(1, 'a', 2, 1) // x a y z

    expect(state().queue2.playingIndex).toBe(2)
    expect(state().queue2.focusIndex).toBe(3)
    expect(state().queue2.playing).toBe(true)

    state().copyQueueTrack(1, 'b', 2, 4) // after everything: nothing above it moves
    expect(state().queue2.playingIndex).toBe(2)
    expect(state().queue2.focusIndex).toBe(3)
  })

  it('is an unsaved change for a deck bound to a playlist, like any added track', () => {
    state().loadQueueTracks(1, other)
    state().loadQueueTracks(2, saved, 'set')

    state().copyQueueTrack(1, 'x', 2, 1)

    expect(queueTracksDifferFromSaved(state().queue2)).toBe(true)
    // The tracks the playlist holds are still in its order: only the addition is new.
    expect(queueOrderDiffersFromSaved(state().queue2)).toBe(false)
  })

  it('does nothing for a track the source deck does not hold, or within one deck', () => {
    state().loadQueueTracks(1, saved)
    state().loadQueueTracks(2, other)
    const before = state().queue2

    state().copyQueueTrack(1, 'gone', 2)
    state().copyQueueTrack(2, 'x', 2)

    expect(state().queue2).toBe(before)
  })
})

describe('setTrackNote across decks', () => {
  it('updates the same entry in the other deck when both hold the same playlist', () => {
    state().loadQueueTracks(1, saved, 'set')
    state().loadQueueTracks(2, saved, 'set')
    state().sortQueueTracks(2, 'desc') // same entries, another order

    state().setTrackNote(1, 0, 'play after the speech')

    expect(state().queue1.tracks[0]).toMatchObject({ id: 'a', note: 'play after the speech' })
    expect(state().queue2.tracks.find((track) => track.id === 'a')?.note).toBe(
      'play after the speech'
    )
    expect(state().queue2.tracks.find((track) => track.id === 'b')?.note).toBe('opener')
  })

  it('leaves the other deck alone when it holds a different playlist with the same ids', () => {
    state().loadQueueTracks(1, saved, 'set')
    state().loadQueueTracks(2, saved, 'copy of set')

    state().setTrackNote(1, 0, 'only in "set"')

    expect(state().queue2.tracks[0].note).toBeUndefined()
  })

  it('leaves the other deck alone for two ad hoc queues', () => {
    state().loadQueueTracks(1, saved)
    state().loadQueueTracks(2, saved)

    state().setTrackNote(1, 0, 'deck A only')

    expect(state().queue2.tracks[0].note).toBeUndefined()
  })
})

describe('saved playlist bookkeeping', () => {
  it('queueSaved binds the deck to the name and clears its unsaved changes', () => {
    state().addQueueTrack(1, '/music/a.mp3')
    state().addQueueTrack(1, '/music/b.mp3')

    state().queueSaved(1, 'new set')

    expect(state().queue1.loadedPlaylistName).toBe('new set')
    expect(queueHasUnsavedChanges(state().queue1)).toBe(false)
  })

  it('queueSaved under another name rebinds only the saving deck', () => {
    state().loadQueueTracks(1, saved, 'set')
    state().loadQueueTracks(2, saved, 'set')

    state().queueSaved(1, 'set v2')

    expect(state().queue1.loadedPlaylistName).toBe('set v2')
    expect(state().queue2.loadedPlaylistName).toBe('set')
    expect(queueHasUnsavedChanges(state().queue2)).toBe(false)
  })

  it('queueSaved over a playlist the other deck holds marks that deck as differing from it', () => {
    state().loadQueueTracks(1, saved, 'set')
    state().loadQueueTracks(2, saved, 'set')
    state().removeQueueTrack(1, 2)

    state().queueSaved(1, 'set')

    expect(queueHasUnsavedChanges(state().queue1)).toBe(false)
    // Deck B still holds the three tracks; the saved playlist now has two.
    expect(queueHasUnsavedChanges(state().queue2)).toBe(true)
  })

  it('playlistRenamed moves every deck bound to the old name to the new one', () => {
    state().loadQueueTracks(1, saved, 'set')
    state().loadQueueTracks(2, saved, 'set')

    state().playlistRenamed('set', 'saturday')

    expect(state().queue1.loadedPlaylistName).toBe('saturday')
    expect(state().queue2.loadedPlaylistName).toBe('saturday')
  })

  it('playlistRenamed unbinds a deck holding the playlist the rename replaced', () => {
    state().loadQueueTracks(1, saved, 'set')
    state().loadQueueTracks(2, [{ id: 'z', filePath: '/music/z.mp3' }], 'old saturday')

    state().playlistRenamed('set', 'old saturday')

    expect(state().queue1.loadedPlaylistName).toBe('old saturday')
    expect(state().queue2.loadedPlaylistName).toBeNull()
    expect(state().queue2.tracks).toHaveLength(1)
  })

  // Regression: a playlist deleted while loaded stayed bound, and the deck's next automatic
  // save created the file again.
  it('playlistDeleted unbinds the decks holding it and keeps their tracks', () => {
    state().loadQueueTracks(1, saved, 'set')
    state().loadQueueTracks(2, saved, 'other')
    state().playQueueTrackAt(1, 1)

    state().playlistDeleted('set')

    expect(state().queue1.loadedPlaylistName).toBeNull()
    expect(ids(state().queue1)).toEqual(['a', 'b', 'c'])
    expect(state().queue1.playing).toBe(true)
    expect(queueHasUnsavedChanges(state().queue1)).toBe(false)
    expect(state().queue2.loadedPlaylistName).toBe('other')
  })
})

describe('queueTrackFailed', () => {
  beforeEach(() => {
    state().loadQueueTracks(1, saved, 'set')
    state().playQueueTrackAt(1, 0)
  })

  it('without advance, stops on the failed track', () => {
    state().queueTrackFailed(1, 'a', false)

    expect(state().queue1).toMatchObject({ playing: false, playingIndex: 0, focusIndex: 0 })
  })

  it('with advance, moves on to the next track and takes focus along', () => {
    state().queueTrackFailed(1, 'a', true)

    expect(state().queue1).toMatchObject({ playing: true, playingIndex: 1, focusIndex: 1 })
  })

  it('with advance, leaves focus where the operator put it', () => {
    state().setQueueFocus(1, 2)

    state().queueTrackFailed(1, 'a', true)

    expect(state().queue1).toMatchObject({ playingIndex: 1, focusIndex: 2 })
  })

  it('with advance on the last track, stops even on repeat-queue', () => {
    useAppStore.setState((current) => ({ queue1: { ...current.queue1, repeatMode: 'queue' } }))
    state().playQueueTrackAt(1, 2)

    state().queueTrackFailed(1, 'c', true)

    expect(state().queue1).toMatchObject({ playing: false, playingIndex: 2 })
  })

  it('is ignored when that track is no longer the playing one', () => {
    state().playQueueTrackAt(1, 1)

    state().queueTrackFailed(1, 'a', true)

    expect(state().queue1).toMatchObject({ playing: true, playingIndex: 1 })
  })
})

describe('setTrackErrors', () => {
  it('sets and clears errors per file, leaving the others', () => {
    state().setTrackErrors({ '/a.mp3': 'file not found', '/b.mp3': 'file not found' })
    state().setTrackErrors({ '/a.mp3': null })

    expect(state().trackErrors).toEqual({ '/b.mp3': 'file not found' })
  })

  it('keeps the same object when nothing changes, so nothing re-renders', () => {
    state().setTrackErrors({ '/a.mp3': 'file not found' })
    const before = state().trackErrors

    state().setTrackErrors({ '/a.mp3': 'file not found', '/never-flagged.mp3': null })

    expect(state().trackErrors).toBe(before)
  })
})

describe('notices', () => {
  it('pushNotice appends, and dismissNotice removes by id', () => {
    state().pushNotice({ kind: 'error', message: 'first' })
    state().pushNotice({ kind: 'info', message: 'second' })
    const [first] = state().notices

    state().dismissNotice(first.id)

    expect(state().notices.map((notice) => notice.message)).toEqual(['second'])
  })

  it('a notice with the same key replaces the previous one and counts the repeats', () => {
    state().pushNotice({ kind: 'error', key: 'deck-a', message: 'cannot play "x"' })
    const firstId = state().notices[0].id
    state().pushNotice({ kind: 'error', key: 'deck-a', message: 'cannot play "y"' })

    expect(state().notices).toHaveLength(1)
    expect(state().notices[0]).toMatchObject({ message: 'cannot play "y"', count: 2 })
    // A new id: the display restarts its countdown for the latest occurrence.
    expect(state().notices[0].id).not.toBe(firstId)
  })

  it('without a key, the same message of the same kind is one notice', () => {
    state().pushNotice({ kind: 'error', message: 'Disk full' })
    state().pushNotice({ kind: 'error', message: 'Disk full' })

    expect(state().notices).toHaveLength(1)
    expect(state().notices[0].count).toBe(2)
  })

  it('keeps only the most recent notices', () => {
    for (let i = 1; i <= 6; i++) {
      state().pushNotice({ kind: 'info', message: `notice ${i}` })
    }

    expect(state().notices.map((notice) => notice.message)).toEqual([
      'notice 3',
      'notice 4',
      'notice 5',
      'notice 6'
    ])
  })

  it('clearNotice removes the notice with that key and ignores an unknown key', () => {
    state().pushNotice({ kind: 'warning', key: 'mic-input', message: 'mic unavailable' })
    const before = state().notices

    state().clearNotice('something-else')
    expect(state().notices).toBe(before)

    state().clearNotice('mic-input')
    expect(state().notices).toEqual([])
  })
})

describe('loadPreset', () => {
  // Regression: the store's pads were rebuilt from the preset's own keys, so a preset missing
  // a pad removed it from the store and every component reading that pad threw.
  it('keeps every pad in the store when the preset lacks some', () => {
    const partial = {
      'deck1-loop-in': { ...DEFAULT_PAD_ENTRY, filePath: '/s/thunder.wav', sampleName: 'Thunder' }
    } as unknown as Preset['pads']

    state().loadPreset(partial, DEFAULT_MIXER)

    expect(Object.keys(state().pads).sort()).toEqual([...ALL_PAD_IDS].sort())
    expect(state().pads['deck1-loop-in']).toMatchObject({ sampleName: 'Thunder', playing: false })
    expect(state().pads['deck2-extra-3']).toMatchObject({ ...DEFAULT_PAD_ENTRY, pressed: false })
  })
})
