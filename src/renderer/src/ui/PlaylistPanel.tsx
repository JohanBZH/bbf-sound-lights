import { useState } from 'react'
import { ArrowDown, ArrowUp, Pause, Play, Save, Trash2 } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { seek } from '../audio/trackPlayer'
import { Button } from '../components/ui/button'
import { cn } from '../lib/utils'
import { trackName } from '../lib/trackName'
import SaveNameDialog from './SaveNameDialog'
import type { Channel } from '../../../shared/types/midiEvents'
import type { Playlist } from '../../../shared/types/playlist'
import playlistBg from '../assets/playlist-bg.jpg'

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
  const togglePlayStop = useAppStore((state) => state.togglePlayStop)
  const removeQueueTrack = useAppStore((state) => state.removeQueueTrack)
  const addQueueTrack = useAppStore((state) => state.addQueueTrack)
  const sortQueueTracksByName = useAppStore((state) => state.sortQueueTracksByName)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc')

  const handleSort = (): void => {
    sortQueueTracksByName(channel, sortDirection)
    setSortDirection((direction) => (direction === 'asc' ? 'desc' : 'asc'))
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

  const handleSave = async (name: string): Promise<void> => {
    const existingNames = await window.api.listPlaylists()
    if (existingNames.includes(name)) {
      const confirmed = window.confirm(`A playlist named "${name}" already exists. Overwrite it?`)
      if (!confirmed) {
        return
      }
    }

    const playlist: Playlist = { tracks: queue.tracks }
    await window.api.writePlaylist(name, playlist)
    useAppStore.getState().refreshPlaylistLibrary()
    setDialogOpen(false)
  }

  const accentTextClass = channel === 1 ? 'text-primary' : 'text-tertiary'
  const accentOutlineClass =
    channel === 1 ? 'border-primary/40 text-primary' : 'border-tertiary/40 text-tertiary'
  const accentButtonClass =
    channel === 1 ? 'bg-primary hover:bg-primary/90' : 'bg-tertiary hover:bg-tertiary/90'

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
        style={{ backgroundImage: `url(${playlistBg})` }}
      />
      <div className="relative z-10 flex h-full w-full flex-col gap-2 p-3">
        <div className="flex items-center justify-between">
          <span className={cn('text-sm font-semibold', accentTextClass)}>
            Playlist {channel === 1 ? 'A' : 'B'}
          </span>
          <div className="flex items-center gap-2">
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
                return (
                  <tr
                    key={`${track.filePath}-${index}`}
                    data-testid={`queue-track-row-${index}`}
                    data-focused={isFocused}
                    data-playing={isPlaying}
                    tabIndex={0}
                    onClick={() => setQueueFocus(channel, index)}
                    onKeyDown={(event) => {
                      if (event.key === 'Delete' || event.key === 'Backspace') {
                        removeQueueTrack(channel, index)
                      }
                    }}
                    className={cn(
                      'cursor-pointer rounded-md hover:bg-white/10',
                      isFocused && 'ring-1 ring-primary/50',
                      isPlaying && 'bg-secondary/20 text-secondary'
                    )}
                  >
                    <td className="px-2 py-1.5">{trackName(track.filePath)}</td>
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
        <div className="flex justify-center">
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
        </div>

        <SaveNameDialog
          open={dialogOpen}
          onSave={(name) => void handleSave(name)}
          onCancel={() => setDialogOpen(false)}
        />
      </div>
    </div>
  )
}
