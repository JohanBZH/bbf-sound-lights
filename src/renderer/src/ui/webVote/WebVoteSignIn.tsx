import { useEffect, useState } from 'react'
import { useAppStore } from '../../store/appStore'
import { DEFAULT_WEB_VOTE_SERVER, type WebVoteKeychain } from '../../../../shared/types/webVote'
import { signInWebVote } from '../../webVote/webVoteController'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'

/**
 * The sign-in of the admin. The password goes once to the main process, which sends it to
 * the service and keeps what comes back; this page never holds a session. The address and
 * the name are remembered to fill the form next time, the password never.
 */
export default function WebVoteSignIn(): React.JSX.Element {
  const { settings, notice } = useAppStore((state) => state.webVote.snapshot)
  // null until the main process has said whether this machine has a keychain.
  const [keychain, setKeychain] = useState<WebVoteKeychain | null>(null)
  const canRemember = keychain?.canRemember ?? null
  const [server, setServer] = useState(settings.server)
  const [name, setName] = useState(settings.name)
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(true)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    window.api
      .getWebVoteKeychain()
      .then((found) => {
        if (!cancelled) setKeychain(found)
      })
      .catch(() => {
        if (!cancelled) setKeychain({ canRemember: false, backend: 'unknown' })
      })
    return () => {
      cancelled = true
    }
  }, [])

  const submit = async (): Promise<void> => {
    if (busy) return
    if (server.trim() === '' || name.trim() === '' || password === '') {
      setProblem('Fill in the server, the name and the password.')
      return
    }
    setBusy(true)
    setProblem(null)
    const result = await signInWebVote({ server, name, password, remember })
    setBusy(false)
    // Kept in the field after a refusal: a typo is corrected, not typed again.
    if (result.ok) setPassword('')
    else setProblem(result.message)
  }

  return (
    <form
      className="mx-auto flex w-full max-w-xl flex-col gap-2"
      data-testid="web-vote-sign-in"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      {notice === 'session-ended' && problem === null && (
        <p className="text-xs text-amber-200" data-testid="web-vote-session-ended">
          The session has ended on the server. Sign in again.
        </p>
      )}
      <label className="flex flex-col gap-1 text-xs text-text-muted">
        Server
        <Input
          className="h-8 text-sm"
          placeholder={DEFAULT_WEB_VOTE_SERVER}
          value={server}
          spellCheck={false}
          autoCapitalize="off"
          onChange={(event) => setServer(event.target.value)}
          data-testid="web-vote-server"
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-xs text-text-muted">
          Name
          <Input
            className="h-8 text-sm"
            value={name}
            spellCheck={false}
            autoCapitalize="off"
            onChange={(event) => setName(event.target.value)}
            data-testid="web-vote-name"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-text-muted">
          Password
          <Input
            className="h-8 text-sm"
            type="password"
            autoComplete="off"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            data-testid="web-vote-password"
          />
        </label>
      </div>
      <div className="flex items-center gap-3">
        <label className="flex min-w-0 flex-1 items-start gap-2 text-xs text-text-muted">
          <input
            type="checkbox"
            className="mt-0.5 accent-tertiary"
            checked={remember && canRemember === true}
            disabled={canRemember !== true}
            onChange={(event) => setRemember(event.target.checked)}
            data-testid="web-vote-remember"
          />
          <span>
            Stay signed in on this laptop
            {canRemember === true && (
              <span className="block text-[0.7rem]" data-testid="web-vote-keychain">
                The session is encrypted by the system keychain ({keychain?.backend}).
              </span>
            )}
            {canRemember === false && (
              <span className="block text-[0.7rem]" data-testid="web-vote-no-keychain">
                Not available: no keychain was found to protect a session ({keychain?.backend}), so
                the app keeps none. You sign in at each start.
              </span>
            )}
          </span>
        </label>
        <Button type="submit" size="sm" disabled={busy} data-testid="web-vote-sign-in-submit">
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </div>
      {problem !== null && (
        <p role="alert" className="text-xs text-destructive" data-testid="web-vote-sign-in-problem">
          {problem}
        </p>
      )}
    </form>
  )
}
