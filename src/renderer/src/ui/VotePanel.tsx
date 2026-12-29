import { useState } from 'react'
import { Circle, Monitor, Plus, Square, TriangleAlert, Trophy } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import {
  MIN_TAKES,
  dbfsToScore,
  isComplete,
  isTooClose,
  rankTakes,
  summarizeVote,
  voteLabels
} from '../../../shared/soundcheck/results'
import { startSelectedTake, stopRunningTake } from '../soundcheck/soundcheckController'
import { openVoteDisplay } from '../soundcheck/voteDisplayController'
import type { SoundcheckNotice } from '../store/soundcheckSlice'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { cn } from '../lib/utils'
import ConfirmDialog from './ConfirmDialog'

const HISTORY_SIZE = 5

function noticeText(notice: SoundcheckNotice): string {
  switch (notice.kind) {
    case 'too-short':
      return 'Too short: a take needs at least 2 s. Nothing was saved.'
    case 'device-lost':
      return 'The input device changed during the take. It was discarded: record it again.'
    case 'error':
      return `Take failed: ${notice.message}`
  }
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

// FR21/FR22/FR24: operator view of the vote. Ranking always uses stored dBFS; scores are
// display only (FR23).
export default function VotePanel(): React.JSX.Element {
  const vote = useAppStore((state) => state.soundcheck.vote)
  const selectedTake = useAppStore((state) => state.soundcheck.selectedTake)
  const takeRecording = useAppStore((state) => state.soundcheck.takeRecording)
  const notice = useAppStore((state) => state.soundcheck.notice)
  const history = useAppStore((state) => state.soundcheck.history)
  const meterRunning = useAppStore((state) => state.soundcheck.status?.state === 'running')
  const newVote = useAppStore((state) => state.newVote)
  const setVoteLabel = useAppStore((state) => state.setVoteLabel)
  const selectTake = useAppStore((state) => state.selectTake)
  const dismissNotice = useAppStore((state) => state.dismissSoundcheckNotice)

  const [takeCount, setTakeCount] = useState(String(MIN_TAKES))
  const [draftLabels, setDraftLabels] = useState<string[]>(() =>
    Array.from({ length: MIN_TAKES }, (_, index) => String(index + 1))
  )
  const [confirmNewVote, setConfirmNewVote] = useState(false)
  const [confirmReplace, setConfirmReplace] = useState(false)

  const ranked = vote ? rankTakes(vote) : []
  const rankOf = new Map(ranked.map((entry, index) => [entry.label, index + 1]))
  const complete = vote ? isComplete(vote) : false
  const tooClose = isTooClose(ranked)
  const clippedLabels = ranked.filter((entry) => entry.take.clipped).map((entry) => entry.label)
  const selectedHasResult =
    vote !== null && selectedTake !== null && vote.takes[selectedTake] !== null
  const count = Math.max(MIN_TAKES, Math.floor(Number(takeCount) || MIN_TAKES))
  const displayLabels = vote ? voteLabels(vote) : []
  const labelsForInputs = Array.from({ length: count }, (_, index) =>
    vote && index < vote.takes.length
      ? (vote.labels?.[index] ?? String(index + 1))
      : (draftLabels[index] ?? String(index + 1))
  )

  const handleLabelChange = (index: number, value: string): void => {
    if (vote && index < vote.takes.length) {
      setVoteLabel(index, value)
      return
    }
    setDraftLabels((previous) => {
      const next = Array.from(
        { length: Math.max(previous.length, index + 1) },
        (_, labelIndex) => previous[labelIndex] ?? String(labelIndex + 1)
      )
      next[index] = value
      return next
    })
  }

  const startNewVote = (): void => {
    newVote(count, new Date(), labelsForInputs)
  }

  const handleOpenDisplay = (): void => {
    void openVoteDisplay().catch(() => {
      // The display is a nice-to-have: a failure to open it must not block the vote itself.
    })
  }

  const handleNewVote = (): void => {
    if (vote && !complete && ranked.length > 0) {
      setConfirmNewVote(true)
      return
    }
    startNewVote()
  }

  const handleStart = (): void => {
    if (selectedHasResult) {
      setConfirmReplace(true)
      return
    }
    void startSelectedTake()
  }

  return (
    <div
      className="flex h-full w-full flex-col gap-2 overflow-auto rounded-lg border border-white/10 bg-background-soft p-3 text-sm"
      data-testid="vote-panel"
    >
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-1.5 text-xs text-text-muted">
          Takes
          <Input
            type="number"
            min={MIN_TAKES}
            step={1}
            aria-label="Number of takes"
            value={takeCount}
            disabled={takeRecording}
            onChange={(event) => setTakeCount(event.target.value)}
            className="h-8 w-16"
          />
        </label>
        <Button type="button" size="sm" disabled={takeRecording} onClick={handleNewVote}>
          <Plus />
          New vote
        </Button>
        {vote && (
          <Button type="button" size="sm" variant="secondary" onClick={handleOpenDisplay}>
            <Monitor />
            Show on screen
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <span className="text-xs text-text-muted">Vote labels</span>
        <div className="flex flex-wrap gap-1.5">
          {Array.from({ length: count }, (_, index) => (
            <Input
              key={index}
              aria-label={`Vote ${index + 1} label`}
              value={labelsForInputs[index]}
              placeholder={String(index + 1)}
              onChange={(event) => handleLabelChange(index, event.target.value)}
              className="h-8 w-24"
            />
          ))}
        </div>
      </div>

      {!vote ? (
        <p className="text-xs text-text-muted">Choose the number of takes, then press New vote.</p>
      ) : (
        <>
          <ul className="flex flex-col gap-1" aria-label="Takes">
            {vote.takes.map((take, index) => {
              const label = index + 1
              const rank = rankOf.get(label)
              const entry = ranked.find((r) => r.label === label)
              const leading = rank === 1
              const selected = selectedTake === index
              return (
                <li key={label}>
                  <button
                    type="button"
                    data-testid={`vote-take-${label}`}
                    aria-current={selected ? 'true' : undefined}
                    disabled={takeRecording}
                    onClick={() => selectTake(index)}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left tabular-nums hover:bg-white/10 disabled:cursor-default',
                      selected && 'ring-1 ring-primary/60',
                      selected && takeRecording && 'bg-destructive/15 ring-destructive',
                      leading && 'text-quaternary'
                    )}
                  >
                    <span
                      className="min-w-6 max-w-24 truncate font-semibold"
                      title={displayLabels[index]}
                    >
                      {displayLabels[index] ?? label}
                    </span>
                    {take ? (
                      <>
                        <span className="w-10 text-base font-semibold">
                          {Math.round(dbfsToScore(take.maxDbfs, vote.scale))}
                        </span>
                        <span className="flex-1 text-xs text-text-muted">
                          {entry && entry.gapDb > 0
                            ? `-${entry.gapDb.toFixed(1)} dB`
                            : `${take.maxDbfs.toFixed(1)} dBFS`}
                        </span>
                        {take.clipped && (
                          <TriangleAlert
                            className="size-3.5 text-destructive"
                            aria-label="Clipped"
                          />
                        )}
                        {leading && complete && <Trophy className="size-3.5" aria-label="Winner" />}
                        <span className="w-6 text-right text-xs text-text-muted">#{rank}</span>
                      </>
                    ) : (
                      <span className="flex-1 text-xs text-text-muted">
                        {selected && takeRecording ? 'recording…' : 'not recorded'}
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>

          {takeRecording ? (
            <Button
              type="button"
              variant="destructive"
              onClick={() => void stopRunningTake()}
              data-testid="vote-stop"
            >
              <Square />
              Stop take {selectedTake! + 1}
            </Button>
          ) : (
            <Button
              type="button"
              disabled={selectedTake === null || !meterRunning}
              title={meterRunning ? undefined : 'The level meter is not running'}
              onClick={handleStart}
              data-testid="vote-start"
            >
              <Circle />
              Start take {selectedTake !== null ? selectedTake + 1 : ''}
            </Button>
          )}

          {tooClose && (
            <p className="text-xs text-quaternary" data-testid="vote-too-close">
              Too close to call: the top two are within 1 dB. Re-run them or declare a tie.
            </p>
          )}
          {clippedLabels.length > 0 && (
            <p className="text-xs text-destructive">
              Clipped: take {clippedLabels.join(', ')}. Lower the mic gain and re-record every take,
              or the comparison is unfair.
            </p>
          )}
        </>
      )}

      {notice && (
        <p
          className="flex items-start justify-between gap-2 rounded-md bg-white/5 px-2 py-1.5 text-xs"
          data-testid="vote-notice"
        >
          {noticeText(notice)}
          <button type="button" className="text-text-muted hover:text-text" onClick={dismissNotice}>
            OK
          </button>
        </p>
      )}

      {history.length > 0 && (
        <div className="mt-auto flex flex-col gap-1 border-t border-white/10 pt-2">
          <span className="text-xs font-semibold text-text-muted">Previous votes</span>
          <ul className="flex flex-col gap-0.5 text-xs tabular-nums" aria-label="Previous votes">
            {history.slice(0, HISTORY_SIZE).map((past) => {
              const summary = summarizeVote(past)
              return (
                <li key={past.id} className="flex gap-2 text-text-muted">
                  <span>{formatTime(summary.createdAt)}</span>
                  <span>·</span>
                  {summary.winner ? (
                    <span className="text-text">
                      Take {summary.winner.label} won ({Math.round(summary.winner.score)})
                    </span>
                  ) : (
                    <span>incomplete</span>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}

      <ConfirmDialog
        open={confirmNewVote}
        onOpenChange={setConfirmNewVote}
        title="The current vote is incomplete. Start a new one?"
        description="Its recorded takes are kept in the history."
        confirmLabel="New vote"
        onConfirm={() => {
          setConfirmNewVote(false)
          startNewVote()
        }}
      />
      <ConfirmDialog
        open={confirmReplace}
        onOpenChange={setConfirmReplace}
        title={`Take ${selectedTake !== null ? selectedTake + 1 : ''} already has a result. Replace it?`}
        confirmLabel="Record again"
        destructive
        onConfirm={() => {
          setConfirmReplace(false)
          void startSelectedTake()
        }}
      />
    </div>
  )
}
