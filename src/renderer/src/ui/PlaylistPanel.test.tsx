// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import PlaylistPanel from './PlaylistPanel'
import { useAppStore } from '../store/appStore'
import { trackName } from '../lib/trackName'
import { QUEUE_TRACK_DRAG_TYPE } from '../lib/trackDrag'

const seekMock = vi.fn()
vi.mock('../audio/trackPlayer', () => ({
  seek: (channel: 1 | 2, seconds: number) => seekMock(channel, seconds)
}))

// The real function behind a spy: every track row calls it while rendering, so its call count
// tells whether the rows were rendered again (see "rendering cost" at the end of this file).
vi.mock('../lib/trackName', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/trackName')>()
  return { trackName: vi.fn(actual.trackName) }
})

let writePlaylist: ReturnType<typeof vi.fn>
let listPlaylists: ReturnType<typeof vi.fn>
let getPathForFile: ReturnType<typeof vi.fn>
let setPlaylistTrackNote: ReturnType<typeof vi.fn>

beforeEach(() => {
  writePlaylist = vi.fn(() => Promise.resolve())
  listPlaylists = vi.fn(() => Promise.resolve<string[]>([]))
  getPathForFile = vi.fn((file: File) => (file as unknown as { name: string }).name)
  seekMock.mockClear()

  setPlaylistTrackNote = vi.fn(() => Promise.resolve())

  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      writePlaylist,
      listPlaylists,
      getPathForFile,
      setPlaylistTrackNote
    }
  })

  useAppStore.setState({
    notices: [],
    trackErrors: {},
    queue1: {
      tracks: [
        { id: 'k', filePath: '/music/kick.wav' },
        { id: 's', filePath: '/music/snare.mp3' }
      ],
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
    },
    trackDurations: { '/music/kick.wav': 65 },
    trackPositions: {}
  })
})

afterEach(cleanup)

// A save is asynchronous (it waits for pending notes, then for the main process). A test that
// says "nothing was written" has to let such a save happen first, or it proves nothing.
const settle = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })

/** What a drop receives when the row holding `trackId` in deck `channel` was dragged. */
const rowDrag = (
  channel: 1 | 2,
  trackId: string
): { files: File[]; getData: (type: string) => string } => ({
  files: [],
  getData: (type) => (type === QUEUE_TRACK_DRAG_TYPE ? JSON.stringify({ channel, trackId }) : '')
})

