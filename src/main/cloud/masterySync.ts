import { z } from 'zod'
import { CLASSROOM_PASS_SCORE, type MasteryEvidence, type MasteryEvidenceSource, type MasteryProfile } from '../../shared/contracts'
import { resolveConcept } from '../mastery/catalog'
import { projectConcept } from '../mastery/model'

const conceptSchema = z.object({
  conceptId: z.string().min(1).max(200),
  name: z.string().min(1).max(200),
  mastery: z.number().int().min(0).max(100),
  attempts: z.number().int().min(0).max(1_000_000),
  correct: z.number().int().min(0).max(1_000_000),
  updatedAt: z.string().datetime()
}).strict()

const eventSchema = z.object({
  eventKey: z.string().min(1).max(500),
  classroomId: z.uuid(),
  studentId: z.uuid(),
  assignmentId: z.uuid().nullable(),
  quizId: z.uuid(),
  attempt: z.number().int().min(1).max(100),
  score: z.number().int().min(0).max(100),
  passed: z.boolean(),
  source: z.string().min(1).max(80),
  title: z.string().min(1).max(160),
  completedAt: z.string().datetime(),
  concepts: z.array(conceptSchema).max(100)
}).strict()

export type MasterySyncEvent = z.infer<typeof eventSchema>

type SyncStorage = { get: (key: string) => unknown; set: (key: string, value: unknown) => void }

export class MasterySyncQueue {
  private readonly key = 'queue'
  private items: MasterySyncEvent[]
  private flushPromise: Promise<void> | null = null

  constructor(private readonly storage: SyncStorage) {
    const stored = storage.get(this.key)
    const parsed = z.object({ schemaVersion: z.literal(1), items: z.array(eventSchema).max(500) }).safeParse(stored)
    this.items = parsed.success ? parsed.data.items : []
    this.persist()
  }

  pendingCount(classroomId?: string): number {
    return classroomId ? this.items.filter((item) => item.classroomId === classroomId).length : this.items.length
  }

  enqueue(value: MasterySyncEvent): void {
    const event = eventSchema.parse(value)
    this.items = [...this.items.filter((item) => item.eventKey !== event.eventKey), event].slice(-500)
    this.persist()
  }

  flush(send: (event: MasterySyncEvent) => Promise<void>): Promise<void> {
    if (this.flushPromise) return this.flushPromise
    this.flushPromise = (async () => {
      const pending = [...this.items]
      for (const event of pending) {
        try {
          await send(event)
          this.items = this.items.filter((item) => item.eventKey !== event.eventKey)
          this.persist()
        } catch {
          // Keep failed events for the next authenticated retry.
        }
      }
    })().finally(() => { this.flushPromise = null })
    return this.flushPromise
  }

  private persist(): void { this.storage.set(this.key, { schemaVersion: 1, items: this.items }) }
}

/** Cap each sync so a long local history drains oldest-first over several syncs instead of flooding the queue. */
const MAX_EVENTS_PER_SYNC = 50
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const sourceLabels: Record<MasteryEvidenceSource, string> = {
  prerequisite_quiz: 'Learning check',
  change_understanding: 'Understanding check',
  review: 'Review',
  challenge: 'Challenge',
  assignment: 'Assignment check',
  classroom_assessment: 'Classroom assessment',
  teacher_assessment: 'Teacher assessment',
  test_out: 'Test-out',
  legacy_import: 'Imported history'
}

function conceptName(conceptId: string): string {
  return resolveConcept(conceptId)?.name ?? conceptId
}

function clampInt(value: number, max: number): number {
  return Math.max(0, Math.min(max, Math.round(Number.isFinite(value) ? value : 0)))
}

export type MasteryEventBuildInput = {
  classroomId: string
  studentId: string
  /** Only assessments completed after this stamp are rebuilt; null backfills the most recent ones. */
  since: string | null
  now: string
  limit?: number
}

