import { useState } from 'react'
import { Settings } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { saveSoundcheckSettings } from '../soundcheck/soundcheckController'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover'
import { cn } from '../lib/utils'
import type { InputDeviceKind, MeterStatus } from '../../../shared/types/soundcheck'

const DEVICE_LABEL: Record<InputDeviceKind, string> = { usb: 'USB', internal: 'Internal' }

function statusLine(status: MeterStatus | null): string {
  if (!status) return 'Meter starting…'
  if (status.state === 'unavailable') return `Meter unavailable: ${status.error ?? 'unknown error'}`
  const name = status.activeDevice?.name ?? '?'
  if (status.fallback) {
    return `${DEVICE_LABEL[status.preferred]} not found, measuring with ${name}`
  }
  return `Measuring with ${name}`
}

// FR26: gear button in the top row. Device choice applies immediately (choosing USB again also
// re-detects it after a fallback); the scale applies on "Apply" so half-typed values never
// reach the meter readout.
export default function SoundcheckSettingsButton(): React.JSX.Element {
  const settings = useAppStore((state) => state.soundcheck.settings)
  const status = useAppStore((state) => state.soundcheck.status)
  const takeRecording = useAppStore((state) => state.soundcheck.takeRecording)
  const [bottom, setBottom] = useState('')
  const [top, setTop] = useState('')

  const bottomValue = Number(bottom)
  const topValue = Number(top)
  const scaleValid =
    bottom.trim() !== '' &&
    top.trim() !== '' &&
    Number.isFinite(bottomValue) &&
    Number.isFinite(topValue) &&
    topValue > bottomValue

  return (
    <Popover
      onOpenChange={(open) => {
        // Re-seed the drafts from the saved values each time the popover opens.
        if (open && settings) {
          setBottom(String(settings.scale.bottomDbfs))
          setTop(String(settings.scale.topDbfs))
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label="Soundcheck settings"
          title={takeRecording ? 'Settings are locked while a take records' : 'Soundcheck settings'}
          disabled={!settings || takeRecording}
        >
          <Settings />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex flex-col gap-3 text-sm">
        <div className="flex flex-col gap-1.5">
          <span className="font-semibold">Input device</span>
          <div className="flex gap-1" role="group" aria-label="Input device">
            {(['usb', 'internal'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                aria-pressed={settings?.device === kind}
                onClick={() =>
                  settings && void saveSoundcheckSettings({ ...settings, device: kind })
                }
                className={cn(
                  'flex-1 rounded-md px-2 py-1.5 font-medium transition-colors',
                  settings?.device === kind
                    ? 'bg-secondary text-white'
                    : 'bg-white/10 text-text-muted hover:bg-white/15'
                )}
              >
                {DEVICE_LABEL[kind]}
              </button>
            ))}
          </div>
          <span
            className={cn('text-xs', status?.fallback ? 'text-quaternary' : 'text-text-muted')}
            data-testid="soundcheck-device-status"
          >
            {statusLine(status)}
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="font-semibold">Score scale (dBFS)</span>
          <div className="flex items-center gap-2">
            <label className="flex flex-1 flex-col gap-1 text-xs text-text-muted">
              0 at
              <Input
                type="number"
                step="1"
                aria-label="Score 0 at dBFS"
                value={bottom}
                onChange={(event) => setBottom(event.target.value)}
              />
            </label>
            <label className="flex flex-1 flex-col gap-1 text-xs text-text-muted">
              100 at
              <Input
                type="number"
                step="1"
                aria-label="Score 100 at dBFS"
                value={top}
                onChange={(event) => setTop(event.target.value)}
              />
            </label>
          </div>
          <span className="text-xs text-text-muted">
            A vote keeps the scale it was created with once a take is recorded.
          </span>
          <Button
            type="button"
            size="sm"
            disabled={!settings || !scaleValid}
            onClick={() =>
              settings &&
              void saveSoundcheckSettings({
                ...settings,
                scale: { bottomDbfs: bottomValue, topDbfs: topValue }
              })
            }
          >
            Apply scale
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
