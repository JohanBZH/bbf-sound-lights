// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { act } from 'react'
import PadGrid from './PadGrid'
import { padIdsForDeckMode } from '../../../shared/types/deckMode'
import { useAppStore } from '../store/appStore'
import { FakeDataTransfer, fireDrag, queueRowDrag } from '../test/fakeDataTransfer'

const assignSampleToPadMock = vi.fn<(padId: string, filePath: string) => Promise<void>>(() =>
  Promise.resolve()
)
vi.mock('./assignSampleToPad', () => ({
  assignSampleToPad: (padId: string, filePath: string) => assignSampleToPadMock(padId, filePath)
}))

const showOpenAudioFileDialogMock = vi.fn<() => Promise<string[]>>(() => Promise.resolve([]))

const deck1LoopPads = padIdsForDeckMode(1, 'loop')
const deck2LoopPads = padIdsForDeckMode(2, 'loop')
const visiblePads = [...deck1LoopPads, ...deck2LoopPads]

afterEach(cleanup)

beforeEach(() => {
  assignSampleToPadMock.mockClear()
  showOpenAudioFileDialogMock.mockClear()
  showOpenAudioFileDialogMock.mockResolvedValue([])
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: { showOpenAudioFileDialog: showOpenAudioFileDialogMock, getPathForFile: vi.fn() }
  })
})

