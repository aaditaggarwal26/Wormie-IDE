const DAY_MS = 86_400_000

const reviewLadder = [1, 3, 7, 14, 30]

export function nextReviewIntervalDays(currentDays: number, passed: boolean): number {
  if (!passed) return 1
  return reviewLadder.find((step) => step > currentDays) ?? 30
}

export function reviewDateFrom(fromIso: string, intervalDays: number): string {
  return new Date(Date.parse(fromIso) + intervalDays * DAY_MS).toISOString()
}

// Decay-on-read: overdue mastery drops 2 points per day — down to 50 when it started above
// (staleness erodes proven strength), and down to a floor of 30 when it was already weak.
// ponytail: decay-on-read only, add a scheduler when a real review queue exists
export function decayedMastery(mastery: number, nextReviewAt: string | null, nowMs: number): number {
  if (!nextReviewAt) return mastery
  const overdueDays = Math.floor((nowMs - Date.parse(nextReviewAt)) / DAY_MS)
  if (!Number.isFinite(overdueDays) || overdueDays <= 0) return mastery
  const floor = mastery >= 50 ? 50 : 30
  return Math.max(floor, mastery - overdueDays * 2)
}
