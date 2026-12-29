import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, X } from 'lucide-react'
import type {
  AdminRoom,
  AdminState,
  LiveQuestion,
  ProgrammeSummary,
  ProposedQuestion,
  QuestionResult,
  WaitingQuestion
} from '../../../../shared/types/webVote'
import {
  choiceCount,
  formatCode,
  outcomeText,
  resultScreen,
  ROOM_LIMIT,
  turnout
} from '../../../../shared/webVote/webVote'
import {
  acceptProposal,
  acceptProposalAsIs,
  addQuestion,
  askAgain,
  cancelQuestion,
  closeQuestion,
  closeRoom,
  deleteQuestion,
  editQuestion,
  loadProgrammes,
  openEmptyRoom,
  openRoomWith,
  pushQuestion,
  rejectProposal,
  reorderWaiting,
  setRoomLimit,
  showJoinOnScreen,
  showQuestionOnScreen,
  showResultOnScreen
} from '../../webVote/webVoteController'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import ConfirmDialog from '../ConfirmDialog'
import { Badge, Block, CountBars, QuestionForm } from './parts'

const clampLimit = (value: number): number =>
  Math.min(ROOM_LIMIT.max, Math.max(ROOM_LIMIT.min, Math.round(value) || ROOM_LIMIT.default))

// --- No room open -------------------------------------------------------------------------------

function OpenRoom(): React.JSX.Element {
  // null until the list has been asked for; a sentence when it could not be read.
  const [programmes, setProgrammes] = useState<ProgrammeSummary[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [chosen, setChosen] = useState<number | null>(null)
  const [empty, setEmpty] = useState(false)
  const [name, setName] = useState('')
  const [limit, setLimit] = useState<number>(ROOM_LIMIT.default)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    void loadProgrammes().then((sent) => {
      if (cancelled) return
      if (sent.ok) {
        setProgrammes(sent.data)
        setChosen((current) => current ?? sent.data[0]?.id ?? null)
      } else {
        setProgrammes([])
        setProblem(sent.message)
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  const open = async (action: () => Promise<boolean>): Promise<void> => {
    if (busy) return
    setBusy(true)
    await action()
    setBusy(false)
  }

  const none = programmes !== null && programmes.length === 0
  const showEmpty = empty || none

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-3 p-2" data-testid="web-vote-no-room">
      <p className="text-sm">No room is open. Nobody can join yet.</p>

      {!none && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-text-muted">
            Programme
            <select
              className="h-8 rounded-md border border-input bg-background px-2 text-sm text-text"
              value={chosen ?? ''}
              disabled={programmes === null}
              onChange={(event) => setChosen(Number(event.target.value))}
              data-testid="web-vote-programme-pick"
            >
              {programmes === null && <option value="">Loading…</option>}
              {(programmes ?? []).map((programme) => (
                <option key={programme.id} value={programme.id}>
                  {programme.name} ({programme.questions} questions, limit {programme.limit})
                </option>
              ))}
            </select>
          </label>
          <Button
            type="button"
            size="sm"
            disabled={busy || chosen === null}
            onClick={() => chosen !== null && void open(() => openRoomWith(chosen))}
            data-testid="web-vote-open-programme"
          >
            Open the room
          </Button>
        </div>
      )}

      {problem !== null && (
        <p role="alert" className="text-xs text-destructive">
          The programmes could not be read: {problem}
        </p>
      )}
      {none && problem === null && (
        <p className="text-xs text-text-muted">
          No programme is saved yet. Prepare one in the Prepare view, or open an empty room and add
          the questions as you go.
        </p>
      )}

      {showEmpty ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void open(() => openEmptyRoom(name.trim(), clampLimit(limit)))
          }}
        >
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-text-muted">
            Name of the room
            <Input
              className="h-8 text-sm"
              value={name}
              maxLength={80}
              placeholder="Tonight"
              onChange={(event) => setName(event.target.value)}
              data-testid="web-vote-room-name"
            />
          </label>
          <label className="flex w-24 flex-col gap-1 text-xs text-text-muted">
            Phones, at most
            <Input
              className="h-8 text-sm"
              type="number"
              min={ROOM_LIMIT.min}
              max={ROOM_LIMIT.max}
              value={limit}
              onChange={(event) => setLimit(Number(event.target.value))}
              data-testid="web-vote-room-limit"
            />
          </label>
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            disabled={busy}
            data-testid="web-vote-open-empty"
          >
            Open an empty room
          </Button>
        </form>
      ) : (
        <button
          type="button"
          className="self-start text-xs text-text-muted underline-offset-2 hover:underline"
          onClick={() => setEmpty(true)}
          data-testid="web-vote-empty-instead"
        >
          Open an empty room instead
        </button>
      )}
    </div>
  )
}

