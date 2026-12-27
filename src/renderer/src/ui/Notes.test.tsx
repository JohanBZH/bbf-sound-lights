// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import Notes from './Notes'
import { NOTE_SAVE_DELAY_MS, flushPendingNoteSaves } from '../playlist/playlistController'
import { useAppStore, type PlaylistQueueState } from '../store/appStore'

let setPlaylistTrackNote: ReturnType<typeof vi.fn>
let writePlaylist: ReturnType<typeof vi.fn>

const queue = (overrides: Partial<PlaylistQueueState>): PlaylistQueueState => ({
  tracks: [],
  focusIndex: null,
  playingIndex: null,
  playing: false,
  repeatMode: 'off',
  loadedPlaylistName: null,
  ...overrides
})

beforeEach(() => {
  setPlaylistTrackNote = vi.fn(() => Promise.resolve())
  writePlaylist = vi.fn(() => Promise.resolve())
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: { setPlaylistTrackNote, writePlaylist }
  })

  useAppStore.setState({
    lastFocusedChannel: null,
    queue1: queue({}),
    queue2: queue({}),
    notices: []
  })
})

afterEach(async () => {
  await flushPendingNoteSaves()
  cleanup()
  vi.useRealTimers()
})

const notesField = (): HTMLElement => screen.getByRole('textbox', { name: /track notes/i })

describe('Notes', () => {
  it('shows a disabled placeholder textarea when nothing is focused', () => {
    render(<Notes />)

    expect(notesField()).toBeDisabled()
    expect(notesField()).toHaveValue('')
  })

  it('shows the focused track name and its existing note', () => {
    useAppStore.setState({
      lastFocusedChannel: 1,
      queue1: queue({
        tracks: [{ id: 'k', filePath: '/music/kick.wav', note: 'great opener' }],
        focusIndex: 0,
        loadedPlaylistName: 'road-trip'
      })
    })
    render(<Notes />)

    expect(screen.getByText('kick')).toBeInTheDocument()
    expect(notesField()).toHaveValue('great opener')
  })

  it('typing updates the note in the store immediately (not just on blur)', async () => {
    useAppStore.setState({
      lastFocusedChannel: 1,
      queue1: queue({ tracks: [{ id: 'k', filePath: '/music/kick.wav' }], focusIndex: 0 })
    })
    const user = userEvent.setup()
    render(<Notes />)

    await user.type(notesField(), 'hi')

    expect(useAppStore.getState().queue1.tracks[0].note).toBe('hi')
  })

  it('leaving the field saves the note to the saved playlist at once, as a patch on that entry', async () => {
    useAppStore.setState({
      lastFocusedChannel: 1,
      queue1: queue({
        tracks: [
          { id: 'k', filePath: '/music/kick.wav' },
          { id: 's', filePath: '/music/snare.wav', note: 'untouched' }
        ],
        focusIndex: 0,
        loadedPlaylistName: 'road-trip'
      })
    })
    const user = userEvent.setup()
    render(<Notes />)

    await user.type(notesField(), 'x')
    await user.tab()

    expect(setPlaylistTrackNote).toHaveBeenCalledTimes(1)
    expect(setPlaylistTrackNote).toHaveBeenCalledWith('road-trip', 'k', 'x')
    // Never the whole list: that is what used to carry unsaved removals into the file.
    expect(writePlaylist).not.toHaveBeenCalled()
  })

  it('a pause in typing saves the note without leaving the field', () => {
    vi.useFakeTimers()
    useAppStore.setState({
      lastFocusedChannel: 1,
      queue1: queue({
        tracks: [{ id: 'k', filePath: '/music/kick.wav' }],
        focusIndex: 0,
        loadedPlaylistName: 'road-trip'
      })
    })
    render(<Notes />)

    fireEvent.change(notesField(), { target: { value: 'play this after the speech' } })
    expect(setPlaylistTrackNote).not.toHaveBeenCalled()

    vi.advanceTimersByTime(NOTE_SAVE_DELAY_MS)

    expect(setPlaylistTrackNote).toHaveBeenCalledWith(
      'road-trip',
      'k',
      'play this after the speech'
    )
  })

  it('leaving the field without having typed writes nothing', async () => {
    useAppStore.setState({
      lastFocusedChannel: 1,
      queue1: queue({
        tracks: [{ id: 'k', filePath: '/music/kick.wav', note: 'x' }],
        focusIndex: 0,
        loadedPlaylistName: 'road-trip'
      })
    })
    const user = userEvent.setup()
    render(<Notes />)

    await user.click(notesField())
    await user.tab()

    expect(setPlaylistTrackNote).not.toHaveBeenCalled()
  })

  it('writes nothing for a queue that is not bound to a saved playlist', async () => {
    useAppStore.setState({
      lastFocusedChannel: 1,
      queue1: queue({ tracks: [{ id: 'k', filePath: '/music/kick.wav' }], focusIndex: 0 })
    })
    const user = userEvent.setup()
    render(<Notes />)

    await user.type(notesField(), 'kept in the deck')
    await user.tab()

    expect(useAppStore.getState().queue1.tracks[0].note).toBe('kept in the deck')
    expect(setPlaylistTrackNote).not.toHaveBeenCalled()
  })

  it('the same file shows a different note when loaded into different playlists on each deck', () => {
    useAppStore.setState({
      lastFocusedChannel: 1,
      queue1: queue({
        tracks: [{ id: 'k', filePath: '/music/kick.wav', note: 'note in playlist A' }],
        focusIndex: 0,
        loadedPlaylistName: 'road-trip'
      }),
      queue2: queue({
        tracks: [{ id: 'k', filePath: '/music/kick.wav', note: 'note in playlist B' }],
        focusIndex: 0,
        loadedPlaylistName: 'chill'
      })
    })
    const { rerender } = render(<Notes />)
    expect(notesField()).toHaveValue('note in playlist A')

    useAppStore.setState({ lastFocusedChannel: 2 })
    rerender(<Notes />)
    expect(notesField()).toHaveValue('note in playlist B')
  })

  // Regression: with one playlist on both decks, each deck saved its own whole copy of the
  // list. A note typed on deck A was overwritten by deck B's stale copy, or the two writes
  // collided and corrupted the file.
  it('with one playlist on both decks, a note typed on one shows on the other and is saved once', async () => {
    const tracks = [{ id: 'k', filePath: '/music/kick.wav' }]
    useAppStore.setState({
      lastFocusedChannel: 1,
      queue1: queue({ tracks, focusIndex: 0, loadedPlaylistName: 'road-trip' }),
      queue2: queue({ tracks, focusIndex: 0, loadedPlaylistName: 'road-trip' })
    })
    const user = userEvent.setup()
    const { rerender } = render(<Notes />)

    await user.type(notesField(), 'x')
    await user.tab()

    expect(useAppStore.getState().queue2.tracks[0].note).toBe('x')
    expect(setPlaylistTrackNote).toHaveBeenCalledTimes(1)

    useAppStore.setState({ lastFocusedChannel: 2 })
    rerender(<Notes />)
    expect(notesField()).toHaveValue('x')
  })
})
