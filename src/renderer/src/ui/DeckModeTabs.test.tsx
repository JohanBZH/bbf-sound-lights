// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import DeckModeTabs from './DeckModeTabs'
import { useAppStore } from '../store/appStore'
import { DECK_MODES, DECK_MODE_COLOR } from '../../../shared/types/deckMode'

afterEach(cleanup)

beforeEach(() => {
  useAppStore.getState().setDeckMode(1, 'sampler')
  useAppStore.getState().setDeckMode(2, 'sampler')
})

describe('DeckModeTabs', () => {
  it('renders one tab per deck mode', () => {
    render(<DeckModeTabs deckNumber={1} />)

    expect(screen.getByTestId('deck-1-mode-tab-sampler')).toBeInTheDocument()
    expect(screen.getByTestId('deck-1-mode-tab-loop')).toBeInTheDocument()
    expect(screen.getByTestId('deck-1-mode-tab-hotcue')).toBeInTheDocument()
    expect(screen.getByTestId('deck-1-mode-tab-effect')).toBeInTheDocument()
  })

  it('marks the deck current mode tab as selected', () => {
    useAppStore.getState().setDeckMode(1, 'hotcue')
    render(<DeckModeTabs deckNumber={1} />)

    expect(screen.getByTestId('deck-1-mode-tab-hotcue')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('deck-1-mode-tab-sampler')).toHaveAttribute('aria-selected', 'false')
  })

  it.each(DECK_MODES)(
    'the selected %s tab uses its own DECK_MODE_COLOR, not a single shared color',
    (mode) => {
      useAppStore.getState().setDeckMode(1, mode)
      render(<DeckModeTabs deckNumber={1} />)

      expect(screen.getByTestId(`deck-1-mode-tab-${mode}`)).toHaveClass(DECK_MODE_COLOR[mode])
    }
  )

  it('every deck mode maps to a different color class', () => {
    const colors = DECK_MODES.map((mode) => DECK_MODE_COLOR[mode])
    expect(new Set(colors).size).toBe(DECK_MODES.length)
  })

  it('shows a caption clarifying this tab is a software-only view, not the real hardware bank', () => {
    render(<DeckModeTabs deckNumber={1} />)

    expect(screen.getByText(/software view only/i)).toBeInTheDocument()
  })

  it('clicking a tab calls setDeckMode with this deck number and the clicked mode', async () => {
    const user = userEvent.setup()
    render(<DeckModeTabs deckNumber={2} />)

    await user.click(screen.getByTestId('deck-2-mode-tab-effect'))

    expect(useAppStore.getState().deck2Mode).toBe('effect')
    expect(useAppStore.getState().deck1Mode).toBe('sampler')
  })
})
