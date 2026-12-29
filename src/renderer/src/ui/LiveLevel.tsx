import { useAppStore } from '../store/appStore'
import { dbfsToScore } from '../../../shared/soundcheck/results'
import { DEFAULT_SOUNDCHECK_SETTINGS } from '../../../shared/types/soundcheck'
import { cn } from '../lib/utils'

function formatDbfs(dbfs: number | null): string {
  return dbfs === null ? '--' : `${dbfs.toFixed(1)} dBFS`
}

// FR20: compact, always-live readout in the top row (about 100px wide). Shows the current 2 s
// level as a score (0-100+, the vote's scale while a vote exists), a thin bar, a clipping dot,
// and during a take the take number and the running max.
export default function LiveLevel(): React.JSX.Element {
  const status = useAppStore((state) => state.soundcheck.status)
  const level = useAppStore((state) => state.soundcheck.level)
  const vote = useAppStore((state) => state.soundcheck.vote)
  const settings = useAppStore((state) => state.soundcheck.settings)
  const takeRecording = useAppStore((state) => state.soundcheck.takeRecording)
  const selectedTake = useAppStore((state) => state.soundcheck.selectedTake)

  const scale = vote?.scale ?? settings?.scale ?? DEFAULT_SOUNDCHECK_SETTINGS.scale
  const running = status?.state === 'running'
  const windowDbfs = running ? (level?.windowDbfs ?? null) : null
  const score = windowDbfs === null ? null : dbfsToScore(windowDbfs, scale)
  const takeMax = takeRecording ? (level?.takeMaxDbfs ?? null) : null
  const clipping = running && (level?.clippedRecently ?? false)

  const title = !status
    ? 'Level meter starting'
    : status.state === 'unavailable'
      ? `Level meter unavailable: ${status.error ?? 'unknown error'}`
      : `Live 2 s level: ${formatDbfs(windowDbfs)} on ${status.activeDevice?.name ?? '?'}` +
        (takeMax !== null ? ` -- take max ${formatDbfs(takeMax)}` : '')

  return (
    <div
      className={cn(
        'flex min-w-0 max-w-28 flex-1 flex-col justify-center gap-1 rounded-lg border bg-background-soft px-2 py-1',
        takeRecording ? 'border-destructive/70' : 'border-white/10'
      )}
      title={title}
      data-testid="live-level"
    >
      <div className="flex items-baseline gap-1.5 text-xs tabular-nums">
        {takeRecording && selectedTake !== null && (
          <span className="font-semibold text-destructive" data-testid="live-level-take">
            T{selectedTake + 1}
          </span>
        )}
        {status?.state === 'unavailable' ? (
          <span className="truncate text-text-muted">Meter off</span>
        ) : (
          <span className="text-sm font-semibold text-text" data-testid="live-level-score">
            {score === null ? '--' : Math.round(score)}
          </span>
        )}
        {takeMax !== null && (
          <span className="truncate text-text-muted" data-testid="live-level-take-max">
            max {Math.round(dbfsToScore(takeMax, scale))}
          </span>
        )}
        <span
          aria-label={clipping ? 'Clipping' : undefined}
          className={cn(
            'ml-auto size-2 flex-none rounded-full',
            clipping ? 'bg-destructive' : 'bg-white/15'
          )}
          data-testid="live-level-clip"
        />
      </div>
      <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
        <div
          className={cn('h-full', score !== null && score > 100 ? 'bg-quaternary' : 'bg-secondary')}
          style={{ width: `${Math.min(score ?? 0, 100)}%` }}
        />
      </div>
    </div>
  )
}
