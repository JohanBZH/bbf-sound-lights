// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import Notices from './Notices'
import { useAppStore } from '../store/appStore'

beforeEach(() => {
  vi.useFakeTimers()
  useAppStore.setState({ notices: [] })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const push = (kind: 'error' | 'warning' | 'info', message: string, key?: string): void => {
  act(() => useAppStore.getState().pushNotice({ kind, message, key }))
}

describe('Notices', () => {
  it('renders nothing visible when there is no notice', () => {
    render(<Notices />)

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('shows an error as an alert and other notices as status messages', () => {
    render(<Notices />)

    push('error', 'Could not save the playlist: disk full')
    push('warning', '2 tracks of "set" were not found on disk.')

    expect(screen.getByRole('alert')).toHaveTextContent('Could not save the playlist: disk full')
    expect(screen.getByRole('status')).toHaveTextContent('2 tracks of "set" were not found')
  })

  it('the dismiss button removes the notice', () => {
    render(<Notices />)
    push('error', 'Could not save the playlist: disk full')

    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }))

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(useAppStore.getState().notices).toEqual([])
  })

  it('an info notice goes away after 5 seconds and a warning after 10', () => {
    render(<Notices />)
    push('info', 'Playlist saved')
    push('warning', 'The microphone could not be opened')

    act(() => void vi.advanceTimersByTime(5000))
    expect(screen.queryByText('Playlist saved')).not.toBeInTheDocument()
    expect(screen.getByText('The microphone could not be opened')).toBeInTheDocument()

    act(() => void vi.advanceTimersByTime(5000))
    expect(screen.queryByText('The microphone could not be opened')).not.toBeInTheDocument()
  })

  it('an error stays until it is dismissed', () => {
    render(<Notices />)
    push('error', 'Could not save the playlist: disk full')

    act(() => void vi.advanceTimersByTime(10 * 60 * 1000))

    expect(screen.getByRole('alert')).toBeInTheDocument()
  })

  it('a repeated notice shows its count and restarts its countdown', () => {
    render(<Notices />)
    push('warning', 'Deck A: cannot play "x"', 'deck-a')
    act(() => void vi.advanceTimersByTime(9000))

    push('warning', 'Deck A: cannot play "y"', 'deck-a')
    expect(screen.getByRole('status')).toHaveTextContent('Deck A: cannot play "y"')
    expect(screen.getByRole('status')).toHaveTextContent('(×2)')

    // 9 s + 2 s is past the first notice's 10 s, but only 2 s into the latest one's.
    act(() => void vi.advanceTimersByTime(2000))
    expect(screen.getByRole('status')).toBeInTheDocument()

    act(() => void vi.advanceTimersByTime(8000))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
