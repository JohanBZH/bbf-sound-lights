// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import VoteDisplay from './VoteDisplay'
import type { VoteDisplayState } from '../../../shared/types/soundcheck'

let listener: ((state: VoteDisplayState) => void) | null
let getVoteDisplayState: ReturnType<typeof vi.fn>
let closeVoteDisplay: ReturnType<typeof vi.fn>
let toggleVoteDisplayFrameless: ReturnType<typeof vi.fn>

function stubApi(getState: ReturnType<typeof vi.fn>): void {
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      getVoteDisplayState: getState,
      closeVoteDisplay,
      toggleVoteDisplayFrameless,
      onVoteDisplayState: vi.fn((next: (state: VoteDisplayState) => void) => {
        listener = next
        return () => {}
      })
    }
  })
}

beforeEach(() => {
  listener = null
  getVoteDisplayState = vi.fn(() =>
    Promise.resolve<VoteDisplayState>({ phase: 'ready', labels: ['Pizza', 'Sushi'] })
  )
  closeVoteDisplay = vi.fn(() => Promise.resolve())
  toggleVoteDisplayFrameless = vi.fn(() => Promise.resolve())
  stubApi(getVoteDisplayState)
})

afterEach(cleanup)

describe('VoteDisplay', () => {
  it('loads the current state and renders the voting choices', async () => {
    render(<VoteDisplay />)
    await waitFor(() =>
      expect(screen.getByTestId('vote-display-title')).toHaveTextContent(
        'Préparez-vous à voter pour Pizza ou Sushi'
      )
    )
    expect(screen.getByTestId('vote-display')).toHaveAttribute('data-phase', 'ready')
  })

  it('renders the recording, score and winner phases pushed by the main process', () => {
    stubApi(vi.fn(() => new Promise<VoteDisplayState>(() => {})))
    const { container } = render(<VoteDisplay />)

    act(() => listener!({ phase: 'recording', takeNumber: 1, label: 'Pizza' }))
    expect(screen.getByTestId('vote-display-title')).toHaveTextContent('Faites du bruit pour Pizza')
    expect(container.querySelector('.vote-display__bars')).not.toBeNull()

    act(() => listener!({ phase: 'score', takeNumber: 1, label: 'Pizza', score: 50 }))
    expect(screen.getByTestId('vote-display-title')).toHaveTextContent('Vote Pizza:')
    expect(screen.getByTestId('vote-display-score')).toHaveTextContent('50')

    act(() => listener!({ phase: 'winner', takeNumber: 2, label: 'Sushi', score: 75 }))
    expect(screen.getByTestId('vote-display-title')).toHaveTextContent('Vote Sushi wins!')
    expect(screen.getByTestId('vote-display-score')).toHaveTextContent('75')
    expect(screen.getByTestId('vote-display')).toHaveAttribute('data-phase', 'winner')
  })

  it('asks the main process to close the window on Escape', () => {
    render(<VoteDisplay />)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(closeVoteDisplay).toHaveBeenCalled()
  })

  it('toggles frameless fullscreen on double-click', () => {
    render(<VoteDisplay />)
    fireEvent.doubleClick(screen.getByTestId('vote-display'))
    expect(toggleVoteDisplayFrameless).toHaveBeenCalled()
  })
})
