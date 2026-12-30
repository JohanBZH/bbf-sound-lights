import type { WebVoteDisplayState } from '../../../shared/types/webVote'
import { formatCode } from '../../../shared/webVote/webVote'
import Choices from './VoteDisplayChoices'
import './WebVoteDisplay.css'

// What the secret vote puts on the audience screen: how to join the room, then the question
// on the phones. The result uses the screens of the Applaudimètre's choice (VoteDisplay).
// Same stone, same lettering, French wording.

export default function WebVoteAudienceScreen({
  state
}: {
  state: WebVoteDisplayState
}): React.JSX.Element {
  if (state.phase === 'web-join') {
    return (
      <div className="vote-display__screen" data-testid="web-display-join">
        <p className="vote-display__kicker">Vote secret</p>
        <div className="web-join">
          {state.qr && (
            // The picture comes from the service as black on white. On the dark stone it is
            // shown the other way round, white modules and nothing behind them: the filter
            // below paints every pixel white and makes it as opaque as it was dark, so the
            // white of the picture (its margin included) lets the stone through. The last row
            // reads "opacity = its own opacity minus its red": a filter also covers a band
            // around the picture, which is transparent and must stay so.
            <>
              <svg className="web-join__filter" aria-hidden="true">
                <filter id="web-join-qr-white" colorInterpolationFilters="sRGB">
                  <feColorMatrix
                    type="matrix"
                    values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  -1 0 0 1 0"
                  />
                </filter>
              </svg>
              <img className="web-join__qr" src={state.qr} alt="" data-testid="web-display-qr" />
            </>
          )}
          <div className="web-join__words">
            <p className="web-join__hint">
              {state.qr ? 'Scannez le code, ou rendez-vous sur' : 'Rendez-vous sur'}
            </p>
            <p className="web-join__host" data-testid="web-display-host">
              {state.host}
            </p>
            <p className="web-join__hint">et saisissez le code</p>
            <p className="web-join__code" data-testid="web-display-code">
              {formatCode(state.code)}
            </p>
          </div>
        </div>
      </div>
    )
  }
  return (
    <div className="vote-display__screen" data-testid="web-display-question">
      <p className="vote-display__kicker">À vous de choisir</p>
      <h1 className="vote-display__title" data-testid="web-display-text">
        {state.text}
      </h1>
      <div className="vote-display__rule" aria-hidden="true" />
      <Choices labels={state.options} />
      <p className="vote-display__subtitle">Votez sur votre téléphone</p>
    </div>
  )
}
