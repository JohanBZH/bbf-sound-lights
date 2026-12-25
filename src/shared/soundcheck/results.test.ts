import { describe, expect, it } from 'vitest'
import {
  dbfsToScore,
  isComplete,
  isTooClose,
  nextEmptyTake,
  rankTakes,
  summarizeVote,
  voteIdFromDate,
  voteLabels
} from './results'
import type { Vote, VoteTake } from '../types/soundcheck'

const scale = { bottomDbfs: -50, topDbfs: -10 }

function take(maxDbfs: number): VoteTake {
  return {
    maxDbfs,
    durationMs: 5000,
    clipped: false,
    deviceKind: 'usb',
    deviceName: 'Nor-Tec',
    recordedAt: '2026-10-19T20:00:00.000Z'
  }
}

function vote(takes: (VoteTake | null)[]): Vote {
  return { id: 'v', createdAt: '2026-10-19T20:00:00.000Z', scale, takes }
}

describe('dbfsToScore', () => {
  it('maps the range linearly onto 0..100', () => {
    expect(dbfsToScore(-50, scale)).toBe(0)
    expect(dbfsToScore(-30, scale)).toBe(50)
    expect(dbfsToScore(-10, scale)).toBe(100)
  })

  it('clamps at 0 but lets a louder crowd go above 100', () => {
    expect(dbfsToScore(-80, scale)).toBe(0)
    expect(dbfsToScore(-6, scale)).toBeCloseTo(110)
  })

  it('returns 0 for a degenerate range instead of dividing by zero', () => {
    expect(dbfsToScore(-20, { bottomDbfs: -10, topDbfs: -10 })).toBe(0)
  })
})

describe('rankTakes', () => {
  it('ranks recorded takes by dBFS, loudest first, with the gap to the winner', () => {
    const ranked = rankTakes(vote([take(-20), null, take(-12.5), take(-30)]))
    expect(ranked.map((r) => r.label)).toEqual([3, 1, 4])
    expect(ranked.map((r) => r.gapDb)).toEqual([0, 7.5, 17.5])
  })

  it('keeps two above-the-scale takes distinct (ranking never uses the score)', () => {
    const ranked = rankTakes(vote([take(-8), take(-5)]))
    expect(ranked[0].label).toBe(2)
    expect(dbfsToScore(-8, scale)).toBeGreaterThan(100)
  })
})

describe('isTooClose', () => {
  it('flags a top-two gap under 1 dB', () => {
    expect(isTooClose(rankTakes(vote([take(-20), take(-20.6)])))).toBe(true)
    expect(isTooClose(rankTakes(vote([take(-20), take(-21.5)])))).toBe(false)
    expect(isTooClose(rankTakes(vote([take(-20), null])))).toBe(false)
  })
})

describe('nextEmptyTake', () => {
  it('returns the first empty take after the given one, wrapping around', () => {
    const v = vote([null, take(-20), null, take(-20)])
    expect(nextEmptyTake(v)).toBe(0)
    expect(nextEmptyTake(v, 0)).toBe(2)
    expect(nextEmptyTake(v, 2)).toBe(0)
  })

  it('returns null once every take is recorded', () => {
    expect(nextEmptyTake(vote([take(-20), take(-21)]), 1)).toBeNull()
  })
})

describe('summarizeVote', () => {
  it('names the winner of a complete vote with its score', () => {
    const summary = summarizeVote(vote([take(-30), take(-20)]))
    expect(summary.complete).toBe(true)
    expect(summary.winner).toEqual({ label: 2, maxDbfs: -20, score: 75 })
  })

  it('has no winner while incomplete', () => {
    const summary = summarizeVote(vote([take(-30), null]))
    expect(isComplete(vote([take(-30), null]))).toBe(false)
    expect(summary.complete).toBe(false)
    expect(summary.winner).toBeNull()
  })
})

describe('voteLabels', () => {
  it('falls back to 1..N when labels are missing, blank or shorter than the takes', () => {
    const v = vote([take(-20), take(-21), take(-22)])
    expect(voteLabels(v)).toEqual(['1', '2', '3'])
    expect(voteLabels({ ...v, labels: ['Crowd', ' ', 'Jury'] })).toEqual(['Crowd', '2', 'Jury'])
  })
})

describe('voteIdFromDate', () => {
  it('produces a filename-safe id', () => {
    expect(voteIdFromDate(new Date('2026-10-19T20:15:30.123Z'))).toBe('2026-10-19T20-15-30-123Z')
  })
})
