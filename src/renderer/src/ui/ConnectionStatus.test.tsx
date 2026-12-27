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
  it('shows the connected icon with "Deck on" as tooltip and accessible name, no visible text', () => {
    act(() => {
      useAppStore.getState().setMidiConnection('connected', 'DJControl Instinct')
    })
    render(<ConnectionStatus />)

    const status = screen.getByRole('status')
    expect(status).toHaveAccessibleName('Deck on')
    expect(status).toHaveAttribute('title', 'Deck on')
    expect(status).not.toHaveTextContent(/deck on/i)
  })

  it('shows the failed icon with "Failed to connect deck" as tooltip', () => {
    render(<ConnectionStatus />)

    const status = screen.getByRole('status')
    expect(status).toHaveAccessibleName('Failed to connect deck')
    expect(status).toHaveAttribute('title', 'Failed to connect deck')
  })
})
