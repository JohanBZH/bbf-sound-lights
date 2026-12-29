import { useState } from 'react'
import { Circle, Monitor, Square, X } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { isTargetRunning, type TargetNotice, type TargetState } from '../store/targetSlice'
import {
  openTargetDisplay,
  saveTargetSettings,
  startTargetRun,
  stopTargetRun
} from '../soundcheck/targetController'
import { gaugeOf, levelPoints, targetBand, TARGET_LIMITS } from '../../../shared/target/target'
import { DEFAULT_SOUNDCHECK_SETTINGS } from '../../../shared/types/soundcheck'
import type { TargetSettings } from '../../../shared/types/target'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { cn } from '../lib/utils'
import { heatColour, heatGradient } from './targetColours'

const FIELDS: { key: keyof TargetSettings; label: string; unit: string; hint: string }[] = [
  { key: 'centre', label: 'Centre', unit: '', hint: 'Middle of the target, on the 0 to 100 scale' },
  { key: 'width', label: 'Width', unit: '', hint: 'Full width of the target, in points' },
  { key: 'practiceSeconds', label: 'Practice', unit: 's', hint: 'Not measured. 0 skips it' },
  { key: 'recordingSeconds', label: 'Recording', unit: 's', hint: 'The measured period' },
  {
    key: 'passPercent',
    label: 'Pass at',
    unit: '%',
    hint: 'Share of the recording to spend inside the target'
  }
]

function noticeText(notice: TargetNotice): string {
  switch (notice) {
    case 'meter-lost':
      return 'The sound meter stopped during the attempt. It was cancelled.'
    case 'nothing-measured':
      return 'Nothing was measured during the recording: there is no result.'
  }
}

function statusText(target: TargetState): string {
  switch (target.phase) {
    case 'practice':
      return 'Practice: nothing is measured yet.'
    case 'countdown':
      return `Recording starts in ${target.countdownLeft}.`
    case 'recording': {
      const soFar = target.total > 0 ? Math.round((target.inside / target.total) * 100) : 0
      return `Recording: ${soFar} % in the target so far.`
    }
    default:
      return ''
  }
}

/**
 * One whole number, saved when the field is left or Enter is pressed. While it is being
 * typed the text is the field's own (`draft`); otherwise it shows the saved value, so a
 * value brought back inside its limits shows as it was saved.
 */
function NumberField({
  id,
  label,
  unit,
  hint,
  value,
  min,
  max,
  disabled,
  onCommit
}: {
  id: string
  label: string
  unit: string
  hint: string
  value: number
  min: number
  max: number
  disabled: boolean
  onCommit: (value: number) => void
}): React.JSX.Element {
  const [draft, setDraft] = useState<string | null>(null)

  const commit = (): void => {
    if (draft === null) return
    const typed = Number(draft)
    setDraft(null)
    // An empty or unreadable field goes back to the saved value.
    if (draft.trim() !== '' && Number.isFinite(typed) && typed !== value) onCommit(typed)
  }

  return (
    <label className="flex flex-col gap-0.5 text-xs text-text-muted" title={hint}>
      <span>
        {label}
        {unit && ` (${unit})`}
      </span>
      <Input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        data-testid={id}
        value={draft ?? String(value)}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit()
        }}
        className="h-8 w-20"
      />
    </label>
  )
}

