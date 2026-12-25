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

export function isTooClose(ranked: RankedTake[]): boolean {
  return ranked.length >= 2 && ranked[1].gapDb < TOO_CLOSE_DB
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
