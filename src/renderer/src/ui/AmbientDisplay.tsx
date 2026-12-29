import { useState } from 'react'
import type { AmbientDisplayState } from '../../../shared/types/ambient'
import { mediaUrlForPath } from '../../../shared/mediaUrl'
import { visualKind } from '../../../shared/visualFormats'
import './AmbientDisplay.css'

// The audience's side of "Ambiance": a background, and a line of text over it if one was
// typed. Rendered inside the audience window (see VoteDisplay), over the stone, which is what
// shows when there is no file, while one loads, and when one cannot be read.
//
// A video loops, and is muted: the sound of the show goes through the mixer, and a file's own
// soundtrack would reach the speakers beside it, with no fader to bring it down.
//
// The parent gives this component a key made of the file: another background is another
// element, which starts hidden and fades in once it has something to show.
export default function AmbientScreen({
  state
}: {
  state: AmbientDisplayState
}): React.JSX.Element {
  const [status, setStatus] = useState<'loading' | 'shown' | 'failed'>('loading')
  const kind = state.path === null ? null : visualKind(state.path)
  const hasMedia = state.path !== null && kind !== null && status !== 'failed'

  const shown = (): void => setStatus('shown')
  const failed = (): void => {
    // Nobody is in front of this window: the reason goes to the log, the screen to the stone.
    console.error(`could not show the ambient background ${state.path}`)
    setStatus('failed')
  }
  const url = hasMedia && state.path !== null ? mediaUrlForPath(state.path) : undefined

  return (
    <div
      className="ambient-screen"
      data-testid="ambient-display"
      data-shown={!hasMedia ? 'none' : status === 'shown' ? (kind ?? 'none') : 'loading'}
      data-fit={hasMedia ? state.fit : undefined}
    >
      {hasMedia &&
        (kind === 'video' ? (
          <video
            className="ambient-screen__media"
            data-testid="ambient-display-media"
            src={url}
            autoPlay
            loop
            muted
            playsInline
            onLoadedData={shown}
            onError={failed}
          />
        ) : (
          <img
            className="ambient-screen__media"
            data-testid="ambient-display-media"
            src={url}
            alt=""
            draggable={false}
            onLoad={shown}
            onError={failed}
          />
        ))}
      {state.text !== undefined && state.text !== '' && (
        // The lettering of a vote's choices, same size. Keyed by the text: another text is
        // another element, which fades in like every change of screen.
        <p
          key={state.text}
          className="vote-display__title ambient-screen__text"
          data-testid="ambient-display-text"
        >
          {state.text}
        </p>
      )}
    </div>
  )
}
