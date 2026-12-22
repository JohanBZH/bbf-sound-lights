import { useEffect, useState } from 'react'
import { initMidiConnection } from './midi/connection'
import { initAudioEngine } from './audio/audioEngine'
import { initTrackPlayer } from './audio/trackPlayer'
import { initTrackDurationLoader } from './audio/trackDurationLoader'
import { initLedScheduler } from './midi/ledScheduler'
import { useAppStore } from './store/appStore'
import PadGrid from './ui/PadGrid'
import PresetManager from './ui/PresetManager'
import Notes from './ui/Notes'
import { flushQueueNotes } from './lib/flushQueueNotes'
import PlaylistLibrary from './ui/PlaylistLibrary'
import PlaylistPanel from './ui/PlaylistPanel'
import ConnectionStatus from './ui/ConnectionStatus'
import SavePresetButton from './ui/SavePresetButton'
import ChannelControl from './ui/ChannelControl'
import Crossfader from './ui/Crossfader'
import { Switch } from './components/ui/switch'

function App(): React.JSX.Element {
  const mixer = useAppStore((state) => state.mixer)
  const setCrossfader = useAppStore((state) => state.setCrossfader)
  const [showSampling, setShowSampling] = useState(true)

  useEffect(() => {
    initAudioEngine()
    initTrackPlayer()
    initTrackDurationLoader()
    initLedScheduler()
    initMidiConnection()
  }, [])

  useEffect(() => {
    // A note's onBlur (in Notes.tsx) already covers "edit a note, then focus something else" --
    // this covers the one gap that leaves: editing a note and closing the app before anything
    // else gets focused. Flushing both decks unconditionally is a cheap no-op when nothing
    // changed (an ad hoc queue with no loadedPlaylistName is skipped inside flushQueueNotes).
    const handleBeforeUnload = (): void => {
      void flushQueueNotes(1)
      void flushQueueNotes(2)
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [])

  return (
    <div className="flex h-full w-full gap-3 overflow-hidden p-3">
      {/* Column 1: connection status + save preset, presets, notes, playlists -- full height */}
      <div className="flex w-1/4 min-w-64 flex-col gap-3 overflow-hidden">
        <div className="flex flex-none items-center justify-between gap-2">
          <ConnectionStatus />
          <SavePresetButton />
          <label className="flex flex-none items-center gap-1.5 text-xs text-muted-foreground">
            {showSampling ? 'Hide' : 'Samples'}
            <Switch checked={showSampling} onCheckedChange={setShowSampling} />
          </label>
        </div>
        <div className="flex-none">
          <PresetManager />
        </div>
        <div className="max-h-[80%] min-h-24 resize-y overflow-auto" style={{ height: '50vh' }}>
          <Notes />
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <PlaylistLibrary />
        </div>
      </div>

      {/* Column 2: decks (each pad now assigns via click-to-browse directly, no more pad
          selection/config panel), then a 2-row/4-col grid: PlaylistA (col 1, spans both rows)
          | ControlA (col 2, row 1) | ControlB (col 3, row 1) | PlaylistB (col 4, spans both
          rows), with the Crossfader beneath the controls (col 2-3, row 2) -- row 2 sized to
          just the crossfader's height so the controls above get the rest. */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
        {showSampling && (
          <div className="flex justify-center gap-3">
            <PadGrid />
          </div>
        )}

        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_auto_auto_minmax(0,1fr)] grid-rows-[1fr_auto] gap-3">
          <div className="col-start-1 row-span-2 row-start-1 min-h-0">
            <PlaylistPanel channel={1} />
          </div>
          <div className="col-start-2 row-start-1 min-h-0 w-20">
            <ChannelControl channel={1} />
          </div>
          <div className="col-start-3 row-start-1 min-h-0 w-20">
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
