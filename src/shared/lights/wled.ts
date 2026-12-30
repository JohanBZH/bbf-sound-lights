import type { WledInfo } from '../types/lights'

// What WLED says about itself, read as a pure function: JSON in, values out, no network.
// Source: https://kno.wled.ge/interfaces/json-api/, read 2026-12-28.

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/**
 * Reads the answer of GET /json/info. null when it is not what WLED sends: the address may
 * belong to another device that also answers HTTP (the router's own page, for one). A version
 * and a count of LEDs are what marks an answer as WLED's; the count itself is not kept, the
 * app shows it nowhere.
 */
export function parseWledInfo(raw: unknown): WledInfo | null {
  if (!isRecord(raw) || typeof raw.ver !== 'string') return null
  const leds = raw.leds
  if (!isRecord(leds) || typeof leds.count !== 'number') return null
  const signal = isRecord(raw.wifi) ? raw.wifi.signal : undefined
  return {
    version: raw.ver,
    name: typeof raw.name === 'string' ? raw.name : '',
    signal: typeof signal === 'number' ? signal : null
  }
}
