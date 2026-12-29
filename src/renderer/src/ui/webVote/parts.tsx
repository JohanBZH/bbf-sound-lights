import { useState } from 'react'
import type { QuestionInput } from '../../../../shared/types/webVote'
import {
  formatChoices,
  questionInput,
  questionProblem,
  QUESTION_TEXT_MAX
} from '../../../../shared/webVote/webVote'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { cn } from '../../lib/utils'

// Small pieces shared by the views of the web vote panel.

/** A titled block: one column of the Live view, one part of Prepare. */
export function Block({
  title,
  aside,
  className,
  children,
  testId
}: {
  title: string
  aside?: React.ReactNode
  className?: string
  children: React.ReactNode
  testId?: string
}): React.JSX.Element {
  return (
    <section
      className={cn(
        'flex min-h-0 min-w-0 flex-col gap-2 rounded-md border border-white/10 bg-background p-2',
        className
      )}
      data-testid={testId}
    >
      <header className="flex flex-none items-center gap-2">
        <h3 className="text-[0.7rem] font-semibold uppercase tracking-wide text-text-muted">
          {title}
        </h3>
        <div className="ml-auto flex items-center gap-1">{aside}</div>
      </header>
      {children}
    </section>
  )
}

export function Badge({
  tone = 'muted',
  children,
  testId
}: {
  tone?: 'muted' | 'live' | 'done' | 'warn'
  children: React.ReactNode
  testId?: string
}): React.JSX.Element {
  const tones = {
    muted: 'bg-white/10 text-text-muted',
    live: 'bg-emerald-500/20 text-emerald-300',
    done: 'bg-tertiary/25 text-violet-200',
    warn: 'bg-quaternary/20 text-amber-200'
  }
  return (
    <span
      className={cn('rounded px-1.5 py-0.5 text-[0.65rem] font-semibold uppercase', tones[tone])}
      data-testid={testId}
    >
      {children}
    </span>
  )
}

/**
 * One line per choice, with its count: for the operator only. `leaders` are the choices
 * ahead (numbered from 0), drawn in the panel's colour.
 */
export function CountBars({
  options,
  counts,
  leaders = []
}: {
  options: string[]
  counts: number[]
  leaders?: number[]
}): React.JSX.Element {
  const most = Math.max(0, ...counts)
  return (
    <ol className="flex flex-col gap-1" data-testid="web-vote-bars">
      {options.map((option, index) => {
        const count = counts[index] ?? 0
        return (
          <li key={index} className="grid grid-cols-[minmax(0,1fr)_2.5rem] items-center gap-2">
            <div className="relative h-6 overflow-hidden rounded bg-white/5">
              <div
                className={cn(
                  'absolute inset-y-0 left-0 rounded transition-[width] duration-300',
                  leaders.includes(index) ? 'bg-tertiary/70' : 'bg-white/20'
                )}
                style={{ width: most === 0 ? 0 : `${(count / most) * 100}%` }}
              />
              <span className="absolute inset-0 truncate px-2 text-xs leading-6" title={option}>
                {option}
              </span>
            </div>
            <span
              className="text-right text-xs tabular-nums text-text-muted"
              data-testid={`web-vote-count-${index}`}
            >
              {count}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

/**
 * The two fields of a question: its text, and its choices typed on one line, separated by
 * "/". The same rule the service enforces is checked first, so the reason is shown here;
 * what the service still refuses comes back through `onSubmit` as a sentence.
 */
export function QuestionForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  wide = false,
  testId = 'question-form'
}: {
  initial?: QuestionInput
  submitLabel: string
  // Returns the reason it was refused, or null when it was accepted.
  onSubmit: (input: QuestionInput) => Promise<string | null>
  onCancel?: () => void
  // The two fields and the button on one line: for a place that has the width.
  wide?: boolean
  testId?: string
}): React.JSX.Element {
  const [text, setText] = useState(initial?.text ?? '')
  const [choices, setChoices] = useState(initial ? formatChoices(initial.options) : '')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (): Promise<void> => {
    if (busy) return
    const input = questionInput(text, choices)
    const found = questionProblem(input)
    if (found !== null) {
      setProblem(found)
      return
    }
    setBusy(true)
    const refused = await onSubmit(input)
    setBusy(false)
    setProblem(refused)
    // A form that adds starts over; a form that edits is closed by its owner.
    if (refused === null && !initial) {
      setText('')
      setChoices('')
    }
  }

  return (
    <form
      className={cn(
        'gap-1.5',
        wide ? 'grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-start' : 'flex flex-col'
      )}
      data-testid={testId}
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && onCancel) {
          // Escape also closes the audience screen (see App): here it only leaves the form.
          event.preventDefault()
          event.stopPropagation()
          onCancel()
        }
      }}
    >
      <Input
        className="h-8 text-xs"
        placeholder="Question"
        aria-label="Question"
        maxLength={QUESTION_TEXT_MAX}
        value={text}
        onChange={(event) => setText(event.target.value)}
        data-testid={`${testId}-text`}
      />
      <Input
        className="h-8 text-xs"
        placeholder="Choices, separated by /"
        aria-label="Choices, separated by /"
        value={choices}
        onChange={(event) => setChoices(event.target.value)}
        data-testid={`${testId}-choices`}
      />
      {problem !== null && (
        <p
          role="alert"
          className={cn('text-xs text-destructive', wide && 'order-last col-span-3')}
          data-testid={`${testId}-problem`}
        >
          {problem}
        </p>
      )}
      <div className="flex justify-end gap-1.5">
        {onCancel && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className={wide ? 'h-8' : 'h-7'}
            onClick={onCancel}
          >
            Cancel
          </Button>
        )}
        <Button
          type="submit"
          size="sm"
          className={wide ? 'h-8' : 'h-7'}
          disabled={busy}
          data-testid={`${testId}-submit`}
        >
          {submitLabel}
        </Button>
      </div>
    </form>
  )
}
