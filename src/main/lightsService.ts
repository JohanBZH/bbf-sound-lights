import { promises as fs } from 'fs'
import type { LightLinkStatus, LightsSettings } from '../shared/types/lights'
import { normalizeLightsSettings, parseWledAddress } from '../shared/lights/lightsSettings'
import { serialized, writeJsonAtomic } from './jsonFile'
import { askWled } from './wledStatus'

/** Never fails: a missing or damaged file gives the defaults. */
export async function readLightsSettings(filePath: string): Promise<LightsSettings> {
  try {
    return normalizeLightsSettings(JSON.parse(await fs.readFile(filePath, 'utf-8')))
  } catch {
    return normalizeLightsSettings(null)
  }
}

/** Writes valid settings whatever it is given, and returns what was written. */
export async function writeLightsSettings(filePath: string, raw: unknown): Promise<LightsSettings> {
  const settings = normalizeLightsSettings(raw)
  await serialized(filePath, () => writeJsonAtomic(filePath, settings))
  return settings
}

/**
 * Main-process side of the lights: holds the address of the WLED device and answers "is it
 * there?". The page that shows WLED's interface asks before it displays it, and keeps asking,
 * so a device that is off or out of range is a line of text and not a browser error page.
 *
 * The question is asked from here and not from the page because the page's security policy
 * only lets it talk to the app itself.
 */
export class LightsService {
  private settings: LightsSettings | null = null
  private loading: Promise<LightsSettings> | null = null
  // The question on its way to the device, if any. Whoever asks meanwhile gets its answer:
  // the ESP32 has little memory and serves requests in parallel badly, and WLED's own page,
  // once shown, already keeps it busy.
  private asking: { address: string; answer: Promise<LightLinkStatus> } | null = null

  constructor(private readonly settingsPath: string) {}

  async getSettings(): Promise<LightsSettings> {
    if (this.settings) return this.settings
    // One read of the file, shared by everyone who asks before it is done. Two reads would
    // each bring back what is on disk, and the second to finish would put it over a change
    // made in between.
    this.loading ??= readLightsSettings(this.settingsPath)
    const loaded = await this.loading
    this.settings ??= loaded
    return this.settings
  }

  /**
   * Changes the fields given and keeps the others: the address and the height are set from
   * two different places on screen, and neither knows the other's value.
   */
  async setSettings(patch: unknown): Promise<LightsSettings> {
    await this.getSettings()
    const changes = typeof patch === 'object' && patch !== null ? patch : {}
    // Two changes asked at the same moment must both be kept. So the settings are read from
    // memory here, after the wait and in the same breath as they are replaced (a copy taken
    // before the wait could already be out of date), and they are replaced before the file is
    // written, so that the next change builds on this one.
    this.settings = normalizeLightsSettings({ ...this.settings, ...changes })
    return writeLightsSettings(this.settingsPath, this.settings)
  }

  /** null: no address has been entered. Never rejects: a device that is away is an answer. */
  async status(): Promise<LightLinkStatus | null> {
    const { address } = await this.getSettings()
    const target = parseWledAddress(address)
    if (!target) return null
    if (this.asking?.address === address) return this.asking.answer
    const asking = { address, answer: askWled(target) }
    this.asking = asking
    try {
      return await asking.answer
    } finally {
      // Unless the address changed meanwhile and another question took the place.
      if (this.asking === asking) this.asking = null
    }
  }
}
