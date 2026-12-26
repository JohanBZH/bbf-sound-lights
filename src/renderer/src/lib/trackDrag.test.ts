import { describe, expect, it } from 'vitest'
import { QUEUE_TRACK_DRAG_TYPE, readQueueTrackDrag, writeQueueTrackDrag } from './trackDrag'

// The part of DataTransfer these functions use: data kept per type, '' for a type not set.
function fakeDataTransfer(initial: Record<string, string> = {}): DataTransfer {
  const data = new Map(Object.entries(initial))
  return {
    setData: (type: string, value: string) => void data.set(type, value),
    getData: (type: string) => data.get(type) ?? ''
  } as unknown as DataTransfer
}

describe('queue track drag payload', () => {
  it('reads back the deck and the track that were written', () => {
    const dataTransfer = fakeDataTransfer()

    writeQueueTrackDrag(dataTransfer, { channel: 2, trackId: 'abc' })

    expect(readQueueTrackDrag(dataTransfer)).toEqual({ channel: 2, trackId: 'abc' })
  })

  it('is written under its own type, leaving plain text to other uses', () => {
    const dataTransfer = fakeDataTransfer()

    writeQueueTrackDrag(dataTransfer, { channel: 1, trackId: 'abc' })

    expect(dataTransfer.getData(QUEUE_TRACK_DRAG_TYPE)).not.toBe('')
    expect(dataTransfer.getData('text/plain')).toBe('')
  })

  it('is null for a drag that is not a queue row', () => {
    expect(readQueueTrackDrag(fakeDataTransfer())).toBeNull()
    expect(readQueueTrackDrag(fakeDataTransfer({ 'text/plain': '/music/kick.wav' }))).toBeNull()
  })

  // The data comes back from the browser as a string: whatever it is, reading it must not throw
  // inside a drop handler.
  it('is null for data that is not what a queue row writes', () => {
    const withData = (raw: string): DataTransfer =>
      fakeDataTransfer({ [QUEUE_TRACK_DRAG_TYPE]: raw })

    for (const raw of [
      'not json',
      '0',
      'null',
      '[]',
      '{}',
      '{"channel":3,"trackId":"abc"}',
      '{"channel":"1","trackId":"abc"}',
      '{"channel":1,"trackId":""}',
      '{"channel":1,"trackId":7}',
      '{"channel":1}'
    ]) {
      expect(readQueueTrackDrag(withData(raw)), raw).toBeNull()
    }
  })
})
