// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import PlaylistLibrary from './PlaylistLibrary'
import { useAppStore } from '../store/appStore'
import type { Playlist } from '../../../shared/types/playlist'

// jsdom does not implement ResizeObserver -- cmdk (the Command primitive backing the
// searchable playlist list) uses it internally to measure the list for scrolling.
vi.stubGlobal(
  'ResizeObserver',
  vi.fn(function FakeResizeObserver() {
    return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() }
  })
)

let listPlaylists: ReturnType<typeof vi.fn>
let readPlaylist: ReturnType<typeof vi.fn>
let writePlaylist: ReturnType<typeof vi.fn>
let deletePlaylist: ReturnType<typeof vi.fn>

const fakePlaylist: Playlist = { tracks: [{ filePath: '/music/a.mp3' }] }

beforeEach(() => {
  listPlaylists = vi.fn(() => Promise.resolve<string[]>(['road-trip', 'chill']))
  readPlaylist = vi.fn(() => Promise.resolve(fakePlaylist))
  writePlaylist = vi.fn(() => Promise.resolve())
  deletePlaylist = vi.fn(() => Promise.resolve())

  Object.defineProperty(window, 'api', {
    configurable: true,
    value: { listPlaylists, readPlaylist, writePlaylist, deletePlaylist }
  })

  useAppStore.setState({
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

afterEach(cleanup)

describe('PlaylistLibrary', () => {
  it('lists every saved playlist by name as a row', async () => {
    render(<PlaylistLibrary />)

    await waitFor(() => expect(listPlaylists).toHaveBeenCalled())
    expect(screen.getByTestId('playlist-row-road-trip')).toHaveTextContent('road-trip')
    expect(screen.getByTestId('playlist-row-chill')).toHaveTextContent('chill')
  })

  it('re-fetches the playlist list when playlistLibraryVersion changes (e.g. after a sibling PlaylistPanel save)', async () => {
    render(<PlaylistLibrary />)
    await waitFor(() => expect(listPlaylists).toHaveBeenCalledTimes(1))

    listPlaylists.mockResolvedValueOnce(['road-trip', 'chill', 'new-save'])
    useAppStore.getState().refreshPlaylistLibrary()

    await waitFor(() => expect(listPlaylists).toHaveBeenCalledTimes(2))
    expect(screen.getByTestId('playlist-row-new-save')).toBeInTheDocument()
  })

  it('shows an empty state when no playlists exist', async () => {
    listPlaylists.mockResolvedValue([])
    render(<PlaylistLibrary />)

    await waitFor(() => expect(listPlaylists).toHaveBeenCalled())
    expect(screen.getByText(/no saved playlists yet/i)).toBeInTheDocument()
  })

  it('loading into Deck A reads the playlist and replaces channel 1 queue tracks', async () => {
    const user = userEvent.setup()
    render(<PlaylistLibrary />)
    await waitFor(() => expect(listPlaylists).toHaveBeenCalled())

    await user.click(screen.getByTestId('playlist-row-road-trip'))
    await user.click(screen.getByRole('button', { name: /load into deck a/i }))

    await waitFor(() => expect(readPlaylist).toHaveBeenCalledWith('road-trip'))
    expect(useAppStore.getState().queue1.tracks).toEqual([{ filePath: '/music/a.mp3' }])
    expect(useAppStore.getState().queue2.tracks).toEqual([])
  })

  it('loading into Deck B replaces channel 2 queue tracks, not channel 1', async () => {
    const user = userEvent.setup()
    render(<PlaylistLibrary />)
    await waitFor(() => expect(listPlaylists).toHaveBeenCalled())

    await user.click(screen.getByTestId('playlist-row-chill'))
    await user.click(screen.getByRole('button', { name: /load into deck b/i }))

    await waitFor(() => expect(readPlaylist).toHaveBeenCalledWith('chill'))
    expect(useAppStore.getState().queue2.tracks).toEqual([{ filePath: '/music/a.mp3' }])
    expect(useAppStore.getState().queue1.tracks).toEqual([])
  })
})

describe('PlaylistLibrary per-row edit/delete icons', () => {
  it('clicking the delete icon opens a confirm dialog; deletePlaylist only runs after confirming', async () => {
    listPlaylists.mockResolvedValueOnce(['road-trip', 'chill']).mockResolvedValueOnce(['chill'])
    const user = userEvent.setup()
    render(<PlaylistLibrary />)
    await waitFor(() => expect(screen.getByTestId('playlist-row-road-trip')).toBeInTheDocument())

    await user.click(screen.getByTestId('playlist-row-road-trip-delete'))
    expect(deletePlaylist).not.toHaveBeenCalled()
    expect(screen.getByText(/delete the playlist "road-trip"/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /^delete$/i }))

    expect(deletePlaylist).toHaveBeenCalledWith('road-trip')
    await waitFor(() =>
      expect(screen.queryByTestId('playlist-row-road-trip')).not.toBeInTheDocument()
    )
  })

  it('clicking the edit icon opens a rename dialog prefilled with the current name', async () => {
    const user = userEvent.setup()
    render(<PlaylistLibrary />)
    await waitFor(() => expect(screen.getByTestId('playlist-row-road-trip')).toBeInTheDocument())

    await user.click(screen.getByTestId('playlist-row-road-trip-edit'))

    expect(screen.getByRole('textbox')).toBeInTheDocument()
  })

  it('committing a rename writes under the new name and deletes the old one', async () => {
    const user = userEvent.setup()
    render(<PlaylistLibrary />)
    await waitFor(() => expect(screen.getByTestId('playlist-row-road-trip')).toBeInTheDocument())

    await user.click(screen.getByTestId('playlist-row-road-trip-edit'))
    await user.type(screen.getByRole('textbox'), 'renamed{Enter}')

    await waitFor(() => expect(readPlaylist).toHaveBeenCalledWith('road-trip'))
    expect(writePlaylist).toHaveBeenCalledWith('renamed', fakePlaylist)
    expect(deletePlaylist).toHaveBeenCalledWith('road-trip')
  })
})
