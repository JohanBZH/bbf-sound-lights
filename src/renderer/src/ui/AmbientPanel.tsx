import { useEffect, useState } from 'react'
import { Check, ImagePlus, Monitor, X } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import {
  chooseAmbientFiles,
  openAmbientDisplay,
  removeAmbient,
  selectAmbient,
  setAmbientFit,
  setAmbientText
} from '../soundcheck/ambientController'
import { reportError } from '../lib/reportError'
import { mediaUrlForPath } from '../../../shared/mediaUrl'
import { visualKind } from '../../../shared/visualFormats'
import type { AmbientFit } from '../../../shared/types/ambient'
import { AMBIENT_TEXT_MAX, tidyAmbientText } from '../../../shared/ambient/ambient'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { cn } from '../lib/utils'

const FITS: { fit: AmbientFit; label: string; hint: string }[] = [
  { fit: 'cover', label: 'Fill', hint: 'Fills the screen; what does not fit is cut at the edges' },
  { fit: 'contain', label: 'Whole', hint: 'Shown whole, with black bars on two sides' }
]

const fileName = (filePath: string): string => filePath.split(/[\\/]/).pop() ?? filePath

/** A small view of the file itself: the picture, or the first frame of the video. */
function Thumbnail({ filePath }: { filePath: string }): React.JSX.Element {
  const url = mediaUrlForPath(filePath)
  return visualKind(filePath) === 'video' ? (
    <video src={url} muted preload="metadata" className="size-full object-cover" />
  ) : (
    <img src={url} alt="" draggable={false} className="size-full object-cover" />
  )
}

const TILE =
  'flex w-full flex-col overflow-hidden rounded-md border text-left transition-colors hover:border-white/40'
const selectedTile = (selected: boolean): string =>
  selected ? 'border-primary ring-1 ring-primary' : 'border-white/15'

// Operator view of "Ambiance": the backgrounds the audience screen can rest on. Clicking one
// selects it; "Show on screen" gives the ambiance the audience screen (and opens the window
// if it is closed). The list is saved as it changes, like the target's settings.
export default function AmbientPanel(): React.JSX.Element {
  const settings = useAppStore((state) => state.ambient.settings)
  // Files that are in the list and cannot be read right now (moved, deleted, unplugged).
  const [missing, setMissing] = useState<string[]>([])

  useEffect(() => {
    let cancelled = false
    window.api
      .findMissingFiles(settings.items.map((item) => item.path))
      .then((filePaths) => {
        if (!cancelled) setMissing(filePaths)
      })
      .catch(() => {
        // Not knowing is not an error to show: the screen itself falls back to the stone.
      })
    return () => {
      cancelled = true
    }
  }, [settings.items])

  const run = (action: Promise<void>, context: string): void => {
    void action.catch((error: unknown) => reportError(context, error))
  }

  // The text is on the audience screen: it must not follow the typing, letter by letter and
  // typo by typo. What is typed is a draft, shown to the public only once validated (Enter
  // or the button). `null`: nothing is being typed, the field shows the text in place.
  const shownText = settings.text ?? ''
  const [draft, setDraft] = useState<string | null>(null)
  const typedText = draft ?? shownText
  const textChanged = tidyAmbientText(typedText) !== shownText
  const applyText = (text: string): void => {
    setDraft(null)
    run(setAmbientText(text), 'Could not change the text')
  }

  return (
    <div
      className="flex h-full w-full flex-col gap-3 overflow-auto rounded-lg border border-white/10 bg-background-soft p-3 text-sm"
      data-testid="ambient-panel"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          onClick={() => run(chooseAmbientFiles(), 'Could not add the files')}
          data-testid="ambient-add"
        >
          <ImagePlus />
          Add files
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => run(openAmbientDisplay(), 'Could not open the audience screen')}
          data-testid="ambient-open"
        >
          <Monitor />
          Show on screen
        </Button>
        <div className="ml-auto flex gap-1" role="group" aria-label="Placement">
          {FITS.map(({ fit, label, hint }) => (
            <button
              key={fit}
              type="button"
              title={hint}
              aria-pressed={settings.fit === fit}
              data-testid={`ambient-fit-${fit}`}
              onClick={() => run(setAmbientFit(fit), 'Could not change the placement')}
              className={cn(
                'rounded-md px-2 py-1 text-xs font-medium transition-colors',
                settings.fit === fit ? 'bg-white/15 text-text' : 'text-text-muted hover:bg-white/10'
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          applyText(typedText)
        }}
      >
        <Input
          aria-label="Text on the screen"
          placeholder="Text in the middle of the screen"
          maxLength={AMBIENT_TEXT_MAX}
          value={typedText}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            // Escape gives the draft up. It must not also close the audience screen, which
            // is what Escape does in this window.
            if (event.key === 'Escape' && draft !== null) {
              event.preventDefault()
              setDraft(null)
            }
          }}
          className="h-8"
          data-testid="ambient-text"
        />
        <Button
          type="submit"
          size="icon-sm"
          variant={textChanged ? 'default' : 'outline'}
          disabled={!textChanged}
          aria-label="Put the text on the screen"
          title="Put the text on the screen (Enter)"
          data-testid="ambient-text-apply"
        >
          <Check />
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant="outline"
          disabled={shownText === '' && typedText === ''}
          aria-label="Remove the text"
          title="Remove the text"
          onClick={() => applyText('')}
          data-testid="ambient-text-clear"
        >
          <X />
        </Button>
      </form>

      <ul
        className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2"
        aria-label="Backgrounds"
      >
        <li>
          <button
            type="button"
            aria-pressed={settings.selectedId === null}
            data-testid="ambient-tile-none"
            onClick={() => run(selectAmbient(null), 'Could not select the background')}
            className={cn(TILE, selectedTile(settings.selectedId === null))}
          >
            <span className="aspect-video w-full bg-[#1a1b1e]" />
            <span className="truncate px-1.5 py-1 text-xs">Stone only</span>
          </button>
        </li>
        {settings.items.map((item) => {
          const selected = settings.selectedId === item.id
          const isMissing = missing.includes(item.path)
          const name = fileName(item.path)
          return (
            <li key={item.id} className="relative">
              <button
                type="button"
                aria-pressed={selected}
                title={item.path}
                data-testid={`ambient-tile-${item.id}`}
                data-missing={isMissing}
                onClick={() => run(selectAmbient(item.id), 'Could not select the background')}
                className={cn(TILE, selectedTile(selected))}
              >
                <span className="flex aspect-video w-full items-center justify-center bg-black/40">
                  {isMissing ? (
                    <span className="text-xs text-destructive">File not found</span>
                  ) : (
                    <Thumbnail filePath={item.path} />
                  )}
                </span>
                <span className="w-full truncate px-1.5 py-1 text-xs">{name}</span>
              </button>
              <button
                type="button"
                aria-label={`Remove ${name}`}
                data-testid={`ambient-remove-${item.id}`}
                onClick={() => run(removeAmbient(item.id), 'Could not remove the background')}
                className="absolute right-1 top-1 rounded-sm bg-black/60 p-0.5 text-text-muted hover:text-text"
              >
                <X className="size-3.5" />
              </button>
            </li>
          )
        })}
      </ul>

      <p className="text-xs text-text-muted">
        Pictures (PNG, JPEG, WebP, AVIF), animated GIFs and videos (MP4, WebM). A video loops
        without its sound. Files stay where they are: only their location is remembered.
      </p>
    </div>
  )
}
