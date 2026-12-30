// Lights: an ESP32 running WLED, on the lights network. Shared between main (which asks the
// device whether it is there), preload and renderer.

export interface LightsSettings {
  // Where WLED answers: an IPv4 address, with ":port" after it when the port is not 80.
  // Empty until the operator has entered one.
  address: string
  // How tall the lights are on screen, in pixels: what the operator last dragged them to.
  height: number
}

// The lights start a little taller than the pads they replace.
export const DEFAULT_LIGHTS_SETTINGS: LightsSettings = { address: '', height: 420 }

// Never so small that WLED's page is unusable. The upper limit only keeps a hand-edited file
// sane: on screen the height is further held to what the window can give.
export const LIGHTS_HEIGHT_LIMITS = { min: 160, max: 4000 } as const

// What a WLED device says about itself (GET /json/info), reduced to what the app shows.
export interface WledInfo {
  version: string
  name: string
  // Wi-Fi signal quality as WLED rates it, 0 to 100; null when it does not say.
  signal: number | null
}

export type LightLinkStatus =
  | { reachable: true; device: WledInfo }
  // `error` is a short reason meant for the status readout.
  | { reachable: false; error: string }
