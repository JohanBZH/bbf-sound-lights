import { useAppStore } from '../../store/appStore'
import { formatCode } from '../../../../shared/webVote/webVote'
import { closeQuestion } from '../../webVote/webVoteController'
import { Button } from '../../components/ui/button'
import { cn } from '../../lib/utils'

/**
 * The web vote reduced to one line, shown while a room is open and something else (the pads,
 * the lights) has the place above the mixer: the room goes on whatever is on screen, and the
 * operator must see that a question is on the phones without switching.
 */
export default function WebVoteStrip({ onOpen }: { onOpen: () => void }): React.JSX.Element | null {
  const { link, state } = useAppStore((store) => store.webVote.snapshot)
  const room = state?.room
  if (link === 'signed-out' || !room) return null
  const question = state.question

  return (
    <div
      className="flex h-9 flex-none items-center gap-3 rounded-lg border border-tertiary/60 bg-background-soft px-3 text-xs"
      data-testid="web-vote-strip"
    >
      <span
        className={cn(
          'size-2 flex-none rounded-full',
          link === 'unreachable' ? 'bg-red-500' : 'bg-emerald-400'
        )}
        aria-hidden="true"
      />
      <span className="flex-none font-semibold">Web vote</span>
      <span className="flex-none tabular-nums text-text-muted">
        {formatCode(room.code)} · {room.participants} / {room.limit}
      </span>
      <span className="min-w-0 flex-1 truncate" data-testid="web-vote-strip-question">
        {link === 'unreachable'
          ? 'The server does not answer'
          : question
            ? `${question.text} · ${question.votes} vote${question.votes === 1 ? '' : 's'}`
            : `No question on the phones · ${state.waiting.length} waiting`}
      </span>
      {question && link !== 'unreachable' && (
        <Button
          type="button"
          size="sm"
          className="h-6 px-2 text-xs"
          onClick={() => void closeQuestion(question.id)}
          data-testid="web-vote-strip-close"
        >
          Close the vote
        </Button>
      )}
      <Button
        type="button"
        size="sm"
        variant="secondary"
        className="h-6 px-2 text-xs"
        onClick={onOpen}
        data-testid="web-vote-strip-open"
      >
        Open
      </Button>
    </div>
  )
}
