import { describe, expect, it } from 'vitest'
import {
  AUDIO_PATH_DRAG_TYPE,
  QUEUE_TRACK_DRAG_TYPE,
  dragKinds,
  readAudioPathDrag,
  readQueueTrackDrag
} from './trackDrag'
import { FakeDataTransfer, asDataTransfer, queueRowDrag } from '../test/fakeDataTransfer'

describe('what a queue row publishes when dragged', () => {
  it('reads back the deck and the track that were written', () => {
    const drag = queueRowDrag(2, 'abc', '/music/kick.wav')

    expect(readQueueTrackDrag(asDataTransfer(drag))).toEqual({ channel: 2, trackId: 'abc' })
  })

  it('carries the file path as well, for a target that only wants a file', () => {
    const drag = queueRowDrag(1, 'abc', '/music/kick.wav')

    expect(readAudioPathDrag(asDataTransfer(drag))).toBe('/music/kick.wav')
  })

  // Plain text is what any text selection carries: a path published as text could not be told
  // from a dragged sentence.
  it('uses types of its own and leaves plain text alone', () => {
    const drag = queueRowDrag(1, 'abc', '/music/kick.wav')

    expect(drag.getData('text/plain')).toBe('')
    expect(drag.types).toContain(QUEUE_TRACK_DRAG_TYPE)
    expect(drag.types).toContain(AUDIO_PATH_DRAG_TYPE)
  })

  it('allows both a move and a copy, for the target to choose', () => {
    expect(queueRowDrag(1, 'abc', '/music/kick.wav').effectAllowed).toBe('copyMove')
  })
})

describe('readQueueTrackDrag', () => {
  it('is null for a drag that is not a queue row', () => {
    expect(readQueueTrackDrag(asDataTransfer(new FakeDataTransfer()))).toBeNull()
    expect(
      readQueueTrackDrag(
        asDataTransfer(new FakeDataTransfer({ data: { 'text/plain': '/music/kick.wav' } }))
      )
    ).toBeNull()
  })

  // The data comes back from the browser as a string: whatever it is, reading it must not throw
  // inside a drop handler.
  it('is null for data that is not what a queue row writes', () => {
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
      const drag = new FakeDataTransfer({ data: { [QUEUE_TRACK_DRAG_TYPE]: raw } })
      expect(readQueueTrackDrag(asDataTransfer(drag)), raw).toBeNull()
    }
  })
})

describe('readAudioPathDrag', () => {
  it('is null when the drag carries no audio path, even if it carries text', () => {
    expect(readAudioPathDrag(asDataTransfer(new FakeDataTransfer()))).toBeNull()
    expect(
      readAudioPathDrag(
        asDataTransfer(new FakeDataTransfer({ data: { 'text/plain': '/music/kick.wav' } }))
      )
    ).toBeNull()
  })
})

// While a drag hovers, a target sees the names of the types and nothing else. Everything it
// decides before the drop has to come from those names.
describe('dragKinds', () => {
  it('tells which deck a hovering queue row comes from, without reading any value', () => {
    for (const channel of [1, 2] as const) {
      const drag = queueRowDrag(channel, 'abc', '/music/kick.wav')
      // What a browser does during dragover: the values are withheld.
      drag.getData = () => ''

      expect(dragKinds(asDataTransfer(drag))).toEqual({
        osFiles: false,
        audioPath: true,
        queueTrackFrom: channel
      })
    }
  })

  it('recognises files dragged in from the operating system', () => {
    const drag = new FakeDataTransfer({ files: [{ name: 'kick.wav' } as File] })

    expect(dragKinds(asDataTransfer(drag))).toEqual({
      osFiles: true,
      audioPath: false,
      queueTrackFrom: null
    })
  })

  it('recognises nothing in a drag of plain text', () => {
    const drag = new FakeDataTransfer({ data: { 'text/plain': 'play after the speech' } })

    expect(dragKinds(asDataTransfer(drag))).toEqual({
      osFiles: false,
      audioPath: false,
      queueTrackFrom: null
    })
  })
})
