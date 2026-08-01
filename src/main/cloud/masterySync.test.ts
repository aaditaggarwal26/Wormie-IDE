import { describe, expect, it } from 'vitest'
import { buildMasteryEvents, MasterySyncQueue, type MasterySyncEvent } from './masterySync'
import { canonicalConcepts } from '../mastery/catalog'
import { KnowledgeGraph } from '../mastery/graph'
import { MasteryRepository } from '../mastery/repository'
import { MasteryService } from '../mastery/service'
import { projectConcept } from '../mastery/model'

class MemoryStorage {
  value: unknown
  get(): unknown { return this.value }
  set(_key: string, value: unknown): void { this.value = value }
}

const event: MasterySyncEvent = {
  eventKey: 'class:user:quiz:1',
  classroomId: '11111111-1111-4111-8111-111111111111',
  studentId: '22222222-2222-4222-8222-222222222222',
  assignmentId: '33333333-3333-4333-8333-333333333333',
  quizId: '44444444-4444-4444-8444-444444444444',
  attempt: 1,
  score: 80,
  passed: true,
  source: 'ai_proposal',
  title: 'Sessions',
  completedAt: '2026-07-19T00:00:00.000Z',
  concepts: [{ conceptId: 'auth', name: 'Authentication', mastery: 72, attempts: 2, correct: 1, updatedAt: '2026-07-19T00:00:00.000Z' }]
}

describe('MasterySyncQueue', () => {
  it('ignores corrupt persistence and deduplicates events', () => {
    const storage = new MemoryStorage()
    storage.value = { schemaVersion: 99, items: [{ secret: true }] }
    const queue = new MasterySyncQueue(storage)
    queue.enqueue(event)
    queue.enqueue(event)
    expect(queue.pendingCount()).toBe(1)
  })

  it('retains failed events and removes successful retries', async () => {
    const queue = new MasterySyncQueue(new MemoryStorage())
    queue.enqueue(event)
    await queue.flush(async () => { throw new Error('offline') })
    expect(queue.pendingCount()).toBe(1)
    await queue.flush(async () => undefined)
    expect(queue.pendingCount()).toBe(0)
  })
})

const CLASSROOM = '11111111-1111-4111-8111-111111111111'
const STUDENT = '22222222-2222-4222-8222-222222222222'
const QUIZ = '44444444-4444-4444-8444-444444444444'
const NOW = '2026-07-19T12:00:00.000Z'

function profileWith(records: Array<{ assessmentId: string; attempt: number; score: number; at?: string }>) {
  const repository = new MasteryRepository(new MemoryStorage(), [], NOW)
  let clock = NOW
  const service = new MasteryService(repository, new KnowledgeGraph(canonicalConcepts), () => clock)
  for (const record of records) {
    clock = record.at ?? NOW
    service.recordAssessment({
      source: 'change_understanding', assessmentId: record.assessmentId, attempt: record.attempt,
      answers: [{ questionId: 'q1', conceptId: 'IPC security', score: record.score, difficulty: 'hard' as const, format: 'short_answer' as const }]
    })
  }
  return repository.read().profile
}

describe('buildMasteryEvents', () => {
  it('emits one event per assessment attempt with the learner model concept id, mastery and counts', () => {
    const events = buildMasteryEvents(profileWith([{ assessmentId: QUIZ, attempt: 1, score: 1 }]), { classroomId: CLASSROOM, studentId: STUDENT, since: null, now: NOW })
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ quizId: QUIZ, attempt: 1, score: 100, passed: true, source: 'change_understanding', assignmentId: null })
    expect(events[0].eventKey).toBe(`${CLASSROOM}:${QUIZ}:1`)
    // The queue validates the exact jsonb payload record_classroom_mastery_event reads.
    expect(() => new MasterySyncQueue(new MemoryStorage()).enqueue(events[0])).not.toThrow()
    // Catalog vocabulary, not the gate's 20-area domain enum.
    expect(events[0].concepts).toEqual([{ conceptId: 'ipc.validation', name: 'IPC validation', mastery: expect.any(Number), attempts: 1, correct: 1, updatedAt: NOW }])
  })

  it('sends a mastery re-projected at sync time, not the write-time cache', () => {
    const profile = profileWith([{ assessmentId: QUIZ, attempt: 1, score: 1 }])
    const later = '2027-01-19T12:00:00.000Z'
    const events = buildMasteryEvents(profile, { classroomId: CLASSROOM, studentId: STUDENT, since: null, now: later })
    expect(events[0].concepts[0].mastery).toBe(projectConcept(profile, 'ipc.validation', later).mastery)
    expect(events[0].concepts[0].mastery).toBeLessThan(profile.concepts['ipc.validation'].mastery)
  })

  it('marks a sub-threshold check as not passed and skips assessments the events table cannot key on', () => {
    const events = buildMasteryEvents(profileWith([{ assessmentId: QUIZ, attempt: 1, score: 0 }, { assessmentId: 'session-7', attempt: 1, score: 1 }]), { classroomId: CLASSROOM, studentId: STUDENT, since: null, now: NOW })
    expect(events.map((item) => item.quizId)).toEqual([QUIZ])
    expect(events[0]).toMatchObject({ score: 0, passed: false })
  })

  it('re-sends nothing older than the classroom high-water mark', () => {
    const profile = profileWith([{ assessmentId: QUIZ, attempt: 1, score: 1 }])
    expect(buildMasteryEvents(profile, { classroomId: CLASSROOM, studentId: STUDENT, since: NOW, now: NOW })).toHaveLength(0)
  })

  it('drains a capped backfill oldest-first so nothing before the cap is stranded', () => {
    const older = '2026-07-18T12:00:00.000Z'
    const profile = profileWith([
      { assessmentId: QUIZ, attempt: 1, score: 1, at: older },
      { assessmentId: '55555555-5555-4555-8555-555555555555', attempt: 1, score: 1, at: NOW }
    ])
    const first = buildMasteryEvents(profile, { classroomId: CLASSROOM, studentId: STUDENT, since: null, now: NOW, limit: 1 })
    expect(first.map((item) => item.completedAt)).toEqual([older])
    const second = buildMasteryEvents(profile, { classroomId: CLASSROOM, studentId: STUDENT, since: first[0].completedAt, now: NOW, limit: 1 })
    expect(second.map((item) => item.completedAt)).toEqual([NOW])
  })
})
