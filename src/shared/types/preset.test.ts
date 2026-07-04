import { describe, expect, it } from 'vitest'
import type { Preset } from './preset'
import { ALL_PAD_IDS } from './padId'

const samplePreset: Preset = {
  pads: Object.fromEntries(
    ALL_PAD_IDS.map((padId) => [
      padId,
      { filePath: null, sampleName: null, playbackMode: 'toggle-play-stop', gainTrim: 1 }
    ])
  ) as Preset['pads'],
  mixer: {
    channel1: { volume: 1, eqHigh: 0.5, eqMid: 0.5, eqLow: 0.5 },
    channel2: { volume: 1, eqHigh: 0.5, eqMid: 0.5, eqLow: 0.5 },
    crossfader: 0.5
  }
}

describe('Preset', () => {
  it('covers all 32 PadIds with a full pad entry', () => {
    expect(Object.keys(samplePreset.pads).length).toBe(ALL_PAD_IDS.length)
    for (const padId of ALL_PAD_IDS) {
      expect(samplePreset.pads[padId]).toEqual({
        filePath: null,
        sampleName: null,
        playbackMode: 'toggle-play-stop',
        gainTrim: 1
      })
    }
  })

  it('covers the full mixer shape', () => {
    expect(samplePreset.mixer.channel1).toEqual({ volume: 1, eqHigh: 0.5, eqMid: 0.5, eqLow: 0.5 })
    expect(samplePreset.mixer.channel2).toEqual({ volume: 1, eqHigh: 0.5, eqMid: 0.5, eqLow: 0.5 })
    expect(samplePreset.mixer.crossfader).toBe(0.5)
  })
})
