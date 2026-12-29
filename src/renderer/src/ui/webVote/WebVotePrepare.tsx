import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Plus } from 'lucide-react'
import type {
  ProgrammeInput,
  ProgrammeSummary,
  QuestionInput
} from '../../../../shared/types/webVote'
import {
  choiceCount,
  PROGRAMME_NAME_MAX,
  PROGRAMME_QUESTIONS_MAX,
  ROOM_LIMIT
} from '../../../../shared/webVote/webVote'
import {
  deleteProgramme,
  loadProgramme,
  loadProgrammes,
  openRoomWith,
  saveProgramme
} from '../../webVote/webVoteController'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { cn } from '../../lib/utils'
import ConfirmDialog from '../ConfirmDialog'
import { Block, QuestionForm } from './parts'

// A programme is a show prepared in advance: a name, a limit of phones and its questions in
// order. It is kept on the server, not on this laptop, so the same programmes are there from
// the admin page in a browser. Opening a room with one copies its questions into the room's
// waiting list; the programme itself is not changed by the evening.

const EMPTY: ProgrammeInput = { name: '', limit: ROOM_LIMIT.default, questions: [] }

const same = (a: ProgrammeInput, b: ProgrammeInput): boolean =>
  JSON.stringify(a) === JSON.stringify(b)

function draftProblem(draft: ProgrammeInput): string | null {
  if (draft.name.trim() === '') return 'Give the programme a name.'
  if (draft.limit < ROOM_LIMIT.min || draft.limit > ROOM_LIMIT.max) {
    return `The limit goes from ${ROOM_LIMIT.min} to ${ROOM_LIMIT.max} phones.`
  }
  return null
}

