import type {
  InputDeviceInfo,
  InputDeviceKind,
  LevelReport,
  MeterStatus,
  TakeResult
} from '../shared/types/soundcheck'

// The subset of the audio-addon (audio-input/index.d.ts) this service uses. Declared here, not
// imported, so the service is testable with a fake and the app survives a missing binary.
export interface NativeLevelReport {
  windowDbfs?: number
  takeActive: boolean
  takeMaxDbfs?: number
  takeElapsedMs: number
  takeClipped: boolean
  clippedRecently: boolean
  deviceError?: string
}

export interface NativeMeter {
  listInputDevices(): { id: string; name: string; kind: string }[]
  startMeter(
    deviceId: string,
    onReport: (err: Error | null, report: NativeLevelReport) => void,
    onFastLevel: (err: Error | null, level: { dbfs?: number }) => void
  ): void
  stopMeter(): void
  startTake(): void
  stopTake(): { maxDbfs?: number; durationMs: number; clipped: boolean }
}

export interface MeterListener {
  level(report: LevelReport): void
  // The level of the last 300 ms, ten times per second; null while there is none yet.
  fastLevel(dbfs: number | null): void
  status(status: MeterStatus): void
}

// After a device error, or while no device exists at all, try again this often.
export const RETRY_DELAY_MS = 2000

/**
 * Picks the device to measure: the preferred kind if present, otherwise the other kind
 * (FR19: USB missing -> Internal, with `fallback` set so the UI can warn).
 */
export function resolveDevice(
  devices: InputDeviceInfo[],
  preferred: InputDeviceKind
): { device: InputDeviceInfo | null; fallback: boolean } {
  const exact = devices.find((device) => device.kind === preferred)
  if (exact) return { device: exact, fallback: false }
  const other = devices.find((device) => device.kind !== preferred)
  return { device: other ?? null, fallback: other !== undefined }
}

function toDeviceInfo(raw: { id: string; name: string; kind: string }): InputDeviceInfo {
  return { id: raw.id, name: raw.name, kind: raw.kind === 'usb' ? 'usb' : 'internal' }
}

/**
 * Main-process side of the meter (AD-12): keeps exactly one native meter running on the right
 * device, forwards its 2 Hz reports and its 10 Hz fast level, recovers from device loss, and
 * runs takes.
 */
export class MeterService {
  private status: MeterStatus
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  // Bumped on every (re)start so a late report from a replaced meter is ignored.
  private generation = 0
  private takeActive = false

  constructor(
    private readonly native: NativeMeter | null,
    private readonly listener: MeterListener,
    preferred: InputDeviceKind,
    loadError: string | null = null
  ) {
    this.status = {
      state: native ? 'starting' : 'unavailable',
      preferred,
      activeDevice: null,
      fallback: false,
      error: native ? null : (loadError ?? 'native audio addon not loaded')
    }
  }

  getStatus(): MeterStatus {
    return this.status
  }

  start(): void {
    this.restart()
  }

  setPreferred(preferred: InputDeviceKind): void {
    this.status = { ...this.status, preferred }
    this.restart()
  }

  dispose(): void {
    this.clearRetry()
    this.generation++
    this.native?.stopMeter()
  }

  startTake(): void {
    if (!this.native || this.status.state !== 'running') {
      throw new Error('the level meter is not running')
    }
    this.native.startTake()
    this.takeActive = true
  }

  stopTake(): TakeResult {
    const device = this.status.activeDevice
    if (!this.native || !this.takeActive) {
      return { maxDbfs: null, durationMs: 0, clipped: false, device }
    }
    this.takeActive = false
    const result = this.native.stopTake()
    return {
      maxDbfs: result.maxDbfs ?? null,
      durationMs: result.durationMs,
      clipped: result.clipped,
      device
    }
  }

  private setStatus(status: MeterStatus): void {
    this.status = status
    this.listener.status(status)
  }

  private clearRetry(): void {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer)
      this.retryTimer = null
    }
  }

  private scheduleRetry(): void {
    this.clearRetry()
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      this.restart()
    }, RETRY_DELAY_MS)
  }

  private restart(): void {
    const native = this.native
    if (!native) return
    this.clearRetry()
    this.takeActive = false
    const generation = ++this.generation

    let devices: InputDeviceInfo[]
    try {
      devices = native.listInputDevices().map(toDeviceInfo)
    } catch (error) {
      this.fail(String(error))
      return
    }

    const { device, fallback } = resolveDevice(devices, this.status.preferred)
    if (!device) {
      native.stopMeter()
      this.fail('no input device found')
      return
    }

    this.setStatus({
      state: 'starting',
      preferred: this.status.preferred,
      activeDevice: device,
      fallback,
      error: null
    })
    native.startMeter(
      device.id,
      (err, report) => {
        if (generation !== this.generation) return
        if (err) {
          this.fail(err.message)
          return
        }
        this.onReport(report)
      },
      (err, level) => {
        // Only a meter that is known to work is worth showing: before its first report, and
        // after a failure, there is no level. Errors are left to the reports, which carry
        // the reason.
        if (generation !== this.generation || err || this.status.state !== 'running') return
        this.listener.fastLevel(level.dbfs ?? null)
      }
    )
  }

  private fail(error: string): void {
    this.takeActive = false
    this.setStatus({
      state: 'unavailable',
      preferred: this.status.preferred,
      activeDevice: null,
      fallback: false,
      error
    })
    this.scheduleRetry()
  }

  private onReport(report: NativeLevelReport): void {
    if (report.deviceError) {
      // The native meter has already stopped itself.
      const wasRunning = this.status.state === 'running'
      this.fail(report.deviceError) // schedules a retry after RETRY_DELAY_MS
      if (wasRunning) {
        // A device that was working just went away. Re-resolve at once: if USB was unplugged
        // this lands on Internal with `fallback` set, which is what triggers the UI warning.
        this.clearRetry()
        this.restart()
      }
      // Otherwise the device failed before it ever delivered audio (busy, refused by the
      // sound server). Restarting at once would fail the same way, immediately, without end:
      // a loop that never yields. The scheduled retry is what paces those attempts.
      return
    }
    if (this.status.state !== 'running') {
      this.setStatus({ ...this.status, state: 'running', error: null })
    }
    this.listener.level({
      windowDbfs: report.windowDbfs ?? null,
      takeActive: report.takeActive,
      takeMaxDbfs: report.takeMaxDbfs ?? null,
      takeElapsedMs: report.takeElapsedMs,
      takeClipped: report.takeClipped,
      clippedRecently: report.clippedRecently
    })
  }
}
