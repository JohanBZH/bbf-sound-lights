// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import PlaylistPanel from './PlaylistPanel'
import { useAppStore } from '../store/appStore'
import { trackName } from '../lib/trackName'
import { dragKinds, readAudioPathDrag, readQueueTrackDrag } from '../lib/trackDrag'
import { FakeDataTransfer, asDataTransfer, fireDrag, queueRowDrag } from '../test/fakeDataTransfer'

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
let setPlaylistTrackPlayed: ReturnType<typeof vi.fn>
let clearPlaylistPlayed: ReturnType<typeof vi.fn>

beforeEach(() => {
  writePlaylist = vi.fn(() => Promise.resolve())
  listPlaylists = vi.fn(() => Promise.resolve<string[]>([]))
  getPathForFile = vi.fn((file: File) => (file as unknown as { name: string }).name)
  seekMock.mockClear()

  setPlaylistTrackNote = vi.fn(() => Promise.resolve())
  setPlaylistTrackPlayed = vi.fn(() => Promise.resolve())
  clearPlaylistPlayed = vi.fn(() => Promise.resolve())

  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      writePlaylist,
      listPlaylists,
      getPathForFile,
      setPlaylistTrackNote,
      setPlaylistTrackPlayed,
      clearPlaylistPlayed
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

// --- Drag and drop ---------------------------------------------------------------------------

// Rows have no size in jsdom. Each one a test points at is given a place on the page, so that
// "top half" and "bottom half" mean something: it occupies 100 to 120, middle at 110.
const TOP_HALF = { clientY: 105 }
const BOTTOM_HALF = { clientY: 115 }

const placedRow = (index: number): HTMLElement => {
  const row = screen.getByTestId(`queue-track-row-${index}`)
  vi.spyOn(row, 'getBoundingClientRect').mockReturnValue({ top: 100, height: 20 } as DOMRect)
  return row
}

/** True when the target accepted the drag, which it says by cancelling the event. */
const drag = (
  type: 'dragover' | 'dragleave' | 'drop',
  target: Element,
  dataTransfer: FakeDataTransfer,
  init?: { clientY?: number; relatedTarget?: Element | null }
): boolean => {
  let delivered = true
  act(() => {
    delivered = fireDrag(type, target, dataTransfer, init)
  })
  return !delivered
}

const hoverRow = (index: number, data: FakeDataTransfer, half: { clientY: number }): boolean =>
  drag('dragover', placedRow(index), data, half)
const dropOnRow = (index: number, data: FakeDataTransfer, half: { clientY: number }): boolean =>
  drag('drop', placedRow(index), data, half)
const dropZone = (): HTMLElement => screen.getByTestId('queue-drop-zone')
const dropLine = (index: number): string | null =>
  screen.getByTestId(`queue-track-row-${index}`).getAttribute('data-drop-line')

const osFiles = (...paths: string[]): FakeDataTransfer =>
  new FakeDataTransfer({ files: paths.map((name) => ({ name }) as unknown as File) })
const draggedText = (text: string): FakeDataTransfer =>
  new FakeDataTransfer({ data: { 'text/plain': text } })

const queueFiles = (channel: 1 | 2): string[] =>
  (channel === 1 ? useAppStore.getState().queue1 : useAppStore.getState().queue2).tracks.map(
    (track) => trackName(track.filePath)
  )

describe('PlaylistPanel drag and drop', () => {
  // kick, snare, hat on deck A; other (with a note) on deck B.
  beforeEach(() => {
    useAppStore.getState().addQueueTrack(1, '/music/hat.wav')
    useAppStore
      .getState()
      .loadQueueTracks(2, [{ id: 'o', filePath: '/music/other.wav', note: 'after the speech' }])
  })
  const hatId = (): string => useAppStore.getState().queue1.tracks[2].id
  const kick = (): FakeDataTransfer => queueRowDrag(1, 'k', '/music/kick.wav')
  const hat = (): FakeDataTransfer => queueRowDrag(1, hatId(), '/music/hat.wav')
  const other = (): FakeDataTransfer => queueRowDrag(2, 'o', '/music/other.wav')

  describe('what a row publishes', () => {
    it('its deck, its track and its file, not its position in the list', () => {
      render(<PlaylistPanel channel={1} />)
      const data = new FakeDataTransfer()

      fireDrag('dragstart', screen.getByTestId('queue-track-row-1'), data)

      expect(readQueueTrackDrag(asDataTransfer(data))).toEqual({ channel: 1, trackId: 's' })
      expect(readAudioPathDrag(asDataTransfer(data))).toBe('/music/snare.mp3')
      expect(dragKinds(asDataTransfer(data)).queueTrackFrom).toBe(1)
    })
  })

  describe('files from the operating system', () => {
    it('are all added, in order, at the end of the queue', () => {
      render(<PlaylistPanel channel={1} />)

      drag('drop', dropZone(), osFiles('/music/a.mp3', '/music/b.mp3'))

      expect(queueFiles(1)).toEqual(['kick', 'snare', 'hat', 'a', 'b'])
    })

    it('are added at the end when dropped on a row as well', () => {
      render(<PlaylistPanel channel={1} />)

      dropOnRow(0, osFiles('/music/c.mp3'), TOP_HALF)

      expect(queueFiles(1)).toEqual(['kick', 'snare', 'hat', 'c'])
    })
  })

  describe('a track moved within its deck', () => {
    it('lands below a row when dropped on its bottom half', () => {
      render(<PlaylistPanel channel={1} />)

      dropOnRow(1, kick(), BOTTOM_HALF)

      expect(queueFiles(1)).toEqual(['snare', 'kick', 'hat'])
    })

    it('lands above a row when dropped on its top half', () => {
      render(<PlaylistPanel channel={1} />)

      dropOnRow(0, hat(), TOP_HALF)

      expect(queueFiles(1)).toEqual(['hat', 'kick', 'snare'])
    })

    it('stays where it is when dropped into a gap next to itself', () => {
      render(<PlaylistPanel channel={1} />)
      const before = useAppStore.getState().queue1.tracks

      dropOnRow(1, kick(), TOP_HALF) // the gap between kick and snare
      dropOnRow(0, kick(), TOP_HALF) // the gap above kick

      expect(useAppStore.getState().queue1.tracks).toBe(before)
    })

    it('goes to the end when dropped on the panel below the rows', () => {
      render(<PlaylistPanel channel={1} />)

      drag('drop', dropZone(), kick())

      expect(queueFiles(1)).toEqual(['snare', 'hat', 'kick'])
    })

    it('changes nothing when the drop names a track the deck no longer holds', () => {
      render(<PlaylistPanel channel={1} />)
      const before = useAppStore.getState().queue1.tracks

      dropOnRow(1, queueRowDrag(1, 'gone', '/music/gone.wav'), BOTTOM_HALF)

      expect(useAppStore.getState().queue1.tracks).toBe(before)
    })
  })

  describe('a track dragged in from the other deck', () => {
    it('is copied into the gap pointed at, with its note, and stays in its own deck', () => {
      render(<PlaylistPanel channel={1} />)
      const sourceTracks = useAppStore.getState().queue2.tracks

      dropOnRow(1, other(), TOP_HALF)

      expect(queueFiles(1)).toEqual(['kick', 'other', 'snare', 'hat'])
      const copy = useAppStore.getState().queue1.tracks[1]
      expect(copy.note).toBe('after the speech')
      expect(copy.id).not.toBe('o')
      expect(useAppStore.getState().queue2.tracks).toBe(sourceTracks)
    })

    it('is copied at the end when dropped on the panel below the rows', () => {
      render(<PlaylistPanel channel={1} />)

      drag('drop', dropZone(), other())

      expect(queueFiles(1)).toEqual(['kick', 'snare', 'hat', 'other'])
    })

    it('can be dropped on an empty deck', () => {
      render(<PlaylistPanel channel={2} />)
      act(() => useAppStore.getState().loadQueueTracks(2, []))

      drag('drop', dropZone(), kick())

      expect(queueFiles(2)).toEqual(['kick'])
      expect(queueFiles(1)).toEqual(['kick', 'snare', 'hat'])
    })

    // Regression: a row carried only its index, so dropped on the other deck it moved whatever
    // track that deck had at the same index. Both decks hold the same ids here (the same
    // playlist loaded twice), the case where only the deck tells the two rows apart.
    it('never moves the tracks of the deck it is dropped on', () => {
      act(() =>
        useAppStore.setState((state) => ({
          queue2: { ...state.queue2, tracks: state.queue1.tracks }
        }))
      )
      render(<PlaylistPanel channel={1} />)

      dropOnRow(1, queueRowDrag(2, 'k', '/music/kick.wav'), BOTTOM_HALF)

      // A copy arrived; kick, snare and hat did not change places.
      expect(queueFiles(1)).toEqual(['kick', 'snare', 'kick', 'hat'])
      expect(useAppStore.getState().queue1.tracks[0].id).toBe('k')
    })
  })

  describe('a drag the deck has no use for', () => {
    // Regression: a file path used to be accepted as plain text, which is also what any text
    // selection carries. A sentence dragged from the notes field became a track.
    it('is refused while it hovers and adds nothing if dropped anyway', () => {
      render(<PlaylistPanel channel={1} />)
      const text = draggedText('play after the speech')

      expect(hoverRow(0, text, TOP_HALF)).toBe(false)
      expect(drag('dragover', dropZone(), text)).toBe(false)
      expect(dropZone()).toHaveAttribute('data-drop-target', 'false')

      dropOnRow(0, text, TOP_HALF)
      drag('drop', dropZone(), text)

      expect(queueFiles(1)).toEqual(['kick', 'snare', 'hat'])
    })
  })

  describe('while something hovers', () => {
    it('accepts a track over a row, marks the panel and draws the line in the gap it would land in', () => {
      render(<PlaylistPanel channel={1} />)

      expect(hoverRow(1, other(), TOP_HALF)).toBe(true)

      expect(dropZone()).toHaveAttribute('data-drop-target', 'true')
      expect(dropLine(1)).toBe('above')
      expect(dropLine(0)).toBeNull()
      expect(dropLine(2)).toBeNull()
    })

    it('draws the gap between two rows as the top of the lower one', () => {
      render(<PlaylistPanel channel={1} />)

      hoverRow(0, other(), BOTTOM_HALF)

      expect(dropLine(0)).toBeNull()
      expect(dropLine(1)).toBe('above')
    })

    it('draws the end of the list under the last row', () => {
      render(<PlaylistPanel channel={1} />)

      hoverRow(2, other(), BOTTOM_HALF)
      expect(dropLine(2)).toBe('below')

      // Over the panel below the rows: the same place.
      drag('dragover', dropZone(), other())
      expect(dropLine(2)).toBe('below')
    })

    it('points files at the end of the list, whichever row they hover', () => {
      render(<PlaylistPanel channel={1} />)

      expect(hoverRow(0, osFiles('/music/a.mp3'), TOP_HALF)).toBe(true)

      expect(dropLine(0)).toBeNull()
      expect(dropLine(2)).toBe('below')
    })

    it('offers a move within the deck and a copy from anywhere else', () => {
      render(<PlaylistPanel channel={1} />)
      const fromHere = kick()
      const fromOtherDeck = other()
      const files = osFiles('/music/a.mp3')

      hoverRow(1, fromHere, TOP_HALF)
      hoverRow(1, fromOtherDeck, TOP_HALF)
      drag('dragover', dropZone(), files)

      expect(fromHere.dropEffect).toBe('move')
      expect(fromOtherDeck.dropEffect).toBe('copy')
      expect(files.dropEffect).toBe('copy')
    })

    // dragleave fires every time the pointer crosses from the panel onto one of its children.
    it('keeps the marks while the drag moves inside the panel, and drops them when it leaves', () => {
      render(<PlaylistPanel channel={1} />)
      hoverRow(1, other(), TOP_HALF)

      drag('dragleave', dropZone(), other(), {
        relatedTarget: screen.getByTestId('queue-track-row-0')
      })
      expect(dropZone()).toHaveAttribute('data-drop-target', 'true')
      expect(dropLine(1)).toBe('above')

      drag('dragleave', dropZone(), other(), { relatedTarget: document.body })
      expect(dropZone()).toHaveAttribute('data-drop-target', 'false')
      expect(dropLine(1)).toBeNull()
    })

    it('drops the marks once the track is dropped', () => {
      render(<PlaylistPanel channel={1} />)
      hoverRow(1, other(), TOP_HALF)

      dropOnRow(1, other(), TOP_HALF)

      expect(dropZone()).toHaveAttribute('data-drop-target', 'false')
      expect(
        screen.queryAllByTestId(/^queue-track-row-\d+$/).map((row) => row.dataset.dropLine)
      ).toEqual([undefined, undefined, undefined, undefined])
    })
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

    dropOnRow(1, queueRowDrag(1, 'k', '/music/kick.wav'), BOTTOM_HALF)
    await settle()

    expect(screen.getByTestId('queue-track-row-0')).toHaveTextContent('snare')
    expect(writePlaylist).not.toHaveBeenCalled()
    expect(setPlaylistTrackNote).not.toHaveBeenCalled()
    expect(screen.getByTestId('queue-bound-playlist')).toHaveTextContent(
      'road-trip · unsaved changes'
    )
  })

  it('a track copied in from the other deck waits for Save like any added track', async () => {
    bind()
    useAppStore.getState().loadQueueTracks(2, [{ id: 'o', filePath: '/music/other.wav' }])
    render(<PlaylistPanel channel={1} />)

    dropOnRow(0, queueRowDrag(2, 'o', '/music/other.wav'), TOP_HALF)
    await settle()

    expect(screen.getByTestId('queue-track-row-0')).toHaveTextContent('other')
    expect(writePlaylist).not.toHaveBeenCalled()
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

describe('PlaylistPanel played marks', () => {
  const box = (index: number): HTMLInputElement =>
    screen.getByTestId(`queue-track-row-${index}-played`) as HTMLInputElement
  const bind = (): void =>
    act(() => {
      useAppStore.setState((state) => ({
        queue1: { ...state.queue1, loadedPlaylistName: 'show', savedTrackIds: ['k', 's'] }
      }))
    })

  it('Playlist A has a box per track and a clear button; Playlist B has neither', () => {
    useAppStore.setState((state) => ({ queue2: { ...state.queue2, tracks: state.queue1.tracks } }))
    const { unmount } = render(<PlaylistPanel channel={1} />)
    expect(box(0)).not.toBeChecked()
    expect(box(1)).not.toBeChecked()
    expect(screen.getByTestId('queue-clear-played')).toBeDisabled()
    unmount()

    render(<PlaylistPanel channel={2} />)
    expect(screen.getByTestId('queue-track-row-0')).toBeInTheDocument()
    expect(screen.queryByTestId('queue-track-row-0-played')).toBeNull()
    expect(screen.queryByTestId('queue-clear-played')).toBeNull()
  })

  it('ticking a box marks the row, greys it and saves that one mark', async () => {
    bind()
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.click(box(1))

    expect(box(1)).toBeChecked()
    expect(screen.getByTestId('queue-track-row-1')).toHaveAttribute('data-played', 'true')
    expect(screen.getByText('snare').closest('td')).toHaveClass('opacity-40')
    expect(screen.getByText('kick').closest('td')).not.toHaveClass('opacity-40')
    expect(setPlaylistTrackPlayed).toHaveBeenCalledExactlyOnceWith('show', 's', true)
    expect(writePlaylist).not.toHaveBeenCalled()
    expect(screen.queryByText(/unsaved changes/i)).toBeNull()

    await user.click(box(1))
    expect(box(1)).not.toBeChecked()
    expect(setPlaylistTrackPlayed).toHaveBeenLastCalledWith('show', 's', false)
  })

  it('the box is not the row: ticking does not move the focus, start or stop anything', async () => {
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.dblClick(box(1))
    box(0).focus()
    await user.keyboard(' ')
    await user.keyboard('{Enter}')
    await user.keyboard('{Delete}')

    const queue = useAppStore.getState().queue1
    expect(queue.focusIndex).toBeNull()
    expect(queue.playingIndex).toBeNull()
    expect(queue.playing).toBe(false)
    expect(queue.tracks).toHaveLength(2)
    // The space bar is the keyboard's way to tick a box, and it did only that.
    expect(box(0)).toBeChecked()
  })

  it('playing a track to its end ticks nothing: only a hand does', () => {
    bind()
    render(<PlaylistPanel channel={1} />)

    act(() => {
      useAppStore.getState().playQueueTrackAt(1, 0)
      useAppStore.getState().queueTrackEnded(1)
    })

    expect(box(0)).not.toBeChecked()
    expect(box(1)).not.toBeChecked()
    expect(setPlaylistTrackPlayed).not.toHaveBeenCalled()
  })

  it('the clear button asks first, then unticks every track', async () => {
    bind()
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)
    await user.click(box(0))
    await user.click(box(1))

    await user.click(screen.getByRole('button', { name: 'Clear all played marks' }))
    expect(await screen.findByText('Clear the played marks of 2 tracks?')).toBeInTheDocument()
    expect(box(0)).toBeChecked()
    expect(clearPlaylistPlayed).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Clear marks' }))

    expect(box(0)).not.toBeChecked()
    expect(box(1)).not.toBeChecked()
    expect(clearPlaylistPlayed).toHaveBeenCalledExactlyOnceWith('show')
    expect(useAppStore.getState().queue1.tracks).toHaveLength(2)
    expect(screen.getByTestId('queue-clear-played')).toBeDisabled()
  })
})
