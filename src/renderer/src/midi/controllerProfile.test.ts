import { describe, expect, it } from 'vitest'
import { parseMidiMessage } from './controllerProfile'
import { ALL_PAD_IDS } from '../../../shared/types/padId'
import type { PadId } from '../../../shared/types/padId'

const NOTE_TO_PAD_ID: [number, PadId][] = [
  [0x5, 'sampler-1'],
  [0x6, 'sampler-2'],
  [0x7, 'sampler-3'],
  [0x8, 'sampler-4'],
  [0x9, 'deck1-loop-in'],
  [0xa, 'deck1-reloop-exit'],
  [0xb, 'deck1-loop-out'],
  [0xc, 'deck1-loop-halve'],
  [0xd, 'deck1-hotcue-1-activate'],
  [0xe, 'deck1-hotcue-2-activate'],
  [0xf, 'deck1-hotcue-1-clear'],
  [0x10, 'deck1-hotcue-2-clear'],
  [0x23, 'deck2-loop-in'],
  [0x24, 'deck2-reloop-exit'],
  [0x25, 'deck2-loop-out'],
  [0x26, 'deck2-loop-halve'],
  [0x27, 'deck2-hotcue-1-activate'],
  [0x28, 'deck2-hotcue-2-activate'],
  [0x29, 'deck2-hotcue-1-clear'],
  [0x2a, 'deck2-hotcue-2-clear']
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

  it('covers exactly the 20 pads in ALL_PAD_IDS with no duplicates or gaps', () => {
    expect(NOTE_TO_PAD_ID.length).toBe(20)
    expect(ALL_PAD_IDS.length).toBe(20)
    const mappedIds = new Set(NOTE_TO_PAD_ID.map(([, id]) => id))
    expect(mappedIds.size).toBe(20)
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

describe('parseMidiMessage - unrecognized message types', () => {
  it('returns null for pitch bend or other message types', () => {
    expect(parseMidiMessage(new Uint8Array([0xe0, 0x0, 0x40]))).toBeNull()
  })
})
