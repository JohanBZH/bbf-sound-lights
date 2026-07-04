import type { PadId } from '../../../shared/types/padId'
import type { Preset } from '../../../shared/types/preset'
import type { PadState, MixerState } from '../store/appStore'

export function buildPresetFromState(pads: Record<PadId, PadState>, mixer: MixerState): Preset {
  return {
    pads: Object.fromEntries(
      (Object.entries(pads) as [PadId, PadState][]).map(([padId, pad]) => [
        padId,
        {
          filePath: pad.filePath,
          sampleName: pad.sampleName,
          playbackMode: pad.playbackMode,
          gainTrim: pad.gainTrim
        }
      ])
    ) as Preset['pads'],
    mixer
  }
}
