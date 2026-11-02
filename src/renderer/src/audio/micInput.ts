import { useAppStore, type AppState } from '../store/appStore'
import { getAudioContext } from './audioContext'
import { getChannelVolumeInput } from './audioEngine'

// FR25: mic -> channel B. The playback path only: level measurement is native (AD-12) and never
// goes through here. Chain: MediaStreamAudioSourceNode -> micGain -> channel 2 volume, so the
// voice gets channel B's fader, EQ, crossfader and the master limiter (AD-4 from the channel
// volume onward).

const RAMP_SECONDS = 0.02

let initialized = false
let micGain: GainNode | null = null
let source: MediaStreamAudioSourceNode | null = null
let stream: MediaStream | null = null
// Label of the device the open stream was requested for (null = system default).
let openedFor: string | null = null
let opening: Promise<void> | null = null

/** The voice is heard only if the user switched it on AND no take is measuring the room. */
export function isMicAudible(state: AppState): boolean {
  return state.micEnabled && !state.soundcheck.takeRecording
}

function wantedDeviceLabel(state: AppState): string | null {
  return state.soundcheck.status?.activeDevice?.name ?? null
}

function rampTo(target: number): void {
  if (!micGain) return
  const ctx = getAudioContext()
  const now = ctx.currentTime
  micGain.gain.cancelScheduledValues(now)
  micGain.gain.setValueAtTime(micGain.gain.value, now)
  micGain.gain.linearRampToValueAtTime(target, now + RAMP_SECONDS)
}

async function findDeviceId(label: string | null): Promise<string | null> {
  if (!label) return null
  const devices = await navigator.mediaDevices.enumerateDevices()
  // Chromium on Linux labels PulseAudio/PipeWire sources with their description, which is the
  // same string the native meter reports, so the same physical mic is matched by name.
  const match = devices.find((device) => device.kind === 'audioinput' && device.label === label)
  return match?.deviceId ?? null
}

function closeStream(): void {
  source?.disconnect()
  source = null
  stream?.getTracks().forEach((track) => track.stop())
  stream = null
}

function requestStream(deviceId: string | null): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      // A voice path, unlike the measurement path: noise suppression helps; AGC would pump
      // the level and echo cancellation adds latency for nothing on a PA.
      noiseSuppression: true,
      autoGainControl: false,
      echoCancellation: false
    }
  })
}

async function openStream(label: string | null): Promise<void> {
  const deviceId = await findDeviceId(label)
  let next = await requestStream(deviceId)
  if (!deviceId && label) {
    // Chromium hides device labels until a capture permission has been used once, so the
    // very first lookup can find nothing. Now that a stream is open, look again.
    const retryId = await findDeviceId(label)
    if (retryId) {
      next.getTracks().forEach((track) => track.stop())
      next = await requestStream(retryId)
    }
  }
  closeStream()
  stream = next
  openedFor = label
  source = getAudioContext().createMediaStreamSource(next)
  if (micGain) source.connect(micGain)
}

function ensureStream(label: string | null): void {
  if (opening) return
  if (stream && openedFor === label) return
  opening = openStream(label)
    .catch((error) => console.error('mic input failed to open:', error))
    .finally(() => {
      opening = null
      // The device may have changed while this one was opening.
      const state = useAppStore.getState()
      if (state.micEnabled && wantedDeviceLabel(state) !== openedFor) {
        ensureStream(wantedDeviceLabel(state))
      }
    })
}

export function initMicInput(): void {
  if (initialized) return
  initialized = true

  const ctx = getAudioContext()
  micGain = ctx.createGain()
  micGain.gain.value = 0
  const destination = getChannelVolumeInput(2)
  if (destination) micGain.connect(destination)

  useAppStore.subscribe((state, prev) => {
    // The stream opens lazily on first use and follows the meter's device afterwards (the
    // operator chose one device for both paths).
    if (state.micEnabled) {
      ensureStream(wantedDeviceLabel(state))
    }
    const audible = isMicAudible(state)
    if (audible !== isMicAudible(prev)) {
      rampTo(audible ? 1 : 0)
    }
  })
}

/** Test hook. */
export function resetMicInput(): void {
  closeStream()
  initialized = false
  micGain = null
  openedFor = null
  opening = null
}
