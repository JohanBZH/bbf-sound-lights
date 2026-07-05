import { useEffect, useState } from 'react'
import { initMidiConnection } from './midi/connection'
import { initAudioEngine } from './audio/audioEngine'
import { initTrackPlayer } from './audio/trackPlayer'
import { initLedScheduler } from './midi/ledScheduler'
import { useAppStore } from './store/appStore'
import PadGrid from './ui/PadGrid'
import SampleLibrary from './ui/SampleLibrary'
import PresetManager from './ui/PresetManager'
import PlaylistLibrary from './ui/PlaylistLibrary'
import PlaylistPanel from './ui/PlaylistPanel'
import PadConfigPanel from './ui/PadConfigPanel'
import ConnectionStatus from './ui/ConnectionStatus'
import ChannelControl from './ui/ChannelControl'
import Crossfader from './ui/Crossfader'
import { assignSampleToPad } from './ui/assignSampleToPad'
import type { PadId } from '../../shared/types/padId'

function App(): React.JSX.Element {
  const mixer = useAppStore((state) => state.mixer)
  const setCrossfader = useAppStore((state) => state.setCrossfader)
  const [selectedPadId, setSelectedPadId] = useState<PadId | null>(null)

  useEffect(() => {
    initAudioEngine()
    initTrackPlayer()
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
    <div className="flex h-full w-full gap-3 overflow-hidden p-3">
      {/* Column 1: connection status, import, presets, playlists -- full height */}
      <div className="flex w-1/4 min-w-64 flex-col gap-3 overflow-hidden">
        <ConnectionStatus />
        <div className="flex-1 overflow-auto">
          <SampleLibrary onFileClick={handleFileClick} />
        </div>
        <div className="flex-2 overflow-auto">
          <PresetManager />
        </div>
        <div className="flex-1 overflow-auto">
          <PlaylistLibrary />
        </div>
      </div>

      {/* Column 2: pad config, decks (alone in their row), then a 2-row/4-col grid:
          PlaylistA (col 1, spans both rows) | ControlA (col 2, row 1) | ControlB (col 3,
          row 1) | PlaylistB (col 4, spans both rows), with the Crossfader beneath the
          controls (col 2-3, row 2) -- row 2 sized to just the crossfader's height so the
          controls above get the rest. */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
        <PadConfigPanel padId={selectedPadId} />

        <div className="flex justify-center gap-3">
          <PadGrid selectedPadId={selectedPadId} onPadClick={handlePadClick} />
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_auto_auto_minmax(0,1fr)] grid-rows-[1fr_auto] gap-3">
          <div className="col-start-1 row-span-2 row-start-1 min-h-0">
            <PlaylistPanel channel={1} />
          </div>
          <div className="col-start-2 row-start-1 min-h-0 w-40">
            <ChannelControl channel={1} />
          </div>
          <div className="col-start-3 row-start-1 min-h-0 w-40">
            <ChannelControl channel={2} />
          </div>
          <div className="col-start-4 row-span-2 row-start-1 min-h-0">
            <PlaylistPanel channel={2} />
          </div>
          <div className="col-span-2 col-start-2 row-start-2">
            <Crossfader value={mixer.crossfader} onChange={setCrossfader} />
          </div>
        </div>
      </div>
    </div>
  )
}

export default App