// Operator view of "Cible": the public tries to hold its volume inside a band. The settings
// are saved as they are changed; an attempt keeps the ones it started with.
export default function TargetPanel(): React.JSX.Element {
  const target = useAppStore((state) => state.target)
  const meterRunning = useAppStore((state) => state.soundcheck.status?.state === 'running')
  const settingsScale = useAppStore((state) => state.soundcheck.settings?.scale)
  const dismissNotice = useAppStore((state) => state.dismissTargetNotice)

  const running = isTargetRunning(target)
  // During an attempt the gauge shows what the public is aiming at, not what is in the fields.
  const settings = running && target.run ? target.run.settings : target.settings
  const scale =
    running && target.run ? target.run.scale : (settingsScale ?? DEFAULT_SOUNDCHECK_SETTINGS.scale)
  const gauge = gaugeOf(target.fastDbfs, settings, scale)
  const band = targetBand(settings)
  const points = target.fastDbfs === null ? null : Math.round(levelPoints(target.fastDbfs, scale))

  const handleOpenDisplay = (): void => {
    void openTargetDisplay().catch(() => {
      // The display is a nice-to-have: failing to open it must not block the game itself.
    })
  }

  return (
    <div
      className="flex h-full w-full flex-col gap-3 overflow-auto rounded-lg border border-white/10 bg-background-soft p-3 text-sm"
      data-testid="target-panel"
    >
      <div className="flex flex-wrap items-end gap-2">
        {FIELDS.map(({ key, label, unit, hint }) => (
          <NumberField
            key={key}
            id={`target-${key}`}
            label={label}
            unit={unit}
            hint={hint}
            value={target.settings[key]}
            min={TARGET_LIMITS[key].min}
            max={TARGET_LIMITS[key].max}
            disabled={running}
            onCommit={(value) => void saveTargetSettings({ ...target.settings, [key]: value })}
          />
        ))}
      </div>

      <div className="flex flex-col gap-1">
        {/* The public's gauge laid on its side, in the same colours: green in the target,
            then yellow, orange and red as the level leaves it. */}
        <div
          className="relative h-5 w-full overflow-hidden rounded-sm bg-black/40"
          data-testid="target-gauge"
          data-inside={gauge.inside}
        >
          <div
            className="absolute inset-0 opacity-25"
            style={{ background: heatGradient(gauge.low, gauge.high, 'to right') }}
          />
          {gauge.level !== null && (
            <div
              className="absolute inset-y-0 left-0"
              data-testid="target-gauge-fill"
              style={{ width: `${gauge.level * 100}%`, background: heatColour(gauge.heat) }}
            />
          )}
          <div
            className={cn(
              'absolute inset-y-0 border-x-2',
              gauge.inside ? 'border-white' : 'border-white/70'
            )}
            style={{ left: `${gauge.low * 100}%`, width: `${(gauge.high - gauge.low) * 100}%` }}
          />
        </div>
        <div className="flex justify-between text-xs tabular-nums text-text-muted">
          <span>
            Level{' '}
            <span className="font-semibold text-text" data-testid="target-level">
              {points === null ? '--' : points}
            </span>
          </span>
          <span data-testid="target-band">
            Target {band.low} to {band.high}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2">
        {running ? (
          <Button
            type="button"
            variant="destructive"
            onClick={stopTargetRun}
            data-testid="target-stop"
          >
            <Square />
            Stop
          </Button>
        ) : (
          <Button
            type="button"
            disabled={!meterRunning}
            title={meterRunning ? undefined : 'The level meter is not running'}
            onClick={startTargetRun}
            data-testid="target-start"
          >
            <Circle />
            Start
          </Button>
        )}
        <Button type="button" size="sm" variant="secondary" onClick={handleOpenDisplay}>
          <Monitor />
          Show on screen
        </Button>
        {running && (
          <span className="text-xs tabular-nums text-text-muted" data-testid="target-status">
            {statusText(target)}
          </span>
        )}
      </div>

      {target.phase === 'result' && target.result && (
        <div
          className="flex items-center justify-between gap-2 rounded-md bg-white/5 px-2 py-1.5"
          data-testid="target-result"
          data-passed={target.result.passed}
        >
          <p className="tabular-nums">
            <span
              className={cn(
                'font-semibold',
                target.result.passed ? 'text-quaternary' : 'text-destructive'
              )}
            >
              {target.result.passed ? 'Passed' : 'Missed'}
            </span>
            <span className="text-text-muted">
              {' '}
              · {target.result.percent} % of the recording in the target (needs{' '}
              {target.result.passPercent} %)
            </span>
          </p>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={stopTargetRun}
            aria-label="Clear the result"
          >
            <X />
            Clear
          </Button>
        </div>
      )}

      {target.notice && (
        <p
          className="flex items-start justify-between gap-2 rounded-md bg-white/5 px-2 py-1.5 text-xs"
          data-testid="target-notice"
        >
          {noticeText(target.notice)}
          <button type="button" className="text-text-muted hover:text-text" onClick={dismissNotice}>
            OK
          </button>
        </p>
      )}
    </div>
  )
}
