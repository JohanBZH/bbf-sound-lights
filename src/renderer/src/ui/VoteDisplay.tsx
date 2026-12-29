import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { VoteDisplayBar, VoteDisplayState } from '../../../shared/types/soundcheck'
import {
  isAmbientDisplayState,
  isTargetDisplayState,
  type AudienceDisplayState
} from '../../../shared/types/audience'
import TargetScreen from './TargetDisplay'
import AmbientScreen from './AmbientDisplay'
// The typeface is bundled: the show machine may have no network, and the page's security
// policy only loads fonts shipped with the app anyway. Cinzel is under the Open Font License.
import '@fontsource/cinzel/latin-400.css'
import '@fontsource/cinzel/latin-700.css'
import './VoteDisplay.css'

// Everything the public reads is in French, and speaks of a choice, not of a winner.
// French puts a space before "?" and "!": a non-breaking one, so the mark never starts a line.
const NBSP = '\u00a0'

const named = (labels: string[]): string[] =>
  labels.map((label) => label.trim()).filter((label) => label !== '')

/** "A", "A et B", "A, B et C". */
function joinWithEt(labels: string[]): string {
  const clean = named(labels)
  if (clean.length <= 1) return clean[0] ?? ''
  return `${clean.slice(0, -1).join(', ')} et ${clean[clean.length - 1]}`
}

/**
 * The options, as announced: "A / B / C". A long list breaks between two options; an option
 * is only broken itself when it is longer than a whole line (see the stylesheet).
 */
function Choices({ labels }: { labels: string[] }): React.JSX.Element {
  return (
    <p className="vote-display__choices" data-testid="vote-display-choices">
      {labels.map((label, index) => (
        <span key={index} className="vote-display__choice">
          {label}
          {/* The slash stays with the option before it: a line may end with one, never
              start with one. */}
          {index < labels.length - 1 && (
            <span className="vote-display__choice-separator" aria-hidden="true">
              /
            </span>
          )}
        </span>
      ))}
    </p>
  )
}

/** One bar per option. `lit` are the options the screen is talking about (numbered from 1). */
function Bars({ bars, lit }: { bars: VoteDisplayBar[]; lit: number[] }): React.JSX.Element {
  return (
    <ol className="vote-display__bars">
      {bars.map((bar, index) => (
        <li
          key={index}
          className="vote-display__bar"
          data-testid={`vote-display-bar-${index + 1}`}
          data-lit={lit.includes(index + 1)}
          data-heard={bar.level !== null}
        >
          <span className="vote-display__bar-track" aria-hidden="true">
            <span
              className="vote-display__bar-fill"
              style={{ '--level': bar.level ?? 0 } as CSSProperties}
            />
          </span>
          <span className="vote-display__bar-label">{bar.label}</span>
        </li>
      ))}
    </ol>
  )
}

/** Changes when what is shown changes: the phase, and the option it is about. */
function screenKey(state: VoteDisplayState): string {
  return 'takeNumber' in state ? `${state.phase}-${state.takeNumber}` : state.phase
}

interface Screen {
  kicker?: string
  title: string
  subtitle?: string
  choices?: string[]
  bars?: { bars: VoteDisplayBar[]; lit: number[] }
}

const labelOf = (bars: VoteDisplayBar[], takeNumber: number): string =>
  bars[takeNumber - 1]?.label ?? String(takeNumber)

function screenFor(state: VoteDisplayState): Screen {
  switch (state.phase) {
    case 'ready':
      return { title: 'Faites votre choix', choices: named(state.labels) }
    case 'recording':
      return {
        title: `Qui choisit ${state.label}${NBSP}?`,
        subtitle: `Faites-vous entendre${NBSP}!`
      }
    case 'heard':
      return {
        kicker: 'C’est entendu',
        title: labelOf(state.bars, state.takeNumber),
        bars: { bars: state.bars, lit: [state.takeNumber] }
      }
    case 'choice':
      return {
        kicker: 'Votre choix',
        title: labelOf(state.bars, state.takeNumber),
        bars: { bars: state.bars, lit: [state.takeNumber] }
      }
    case 'shared':
      return {
        title: 'Le choix est partagé',
        subtitle: `entre ${joinWithEt(
          state.takeNumbers.map((takeNumber) => labelOf(state.bars, takeNumber))
        )}`,
        bars: { bars: state.bars, lit: state.takeNumbers }
      }
  }
}

/** A screen of the vote: the options, the listening, the choice. */
function VoteScreen({ state }: { state: VoteDisplayState }): React.JSX.Element {
  const screen = screenFor(state)
  return (
    <div className="vote-display__screen">
      {screen.kicker && (
        <p className="vote-display__kicker" data-testid="vote-display-kicker">
          {screen.kicker}
        </p>
      )}
      <h1 className="vote-display__title" data-testid="vote-display-title">
        {screen.title}
      </h1>
      <div className="vote-display__rule" aria-hidden="true" />
      {screen.subtitle && (
        <p className="vote-display__subtitle" data-testid="vote-display-subtitle">
          {screen.subtitle}
        </p>
      )}
      {screen.choices && screen.choices.length > 0 && <Choices labels={screen.choices} />}
      {screen.bars && <Bars bars={screen.bars.bars} lit={screen.bars.lit} />}
    </div>
  )
}

// Audience-facing window, opened on the second display by the header's screen button (or by
// a panel's "Show on screen"). It is passive: the
// operator window decides what it shows (a vote's screen, the target's or an ambient
// background, see audienceScreen) and sends it through the main process.
export default function VoteDisplay(): React.JSX.Element {
  const [state, setState] = useState<AudienceDisplayState>({ phase: 'ready', labels: [] })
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
      {isAmbientDisplayState(state) ? (
        // Keyed by the file: another background is another element, which fades in.
        <AmbientScreen key={state.path ?? ''} state={state} />
      ) : isTargetDisplayState(state) ? (
        <TargetScreen state={state} />
      ) : (
        // Keyed by what is shown: a new screen is a new element, which fades in.
        <VoteScreen key={screenKey(state)} state={state} />
      )}
    </main>
  )
}
