import { beforeEach, describe, expect, it } from 'vitest'
import { useAppStore } from './appStore'
import { initialSoundcheckState } from './soundcheckSlice'
import type {
  InputDeviceInfo,
  MeterStatus,
  TakeResult,
  Vote
} from '../../../shared/types/soundcheck'

const NOW = new Date('2026-10-19T20:00:00.000Z')
const USB: InputDeviceInfo = { id: 'usb-1', name: 'Nor-Tec streaming mic', kind: 'usb' }
const INTERNAL: InputDeviceInfo = { id: 'pci-1', name: 'Audio interne', kind: 'internal' }

function running(device = USB, fallback = false): MeterStatus {
  return { state: 'running', preferred: 'usb', activeDevice: device, fallback, error: null }
}

function result(maxDbfs: number | null): TakeResult {
  return { maxDbfs, durationMs: 4000, clipped: false, device: USB }
}

const sc = (): typeof initialSoundcheckState => useAppStore.getState().soundcheck
const store = (): ReturnType<typeof useAppStore.getState> => useAppStore.getState()

beforeEach(() => {
  useAppStore.setState({ soundcheck: initialSoundcheckState, micEnabled: false })
  store().setSoundcheckSettings({ device: 'usb', scale: { bottomDbfs: -50, topDbfs: -10 } })
})

function recordTake(maxDbfs: number | null): void {
  store().takeStarted()
  store().takeFinished(result(maxDbfs), NOW)
}

describe('votes and takes', () => {
  it('creates a vote of N empty takes with the current scale and selects take 1', () => {
    store().newVote(3, NOW)
    expect(sc().vote).toMatchObject({
      id: '2026-10-19T20-00-00-000Z',
      scale: { bottomDbfs: -50, topDbfs: -10 },
      labels: ['1', '2', '3'],
      takes: [null, null, null]
    })
    expect(sc().selectedTake).toBe(0)
  })

  it('never creates a vote with fewer than 2 takes', () => {
    store().newVote(1, NOW)
    expect(sc().vote?.takes).toHaveLength(2)
  })

  it('stores custom vote labels and edits them in place', () => {
    store().newVote(2, NOW, ['Pizza', 'Sushi'])
    expect(sc().vote?.labels).toEqual(['Pizza', 'Sushi'])

    store().setVoteLabel(1, 'Tacos')
    expect(sc().vote?.labels).toEqual(['Pizza', 'Tacos'])

    store().setVoteLabel(5, 'Out of range')
    expect(sc().vote?.labels).toEqual(['Pizza', 'Tacos'])
  })

  it('stores a take result and auto-selects the next empty take', () => {
    store().newVote(3, NOW)
    recordTake(-22)
    expect(sc().vote?.takes[0]).toMatchObject({ maxDbfs: -22, deviceKind: 'usb' })
    expect(sc().selectedTake).toBe(1)
    expect(sc().takeRecording).toBe(false)
  })

  it('rejects a take with no complete 2 s window as too short, storing nothing', () => {
    store().newVote(2, NOW)
    recordTake(null)
    expect(sc().vote?.takes).toEqual([null, null])
    expect(sc().notice).toEqual({ kind: 'too-short' })
    expect(sc().selectedTake).toBe(0)
  })

  it('replaces a re-recorded take and stays put once every take is recorded', () => {
    store().newVote(2, NOW)
    recordTake(-30)
    recordTake(-25)
    store().selectTake(0)
    recordTake(-20)
    expect(sc().vote?.takes.map((t) => t?.maxDbfs)).toEqual([-20, -25])
    expect(sc().selectedTake).toBe(0)
  })

  it('cannot change the selected take while recording', () => {
    store().newVote(3, NOW)
    store().takeStarted()
    store().selectTake(2)
    expect(sc().selectedTake).toBe(0)
  })

  it('moves a vote with results to the history on New vote, drops an empty one', () => {
    store().newVote(2, NOW)
    store().newVote(2, new Date('2026-10-19T20:01:00.000Z'))
    expect(sc().history).toEqual([])

    recordTake(-20)
    const first = sc().vote
    store().newVote(2, new Date('2026-10-19T20:02:00.000Z'))
    expect(sc().history).toEqual([first])
  })

  it('updates the vote scale with the settings only while nothing is recorded', () => {
    store().newVote(2, NOW)
    store().setSoundcheckSettings({ device: 'usb', scale: { bottomDbfs: -60, topDbfs: -5 } })
    expect(sc().vote?.scale).toEqual({ bottomDbfs: -60, topDbfs: -5 })

    recordTake(-20)
    store().setSoundcheckSettings({ device: 'usb', scale: { bottomDbfs: -40, topDbfs: -20 } })
    expect(sc().vote?.scale).toEqual({ bottomDbfs: -60, topDbfs: -5 })
  })
})

