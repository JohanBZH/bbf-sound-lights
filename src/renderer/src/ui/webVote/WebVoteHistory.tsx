import { useEffect, useState } from 'react'
import { RotateCw } from 'lucide-react'
import type { PastShow } from '../../../../shared/types/webVote'
import { outcomeText } from '../../../../shared/webVote/webVote'
import { loadHistory } from '../../webVote/webVoteController'
import { Button } from '../../components/ui/button'
import { Badge, CountBars } from './parts'

const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function when(text: string): string {
  const date = new Date(text)
  return Number.isNaN(date.getTime()) ? text : day.format(date)
}

/** The rooms of the past and what was chosen in them, as the server keeps them. */
export default function WebVoteHistory(): React.JSX.Element {
  const [shows, setShows] = useState<PastShow[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const loaded = (sent: Awaited<ReturnType<typeof loadHistory>>): void => {
    setLoading(false)
    if (sent.ok) {
      setShows(sent.data)
      setProblem(null)
    } else {
      setProblem(sent.message)
    }
  }

  const load = (): void => {
    setLoading(true)
    void loadHistory().then(loaded)
  }

  useEffect(() => {
    let cancelled = false
    void loadHistory().then((sent) => {
      if (cancelled) return
      if (sent.ok) setShows(sent.data)
      else setProblem(sent.message)
    })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="flex h-full min-h-0 flex-col gap-2" data-testid="web-vote-history">
      <div className="flex flex-none items-center gap-2">
        <p className="text-xs text-text-muted">
          {shows === null ? 'Loading…' : `${shows.length} show${shows.length === 1 ? '' : 's'}`}
        </p>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="ml-auto size-7"
          aria-label="Read the history again"
          disabled={loading}
          onClick={load}
          data-testid="web-vote-history-reload"
        >
          <RotateCw />
        </Button>
      </div>
      {problem !== null && (
        <p role="alert" className="text-xs text-destructive">
          The history could not be read: {problem}
        </p>
      )}
      <ol className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-auto">
        {shows?.length === 0 && (
          <li className="text-xs text-text-muted">No room has been opened yet.</li>
        )}
        {(shows ?? []).map((show, index) => (
          <li key={show.id}>
            <details
              className="rounded border border-white/10 bg-background"
              open={index === 0}
              data-testid={`web-vote-show-${index}`}
            >
              <summary className="flex cursor-pointer items-center gap-2 px-2 py-1 text-xs">
                <span className="min-w-0 flex-1 truncate font-medium">{show.name}</span>
                <span className="text-text-muted">{when(show.openedAt)}</span>
                <span className="text-text-muted">
                  {show.questions.length} question{show.questions.length === 1 ? '' : 's'}
                </span>
                {show.closedAt === null && <Badge tone="live">Open</Badge>}
              </summary>
              <ol className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-2 p-2">
                {show.questions.length === 0 && (
                  <li className="text-xs text-text-muted">No question was asked.</li>
                )}
                {show.questions.map((question) => (
                  <li
                    key={question.id}
                    className="flex flex-col gap-1 rounded border border-white/10 p-1.5"
                  >
                    <p className="text-xs text-text-muted">{question.text}</p>
                    <p className="text-xs font-semibold">
                      {outcomeText(question)}
                      <span className="font-normal text-text-muted">
                        {' '}
                        · {question.votes} vote{question.votes === 1 ? '' : 's'}
                      </span>
                    </p>
                    <CountBars
                      options={question.options}
                      counts={question.counts}
                      leaders={
                        question.outcome?.kind === 'none' ? [] : (question.outcome?.leaders ?? [])
                      }
                    />
                  </li>
                ))}
              </ol>
            </details>
          </li>
        ))}
      </ol>
    </div>
  )
}
