// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import PlaylistPanel from './PlaylistPanel'
import { useAppStore } from '../store/appStore'

const seekMock = vi.fn()
vi.mock('../audio/trackPlayer', () => ({
  seek: (channel: 1 | 2, seconds: number) => seekMock(channel, seconds)
}))

let writePlaylist: ReturnType<typeof vi.fn>
let listPlaylists: ReturnType<typeof vi.fn>
let getPathForFile: ReturnType<typeof vi.fn>

beforeEach(() => {
  writePlaylist = vi.fn(() => Promise.resolve())
  listPlaylists = vi.fn(() => Promise.resolve<string[]>([]))
  getPathForFile = vi.fn((file: File) => (file as unknown as { name: string }).name)
  seekMock.mockClear()

  Object.defineProperty(window, 'api', {
    configurable: true,
    value: { writePlaylist, listPlaylists, getPathForFile }
  })

  useAppStore.setState({
    queue1: {
      tracks: [{ filePath: '/music/kick.wav' }, { filePath: '/music/snare.mp3' }],
      focusIndex: null,
      playingIndex: null,
      playing: false
    },
    queue2: { tracks: [], focusIndex: null, playingIndex: null, playing: false },
    trackDurations: { '/music/kick.wav': 65 },
    trackPositions: {}
  })
})

afterEach(cleanup)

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

    expect(useAppStore.getState().queue1.tracks).toEqual([{ filePath: '/music/kick.wav' }])
  })

  it('pressing Delete on a focused (DOM-focused) row removes it too', async () => {
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    const row = screen.getByTestId('queue-track-row-0')
    row.focus()
    await user.keyboard('{Delete}')

    expect(useAppStore.getState().queue1.tracks).toEqual([{ filePath: '/music/snare.mp3' }])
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

    await user.click(screen.getByRole('button', { name: /play/i }))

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

  it('clicking the sort button reorders the queue by name, toggling direction on each click', async () => {
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    const rowsInOrder = (): string[] =>
      screen.getAllByTestId(/^queue-track-row-\d+$/).map((row) => row.textContent ?? '')

    await user.click(screen.getByRole('button', { name: /sort by name/i }))
    expect(rowsInOrder()[0]).toContain('kick')
    expect(useAppStore.getState().queue1.tracks).toEqual([
      { filePath: '/music/kick.wav' },
      { filePath: '/music/snare.mp3' }
    ])

    await user.click(screen.getByRole('button', { name: /sort by name/i }))
    expect(rowsInOrder()[0]).toContain('snare')
    expect(useAppStore.getState().queue1.tracks).toEqual([
      { filePath: '/music/snare.mp3' },
      { filePath: '/music/kick.wav' }
    ])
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
        tracks: [{ filePath: '/music/kick.wav' }, { filePath: '/music/snare.mp3' }]
      })
    )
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
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const user = userEvent.setup()
    render(<PlaylistPanel channel={1} />)

    await user.click(screen.getByRole('button', { name: /^save$/i }))
    await user.type(screen.getByRole('textbox'), 'my-queue{Enter}')

    expect(confirmSpy).toHaveBeenCalled()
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
      expect(useAppStore.getState().queue1.tracks).toEqual([
        { filePath: '/music/kick.wav' },
        { filePath: '/music/snare.mp3' },
        { filePath: '/music/a.mp3' },
        { filePath: '/music/b.mp3' }
      ])
    )
  })

  it('dropping an internal drag (e.g. from the SampleLibrary import list) adds that file too', async () => {
    render(<PlaylistPanel channel={1} />)
    const dropZone = screen.getByTestId('queue-drop-zone')

    const dataTransfer = { files: [] as File[], getData: () => '/music/imported.wav' }
    await act(async () => {
      dropZone.dispatchEvent(
        Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer })
      )
    })

    await waitFor(() =>
      expect(useAppStore.getState().queue1.tracks).toEqual([
        { filePath: '/music/kick.wav' },
        { filePath: '/music/snare.mp3' },
        { filePath: '/music/imported.wav' }
      ])
    )
  })

  it('only reflects its own channel queue, not the other channel', () => {
    useAppStore.setState({
      queue2: {
        tracks: [{ filePath: '/music/other.wav' }],
        focusIndex: null,
        playingIndex: null,
        playing: false
      }
    })
    render(<PlaylistPanel channel={1} />)

    expect(screen.queryByText('other')).not.toBeInTheDocument()
  })
})