describe('PlaylistPanel', () => {
  it('renders a row per queued track, name without extension, formatted length when known', () => {
    render(<PlaylistPanel channel={1} />)

    expect(screen.getByTestId('queue-track-row-0')).toHaveTextContent('kick')
    expect(screen.getByTestId('queue-track-row-0')).toHaveTextContent('1:05')
    expect(screen.getByTestId('queue-track-row-1')).toHaveTextContent('snare')
  })

  it('shows a placeholder for tracks with no known duration yet', () => {
    render(<PlaylistPanel channel={1} />)

    expect(screen.getByTestId('queue-track-row-1')).toHaveTextContent('--:--')
  })

  it('clicking a row gives it focus without forcing playback on', async () => {
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.click(screen.getByTestId('queue-track-row-1'))

    expect(useAppStore.getState().queue1.focusIndex).toBe(1)
    expect(useAppStore.getState().queue1.playing).toBe(false)
  })

  it('highlights the focused row distinctly from the actively-playing row', () => {
    useAppStore.getState().setQueueFocus(1, 0)
    useAppStore.setState((state) => ({ queue1: { ...state.queue1, playingIndex: 1 } }))
    render(<PlaylistPanel channel={1} />)

    expect(screen.getByTestId('queue-track-row-0')).toHaveAttribute('data-focused', 'true')
    expect(screen.getByTestId('queue-track-row-0')).toHaveAttribute('data-playing', 'false')
    expect(screen.getByTestId('queue-track-row-1')).toHaveAttribute('data-focused', 'false')
    expect(screen.getByTestId('queue-track-row-1')).toHaveAttribute('data-playing', 'true')
  })

  it('clicking the remove icon on a row removes it from the queue', async () => {
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.click(screen.getByTestId('queue-track-row-1-remove'))

    expect(useAppStore.getState().queue1.tracks).toMatchObject([{ filePath: '/music/kick.wav' }])
  })

  it('pressing Delete on a focused (DOM-focused) row removes it too', async () => {
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    const row = screen.getByTestId('queue-track-row-0')
    row.focus()
    await user.keyboard('{Delete}')

    expect(useAppStore.getState().queue1.tracks).toMatchObject([{ filePath: '/music/snare.mp3' }])
  })

  it('renders a single Play/Stop button, centered at the bottom, reflecting queue.playing', () => {
    useAppStore.setState((state) => ({
      queue1: { ...state.queue1, focusIndex: 0, playingIndex: 0, playing: true }
    }))
    render(<PlaylistPanel channel={1} />)

    expect(screen.getByRole('button', { name: /stop/i })).toBeInTheDocument()
  })

  it('clicking the single Play/Stop button toggles playback for the focused track', async () => {
    useAppStore.getState().setQueueFocus(1, 0)
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.click(screen.getByRole('button', { name: /^play$/i }))

    expect(useAppStore.getState().queue1.playingIndex).toBe(0)
    expect(useAppStore.getState().queue1.playing).toBe(true)
  })

  it('renders a seek bar reflecting the playing track position/duration and calls seek on change', () => {
    useAppStore.setState((state) => ({
      queue1: { ...state.queue1, focusIndex: 0, playingIndex: 0, playing: true },
      trackPositions: { '/music/kick.wav': 20 }
    }))
    render(<PlaylistPanel channel={1} />)

    const scrubber = screen.getByRole('slider', { name: /seek/i })
    expect(scrubber).toHaveValue('20')
    expect(scrubber).toHaveAttribute('max', '65')
  })

  it('dragging the seek bar calls trackPlayer.seek with the new position for this channel', async () => {
    useAppStore.setState((state) => ({
      queue1: { ...state.queue1, focusIndex: 0, playingIndex: 0, playing: true }
    }))
    render(<PlaylistPanel channel={1} />)

    const scrubber = screen.getByRole('slider', { name: /seek/i })
    fireEvent.change(scrubber, { target: { value: '30' } })

    expect(seekMock).toHaveBeenCalledWith(1, 30)
  })

  it('the seek bar is disabled when nothing is currently playing', () => {
    render(<PlaylistPanel channel={1} />)

    expect(screen.getByRole('slider', { name: /seek/i })).toBeDisabled()
  })

  it('the track list scrolls independently when it overflows the available space', () => {
    render(<PlaylistPanel channel={1} />)

    const scrollContainer = screen.getByTestId('queue-track-row-0').closest('table')
      ?.parentElement as HTMLElement
    expect(scrollContainer).toHaveClass('overflow-auto')
    expect(scrollContainer).toHaveClass('min-h-0')
  })

  it('opens the save dialog and writes the current channel queue as a named playlist', async () => {
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.click(screen.getByRole('button', { name: /^save$/i }))
    await user.type(screen.getByRole('textbox'), 'my-queue')
    const saveButtons = screen.getAllByRole('button', { name: /^save$/i })
    await user.click(saveButtons[saveButtons.length - 1])

    await waitFor(() =>
      expect(writePlaylist).toHaveBeenCalledWith('my-queue', {
        tracks: [
          { id: 'k', filePath: '/music/kick.wav' },
          { id: 's', filePath: '/music/snare.mp3' }
        ]
      })
    )
    // The deck is now bound to what it saved: later note edits go to that playlist.
    await waitFor(() => expect(useAppStore.getState().queue1.loadedPlaylistName).toBe('my-queue'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('saving bumps playlistLibraryVersion so PlaylistLibrary (a sibling component) knows to refresh its list', async () => {
    const versionBefore = useAppStore.getState().playlistLibraryVersion
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.click(screen.getByRole('button', { name: /^save$/i }))
    await user.type(screen.getByRole('textbox'), 'my-queue')
    const saveButtons = screen.getAllByRole('button', { name: /^save$/i })
    await user.click(saveButtons[saveButtons.length - 1])

    await waitFor(() =>
      expect(useAppStore.getState().playlistLibraryVersion).toBe(versionBefore + 1)
    )
  })

  it('confirms before overwriting an existing playlist name', async () => {
    listPlaylists.mockResolvedValue(['my-queue'])
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.click(screen.getByRole('button', { name: /^save$/i }))
    await user.type(screen.getByRole('textbox'), 'my-queue{Enter}')

    expect(await screen.findByText(/already exists/i)).toBeInTheDocument()
    expect(writePlaylist).not.toHaveBeenCalled()
  })

  it('dropping multiple OS files adds every one of them to that channel queue, in order', async () => {
    render(<PlaylistPanel channel={1} />)
    const dropZone = screen.getByTestId('queue-drop-zone')

    const fileA = { name: '/music/a.mp3' } as unknown as File
    const fileB = { name: '/music/b.mp3' } as unknown as File
    const dataTransfer = { files: [fileA, fileB] }
    await act(async () => {
      dropZone.dispatchEvent(
        Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer })
      )
    })

    await waitFor(() =>
      expect(useAppStore.getState().queue1.tracks).toMatchObject([
        { filePath: '/music/kick.wav' },
        { filePath: '/music/snare.mp3' },
        { filePath: '/music/a.mp3' },
        { filePath: '/music/b.mp3' }
      ])
    )
  })

  it('dropping an in-app drag that carries a file path as plain text adds that file too', async () => {
    render(<PlaylistPanel channel={1} />)
    const dropZone = screen.getByTestId('queue-drop-zone')

    const dataTransfer = { files: [] as File[], getData: () => '/music/imported.wav' }
    await act(async () => {
      dropZone.dispatchEvent(
        Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer })
      )
    })

    await waitFor(() =>
      expect(useAppStore.getState().queue1.tracks).toMatchObject([
        { filePath: '/music/kick.wav' },
        { filePath: '/music/snare.mp3' },
        { filePath: '/music/imported.wav' }
      ])
    )
  })

  it('double-clicking a row launches it immediately (focus + playingIndex + playing together)', async () => {
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.dblClick(screen.getByTestId('queue-track-row-1'))

    expect(useAppStore.getState().queue1.focusIndex).toBe(1)
    expect(useAppStore.getState().queue1.playingIndex).toBe(1)
    expect(useAppStore.getState().queue1.playing).toBe(true)
  })

  it('pressing Enter on a focused row launches it', async () => {
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    screen.getByTestId('queue-track-row-0').focus()
    await user.keyboard('{Enter}')

    expect(useAppStore.getState().queue1.playingIndex).toBe(0)
    expect(useAppStore.getState().queue1.playing).toBe(true)
  })

  it('ArrowDown moves focus to the next row and DOM focus follows it', async () => {
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    screen.getByTestId('queue-track-row-0').focus()
    await user.keyboard('{ArrowDown}')

    expect(useAppStore.getState().queue1.focusIndex).toBe(1)
    expect(document.activeElement).toBe(screen.getByTestId('queue-track-row-1'))
  })

  it('ArrowUp moves focus to the previous row', async () => {
    useAppStore.getState().setQueueFocus(1, 1)
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    screen.getByTestId('queue-track-row-1').focus()
    await user.keyboard('{ArrowUp}')

    expect(useAppStore.getState().queue1.focusIndex).toBe(0)
  })

  it('spacebar toggles play/pause for the channel whose row currently has DOM focus', async () => {
    useAppStore.getState().setQueueFocus(1, 0)
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    screen.getByTestId('queue-track-row-0').focus()
    await user.keyboard(' ')

    expect(useAppStore.getState().queue1.playingIndex).toBe(0)
    expect(useAppStore.getState().queue1.playing).toBe(true)
  })

  it('spacebar does nothing when no row in this channel has focus', async () => {
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.keyboard(' ')

    expect(useAppStore.getState().queue1.playing).toBe(false)
  })

  it('Next is disabled at the last track, Previous is disabled at the first', () => {
    useAppStore.getState().playQueueTrackAt(1, 0)
    const { rerender } = render(<PlaylistPanel channel={1} />)

    expect(screen.getByRole('button', { name: /previous track/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /next track/i })).toBeEnabled()

    useAppStore.getState().playQueueTrackAt(1, 1)
    rerender(<PlaylistPanel channel={1} />)

    expect(screen.getByRole('button', { name: /previous track/i })).toBeEnabled()
    expect(screen.getByRole('button', { name: /next track/i })).toBeDisabled()
  })

  it('clicking Next skips to and plays the next track relative to what is playing', async () => {
    useAppStore.getState().playQueueTrackAt(1, 0)
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.click(screen.getByRole('button', { name: /next track/i }))

    expect(useAppStore.getState().queue1.playingIndex).toBe(1)
    expect(useAppStore.getState().queue1.playing).toBe(true)
  })

  it('clicking Previous skips to and plays the previous track, with no wraparound at the start', async () => {
    useAppStore.getState().playQueueTrackAt(1, 1)
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.click(screen.getByRole('button', { name: /previous track/i }))

    expect(useAppStore.getState().queue1.playingIndex).toBe(0)
    expect(useAppStore.getState().queue1.playing).toBe(true)
  })

  it('the Repeat button cycles off -> queue -> track -> off, updating its accessible label', async () => {
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.click(screen.getByRole('button', { name: /^repeat off$/i }))
    expect(screen.getByRole('button', { name: /^repeat queue$/i })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /^repeat queue$/i }))
    expect(screen.getByRole('button', { name: /^repeat track$/i })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /^repeat track$/i }))
    expect(screen.getByRole('button', { name: /^repeat off$/i })).toBeInTheDocument()
  })

  it('marks the track that will auto-play next with an indicator, distinct from the playing row', () => {
    useAppStore.getState().playQueueTrackAt(1, 0)
    render(<PlaylistPanel channel={1} />)

    expect(screen.getByTestId('queue-track-row-1-up-next')).toBeInTheDocument()
    expect(screen.queryByTestId('queue-track-row-0-up-next')).not.toBeInTheDocument()
  })

  it('shows no up-next indicator past the end of the queue when repeat is off', () => {
    useAppStore.getState().playQueueTrackAt(1, 1)
    render(<PlaylistPanel channel={1} />)

    expect(screen.queryByTestId('queue-track-row-0-up-next')).not.toBeInTheDocument()
    expect(screen.queryByTestId('queue-track-row-1-up-next')).not.toBeInTheDocument()
  })

  it('with repeatMode "queue", the up-next indicator wraps to the first row at the end of the queue', () => {
    useAppStore.getState().playQueueTrackAt(1, 1)
    useAppStore.getState().cycleRepeatMode(1)
    render(<PlaylistPanel channel={1} />)

    expect(screen.getByTestId('queue-track-row-0-up-next')).toBeInTheDocument()
  })

  it('a dragged row carries its deck and its track, not its position in the list', () => {
    render(<PlaylistPanel channel={1} />)
    const setData = vi.fn()

    fireEvent.dragStart(screen.getByTestId('queue-track-row-1'), { dataTransfer: { setData } })

    expect(setData).toHaveBeenCalledTimes(1)
    expect(setData.mock.calls[0][0]).toBe(QUEUE_TRACK_DRAG_TYPE)
    expect(JSON.parse(setData.mock.calls[0][1] as string)).toEqual({ channel: 1, trackId: 's' })
  })

  it('dragging a row and dropping it on another reorders the queue', () => {
    render(<PlaylistPanel channel={1} />)

    fireEvent.drop(screen.getByTestId('queue-track-row-1'), { dataTransfer: rowDrag(1, 'k') })

    expect(useAppStore.getState().queue1.tracks).toMatchObject([
      { filePath: '/music/snare.mp3' },
      { filePath: '/music/kick.wav' }
    ])
  })

  // Regression: a row carried only its index, so dropped on the other deck it moved whatever
  // track that deck had at the same index. Both decks hold the same ids here (the same
  // playlist loaded twice), which is the case where only the deck tells the two rows apart.
  it("a row of the other deck dropped on a row does not move this deck's tracks", () => {
    useAppStore.setState((state) => ({ queue2: { ...state.queue1 } }))
    render(<PlaylistPanel channel={1} />)
    const before = useAppStore.getState().queue1.tracks

    fireEvent.drop(screen.getByTestId('queue-track-row-1'), { dataTransfer: rowDrag(2, 'k') })

    expect(useAppStore.getState().queue1.tracks).toBe(before)
  })

  it('a drop that names a track this deck no longer holds changes nothing', () => {
    render(<PlaylistPanel channel={1} />)
    const before = useAppStore.getState().queue1.tracks

    fireEvent.drop(screen.getByTestId('queue-track-row-1'), { dataTransfer: rowDrag(1, 'gone') })

    expect(useAppStore.getState().queue1.tracks).toBe(before)
  })

  // The button's name is what its next click does. On an ad hoc queue there is no saved order
  // to go back to, so it only alternates.
  it('the sort button alternates ascending and descending on an ad hoc queue', async () => {
    useAppStore.setState((state) => ({
      queue1: { ...state.queue1, tracks: [...state.queue1.tracks].reverse() }
    }))
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.click(screen.getByRole('button', { name: 'Sort by name ascending' }))
    expect(screen.getByTestId('queue-track-row-0')).toHaveTextContent('kick')

    await user.click(screen.getByRole('button', { name: 'Sort by name descending' }))
    expect(screen.getByTestId('queue-track-row-0')).toHaveTextContent('snare')
    // The queue itself is reordered, not only what is displayed: this is the playback order.
    expect(useAppStore.getState().queue1.tracks).toMatchObject([
      { filePath: '/music/snare.mp3' },
      { filePath: '/music/kick.wav' }
    ])

    expect(screen.getByRole('button', { name: 'Sort by name ascending' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /saved order/i })).not.toBeInTheDocument()
  })

  it('the sort button does not offer the order the queue is already in', () => {
    // kick, snare: ascending as it stands.
    render(<PlaylistPanel channel={1} />)

    expect(screen.getByRole('button', { name: 'Sort by name descending' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Sort by name ascending' })).not.toBeInTheDocument()
  })

  it('the sort button is disabled when there are fewer than two tracks to sort', () => {
    useAppStore.setState((state) => ({
      queue1: { ...state.queue1, tracks: state.queue1.tracks.slice(0, 1) }
    }))
    render(<PlaylistPanel channel={1} />)

    expect(screen.getByRole('button', { name: /sort by name/i })).toBeDisabled()
  })

  it('a plain OS-file drop on a row still bubbles up to add the file (reorder does not swallow it)', async () => {
    render(<PlaylistPanel channel={1} />)
    const row = screen.getByTestId('queue-track-row-0')

    const fileC = { name: '/music/c.mp3' } as unknown as File
    const dataTransfer = { files: [fileC], getData: () => '' }
    await act(async () => {
      row.dispatchEvent(
        Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer })
      )
    })

    await waitFor(() =>
      expect(useAppStore.getState().queue1.tracks).toMatchObject([
        { filePath: '/music/kick.wav' },
        { filePath: '/music/snare.mp3' },
        { filePath: '/music/c.mp3' }
      ])
    )
  })

  it('the Clear button confirms, then empties the queue when confirmed', async () => {
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.click(screen.getByRole('button', { name: /clear playlist/i }))
    expect(useAppStore.getState().queue1.tracks).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: /^clear$/i }))

    expect(useAppStore.getState().queue1.tracks).toMatchObject([])
  })

  it('the Clear button leaves the queue untouched if the confirmation is cancelled', async () => {
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.click(screen.getByRole('button', { name: /clear playlist/i }))
    await user.click(screen.getByRole('button', { name: /cancel/i }))

    expect(useAppStore.getState().queue1.tracks).toHaveLength(2)
  })

  it('shows the track count and total duration in the header', () => {
    render(<PlaylistPanel channel={1} />)

    expect(screen.getByText(/2 tracks · 1:05/i)).toBeInTheDocument()
  })

  it('only reflects its own channel queue, not the other channel', () => {
    useAppStore.setState({
      queue2: {
        tracks: [{ id: 'o', filePath: '/music/other.wav' }],
        focusIndex: null,
        playingIndex: null,
        playing: false,
        repeatMode: 'off',
        loadedPlaylistName: null
      }
    })
    render(<PlaylistPanel channel={1} />)

    expect(screen.queryByText('other')).not.toBeInTheDocument()
  })
})