describe('restoreVotes', () => {
  const vote = (id: string, takes: Vote['takes']): Vote => ({
    id,
    createdAt: id,
    scale: { bottomDbfs: -50, topDbfs: -10 },
    takes
  })
  const done = {
    maxDbfs: -20,
    durationMs: 1,
    clipped: false,
    deviceKind: null,
    deviceName: null,
    recordedAt: ''
  }

  it('resumes the newest vote when it is incomplete, at its first empty take', () => {
    const incomplete = vote('b', [done, null, null])
    const old = vote('a', [done, done])
    store().restoreVotes([incomplete, old])
    expect(sc().vote).toEqual(incomplete)
    expect(sc().selectedTake).toBe(1)
    expect(sc().history).toEqual([old])
  })

  it('starts with no current vote when the newest is complete', () => {
    const complete = vote('b', [done, done])
    store().restoreVotes([complete])
    expect(sc().vote).toBeNull()
    expect(sc().history).toEqual([complete])
  })
})

describe('meter status', () => {
  it('raises no warning when the USB microphone is absent at startup', () => {
    store().setMeterStatus({
      state: 'starting',
      preferred: 'usb',
      activeDevice: null,
      fallback: false,
      error: null
    })
    store().setMeterStatus({ ...running(INTERNAL, true), state: 'starting' })
    store().setMeterStatus(running(INTERNAL, true))
    expect(sc().fallbackWarning).toBeNull()
    expect(sc().status?.fallback).toBe(true)
  })

  it('raises no warning when the first status is already the fallback', () => {
    store().setMeterStatus(running(INTERNAL, true))
    expect(sc().fallbackWarning).toBeNull()
  })

  it('raises the fallback warning once when the meter falls back to Internal', () => {
    store().setMeterStatus(running(USB))
    expect(sc().fallbackWarning).toBeNull()

    store().setMeterStatus({ ...running(INTERNAL, true), state: 'starting' })
    expect(sc().fallbackWarning).toMatch(/Audio interne/)
    store().dismissFallbackWarning()
    store().setMeterStatus(running(INTERNAL, true))
    expect(sc().fallbackWarning).toBeNull()
  })

  it('discards a take in progress when the device changes or the meter restarts', () => {
    store().setMeterStatus(running(USB))
    store().newVote(2, NOW)
    store().takeStarted()
    store().setMeterStatus({ ...running(INTERNAL, true), state: 'starting' })
    expect(sc().takeRecording).toBe(false)
    expect(sc().notice).toEqual({ kind: 'device-lost' })
  })

  it('keeps a take in progress across an unchanged running status', () => {
    store().setMeterStatus(running(USB))
    store().newVote(2, NOW)
    store().takeStarted()
    store().setMeterStatus(running(USB))
    expect(sc().takeRecording).toBe(true)
  })
})

describe('mic toggle', () => {
  it('flips the user intent, independently of takes', () => {
    store().toggleMic()
    expect(store().micEnabled).toBe(true)
    store().newVote(2, NOW)
    store().takeStarted()
    expect(store().micEnabled).toBe(true)
  })
})
