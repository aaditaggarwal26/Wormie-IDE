import { describe, expect, it } from 'vitest'
import type { KnowledgeMastery, UnderstandingHistoryEntry } from '@shared/contracts'
import { dueForReview, groupByArea, learningStreakDays, overallMastery, quizAccuracy } from './knowledgeModel'

function entry(completedAt: string, score: number | null): UnderstandingHistoryEntry {
  return { id: completedAt, changeId: 'c', source: 'git_commit', title: 'Change', significance: 'major', score, outcome: 'passed', concepts: [], completedAt }
}

function concept(overrides: Partial<KnowledgeMastery>): KnowledgeMastery {
  return { conceptId: 'x', name: 'X', area: 'react', mastery: 50, attempts: 1, correct: 1, updatedAt: '2026-07-30T10:00:00Z', nextReviewAt: null, reviewIntervalDays: 1, misconceptions: [], evidenceQuizIds: [], ...overrides }
}

describe('knowledge model derivations', () => {
  it('averages overall mastery and hides it with no data', () => {
    expect(overallMastery([])).toBeNull()
    expect(overallMastery([concept({ mastery: 40 }), concept({ mastery: 61 })])).toBe(51)
  })

  it('derives quiz accuracy only from scored entries', () => {
    expect(quizAccuracy([])).toBeNull()
    expect(quizAccuracy([entry('2026-07-30T10:00:00', null)])).toBeNull()
    expect(quizAccuracy([entry('2026-07-30T10:00:00', 80), entry('2026-07-29T10:00:00', 61), entry('2026-07-28T10:00:00', null)])).toBe(71)
  })

  it('counts consecutive-day streaks and keeps them alive through today', () => {
    const now = new Date('2026-07-30T12:00:00')
    expect(learningStreakDays([], now)).toBe(0)
    expect(learningStreakDays([entry('2026-07-30T09:00:00', 90), entry('2026-07-29T22:00:00', 70), entry('2026-07-27T10:00:00', 70)], now)).toBe(2)
    expect(learningStreakDays([entry('2026-07-29T09:00:00', 90)], now)).toBe(1)
    expect(learningStreakDays([entry('2026-07-27T09:00:00', 90)], now)).toBe(0)
  })

  it('lists due concepts oldest-due first and skips unscheduled ones', () => {
    const now = new Date('2026-07-30T12:00:00Z')
    const due = dueForReview([
      concept({ conceptId: 'later', nextReviewAt: '2026-08-02T00:00:00Z' }),
      concept({ conceptId: 'old', nextReviewAt: '2026-07-25T00:00:00Z' }),
      concept({ conceptId: 'never', nextReviewAt: null }),
      concept({ conceptId: 'recent', nextReviewAt: '2026-07-29T00:00:00Z' })
    ], now)
    expect(due.map((item) => item.conceptId)).toEqual(['old', 'recent'])
  })

  it('groups by concept area, hides empty areas, and sorts weakest first', () => {
    const areas = [{ id: 'react', name: 'React' }, { id: 'ipc', name: 'IPC' }, { id: 'sql', name: 'SQL' }]
    const groups = groupByArea([
      concept({ conceptId: 'hooks', area: 'react', mastery: 80 }),
      concept({ conceptId: 'render', area: 'react', mastery: 30 }),
      concept({ conceptId: 'chan', area: 'ipc', mastery: 55 }),
      concept({ conceptId: 'mystery', area: 'unmapped-area', mastery: 10 })
    ], areas)
    expect(groups.map((group) => group.id)).toEqual(['react', 'ipc', 'other'])
    expect(groups[0].concepts.map((item) => item.conceptId)).toEqual(['render', 'hooks'])
    expect(groups[2].concepts[0].conceptId).toBe('mystery')
  })
})
