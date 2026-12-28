import { useEffect, useState } from 'react'
import { RotateCw } from 'lucide-react'
import type { LightLinkStatus } from '../../../shared/types/lights'
import { parseWledAddress, wledPageUrl } from '../../../shared/lights/lightsSettings'
import { reportError } from '../lib/reportError'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { cn } from '../lib/utils'

// How often the device is asked whether it is there. With the two seconds a question may
// take, a device that goes away is noticed within five.
const POLL_MS = 3000

// What WLED's page may do inside its frame. The list is what it needs: run its scripts, keep
// its own storage and talk to its own device (same-origin: without it the page would count as
// coming from nowhere, and WLED refuses to save settings for such a page), submit its forms,
// ask "are you sure?", save a backup file, open its help links (which the app hands to the
// system browser). What is left out on purpose is navigating the window that holds the frame:
// nothing shown here can replace the app.
const FRAME_SANDBOX =
  'allow-scripts allow-same-origin allow-forms allow-modals allow-downloads allow-popups'

function describe(status: LightLinkStatus): string {
  if (!status.reachable) return `Not reachable: ${status.error}`
  const { name, version, signal } = status.device
  return [name || 'WLED', version, signal === null ? null : `signal ${signal} %`]
    .filter((part) => part !== null)
    .join(' · ')
}

/**
 * The lights: the interface WLED serves from the ESP32, shown as it is. The app adds what a
 * web page in a frame cannot do by itself: remembering the address, saying whether the device
 * answers and why not, and showing the page as soon as it does.
 */
export default function LightsScreen({ pollMs = POLL_MS }: { pollMs?: number }): React.JSX.Element {
  // null until the saved address has been read; '' when there is none.
  const [address, setAddress] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [draftRefused, setDraftRefused] = useState(false)
  const [status, setStatus] = useState<LightLinkStatus | null>(null)
  // True once the device at this address has answered. From then on the page stays, whatever
  // the link does: WLED's interface reconnects by itself, and reloading it on every short
  // drop would throw away what the operator was doing in it.
  const [seen, setSeen] = useState(false)
  const [reloads, setReloads] = useState(0)

  useEffect(() => {
    let cancelled = false
    window.api
      .getLightsSettings()
      .then((settings) => {
        if (cancelled) return
        setAddress(settings.address)
        setDraft(settings.address)
      })
      .catch((error: unknown) => reportError('Could not read the lights settings', error))
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!address) return
    let cancelled = false
    const ask = (): void => {
      window.api
        .getLightsStatus()
        .then((next) => {
          if (cancelled) return
          setStatus(next)
          if (next?.reachable) setSeen(true)
        })
        .catch(() => {
          // The question itself failed (the app's side, not the device's). The next one is
          // seconds away; a notice on every tick would bury the screen.
        })
    }
    ask()
    const timer = setInterval(ask, pollMs)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [address, pollMs])

  const connect = (event: React.FormEvent): void => {
    event.preventDefault()
    if (draft.trim() !== '' && !parseWledAddress(draft)) {
      setDraftRefused(true)
      return
    }
    window.api
      .setLightsSettings({ address: draft })
      .then((saved) => {
        setAddress(saved.address)
        setDraft(saved.address)
        setStatus(null)
        setSeen(false)
      })
      .catch((error: unknown) => reportError('Could not save the lights address', error))
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2" data-testid="lights-screen">
      <div className="flex flex-none flex-wrap items-center gap-2 text-sm">
        <form onSubmit={connect} className="flex items-center gap-2">
          <label htmlFor="lights-address" className="text-xs text-muted-foreground">
            WLED address
          </label>
          <Input
            id="lights-address"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value)
              setDraftRefused(false)
            }}
            placeholder="192.168.77.10"
            aria-invalid={draftRefused}
            aria-describedby={draftRefused ? 'lights-address-error' : undefined}
            spellCheck={false}
            className="h-8 w-44"
            data-testid="lights-address"
          />
          <Button type="submit" size="sm" variant="outline" data-testid="lights-connect">
            Connect
          </Button>
        </form>
        {draftRefused && (
          <span id="lights-address-error" role="alert" className="text-xs text-red-400">
            An address in numbers, like 192.168.77.10
          </span>
        )}
        {address && status && (
          <span role="status" className="flex items-center gap-1.5" data-testid="lights-status">
            <span
              aria-hidden="true"
              className={cn(
                'size-2 rounded-full',
                status.reachable ? 'bg-green-500' : 'bg-red-500'
              )}
            />
            {describe(status)}
          </span>
        )}
        {seen && (
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="ml-auto"
            aria-label="Reload the WLED page"
            title="Reload the WLED page"
            onClick={() => setReloads((count) => count + 1)}
            data-testid="lights-reload"
          >
            <RotateCw />
          </Button>
        )}
      </div>

      {address && seen ? (
        <iframe
          // A new key is a new frame: changing the address or asking for a reload starts the
          // page again from nothing.
          key={`${address} ${reloads}`}
          src={wledPageUrl(address)}
          title="WLED"
          sandbox={FRAME_SANDBOX}
          className="min-h-0 w-full flex-1 rounded-lg border border-white/10 bg-black"
          data-testid="lights-frame"
        />
      ) : (
        <div
          className="flex min-h-0 flex-1 items-center justify-center rounded-lg border border-white/10 bg-background-soft p-6 text-center text-sm text-muted-foreground"
          data-testid="lights-message"
        >
          {address === null ? null : address === '' ? (
            <p>
              Enter the address of the ESP32 that runs WLED: the one reserved for it on the lights
              router.
            </p>
          ) : status === null ? (
            <p>Looking for WLED at {address}…</p>
          ) : (
            <p>
              No WLED at {address}
              {status.reachable ? '' : ` (${status.error})`}. Asking again every{' '}
              {Math.round(pollMs / 1000)} seconds.
            </p>
          )}
        </div>
      )}
    </div>
  )
}
