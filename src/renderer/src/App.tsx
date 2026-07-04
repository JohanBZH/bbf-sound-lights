import { useEffect, useState } from 'react'
import { initMidiConnection } from './midi/connection'
import { initAudioEngine } from './audio/audioEngine'
import { initLedScheduler } from './midi/ledScheduler'
import { useAppStore } from './store/appStore'
import PadGrid from './ui/PadGrid'
import SampleLibrary from './ui/SampleLibrary'
import PresetManager from './ui/PresetManager'
import PadConfigPanel from './ui/PadConfigPanel'
import Fader from './ui/Fader'
import EQKnob from './ui/EQKnob'
import Crossfader from './ui/Crossfader'
import { assignSampleToPad } from './ui/assignSampleToPad'
import type { PadId } from '../../shared/types/padId'
import type { EqBand } from '../../shared/types/midiEvents'

const EQ_BANDS: EqBand[] = ['high', 'mid', 'low']

const eqBandKey = (band: EqBand): 'eqHigh' | 'eqMid' | 'eqLow' =>
  band === 'high' ? 'eqHigh' : band === 'mid' ? 'eqMid' : 'eqLow'

function App(): React.JSX.Element {
  const midiConnection = useAppStore((state) => state.midiConnection)
  const mixer = useAppStore((state) => state.mixer)
  const setChannelVolume = useAppStore((state) => state.setChannelVolume)
  const setEq = useAppStore((state) => state.setEq)
  const setCrossfader = useAppStore((state) => state.setCrossfader)
  const [selectedPadId, setSelectedPadId] = useState<PadId | null>(null)

  useEffect(() => {
    initAudioEngine()
    initLedScheduler()
    initMidiConnection()
  }, [])

  const handlePadClick = (padId: PadId): void => {
    setSelectedPadId((current) => (current === padId ? null : padId))
  }

  const handleFileClick = (filePath: string): void => {
    if (!selectedPadId) {
      return
    }
    void assignSampleToPad(selectedPadId, filePath)
    setSelectedPadId(null)
  }

  return (
    <>
      <p className="midi-status" data-testid="midi-status">
        {midiConnection.status === 'connected'
          ? `Connected: ${midiConnection.deviceName}`
          : 'Not Connected'}
      </p>
      <SampleLibrary onFileClick={handleFileClick} />
      <PresetManager />
      <PadConfigPanel padId={selectedPadId} />
      <div className="flex items-start gap-4">
        <div className="flex items-start gap-2">
          <Fader
            channel={1}
            value={mixer.channel1.volume}
            onChange={(value) => setChannelVolume(1, value)}
          />
          <div className="flex flex-col gap-2">
            {EQ_BANDS.map((band) => (
              <EQKnob
                key={band}
                channel={1}
                band={band}
                value={mixer.channel1[eqBandKey(band)]}
                onChange={(value) => setEq(1, band, value)}
              />
            ))}
          </div>
        </div>
        <PadGrid selectedPadId={selectedPadId} onPadClick={handlePadClick} />
        <div className="flex items-start gap-2">
          <div className="flex flex-col gap-2">
            {EQ_BANDS.map((band) => (
              <EQKnob
                key={band}
                channel={2}
                band={band}
                value={mixer.channel2[eqBandKey(band)]}
                onChange={(value) => setEq(2, band, value)}
              />
            ))}
          </div>
          <Fader
            channel={2}
            value={mixer.channel2.volume}
            onChange={(value) => setChannelVolume(2, value)}
          />
        </div>
      </div>
      <Crossfader value={mixer.crossfader} onChange={setCrossfader} />
    </>
  )
}

export default App
