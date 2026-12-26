import type { Channel } from '../../../shared/types/midiEvents'

// What a queue row carries while it is dragged: which deck it comes from and which track it
// is. Identity, not position. An index only means something inside the list it was read from:
// when a row carried nothing but its index, dropping it on the other deck moved whatever
// track that deck had at the same index.
//
// The data travels in the drag's DataTransfer under a type of our own, so a drop target can
// tell this drag from the others it accepts (files from the OS, a file path as plain text).
export const QUEUE_TRACK_DRAG_TYPE = 'application/x-bbf-queue-track'

export interface QueueTrackDrag {
  channel: Channel
  trackId: string
}

export function writeQueueTrackDrag(dataTransfer: DataTransfer, drag: QueueTrackDrag): void {
  dataTransfer.setData(QUEUE_TRACK_DRAG_TYPE, JSON.stringify(drag))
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