describe('PadGrid', () => {
  it('renders exactly the 8 (locked) mode pads plus 6 always-visible extra pads (14 total)', () => {
    render(<PadGrid />)

    for (const padId of visiblePads) {
      expect(screen.getByTestId(`pad-${padId}`)).toBeInTheDocument()
    }
    expect(screen.getAllByTestId(/^pad-(?!.*-mode-).+$/)).toHaveLength(14)
  })

  it('lays out deck A as one 4-column grid: -,+,1,2 then Sync(span 2),3,4', () => {
    render(<PadGrid />)

    const grid = screen.getByTestId('pad-deck1-extra-1').closest('.deck-pads-grid') as HTMLElement
    const cells = Array.from(grid.children)
    const testIds = cells.map((cell) => cell.getAttribute('data-testid'))

    expect(testIds).toEqual([
      'pad-deck1-extra-1',
      'pad-deck1-extra-2',
      'pad-deck1-loop-in',
      'pad-deck1-reloop-exit',
      'pad-deck1-extra-3',
      'pad-deck1-loop-out',
      'pad-deck1-loop-halve'
    ])
    expect(screen.getByTestId('pad-deck1-extra-3')).toHaveClass('col-span-2')
  })

  it('lays out deck B as one 4-column grid: 1,2,-,+ then 3,4,Sync(span 2)', () => {
    render(<PadGrid />)

    const grid = screen.getByTestId('pad-deck2-extra-1').closest('.deck-pads-grid') as HTMLElement
    const cells = Array.from(grid.children)
    const testIds = cells.map((cell) => cell.getAttribute('data-testid'))

    expect(testIds).toEqual([
      'pad-deck2-loop-in',
      'pad-deck2-reloop-exit',
      'pad-deck2-extra-1',
      'pad-deck2-extra-2',
      'pad-deck2-loop-out',
      'pad-deck2-loop-halve',
      'pad-deck2-extra-3'
    ])
    expect(screen.getByTestId('pad-deck2-extra-3')).toHaveClass('col-span-2')
  })

  it('does not render pads from any other (locked-out) bank', () => {
    render(<PadGrid />)

    expect(screen.queryByTestId('pad-deck1-sampler-1')).not.toBeInTheDocument()
    expect(screen.queryByTestId('pad-deck1-hotcue-1-activate')).not.toBeInTheDocument()
    expect(screen.queryByTestId('pad-deck1-effect-1')).not.toBeInTheDocument()
  })

  it('labels every numbered pad by its position (1-4)', () => {
    render(<PadGrid />)

    deck1LoopPads.forEach((padId, index) => {
      expect(screen.getByTestId(`pad-${padId}`)).toHaveTextContent(String(index + 1))
    })
  })

  it('renders 3 extra always-visible pads per deck, labeled -/+/Sync', () => {
    render(<PadGrid />)

    expect(screen.getByTestId('pad-deck1-extra-1')).toHaveTextContent('-')
    expect(screen.getByTestId('pad-deck1-extra-2')).toHaveTextContent('+')
    expect(screen.getByTestId('pad-deck1-extra-3')).toHaveTextContent('Sync')
  })

  it('shows the deck title suffixed with "- Loop" for both decks', () => {
    render(<PadGrid />)

    expect(screen.getByText('Deck A - Loop')).toBeInTheDocument()
    expect(screen.getByText('Deck B - Loop')).toBeInTheDocument()
  })

  it('every visible pad shows the "Empty" placeholder when unassigned', () => {
    render(<PadGrid />)

    for (const padId of visiblePads) {
      expect(screen.getByTestId(`pad-${padId}`)).toHaveTextContent('Empty')
    }
  })

  it('shows the assigned sample name instead of "Empty" once assigned', () => {
    act(() => {
      useAppStore.getState().assignSample('deck1-loop-in', '/music/kick.wav', 'kick')
    })
    render(<PadGrid />)

    expect(screen.getByTestId('pad-deck1-loop-in')).toHaveTextContent('kick')
  })

  it('clicking a pad opens the OS file picker and assigns the chosen file to that pad', async () => {
    showOpenAudioFileDialogMock.mockResolvedValue(['/music/kick.wav'])
    const user = userEvent.setup()
    render(<PadGrid />)

    await user.click(screen.getByTestId('pad-deck1-loop-in'))

    expect(showOpenAudioFileDialogMock).toHaveBeenCalled()
    expect(assignSampleToPadMock).toHaveBeenCalledWith('deck1-loop-in', '/music/kick.wav')
  })

  it('clicking a pad does nothing further if the file picker is cancelled (empty selection)', async () => {
    showOpenAudioFileDialogMock.mockResolvedValue([])
    const user = userEvent.setup()
    render(<PadGrid />)

    await user.click(screen.getByTestId('pad-deck1-loop-in'))

    expect(assignSampleToPadMock).not.toHaveBeenCalled()
  })

  it('takes a track dragged from a queue as its sample', async () => {
    render(<PadGrid />)
    const pad = screen.getByTestId('pad-deck1-loop-in')

    await act(async () => {
      fireDrag('drop', pad, queueRowDrag(2, 'abc', '/music/kick.wav'))
    })

    expect(assignSampleToPadMock).toHaveBeenCalledWith('deck1-loop-in', '/music/kick.wav')
  })

  it('assigns a sample when a real OS file is dropped onto a pad', async () => {
    const getPathForFile = vi.fn(() => '/music/dropped-from-os.wav')
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: { showOpenAudioFileDialog: showOpenAudioFileDialogMock, getPathForFile }
    })
    render(<PadGrid />)
    const pad = screen.getByTestId('pad-deck1-loop-in')

    const fakeFile = {} as File
    await act(async () => {
      fireDrag('drop', pad, new FakeDataTransfer({ files: [fakeFile] }))
    })

    expect(getPathForFile).toHaveBeenCalledWith(fakeFile)
    expect(assignSampleToPadMock).toHaveBeenCalledWith(
      'deck1-loop-in',
      '/music/dropped-from-os.wav'
    )
  })

  // Regression: a file path used to be accepted as plain text, which is also what any text
  // selection carries. A sentence dragged onto a pad was sent to the decoder as a file name.
  it('refuses dragged text while it hovers and loads nothing if it is dropped anyway', async () => {
    render(<PadGrid />)
    const pad = screen.getByTestId('pad-deck1-loop-in')
    const text = new FakeDataTransfer({ data: { 'text/plain': '/music/kick.wav' } })

    // Not cancelled: that is how a target says no, and the browser then shows "not allowed".
    let delivered = false
    act(() => {
      delivered = fireDrag('dragover', pad, text)
    })
    expect(delivered).toBe(true)
    expect(pad).toHaveAttribute('data-drop-target', 'false')

    await act(async () => {
      fireDrag('drop', pad, text)
    })
    expect(assignSampleToPadMock).not.toHaveBeenCalled()
  })

  it('shows which pad a dragged track would land on, as a copy, until it leaves or is dropped', async () => {
    render(<PadGrid />)
    const pad = screen.getByTestId('pad-deck1-loop-in')
    const neighbour = screen.getByTestId('pad-deck1-loop-out')
    const track = queueRowDrag(1, 'abc', '/music/kick.wav')

    let delivered = true
    act(() => {
      delivered = fireDrag('dragover', pad, track)
    })
    expect(delivered).toBe(false) // accepted
    expect(track.dropEffect).toBe('copy')
    expect(pad).toHaveAttribute('data-drop-target', 'true')
    expect(pad).toHaveClass('pad-drop-target')
    expect(neighbour).toHaveAttribute('data-drop-target', 'false')

    // Onto the pad's own label: still over the pad.
    act(() => {
      fireDrag('dragleave', pad, track, { relatedTarget: pad.querySelector('.pad-label') })
    })
    expect(pad).toHaveAttribute('data-drop-target', 'true')

    act(() => {
      fireDrag('dragleave', pad, track, { relatedTarget: neighbour })
    })
    expect(pad).toHaveAttribute('data-drop-target', 'false')

    act(() => {
      fireDrag('dragover', pad, track)
    })
    await act(async () => {
      fireDrag('drop', pad, track)
    })
    expect(pad).toHaveAttribute('data-drop-target', 'false')
  })

  it('accepts files from the operating system while they hover', () => {
    render(<PadGrid />)
    const pad = screen.getByTestId('pad-deck1-loop-in')

    let delivered = true
    act(() => {
      delivered = fireDrag('dragover', pad, new FakeDataTransfer({ files: [{} as File] }))
    })

    expect(delivered).toBe(false)
    expect(pad).toHaveAttribute('data-drop-target', 'true')
  })

  it("right-clicking an assigned pad's sample name shows an editable input", async () => {
    act(() => {
      useAppStore.getState().assignSample('deck1-loop-in', '/music/kick.wav', 'kick')
    })
    const user = userEvent.setup()
    render(<PadGrid />)

    await user.pointer({ keys: '[MouseRight]', target: screen.getByText('kick') })

    expect(screen.getByDisplayValue('kick')).toBeInTheDocument()
  })

  it('committing an edited name (Enter) calls renamePad and exits edit mode', async () => {
    act(() => {
      useAppStore.getState().assignSample('deck1-loop-in', '/music/kick.wav', 'kick')
    })
    const user = userEvent.setup()
    render(<PadGrid />)

    await user.pointer({ keys: '[MouseRight]', target: screen.getByText('kick') })
    const input = screen.getByDisplayValue('kick')
    await user.clear(input)
    await user.type(input, 'my kick{Enter}')

    expect(useAppStore.getState().pads['deck1-loop-in'].sampleName).toBe('my kick')
    expect(screen.queryByDisplayValue('my kick')).not.toBeInTheDocument()
    expect(screen.getByText('my kick')).toBeInTheDocument()
  })

  it('pressing Escape cancels the edit without committing', async () => {
    act(() => {
      useAppStore.getState().assignSample('deck1-loop-in', '/music/kick.wav', 'kick')
    })
    const user = userEvent.setup()
    render(<PadGrid />)

    await user.pointer({ keys: '[MouseRight]', target: screen.getByText('kick') })
    const input = screen.getByDisplayValue('kick')
    await user.clear(input)
    await user.type(input, 'discard me{Escape}')

    expect(useAppStore.getState().pads['deck1-loop-in'].sampleName).toBe('kick')
    expect(screen.getByText('kick')).toBeInTheDocument()
  })

  it('right-clicking an unassigned ("Empty") pad does not enter edit mode', async () => {
    const user = userEvent.setup()
    render(<PadGrid />)

    await user.pointer({
      keys: '[MouseRight]',
      target: screen.getByTestId('pad-deck1-reloop-exit')
    })

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  describe('deck panel border follows the deck accent color', () => {
    it('deck 1 is orange/primary, deck 2 is purple/tertiary', () => {
      render(<PadGrid />)

      expect(document.querySelector('.deck-panel-1')).toHaveClass('border-primary')
      expect(document.querySelector('.deck-panel-2')).toHaveClass('border-tertiary')
    })

    it('every pad tile in a deck also gets that deck accent border color', () => {
      render(<PadGrid />)

      for (const padId of deck1LoopPads) {
        expect(screen.getByTestId(`pad-${padId}`)).toHaveClass('border-primary')
      }
      for (const padId of deck2LoopPads) {
        expect(screen.getByTestId(`pad-${padId}`)).toHaveClass('border-tertiary')
      }
    })
  })

  describe('playback mode icons', () => {
    it('defaults to the toggle-play-stop mode selected, colored with the deck accent', () => {
      render(<PadGrid />)

      const button = screen.getByTestId('pad-deck1-loop-in-mode-toggle-play-stop')
      expect(button).toHaveAttribute('aria-pressed', 'true')
      expect(button).toHaveClass('text-primary')
    })

    it('clicking a mode icon calls setPlaybackMode and moves the selected styling to it', async () => {
      const user = userEvent.setup()
      render(<PadGrid />)

      await user.click(screen.getByTestId('pad-deck1-loop-in-mode-loop'))

      expect(useAppStore.getState().pads['deck1-loop-in'].playbackMode).toBe('loop')
      expect(screen.getByTestId('pad-deck1-loop-in-mode-loop')).toHaveAttribute(
        'aria-pressed',
        'true'
      )
      expect(screen.getByTestId('pad-deck1-loop-in-mode-toggle-play-stop')).toHaveAttribute(
        'aria-pressed',
        'false'
      )
    })

    it('clicking a mode icon does not also open the file picker (click is scoped to the icon)', async () => {
      const user = userEvent.setup()
      render(<PadGrid />)

      await user.click(screen.getByTestId('pad-deck1-loop-in-mode-loop'))

      expect(showOpenAudioFileDialogMock).not.toHaveBeenCalled()
    })
  })

  describe('gain knob', () => {
    it('renders a gain knob per pad reflecting the current gain trim', () => {
      act(() => {
        useAppStore.getState().setGainTrim('deck1-loop-in', 0.5)
      })
      render(<PadGrid />)

      const knob = within(screen.getByTestId('pad-deck1-loop-in')).getByRole('slider')
      expect(knob).toHaveAttribute('aria-valuenow', '0.5')
    })

    it('dragging the knob does not also open the file picker', async () => {
      const user = userEvent.setup()
      render(<PadGrid />)

      const knob = within(screen.getByTestId('pad-deck1-loop-in')).getByRole('slider')
      await user.click(knob)

      expect(showOpenAudioFileDialogMock).not.toHaveBeenCalled()
    })
  })
})