/**
 * Groups the local evidence store into one syncable event per (assessment, attempt) and attaches the
 * current mastery for every concept that assessment touched. Assessments without a uuid id are skipped:
 * classroom_mastery_events keys on a uuid quiz id.
 *
 * The number sent is the learner model's own projection over the shared concept catalog — the same score
 * the student sees — re-projected here at sync time so a quiet concept syncs decayed rather than frozen.
 * The understanding gate's separate per-area EWMA is a local gating heuristic and never reaches the cloud.
 */
export function buildMasteryEvents(profile: MasteryProfile, input: MasteryEventBuildInput): MasterySyncEvent[] {
  const evidence = Object.values(profile.evidence)
  const byConcept = new Map<string, MasteryEvidence[]>()
  for (const item of evidence) byConcept.set(item.conceptId, [...(byConcept.get(item.conceptId) ?? []), item])

  const groups = new Map<string, MasteryEvidence[]>()
  for (const item of evidence) {
    if (!UUID_PATTERN.test(item.assessmentId)) continue
    const key = `${item.assessmentId}:${item.attempt}`
    groups.set(key, [...(groups.get(key) ?? []), item])
  }

  const conceptRows = new Map<string, MasterySyncEvent['concepts'][number]>()
  const rowFor = (conceptId: string): MasterySyncEvent['concepts'][number] | null => {
    const cached = conceptRows.get(conceptId)
    if (cached) return cached
    const items = byConcept.get(conceptId) ?? []
    if (!items.length) return null
    const row = {
      conceptId: conceptId.slice(0, 200),
      name: conceptName(conceptId).slice(0, 200),
      mastery: clampInt(projectConcept(profile, conceptId, input.now).mastery, 100),
      // Raw answered questions, retries included, so `correct / attempts` stays a plain accuracy.
      attempts: items.length,
      correct: items.filter((item) => item.score >= 0.7).length,
      updatedAt: items.reduce((latest, item) => (item.occurredAt > latest ? item.occurredAt : latest), items[0].occurredAt)
    }
    conceptRows.set(conceptId, row)
    return row
  }

  const completedAtOf = (members: MasteryEvidence[]): string =>
    members.reduce((latest, item) => (item.occurredAt > latest ? item.occurredAt : latest), members[0].occurredAt)

  return [...groups.values()]
    .filter((members) => !input.since || completedAtOf(members) > input.since)
    .sort((left, right) => completedAtOf(left).localeCompare(completedAtOf(right)))
    // Oldest first: the caller's high-water mark advances to the newest event it queued, so the next
    // sync picks up where this one stopped rather than stranding everything before the cap.
    .slice(0, input.limit ?? MAX_EVENTS_PER_SYNC)
    .map((members) => {
      const completedAt = completedAtOf(members)
      const score = clampInt((members.reduce((total, item) => total + item.score, 0) / members.length) * 100, 100)
      const concepts = [...new Set(members.map((item) => item.conceptId))].slice(0, 100).map(rowFor).filter((row) => row !== null)
      const label = sourceLabels[members[0].source] ?? 'Assessment'
      return {
        eventKey: `${input.classroomId}:${members[0].assessmentId}:${members[0].attempt}`.slice(0, 500),
        classroomId: input.classroomId,
        studentId: input.studentId,
        // Local evidence never carries a cloud assignment id, so the event is not attributed to one.
        assignmentId: null,
        quizId: members[0].assessmentId,
        attempt: Math.max(1, Math.min(100, members[0].attempt)),
        score,
        passed: score >= CLASSROOM_PASS_SCORE,
        source: members[0].source.slice(0, 80),
        title: `${label}: ${concepts.slice(0, 3).map((row) => row.name).join(', ') || 'general practice'}`.slice(0, 160),
        completedAt,
        concepts
      } satisfies MasterySyncEvent
    })
}

/**
 * The mastery service is composed before the cloud handlers and neither owns the other, so the
 * student's local profile is published here for the sync driver to read.
 * ponytail: pull-based; the driver polls this on cloud touchpoints instead of the service pushing.
 */
let profileSource: (() => MasteryProfile) | null = null
export function setMasteryProfileSource(source: () => MasteryProfile): void { profileSource = source }
export function readMasteryProfile(): MasteryProfile | null { return profileSource ? profileSource() : null }
