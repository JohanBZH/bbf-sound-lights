import { useEffect, useRef, useState } from 'react'
import { Monitor, MonitorOff } from 'lucide-react'
import {
  closeAudienceScreen,
  openAudienceScreenByDefault
} from '../soundcheck/audienceScreenSwitch'
import { reportError } from '../lib/reportError'
import { Button } from '../components/ui/button'

/**
 * Whether the audience window is open. The main process is the one that knows (the window
 * can be closed from its own title bar, or with Escape): it is asked once, then listened to.
 */
function useAudienceScreenOpen(): boolean {
  const [open, setOpen] = useState(false)
  const told = useRef(false)

  useEffect(() => {
    let cancelled = false
    const off = window.api.onVoteDisplayOpen((next) => {
      told.current = true
      setOpen(next)
    })
    window.api
      .isVoteDisplayOpen()
      .then((initial) => {
        // An event that arrived while the question was on its way is newer than its answer.
        if (!cancelled && !told.current) setOpen(initial)
      })
      .catch((error: unknown) => console.warn('could not ask about the audience screen:', error))
    return () => {
      cancelled = true
      off()
    }
  }, [])

  return open
}

// The audience screen's switch, in the header because the screen is shared by the
// Applaudimètre, the Cible and the Ambiance: none of them owns it. Lit when the window is
// open. Opening shows the interaction in progress if there is one, the ambiance otherwise
// (see audienceScreenSwitch). Each panel keeps a "Show on screen" button to take the screen.
export default function AudienceScreenButton(): React.JSX.Element {
  const open = useAudienceScreenOpen()

  const toggle = (): void => {
    if (open) {
      void closeAudienceScreen().catch((error: unknown) =>
        reportError('Could not close the audience screen', error)
      )
    } else {
      void openAudienceScreenByDefault().catch((error: unknown) =>
        reportError('Could not open the audience screen', error)
      )
    }
  }

  return (
    <Button
      type="button"
      size="icon-sm"
      variant={open ? 'default' : 'outline'}
      className="flex-none"
      aria-label="Audience screen"
      aria-pressed={open}
      title={open ? 'Audience screen open: click to close it' : 'Open the audience screen'}
      onClick={toggle}
      data-testid="audience-screen-toggle"
      data-open={open}
    >
      {open ? <Monitor /> : <MonitorOff />}
    </Button>
  )
}
