import { useEffect, useState } from 'react'
import { LogOut } from 'lucide-react'
import { useAppStore } from '../../store/appStore'
import { hostOfServer } from '../../../../shared/webVote/webVoteSettings'
import { refreshWebVote, signOutWebVote } from '../../webVote/webVoteController'
import { Button } from '../../components/ui/button'
import { cn } from '../../lib/utils'
import WebVoteSignIn from './WebVoteSignIn'
import WebVoteLive from './WebVoteLive'
import WebVotePrepare from './WebVotePrepare'
import WebVoteHistory from './WebVoteHistory'

type Tab = 'live' | 'prepare' | 'history'

const TABS: { id: Tab; label: string }[] = [
  { id: 'live', label: 'Live' },
  { id: 'prepare', label: 'Prepare' },
  { id: 'history', label: 'History' }
]

const DOT = {
  'signed-out': 'bg-white/30',
  connecting: 'bg-amber-400',
  online: 'bg-emerald-400',
  unreachable: 'bg-red-500'
} as const

/** The current time, read again every second while `running`. */
function useNow(running: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])
  return now
}

function ago(now: number, then: number): string {
  const seconds = Math.max(0, Math.round((now - then) / 1000))
  if (seconds < 90) return `${seconds} s`
  return `${Math.round(seconds / 60)} min`
}

/**
 * The secret web vote, run from the app: the admin's side of the service that the phones
 * talk to. It takes the place of the pads above the mixer. Three views: Live (the room, the
 * question on the phones, the waiting list), Prepare (the programmes kept on the server) and
 * History.
 */
export default function WebVoteScreen(): React.JSX.Element {
  const snapshot = useAppStore((state) => state.webVote.snapshot)
  const [tab, setTab] = useState<Tab>('live')
  const { link, account, settings, state, seenAt } = snapshot
  const signedIn = link !== 'signed-out'
  const unreachable = link === 'unreachable'
  const now = useNow(unreachable)

  const status =
    link === 'online'
      ? `Connected as ${account ?? ''} · ${hostOfServer(settings.server)}`
      : link === 'connecting'
        ? `Connecting to ${hostOfServer(settings.server)}…`
        : unreachable
          ? 'The server does not answer'
          : 'Not signed in'

  return (
    <section
      // Dark scroll bars and dark native controls (the programme picker), like the rest.
      className="flex h-full min-h-0 w-full flex-col overflow-hidden rounded-lg border border-tertiary/60 bg-background-soft [color-scheme:dark]"
      data-testid="web-vote-screen"
      data-link={link}
    >
      <header className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-white/10 px-3 py-1.5">
        <h2 className="text-sm font-semibold">Web vote</h2>
        <span
          className="flex min-w-0 items-center gap-1.5 text-xs text-text-muted"
          data-testid="web-vote-status"
        >
          <span className={cn('size-2 flex-none rounded-full', DOT[link])} aria-hidden="true" />
          <span className="truncate">{status}</span>
        </span>
        {signedIn && (
          <>
            <div className="ml-auto flex gap-1" role="tablist" aria-label="Views of the web vote">
              {TABS.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  data-testid={`web-vote-tab-${id}`}
                  onClick={() => setTab(id)}
                  className={cn(
                    'rounded-md px-2 py-0.5 text-xs font-medium uppercase tracking-wide transition-colors',
                    tab === id ? 'bg-white/15 text-text' : 'text-text-muted hover:bg-white/10'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7"
              aria-label="Sign out of the web vote"
              title="Sign out"
              onClick={signOutWebVote}
              data-testid="web-vote-sign-out"
            >
              <LogOut />
            </Button>
          </>
        )}
      </header>

      {unreachable && (
        <div
          className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs"
          role="status"
          data-testid="web-vote-unreachable"
        >
          <span className="min-w-0 flex-1">
            The phones are not affected: the vote lives on the server and goes on. Only this panel
            is blind.{' '}
            <span className="text-text-muted">
              {seenAt !== null && `Last seen ${ago(now, seenAt)} ago. `}Trying again every 3 s.
            </span>
          </span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-7"
            onClick={refreshWebVote}
            data-testid="web-vote-try-now"
          >
            Try now
          </Button>
        </div>
      )}

      <div
        className={cn('min-h-0 flex-1 overflow-auto p-2', unreachable && 'opacity-60')}
        role="tabpanel"
      >
        {!signedIn ? (
          <WebVoteSignIn />
        ) : state === null ? (
          <p className="p-4 text-center text-sm text-text-muted" data-testid="web-vote-waiting">
            {unreachable ? 'Nothing to show until the server answers.' : 'Connecting…'}
          </p>
        ) : tab === 'live' ? (
          <WebVoteLive state={state} />
        ) : tab === 'prepare' ? (
          <WebVotePrepare roomOpen={state.room !== null} onOpened={() => setTab('live')} />
        ) : (
          <WebVoteHistory />
        )}
      </div>
    </section>
  )
}
