import { useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  FolderOpen,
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
import { useAppStore } from '../store/appStore'
import { seek } from '../audio/trackPlayer'
import { Button } from '../components/ui/button'
import { cn } from '../lib/utils'
import { deckAccent } from '../lib/deckAccent'
import { trackName } from '../lib/trackName'
import SaveNameDialog from './SaveNameDialog'
import ConfirmDialog from './ConfirmDialog'
import type { Channel } from '../../../shared/types/midiEvents'
import type { Playlist } from '../../../shared/types/playlist'
import panelBg from '../assets/panel-bg.jpg'

interface PlaylistPanelProps {
  channel: Channel
}

function formatDuration(seconds: number | undefined): string {
  if (seconds === undefined) {
    return '--:--'
  }
  const minutes = Math.floor(seconds / 60)
  const remaining = Math.floor(seconds % 60)
  return `${minutes}:${remaining.toString().padStart(2, '0')}`
}

export default function PlaylistPanel({ channel }: PlaylistPanelProps): React.JSX.Element {
  const queue = useAppStore((state) => (channel === 1 ? state.queue1 : state.queue2))
  const trackDurations = useAppStore((state) => state.trackDurations)
  const trackPositions = useAppStore((state) => state.trackPositions)
  const setQueueFocus = useAppStore((state) => state.setQueueFocus)
  const moveQueueFocus = useAppStore((state) => state.moveQueueFocus)
  const togglePlayStop = useAppStore((state) => state.togglePlayStop)
  const removeQueueTrack = useAppStore((state) => state.removeQueueTrack)
  const addQueueTrack = useAppStore((state) => state.addQueueTrack)
  const sortQueueTracksByName = useAppStore((state) => state.sortQueueTracksByName)
  const loadQueueTracks = useAppStore((state) => state.loadQueueTracks)
  const playQueueTrackAt = useAppStore((state) => state.playQueueTrackAt)
  const skipQueueTrack = useAppStore((state) => state.skipQueueTrack)
  const reorderQueueTrack = useAppStore((state) => state.reorderQueueTrack)
  const cycleRepeatMode = useAppStore((state) => state.cycleRepeatMode)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false)
  const [overwriteName, setOverwriteName] = useState<string | null>(null)
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc')
  const rowRefs = useRef<(HTMLTableRowElement | null)[]>([])

  // Keeps actual DOM focus following the store's focusIndex, whichever action moved it
  // (click, arrow keys, double-click/Enter launch, skip buttons) -- so the next arrow-key
  // press or spacebar always lands on the right row, not just after a plain click.
  useEffect(() => {
    if (queue.focusIndex !== null) {
      rowRefs.current[queue.focusIndex]?.focus()
    }
  }, [queue.focusIndex])

  const handleSort = (): void => {
    sortQueueTracksByName(channel, sortDirection)
    setSortDirection((direction) => (direction === 'asc' ? 'desc' : 'asc'))
  }

  const handleAddTrack = async (): Promise<void> => {
    const filePaths = await window.api.showOpenAudioFileDialog()
    for (const filePath of filePaths) {
      addQueueTrack(channel, filePath)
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
  const duration = playingTrack ? trackDurations[playingTrack.filePath] : undefined
  const position = playingTrack ? (trackPositions[playingTrack.filePath] ?? 0) : 0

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

    // Also accept an in-app drag (e.g. a row dragged from SampleLibrary's imported-files
    // list), which uses the same 'text/plain' file-path convention as dropping onto a Pad.
    const filePath = event.dataTransfer.getData('text/plain')
    if (filePath) {
      addQueueTrack(channel, filePath)
    }
  }

  const writeAndClose = async (name: string): Promise<void> => {
    const playlist: Playlist = { tracks: queue.tracks }
    await window.api.writePlaylist(name, playlist)
    useAppStore.getState().refreshPlaylistLibrary()
    setDialogOpen(false)
  }

  const handleSave = async (name: string): Promise<void> => {
    const existingNames = await window.api.listPlaylists()
    if (existingNames.includes(name)) {
      setOverwriteName(name)
      return
    }
    await writeAndClose(name)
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
          <span className={cn('text-sm font-semibold', accentTextClass)}>
            Playlist {channel === 1 ? 'A' : 'B'}
            <span className="ml-2 text-xs font-normal text-text-muted">
              {queue.tracks.length} tracks · {formatDuration(totalSeconds)}
            </span>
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
              aria-label={
                sortDirection === 'asc' ? 'Sort by name ascending' : 'Sort by name descending'
              }
              onClick={handleSort}
            >
              {sortDirection === 'asc' ? <ArrowDown /> : <ArrowUp />}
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
                return (
                  <tr
                    key={`${track.filePath}-${index}`}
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
                      event.dataTransfer.setData('application/x-queue-track-index', String(index))
                    }}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault()
                      const raw = event.dataTransfer.getData('application/x-queue-track-index')
                      // Empty string means this wasn't a reorder drag -- don't stop propagation,
                      // so it bubbles up to the container's own handleDrop (OS files / an
                      // in-app text/plain drag from elsewhere, e.g. SampleLibrary).
                      if (raw === '') return
                      event.stopPropagation()
                      reorderQueueTrack(channel, Number(raw), index)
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
                      {trackName(track.filePath)}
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

        <input
          type="range"
          aria-label="Seek"
          min={0}
          max={duration ?? 0}
          step={0.1}
          value={position}
          disabled={!playingTrack}
          onChange={(event) => seek(channel, Number(event.target.value))}
          className="w-full accent-secondary"
        />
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
          <span className="ml-1 min-w-22 text-xs tabular-nums text-text-muted">
            {playingTrack
              ? `${formatDuration(position)} / ${formatDuration(duration)}`
              : '--:-- / --:--'}
          </span>
        </div>

        <SaveNameDialog
          open={dialogOpen}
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
            if (overwriteName) void writeAndClose(overwriteName)
            setOverwriteName(null)
          }}
        />
      </div>
    </div>
  )
}
