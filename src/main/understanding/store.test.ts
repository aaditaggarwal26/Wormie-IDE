import { describe, expect, it } from 'vitest'
import { defaultUnderstandingSettings } from './significance'
import { createEmptyUnderstandingState, migrateUnderstandingState, UnderstandingRepository, type PrivateQuestionCrypto, type StoredGate } from './store'

class MemoryStorage {
  value: unknown
  get(): unknown { return this.value }
  set(_key: string, value: unknown): void { this.value = value }
}

const DAY_MS = 86_400_000

function storedGate(id: string, overrides: Partial<StoredGate> = {}): StoredGate {
  const question = { id: `${id}:0`, type: 'true_false' as const, conceptId: 'auth', prompt: 'Does the change restrict cookie access?', difficulty: 'easy' as const, sourceReferences: [{ path: 'src/auth/session.ts' }] }
  return {
    quiz: {
      id, changeId: `change-${id}`, source: 'ai_proposal', fingerprint: 'fp', diffFingerprint: 'fp', quizVersion: 1, promptVersion: 'test-v1', modelIdentifier: 'test-model',
      title: 'Protect session handling', summary: 'Cookies are hardened.', whyThisMatters: 'Security boundary.', flowSummary: 'Request -> cookie.', risks: [],
      concepts: [{ id: 'auth', name: 'Cookie security', summary: 'Cookie boundaries.' }], questions: [question],
      passingScore: 80, estimatedMinutes: 2, significance: { level: 'major', score: 60, triggerReasons: [], changedFiles: [], detectedConcepts: [], riskFactors: [], recommendedQuizDepth: 'standard', quizRequired: true, additions: 1, deletions: 0 },
      createdAt: '2026-07-01T00:00:00.000Z', updatedAt: '2026-07-01T00:00:00.000Z'
    },
    privateQuestions: [{ ...question, correctAnswer: true, explanation: 'Yes, httpOnly restricts script access.', weight: 1 }],
    draftAnswers: {},
    state: 'required',
    lastResult: null,
    attempt: 0,
    startedAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
    ...overrides
  }
}