// The rule: while a queue is bound to a saved playlist, only its notes are saved
// automatically. Adding, removing, moving and sorting tracks are not: Save writes the queue
// as it is, under the same name to replace the playlist or under another to create a new one.
describe('PlaylistPanel bound to a saved playlist', () => {
  const bind = (): void => {
    useAppStore.getState().loadQueueTracks(
      1,
      [
        { id: 'k', filePath: '/music/kick.wav' },
        { id: 's', filePath: '/music/snare.mp3' }
      ],
      'road-trip'
    )
  }
  const lastSaveButton = (): HTMLElement => {
    const buttons = screen.getAllByRole('button', { name: /^save$/i })
    return buttons[buttons.length - 1]
  }

  it('shows no playlist name for an ad hoc queue', () => {
    render(<PlaylistPanel channel={1} />)

    expect(screen.queryByTestId('queue-bound-playlist')).not.toBeInTheDocument()
  })

  it('shows the playlist the queue is bound to', () => {
    bind()
    render(<PlaylistPanel channel={1} />)

    expect(screen.getByTestId('queue-bound-playlist')).toHaveTextContent('road-trip')
    expect(screen.getByTestId('queue-bound-playlist')).not.toHaveTextContent(/unsaved/i)
  })

  it('removing a track marks the queue as having unsaved changes and writes nothing', async () => {
    bind()
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.click(screen.getByTestId('queue-track-row-1-remove'))

    expect(screen.getByTestId('queue-bound-playlist')).toHaveTextContent(/unsaved changes/i)
    expect(writePlaylist).not.toHaveBeenCalled()
  })

  it('sorting rearranges the deck, writes nothing, and marks the queue as having unsaved changes', async () => {
    bind()
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    // kick, snare is the saved order and is ascending: the first step on offer is descending.
    await user.click(screen.getByRole('button', { name: 'Sort by name descending' }))
    await settle()

    expect(screen.getByTestId('queue-track-row-0')).toHaveTextContent('snare')
    expect(writePlaylist).not.toHaveBeenCalled()
    expect(setPlaylistTrackNote).not.toHaveBeenCalled()
    const bound = screen.getByTestId('queue-bound-playlist')
    expect(bound).toHaveTextContent('road-trip · unsaved changes')
    expect(bound).toHaveAttribute('title', expect.stringMatching(/not in the saved order/i))
    expect(bound).toHaveAttribute('title', expect.stringMatching(/notes are saved automatically/i))
  })

  it('the sort button then offers the saved order, and going back to it clears the marker', async () => {
    bind()
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)
    await user.click(screen.getByRole('button', { name: 'Sort by name descending' }))

    await user.click(screen.getByRole('button', { name: 'Back to the saved order' }))
    await settle()

    expect(screen.getByTestId('queue-track-row-0')).toHaveTextContent('kick')
    expect(screen.getByTestId('queue-bound-playlist')).not.toHaveTextContent(/unsaved/i)
    expect(writePlaylist).not.toHaveBeenCalled()
    // Back where it started: the cycle begins again.
    expect(screen.getByRole('button', { name: 'Sort by name descending' })).toBeInTheDocument()
  })

  it('goes through ascending, descending and the saved order when the saved order is neither', async () => {
    useAppStore.getState().loadQueueTracks(
      1,
      [
        { id: 's', filePath: '/music/snare.mp3' },
        { id: 'h', filePath: '/music/hat.wav' },
        { id: 'k', filePath: '/music/kick.wav' }
      ],
      'road-trip'
    )
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)
    const firstRow = (): HTMLElement => screen.getByTestId('queue-track-row-0')

    await user.click(screen.getByRole('button', { name: 'Sort by name ascending' }))
    expect(firstRow()).toHaveTextContent('hat')
    await user.click(screen.getByRole('button', { name: 'Sort by name descending' }))
    expect(firstRow()).toHaveTextContent('snare')
    expect(screen.getByTestId('queue-track-row-1')).toHaveTextContent('kick')
    await user.click(screen.getByRole('button', { name: 'Back to the saved order' }))
    expect(firstRow()).toHaveTextContent('snare')
    expect(screen.getByTestId('queue-track-row-1')).toHaveTextContent('hat')

    expect(screen.getByRole('button', { name: 'Sort by name ascending' })).toBeInTheDocument()
    expect(writePlaylist).not.toHaveBeenCalled()
  })

  it('after a sort, Save keeping the name writes the sorted order and clears the marker', async () => {
    bind()
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)
    await user.click(screen.getByRole('button', { name: 'Sort by name descending' }))

    await user.click(screen.getByRole('button', { name: /^save$/i }))
    await user.click(lastSaveButton())

    await waitFor(() =>
      expect(writePlaylist).toHaveBeenCalledWith('road-trip', {
        tracks: [
          { id: 's', filePath: '/music/snare.mp3' },
          { id: 'k', filePath: '/music/kick.wav' }
        ]
      })
    )
    await waitFor(() =>
      expect(screen.getByTestId('queue-bound-playlist')).not.toHaveTextContent(/unsaved/i)
    )
    // The sorted order is the saved one now: there is nothing to go back to.
    expect(screen.getByRole('button', { name: 'Sort by name ascending' })).toBeInTheDocument()
  })

  it('dragging a row onto another moves it in the deck only, and marks the queue as unsaved', async () => {
    bind()
    render(<PlaylistPanel channel={1} />)

    fireEvent.drop(screen.getByTestId('queue-track-row-1'), { dataTransfer: rowDrag(1, 'k') })
    await settle()

    expect(screen.getByTestId('queue-track-row-0')).toHaveTextContent('snare')
    expect(writePlaylist).not.toHaveBeenCalled()
    expect(setPlaylistTrackNote).not.toHaveBeenCalled()
    expect(screen.getByTestId('queue-bound-playlist')).toHaveTextContent(
      'road-trip · unsaved changes'
    )
  })

  it('the tooltip of the playlist name says what is saved by itself', () => {
    bind()
    render(<PlaylistPanel channel={1} />)

    expect(screen.getByTestId('queue-bound-playlist')).toHaveAttribute(
      'title',
      'Notes are saved to this playlist automatically. Everything else is saved when you click Save.'
    )
  })

  it('the save dialog opens with the current name and says keeping it replaces the playlist', async () => {
    bind()
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.click(screen.getByRole('button', { name: /^save$/i }))

    expect(screen.getByRole('textbox')).toHaveValue('road-trip')
    expect(screen.getByTestId('save-name-hint')).toHaveTextContent(
      'Replaces the saved playlist "road-trip" with this queue.'
    )
  })

  it('keeping the name replaces the playlist with the queue, without a second confirmation', async () => {
    bind()
    listPlaylists.mockResolvedValue(['road-trip'])
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)
    await user.click(screen.getByTestId('queue-track-row-1-remove'))

    await user.click(screen.getByRole('button', { name: /^save$/i }))
    await user.click(lastSaveButton())

    await waitFor(() =>
      expect(writePlaylist).toHaveBeenCalledWith('road-trip', {
        tracks: [{ id: 'k', filePath: '/music/kick.wav' }]
      })
    )
    expect(screen.queryByText(/already exists/i)).not.toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByTestId('queue-bound-playlist')).not.toHaveTextContent(/unsaved/i)
    )
  })

  it('typing another name creates a new playlist and says the current one is kept', async () => {
    bind()
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.click(screen.getByRole('button', { name: /^save$/i }))
    // The current name is selected when the dialog opens: typing replaces it.
    await user.clear(screen.getByRole('textbox'))
    await user.type(screen.getByRole('textbox'), 'road-trip short')
    expect(screen.getByTestId('save-name-hint')).toHaveTextContent(
      'Creates the playlist "road-trip short". "road-trip" stays as it is.'
    )
    await user.click(lastSaveButton())

    await waitFor(() => expect(writePlaylist).toHaveBeenCalledTimes(1))
    expect(writePlaylist.mock.calls[0][0]).toBe('road-trip short')
    await waitFor(() =>
      expect(screen.getByTestId('queue-bound-playlist')).toHaveTextContent('road-trip short')
    )
  })

  it('another name that is already taken asks before replacing that other playlist', async () => {
    bind()
    listPlaylists.mockResolvedValue(['road-trip', 'chill'])
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.click(screen.getByRole('button', { name: /^save$/i }))
    await user.clear(screen.getByRole('textbox'))
    await user.type(screen.getByRole('textbox'), 'chill{Enter}')

    expect(await screen.findByText(/a playlist named "chill" already exists/i)).toBeInTheDocument()
    expect(writePlaylist).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: /^overwrite$/i }))
    await waitFor(() => expect(writePlaylist.mock.calls[0]?.[0]).toBe('chill'))
  })

  it('a name that cannot be a file name is refused in the dialog, with the reason', async () => {
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.click(screen.getByRole('button', { name: /^save$/i }))
    await user.type(screen.getByRole('textbox'), 'AC/DC night{Enter}')

    expect(screen.getByRole('alert')).toHaveTextContent(/cannot contain/i)
    expect(writePlaylist).not.toHaveBeenCalled()
    expect(listPlaylists).not.toHaveBeenCalled()
  })

  it('a failed save is reported and keeps the dialog open with the name typed', async () => {
    writePlaylist.mockRejectedValue(new Error('ENOSPC: no space left on device'))
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.click(screen.getByRole('button', { name: /^save$/i }))
    await user.type(screen.getByRole('textbox'), 'my-queue{Enter}')

    await waitFor(() => expect(useAppStore.getState().notices).toHaveLength(1))
    expect(useAppStore.getState().notices[0].message).toContain('Could not save the playlist')
    expect(screen.getByRole('textbox')).toHaveValue('my-queue')
    expect(useAppStore.getState().queue1.loadedPlaylistName).toBeNull()
    consoleError.mockRestore()
  })
})

