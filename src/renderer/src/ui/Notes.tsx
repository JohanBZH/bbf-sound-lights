import { useAppStore } from '../store/appStore'
import { trackName } from '../lib/trackName'
import { flushQueueNotes } from '../lib/flushQueueNotes'

export default function Notes(): React.JSX.Element {
  const lastFocusedChannel = useAppStore((state) => state.lastFocusedChannel)
  const queue1 = useAppStore((state) => state.queue1)
  const queue2 = useAppStore((state) => state.queue2)
  const setTrackNote = useAppStore((state) => state.setTrackNote)

  const queue = lastFocusedChannel === 1 ? queue1 : lastFocusedChannel === 2 ? queue2 : null
  const focusIndex = queue?.focusIndex ?? null
  const track = queue && focusIndex !== null ? queue.tracks[focusIndex] : null

  return (
    <div
      className="notes flex h-full w-full flex-col gap-2 rounded-lg border border-white/10 bg-background-soft p-3"
      data-testid="notes-panel"
    >
      <span className="text-sm font-semibold text-text">
        Notes
        {track && (
          <span className="ml-2 text-xs font-normal text-text-muted">
            {trackName(track.filePath)}
          </span>
        )}
      </span>
      <textarea
        aria-label="Track notes"
        disabled={!track}
        placeholder={track ? 'Add a note for this track…' : 'Focus a playlist track to add a note'}
        value={track?.note ?? ''}
        onChange={(event) => {
          if (lastFocusedChannel !== null && focusIndex !== null) {
            setTrackNote(lastFocusedChannel, focusIndex, event.target.value)
          }
        }}
        onBlur={() => {
          if (lastFocusedChannel !== null) {
            void flushQueueNotes(lastFocusedChannel)
          }
        }}
        className="min-h-0 flex-1 resize-none rounded-md border border-white/15 bg-transparent p-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-50"
      />
    </div>
  )
}
