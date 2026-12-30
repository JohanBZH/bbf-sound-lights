import type {
  LevelReport,
  MeterStatus,
  SoundcheckSettings,
  TakeResult,
  Vote
} from '../../../shared/types/soundcheck'
import { MIN_TAKES, nextEmptyTake, voteIdFromDate } from '../../../shared/soundcheck/results'

// Epic 5 slice of the single app store (AD-3). Composed into appStore.ts, not a second store.

export type SoundcheckNotice =
  { kind: 'too-short' } | { kind: 'device-lost' } | { kind: 'error'; message: string }

export interface SoundcheckState {
  settings: SoundcheckSettings | null
  status: MeterStatus | null
  level: LevelReport | null
  // The vote being run; null before the first "New vote".
  vote: Vote | null
  selectedTake: number | null
  // True from the moment Start is pressed until the result is back (also forces the mic off).
  takeRecording: boolean
  notice: SoundcheckNotice | null
  // Set when the meter starts using a fallback device; drives the warning pop-up (FR19).
  fallbackWarning: string | null
  // Previous votes, newest first (the current vote is never in here).
  history: Vote[]
}

export interface SoundcheckSlice {
  soundcheck: SoundcheckState
  setSoundcheckSettings: (settings: SoundcheckSettings) => void
  setMeterStatus: (status: MeterStatus) => void
  setLevelReport: (report: LevelReport) => void
  restoreVotes: (votes: Vote[]) => void
  newVote: (takeCount: number, now: Date, labels?: string[]) => void
  setVoteLabel: (index: number, value: string) => void
  selectTake: (index: number) => void
  takeStarted: () => void
  takeFinished: (result: TakeResult, now: Date) => void
  takeFailed: (message: string) => void
  dismissSoundcheckNotice: () => void
  dismissFallbackWarning: () => void

  // FR25: the user's intent for the mic-to-channel-B path. The audio actually flows only when
  // this is true AND no take is recording, so a take never overwrites the user's choice and
  // "restore after the take" needs no saved state.
  micEnabled: boolean
  toggleMic: () => void
}

export const initialSoundcheckState: SoundcheckState = {
  settings: null,
  status: null,
  level: null,
  vote: null,
  selectedTake: null,
  takeRecording: false,
  notice: null,
  fallbackWarning: null,
  history: []
}

function hasRecordedTake(vote: Vote | null): boolean {
  return vote !== null && vote.takes.some((take) => take !== null)
}

type SetState = (
  partial:
    | Partial<SoundcheckSlice>
    | ((state: SoundcheckSlice) => Partial<SoundcheckSlice> | SoundcheckSlice)
) => void