describe('PlaylistPanel unplayable tracks', () => {
  it('flags a row whose file is known to be missing, with the reason', () => {
    useAppStore.setState({ trackErrors: { '/music/snare.mp3': 'file not found' } })
    render(<PlaylistPanel channel={1} />)

    expect(screen.getByTestId('queue-track-row-1-error')).toHaveAttribute('title', 'file not found')
    expect(screen.queryByTestId('queue-track-row-0-error')).not.toBeInTheDocument()
  })
})

describe('PlaylistPanel rendering cost', () => {
  // The position of the playing track changes several times a second. It used to be read by
  // the panel itself, so every tick rebuilt the whole track table of that deck.
  it('a playback position tick moves the seek bar without rendering the track rows again', () => {
    useAppStore.setState((state) => ({
      queue1: { ...state.queue1, focusIndex: 0, playingIndex: 0, playing: true }
    }))
    render(<PlaylistPanel channel={1} />)
    const rowRenders = vi.mocked(trackName).mock.calls.length
    expect(rowRenders).toBeGreaterThan(0)

    act(() => {
      useAppStore.getState().setTrackPosition('/music/kick.wav', 12)
    })

    expect(screen.getByRole('slider', { name: /seek/i })).toHaveValue('12')
    expect(vi.mocked(trackName).mock.calls.length).toBe(rowRenders)
  })

  it('a change the rows do depend on still renders them', () => {
    render(<PlaylistPanel channel={1} />)
    const rowRenders = vi.mocked(trackName).mock.calls.length

    act(() => {
      useAppStore.getState().setQueueFocus(1, 1)
    })

    expect(vi.mocked(trackName).mock.calls.length).toBeGreaterThan(rowRenders)
  })
})
