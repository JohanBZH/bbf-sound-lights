import { describe, expect, it } from 'vitest'
import { DEFAULT_MIXER, DEFAULT_PAD_ENTRY, normalizePreset } from './presetFormat'
import { ALL_PAD_IDS } from './types/padId'

describe('normalizePreset', () => {
  it('returns every known pad and a full mixer from an empty object', () => {
    const preset = normalizePreset({})

    expect(Object.keys(preset.pads).sort()).toEqual([...ALL_PAD_IDS].sort())
    expect(preset.pads['deck1-loop-in']).toEqual(DEFAULT_PAD_ENTRY)
    expect(preset.mixer).toEqual(DEFAULT_MIXER)
  })

  // Regression: a preset saved before the three "extra" pads per deck existed had 32 pads.
  // Loading it threw on the first missing id and the whole preset was unusable.
  it('fills pads missing from an older file with defaults and keeps the others', () => {
    const preset = normalizePreset({
      pads: {
        'deck1-loop-in': {
          filePath: '/s/thunder.wav',
          sampleName: 'Thunder',
          playbackMode: 'loop',
          gainTrim: 0.4
        }
      },
      mixer: DEFAULT_MIXER
    })

    expect(preset.pads['deck1-loop-in']).toEqual({
      filePath: '/s/thunder.wav',
      sampleName: 'Thunder',
      playbackMode: 'loop',
      gainTrim: 0.4
    })
    expect(preset.pads['deck1-extra-3']).toEqual(DEFAULT_PAD_ENTRY)
  })

  it('drops pad ids this version does not know', () => {
    const preset = normalizePreset({ pads: { 'deck9-laser-1': { filePath: '/x.wav' } } })
    expect(Object.keys(preset.pads)).not.toContain('deck9-laser-1')
  })

  it('repairs individual fields instead of rejecting the pad', () => {
    const preset = normalizePreset({
      pads: {
        'deck1-loop-in': {
          filePath: '/s/a.wav',
          sampleName: 7,
          playbackMode: 'sideways',
          gainTrim: 9
        },
        'deck1-loop-out': { filePath: null, sampleName: 'orphan name', gainTrim: 'loud' },
        'deck2-loop-in': 'not an object'
      }
    })

    expect(preset.pads['deck1-loop-in']).toEqual({
      filePath: '/s/a.wav',
      sampleName: null,
      playbackMode: 'toggle-play-stop',
      gainTrim: 1
    })
    expect(preset.pads['deck1-loop-out']).toEqual(DEFAULT_PAD_ENTRY)
    expect(preset.pads['deck2-loop-in']).toEqual(DEFAULT_PAD_ENTRY)
  })

  // Regression: a preset without a mixer block put `undefined` into the store, and every
  // component reading state.mixer.x then threw while rendering.
  it('always returns a complete mixer, clamping values to 0..1', () => {
    expect(normalizePreset({ pads: {} }).mixer).toEqual(DEFAULT_MIXER)
    expect(
      normalizePreset({
        mixer: { channel1: { volume: 0.2, eqHigh: -3 }, channel2: null, crossfader: 4 }
      }).mixer
    ).toEqual({
      channel1: { volume: 0.2, eqHigh: 0, eqMid: 0.5, eqLow: 0.5 },
      channel2: DEFAULT_MIXER.channel2,
      crossfader: 1
    })
  })

  it('throws when the content is not an object at all', () => {
    expect(() => normalizePreset(null)).toThrow()
    expect(() => normalizePreset('preset')).toThrow()
    expect(() => normalizePreset([])).toThrow()
  })
})
