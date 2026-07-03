import { useEffect } from 'react'
import { initMidiConnection } from './midi/connection'
import { useAppStore } from './store/appStore'
import PadGrid from './ui/PadGrid'

function App(): React.JSX.Element {
  const midiConnection = useAppStore((state) => state.midiConnection)

  useEffect(() => {
    initMidiConnection()
  }, [])

  return (
    <>
      <p className="midi-status" data-testid="midi-status">
        {midiConnection.status === 'connected'
          ? `Connected: ${midiConnection.deviceName}`
          : 'Not Connected'}
      </p>
      <PadGrid />
    </>
  )
}

export default App
