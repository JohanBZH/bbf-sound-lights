import { useAppStore } from '../store/appStore'
import { errorMessage, reportError } from '../lib/reportError'
import type { SoundcheckSettings } from '../../../shared/types/soundcheck'

// The only place that talks to the soundcheck side of window.api: it turns IPC pushes into
// store actions (AD-3) and performs the async steps (take start/stop, persistence) around them.

let unsubscribe: (() => void) | null = null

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

  // allSettled, not all: the three answers are independent. With Promise.all, one of them
  // failing (an unreadable votes folder, say) discarded the other two, and the meter settings
  // never reached the store although they had loaded fine.
  const [settings, status, votes] = await Promise.allSettled([
    api.getSoundcheckSettings(),
    api.getMeterStatus(),
    api.listVotes()
  ])
  if (settings.status === 'fulfilled') {
    store.setSoundcheckSettings(settings.value)
  } else {
    reportError('Could not load the sound meter settings', settings.reason)
  }
  if (status.status === 'fulfilled') {
    if (status.value) store.setMeterStatus(status.value)
  } else {
    reportError('Could not read the sound meter status', status.reason)
  }
  if (votes.status === 'fulfilled') {
    store.restoreVotes(votes.value)
  } else {
    reportError('Could not load the saved votes', votes.reason)
  }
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
  let before: ReturnType<typeof useAppStore.getState>['soundcheck']['vote']
  try {
    const result = await window.api.stopTake()
    before = useAppStore.getState().soundcheck.vote
    useAppStore.getState().takeFinished(result, new Date())
  } catch (error) {
    useAppStore.getState().takeFailed(errorMessage(error))
    return
  }
  // FR24: written after every stored take, so a crash loses at most the take in progress.
  // Kept apart from the take itself: the measurement succeeded and is on screen, so a disk
  // problem must be reported as what it is, not as a failed take.
  const after = useAppStore.getState().soundcheck.vote
  if (after && after !== before) {
    try {
      await window.api.writeVote(after)
    } catch (error) {
      reportError('The vote is not saved to disk yet (it will be lost if the app closes)', error)
    }
  }
}

export async function saveSoundcheckSettings(settings: SoundcheckSettings): Promise<void> {
  try {
    const saved = await window.api.setSoundcheckSettings(settings)
    useAppStore.getState().setSoundcheckSettings(saved)
  } catch (error) {
    reportError('Could not save the sound meter settings', error)
  }
}
