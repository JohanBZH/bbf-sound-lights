import { useEffect, useRef, useState } from 'react'
import { initMidiConnection } from './midi/connection'
import { initAudioEngine } from './audio/audioEngine'
import { initTrackPlayer } from './audio/trackPlayer'
import { initTrackDurationLoader } from './audio/trackDurationLoader'
import { initLedScheduler } from './midi/ledScheduler'
import { useAppStore } from './store/appStore'
import PadGrid from './ui/PadGrid'
import PresetManager from './ui/PresetManager'
import NotesVotePanel from './ui/NotesVotePanel'
import LiveLevel from './ui/LiveLevel'
import AudienceScreenButton from './ui/AudienceScreenButton'
import SoundcheckSettingsButton from './ui/SoundcheckSettingsButton'
import FallbackWarning from './ui/FallbackWarning'
import Notices from './ui/Notices'
import { initMicInput } from './audio/micInput'
import { initSoundcheck } from './soundcheck/soundcheckController'
import { initVoteDisplayController } from './soundcheck/voteDisplayController'
import { initTarget } from './soundcheck/targetController'
import { initAmbient } from './soundcheck/ambientController'
import { flushPendingNoteSaves } from './playlist/playlistController'
import { reportError } from './lib/reportError'
import PlaylistLibrary from './ui/PlaylistLibrary'
import PlaylistPanel from './ui/PlaylistPanel'
import ConnectionStatus from './ui/ConnectionStatus'
import ChannelControl from './ui/ChannelControl'
import Crossfader from './ui/Crossfader'
import LightsScreen from './ui/LightsScreen'
import WebVoteScreen from './ui/webVote/WebVoteScreen'
import WebVoteStrip from './ui/webVote/WebVoteStrip'
import { initWebVote } from './webVote/webVoteController'
import ResizablePane from './ui/ResizablePane'
import { cn } from './lib/utils'
import { DEFAULT_LIGHTS_SETTINGS, LIGHTS_HEIGHT_LIMITS } from '../../shared/types/lights'
import { WEB_VOTE_HEIGHT_LIMITS } from '../../shared/types/webVote'

// What sits above the two decks: one thing at a time, or nothing. Chosen in the header, next
// to the other buttons that decide what is on a screen.
type TopScreen = 'pads' | 'vote' | 'lights' | 'off'

const TOP_SCREENS: { id: TopScreen; label: string; title: string }[] = [
  { id: 'pads', label: 'Pads', title: 'The sample pads' },
  { id: 'vote', label: 'Vote', title: 'The secret web vote' },
  { id: 'lights', label: 'Lights', title: 'The lights (WLED)' },
  { id: 'off', label: 'Off', title: 'Nothing: the playlists and the mixer get the full height' }
]

// The operator drags the lights, or the vote, to the height the moment calls for (the limits
// and the starting value of each are with its settings, where the height is saved). On screen
// they also never get so tall that the decks under them lose their transport buttons and
// their equaliser: below about 250 pixels the mixer strips no longer fit and run over the
// crossfader.
const TOP_RESERVED_PX = 320

// Reads the store here, not in App: a controller fader sends a burst of changes, and each one
// would otherwise re-render the whole app.
function ConnectedCrossfader(): React.JSX.Element {
  const crossfader = useAppStore((state) => state.mixer.crossfader)
  const setCrossfader = useAppStore((state) => state.setCrossfader)
  return <Crossfader value={crossfader} onChange={setCrossfader} />
}

