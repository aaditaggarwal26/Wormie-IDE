import { describe, expect, it } from 'vitest'
import { decayedMastery, nextReviewIntervalDays, reviewDateFrom } from './review'

const DAY_MS = 86_400_000

describe('nextReviewIntervalDays', () => {
  it('climbs the ladder on a passed review and caps at thirty days', () => {
    expect(nextReviewIntervalDays(0, true)).toBe(1)
    expect(nextReviewIntervalDays(1, true)).toBe(3)
    expect(nextReviewIntervalDays(3, true)).toBe(7)
    expect(nextReviewIntervalDays(7, true)).toBe(14)
    expect(nextReviewIntervalDays(14, true)).toBe(30)
    expect(nextReviewIntervalDays(30, true)).toBe(30)
  })

  it('resets to one day after a failed review', () => {
    expect(nextReviewIntervalDays(14, false)).toBe(1)
    expect(nextReviewIntervalDays(0, false)).toBe(1)
  })
})

describe('reviewDateFrom', () => {
  it('schedules the review the configured number of days out', () => {
    expect(reviewDateFrom('2026-07-30T00:00:00.000Z', 3)).toBe('2026-08-02T00:00:00.000Z')
  })
})

describe('decayedMastery', () => {
  const now = Date.parse('2026-07-30T00:00:00.000Z')
  const daysAgo = (days: number): string => new Date(now - days * DAY_MS).toISOString()

  it('leaves mastery untouched before the review is due', () => {
    expect(decayedMastery(80, daysAgo(-2), now)).toBe(80)
    expect(decayedMastery(80, null, now)).toBe(80)
  })

  it('decays two points per overdue day toward fifty', () => {
    expect(decayedMastery(80, daysAgo(5), now)).toBe(70)
    expect(decayedMastery(90, daysAgo(400), now)).toBe(50)
  })

  it('floors weak mastery at thirty', () => {
    expect(decayedMastery(40, daysAgo(3), now)).toBe(34)
    expect(decayedMastery(40, daysAgo(400), now)).toBe(30)
  })

  it('ignores unparsable review dates', () => {
    expect(decayedMastery(80, 'not-a-date', now)).toBe(80)
  })
})
