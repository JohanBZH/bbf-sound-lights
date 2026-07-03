// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { act } from 'react'
import PadGrid from './PadGrid'
import { ALL_PAD_IDS } from '../../../shared/types/padId'
import { useAppStore } from '../store/appStore'

afterEach(cleanup)

describe('PadGrid', () => {
  it('renders exactly one pad cell per ALL_PAD_IDS entry', () => {
    render(<PadGrid />)

    for (const padId of ALL_PAD_IDS) {
      expect(screen.getByTestId(`pad-${padId}`)).toBeInTheDocument()
    }
    expect(screen.getAllByTestId(/^pad-/)).toHaveLength(ALL_PAD_IDS.length)
  })

  it('every pad shows the "Empty" placeholder (no sample-assignment data exists yet)', () => {
    render(<PadGrid />)

    for (const padId of ALL_PAD_IDS) {
      const cell = screen.getByTestId(`pad-${padId}`)
      expect(cell).toHaveTextContent('Empty')
    }
  })

  it('every LED indicator is off (no sample assigned to any pad yet)', () => {
    render(<PadGrid />)

    for (const padId of ALL_PAD_IDS) {
      const led = screen.getByTestId(`led-${padId}`)
      expect(led).toHaveAttribute('data-led-state', 'off')
    }
  })

  it("re-renders without crashing after a store update to a pad's pressed state", () => {
    render(<PadGrid />)

    act(() => {
      useAppStore.getState().padPressed('deck1-sampler-1')
    })

    expect(screen.getAllByTestId(/^pad-/)).toHaveLength(ALL_PAD_IDS.length)
  })
})
