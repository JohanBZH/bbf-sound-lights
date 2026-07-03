// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { act } from 'react'
import PadGrid from './PadGrid'
import { ALL_PAD_IDS } from '../../../shared/types/padId'
import { useAppStore } from '../store/appStore'

const assignSampleToPadMock = vi.fn<(padId: string, filePath: string) => Promise<void>>(() =>
  Promise.resolve()
)
vi.mock('./assignSampleToPad', () => ({
  assignSampleToPad: (padId: string, filePath: string) => assignSampleToPadMock(padId, filePath)
}))

afterEach(cleanup)

beforeEach(() => {
  assignSampleToPadMock.mockClear()
})

describe('PadGrid', () => {
  it('renders exactly one pad cell per ALL_PAD_IDS entry', () => {
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

    for (const padId of ALL_PAD_IDS) {
      expect(screen.getByTestId(`pad-${padId}`)).toBeInTheDocument()
    }
    expect(screen.getAllByTestId(/^pad-/)).toHaveLength(ALL_PAD_IDS.length)
  })

  it('every pad shows the "Empty" placeholder (no sample-assignment data exists yet)', () => {
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

    for (const padId of ALL_PAD_IDS) {
      const cell = screen.getByTestId(`pad-${padId}`)
      expect(cell).toHaveTextContent('Empty')
    }
  })

  it('every LED indicator is off (no sample assigned to any pad yet)', () => {
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

    for (const padId of ALL_PAD_IDS) {
      const led = screen.getByTestId(`led-${padId}`)
      expect(led).toHaveAttribute('data-led-state', 'off')
    }
  })

  it("re-renders without crashing after a store update to a pad's pressed state", () => {
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

    act(() => {
      useAppStore.getState().padPressed('deck1-sampler-1')
    })

    expect(screen.getAllByTestId(/^pad-/)).toHaveLength(ALL_PAD_IDS.length)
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

  it("double-clicking an assigned pad's sample name shows an editable input", async () => {
    act(() => {
      useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')
    })
    const user = userEvent.setup()
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

    await user.dblClick(screen.getByText('kick'))

    expect(screen.getByDisplayValue('kick')).toBeInTheDocument()
  })

  it('committing an edited name (Enter) calls renamePad and exits edit mode', async () => {
    act(() => {
      useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')
    })
    const user = userEvent.setup()
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

    await user.dblClick(screen.getByText('kick'))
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

    await user.dblClick(screen.getByText('kick'))
    const input = screen.getByDisplayValue('kick')
    await user.clear(input)
    await user.type(input, 'discard me{Escape}')

    expect(useAppStore.getState().pads['deck1-sampler-1'].sampleName).toBe('kick')
    expect(screen.getByText('kick')).toBeInTheDocument()
  })

  it('double-clicking an unassigned ("Empty") pad does not enter edit mode', async () => {
    const user = userEvent.setup()
    render(<PadGrid selectedPadId={null} onPadClick={vi.fn()} />)

    await user.dblClick(screen.getByTestId('pad-deck1-sampler-2'))

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })
})
