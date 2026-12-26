import { useEffect, useRef, useState } from 'react'
import {
  ArrowDownAZ,
  ArrowDownZA,
  ChevronRight,
  CircleAlert,
  FolderOpen,
  ListRestart,
  ListX,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Save,
  SkipBack,
  SkipForward,
  Trash2
} from 'lucide-react'
import {
  nextQueueSortOrder,
  queueHasUnsavedChanges,
  queueOrderDiffersFromSaved,
  queueTracksDifferFromSaved,
  useAppStore,
  type PlaylistQueueState,
  type QueueSortOrder
} from '../store/appStore'
import { seek } from '../audio/trackPlayer'
import { saveQueueAsPlaylist } from '../playlist/playlistController'
import { reportError } from '../lib/reportError'
import { readQueueTrackDrag, writeQueueTrackDrag } from '../lib/trackDrag'
import { Button } from '../components/ui/button'
import { cn } from '../lib/utils'
import { deckAccent } from '../lib/deckAccent'
import { trackName } from '../lib/trackName'
import { formatDuration } from '../lib/formatDuration'
import SaveNameDialog from './SaveNameDialog'
import ConfirmDialog from './ConfirmDialog'
import MicToggleButton from './MicToggleButton'
import type { Channel } from '../../../shared/types/midiEvents'
import panelBg from '../assets/panel-bg.jpg'

interface PlaylistPanelProps {
  channel: Channel
}

// The playback position changes several times a second while a track plays. These two small
// components are the only ones that read it, so a tick re-renders a slider and a label
// instead of the whole panel and its track table.
function usePlayingTrackTiming(channel: Channel): { position: number; duration?: number } {
  const position = useAppStore((state) => {
    const queue = channel === 1 ? state.queue1 : state.queue2
    const track = queue.playingIndex !== null ? queue.tracks[queue.playingIndex] : undefined
    return track ? (state.trackPositions[track.filePath] ?? 0) : 0
  })
  const duration = useAppStore((state) => {
    const queue = channel === 1 ? state.queue1 : state.queue2
    const track = queue.playingIndex !== null ? queue.tracks[queue.playingIndex] : undefined
    return track ? state.trackDurations[track.filePath] : undefined
  })
  return { position, duration }
}

function SeekBar({ channel, enabled }: { channel: Channel; enabled: boolean }): React.JSX.Element {
  const { position, duration } = usePlayingTrackTiming(channel)
  return (
    <input
      type="range"
      aria-label="Seek"
      min={0}
      max={duration ?? 0}
      step={0.1}
      value={position}
      disabled={!enabled}
      onChange={(event) => seek(channel, Number(event.target.value))}
      className="w-full accent-secondary"
    />
  )
}

function PositionLabel({
  channel,
  enabled
}: {
  channel: Channel
  enabled: boolean
}): React.JSX.Element {
  const { position, duration } = usePlayingTrackTiming(channel)
  return (
    <span className="ml-1 min-w-22 text-xs tabular-nums text-text-muted">
      {enabled ? `${formatDuration(position)} / ${formatDuration(duration)}` : '--:-- / --:--'}
    </span>
  )
}

/** Tooltip of the bound playlist's name: what is saved by itself and what is waiting for Save. */
function describeBinding(queue: PlaylistQueueState): string {
  const waiting: string[] = []
  if (queueTracksDifferFromSaved(queue)) {
    waiting.push('Tracks were added or removed since the last save.')
  }
  if (queueOrderDiffersFromSaved(queue)) {
    waiting.push('The tracks are not in the saved order.')
  }
  if (waiting.length === 0) {
    return 'Notes are saved to this playlist automatically. Everything else is saved when you click Save.'
  }
  waiting.push('Click Save to write the queue as it is. Notes are saved automatically.')
  return waiting.join(' ')
}

// The sort button shows what its next click does. Which of the three that is comes from the
// order the queue is in (see nextQueueSortOrder), so the button holds no state of its own.
const SORT_BUTTON: Record<QueueSortOrder, { label: string; Icon: typeof ArrowDownAZ }> = {
  asc: { label: 'Sort by name ascending', Icon: ArrowDownAZ },
  desc: { label: 'Sort by name descending', Icon: ArrowDownZA },
  saved: { label: 'Back to the saved order', Icon: ListRestart }
}

