import { TARGET_FADE_POINTS } from '../../../shared/types/target'

// The colours of the "Cible" gauge: green in the target, then yellow, orange and red as the
// volume leaves it. One table for the two things that use them, so they cannot disagree: the
// colour of the gauge right now (heatColour) and the scale painted behind it (heatGradient).

type Rgb = readonly [number, number, number]

// From inside the band (heat 0) to fully out (heat 1), evenly spaced.
const HEAT_COLOURS: readonly Rgb[] = [
  [58, 190, 92], // green
  [240, 208, 56], // yellow
  [240, 134, 38], // orange
  [214, 46, 40] // red
]

const STEPS = HEAT_COLOURS.length - 1

const css = ([red, green, blue]: Rgb): string => `rgb(${red} ${green} ${blue})`

/** The gauge's colour for a heat from 0 (in the target) to 1 (far from it). */
export function heatColour(heat: number): string {
  const position = Math.min(1, Math.max(0, heat)) * STEPS
  const index = Math.min(Math.floor(position), STEPS - 1)
  const share = position - index
  const from = HEAT_COLOURS[index]
  const to = HEAT_COLOURS[index + 1]
  // A straight line between two neighbours, channel by channel: what a CSS gradient does
  // between two of its stops, so a level is painted the colour the scale has at that height.
  const blend = (channel: 0 | 1 | 2): number =>
    Math.round(from[channel] + (to[channel] - from[channel]) * share)
  return css([blend(0), blend(1), blend(2)])
}

/**
 * The whole scale as a CSS gradient along the gauge: red, orange, yellow, green across the
 * band, then yellow, orange, red. `low` and `high` are the band's edges from 0 to 1. Stops
 * that fall outside the gauge are legal: the gradient is simply cut there.
 */
export function heatGradient(low: number, high: number, direction: 'to top' | 'to right'): string {
  const fade = TARGET_FADE_POINTS / 100
  const stop = (colour: Rgb, at: number): string => `${css(colour)} ${(at * 100).toFixed(2)}%`
  const below = HEAT_COLOURS.map((colour, i) => stop(colour, low - (fade * i) / STEPS)).reverse()
  const above = HEAT_COLOURS.map((colour, i) => stop(colour, high + (fade * i) / STEPS))
  return `linear-gradient(${direction}, ${[...below, ...above].join(', ')})`
}
