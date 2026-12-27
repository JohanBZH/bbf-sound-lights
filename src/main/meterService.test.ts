import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MeterService,
  RETRY_DELAY_MS,
  resolveDevice,
  type NativeLevelReport,
  type NativeMeter
} from './meterService'
import type { InputDeviceInfo, LevelReport, MeterStatus } from '../shared/types/soundcheck'

const USB = { id: 'alsa_input.usb-Nor-Tec', name: 'Nor-Tec streaming mic', kind: 'usb' }
const INTERNAL = { id: 'alsa_input.pci-0000', name: 'Audio interne', kind: 'internal' }

class FakeNative implements NativeMeter {
  devices = [INTERNAL, USB]
  onReport: ((err: Error | null, report: NativeLevelReport) => void) | null = null
  onFastLevel: ((err: Error | null, level: { dbfs?: number }) => void) | null = null
  startedOn: string[] = []
  takeResult = { maxDbfs: -20 as number | undefined, durationMs: 4000, clipped: false }
  listInputDevices = vi.fn(() => this.devices)
  startMeter = vi.fn(
    (
      id: string,
      cb: (err: Error | null, r: NativeLevelReport) => void,
      fast: (err: Error | null, level: { dbfs?: number }) => void
    ) => {
      this.startedOn.push(id)
      this.onReport = cb
      this.onFastLevel = fast
    }
  )
  stopMeter = vi.fn()
  startTake = vi.fn()
  stopTake = vi.fn(() => this.takeResult)

  report(partial: Partial<NativeLevelReport> = {}): void {
    this.onReport?.(null, {
      takeActive: false,
      takeElapsedMs: 0,
      takeClipped: false,
      clippedRecently: false,
      windowDbfs: -40,
      ...partial
    })
  }
}

let native: FakeNative
let levels: LevelReport[]
let fastLevels: (number | null)[]
let statuses: MeterStatus[]

function makeService(preferred: 'usb' | 'internal' = 'usb'): MeterService {
  return new MeterService(
    native,
    {
      level: (r) => levels.push(r),
      fastLevel: (dbfs) => fastLevels.push(dbfs),
      status: (s) => statuses.push(s)
    },
    preferred
  )
}

beforeEach(() => {
  vi.useFakeTimers()
  native = new FakeNative()
  levels = []
  fastLevels = []
  statuses = []
})

afterEach(() => {
  vi.useRealTimers()
})

describe('resolveDevice', () => {
  const devices = [INTERNAL, USB] as InputDeviceInfo[]

  it('picks the preferred kind when present, whatever its position', () => {
    expect(resolveDevice(devices, 'usb')).toEqual({ device: USB, fallback: false })
    expect(resolveDevice(devices, 'internal')).toEqual({ device: INTERNAL, fallback: false })
  })

  it('falls back to the other kind and says so', () => {
    expect(resolveDevice([INTERNAL] as InputDeviceInfo[], 'usb')).toEqual({
      device: INTERNAL,
      fallback: true
    })
    expect(resolveDevice([], 'usb')).toEqual({ device: null, fallback: false })
  })
})

