import { describe, it, expect } from 'vitest'
import { heatColour, heatGradient } from './targetColours'

const GREEN = 'rgb(58 190 92)'
const YELLOW = 'rgb(240 208 56)'
const ORANGE = 'rgb(240 134 38)'
const RED = 'rgb(214 46 40)'

describe('heatColour', () => {
  it('is green in the target and red far from it, through yellow and orange', () => {
    expect(heatColour(0)).toBe(GREEN)
    expect(heatColour(1 / 3)).toBe(YELLOW)
    expect(heatColour(2 / 3)).toBe(ORANGE)
    expect(heatColour(1)).toBe(RED)
  })

  it('blends two neighbours in between', () => {
    // Half way from green to yellow.
    expect(heatColour(1 / 6)).toBe('rgb(149 199 74)')
  })

  it('stays inside its two ends', () => {
    expect(heatColour(-3)).toBe(GREEN)
    expect(heatColour(7)).toBe(RED)
  })
})

describe('heatGradient', () => {
  it('paints green across the band and reaches red 8 points away on each side', () => {
    expect(heatGradient(0.4, 0.6, 'to top')).toBe(
      'linear-gradient(to top, ' +
        `${RED} 32.00%, ${ORANGE} 34.67%, ${YELLOW} 37.33%, ${GREEN} 40.00%, ` +
        `${GREEN} 60.00%, ${YELLOW} 62.67%, ${ORANGE} 65.33%, ${RED} 68.00%)`
    )
  })

  it('keeps the stops that fall off the gauge, for a band at one end', () => {
    const gradient = heatGradient(0, 0.1, 'to right')
    expect(gradient).toContain(`${RED} -8.00%`)
    expect(gradient).toContain(`${GREEN} 0.00%`)
  })
})
