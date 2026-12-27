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
let renamePlaylist: ReturnType<typeof vi.fn>
let findMissingFiles: ReturnType<typeof vi.fn>

const fakePlaylist: Playlist = { tracks: [{ id: 't1', filePath: '/music/a.mp3' }] }

beforeEach(() => {
  listPlaylists = vi.fn(() => Promise.resolve<string[]>(['road-trip', 'chill']))
  readPlaylist = vi.fn(() => Promise.resolve(fakePlaylist))
  writePlaylist = vi.fn(() => Promise.resolve())
  deletePlaylist = vi.fn(() => Promise.resolve())
  renamePlaylist = vi.fn(() => Promise.resolve())
  findMissingFiles = vi.fn(() => Promise.resolve<string[]>([]))

  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      listPlaylists,
      readPlaylist,
      writePlaylist,
      deletePlaylist,
      renamePlaylist,
      findMissingFiles
    }
  })

  useAppStore.setState({
    notices: [],
    trackErrors: {},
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

    await waitFor(() =>
      expect(useAppStore.getState().queue1.tracks).toEqual([{ id: 't1', filePath: '/music/a.mp3' }])
    )
    expect(readPlaylist).toHaveBeenCalledWith('road-trip')
    // The deck is bound to the playlist it was loaded from: that is what auto-save targets.
    expect(useAppStore.getState().queue1.loadedPlaylistName).toBe('road-trip')
    expect(useAppStore.getState().queue2.tracks).toEqual([])
  })

  it('loading into Deck B replaces channel 2 queue tracks, not channel 1', async () => {
    const user = userEvent.setup()
    render(<PlaylistLibrary />)
    await waitFor(() => expect(listPlaylists).toHaveBeenCalled())

    await user.click(screen.getByTestId('playlist-row-chill'))
    await user.click(screen.getByRole('button', { name: /load into deck b/i }))

    await waitFor(() =>
      expect(useAppStore.getState().queue2.tracks).toEqual([{ id: 't1', filePath: '/music/a.mp3' }])
    )
    expect(readPlaylist).toHaveBeenCalledWith('chill')
    expect(useAppStore.getState().queue1.tracks).toEqual([])
  })

  it('a playlist that cannot be read is reported, and the deck keeps what it had', async () => {
    readPlaylist.mockRejectedValue(
      new Error('The playlist "road-trip" is damaged and cannot be read.')
    )
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const user = userEvent.setup()
    render(<PlaylistLibrary />)
    await waitFor(() => expect(listPlaylists).toHaveBeenCalled())

    await user.click(screen.getByTestId('playlist-row-road-trip'))
    await user.click(screen.getByRole('button', { name: /load into deck a/i }))

    await waitFor(() => expect(useAppStore.getState().notices).toHaveLength(1))
    expect(useAppStore.getState().notices[0].message).toContain('is damaged and cannot be read')
    expect(useAppStore.getState().queue1.tracks).toEqual([])
    consoleError.mockRestore()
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

    // Not just "a textbox": the search field of the list is one too.
    expect(screen.getByDisplayValue('road-trip')).toBeInTheDocument()
  })

  it('committing a rename moves the playlist in the main process and rebinds the deck holding it', async () => {
    useAppStore.getState().loadQueueTracks(1, fakePlaylist.tracks, 'road-trip')
    const user = userEvent.setup()
    render(<PlaylistLibrary />)
    await waitFor(() => expect(screen.getByTestId('playlist-row-road-trip')).toBeInTheDocument())

    await user.click(screen.getByTestId('playlist-row-road-trip-edit'))
    const input = screen.getByDisplayValue('road-trip')
    await user.clear(input)
    await user.type(input, 'renamed{Enter}')

    await waitFor(() => expect(renamePlaylist).toHaveBeenCalledWith('road-trip', 'renamed', false))
    // One rename, not "write a copy, then delete the original".
    expect(writePlaylist).not.toHaveBeenCalled()
    expect(deletePlaylist).not.toHaveBeenCalled()
    await waitFor(() => expect(useAppStore.getState().queue1.loadedPlaylistName).toBe('renamed'))
  })

  // Regression: renaming onto an existing name silently replaced that playlist.
  it('renaming onto the name of another playlist asks before replacing it', async () => {
    const user = userEvent.setup()
    render(<PlaylistLibrary />)
    await waitFor(() => expect(screen.getByTestId('playlist-row-road-trip')).toBeInTheDocument())

    await user.click(screen.getByTestId('playlist-row-road-trip-edit'))
    const input = screen.getByDisplayValue('road-trip')
    await user.clear(input)
    await user.type(input, 'chill{Enter}')

    expect(await screen.findByText(/a playlist named "chill" already exists/i)).toBeInTheDocument()
    expect(renamePlaylist).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: /^replace$/i }))
    await waitFor(() => expect(renamePlaylist).toHaveBeenCalledWith('road-trip', 'chill', true))
  })

  it('a name that cannot be a file name is refused in the dialog, with the reason', async () => {
    const user = userEvent.setup()
    render(<PlaylistLibrary />)
    await waitFor(() => expect(screen.getByTestId('playlist-row-road-trip')).toBeInTheDocument())

    await user.click(screen.getByTestId('playlist-row-road-trip-edit'))
    const input = screen.getByDisplayValue('road-trip')
    await user.clear(input)
    await user.type(input, 'AC/DC night{Enter}')

    expect(screen.getByRole('alert')).toHaveTextContent(/cannot contain/i)
    expect(renamePlaylist).not.toHaveBeenCalled()
  })

  // Regression: a playlist deleted while loaded in a deck stayed bound to it, and the deck's
  // next automatic save created the file again.
  it('deleting a playlist unbinds the deck that holds it', async () => {
    useAppStore.getState().loadQueueTracks(2, fakePlaylist.tracks, 'road-trip')
    const user = userEvent.setup()
    render(<PlaylistLibrary />)
    await waitFor(() => expect(screen.getByTestId('playlist-row-road-trip')).toBeInTheDocument())

    await user.click(screen.getByTestId('playlist-row-road-trip-delete'))
    await user.click(screen.getByRole('button', { name: /^delete$/i }))

    await waitFor(() => expect(useAppStore.getState().queue2.loadedPlaylistName).toBeNull())
    expect(useAppStore.getState().queue2.tracks).toHaveLength(1)
  })
})