// --- The room -----------------------------------------------------------------------------------

function RoomBlock({ room }: { room: AdminRoom }): React.JSX.Element {
  const [qr, setQr] = useState<string | null>(null)
  const [confirmClose, setConfirmClose] = useState(false)
  const [limitDraft, setLimitDraft] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    // One picture per room: the code does not change while the room is open.
    window.api
      .getWebVoteRoomQr()
      .then((picture) => {
        if (!cancelled) setQr(picture)
      })
      .catch(() => {
        // The code is written under it: the panel works without the picture.
      })
    return () => {
      cancelled = true
    }
  }, [room.id])

  const fill = room.limit > 0 ? Math.min(1, room.participants / room.limit) : 0

  return (
    <Block title="Room" testId="web-vote-room">
      <p
        className="truncate text-sm font-medium"
        title={room.name}
        data-testid="web-vote-room-title"
      >
        {room.name}
      </p>
      <div className="flex items-center gap-2">
        {qr ? (
          <img
            src={qr}
            alt="QR code of the room"
            className="size-16 flex-none rounded bg-white [image-rendering:pixelated]"
            data-testid="web-vote-qr"
          />
        ) : (
          <div className="size-16 flex-none rounded bg-white/5" aria-hidden="true" />
        )}
        <div className="min-w-0">
          <p
            className="text-xl font-semibold tabular-nums tracking-wider"
            data-testid="web-vote-code"
          >
            {formatCode(room.code)}
          </p>
          <p className="truncate text-[0.7rem] text-text-muted" title={room.link}>
            {room.link.replace(/^https?:\/\//, '')}
          </p>
        </div>
      </div>
      <div>
        <div className="flex items-baseline justify-between text-xs">
          <span data-testid="web-vote-phones">
            {room.participants} / {room.limit} phones
          </span>
          {limitDraft === null ? (
            <button
              type="button"
              className="text-[0.7rem] text-text-muted underline-offset-2 hover:underline"
              onClick={() => setLimitDraft(String(room.limit))}
              data-testid="web-vote-limit-edit"
            >
              Change limit
            </button>
          ) : (
            <form
              className="flex items-center gap-1"
              onSubmit={(event) => {
                event.preventDefault()
                void setRoomLimit(clampLimit(Number(limitDraft)))
                setLimitDraft(null)
              }}
            >
              <Input
                autoFocus
                type="number"
                min={ROOM_LIMIT.min}
                max={ROOM_LIMIT.max}
                className="h-6 w-16 px-1 text-xs"
                aria-label="Phones, at most"
                value={limitDraft}
                onChange={(event) => setLimitDraft(event.target.value)}
                onBlur={() => setLimitDraft(null)}
                data-testid="web-vote-limit-input"
              />
            </form>
          )}
        </div>
        <div className="mt-1 h-1.5 overflow-hidden rounded bg-white/10" aria-hidden="true">
          <div className="h-full rounded bg-tertiary" style={{ width: `${fill * 100}%` }} />
        </div>
      </div>
      <div className="mt-auto flex flex-wrap gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-7 flex-1"
          onClick={() => void showJoinOnScreen()}
          data-testid="web-vote-qr-on-screen"
        >
          QR on screen
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 flex-1"
          onClick={() => setConfirmClose(true)}
          data-testid="web-vote-close-room"
        >
          Close room
        </Button>
      </div>
      <ConfirmDialog
        open={confirmClose}
        onOpenChange={setConfirmClose}
        title={`Close the room "${room.name}"?`}
        description="The phones leave the vote and the code stops working. A question still open is closed. The questions asked and their results stay in the history."
        confirmLabel="Close the room"
        destructive
        onConfirm={() => void closeRoom()}
      />
    </Block>
  )
}

// --- The question on the phones, or the last result ---------------------------------------------

function LiveBlock({
  question,
  room
}: {
  question: LiveQuestion
  room: AdminRoom
}): React.JSX.Element {
  const [confirmCancel, setConfirmCancel] = useState(false)
  const share = turnout(question.votes, room.participants)
  return (
    <Block
      title="Live question"
      testId="web-vote-live"
      aside={
        <>
          <span className="text-[0.7rem] text-text-muted" data-testid="web-vote-votes">
            {question.votes} vote{question.votes === 1 ? '' : 's'}
            {share !== '' && ` · ${share} of the room`}
          </span>
          <Badge tone="live">Open</Badge>
        </>
      }
    >
      <p className="text-sm font-medium" data-testid="web-vote-live-text">
        {question.text}
      </p>
      <div className="min-h-0 flex-1 overflow-auto">
        <CountBars options={question.options} counts={question.counts} />
      </div>
      <p className="text-[0.7rem] text-text-muted">
        Counts are seen by you and the MC only, until you show the result.
      </p>
      <div className="flex flex-wrap gap-1.5">
        <Button
          type="button"
          size="sm"
          className="h-7 flex-1"
          onClick={() => void closeQuestion(question.id)}
          data-testid="web-vote-close-question"
        >
          Close the vote
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-7"
          onClick={() => void showQuestionOnScreen()}
          data-testid="web-vote-question-on-screen"
        >
          Question on screen
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7"
          onClick={() => setConfirmCancel(true)}
          data-testid="web-vote-cancel-question"
        >
          Cancel
        </Button>
      </div>
      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title="Cancel this question?"
        description="It is withdrawn from the phones and its votes are not counted. To end it with a result, close the vote instead."
        confirmLabel="Cancel the question"
        destructive
        onConfirm={() => void cancelQuestion(question.id)}
      />
    </Block>
  )
}

function ResultBlock({ result }: { result: QuestionResult }): React.JSX.Element {
  const showable = resultScreen(result) !== null
  const cancelled = result.status === 'cancelled'
  return (
    <Block
      title="Last question"
      testId="web-vote-result"
      aside={
        <>
          <span className="text-[0.7rem] text-text-muted">
            {result.votes} vote{result.votes === 1 ? '' : 's'}
          </span>
          <Badge tone={cancelled ? 'muted' : 'done'}>{cancelled ? 'Cancelled' : 'Closed'}</Badge>
        </>
      }
    >
      <p className="text-xs text-text-muted">{result.text}</p>
      <p className="text-sm font-semibold" data-testid="web-vote-outcome">
        {outcomeText(result)}
      </p>
      <div className="min-h-0 flex-1 overflow-auto">
        <CountBars
          options={result.options}
          counts={result.counts}
          leaders={result.outcome?.kind === 'none' ? [] : (result.outcome?.leaders ?? [])}
        />
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Button
          type="button"
          size="sm"
          className="h-7 flex-1"
          disabled={!showable}
          title={showable ? undefined : 'Nothing to show: nobody voted, or it was cancelled'}
          onClick={() => void showResultOnScreen()}
          data-testid="web-vote-result-on-screen"
        >
          Result on screen
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-7"
          title="Puts a copy of this question at the end of the waiting list"
          onClick={() => void askAgain(result.id)}
          data-testid="web-vote-ask-again"
        >
          Ask again
        </Button>
      </div>
    </Block>
  )
}

// --- The waiting list and the MC's proposals ----------------------------------------------------

function WaitingRow({
  question,
  index,
  ids,
  canPush
}: {
  question: WaitingQuestion
  index: number
  ids: number[]
  canPush: boolean
}): React.JSX.Element {
  const [editing, setEditing] = useState(false)

  const move = (by: -1 | 1): void => {
    const order = [...ids]
    const target = index + by
    if (target < 0 || target >= order.length) return
    ;[order[index], order[target]] = [order[target], order[index]]
    void reorderWaiting(order)
  }

  if (editing) {
    return (
      <li className="rounded border border-white/10 p-1.5">
        <QuestionForm
          testId={`waiting-edit-${index}`}
          initial={{ text: question.text, options: question.options }}
          submitLabel="Save"
          onCancel={() => setEditing(false)}
          onSubmit={async (input) => {
            const sent = await editQuestion(question.id, input)
            if (sent.ok) setEditing(false)
            return sent.ok ? null : sent.message
          }}
        />
      </li>
    )
  }

  return (
    <li
      className="flex items-center gap-1 rounded border border-white/10 px-1.5 py-1"
      data-testid={`waiting-row-${index}`}
    >
      <div className="flex flex-none flex-col">
        <button
          type="button"
          className="text-text-muted hover:text-text disabled:opacity-25"
          aria-label="Move up"
          disabled={index === 0}
          onClick={() => move(-1)}
          data-testid={`waiting-up-${index}`}
        >
          <ArrowUp className="size-3" />
        </button>
        <button
          type="button"
          className="text-text-muted hover:text-text disabled:opacity-25"
          aria-label="Move down"
          disabled={index === ids.length - 1}
          onClick={() => move(1)}
          data-testid={`waiting-down-${index}`}
        >
          <ArrowDown className="size-3" />
        </button>
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs" title={`${question.text}\n${question.options.join(' / ')}`}>
          {question.text}
        </p>
        <p className="truncate text-[0.65rem] text-text-muted">
          {choiceCount(question.options.length)}
          {question.fromMc && ' · from the MC'}
        </p>
      </div>
      <Button
        type="button"
        size="sm"
        className="h-6 px-2 text-xs"
        disabled={!canPush}
        title={canPush ? 'Send it to the phones' : 'Close the open question first'}
        onClick={() => void pushQuestion(question.id)}
        data-testid={`waiting-push-${index}`}
      >
        Push
      </Button>
      <button
        type="button"
        className="p-0.5 text-text-muted hover:text-text"
        aria-label="Edit the question"
        onClick={() => setEditing(true)}
        data-testid={`waiting-edit-button-${index}`}
      >
        <Pencil className="size-3.5" />
      </button>
      <button
        type="button"
        className="p-0.5 text-text-muted hover:text-destructive"
        aria-label="Remove the question"
        onClick={() => void deleteQuestion(question.id)}
        data-testid={`waiting-remove-${index}`}
      >
        <Trash2 className="size-3.5" />
      </button>
    </li>
  )
}

function ProposalRow({
  proposal,
  index
}: {
  proposal: ProposedQuestion
  index: number
}): React.JSX.Element {
  const [editing, setEditing] = useState(false)

  if (editing) {
    return (
      <li className="rounded border border-quaternary/30 p-1.5">
        <QuestionForm
          testId={`proposal-edit-${index}`}
          initial={{ text: proposal.text, options: proposal.options }}
          submitLabel="Accept as edited"
          onCancel={() => setEditing(false)}
          onSubmit={async (input) => {
            const sent = await acceptProposal(proposal.id, input)
            return sent.ok ? null : sent.message
          }}
        />
      </li>
    )
  }

  return (
    <li
      className="flex flex-col gap-1 rounded border border-quaternary/30 px-1.5 py-1"
      data-testid={`proposal-row-${index}`}
    >
      <p className="text-xs">{proposal.text}</p>
      <p className="text-[0.65rem] text-text-muted">{proposal.options.join(' / ')}</p>
      <div className="flex justify-end gap-1">
        <Button
          type="button"
          size="sm"
          className="h-6 px-2 text-xs"
          onClick={() => void acceptProposalAsIs(proposal.id)}
          data-testid={`proposal-accept-${index}`}
        >
          Accept
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-6 px-2 text-xs"
          onClick={() => setEditing(true)}
          data-testid={`proposal-edit-button-${index}`}
        >
          Edit
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-6 px-2 text-xs"
          onClick={() => void rejectProposal(proposal.id)}
          data-testid={`proposal-reject-${index}`}
        >
          Reject
        </Button>
      </div>
    </li>
  )
}

function WaitingBlock({ state }: { state: AdminState }): React.JSX.Element {
  const [adding, setAdding] = useState(false)
  const ids = state.waiting.map((question) => question.id)
  const canPush = state.question === null

  return (
    <Block
      title="Waiting list"
      testId="web-vote-waiting-list"
      aside={
        <>
          <span className="text-[0.7rem] text-text-muted">{state.waiting.length}</span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-6 px-2 text-xs"
            aria-pressed={adding}
            onClick={() => setAdding((open) => !open)}
            data-testid="web-vote-add"
          >
            {adding ? <X className="size-3" /> : <Plus className="size-3" />}
            {adding ? 'Done' : 'Add'}
          </Button>
        </>
      }
    >
      {adding && (
        <QuestionForm
          testId="waiting-add"
          submitLabel="Add to the list"
          onCancel={() => setAdding(false)}
          onSubmit={async (input) => {
            const sent = await addQuestion(input)
            return sent.ok ? null : sent.message
          }}
        />
      )}
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto">
        {state.waiting.length === 0 && !adding && (
          <p className="text-xs text-text-muted">No question is waiting. Add one.</p>
        )}
        <ol className="flex flex-col gap-1">
          {state.waiting.map((question, index) => (
            <WaitingRow
              key={question.id}
              question={question}
              index={index}
              ids={ids}
              canPush={canPush}
            />
          ))}
        </ol>
        {state.proposals.length > 0 && (
          <div className="flex flex-col gap-1" data-testid="web-vote-proposals">
            <p className="flex items-center gap-2 text-[0.7rem] font-semibold uppercase tracking-wide text-text-muted">
              MC proposals
              <Badge tone="warn">{state.proposals.length} new</Badge>
            </p>
            <ol className="flex flex-col gap-1">
              {state.proposals.map((proposal, index) => (
                <ProposalRow key={proposal.id} proposal={proposal} index={index} />
              ))}
            </ol>
          </div>
        )}
      </div>
    </Block>
  )
}

/** The Live view: the room, what is on the phones, what comes next. */
export default function WebVoteLive({ state }: { state: AdminState }): React.JSX.Element {
  if (state.room === null) return <OpenRoom />
  return (
    <div
      className="grid h-full min-h-0 grid-cols-[minmax(10rem,13rem)_minmax(0,1.25fr)_minmax(0,1fr)] gap-2"
      data-testid="web-vote-live-view"
    >
      <RoomBlock room={state.room} />
      {state.question ? (
        <LiveBlock question={state.question} room={state.room} />
      ) : state.lastResult ? (
        <ResultBlock result={state.lastResult} />
      ) : (
        <Block title="Live question" testId="web-vote-idle">
          <p className="text-xs text-text-muted">
            Nothing is on the phones. Push a question from the waiting list: the phones get it at
            once.
          </p>
        </Block>
      )}
      <WaitingBlock state={state} />
    </div>
  )
}
