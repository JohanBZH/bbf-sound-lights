import { useEffect, useState } from 'react'
import { initMidiConnection } from './midi/connection'
import { initAudioEngine } from './audio/audioEngine'
import { initLedScheduler } from './midi/ledScheduler'
import { useAppStore } from './store/appStore'
import PadGrid from './ui/PadGrid'
import SampleLibrary from './ui/SampleLibrary'
import PadConfigPanel from './ui/PadConfigPanel'
import Fader from './ui/Fader'
import { assignSampleToPad } from './ui/assignSampleToPad'
import type { PadId } from '../../shared/types/padId'

function App(): React.JSX.Element {
  const midiConnection = useAppStore((state) => state.midiConnection)
  const channel1Volume = useAppStore((state) => state.mixer.channel1.volume)
  const channel2Volume = useAppStore((state) => state.mixer.channel2.volume)
  const setChannelVolume = useAppStore((state) => state.setChannelVolume)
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
      <PadConfigPanel padId={selectedPadId} />
      <div className="flex items-start gap-4">
        <Fader
          channel={1}
          value={channel1Volume}
          onChange={(value) => setChannelVolume(1, value)}
        />
        <PadGrid selectedPadId={selectedPadId} onPadClick={handlePadClick} />
        <Fader
          channel={2}
          value={channel2Volume}
          onChange={(value) => setChannelVolume(2, value)}
        />
      </div>
    </>
  )
}

export default App