describe('MeterService', () => {
  it('starts on the USB device and becomes running at the first report', () => {
    const service = makeService()
    service.start()
    expect(native.startedOn).toEqual([USB.id])
    expect(service.getStatus().state).toBe('starting')

    native.report({ windowDbfs: -33.3 })
    expect(service.getStatus()).toMatchObject({ state: 'running', fallback: false })
    expect(levels[0]).toMatchObject({ windowDbfs: -33.3, takeMaxDbfs: null })
  })

  it('falls back to Internal when USB is absent, flagging the fallback', () => {
    native.devices = [INTERNAL]
    const service = makeService()
    service.start()
    expect(native.startedOn).toEqual([INTERNAL.id])
    expect(statuses.at(-1)).toMatchObject({ fallback: true, activeDevice: { kind: 'internal' } })
  })

  it('re-resolves after a device error (USB unplugged -> Internal fallback)', () => {
    const service = makeService()
    service.start()
    native.report()
    native.devices = [INTERNAL]
    native.report({ deviceError: 'the input device stopped delivering audio' })

    expect(native.startedOn).toEqual([USB.id, INTERNAL.id])
    expect(service.getStatus()).toMatchObject({ state: 'starting', fallback: true })
  })

  // Regression: every device error triggered an immediate restart. A device that fails as soon
  // as it is opened (busy, refused by the sound server) then failed again at once, and again:
  // 100 failures produced 101 restarts and 201 status pushes with no time passing at all.
  it('a device that fails before delivering audio is retried after the delay, not at once', () => {
    const service = makeService()
    service.start()
    expect(native.startMeter).toHaveBeenCalledTimes(1)

    for (let attempt = 1; attempt <= 5; attempt++) {
      native.report({ deviceError: 'device busy' })
      // Nothing restarts until the retry delay has passed.
      expect(native.startMeter).toHaveBeenCalledTimes(attempt)
      expect(service.getStatus()).toMatchObject({ state: 'unavailable', error: 'device busy' })

      vi.advanceTimersByTime(RETRY_DELAY_MS - 1)
      expect(native.startMeter).toHaveBeenCalledTimes(attempt)
      vi.advanceTimersByTime(1)
      expect(native.startMeter).toHaveBeenCalledTimes(attempt + 1)
    }
  })

  it('a running device that is lost still falls back immediately, then paces further failures', () => {
    const service = makeService()
    service.start()
    native.report()
    expect(service.getStatus().state).toBe('running')

    native.devices = [INTERNAL]
    native.report({ deviceError: 'device unplugged' })
    // The fallback device is opened without waiting.
    expect(native.startedOn).toEqual([USB.id, INTERNAL.id])

    // It fails too, before ever running: this one waits.
    native.report({ deviceError: 'device busy' })
    expect(native.startMeter).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(RETRY_DELAY_MS)
    expect(native.startMeter).toHaveBeenCalledTimes(3)
  })

  it('reports unavailable and retries while no device exists', () => {
    native.devices = []
    const service = makeService()
    service.start()
    expect(service.getStatus()).toMatchObject({
      state: 'unavailable',
      error: 'no input device found'
    })

    native.devices = [USB]
    vi.advanceTimersByTime(RETRY_DELAY_MS)
    expect(native.startedOn).toEqual([USB.id])
  })

  it('ignores late reports from a meter it has replaced', () => {
    const service = makeService()
    service.start()
    const staleCallback = native.onReport!
    service.setPreferred('internal')
    staleCallback(null, {
      takeActive: false,
      takeElapsedMs: 0,
      takeClipped: false,
      clippedRecently: false,
      windowDbfs: -1
    })
    expect(levels).toEqual([])
  })

  it('forwards the fast level once the meter runs, null while there is none', () => {
    const service = makeService()
    service.start()
    // Before the first report the meter is not known to work: nothing is shown.
    native.onFastLevel?.(null, { dbfs: -30 })
    expect(fastLevels).toEqual([])

    native.report()
    native.onFastLevel?.(null, { dbfs: -30 })
    native.onFastLevel?.(null, {})
    expect(fastLevels).toEqual([-30, null])
  })

  it('ignores a fast level from a meter it has replaced, or sent with an error', () => {
    const service = makeService()
    service.start()
    native.report()
    const replaced = native.onFastLevel
    service.setPreferred('internal')
    native.report()
    replaced?.(null, { dbfs: -12 })
    native.onFastLevel?.(new Error('boom'), { dbfs: -12 })
    expect(fastLevels).toEqual([])
  })

  it('sends no fast level after the device failed', () => {
    const service = makeService()
    service.start()
    native.devices = []
    native.report({ deviceError: 'gone' })
    expect(service.getStatus().state).toBe('unavailable')
    native.onFastLevel?.(null, { dbfs: -30 })
    expect(fastLevels).toEqual([])
  })

  it('runs a take and returns its result with the device used', () => {
    const service = makeService()
    service.start()
    expect(() => service.startTake()).toThrow(/not running/)

    native.report()
    service.startTake()
    expect(native.startTake).toHaveBeenCalled()
    expect(service.stopTake()).toEqual({
      maxDbfs: -20,
      durationMs: 4000,
      clipped: false,
      device: { ...USB, kind: 'usb' }
    })
  })

  it('maps a take without a complete window to maxDbfs null', () => {
    native.takeResult = { maxDbfs: undefined, durationMs: 800, clipped: false }
    const service = makeService()
    service.start()
    native.report()
    service.startTake()
    expect(service.stopTake().maxDbfs).toBeNull()
  })

  it('works without the native addon, reporting why', () => {
    const service = new MeterService(
      null,
      { level: () => {}, fastLevel: () => {}, status: () => {} },
      'usb',
      'Cannot find module'
    )
    service.start()
    expect(service.getStatus()).toMatchObject({ state: 'unavailable', error: 'Cannot find module' })
    expect(() => service.startTake()).toThrow()
  })
})
