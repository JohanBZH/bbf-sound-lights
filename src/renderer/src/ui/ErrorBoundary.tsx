import { Component, type ErrorInfo, type ReactNode } from 'react'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  error: Error | null
}

/**
 * Without a boundary, an exception thrown while rendering any component makes React unmount
 * the whole tree: the window goes blank, with no way back. That is the worst outcome during
 * a show, because the audio (which runs outside React, in the Web Audio graph and the audio
 * elements) is still playing behind a dead interface.
 *
 * This catches the exception, says what happened, and offers to draw the interface again.
 * The store and the audio modules live outside React, so playback and the queues survive.
 *
 * A boundary has to be a class: React only offers the two hooks used here
 * (getDerivedStateFromError, componentDidCatch) on class components.
 */
export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('the interface crashed while rendering:', error, info.componentStack)
  }

  render(): ReactNode {
    const { error } = this.state
    if (error === null) {
      return this.props.children
    }
    return (
      <div
        role="alert"
        className="flex h-full w-full flex-col items-center justify-center gap-4 p-6 text-center text-text"
      >
        <h1 className="text-lg font-semibold">The interface hit an error</h1>
        <p className="max-w-xl text-sm text-text-muted">
          Audio that was playing keeps playing. Redrawing the interface keeps the queues, the pads
          and the mixer as they are.
        </p>
        <pre className="max-h-40 max-w-xl overflow-auto rounded-md bg-background-mute p-3 text-left text-xs whitespace-pre-wrap select-text">
          {error.message}
        </pre>
        <button
          type="button"
          onClick={() => this.setState({ error: null })}
          className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
        >
          Redraw the interface
        </button>
      </div>
    )
  }
}