function App(): React.JSX.Element {
  const [topScreen, setTopScreen] = useState<TopScreen>('pads')
  // Kept here, not in the pane: the height chosen is still there after a look at the pads.
  const [lightsHeight, setLightsHeight] = useState(DEFAULT_LIGHTS_SETTINGS.height)
  // True once the operator has dragged the lights in this run: from then on the height on
  // screen is the newest one, and a saved height that arrives late must not replace it.
  const lightsHeightTouched = useRef(false)

  useEffect(() => {
    // The height the lights were left at, last time the app ran.
    window.api
      .getLightsSettings()
      .then((settings) => {
        if (!lightsHeightTouched.current) setLightsHeight(settings.height)
      })
      .catch((error: unknown) => reportError('Could not read the lights settings', error))
  }, [])

  const changeLightsHeight = (height: number): void => {
    lightsHeightTouched.current = true
    setLightsHeight(height)
  }

  // Saved when a drag ends, not while it lasts: a drag changes the height at every move of
  // the pointer, and each save is a file written to disk.
  const saveLightsHeight = (height: number): void => {
    window.api
      .setLightsSettings({ height })
      .catch((error: unknown) => reportError('Could not save the height of the lights', error))
  }

  // The vote's height: the saved one comes with the web vote's settings; a drag in this run
  // takes over from it, for the same reason as the lights'.
  const savedVoteHeight = useAppStore((state) => state.webVote.snapshot.settings.height)
  const [draggedVoteHeight, setDraggedVoteHeight] = useState<number | null>(null)
  const voteHeight = draggedVoteHeight ?? savedVoteHeight

  const saveVoteHeight = (height: number): void => {
    window.api
      .setWebVoteHeight(height)
      .catch((error: unknown) => reportError('Could not save the height of the vote', error))
  }

  useEffect(() => {
    initAudioEngine()
    initTrackPlayer()
    initTrackDurationLoader()
    initLedScheduler()
    initMidiConnection()
    initMicInput()
    initVoteDisplayController()
    initSoundcheck().catch((error: unknown) =>
      reportError('Could not start the sound meter', error)
    )
    initTarget().catch((error: unknown) => reportError('Could not start the target', error))
    // Reports its own failure: without the list, the screen still shows the stone.
    void initAmbient()
    // Reports its own failure too. A session kept from the last run signs in by itself.
    void initWebVote()
  }, [])

  useEffect(() => {
    // Escape closes the audience display when the operator window has focus. Radix dialogs
    // call preventDefault() on Escape while open, so they keep priority over this shortcut.
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        window.api
          .closeVoteDisplay()
          .catch((error: unknown) => reportError('Could not close the audience display', error))
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  useEffect(() => {
    // A note is saved shortly after the last keystroke and when its field loses focus (see
    // playlistController). This covers what is left: typing a note and closing the window
    // straight away. The main process holds its exit until the writes this triggers are done
    // (see the will-quit handler in src/main/index.ts).
    const handleBeforeUnload = (): void => {
      void flushPendingNoteSaves()
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [])

  return (
    <div className="flex h-full w-full gap-3 overflow-hidden p-3">
      {/* Column 1: connection status + live level + audience screen + soundcheck settings +
          what sits above the decks; presets (with their save button); notes/vote tabs;
          playlists -- full height */}
      <div className="flex w-1/4 min-w-64 flex-col gap-3 overflow-hidden">
        {/* Wraps on a narrow window: the choice of screen goes under the rest rather than
            squeeze it. */}
        <div className="flex flex-none flex-wrap items-center justify-between gap-2">
          <ConnectionStatus />
          <LiveLevel />
          <AudienceScreenButton />
          <SoundcheckSettingsButton />
          <div
            className="ml-auto flex flex-none overflow-hidden rounded-md border border-white/10"
            role="tablist"
            aria-label="What sits above the decks"
          >
            {TOP_SCREENS.map(({ id, label, title }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={topScreen === id}
                title={title}
                data-testid={`top-tab-${id}`}
                onClick={() => setTopScreen(id)}
                className={cn(
                  'px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-wide transition-colors',
                  topScreen === id
                    ? id === 'vote'
                      ? 'bg-tertiary text-white'
                      : 'bg-white/20 text-text'
                    : 'text-text-muted hover:bg-white/10'
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex-none">
          <PresetManager />
        </div>
        <div className="max-h-[80%] min-h-24 resize-y overflow-auto" style={{ height: '50vh' }}>
          <NotesVotePanel />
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
        {/* The pads leave the screen, not the show: they are still fired from the controller
            while something else is in their place. The lights screen only exists while it is
            looked at: shown, it holds a connection to the ESP32, which has few to give. The
            vote is the opposite: it is followed by the main process whatever is on screen,
            and a room that is open stays visible as one line (the strip). */}
        {topScreen === 'pads' && (
          <div className="flex justify-center gap-3">
            <PadGrid />
          </div>
        )}
        {topScreen === 'vote' && (
          <ResizablePane
            height={voteHeight}
            onHeightChange={setDraggedVoteHeight}
            onHeightCommit={saveVoteHeight}
            minHeight={WEB_VOTE_HEIGHT_LIMITS.min}
            reserved={TOP_RESERVED_PX}
            label="Height of the vote"
          >
            <WebVoteScreen />
          </ResizablePane>
        )}
        {topScreen !== 'vote' && <WebVoteStrip onOpen={() => setTopScreen('vote')} />}
        {topScreen === 'lights' && (
          <ResizablePane
            height={lightsHeight}
            onHeightChange={changeLightsHeight}
            onHeightCommit={saveLightsHeight}
            minHeight={LIGHTS_HEIGHT_LIMITS.min}
            reserved={TOP_RESERVED_PX}
            label="Height of the lights"
          >
            <LightsScreen />
          </ResizablePane>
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
            <ConnectedCrossfader />
          </div>
        </div>
      </div>
      <FallbackWarning />
      <Notices />
    </div>
  )
}

export default App
