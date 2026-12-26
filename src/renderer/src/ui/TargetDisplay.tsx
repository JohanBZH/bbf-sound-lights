import type { CSSProperties } from 'react'
import type { TargetDisplayState, TargetGauge } from '../../../shared/types/target'
import './TargetDisplay.css'

// The audience's side of "Cible". Rendered inside the audience window (see VoteDisplay),
// with the same stone and lettering. All of its text is in French.

// French puts a space before "%": a non-breaking one, so the sign never starts a line.
const NBSP = '\u00a0'

interface Text {
  kicker?: string
  title: string
  subtitle?: string
}

function textFor(state: TargetDisplayState): Text {
  switch (state.phase) {
    case 'target-ready':
      return { kicker: 'La cible', title: 'Tous ensemble' }
    case 'target-practice':
      return { kicker: 'Entraînement', title: 'Trouvez le bon volume' }
    case 'target-countdown':
      return { kicker: 'Préparez-vous', title: String(state.secondsLeft) }
    case 'target-recording':
      return { kicker: 'C’est parti', title: 'Restez dans la cible' }
    case 'target-result':
      return {
        title: state.passed ? 'Réussi' : 'Manqué',
        subtitle: `${state.percent}${NBSP}% du temps dans la cible`
      }
  }
}

/**
 * The gauge: quiet on the left, loud on the right. The band is the target, the needle is the
 * room's volume right now. Positions are handed to the stylesheet as numbers from 0 to 1.
 */
function Gauge({ gauge }: { gauge: TargetGauge }): React.JSX.Element {
  const style = {
    '--level': gauge.level ?? 0,
    '--low': gauge.low,
    '--high': gauge.high
  } as CSSProperties
  return (
    <div
      className="target-gauge"
      data-testid="target-display-gauge"
      data-inside={gauge.inside}
      data-live={gauge.level !== null}
      style={style}
    >
      <div className="target-gauge__track">
        <span className="target-gauge__fill" />
        <span className="target-gauge__band" data-testid="target-display-band" />
        <span className="target-gauge__needle" data-testid="target-display-needle">
          <span />
        </span>
      </div>
      <div className="target-gauge__ends" aria-hidden="true">
        <span>Moins fort</span>
        <span>Plus fort</span>
      </div>
    </div>
  )
}

export default function TargetScreen({ state }: { state: TargetDisplayState }): React.JSX.Element {
  const text = textFor(state)
  const gauge = 'gauge' in state ? state.gauge : null
  // A practice and a recording have an end the public can see coming: the rule under the
  // title empties over their duration.
  const durationMs = 'durationMs' in state ? state.durationMs : null
  return (
    // Not keyed by the phase, unlike the vote's screens: the gauge must live through the
    // whole attempt, or its needle would jump back at each change of phase.
    <div className="vote-display__screen target-screen">
      {/* The text is keyed by the phase: a new phase fades in. The seconds of the countdown
          change inside the same phase, so they do not fade. */}
      <div className="target-screen__text" key={state.phase}>
        {text.kicker && (
          <p className="vote-display__kicker" data-testid="vote-display-kicker">
            {text.kicker}
          </p>
        )}
        <h1 className="vote-display__title" data-testid="vote-display-title">
          {text.title}
        </h1>
        <div
          className="vote-display__rule target-screen__rule"
          data-testid="target-display-rule"
          data-draining={durationMs !== null}
          style={
            durationMs === null ? undefined : ({ '--duration': `${durationMs}ms` } as CSSProperties)
          }
          aria-hidden="true"
        />
        {text.subtitle && (
          <p className="vote-display__subtitle" data-testid="vote-display-subtitle">
            {text.subtitle}
          </p>
        )}
      </div>
      {gauge && <Gauge gauge={gauge} />}
    </div>
  )
}
