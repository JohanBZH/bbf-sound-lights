import { useAppStore } from '../store/appStore'
import type { SoundcheckSettings } from '../../../shared/types/soundcheck'

// The only place that talks to the soundcheck side of window.api: it turns IPC pushes into
// store actions (AD-3) and performs the async steps (take start/stop, persistence) around them.

let unsubscribe: (() => void) | null = null

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export async function initSoundcheck(): Promise<void> {
  if (unsubscribe) return
  const api = window.api
  const store = useAppStore.getState()

  const offLevel = api.onSoundcheckLevel((report) => useAppStore.getState().setLevelReport(report))
  const offStatus = api.onSoundcheckStatus((status) =>
    useAppStore.getState().setMeterStatus(status)
  )
  unsubscribe = () => {
    offLevel()
    offStatus()
  }

  const [settings, status, votes] = await Promise.all([
    api.getSoundcheckSettings(),
    api.getMeterStatus(),
    api.listVotes()
  ])
  store.setSoundcheckSettings(settings)
  if (status) store.setMeterStatus(status)
  store.restoreVotes(votes)
}

/** Test hook: forget the subscriptions so initSoundcheck can run again. */
export function resetSoundcheckController(): void {
  unsubscribe?.()
  unsubscribe = null
}

export async function startSelectedTake(): Promise<void> {
  const store = useAppStore.getState()
  const { vote, selectedTake, takeRecording } = store.soundcheck
  if (!vote || selectedTake === null || takeRecording) return
  // Marked as recording before the IPC round trip, so the mic path (FR25) is already ramping
  // to silence when the meter starts listening.
  store.takeStarted()
  try {
    await window.api.startTake()
  } catch (error) {
    useAppStore.getState().takeFailed(errorMessage(error))
  }
}

export async function stopRunningTake(): Promise<void> {
  if (!useAppStore.getState().soundcheck.takeRecording) return
  try {
    const result = await window.api.stopTake()
    const before = useAppStore.getState().soundcheck.vote
    useAppStore.getState().takeFinished(result, new Date())
    const after = useAppStore.getState().soundcheck.vote
    // FR24: written after every stored take, so a crash loses at most the take in progress.
    if (after && after !== before) {
      await window.api.writeVote(after)
    }
  } catch (error) {
    useAppStore.getState().takeFailed(errorMessage(error))
  }
}

export async function saveSoundcheckSettings(settings: SoundcheckSettings): Promise<void> {
  const saved = await window.api.setSoundcheckSettings(settings)
  useAppStore.getState().setSoundcheckSettings(saved)
}
