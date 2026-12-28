import type { LightLinkStatus, Rgb } from '../shared/types/lights'

/**
 * What carries colours to the fixtures. One implementation per transport (WLED over Wi-Fi
 * today; a USB-DMX interface or an sACN node are the alternatives of the lights
 * specification, section 3.5). The rest of the app only knows this interface.
 */
export interface LightDriver {
  /**
   * Sends one frame: a colour per fixture, in the order of the rig. Fire and forget: it never
   * throws and never waits, and a frame that gets lost is simply replaced by the next one.
   */
  show(frame: readonly Rgb[]): void
  /** Asks the device whether it is there. Never rejects: "no" is an answer. */
  status(): Promise<LightLinkStatus>
  close(): Promise<void>
}
