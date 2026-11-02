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
  startedOn: string[] = []
  takeResult = { maxDbfs: -20 as number | undefined, durationMs: 4000, clipped: false }
  listInputDevices = vi.fn(() => this.devices)
  startMeter = vi.fn((id: string, cb: (err: Error | null, r: NativeLevelReport) => void) => {
    this.startedOn.push(id)
    this.onReport = cb
  })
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
let statuses: MeterStatus[]

function makeService(preferred: 'usb' | 'internal' = 'usb'): MeterService {
  return new MeterService(
    native,
    { level: (r) => levels.push(r), status: (s) => statuses.push(s) },
    preferred
  )
}

beforeEach(() => {
  vi.useFakeTimers()
  native = new FakeNative()
  levels = []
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
      { level: () => {}, status: () => {} },
      'usb',
      'Cannot find module'
    )
    service.start()
    expect(service.getStatus()).toMatchObject({ state: 'unavailable', error: 'Cannot find module' })
    expect(() => service.startTake()).toThrow()
  })
})