describe('UnderstandingRepository', () => {
  it('migrates missing and legacy state to current defaults', () => {
    expect(migrateUnderstandingState(undefined)).toEqual(createEmptyUnderstandingState())
    const migrated = migrateUnderstandingState({ schemaVersion: 0, history: [] })
    expect(migrated.schemaVersion).toBe(2)
    expect(migrated.settings).toEqual(defaultUnderstandingSettings)
    expect(migrated.classroomHistory).toEqual({})
    expect(migrated.classroomMastery).toEqual({})
  })

  it('persists and restores state through the existing key-value abstraction', () => {
    const storage = new MemoryStorage()
    const first = new UnderstandingRepository(storage)
    first.update((state) => ({ ...state, settings: { ...state.settings, passingScore: 90 } }))
    const restored = new UnderstandingRepository(storage)
    expect(restored.read().settings.passingScore).toBe(90)
  })

  it('normalizes unsafe persisted setting ranges', () => {
    const storage = new MemoryStorage()
    storage.value = { ...createEmptyUnderstandingState(), settings: { ...defaultUnderstandingSettings, passingScore: 1000, minimumQuestions: 9, maximumQuestions: 2 } }
    const state = new UnderstandingRepository(storage).read()
    expect(state.settings.passingScore).toBe(100)
    expect(state.settings.minimumQuestions).toBeLessThanOrEqual(state.settings.maximumQuestions)
  })

  it('drops malformed gates and history entries instead of crashing later reads', () => {
    const migrated = migrateUnderstandingState({
      ...createEmptyUnderstandingState(),
      gates: {
        good: storedGate('good'),
        quizless: { draftAnswers: {}, state: 'required', attempt: 0 },
        gradeless: { ...storedGate('gradeless'), privateQuestions: [] }
      },
      history: [
        { id: 'h1', changeId: 'c1', source: 'ai_proposal', title: 'Ok', significance: 'major', score: 90, outcome: 'passed', concepts: ['auth'], completedAt: '2026-07-01T00:00:00.000Z' },
        { id: 'h2', outcome: 'passed' },
        'junk'
      ]
    })
    expect(Object.keys(migrated.gates)).toEqual(['good'])
    expect(migrated.history).toHaveLength(1)
    expect(migrated.history[0].id).toBe('h1')
  })

  it('expires resolved gates after seven days while keeping unresolved work', () => {
    const recent = new Date(Date.now() - DAY_MS).toISOString()
    const stale = new Date(Date.now() - 8 * DAY_MS).toISOString()
    const migrated = migrateUnderstandingState({
      ...createEmptyUnderstandingState(),
      gates: {
        stalePassed: storedGate('stalePassed', { state: 'passed', updatedAt: stale }),
        freshPassed: storedGate('freshPassed', { state: 'passed', updatedAt: recent }),
        staleInProgress: storedGate('staleInProgress', { state: 'in_progress', updatedAt: stale })
      }
    })
    expect(migrated.gates.stalePassed).toBeUndefined()
    expect(migrated.gates.freshPassed).toBeDefined()
    expect(migrated.gates.staleInProgress).toBeDefined()
  })

  it('caps stored gates at the fifty most recently updated', () => {
    const gates = Object.fromEntries(Array.from({ length: 55 }, (_, index) => {
      const id = `gate-${String(index).padStart(2, '0')}`
      return [id, storedGate(id, { updatedAt: new Date(Date.now() - index * 60_000).toISOString() })]
    }))
    const migrated = migrateUnderstandingState({ ...createEmptyUnderstandingState(), gates })
    expect(Object.keys(migrated.gates)).toHaveLength(50)
    expect(migrated.gates['gate-00']).toBeDefined()
    expect(migrated.gates['gate-54']).toBeUndefined()
  })

  it('re-keys legacy mastery records by concept area and merges duplicates weighted by attempts', () => {
    const migrated = migrateUnderstandingState({
      ...createEmptyUnderstandingState(),
      mastery: {
        'cookie-security': { conceptId: 'cookie-security', name: 'Cookie security', mastery: 60, attempts: 3, correct: 2, updatedAt: '2026-07-01T00:00:00.000Z', evidenceQuizIds: ['quiz-a'] },
        'session-auth': { conceptId: 'session-auth', name: 'Session authentication', mastery: 80, attempts: 1, correct: 1, updatedAt: '2026-07-02T00:00:00.000Z', evidenceQuizIds: ['quiz-b'] },
        broken: { name: 'No score' }
      }
    })
    expect(Object.keys(migrated.mastery)).toEqual(['authentication'])
    const merged = migrated.mastery.authentication
    expect(merged.conceptId).toBe('authentication')
    expect(merged.name).toBe('Authentication')
    expect(merged.mastery).toBe(65)
    expect(merged.attempts).toBe(4)
    expect(merged.correct).toBe(3)
    expect(merged.evidenceQuizIds).toEqual(expect.arrayContaining(['quiz-a', 'quiz-b']))
    expect(merged.nextReviewAt).toBeNull()
    expect(merged.reviewIntervalDays).toBe(0)
    expect(merged.misconceptions).toEqual([])
  })

  it('encrypts private questions at rest and restores them through injected crypto', () => {
    const crypto: PrivateQuestionCrypto = {
      isAvailable: () => true,
      encrypt: (plaintext) => `enc:${Buffer.from(plaintext, 'utf8').toString('base64')}`,
      decrypt: (ciphertext) => Buffer.from(ciphertext.slice(4), 'base64').toString('utf8')
    }
    const storage = new MemoryStorage()
    const repository = new UnderstandingRepository(storage, crypto)
    repository.update((state) => ({ ...state, gates: { 'quiz-1': storedGate('quiz-1', { updatedAt: new Date().toISOString() }) } }))
    const persisted = JSON.stringify(storage.value)
    expect(persisted).not.toContain('correctAnswer')
    expect(persisted).not.toContain('httpOnly restricts script access')
    expect(persisted).toContain('encryptedPrivateQuestions')
    const restored = new UnderstandingRepository(storage, crypto).read().gates['quiz-1']
    expect(restored.privateQuestions[0].correctAnswer).toBe(true)
    expect(restored.privateQuestions[0].explanation).toMatch(/script access/)
  })

  it('keeps plaintext behavior when encryption is unavailable', () => {
    const crypto: PrivateQuestionCrypto = {
      isAvailable: () => false,
      encrypt: () => { throw new Error('unavailable') },
      decrypt: () => { throw new Error('unavailable') }
    }
    const storage = new MemoryStorage()
    new UnderstandingRepository(storage, crypto).update((state) => ({ ...state, gates: { 'quiz-1': storedGate('quiz-1', { updatedAt: new Date().toISOString() }) } }))
    expect(JSON.stringify(storage.value)).toContain('correctAnswer')
    expect(new UnderstandingRepository(storage, crypto).read().gates['quiz-1'].privateQuestions).toHaveLength(1)
  })
})
