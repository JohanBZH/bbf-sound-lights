import { describe, expect, it } from 'vitest'
import { buildPresetFromState } from './buildPresetFromState'
import { ALL_PAD_IDS } from '../../../shared/types/padId'
import type { PadState, MixerState } from '../store/appStore'

const mixer: MixerState = {
  channel1: { volume: 0.8, eqHigh: 0.6, eqMid: 0.5, eqLow: 0.4 },
  channel2: { volume: 0.9, eqHigh: 0.5, eqMid: 0.5, eqLow: 0.5 },
  crossfader: 0.3
}

const pads: Record<string, PadState> = Object.fromEntries(
  ALL_PAD_IDS.map((padId) => [
    padId,
    {
      pressed: true,
      filePath: `/music/${padId}.wav`,
      sampleName: padId,
      playbackMode: 'toggle-play-stop',
      gainTrim: 0.7,
      playing: true
    }
  ])
) as Record<string, PadState>

describe('buildPresetFromState', () => {
  it('drops pressed/playing from every pad entry', () => {
    const preset = buildPresetFromState(
      pads as Record<(typeof ALL_PAD_IDS)[number], PadState>,
      mixer
    )

    for (const padId of ALL_PAD_IDS) {
      expect(preset.pads[padId]).toEqual({
        filePath: `/music/${padId}.wav`,
        sampleName: padId,
        playbackMode: 'toggle-play-stop',
        gainTrim: 0.7
      })
      expect(preset.pads[padId]).not.toHaveProperty('pressed')
      expect(preset.pads[padId]).not.toHaveProperty('playing')
    }
  })

  it('copies the mixer state as-is', () => {
    const preset = buildPresetFromState(
      pads as Record<(typeof ALL_PAD_IDS)[number], PadState>,
      mixer
    )

    expect(preset.mixer).toEqual(mixer)
  })
})