export default function PlaylistPanel({ channel }: PlaylistPanelProps): React.JSX.Element {
  const queue = useAppStore((state) => (channel === 1 ? state.queue1 : state.queue2))
  const trackDurations = useAppStore((state) => state.trackDurations)
  const trackErrors = useAppStore((state) => state.trackErrors)
  const setQueueFocus = useAppStore((state) => state.setQueueFocus)
  const moveQueueFocus = useAppStore((state) => state.moveQueueFocus)
  const togglePlayStop = useAppStore((state) => state.togglePlayStop)
  const removeQueueTrack = useAppStore((state) => state.removeQueueTrack)
  const reorderQueueTrack = useAppStore((state) => state.reorderQueueTrack)
  const sortQueueTracks = useAppStore((state) => state.sortQueueTracks)
  const addQueueTrack = useAppStore((state) => state.addQueueTrack)
  const loadQueueTracks = useAppStore((state) => state.loadQueueTracks)
  const playQueueTrackAt = useAppStore((state) => state.playQueueTrackAt)
  const skipQueueTrack = useAppStore((state) => state.skipQueueTrack)
  const cycleRepeatMode = useAppStore((state) => state.cycleRepeatMode)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false)
  const [overwriteName, setOverwriteName] = useState<string | null>(null)
  const rowRefs = useRef<(HTMLTableRowElement | null)[]>([])

  // Keeps actual DOM focus following the store's focusIndex, whichever action moved it
  // (click, arrow keys, double-click/Enter launch, skip buttons) -- so the next arrow-key
  // press or spacebar always lands on the right row, not just after a plain click.
  useEffect(() => {
    if (queue.focusIndex !== null) {
      rowRefs.current[queue.focusIndex]?.focus()
    }
  }, [queue.focusIndex])

  const handleAddTrack = async (): Promise<void> => {
    try {
      const filePaths = await window.api.showOpenAudioFileDialog()
      for (const filePath of filePaths) {
        addQueueTrack(channel, filePath)
      }
    } catch (error) {
      reportError('Could not open the file dialog', error)
    }
  }

  // skipQueueTrack always clamps (never wraps), regardless of repeat mode -- repeat only
  // affects what happens automatically when a track ends naturally (queueTrackEnded), not a
  // manual Next/Previous click. So these buttons simply disable at the real ends of the list.
  const referenceIndex = queue.playingIndex ?? queue.focusIndex
  const hasPrevious = referenceIndex !== null && referenceIndex > 0
  const hasNext = referenceIndex !== null && referenceIndex < queue.tracks.length - 1

  // Mirrors queueTrackEnded's own "what plays after this" logic, so the "up next" marker in
  // the list always points at the track that will actually start when the current one ends.
  const nextUpIndex = (): number | null => {
    if (queue.playingIndex === null) return null
    const raw = queue.playingIndex + 1
    if (raw < queue.tracks.length) return raw
    if (queue.repeatMode === 'queue' && queue.tracks.length > 0) return 0
    return null
  }
  const upNextIndex = nextUpIndex()

  const totalSeconds = queue.tracks.reduce(
    (sum, track) => sum + (trackDurations[track.filePath] ?? 0),
    0
  )

  const handleClear = (): void => {
    if (queue.tracks.length === 0) return
    setClearConfirmOpen(true)
  }

  const REPEAT_LABEL: Record<'off' | 'queue' | 'track', string> = {
    off: 'Repeat off',
    queue: 'Repeat queue',
    track: 'Repeat track'
  }

  const playingTrack = queue.playingIndex !== null ? queue.tracks[queue.playingIndex] : undefined
  const boundName = queue.loadedPlaylistName
  // Whether the deck holds something its saved playlist does not: tracks added, removed, moved
  // or sorted. All of it is written by the Save button only.
  const hasUnsavedChanges = queueHasUnsavedChanges(queue)
  const nextSort = nextQueueSortOrder(queue)
  const sortButton = SORT_BUTTON[nextSort]

  const handleDrop = (event: React.DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    // Unlike a single pad (one sample), a queue accepts a whole batch dropped at once --
    // that's the main point of OS drag-and-drop here (build a queue, then save it as a
    // playlist).
    if (event.dataTransfer.files.length > 0) {
      for (const file of event.dataTransfer.files) {
        const filePath = window.api.getPathForFile(file)
        if (filePath) {
          addQueueTrack(channel, filePath)
        }
      }
      return
    }

    // Also accept an in-app drag that carries a file path as 'text/plain', the same convention
    // as dropping onto a Pad.
    const filePath = event.dataTransfer.getData('text/plain')
    if (filePath) {
      addQueueTrack(channel, filePath)
    }
  }

  // Keeping the name the queue is bound to replaces that playlist; any other name creates a
  // new one, and asks first if that name is already used by another playlist. A failed save
  // is reported by the controller and leaves the dialog open, so the name is not lost.
  const handleSave = async (name: string, overwrite = false): Promise<void> => {
    const outcome = await saveQueueAsPlaylist(channel, name, overwrite)
    if (outcome === 'name-taken') {
      setOverwriteName(name)
    } else if (outcome === 'saved') {
      setDialogOpen(false)
    }
  }

  const describeSave = (name: string): string | null => {
    if (name === '') return null
    if (name === boundName) return `Replaces the saved playlist "${name}" with this queue.`
    return boundName === null
      ? `Saves this queue as the playlist "${name}".`
      : `Creates the playlist "${name}". "${boundName}" stays as it is.`
  }

  const {
    textClass: accentTextClass,
    outlineClass: accentOutlineClass,
    buttonClass: accentButtonClass
  } = deckAccent(channel)

  return (
    <div
      className="playlist-panel relative h-full w-full overflow-hidden rounded-lg border border-white/10 bg-background-soft text-text"
      data-testid="queue-drop-zone"
      onDragOver={(event) => event.preventDefault()}
      onDrop={handleDrop}
    >
      {/* Decorative only -- very low opacity so it never competes with the track list's
          readability, sits behind all real content via z-10 on the wrapper below. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-[0.06]"
        style={{ backgroundImage: `url(${panelBg})` }}
      />
      <div className="relative z-10 flex h-full w-full flex-col gap-2 p-3">
        <div className="flex items-center justify-between">
          <span className={cn('min-w-0 text-sm font-semibold', accentTextClass)}>
            Playlist {channel === 1 ? 'A' : 'B'}
            <span className="ml-2 text-xs font-normal text-text-muted">
              {queue.tracks.length} tracks · {formatDuration(totalSeconds)}
            </span>
            {/* Which saved playlist the notes are written to, if any -- and whether the deck
                has something only the Save button writes: tracks added, removed, moved or
                sorted. */}
            {boundName !== null && (
              <span
                className="block truncate text-xs font-normal text-text-muted"
                data-testid="queue-bound-playlist"
                title={describeBinding(queue)}
              >
                {boundName}
                {hasUnsavedChanges && <span className="text-quaternary"> · unsaved changes</span>}
              </span>
            )}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className={accentOutlineClass}
              aria-label="Add track"
              onClick={() => void handleAddTrack()}
            >
              <FolderOpen />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className={accentOutlineClass}
              aria-label={sortButton.label}
              title={sortButton.label}
              disabled={queue.tracks.length < 2}
              onClick={() => sortQueueTracks(channel, nextSort)}
            >
              <sortButton.Icon />
            </Button>
            <Button
              type="button"
              size="sm"
              className={accentButtonClass}
              onClick={() => setDialogOpen(true)}
            >
              <Save />
              Save
            </Button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full text-left text-sm">
            <tbody>
              {queue.tracks.map((track, index) => {
                const isFocused = queue.focusIndex === index
                const isPlaying = queue.playingIndex === index
                const isUpNext = !isPlaying && index === upNextIndex
                const error = trackErrors[track.filePath]
                return (
                  <tr
                    key={track.id}
                    ref={(el) => {
                      rowRefs.current[index] = el
                    }}
                    data-testid={`queue-track-row-${index}`}
                    data-focused={isFocused}
                    data-playing={isPlaying}
                    tabIndex={0}
                    draggable
                    onClick={() => setQueueFocus(channel, index)}
                    onDoubleClick={() => playQueueTrackAt(channel, index)}
                    onFocus={() => setQueueFocus(channel, index)}
                    onDragStart={(event) => {
                      writeQueueTrackDrag(event.dataTransfer, { channel, trackId: track.id })
                    }}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault()
                      const drag = readQueueTrackDrag(event.dataTransfer)
                      // Only a row of this same deck is a reorder. Anything else (OS files, a
                      // file path as text, a row of the other deck) is not stopped here, so it
                      // bubbles up to the container's own handleDrop.
                      if (drag === null || drag.channel !== channel) return
                      event.stopPropagation()
                      const fromIndex = queue.tracks.findIndex((item) => item.id === drag.trackId)
                      if (fromIndex !== -1) reorderQueueTrack(channel, fromIndex, index)
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Delete' || event.key === 'Backspace') {
                        removeQueueTrack(channel, index)
                      } else if (event.key === ' ') {
                        event.preventDefault()
                        togglePlayStop(channel)
                      } else if (event.key === 'Enter') {
                        playQueueTrackAt(channel, index)
                      } else if (event.key === 'ArrowUp') {
                        event.preventDefault()
                        moveQueueFocus(channel, -1)
                      } else if (event.key === 'ArrowDown') {
                        event.preventDefault()
                        moveQueueFocus(channel, 1)
                      }
                    }}
                    className={cn(
                      'cursor-pointer rounded-md hover:bg-white/10',
                      isFocused && 'ring-1 ring-primary/50',
                      isPlaying && 'bg-secondary/20 text-secondary'
                    )}
                  >
                    <td className="px-2 py-1.5">
                      {isUpNext && (
                        <ChevronRight
                          className={cn('mr-1 inline size-3.5', accentTextClass)}
                          data-testid={`queue-track-row-${index}-up-next`}
                        />
                      )}
                      {error !== undefined && (
                        <span
                          title={error}
                          aria-label={error}
                          data-testid={`queue-track-row-${index}-error`}
                        >
                          <CircleAlert className="mr-1 inline size-3.5 text-quaternary" />
                        </span>
                      )}
                      <span className={cn(error !== undefined && 'text-text-muted line-through')}>
                        {trackName(track.filePath)}
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-text-muted">
                      {formatDuration(trackDurations[track.filePath])}
                    </td>
                    <td className="w-4 px-2 py-1.5 text-text-muted">
                      <button
                        type="button"
                        aria-label={`Remove ${trackName(track.filePath)}`}
                        data-testid={`queue-track-row-${index}-remove`}
                        onClick={(event) => {
                          event.stopPropagation()
                          removeQueueTrack(channel, index)
                        }}
                        className="hover:text-text"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        <SeekBar channel={channel} enabled={playingTrack !== undefined} />
        <div className="flex items-center justify-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className={cn(queue.repeatMode !== 'off' && accentTextClass)}
            aria-label={REPEAT_LABEL[queue.repeatMode]}
            onClick={() => cycleRepeatMode(channel)}
          >
            {queue.repeatMode === 'track' ? <Repeat1 /> : <Repeat />}
          </Button>
          <Button
            type="button"
            size="icon"
            className={accentButtonClass}
            aria-label="Previous track"
            disabled={!hasPrevious}
            onClick={() => skipQueueTrack(channel, -1)}
          >
            <SkipBack />
          </Button>
          <Button
            type="button"
            size="icon"
            className={accentButtonClass}
            aria-label={queue.playing ? 'Stop' : 'Play'}
            disabled={queue.focusIndex === null}
            onClick={() => togglePlayStop(channel)}
          >
            {queue.playing ? <Pause /> : <Play />}
          </Button>
          <Button
            type="button"
            size="icon"
            className={accentButtonClass}
            aria-label="Next track"
            disabled={!hasNext}
            onClick={() => skipQueueTrack(channel, 1)}
          >
            <SkipForward />
          </Button>
          {channel === 2 && <MicToggleButton />}
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Clear playlist"
            disabled={queue.tracks.length === 0}
            onClick={handleClear}
          >
            <ListX />
          </Button>
          <PositionLabel channel={channel} enabled={playingTrack !== undefined} />
        </div>

        <SaveNameDialog
          open={dialogOpen}
          title="Save playlist"
          initialName={boundName ?? ''}
          describe={describeSave}
          onSave={(name) => void handleSave(name)}
          onCancel={() => setDialogOpen(false)}
        />
        <ConfirmDialog
          open={clearConfirmOpen}
          onOpenChange={setClearConfirmOpen}
          title={`Clear all ${queue.tracks.length} tracks from Playlist ${channel === 1 ? 'A' : 'B'}?`}
          confirmLabel="Clear"
          destructive
          onConfirm={() => {
            loadQueueTracks(channel, [])
            setClearConfirmOpen(false)
          }}
        />
        <ConfirmDialog
          open={overwriteName !== null}
          onOpenChange={(open) => !open && setOverwriteName(null)}
          title={`A playlist named "${overwriteName}" already exists. Overwrite it?`}
          confirmLabel="Overwrite"
          destructive
          onConfirm={() => {
            if (overwriteName) void handleSave(overwriteName, true)
            setOverwriteName(null)
          }}
        />
      </div>
    </div>
  )
}
