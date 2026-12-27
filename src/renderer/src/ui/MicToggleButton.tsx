import { Mic, MicOff } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { Button } from '../components/ui/button'
import { cn } from '../lib/utils'

// Below this channel-B gain (fader x constant-power crossfader) the voice is effectively silent.
const SILENT_GAIN = 0.01

// FR25: mic -> channel B toggle, in Playlist B's transport row. Locked (and muted by
// micInput.ts) while a take records; dimmed when channel B itself is faded out, so "the mic
// doesn't work" on stage is visibly a mixer setting.
export default function MicToggleButton(): React.JSX.Element {
  const micEnabled = useAppStore((state) => state.micEnabled)
  const toggleMic = useAppStore((state) => state.toggleMic)
  const takeRecording = useAppStore((state) => state.soundcheck.takeRecording)
  const channelGain = useAppStore(
    (state) => state.mixer.channel2.volume * Math.sin((state.mixer.crossfader * Math.PI) / 2)
  )
  const channelSilent = channelGain < SILENT_GAIN

  const title = takeRecording
    ? 'Mic muted while a take records'
    : micEnabled && channelSilent
      ? 'Mic on, but channel B is faded out'
      : micEnabled
        ? 'Mic on channel B'
        : 'Mic off'

  return (
    <Button
      type="button"
      size="icon"
      variant={micEnabled ? 'default' : 'outline'}
      aria-label="Mic to channel B"
      aria-pressed={micEnabled}
      title={title}
      disabled={takeRecording}
      onClick={toggleMic}
      data-testid="mic-toggle"
      className={cn(
        micEnabled && 'bg-tertiary hover:bg-tertiary/90',
        micEnabled && channelSilent && 'opacity-50'
      )}
    >
      {micEnabled && !takeRecording ? <Mic /> : <MicOff />}
    </Button>
  )
}