export default function WebVotePrepare({
  roomOpen,
  onOpened
}: {
  roomOpen: boolean
  // Called once a room has been opened with a programme: the Live view is where it goes on.
  onOpened: () => void
}): React.JSX.Element {
  const [list, setList] = useState<ProgrammeSummary[] | null>(null)
  // The programme in the editor: its id on the server, or null for one not saved yet.
  const [id, setId] = useState<number | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<ProgrammeInput>(EMPTY)
  // What the server holds for it, to tell whether the editor has unsaved changes.
  const [saved, setSaved] = useState<ProgrammeInput>(EMPTY)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [editedQuestion, setEditedQuestion] = useState<number | null>(null)
  // What the operator asked for while the editor had unsaved changes.
  const [pending, setPending] = useState<{ open: number | 'new' } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const dirty = editing && !same(draft, saved)

  const listed = (sent: Awaited<ReturnType<typeof loadProgrammes>>): void => {
    if (sent.ok) setList(sent.data)
    else {
      setList((current) => current ?? [])
      setProblem(`The programmes could not be read: ${sent.message}`)
    }
  }
  const refreshList = (): Promise<void> => loadProgrammes().then(listed)

  useEffect(() => {
    let cancelled = false
    void loadProgrammes().then((sent) => {
      if (cancelled) return
      if (sent.ok) setList(sent.data)
      else {
        setList([])
        setProblem(`The programmes could not be read: ${sent.message}`)
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  const show = (programmeId: number | null, content: ProgrammeInput): void => {
    setId(programmeId)
    setDraft(content)
    setSaved(content)
    setEditing(true)
    setEditedQuestion(null)
    setProblem(null)
  }

  const open = async (target: number | 'new'): Promise<void> => {
    if (target === 'new') {
      show(null, EMPTY)
      return
    }
    const sent = await loadProgramme(target)
    if (!sent.ok) {
      setProblem(sent.message)
      void refreshList()
      return
    }
    const { name, limit, questions } = sent.data
    show(sent.data.id, { name, limit, questions })
  }

  const ask = (target: number | 'new'): void => {
    if (dirty) setPending({ open: target })
    else void open(target)
  }

  const save = async (): Promise<number | null> => {
    const found = draftProblem(draft)
    if (found !== null) {
      setProblem(found)
      return null
    }
    setBusy(true)
    const content = { ...draft, name: draft.name.trim() }
    const sent = await saveProgramme(id, content)
    setBusy(false)
    if (!sent.ok) {
      setProblem(sent.message)
      return null
    }
    const { name, limit, questions } = sent.data
    show(sent.data.id, { name, limit, questions })
    void refreshList()
    return sent.data.id
  }

  const remove = async (): Promise<void> => {
    if (id === null) return
    if (await deleteProgramme(id)) {
      setEditing(false)
      setId(null)
      void refreshList()
    }
  }

  const setQuestions = (questions: QuestionInput[]): void => setDraft({ ...draft, questions })

  const moveQuestion = (index: number, by: -1 | 1): void => {
    const questions = [...draft.questions]
    const target = index + by
    if (target < 0 || target >= questions.length) return
    ;[questions[index], questions[target]] = [questions[target], questions[index]]
    setQuestions(questions)
    setEditedQuestion(null)
  }

  const full = draft.questions.length >= PROGRAMME_QUESTIONS_MAX

  return (
    <div
      className="grid h-full min-h-0 grid-cols-[minmax(9rem,13rem)_minmax(0,1fr)_minmax(10rem,14rem)] gap-2"
      data-testid="web-vote-prepare"
    >
      <Block
        title="Programmes"
        testId="web-vote-programmes"
        aside={
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-6 px-2 text-xs"
            onClick={() => ask('new')}
            data-testid="web-vote-programme-new"
          >
            <Plus className="size-3" />
            New
          </Button>
        }
      >
        <ol className="flex min-h-0 flex-1 flex-col gap-1 overflow-auto">
          {list === null && <li className="text-xs text-text-muted">Loading…</li>}
          {list?.length === 0 && <li className="text-xs text-text-muted">None saved yet.</li>}
          {(list ?? []).map((programme) => (
            <li key={programme.id}>
              <button
                type="button"
                className={cn(
                  'w-full rounded border px-2 py-1 text-left transition-colors',
                  editing && id === programme.id
                    ? 'border-tertiary/70 bg-tertiary/15'
                    : 'border-white/10 hover:bg-white/5'
                )}
                aria-current={editing && id === programme.id}
                onClick={() => ask(programme.id)}
                data-testid={`web-vote-programme-${programme.id}`}
              >
                <span className="block truncate text-xs">{programme.name}</span>
                <span className="block text-[0.65rem] text-text-muted">
                  {programme.questions} question{programme.questions === 1 ? '' : 's'} · limit{' '}
                  {programme.limit}
                </span>
              </button>
            </li>
          ))}
        </ol>
        <p className="text-[0.65rem] text-text-muted">
          Kept on the server: the same list from any admin screen.
        </p>
      </Block>

      {editing ? (
        <Block
          title={id === null ? 'New programme' : 'Programme'}
          testId="web-vote-programme-editor"
          aside={
            <span className="text-[0.7rem] text-text-muted">
              {draft.questions.length} / {PROGRAMME_QUESTIONS_MAX} questions
            </span>
          }
        >
          <div className="flex flex-none gap-2">
            <Input
              className="h-8 flex-1 text-sm"
              placeholder="Name of the programme"
              aria-label="Name of the programme"
              maxLength={PROGRAMME_NAME_MAX}
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              data-testid="web-vote-programme-name"
            />
            <label className="flex flex-none items-center gap-1.5 text-xs text-text-muted">
              Limit
              <Input
                className="h-8 w-20 text-sm"
                type="number"
                min={ROOM_LIMIT.min}
                max={ROOM_LIMIT.max}
                value={draft.limit}
                onChange={(event) => setDraft({ ...draft, limit: Number(event.target.value) })}
                data-testid="web-vote-programme-limit"
              />
            </label>
          </div>
          <ol className="flex min-h-0 flex-1 flex-col gap-1 overflow-auto">
            {draft.questions.map((question, index) =>
              editedQuestion === index ? (
                <li key={index} className="rounded border border-white/10 p-1.5">
                  <QuestionForm
                    wide
                    testId={`programme-question-edit-${index}`}
                    initial={question}
                    submitLabel="Keep"
                    onCancel={() => setEditedQuestion(null)}
                    onSubmit={(input) => {
                      setQuestions(draft.questions.map((old, at) => (at === index ? input : old)))
                      setEditedQuestion(null)
                      return Promise.resolve(null)
                    }}
                  />
                </li>
              ) : (
                <li
                  key={index}
                  className="flex items-center gap-1.5 rounded border border-white/10 px-1.5 py-1"
                  data-testid={`programme-question-${index}`}
                >
                  <span className="w-4 flex-none text-right text-[0.7rem] tabular-nums text-text-muted">
                    {index + 1}
                  </span>
                  <div className="flex flex-none flex-col">
                    <button
                      type="button"
                      className="text-text-muted hover:text-text disabled:opacity-25"
                      aria-label="Move up"
                      disabled={index === 0}
                      onClick={() => moveQuestion(index, -1)}
                    >
                      <ArrowUp className="size-3" />
                    </button>
                    <button
                      type="button"
                      className="text-text-muted hover:text-text disabled:opacity-25"
                      aria-label="Move down"
                      disabled={index === draft.questions.length - 1}
                      onClick={() => moveQuestion(index, 1)}
                    >
                      <ArrowDown className="size-3" />
                    </button>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs" title={question.text}>
                      {question.text}
                    </p>
                    <p
                      className="truncate text-[0.65rem] text-text-muted"
                      title={question.options.join(' / ')}
                    >
                      {choiceCount(question.options.length)} · {question.options.join(' / ')}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-6 px-2 text-xs"
                    onClick={() => setEditedQuestion(index)}
                    data-testid={`programme-question-edit-button-${index}`}
                  >
                    Edit
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-6 px-2 text-xs"
                    onClick={() => {
                      setQuestions(draft.questions.filter((_, at) => at !== index))
                      setEditedQuestion(null)
                    }}
                    data-testid={`programme-question-remove-${index}`}
                  >
                    Remove
                  </Button>
                </li>
              )
            )}
            {!full && (
              <li className="rounded border border-dashed border-white/15 p-1.5">
                <QuestionForm
                  wide
                  testId="programme-question-add"
                  submitLabel="Add the question"
                  onSubmit={(input) => {
                    setQuestions([...draft.questions, input])
                    return Promise.resolve(null)
                  }}
                />
              </li>
            )}
          </ol>
        </Block>
      ) : (
        <Block title="Programme" testId="web-vote-programme-none">
          <p className="text-xs text-text-muted">
            Pick a programme on the left, or start a new one. A programme holds the questions of a
            show in their order, ready to open a room with.
          </p>
        </Block>
      )}

      <div className="flex min-h-0 flex-col gap-2 overflow-auto">
        <Block title="This programme" testId="web-vote-programme-actions">
          {editing ? (
            <>
              <p
                className={cn('text-xs', dirty ? 'text-amber-200' : 'text-text-muted')}
                data-testid="web-vote-programme-dirty"
              >
                {id === null ? 'Not saved yet.' : dirty ? 'Changes not saved.' : 'Saved.'}
              </p>
              {problem !== null && (
                <p
                  role="alert"
                  className="text-xs text-destructive"
                  data-testid="web-vote-programme-problem"
                >
                  {problem}
                </p>
              )}
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  className="h-7 flex-1"
                  disabled={busy || (id !== null && !dirty)}
                  onClick={() => void save()}
                  data-testid="web-vote-programme-save"
                >
                  Save
                </Button>
                {id !== null && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7"
                    onClick={() => setConfirmDelete(true)}
                    data-testid="web-vote-programme-delete"
                  >
                    Delete
                  </Button>
                )}
              </div>
            </>
          ) : (
            <p className="text-xs text-text-muted">{problem ?? 'Nothing is open in the editor.'}</p>
          )}
        </Block>
        <Block title="Tonight" testId="web-vote-tonight">
          {roomOpen ? (
            <p className="text-xs text-text-muted">
              A room is open. Close it in the Live view before opening another one.
            </p>
          ) : (
            <>
              <p className="text-xs text-text-muted">
                No room open. Opening the room with this programme puts its questions in the waiting
                list, in this order.
              </p>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-7"
                disabled={!editing || id === null || dirty || busy}
                title={dirty || id === null ? 'Save the programme first' : undefined}
                onClick={() => {
                  if (id === null) return
                  void openRoomWith(id).then((opened) => opened && onOpened())
                }}
                data-testid="web-vote-open-with"
              >
                Open the room with it
              </Button>
            </>
          )}
        </Block>
      </div>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title="Leave the changes unsaved?"
        description="The programme in the editor has changes that are not saved. Opening another one drops them."
        confirmLabel="Drop the changes"
        destructive
        onConfirm={() => {
          const target = pending?.open
          setPending(null)
          if (target !== undefined) void open(target)
        }}
      />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete the programme "${saved.name}"?`}
        description="It is removed from the server. Rooms already opened with it keep their questions, and the history is not touched."
        confirmLabel="Delete"
        destructive
        onConfirm={() => void remove()}
      />
    </div>
  )
}
