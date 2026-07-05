// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { act } from 'react'
import PadGrid from './PadGrid'
import { padIdsForDeckMode } from '../../../shared/types/deckMode'
import { useAppStore } from '../store/appStore'

const assignSampleToPadMock = vi.fn<(padId: string, filePath: string) => Promise<void>>(() =>
  Promise.resolve()
)
vi.mock('./assignSampleToPad', () => ({
  assignSampleToPad: (padId: string, filePath: string) => assignSampleToPadMock(padId, filePath)
}))

const deck1SamplerPads = padIdsForDeckMode(1, 'sampler')
const deck2SamplerPads = padIdsForDeckMode(2, 'sampler')
const visiblePadsByDefault = [...deck1SamplerPads, ...deck2SamplerPads]

afterEach(cleanup)

beforeEach(() => {
  assignSampleToPadMock.mockClear()
  useAppStore.getState().setDeckMode(1, 'sampler')
  useAppStore.getState().setDeckMode(2, 'sampler')
})

describe('PadGrid', () => {
  it('shows no pad config panel when nothing is selected', () => {
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

    expect(screen.queryByText(/channel 1/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/channel 2/i)).not.toBeInTheDocument()
  })

  it('selecting a deck1 pad shows its config panel inline in deck 1, not deck 2', () => {
    render(<PadGrid selectedPadId="deck1-sampler-1" onPadClick={vi.fn()} />)

    expect(screen.getByText(/channel 1/i)).toBeInTheDocument()
    expect(screen.queryByText(/channel 2/i)).not.toBeInTheDocument()
  })

  it('selecting a deck2 pad shows its config panel inline in deck 2, not deck 1', () => {
    render(<PadGrid selectedPadId="deck2-sampler-1" onPadClick={vi.fn()} />)

    expect(screen.getByText(/channel 2/i)).toBeInTheDocument()
    expect(screen.queryByText(/channel 1/i)).not.toBeInTheDocument()
  })

  it('renders exactly the 8 mode pads plus 6 always-visible extra pads (14 total)', () => {
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

    for (const padId of visiblePadsByDefault) {
      expect(screen.getByTestId(`pad-${padId}`)).toBeInTheDocument()
    }
    expect(screen.getAllByTestId(/^pad-/)).toHaveLength(14)
  })

  it('lays out deck A as one 4-column grid: -,+,1,2 then Sync(span 2),3,4', () => {
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

    const grid = screen.getByTestId('pad-deck1-extra-1').closest('.deck-pads-grid') as HTMLElement
    const cells = Array.from(grid.children)
    const testIds = cells.map((cell) => cell.getAttribute('data-testid'))

    expect(testIds).toEqual([
      'pad-deck1-extra-1',
      'pad-deck1-extra-2',
      'pad-deck1-sampler-1',
      'pad-deck1-sampler-2',
      'pad-deck1-extra-3',
      'pad-deck1-sampler-3',
      'pad-deck1-sampler-4'
    ])
    expect(screen.getByTestId('pad-deck1-extra-3')).toHaveClass('col-span-2')
  })

  it('lays out deck B as one 4-column grid: 1,2,-,+ then 3,4,Sync(span 2)', () => {
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

    const grid = screen.getByTestId('pad-deck2-extra-1').closest('.deck-pads-grid') as HTMLElement
    const cells = Array.from(grid.children)
    const testIds = cells.map((cell) => cell.getAttribute('data-testid'))

    expect(testIds).toEqual([
      'pad-deck2-sampler-1',
      'pad-deck2-sampler-2',
      'pad-deck2-extra-1',
      'pad-deck2-extra-2',
      'pad-deck2-sampler-3',
      'pad-deck2-sampler-4',
      'pad-deck2-extra-3'
    ])
    expect(screen.getByTestId('pad-deck2-extra-3')).toHaveClass('col-span-2')
  })

  it('does not render pads from a deck hidden (non-active) groups', () => {
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

    expect(screen.queryByTestId('pad-deck1-loop-in')).not.toBeInTheDocument()
    expect(screen.queryByTestId('pad-deck1-hotcue-1-activate')).not.toBeInTheDocument()
    expect(screen.queryByTestId('pad-deck1-effect-1')).not.toBeInTheDocument()
  })

  it('labels every pad by its position (1-4) rather than a descriptive name, regardless of mode', async () => {
    const user = userEvent.setup()
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

    for (const padId of deck1SamplerPads) {
      const index = deck1SamplerPads.indexOf(padId)
      expect(screen.getByTestId(`pad-${padId}`)).toHaveTextContent(String(index + 1))
    }

    await user.click(screen.getByTestId('deck-1-mode-tab-loop'))
    const deck1LoopPads = padIdsForDeckMode(1, 'loop')
    deck1LoopPads.forEach((padId, index) => {
      expect(screen.getByTestId(`pad-${padId}`)).toHaveTextContent(String(index + 1))
    })
  })

  it('renders 3 extra always-visible pads per deck, labeled -/+/Sync, regardless of the active mode tab', async () => {
    const user = userEvent.setup()
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

    for (const padId of ['deck1-extra-1', 'deck1-extra-2', 'deck1-extra-3']) {
      expect(screen.getByTestId(`pad-${padId}`)).toBeInTheDocument()
    }
    expect(screen.getByTestId('pad-deck1-extra-1')).toHaveTextContent('-')
    expect(screen.getByTestId('pad-deck1-extra-2')).toHaveTextContent('+')
    expect(screen.getByTestId('pad-deck1-extra-3')).toHaveTextContent('Sync')

    await user.click(screen.getByTestId('deck-1-mode-tab-loop'))

    for (const padId of ['deck1-extra-1', 'deck1-extra-2', 'deck1-extra-3']) {
      expect(screen.getByTestId(`pad-${padId}`)).toBeInTheDocument()
    }
  })

  it('extra pads are fully functional pads: selectable and sample-assignable like positions 1-4', async () => {
    const onPadClick = vi.fn()
    const user = userEvent.setup()
    render(<PadGrid selectedPadId="deck1-extra-2" onPadClick={onPadClick} />)

    expect(screen.getByTestId('pad-deck1-extra-2')).toHaveAttribute('data-selected', 'true')

    await user.click(screen.getByTestId('pad-deck1-extra-1'))
    expect(onPadClick).toHaveBeenCalledWith('deck1-extra-1')
  })

  it('every visible pad shows the "Empty" placeholder (no sample-assignment data exists yet)', () => {
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

    for (const padId of visiblePadsByDefault) {
      const cell = screen.getByTestId(`pad-${padId}`)
      expect(cell).toHaveTextContent('Empty')
    }
  })

  it('every visible LED indicator is off (no sample assigned to any pad yet)', () => {
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

    for (const padId of visiblePadsByDefault) {
      const led = screen.getByTestId(`led-${padId}`)
      expect(led).toHaveAttribute('data-led-state', 'off')
    }
  })

  it("re-renders without crashing after a store update to a pad's pressed state", () => {
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

    act(() => {
      useAppStore.getState().padPressed('deck1-sampler-1')
    })

    expect(screen.getAllByTestId(/^pad-/)).toHaveLength(14)
  })

  it('shows the assigned sample name instead of "Empty" once assigned', () => {
    act(() => {
      useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')
    })
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

    expect(screen.getByTestId('pad-deck1-sampler-1')).toHaveTextContent('kick')
  })

  it('calls onPadClick with the pad id when a pad is clicked', async () => {
    const onPadClick = vi.fn()
    const user = userEvent.setup()
    render(<PadGrid selectedPadId={null} onPadClick={onPadClick} />)

    await user.click(screen.getByTestId('pad-deck1-sampler-1'))

    expect(onPadClick).toHaveBeenCalledWith('deck1-sampler-1')
  })

  it('marks the selected pad distinctly from unselected pads', () => {
    render(<PadGrid selectedPadId="deck1-sampler-1" onPadClick={vi.fn()} />)

    expect(screen.getByTestId('pad-deck1-sampler-1')).toHaveAttribute('data-selected', 'true')
    expect(screen.getByTestId('pad-deck1-sampler-2')).toHaveAttribute('data-selected', 'false')
  })

  it('assigns a sample when a file path is dropped onto a pad', async () => {
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)
    const pad = screen.getByTestId('pad-deck1-sampler-1')

    const dataTransfer = { getData: () => '/music/kick.wav' }
    await act(async () => {
      pad.dispatchEvent(
        Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer })
      )
    })

    expect(assignSampleToPadMock).toHaveBeenCalledWith('deck1-sampler-1', '/music/kick.wav')
  })

  it('assigns a sample when a real OS file is dropped onto a pad', async () => {
    const getPathForFile = vi.fn(() => '/music/dropped-from-os.wav')
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: { getPathForFile }
    })
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)
    const pad = screen.getByTestId('pad-deck1-sampler-1')

    const fakeFile = {} as File
    const dataTransfer = { getData: () => '', files: [fakeFile] }
    await act(async () => {
      pad.dispatchEvent(
        Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer })
      )
    })

    expect(getPathForFile).toHaveBeenCalledWith(fakeFile)
    expect(assignSampleToPadMock).toHaveBeenCalledWith(
      'deck1-sampler-1',
      '/music/dropped-from-os.wav'
    )
  })

  it('uses only the first file when multiple OS files are dropped onto one pad', async () => {
    const getPathForFile = vi.fn((file: File) => (file as unknown as { name: string }).name)
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: { getPathForFile }
    })
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)
    const pad = screen.getByTestId('pad-deck1-sampler-2')

    const fileA = { name: '/music/a.wav' } as unknown as File
    const fileB = { name: '/music/b.wav' } as unknown as File
    const dataTransfer = { getData: () => '', files: [fileA, fileB] }
    await act(async () => {
      pad.dispatchEvent(
        Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer })
      )
    })

    expect(assignSampleToPadMock).toHaveBeenCalledWith('deck1-sampler-2', '/music/a.wav')
    expect(assignSampleToPadMock).not.toHaveBeenCalledWith('deck1-sampler-2', '/music/b.wav')
  })

  it("right-clicking an assigned pad's sample name shows an editable input", async () => {
    act(() => {
      useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')
    })
    const user = userEvent.setup()
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

    await user.pointer({ keys: '[MouseRight]', target: screen.getByText('kick') })

    expect(screen.getByDisplayValue('kick')).toBeInTheDocument()
  })

  it('committing an edited name (Enter) calls renamePad and exits edit mode', async () => {
    act(() => {
      useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')
    })
    const user = userEvent.setup()
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

    await user.pointer({ keys: '[MouseRight]', target: screen.getByText('kick') })
    const input = screen.getByDisplayValue('kick')
    await user.clear(input)
    await user.type(input, 'my kick{Enter}')

    expect(useAppStore.getState().pads['deck1-sampler-1'].sampleName).toBe('my kick')
    expect(screen.queryByDisplayValue('my kick')).not.toBeInTheDocument()
    expect(screen.getByText('my kick')).toBeInTheDocument()
  })

  it('pressing Escape cancels the edit without committing', async () => {
    act(() => {
      useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')
    })
    const user = userEvent.setup()
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

    await user.pointer({ keys: '[MouseRight]', target: screen.getByText('kick') })
    const input = screen.getByDisplayValue('kick')
    await user.clear(input)
    await user.type(input, 'discard me{Escape}')

    expect(useAppStore.getState().pads['deck1-sampler-1'].sampleName).toBe('kick')
    expect(screen.getByText('kick')).toBeInTheDocument()
  })

  it('right-clicking an unassigned ("Empty") pad does not enter edit mode', async () => {
    const user = userEvent.setup()
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

    await user.pointer({
      keys: '[MouseRight]',
      target: screen.getByTestId('pad-deck1-sampler-2')
    })

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  describe('deck mode tabs', () => {
    it('clicking a tab switches that deck visible pad group', async () => {
      const user = userEvent.setup()
      render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

      await user.click(screen.getByTestId('deck-1-mode-tab-loop'))

      for (const padId of padIdsForDeckMode(1, 'loop')) {
        expect(screen.getByTestId(`pad-${padId}`)).toBeInTheDocument()
      }
      expect(screen.queryByTestId('pad-deck1-sampler-1')).not.toBeInTheDocument()
    })

    it('switching deck 1 tab does not affect deck 2 visible group', async () => {
      const user = userEvent.setup()
      render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

      await user.click(screen.getByTestId('deck-1-mode-tab-effect'))

      for (const padId of deck2SamplerPads) {
        expect(screen.getByTestId(`pad-${padId}`)).toBeInTheDocument()
      }
    })

    it('each deck tabs can be switched independently', async () => {
      const user = userEvent.setup()
      render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

      await user.click(screen.getByTestId('deck-1-mode-tab-hotcue'))
      await user.click(screen.getByTestId('deck-2-mode-tab-effect'))

      for (const padId of padIdsForDeckMode(1, 'hotcue')) {
        expect(screen.getByTestId(`pad-${padId}`)).toBeInTheDocument()
      }
      for (const padId of padIdsForDeckMode(2, 'effect')) {
        expect(screen.getByTestId(`pad-${padId}`)).toBeInTheDocument()
      }
    })
  })

  describe('deck panel border follows the active mode tab', () => {
    it('defaults to the sampler mode border color', () => {
      render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

      expect(document.querySelector('.deck-panel-1')).toHaveClass('border-primary')
    })

    it('switching a deck tab updates that deck border color to match', async () => {
      const user = userEvent.setup()
      render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

      await user.click(screen.getByTestId('deck-1-mode-tab-effect'))

      expect(document.querySelector('.deck-panel-1')).toHaveClass('border-quaternary')
      expect(document.querySelector('.deck-panel-1')).not.toHaveClass('border-primary')
    })

    it('switching deck 1 does not change deck 2 border color', async () => {
      const user = userEvent.setup()
      render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

      await user.click(screen.getByTestId('deck-1-mode-tab-hotcue'))

      expect(document.querySelector('.deck-panel-1')).toHaveClass('border-tertiary')
      expect(document.querySelector('.deck-panel-2')).toHaveClass('border-primary')
    })

    it('every pad tile in the deck also gets the active mode border color, not just the panel', async () => {
      const user = userEvent.setup()
      render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

      await user.click(screen.getByTestId('deck-1-mode-tab-effect'))

      for (const padId of padIdsForDeckMode(1, 'effect')) {
        expect(screen.getByTestId(`pad-${padId}`)).toHaveClass('border-quaternary')
      }
    })

    it('switching a pad tile mode updates its border away from the previous mode color', async () => {
      const user = userEvent.setup()
      render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

      await user.click(screen.getByTestId('deck-1-mode-tab-loop'))

      for (const padId of padIdsForDeckMode(1, 'loop')) {
        expect(screen.getByTestId(`pad-${padId}`)).toHaveClass('border-secondary')
        expect(screen.getByTestId(`pad-${padId}`)).not.toHaveClass('border-primary')
      }
    })

    it('the "Deck A" title text color also follows the active mode', async () => {
      const user = userEvent.setup()
      render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

      expect(screen.getByText('Deck A')).toHaveClass('text-primary')

      await user.click(screen.getByTestId('deck-1-mode-tab-hotcue'))

      expect(screen.getByText('Deck A')).toHaveClass('text-tertiary')
    })

    it('the panel background is tinted with a color-mix of the active mode color', async () => {
      const user = userEvent.setup()
      render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

      const panel = document.querySelector('.deck-panel-1') as HTMLElement
      expect(panel.style.backgroundColor).toContain('--color-primary')

      await user.click(screen.getByTestId('deck-1-mode-tab-loop'))

      expect(panel.style.backgroundColor).toContain('--color-secondary')
    })
  })

  describe('hidden-tab "still playing" indicator', () => {
    beforeEach(() => {
      act(() => {
        useAppStore.setState((state) => ({
          pads: {
            ...state.pads,
            'deck1-loop-in': { ...state.pads['deck1-loop-in'], filePath: null, playing: false },
            'deck1-hotcue-1-activate': {
              ...state.pads['deck1-hotcue-1-activate'],
              filePath: null,
              playing: false
            }
          }
        }))
      })
    })

    it('renders a blinking dot on the visible tile whose hidden-group counterpart is playing', () => {
      act(() => {
        useAppStore.setState((state) => ({
          pads: {
            ...state.pads,
            'deck1-loop-in': {
              ...state.pads['deck1-loop-in'],
              filePath: '/music/x.wav',
              playing: true
            }
          }
        }))
      })

      render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

      const indicator = screen.getByTestId('hidden-indicator-deck1-sampler-1')
      expect(indicator).toBeInTheDocument()
      expect(indicator.className).toContain('bg-secondary')
    })

    it('renders no dots anywhere when nothing is playing in any hidden group', () => {
      render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

      expect(screen.queryByTestId(/^hidden-indicator-/)).not.toBeInTheDocument()
    })

    it('switching to the tab that was playing shows it normally, with no dot on itself', async () => {
      act(() => {
        useAppStore.setState((state) => ({
          pads: {
            ...state.pads,
            'deck1-loop-in': {
              ...state.pads['deck1-loop-in'],
              filePath: '/music/x.wav',
              playing: true
            }
          }
        }))
      })
      const user = userEvent.setup()
      render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

      await user.click(screen.getByTestId('deck-1-mode-tab-loop'))

      expect(screen.queryByTestId('hidden-indicator-deck1-loop-in')).not.toBeInTheDocument()
    })

    it('after switching tabs, a different still-hidden playing group gets its own dot', async () => {
      act(() => {
        useAppStore.setState((state) => ({
          pads: {
            ...state.pads,
            'deck1-loop-in': {
              ...state.pads['deck1-loop-in'],
              filePath: '/music/x.wav',
              playing: true
            },
            'deck1-hotcue-1-activate': {
              ...state.pads['deck1-hotcue-1-activate'],
              filePath: '/music/y.wav',
              playing: true
            }
          }
        }))
      })
      const user = userEvent.setup()
      render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

      await user.click(screen.getByTestId('deck-1-mode-tab-loop'))

      const indicator = screen.getByTestId('hidden-indicator-deck1-loop-in')
      expect(indicator).toBeInTheDocument()
      expect(indicator.className).toContain('bg-tertiary')
    })
  })
})
