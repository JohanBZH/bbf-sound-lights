import type { Rgb, WledInfo } from '../types/lights'

// WLED's wire formats, as pure functions: bytes and JSON in, bytes and values out, no socket.
// Source: https://kno.wled.ge/interfaces/udp-realtime/ and /json-api/, read 2026-12-28.

// WLED's default port for realtime colours (changeable in its settings).
export const WLED_UDP_PORT = 21324

// A realtime datagram starts with two bytes: which layout follows, then how many seconds WLED
// keeps showing these colours after the last datagram before it returns to its own look.
// Layout 2, "DRGB", is the plainest: red, green, blue for LED 0, then LED 1, and so on.
const DRGB = 2

// One datagram has to fit in one Ethernet frame (1500 bytes), which is where WLED's limit
// comes from: 2 + 490 * 3 = 1472 bytes of UDP payload, the most that travels unfragmented.
export const WLED_DRGB_MAX_LEDS = 490

// In the hold byte, 255 means "never return on your own".
export const WLED_HOLD_FOREVER = 255

/**
 * The datagram that sets LED 0, 1, 2, ... to the given colours.
 *
 * Colour parts are rounded and brought inside 0 to 255; anything that is not a number counts
 * as 0. Colours past WLED_DRGB_MAX_LEDS are left out. `holdSeconds` is brought inside 1 to 255.
 */
export function encodeDrgb(colours: readonly Rgb[], holdSeconds: number): Uint8Array {
  const count = Math.min(colours.length, WLED_DRGB_MAX_LEDS)
  // A clamped array does the rounding and the limits on assignment: 300 becomes 255, -4
  // becomes 0, NaN becomes 0. A plain Uint8Array would wrap instead (300 becomes 44).
  const bytes = new Uint8ClampedArray(2 + count * 3)
  bytes[0] = DRGB
  bytes[1] = Number.isFinite(holdSeconds) ? Math.max(1, holdSeconds) : 1
  for (let led = 0; led < count; led++) {
    const [red, green, blue] = colours[led]
    bytes[2 + led * 3] = red
    bytes[3 + led * 3] = green
    bytes[4 + led * 3] = blue
  }
  return new Uint8Array(bytes.buffer)
}

// The fields of WLED's state the app changes (POST /json/state). Only the fields present are
// changed; the others keep their value.
export interface WledStatePatch {
  on?: boolean
  // Master brightness, 0 to 255. It also scales the colours streamed over UDP.
  bri?: number
  // Recalls the preset with this number.
  ps?: number
  // Fade time for this call only, in tenths of a second.
  tt?: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/**
 * Reads the answer of GET /json/info. null when it is not what WLED sends: the address may
 * belong to another device that also answers HTTP (the router's own page, for one).
 */
export function parseWledInfo(raw: unknown): WledInfo | null {
  if (!isRecord(raw) || typeof raw.ver !== 'string') return null
  const leds = raw.leds
  if (!isRecord(leds) || typeof leds.count !== 'number') return null
  const signal = isRecord(raw.wifi) ? raw.wifi.signal : undefined
  return {
    version: raw.ver,
    name: typeof raw.name === 'string' ? raw.name : '',
    ledCount: leds.count,
    signal: typeof signal === 'number' ? signal : null,
    live: raw.live === true
  }
}
