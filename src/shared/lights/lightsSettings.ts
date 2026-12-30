import { DEFAULT_LIGHTS_SETTINGS, LIGHTS_HEIGHT_LIMITS, type LightsSettings } from '../types/lights'

export interface WledAddress {
  host: string
  port: number
}

const HTTP_PORT = 80
const ADDRESS = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::(\d{1,5}))?$/

/**
 * Reads what the operator typed: "192.168.77.10", with ":port" after it if needed. A whole
 * URL copied from a browser ("http://192.168.77.10/#Colors") is accepted too. null when it is
 * not an address.
 *
 * An address in numbers only, never a name like "wled.local": a name has to be looked up
 * before every connection, by a service (mDNS) that is not there on every machine, and a show
 * should not depend on it. The address is the one reserved for the ESP32 on the lights router
 * (docs/network-setup.md).
 */
export function parseWledAddress(text: string): WledAddress | null {
  const bare = text
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/[/?#].*$/, '')
  const match = ADDRESS.exec(bare)
  if (!match) return null
  const parts = match.slice(1, 5).map(Number)
  if (parts.some((part) => part > 255)) return null
  const port = match[5] === undefined ? HTTP_PORT : Number(match[5])
  if (port < 1 || port > 65535) return null
  return { host: parts.join('.'), port }
}

function formatWledAddress({ host, port }: WledAddress): string {
  return port === HTTP_PORT ? host : `${host}:${port}`
}

/**
 * Accepts anything (a hand-edited file, a renderer payload) and returns valid settings: the
 * address in its plain form, or none when what was given is not an address; the height as a
 * whole number inside its limits, or the default when it is not a number.
 */
export function normalizeLightsSettings(raw: unknown): LightsSettings {
  const input = (raw ?? {}) as { address?: unknown; height?: unknown }
  const parsed = typeof input.address === 'string' ? parseWledAddress(input.address) : null
  const { min, max } = LIGHTS_HEIGHT_LIMITS
  return {
    address: parsed ? formatWledAddress(parsed) : DEFAULT_LIGHTS_SETTINGS.address,
    height:
      typeof input.height === 'number' && Number.isFinite(input.height)
        ? Math.min(max, Math.max(min, Math.round(input.height)))
        : DEFAULT_LIGHTS_SETTINGS.height
  }
}

/** The page WLED serves, for an address as the settings hold it. */
export function wledPageUrl(address: string): string {
  return `http://${address}/`
}
