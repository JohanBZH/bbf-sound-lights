import { useAppStore } from '../store/appStore'
import Fader from './Fader'
import EQKnob from './EQKnob'
import type { Channel, EqBand } from '../../../shared/types/midiEvents'

interface ChannelControlProps {
  channel: Channel
}

const EQ_BANDS: EqBand[] = ['high', 'mid', 'low']

const eqBandKey = (band: EqBand): 'eqHigh' | 'eqMid' | 'eqLow' =>
  band === 'high' ? 'eqHigh' : band === 'mid' ? 'eqMid' : 'eqLow'

export default function ChannelControl({ channel }: ChannelControlProps): React.JSX.Element {
  const channelMixer = useAppStore((state) =>
    channel === 1 ? state.mixer.channel1 : state.mixer.channel2
  )
  const setEq = useAppStore((state) => state.setEq)
  const setChannelVolume = useAppStore((state) => state.setChannelVolume)

  return (
    <div className="channel-control flex h-full w-full flex-col items-center gap-2 rounded-lg border border-white/10 bg-background-soft p-2">
      <div className="flex flex-1 flex-col items-center justify-center gap-0.5">
        {EQ_BANDS.map((band) => (
          <EQKnob
            key={band}
            channel={channel}
            band={band}
            value={channelMixer[eqBandKey(band)]}
            onChange={(value) => setEq(channel, band, value)}
          />
        ))}
      </div>
      <div className="flex h-1/2 w-full flex-col items-center justify-center">
        <Fader
          channel={channel}
          value={channelMixer.volume}
          onChange={(value) => setChannelVolume(channel, value)}
        />
      </div>
    </div>
  )
}
