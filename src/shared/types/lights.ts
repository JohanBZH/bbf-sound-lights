// Lights. Shared between main (the driver that owns the connection), preload and renderer.

// One colour, each part from 0 to 255.
export type Rgb = readonly [red: number, green: number, blue: number]

// What a WLED device says about itself (GET /json/info), reduced to what the app shows.
export interface WledInfo {
  version: string
  name: string
  // How many LEDs the device drives. With WLED's DMX output each spot is one LED.
  ledCount: number
  // Wi-Fi signal quality as WLED rates it, 0 to 100; null when it does not say.
  signal: number | null
  // True while WLED is showing colours streamed to it instead of its own look.
  live: boolean
}

export type LightLinkStatus =
  | { reachable: true; device: WledInfo }
  // `error` is a short reason meant for the status readout.
  | { reachable: false; error: string }
