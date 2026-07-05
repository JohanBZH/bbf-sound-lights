// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import ConnectionStatus from './ConnectionStatus'
import { useAppStore } from '../store/appStore'

afterEach(cleanup)

beforeEach(() => {
  act(() => {
    useAppStore.getState().setMidiConnection('disconnected', null)
  })
})

describe('ConnectionStatus', () => {
  it('shows "Deck on" when connected', () => {
    act(() => {
      useAppStore.getState().setMidiConnection('connected', 'DJControl Instinct')
    })
    render(<ConnectionStatus />)

    expect(screen.getByText(/deck on/i)).toBeInTheDocument()
    expect(screen.queryByText(/failed to connect/i)).not.toBeInTheDocument()
  })

  it('shows "Failed to connect deck" when disconnected', () => {
    render(<ConnectionStatus />)

    expect(screen.getByText(/failed to connect deck/i)).toBeInTheDocument()
    expect(screen.queryByText(/deck on/i)).not.toBeInTheDocument()
  })
})
