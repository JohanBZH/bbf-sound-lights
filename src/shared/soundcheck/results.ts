import type { ScaleRange, Vote, VoteTake } from '../types/soundcheck'

// Two crowds closer than this are indistinguishable in practice: mic placement alone moves a
// measurement that much (FR22).
export const TOO_CLOSE_DB = 1

export const MIN_TAKES = 2

/** Editable display labels for each take, defaulting to "1".."N" (also for old vote files). */
export function voteLabels(vote: Vote): string[] {
  return vote.takes.map((_, index) => {
    const label = vote.labels?.[index]?.trim()
    return label ? label : String(index + 1)
  })
}

/**
 * Display transform only (FR23): linear in dB, clamped at 0, deliberately not clamped at 100.
 * Never use it for ranking -- two scores above the top of the scale stay distinct in dBFS.
 */
export function dbfsToScore(dbfs: number, scale: ScaleRange): number {
  const span = scale.topDbfs - scale.bottomDbfs
  if (span <= 0) return 0
  return Math.max(0, ((dbfs - scale.bottomDbfs) / span) * 100)
}

export interface RankedTake {
  label: number
  take: VoteTake
  // Positive dB distance below the winner (0 for the winner).
  gapDb: number
}

/** Recorded takes, loudest first, ranked on stored dBFS only. */
export function rankTakes(vote: Vote): RankedTake[] {
  const recorded = vote.takes
    .map((take, index) => ({ label: index + 1, take }))
    .filter((entry): entry is { label: number; take: VoteTake } => entry.take !== null)
    .sort((a, b) => b.take.maxDbfs - a.take.maxDbfs)
  const top = recorded[0]?.take.maxDbfs ?? 0
  return recorded.map((entry) => ({ ...entry, gapDb: top - entry.take.maxDbfs }))
}

export function isComplete(vote: Vote): boolean {
  return vote.takes.length > 0 && vote.takes.every((take) => take !== null)
}

/**
 * The takes that cannot be told apart from the loudest one: a single take when the choice is
 * clear, several when it is shared. `ranked` is the result of rankTakes.
 */
export function leadingTakes(ranked: RankedTake[]): RankedTake[] {
  return ranked.filter((entry) => entry.gapDb < TOO_CLOSE_DB)
}

export function isTooClose(ranked: RankedTake[]): boolean {
  return leadingTakes(ranked).length >= 2
}

/**
 * Display transform only: how full each take's bar is on the audience screen, from 0 to 1
 * (null for a take not recorded yet). Linear in dB from the bottom of the scale, like
 * dbfsToScore. Unlike a score, a bar cannot go past full: when a crowd is louder than the top
 * of the scale, the loudest take becomes the full bar and the others are drawn against it,
 * so two takes above the scale still show a difference.
 */
export function barLevels(vote: Vote): (number | null)[] {
  const recorded = vote.takes.flatMap((take) => (take === null ? [] : [take.maxDbfs]))
  const full = Math.max(vote.scale.topDbfs, ...recorded)
  const span = full - vote.scale.bottomDbfs
  return vote.takes.map((take) => {
    if (take === null) return null
    if (span <= 0) return 0
    return Math.min(1, Math.max(0, (take.maxDbfs - vote.scale.bottomDbfs) / span))
  })
}

/** First take without a result, or null when every take is recorded. */
export function nextEmptyTake(vote: Vote, after = -1): number | null {
  const count = vote.takes.length
  for (let offset = 1; offset <= count; offset++) {
    const index = (after + offset + count) % count
    if (vote.takes[index] === null) return index
  }
  return null
}

export interface VoteSummary {
  id: string
  createdAt: string
  takeCount: number
  complete: boolean
  winner: { label: number; maxDbfs: number; score: number } | null
}

export function summarizeVote(vote: Vote): VoteSummary {
  const complete = isComplete(vote)
  const best = complete ? rankTakes(vote)[0] : undefined
  return {
    id: vote.id,
    createdAt: vote.createdAt,
    takeCount: vote.takes.length,
    complete,
    winner: best
      ? {
          label: best.label,
          maxDbfs: best.take.maxDbfs,
          score: dbfsToScore(best.take.maxDbfs, vote.scale)
        }
      : null
  }
}

/** ISO timestamp with the characters that are not filename-safe on every OS replaced. */
export function voteIdFromDate(date: Date): string {
  return date.toISOString().replace(/[:.]/g, '-')
}
