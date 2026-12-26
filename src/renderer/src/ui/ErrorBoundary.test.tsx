// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import ErrorBoundary from './ErrorBoundary'

let shouldThrow = false

function Fragile(): React.JSX.Element {
  if (shouldThrow) {
    throw new Error("Cannot read properties of undefined (reading 'crossfader')")
  }
  return <p>the interface</p>
}

beforeEach(() => {
  shouldThrow = false
  // React logs the caught error itself; keep the test output readable.
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('ErrorBoundary', () => {
  it('renders its children when nothing goes wrong', () => {
    render(
      <ErrorBoundary>
        <Fragile />
      </ErrorBoundary>
    )

    expect(screen.getByText('the interface')).toBeInTheDocument()
  })

  // Without a boundary React unmounts everything: a blank window, with the audio still
  // playing behind it and no control left to stop it.
  it('shows what happened instead of a blank window when a component throws while rendering', () => {
    shouldThrow = true

    render(
      <ErrorBoundary>
        <Fragile />
      </ErrorBoundary>
    )

    expect(screen.getByRole('alert')).toHaveTextContent('The interface hit an error')
    expect(screen.getByRole('alert')).toHaveTextContent("reading 'crossfader'")
    expect(console.error).toHaveBeenCalled()
  })

  it('draws the interface again on request, once the cause is gone', () => {
    shouldThrow = true
    render(
      <ErrorBoundary>
        <Fragile />
      </ErrorBoundary>
    )

    shouldThrow = false
    fireEvent.click(screen.getByRole('button', { name: /redraw the interface/i }))

    expect(screen.getByText('the interface')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('stays on the error screen if the cause is still there', () => {
    shouldThrow = true
    render(
      <ErrorBoundary>
        <Fragile />
      </ErrorBoundary>
    )

    fireEvent.click(screen.getByRole('button', { name: /redraw the interface/i }))

    expect(screen.getByRole('alert')).toBeInTheDocument()
  })
})
