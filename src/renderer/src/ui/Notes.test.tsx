// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import Notes from './Notes'
import { flushQueueNotes } from '../lib/flushQueueNotes'
import { useAppStore } from '../store/appStore'

afterEach(cleanup)

let writePlaylist: ReturnType<typeof vi.fn>

beforeEach(() => {
  writePlaylist = vi.fn(() => Promise.resolve())
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: { writePlaylist }
  })

  useAppStore.setState({
    lastFocusedChannel: null,
    queue1: {
      tracks: [],
      focusIndex: null,
      playingIndex: null,
      playing: false,
      repeatMode: 'off',
      loadedPlaylistName: null
    },
    queue2: {
      tracks: [],
      focusIndex: null,
      playingIndex: null,
      playing: false,
      repeatMode: 'off',
      loadedPlaylistName: null
    }
  })
})

describe('Notes', () => {
  it('shows a disabled placeholder textarea when nothing is focused', () => {
    render(<Notes />)

    const textarea = screen.getByRole('textbox', { name: /track notes/i })
    expect(textarea).toBeDisabled()
    expect(textarea).toHaveValue('')
  })

  it('shows the focused track name and its existing note', () => {
    useAppStore.setState({
      lastFocusedChannel: 1,
      queue1: {
        tracks: [{ filePath: '/music/kick.wav', note: 'great opener' }],
        focusIndex: 0,
        playingIndex: null,
        playing: false,
        repeatMode: 'off',
        loadedPlaylistName: 'road-trip'
      }
    })
    render(<Notes />)

    expect(screen.getByText('kick')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: /track notes/i })).toHaveValue('great opener')
  })

  it('typing calls setTrackNote immediately (not just on blur)', async () => {
    useAppStore.setState({
      lastFocusedChannel: 1,
      queue1: {
        tracks: [{ filePath: '/music/kick.wav' }],
        focusIndex: 0,
        playingIndex: null,
        playing: false,
        repeatMode: 'off',
        loadedPlaylistName: null
      }
    })
    const user = userEvent.setup()
    render(<Notes />)

    await user.type(screen.getByRole('textbox', { name: /track notes/i }), 'hi')

    expect(useAppStore.getState().queue1.tracks[0].note).toBe('hi')
  })

  it('blurring the textarea writes the playlist back when loadedPlaylistName is set', async () => {
    useAppStore.setState({
      lastFocusedChannel: 1,
      queue1: {
        tracks: [{ filePath: '/music/kick.wav', note: 'x' }],
        focusIndex: 0,
        playingIndex: null,
        playing: false,
        repeatMode: 'off',
        loadedPlaylistName: 'road-trip'
      }
    })
    const user = userEvent.setup()
    render(<Notes />)

    await user.click(screen.getByRole('textbox', { name: /track notes/i }))
    await user.tab()

    expect(writePlaylist).toHaveBeenCalledWith('road-trip', {
      tracks: [{ filePath: '/music/kick.wav', note: 'x' }]
    })
  })

  it('blurring does not write anything when the queue has no loadedPlaylistName', async () => {
    useAppStore.setState({
      lastFocusedChannel: 1,
      queue1: {
        tracks: [{ filePath: '/music/kick.wav', note: 'x' }],
        focusIndex: 0,
        playingIndex: null,
        playing: false,
        repeatMode: 'off',
        loadedPlaylistName: null
      }
    })
    const user = userEvent.setup()
    render(<Notes />)

    await user.click(screen.getByRole('textbox', { name: /track notes/i }))
    await user.tab()

    expect(writePlaylist).not.toHaveBeenCalled()
  })

  it('the same file shows a different note when loaded into different playlists on each deck', () => {
    useAppStore.setState({
      lastFocusedChannel: 1,
      queue1: {
        tracks: [{ filePath: '/music/kick.wav', note: 'note in playlist A' }],
        focusIndex: 0,
        playingIndex: null,
        playing: false,
        repeatMode: 'off',
        loadedPlaylistName: 'road-trip'
      },
      queue2: {
        tracks: [{ filePath: '/music/kick.wav', note: 'note in playlist B' }],
        focusIndex: 0,
        playingIndex: null,
        playing: false,
        repeatMode: 'off',
        loadedPlaylistName: 'chill'
      }
    })
    const { rerender } = render(<Notes />)
    expect(screen.getByRole('textbox', { name: /track notes/i })).toHaveValue('note in playlist A')

    useAppStore.setState({ lastFocusedChannel: 2 })
    rerender(<Notes />)
    expect(screen.getByRole('textbox', { name: /track notes/i })).toHaveValue('note in playlist B')
  })

  it('flushQueueNotes writes the queue back when loadedPlaylistName is set', async () => {
    useAppStore.setState({
      queue1: {
        tracks: [{ filePath: '/music/kick.wav', note: 'x' }],
        focusIndex: 0,
        playingIndex: null,
        playing: false,
        repeatMode: 'off',
        loadedPlaylistName: 'road-trip'
      }
    })

    await flushQueueNotes(1)

    expect(writePlaylist).toHaveBeenCalledWith('road-trip', {
      tracks: [{ filePath: '/music/kick.wav', note: 'x' }]
    })
  })

  it('flushQueueNotes does nothing for a queue with no loadedPlaylistName', async () => {
    await flushQueueNotes(2)

    expect(writePlaylist).not.toHaveBeenCalled()
  })
})
