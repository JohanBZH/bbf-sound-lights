import { describe, expect, it } from 'vitest'
import { parseMidiMessage, PAD_ID_TO_NOTE } from './controllerProfile'
import { ALL_PAD_IDS } from '../../../shared/types/padId'
import type { PadId } from '../../../shared/types/padId'

const NOTE_TO_PAD_ID: [number, PadId][] = [
  [0x5, 'deck1-sampler-1'],
  [0x6, 'deck1-sampler-2'],
  [0x7, 'deck1-sampler-3'],
  [0x8, 'deck1-sampler-4'],
  [0x9, 'deck1-loop-in'],
  [0xa, 'deck1-reloop-exit'],
  [0xb, 'deck1-loop-out'],
  [0xc, 'deck1-loop-halve'],
  [0xd, 'deck1-hotcue-1-activate'],
  [0xe, 'deck1-hotcue-2-activate'],
  [0xf, 'deck1-hotcue-1-clear'],
  [0x10, 'deck1-hotcue-2-clear'],
  [0x1, 'deck1-effect-1'],
  [0x2, 'deck1-effect-2'],
  [0x3, 'deck1-effect-3'],
  [0x4, 'deck1-effect-4'],
  [0x1f, 'deck2-sampler-1'],
  [0x20, 'deck2-sampler-2'],
  [0x21, 'deck2-sampler-3'],
  [0x22, 'deck2-sampler-4'],
  [0x23, 'deck2-loop-in'],
  [0x24, 'deck2-reloop-exit'],
  [0x25, 'deck2-loop-out'],
  [0x26, 'deck2-loop-halve'],
  [0x27, 'deck2-hotcue-1-activate'],
  [0x28, 'deck2-hotcue-2-activate'],
  [0x29, 'deck2-hotcue-1-clear'],
  [0x2a, 'deck2-hotcue-2-clear'],
  [0x1b, 'deck2-effect-1'],
  [0x1c, 'deck2-effect-2'],
  [0x1d, 'deck2-effect-3'],
  [0x1e, 'deck2-effect-4'],
  [0x11, 'deck1-extra-1'],
  [0x12, 'deck1-extra-2'],
  [0x17, 'deck1-extra-3'],
  [0x2b, 'deck2-extra-1'],
  [0x2c, 'deck2-extra-2'],
  [0x31, 'deck2-extra-3']
]

describe('parseMidiMessage - pad notes', () => {
  it.each(NOTE_TO_PAD_ID)('note-on 0x%s resolves to padPressed for %s', (note, padId) => {
    const event = parseMidiMessage(new Uint8Array([0x90, note, 0x7f]))
    expect(event).toEqual({ type: 'padPressed', padId })
  })

  it.each(NOTE_TO_PAD_ID)('note-off 0x%s resolves to padReleased for %s', (note, padId) => {
    const event = parseMidiMessage(new Uint8Array([0x80, note, 0x00]))
    expect(event).toEqual({ type: 'padReleased', padId })
  })

  it.each(NOTE_TO_PAD_ID)(
    'note-on 0x%s with velocity 0 resolves to padReleased for %s',
    (note, padId) => {
      const event = parseMidiMessage(new Uint8Array([0x90, note, 0x00]))
      expect(event).toEqual({ type: 'padReleased', padId })
    }
  )

  it('covers exactly the pads in ALL_PAD_IDS with no duplicates or gaps', () => {
    expect(NOTE_TO_PAD_ID.length).toBe(ALL_PAD_IDS.length)
    const mappedIds = new Set(NOTE_TO_PAD_ID.map(([, id]) => id))
    expect(mappedIds.size).toBe(ALL_PAD_IDS.length)
    for (const id of ALL_PAD_IDS) {
      expect(mappedIds.has(id)).toBe(true)
    }
  })

  it('returns null for an unrecognized note', () => {
    expect(parseMidiMessage(new Uint8Array([0x90, 0x50, 0x7f]))).toBeNull()
    expect(parseMidiMessage(new Uint8Array([0x80, 0x50, 0x00]))).toBeNull()
  })
})

describe('parseMidiMessage - mixer CCs', () => {
  it('CC 0x36 (channel 1 volume) normalizes 0-127 to 0-1', () => {
    expect(parseMidiMessage(new Uint8Array([0xb0, 0x36, 127]))).toEqual({
      type: 'channelVolumeChanged',
      channel: 1,
      value: 1
    })
    expect(parseMidiMessage(new Uint8Array([0xb0, 0x36, 0]))).toEqual({
      type: 'channelVolumeChanged',
      channel: 1,
      value: 0
    })
  })

  it('CC 0x3b (channel 2 volume)', () => {
    expect(parseMidiMessage(new Uint8Array([0xb0, 0x3b, 127]))).toEqual({
      type: 'channelVolumeChanged',
      channel: 2,
      value: 1
    })
  })

  it.each([
    [0x37, 1, 'high'],
    [0x38, 1, 'mid'],
    [0x39, 1, 'low'],
    [0x3c, 2, 'high'],
    [0x3d, 2, 'mid'],
    [0x3e, 2, 'low']
  ] as const)('CC 0x%s resolves to eqChanged channel %i band %s', (cc, channel, band) => {
    const event = parseMidiMessage(new Uint8Array([0xb0, cc, 127]))
    expect(event).toEqual({ type: 'eqChanged', channel, band, value: 1 })
  })

  it('CC 0x3a resolves to crossfaderChanged', () => {
    expect(parseMidiMessage(new Uint8Array([0xb0, 0x3a, 64]))).toEqual({
      type: 'crossfaderChanged',
      value: 64 / 127
    })
  })

  it('returns null for an unrecognized CC', () => {
    expect(parseMidiMessage(new Uint8Array([0xb0, 0x1, 64]))).toBeNull()
  })
})

