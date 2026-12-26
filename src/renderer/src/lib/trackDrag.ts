import type { Channel } from '../../../shared/types/midiEvents'

// Dragging a track out of a queue, onto the other deck or onto a pad.
//
// A browser drag is a small protocol between a source and a target that know nothing about
// each other. At dragstart the source writes data into the event's DataTransfer, each piece
// under a type name. While the drag hovers, a target can see the type names only, not the
// values (a browser rule: values are readable at the drop, not before). At the drop it reads
// the values.
//
// So a queue row publishes three things about itself:
//
// - its identity (deck and track id): what a queue needs, to look the track up in the store.
//   Identity, not position. An index only means something inside the list it was read from:
//   when a row carried nothing but its index, dropping it on the other deck moved whatever
//   track that deck had at the same index.
// - its file path: all a pad needs.
// - which deck it comes from, as a type NAME. That is the one fact a target wants before the
//   drop (to show "move" within a deck and "copy" across decks), and names are all it can
//   read at that point.
//
// These are types of our own on purpose. Plain text is what any text selection carries, so a
// target that takes 'text/plain' for a file path takes a dragged sentence for one too.
export const QUEUE_TRACK_DRAG_TYPE = 'application/x-bbf-queue-track'
export const AUDIO_PATH_DRAG_TYPE = 'application/x-bbf-audio-path'
const FROM_DECK_DRAG_TYPE: Record<Channel, string> = {
  1: 'application/x-bbf-from-deck-1',
  2: 'application/x-bbf-from-deck-2'
}
// The name browsers give to files dragged in from the operating system.
const OS_FILES_DRAG_TYPE = 'Files'

export interface QueueTrackDrag {
  channel: Channel
  trackId: string
}

/** Everything a queue row publishes when a drag starts on it. */
export function writeQueueTrackDrag(
  dataTransfer: DataTransfer,
  drag: QueueTrackDrag,
  filePath: string
): void {
  dataTransfer.setData(QUEUE_TRACK_DRAG_TYPE, JSON.stringify(drag))
  dataTransfer.setData(AUDIO_PATH_DRAG_TYPE, filePath)
  dataTransfer.setData(FROM_DECK_DRAG_TYPE[drag.channel], String(drag.channel))
  // Both are possible, the target says which it does: a move inside a deck, a copy elsewhere.
  dataTransfer.effectAllowed = 'copyMove'
}

/** The dragged queue row, or null when the drag is something else or cannot be read. */
export function readQueueTrackDrag(dataTransfer: DataTransfer): QueueTrackDrag | null {
  const raw = dataTransfer.getData(QUEUE_TRACK_DRAG_TYPE)
  if (!raw) return null
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return null
    const { channel, trackId } = value as Record<string, unknown>
    if ((channel !== 1 && channel !== 2) || typeof trackId !== 'string' || trackId === '') {
      return null
    }
    return { channel, trackId }
  } catch {
    return null
  }
}

/** The path of the dragged audio file, or null when the drag carries none. */
export function readAudioPathDrag(dataTransfer: DataTransfer): string | null {
  return dataTransfer.getData(AUDIO_PATH_DRAG_TYPE) || null
}

/** What can be told about a drag while it is still hovering: its types, nothing more. */
export interface DragKinds {
  /** Files dragged in from the operating system. */
  osFiles: boolean
  /** An audio file path of ours (a queue row has one). */
  audioPath: boolean
  /** The deck a dragged queue row comes from, or null when the drag is not a queue row. */
  queueTrackFrom: Channel | null
}

export function dragKinds(dataTransfer: DataTransfer): DragKinds {
  const types = new Set(dataTransfer.types)
  return {
    osFiles: types.has(OS_FILES_DRAG_TYPE),
    audioPath: types.has(AUDIO_PATH_DRAG_TYPE),
    queueTrackFrom: types.has(FROM_DECK_DRAG_TYPE[1])
      ? 1
      : types.has(FROM_DECK_DRAG_TYPE[2])
        ? 2
        : null
  }
}
