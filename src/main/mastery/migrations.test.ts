import { describe, expect, it } from 'vitest'
import { MASTERY_SCHEMA_VERSION, migrateMasteryState } from './migrations'

const NOW = '2026-07-19T12:00:00.000Z'

const at = (index: number, day: string) => ({
  id: `ev-${index}`, dedupeKey: `dk-${index}`, conceptId: 'concept-a', source: 'change_understanding',
  assessmentId: `quiz-${index}`, questionId: `q-${index}`, independenceGroup: `change_understanding:quiz-${index}:q-${index}`,
  attempt: 1, score: 1, difficulty: 'medium', format: 'multiple_choice', occurredAt: `${day}T00:00:00.000Z`
})

describe('mastery migrations', () => {
  it('imports legacy mastery without treating it as high-confidence current evidence', () => {
    const migrated = migrateMasteryState(undefined, [{
      conceptId: 'auth', name: 'JWTs', mastery: 74, attempts: 5, correct: 4,
      updatedAt: '2026-07-01T00:00:00.000Z', evidenceQuizIds: ['quiz-1', 'quiz-2']
    }], NOW)
    const evidence = Object.values(migrated.profile.evidence)
    expect(evidence).toHaveLength(2)
    expect(evidence.every((item) => item.conceptId === 'authentication.tokens')).toBe(true)
    expect(evidence.every((item) => item.source === 'legacy_import')).toBe(true)
    expect(migrated.profile.concepts['authentication.tokens'].confidence).toBeLessThan(0.35)
  })

  it('normalizes corrupt restored records instead of shallowly trusting them', () => {
    const migrated = migrateMasteryState({ schemaVersion: 1, profile: { evidence: { bad: { id: 12 } }, concepts: null } }, [], NOW)
    expect(migrated.schemaVersion).toBe(MASTERY_SCHEMA_VERSION)
    expect(migrated.profile.evidence).toEqual({})
    expect(migrated.profile.concepts).toEqual({})
  })

  it('rebuilds projections from raw evidence when the stored schema is old, and dates history by occurrence', () => {
    for (const stored of [{ schemaVersion: 1 }, {}]) {
      // Out of order on purpose: the rebuild has to replay chronologically, not in key order.
      const migrated = migrateMasteryState({ ...stored, profile: { evidence: { c: at(2, '2026-03-01'), a: at(0, '2026-01-01'), b: at(1, '2026-02-01') } } }, [], NOW)
      expect(migrated.schemaVersion).toBe(MASTERY_SCHEMA_VERSION)
      const concept = migrated.profile.concepts['concept-a']
      expect(Object.keys(migrated.profile.evidence).sort()).toEqual(['ev-0', 'ev-1', 'ev-2'])
      expect(migrated.profile.dedupeKeys).toEqual({ 'dk-0': 'ev-0', 'dk-1': 'ev-1', 'dk-2': 'ev-2' })
      expect(concept.evidenceIds).toEqual(['ev-0', 'ev-1', 'ev-2'])
      expect(concept.scoreHistory.map((point) => point.at)).toEqual(['2026-01-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z', '2026-03-01T00:00:00.000Z'])
    }
  })

  it('carries a current-schema profile through untouched instead of re-deriving it', () => {
    const rebuilt = migrateMasteryState({ profile: { evidence: { a: at(0, '2026-01-01') } } }, [], NOW)
    const carried = migrateMasteryState({ ...rebuilt, schemaVersion: MASTERY_SCHEMA_VERSION }, [], NOW)
    expect(carried.profile).toEqual(rebuilt.profile)
  })

  it('falls back to the rebuild when a current-schema profile is damaged', () => {
    const damaged = migrateMasteryState({ schemaVersion: MASTERY_SCHEMA_VERSION, profile: { evidence: { a: at(0, '2026-01-01'), bad: { id: 12 } }, concepts: { 'concept-a': { mastery: 'nonsense' } } } }, [], NOW)
    expect(Object.keys(damaged.profile.evidence)).toEqual(['ev-0'])
    expect(damaged.profile.concepts['concept-a'].mastery).toBeTypeOf('number')
  })
})
