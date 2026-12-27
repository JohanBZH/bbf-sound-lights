import { useState } from 'react'
import type { AmbientDisplayState } from '../../../shared/types/ambient'
import { mediaUrlForPath } from '../../../shared/mediaUrl'
import { visualKind } from '../../../shared/visualFormats'
import './AmbientDisplay.css'

// The audience's side of "Ambiance": a background and nothing else. Rendered inside the
// audience window (see VoteDisplay), over the stone, which is what shows when there is no
// file, while one loads, and when one cannot be read.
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

  if (state.path === null || kind === null || status === 'failed') {
    return <div className="ambient-screen" data-testid="ambient-display" data-shown="none" />
  }

  const url = mediaUrlForPath(state.path)
  const shown = (): void => setStatus('shown')
  const failed = (): void => {
    // Nobody is in front of this window: the reason goes to the log, the screen to the stone.
    console.error(`could not show the ambient background ${state.path}`)
    setStatus('failed')
  }

  return (
    <div
      className="ambient-screen"
      data-testid="ambient-display"
      data-shown={status === 'shown' ? kind : 'loading'}
      data-fit={state.fit}
    >
      {kind === 'video' ? (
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
      )}
    </div>
  )
}