export function createSoundcheckSlice(set: SetState): SoundcheckSlice {
  const patch = (update: (sc: SoundcheckState) => Partial<SoundcheckState>): void =>
    set((state) => ({ soundcheck: { ...state.soundcheck, ...update(state.soundcheck) } }))

  return {
    soundcheck: initialSoundcheckState,

    setSoundcheckSettings: (settings) =>
      patch((sc) => ({
        settings,
        // FR23: a vote keeps the scale it was created with, except while nothing has been
        // measured yet -- adjusting the scale right after "New vote" must still apply.
        vote: sc.vote && !hasRecordedTake(sc.vote) ? { ...sc.vote, scale: settings.scale } : sc.vote
      })),

    setMeterStatus: (status) =>
      patch((sc) => {
        const previous = sc.status
        const deviceChanged = previous?.activeDevice?.id !== status.activeDevice?.id
        // The pop-up says that the microphone in use was lost and which one replaced it. At
        // startup nothing was lost: a laptop without the USB microphone simply measures with
        // its own, which the settings panel says, and a pop-up at every start teaches nothing.
        const leavesChosenDevice = previous?.activeDevice != null && !previous.fallback
        const startsFallback = status.fallback && status.activeDevice !== null && leavesChosenDevice
        // A device change or a meter restart in the middle of a take invalidates it: its
        // windows would mix two devices (or contain a gap).
        const lostTake = sc.takeRecording && (status.state !== 'running' || deviceChanged)
        return {
          status,
          level: status.state === 'unavailable' ? null : sc.level,
          fallbackWarning: startsFallback
            ? `USB microphone not found. Measuring with "${status.activeDevice!.name}" instead.`
            : sc.fallbackWarning,
          takeRecording: lostTake ? false : sc.takeRecording,
          notice: lostTake ? { kind: 'device-lost' } : sc.notice
        }
      }),

    setLevelReport: (report) => patch(() => ({ level: report })),

    // Startup: the newest vote is resumed if it is incomplete (crash recovery, FR24); every
    // other vote goes to the history.
    restoreVotes: (votes) =>
      patch(() => {
        const [newest, ...rest] = votes
        if (newest && newest.takes.some((take) => take === null)) {
          return { vote: newest, selectedTake: nextEmptyTake(newest), history: rest }
        }
        return { vote: null, selectedTake: null, history: votes }
      }),

    newVote: (takeCount, now, labels) =>
      patch((sc) => {
        const count = Math.max(MIN_TAKES, Math.floor(takeCount))
        const vote: Vote = {
          id: voteIdFromDate(now),
          createdAt: now.toISOString(),
          scale: sc.settings?.scale ?? { bottomDbfs: -50, topDbfs: -10 },
          labels: Array.from({ length: count }, (_, index) => labels?.[index] ?? String(index + 1)),
          takes: Array.from({ length: count }, () => null)
        }
        // A vote with nothing measured was never written to disk; it simply disappears.
        const history = hasRecordedTake(sc.vote) ? [sc.vote!, ...sc.history] : sc.history
        return { vote, selectedTake: 0, history, notice: null }
      }),

    setVoteLabel: (index, value) =>
      patch((sc) => {
        if (!sc.vote || index < 0 || index >= sc.vote.takes.length) return {}
        const labels = Array.from(
          { length: sc.vote.takes.length },
          (_, labelIndex) => sc.vote!.labels?.[labelIndex] ?? String(labelIndex + 1)
        )
        labels[index] = value
        return { vote: { ...sc.vote, labels } }
      }),

    selectTake: (index) =>
      patch((sc) =>
        sc.vote && !sc.takeRecording && index >= 0 && index < sc.vote.takes.length
          ? { selectedTake: index, notice: null }
          : {}
      ),

    takeStarted: () =>
      patch((sc) =>
        sc.vote && sc.selectedTake !== null ? { takeRecording: true, notice: null } : {}
      ),

    takeFinished: (result, now) =>
      patch((sc) => {
        if (!sc.takeRecording || !sc.vote || sc.selectedTake === null) {
          return { takeRecording: false }
        }
        if (result.maxDbfs === null) {
          return { takeRecording: false, notice: { kind: 'too-short' } }
        }
        const takes = [...sc.vote.takes]
        takes[sc.selectedTake] = {
          maxDbfs: result.maxDbfs,
          durationMs: result.durationMs,
          clipped: result.clipped,
          deviceKind: result.device?.kind ?? null,
          deviceName: result.device?.name ?? null,
          recordedAt: now.toISOString()
        }
        const vote = { ...sc.vote, takes }
        return {
          takeRecording: false,
          vote,
          // FR21: move on to the next empty take; stay put once all are recorded.
          selectedTake: nextEmptyTake(vote, sc.selectedTake) ?? sc.selectedTake
        }
      }),

    takeFailed: (message) =>
      patch(() => ({ takeRecording: false, notice: { kind: 'error', message } })),

    dismissSoundcheckNotice: () => patch(() => ({ notice: null })),
    dismissFallbackWarning: () => patch(() => ({ fallbackWarning: null })),

    micEnabled: false,
    toggleMic: () => set((state) => ({ micEnabled: !state.micEnabled }))
  }
}