describe('parseMidiMessage - deck mode wheels', () => {
  it.each([
    [0x34, 1],
    [0x35, 2]
  ] as const)(
    'CC 0x%s value 0x7f resolves to deckModeWheelTurned deck %i direction 1',
    (cc, deck) => {
      expect(parseMidiMessage(new Uint8Array([0xb0, cc, 0x7f]))).toEqual({
        type: 'deckModeWheelTurned',
        deck,
        direction: 1
      })
    }
  )

  it.each([
    [0x34, 1],
    [0x35, 2]
  ] as const)(
    'CC 0x%s value 0x1 resolves to deckModeWheelTurned deck %i direction -1',
    (cc, deck) => {
      expect(parseMidiMessage(new Uint8Array([0xb0, cc, 0x1]))).toEqual({
        type: 'deckModeWheelTurned',
        deck,
        direction: -1
      })
    }
  )

  it.each([0x34, 0x35])('CC 0x%s with an unexpected value is ignored, not guessed at', (cc) => {
    expect(parseMidiMessage(new Uint8Array([0xb0, cc, 0x40]))).toBeNull()
  })
})

describe('parseMidiMessage - transport buttons', () => {
  it.each([
    [0x16, 1],
    [0x30, 2]
  ] as const)('note-on 0x%s resolves to playStopPressed for channel %i', (note, channel) => {
    expect(parseMidiMessage(new Uint8Array([0x90, note, 0x7f]))).toEqual({
      type: 'playStopPressed',
      channel
    })
  })

  it.each([0x16, 0x30])(
    'note-on 0x%s with velocity 0 (release) is ignored, not re-toggled',
    (note) => {
      expect(parseMidiMessage(new Uint8Array([0x90, note, 0x00]))).toBeNull()
    }
  )

  it.each([
    [0x13, 1, -1],
    [0x14, 1, 1],
    [0x2d, 2, -1],
    [0x2e, 2, 1]
  ] as const)(
    'note-on 0x%s resolves to queueFocusMoved for channel %i delta %i',
    (note, channel, delta) => {
      expect(parseMidiMessage(new Uint8Array([0x90, note, 0x7f]))).toEqual({
        type: 'queueFocusMoved',
        channel,
        delta
      })
    }
  )

  it.each([0x13, 0x14, 0x2d, 0x2e])(
    'note-on 0x%s with velocity 0 (release) is ignored, not re-triggered',
    (note) => {
      expect(parseMidiMessage(new Uint8Array([0x90, note, 0x00]))).toBeNull()
    }
  )

  it.each([
    [0x15, 1],
    [0x2f, 2]
  ] as const)('note-on 0x%s resolves to queueFocusFirstPressed for channel %i', (note, channel) => {
    expect(parseMidiMessage(new Uint8Array([0x90, note, 0x7f]))).toEqual({
      type: 'queueFocusFirstPressed',
      channel
    })
  })

  it.each([0x15, 0x2f])(
    'note-on 0x%s with velocity 0 (release) is ignored, not re-triggered',
    (note) => {
      expect(parseMidiMessage(new Uint8Array([0x90, note, 0x00]))).toBeNull()
    }
  )

  it('note-on 0x35 (Vinyl) resolves to deckModeCyclePressed for deck 1', () => {
    expect(parseMidiMessage(new Uint8Array([0x90, 0x35, 0x7f]))).toEqual({
      type: 'deckModeCyclePressed',
      deck: 1
    })
  })

  it('note-on 0x35 with velocity 0 (release) is ignored, not re-triggered', () => {
    expect(parseMidiMessage(new Uint8Array([0x90, 0x35, 0x00]))).toBeNull()
  })
})

describe('parseMidiMessage - unrecognized message types', () => {
  it('returns null for pitch bend or other message types', () => {
    expect(parseMidiMessage(new Uint8Array([0xe0, 0x0, 0x40]))).toBeNull()
  })
})

describe('PAD_ID_TO_NOTE', () => {
  it('has exactly one entry per PadId', () => {
    expect(Object.keys(PAD_ID_TO_NOTE).length).toBe(ALL_PAD_IDS.length)
  })

  it('is the exact reverse of NOTE_TO_PAD_ID for every pad', () => {
    for (const [note, padId] of NOTE_TO_PAD_ID) {
      expect(PAD_ID_TO_NOTE[padId]).toBe(note)
    }
  })
})
