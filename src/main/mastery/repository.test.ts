import { describe, expect, it } from 'vitest'
import type { MasteryEvidence } from '../../shared/contracts'
import { MASTERY_SCHEMA_VERSION } from './migrations'
import { applyEvidence } from './model'
import { createEmptyMasteryState, MasteryRepository } from './repository'

function evidenceAt(index: number, occurredAt: string): MasteryEvidence {
  return {
    id: `ev-${index}`, dedupeKey: `dk-${index}`, conceptId: 'concept-a', source: 'change_understanding',
    assessmentId: `quiz-${index}`, questionId: `q-${index}`, independenceGroup: `change_understanding:quiz-${index}:q-${index}`,
    attempt: 1, score: index % 2 === 0 ? 1 : 0.4, difficulty: 'medium', format: 'multiple_choice', occurredAt
  }
}

class MemoryStorage {
  value: unknown
  get(): unknown { return this.value }
  set(_key: string, value: unknown): void { this.value = value }
}

describe('MasteryRepository', () => {
  it('persists immutable updates and restores them after restart', () => {
    const storage = new MemoryStorage()
    const first = new MasteryRepository(storage)
    first.update((state) => ({ ...state, deviceId: 'device-test' }))
    expect(new MasteryRepository(storage).read().deviceId).toBe('device-test')
  })

  it('returns clones and initializes a versioned device-wide profile', () => {
    const repository = new MasteryRepository(new MemoryStorage())
    const read = repository.read()
    read.deviceId = 'mutated'
    expect(repository.read().deviceId).not.toBe('mutated')
    expect(createEmptyMasteryState('device-test').schemaVersion).toBe(MASTERY_SCHEMA_VERSION)
  })

  it('keeps every score history point at the time it was recorded instead of collapsing them onto the last write', () => {
    const storage = new MemoryStorage()
    const repository = new MasteryRepository(storage)
    const stamps = Array.from({ length: 8 }, (_, index) => new Date(Date.UTC(2026, 0, 1) + index * 7 * 86_400_000).toISOString())
    stamps.forEach((at, index) => {
      repository.update((state) => ({ ...state, profile: applyEvidence(state.profile, evidenceAt(index, at), at) }))
    })
    const history = repository.read().profile.concepts['concept-a'].scoreHistory
    expect(history).toHaveLength(8)
    expect(history.map((point) => point.at)).toEqual(stamps)

    // A restart re-reads the persisted bytes; the distinct stamps have to survive that too.
    expect(new MasteryRepository(storage).read().profile.concepts['concept-a'].scoreHistory.map((point) => point.at)).toEqual(stamps)
  })
})
