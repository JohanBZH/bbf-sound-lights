/** A height brought inside its limits. A maximum below the minimum gives the minimum. */
export function clampHeight(height: number, min: number, max: number): number {
  return Math.round(Math.max(min, Math.min(max, height)))
}
