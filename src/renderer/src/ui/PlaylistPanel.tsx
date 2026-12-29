import { useEffect, useRef, useState } from 'react'
import {
  ArrowDownAZ,
  ArrowDownZA,
  ChevronRight,
  CircleAlert,
  Eraser,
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
import {
  clearPlayedMarks,
  saveQueueAsPlaylist,
  setTrackPlayed
} from '../playlist/playlistController'
import { reportError } from '../lib/reportError'
import {
  dragKinds,
  readQueueTrackDrag,
  writeQueueTrackDrag,
  type QueueTrackDrag
} from '../lib/trackDrag'
import { indexAfterMove, insertionIndex } from '../lib/dropPosition'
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

// What a deck shows while something it would accept is dragged over it: a ring around the
// panel, and a line in the gap where the drop would land (see lib/dropPosition.ts). Written
// out per deck because Tailwind only generates classes it finds spelled in full. The line is
// an inset shadow on the row's cells: unlike a border it takes no room, so the rows do not
// shift under the pointer while it is drawn.
const DROP_FEEDBACK: Record<Channel, { panel: string; lineAbove: string; lineBelow: string }> = {
  1: {
    panel: 'ring-2 ring-inset ring-primary/70',
    lineAbove: '[&>td]:shadow-[inset_0_2px_0_0_var(--color-primary)]',
    lineBelow: '[&>td]:shadow-[inset_0_-2px_0_0_var(--color-primary)]'
  },
  2: {
    panel: 'ring-2 ring-inset ring-tertiary/70',
    lineAbove: '[&>td]:shadow-[inset_0_2px_0_0_var(--color-tertiary)]',
    lineBelow: '[&>td]:shadow-[inset_0_-2px_0_0_var(--color-tertiary)]'
  }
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
  const copyQueueTrack = useAppStore((state) => state.copyQueueTrack)
  const loadQueueTracks = useAppStore((state) => state.loadQueueTracks)
  const playQueueTrackAt = useAppStore((state) => state.playQueueTrackAt)
  const skipQueueTrack = useAppStore((state) => state.skipQueueTrack)
  const cycleRepeatMode = useAppStore((state) => state.cycleRepeatMode)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false)
  // Playlist A carries the show: each track has a box, ticked by hand once it has been
  // played, so that the list says where the evening stands. Playlist B has none.
  const showPlayed = channel === 1
  const playedCount = queue.tracks.filter((track) => track.played === true).length
  const [clearPlayedConfirmOpen, setClearPlayedConfirmOpen] = useState(false)
  const [overwriteName, setOverwriteName] = useState<string | null>(null)
  // The gap a hovering drag would drop into (an index, `tracks.length` being the end), or
  // null while nothing acceptable is over this deck.
  const [dropAt, setDropAt] = useState<number | null>(null)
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

  // --- Drag and drop ---------------------------------------------------------------------------
  //
  // This deck accepts two kinds of drag: files from the operating system (added at the end)
  // and queue rows (see lib/trackDrag.ts). A row of this same deck is moved; a row of the
  // other deck is copied, so the other deck keeps its track. A drag is accepted by calling
  // preventDefault() on dragover. Anything else is left alone, which is what makes the
  // browser show the "not allowed" cursor and never deliver the drop.

  const acceptDrag = (event: React.DragEvent, insertAt: number): boolean => {
    const kinds = dragKinds(event.dataTransfer)
    if (!kinds.osFiles && kinds.queueTrackFrom === null) return false
    event.preventDefault()
    event.dataTransfer.dropEffect = kinds.queueTrackFrom === channel ? 'move' : 'copy'
    // dragover fires many times a second for as long as the pointer is there.
    setDropAt((current) => (current === insertAt ? current : insertAt))
    return true
  }

  const dropQueueTrack = (drag: QueueTrackDrag, insertAt: number): void => {
    if (drag.channel !== channel) {
      copyQueueTrack(drag.channel, drag.trackId, channel, insertAt)
      return
    }
    const fromIndex = queue.tracks.findIndex((track) => track.id === drag.trackId)
    if (fromIndex !== -1) reorderQueueTrack(channel, fromIndex, indexAfterMove(fromIndex, insertAt))
  }

  // Over the panel but not over a row (or with files, which a row does not place): the end.
  const handleDragOver = (event: React.DragEvent<HTMLDivElement>): void => {
    acceptDrag(event, queue.tracks.length)
  }

  // dragleave also fires each time the pointer goes from the panel onto one of its own
  // children: only leaving the panel altogether ends the hover.
  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>): void => {
    const goingTo = event.relatedTarget
    if (goingTo instanceof Node && event.currentTarget.contains(goingTo)) return
    setDropAt(null)
  }

  const handleDrop = (event: React.DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    setDropAt(null)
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

    const drag = readQueueTrackDrag(event.dataTransfer)
    if (drag !== null) dropQueueTrack(drag, queue.tracks.length)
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
  const dropFeedback = DROP_FEEDBACK[channel]

  return (
    <div
      className={cn(
        'playlist-panel relative h-full w-full overflow-hidden rounded-lg border border-white/10 bg-background-soft text-text',
        dropAt !== null && dropFeedback.panel
      )}
      data-testid="queue-drop-zone"
      data-drop-target={dropAt !== null}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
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
            {showPlayed && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                className={accentOutlineClass}
                aria-label="Clear all played marks"
                title="Clear all played marks"
                data-testid="queue-clear-played"
                disabled={playedCount === 0}
                onClick={() => setClearPlayedConfirmOpen(true)}
              >
                <Eraser />
              </Button>
            )}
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
                const played = showPlayed && track.played === true
                // The gap above this row, or for the last row also the one after it.
                const dropLine =
                  dropAt === index
                    ? 'above'
                    : dropAt === queue.tracks.length && index === queue.tracks.length - 1
                      ? 'below'
                      : undefined
                return (
                  <tr
                    key={track.id}
                    ref={(el) => {
                      rowRefs.current[index] = el
                    }}
                    data-testid={`queue-track-row-${index}`}
                    data-focused={isFocused}
                    data-playing={isPlaying}
                    data-played={played}
                    data-drop-line={dropLine}
                    tabIndex={0}
                    draggable
                    onClick={() => setQueueFocus(channel, index)}
                    onDoubleClick={() => playQueueTrackAt(channel, index)}
                    onFocus={() => setQueueFocus(channel, index)}
                    onDragStart={(event) => {
                      writeQueueTrackDrag(
                        event.dataTransfer,
                        { channel, trackId: track.id },
                        track.filePath
                      )
                    }}
                    // A row places a dragged track: above it or below it, whichever half the
                    // pointer is in. It does not place files from the OS, which are not
                    // stopped here and so reach the panel's own handlers (added at the end).
                    onDragOver={(event) => {
                      if (dragKinds(event.dataTransfer).queueTrackFrom === null) return
                      const rect = event.currentTarget.getBoundingClientRect()
                      if (acceptDrag(event, insertionIndex(index, event.clientY, rect))) {
                        event.stopPropagation()
                      }
                    }}
                    onDrop={(event) => {
                      const drag = readQueueTrackDrag(event.dataTransfer)
                      if (drag === null) return
                      event.preventDefault()
                      event.stopPropagation()
                      setDropAt(null)
                      const rect = event.currentTarget.getBoundingClientRect()
                      dropQueueTrack(drag, insertionIndex(index, event.clientY, rect))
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
                      isPlaying && 'bg-secondary/20 text-secondary',
                      dropLine === 'above' && dropFeedback.lineAbove,
                      dropLine === 'below' && dropFeedback.lineBelow
                    )}
                  >
                    {showPlayed && (
                      <td className="w-5 py-1.5 pl-2 pr-0">
                        {/* Nothing here may reach the row: a click would move the focus, a
                            double click would start the track, and the space bar, which
                            ticks a box, is also the row's play and stop. */}
                        <input
                          type="checkbox"
                          checked={played}
                          aria-label={`Played: ${trackName(track.filePath)}`}
                          title="Played"
                          data-testid={`queue-track-row-${index}-played`}
                          className="block size-3.5 cursor-pointer accent-primary"
                          onChange={(event) => setTrackPlayed(channel, index, event.target.checked)}
                          onClick={(event) => event.stopPropagation()}
                          onDoubleClick={(event) => event.stopPropagation()}
                          onKeyDown={(event) => event.stopPropagation()}
                          onFocus={(event) => event.stopPropagation()}
                        />
                      </td>
                    )}
                    <td className={cn('px-2 py-1.5', played && 'opacity-40')}>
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
                    <td className={cn('px-2 py-1.5 text-text-muted', played && 'opacity-40')}>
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
          open={clearPlayedConfirmOpen}
          onOpenChange={setClearPlayedConfirmOpen}
          title={
            playedCount === 1
              ? 'Clear the played mark of 1 track?'
              : `Clear the played marks of ${playedCount} tracks?`
          }
          confirmLabel="Clear marks"
          destructive
          onConfirm={() => {
            clearPlayedMarks(channel)
            setClearPlayedConfirmOpen(false)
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
