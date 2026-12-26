import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { VoteDisplayState } from '../../../shared/types/soundcheck'
import './VoteDisplay.css'

const CONFETTI_COLORS = ['#ffbe0b', '#fb5607', '#3a86ff', '#8338ec', '#ff006e', '#06d6a0']
const CONFETTI = Array.from({ length: 48 }, (_, index) => ({
  left: (index * 37) % 100,
  delay: ((index * 13) % 20) / 10,
  duration: 2.4 + ((index * 7) % 16) / 10,
  color: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
  rotate: (index * 47) % 360,
  size: 8 + (index % 5) * 2
}))

function joinChoices(labels: string[]): string {
  const clean = labels.map((label) => label.trim()).filter((label) => label !== '')
  if (clean.length <= 1) return clean[0] ?? ''
  return `${clean.slice(0, -1).join(', ')} ou ${clean[clean.length - 1]}`
}

function screenFor(state: VoteDisplayState): React.JSX.Element {
  if (state.phase === 'recording') {
    return (
      <>
        <div className="vote-display__blobs" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <h1
          className="vote-display__title vote-display__title--recording"
          data-testid="vote-display-title"
        >
          Faites du bruit pour {state.label}
        </h1>
        <div className="vote-display__bars" aria-hidden="true">
          {Array.from({ length: 9 }, (_, index) => (
            <span key={index} style={{ '--i': index } as CSSProperties} />
          ))}
        </div>
      </>
    )
  }

  if (state.phase === 'score') {
    return (
      <>
        <p className="vote-display__label" data-testid="vote-display-title">
          Vote {state.label}:
        </p>
        <div className="vote-display__score" data-testid="vote-display-score">
          {state.score}
        </div>
      </>
    )
  }

  if (state.phase === 'winner') {
    return (
      <>
        <div className="vote-display__rays" aria-hidden="true" />
        <div className="vote-display__confetti" aria-hidden="true">
          {CONFETTI.map((piece, index) => (
            <span
              key={index}
              style={
                {
                  left: `${piece.left}%`,
                  width: `${piece.size}px`,
                  height: `${piece.size * 2}px`,
                  backgroundColor: piece.color,
                  '--delay': `${piece.delay}s`,
                  '--duration': `${piece.duration}s`,
                  '--rotate': `${piece.rotate}deg`
                } as CSSProperties
              }
            />
          ))}
        </div>
        <p className="vote-display__label vote-display__label--winner">Winner</p>
        <h1
          className="vote-display__title vote-display__title--winner"
          data-testid="vote-display-title"
        >
          Vote {state.label} wins!
        </h1>
        <div
          className="vote-display__score vote-display__score--winner"
          data-testid="vote-display-score"
        >
          {state.score}
        </div>
      </>
    )
  }

  const choices = joinChoices(state.labels)
  return (
    <>
      <div className="vote-display__halo" aria-hidden="true" />
      <h1
        className="vote-display__title vote-display__title--ready"
        data-testid="vote-display-title"
      >
        {choices ? `Préparez-vous à voter pour ${choices}` : 'Préparez-vous à voter'}
      </h1>
    </>
  )
}

// Audience-facing screen opened on the second display by "Start screen". It is passive: the
// operator window drives the phase through voteDisplayController via the main process.
export default function VoteDisplay(): React.JSX.Element {
  const [state, setState] = useState<VoteDisplayState>({ phase: 'ready', labels: [] })
  const gotPush = useRef(false)

  useEffect(() => {
    let cancelled = false
    const off = window.api.onVoteDisplayState((next) => {
      gotPush.current = true
      setState(next)
    })
    // This window has no operator in front of it: a failure is logged, and the display stays
    // on its initial screen until the next state is pushed.
    window.api
      .getVoteDisplayState()
      .then((initial) => {
        if (!cancelled && !gotPush.current) setState(initial)
      })
      .catch((error: unknown) => console.error('could not read the display state:', error))
    return () => {
      cancelled = true
      off()
    }
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        window.api
          .closeVoteDisplay()
          .catch((error: unknown) => console.error('could not close the display:', error))
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  return (
    <main
      className={`vote-display vote-display--${state.phase}`}
      data-testid="vote-display"
      data-phase={state.phase}
      role="status"
      aria-live="polite"
      onDoubleClick={() =>
        void window.api
          .toggleVoteDisplayFrameless()
          .catch((error: unknown) => console.error('could not toggle the frame:', error))
      }
    >
      {screenFor(state)}
    </main>
  )
}
