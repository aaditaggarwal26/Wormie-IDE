import type { MasteryEvidenceFormat } from '../../shared/contracts'
import { canonicalConcepts } from './catalog'
import { KnowledgeGraph } from './graph'
import { MasteryRepository } from './repository'
import { MasteryService, type AssessmentAnswerEvidence, type AssessmentEvidenceInput } from './service'

const DAY_MS = 86_400_000
const MINUTE_MS = 60_000
const LEARNING_CHECK_AT = 555
const GATE_AT = 630
const REVIEW_AT = 840
const GATE_CHANCE = 0.45
const REVIEW_CHANCE = 0.6

export const YEAR_CONCEPTS = [
  'javascript.runtime.execution', 'data-structures.collections', 'git.fundamentals', 'testing.fundamentals',
  'javascript.functions-closures', 'algorithms.complexity', 'networking.http', 'git.branching',
  'react.components-state', 'concurrency.async-model', 'security.input-validation', 'testing.integration',
  'sql.relational-model', 'algorithms.search-sort', 'data-structures.trees-graphs', 'react.effects'
] as const satisfies readonly string[]

const QUARTER_SPLIT = [[10, 8, 6, 6], [11, 7, 7, 5], [10, 9, 6, 5], [8, 8, 8, 6]] as const
const REVISIT_CHANCE = 0.35

/** Items a fully attending student should accumulate per concept across the year. */
export const CONCEPT_BUDGET: Record<string, number> = {
  'javascript.runtime.execution': 110, 'javascript.functions-closures': 90, 'react.components-state': 70,
  'concurrency.async-model': 68, 'security.input-validation': 62, 'testing.fundamentals': 58,
  'git.fundamentals': 55, 'algorithms.complexity': 52, 'data-structures.collections': 50, 'networking.http': 45,
  'testing.integration': 42, 'git.branching': 38, 'sql.relational-model': 35, 'algorithms.search-sort': 32,
  'data-structures.trees-graphs': 30, 'react.effects': 28
}

const DISENGAGED = { easy: 0.6, medium: 0.48, hard: 0.33 } as const

export type ArchetypeId = 'thriving' | 'steady' | 'struggling' | 'inconsistent' | 'gamer' | 'absent' | 'ghost'

export type Archetype = {
  id: ArchetypeId
  share: number
  attendance: number
  itemsPerSession: number
  p0: number
  pMax: { easy: number; medium: number; hard: number }
  learnRate: number
  difficultyMix: [number, number, number]
  formatMix: Partial<Record<MasteryEvidenceFormat, number>>
  gateFailRate: number
  retriesPerFailure: number
  retryScore: [number, number]
  reviewCompliance: number
  absenceBlock: [number, number]
  criticalFlagRate: number
}

const WIDE_FORMATS = { multiple_choice: 0.3, multiple_select: 0.15, predict_behavior: 0.15, spot_the_bug: 0.12, short_answer: 0.15, code_ordering: 0.08, challenge: 0.05 } as const
const NARROW_FORMATS = { multiple_choice: 0.45, multiple_select: 0.15, predict_behavior: 0.12, spot_the_bug: 0.08, short_answer: 0.12, code_ordering: 0.05, challenge: 0.03 } as const

export const ARCHETYPES: readonly Archetype[] = [
  { id: 'thriving', share: 0.16, attendance: 0.97, itemsPerSession: 8, p0: 0.62, pMax: { easy: 0.985, medium: 0.985, hard: 0.95 }, learnRate: 6, difficultyMix: [0.15, 0.45, 0.4], formatMix: WIDE_FORMATS, gateFailRate: 0.06, retriesPerFailure: 0.6, retryScore: [0.85, 0.85], reviewCompliance: 0.92, absenceBlock: [0, 0], criticalFlagRate: 0 },
  { id: 'steady', share: 0.28, attendance: 0.93, itemsPerSession: 7, p0: 0.5, pMax: { easy: 0.93, medium: 0.93, hard: 0.85 }, learnRate: 8, difficultyMix: [0.25, 0.55, 0.2], formatMix: NARROW_FORMATS, gateFailRate: 0.18, retriesPerFailure: 1.3, retryScore: [0.72, 0.72], reviewCompliance: 0.65, absenceBlock: [0, 0], criticalFlagRate: 0.01 },
  { id: 'struggling', share: 0.16, attendance: 0.9, itemsPerSession: 6, p0: 0.34, pMax: { easy: 0.82, medium: 0.74, hard: 0.55 }, learnRate: 11, difficultyMix: [0.4, 0.48, 0.12], formatMix: { multiple_choice: 0.55, true_false: 0.1, multiple_select: 0.1, predict_behavior: 0.08, spot_the_bug: 0.05, short_answer: 0.12 }, gateFailRate: 0.46, retriesPerFailure: 2.4, retryScore: [0.55, 0.68], reviewCompliance: 0.55, absenceBlock: [0, 0], criticalFlagRate: 0.04 },
  { id: 'inconsistent', share: 0.16, attendance: 0.75, itemsPerSession: 8, p0: 0.86, pMax: { easy: 0.92, medium: 0.86, hard: 0.74 }, learnRate: 0, difficultyMix: [0.2, 0.5, 0.3], formatMix: NARROW_FORMATS, gateFailRate: 0.12, retriesPerFailure: 1.3, retryScore: [0.7, 0.7], reviewCompliance: 0.85, absenceBlock: [0, 0], criticalFlagRate: 0.02 },
  { id: 'gamer', share: 0.08, attendance: 0.95, itemsPerSession: 5, p0: 0.4, pMax: { easy: 0.55, medium: 0.4, hard: 0.25 }, learnRate: 0, difficultyMix: [0.2, 0.55, 0.25], formatMix: { multiple_choice: 0.62, true_false: 0.1, multiple_select: 0.1, predict_behavior: 0.08, spot_the_bug: 0.05, short_answer: 0.05 }, gateFailRate: 0.55, retriesPerFailure: 3, retryScore: [0.9, 0.98], reviewCompliance: 0.3, absenceBlock: [0, 0], criticalFlagRate: 0.01 },
  { id: 'absent', share: 0.12, attendance: 0.52, itemsPerSession: 7, p0: 0.5, pMax: { easy: 0.93, medium: 0.93, hard: 0.85 }, learnRate: 8, difficultyMix: [0.3, 0.55, 0.15], formatMix: NARROW_FORMATS, gateFailRate: 0.3, retriesPerFailure: 1.6, retryScore: [0.7, 0.7], reviewCompliance: 0.4, absenceBlock: [3, 8], criticalFlagRate: 0.02 },
  // The ghost is the coverage pathology: shows up rarely, only ever on a handful of concepts, and only for
  // trivial questions it mostly gets right. getOverview averages over ASSESSED concepts only, so a thin body
  // of easy work reads HIGHER than a struggling student's full year of hard work.
  { id: 'ghost', share: 0.04, attendance: 0.2, itemsPerSession: 2, p0: 0.85, pMax: { easy: 0.9, medium: 0.72, hard: 0.45 }, learnRate: 0, difficultyMix: [0.8, 0.2, 0], formatMix: { multiple_choice: 0.55, true_false: 0.45 }, gateFailRate: 0.4, retriesPerFailure: 0, retryScore: [0, 0], reviewCompliance: 0.05, absenceBlock: [0, 0], criticalFlagRate: 0 }
]

/** How many of the year's concepts a ghost ever touches. Everything else on their transcript is unassessed. */
export const GHOST_CONCEPTS = 7

export type SyntheticBatch = { at: string; input: AssessmentEvidenceInput }
export type SyntheticStudent = { studentId: string; archetypeId: ArchetypeId; batches: SyntheticBatch[] }
export type SyntheticOptions = { students?: number; startDate?: string; schoolDays?: number; studentId?: string; customConceptId?: string }

function hash(seed: string): number {
  let value = 0x811c9dc5
  for (let index = 0; index < seed.length; index += 1) { value ^= seed.charCodeAt(index); value = Math.imul(value, 0x01000193) }
  return value >>> 0
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296
  }
}

function bernoulli(rng: () => number, probability: number): boolean { return rng() < probability }

function scheduledConcept(session: number): string {
  const quarter = Math.min(3, Math.floor(session / 30))
  let offset = session - quarter * 30
  let index = 0
  while (index < 3 && offset >= QUARTER_SPLIT[quarter][index]) { offset -= QUARTER_SPLIT[quarter][index]; index += 1 }
  return YEAR_CONCEPTS[quarter * 4 + index]
}

function shuffled<T>(rng: () => number, source: readonly T[]): T[] {
  const items = [...source]
  for (let index = items.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(rng() * (index + 1))
    ;[items[index], items[swap]] = [items[swap], items[index]]
  }
  return items
}

function pick<T>(rng: () => number, table: ReadonlyArray<readonly [T, number]>): T {
  let roll = rng() * table.reduce((sum, [, weight]) => sum + weight, 0)
  for (const [value, weight] of table) { roll -= weight; if (roll <= 0) return value }
  return table[table.length - 1][0]
}

export function generateStudent(seed: string, archetype: Archetype, options: SyntheticOptions = {}): SyntheticStudent {
  const studentId = options.studentId ?? `${archetype.id}-1`
  const schoolDays = options.schoolDays ?? 180
  const base = Date.parse(`${options.startDate ?? '2025-09-01'}T00:00:00.000Z`)
  const rng = mulberry32(hash(`${seed}:${studentId}`))
  const formatTable = Object.entries(archetype.formatMix).map(([format, weight]) => [format as MasteryEvidenceFormat, weight] as const)
  const meanBlock = (archetype.absenceBlock[0] + archetype.absenceBlock[1]) / 2
  const blockRate = meanBlock > 0 ? (1 - archetype.attendance) / (meanBlock * archetype.attendance) : 0
  const seen = new Map<string, number>()
  const used = new Map<string, number>()
  const lastTouched = new Map<string, number>()
  const batches: SyntheticBatch[] = []
  const at = (day: number, minutes: number): string => new Date(base + day * DAY_MS + minutes * MINUTE_MS).toISOString()
  // An inconsistent student TRENDS across the year: half climb out of it, half slide into it. A memoryless
  // chain would mix to the same middling stationary state within a month and erase the signal decay serves.
  const improving = rng() < 0.5
  const sessionCount = Math.max(2, Math.ceil((schoolDays * 2) / 3))
  const ghostFocus = archetype.id === 'ghost' ? shuffled(rng, YEAR_CONCEPTS).slice(0, GHOST_CONCEPTS) : []
  let engaged = !improving
  let blockLeft = 0
  let gap = 0
  let returnLeft = 0
  let returnGap = 0
  let session = -1
  let customPending = Boolean(options.customConceptId)

  for (let day = 0; day < schoolDays; day += 1) {
    if (day % 3 === 2) continue
    session += 1
    let attend: boolean
    if (archetype.id === 'inconsistent') {
      // Sticky chain whose stationary engaged-fraction is dragged from `target` at the start of the year to
      // its opposite at the end; 0.4 keeps a run of good or bad weeks together without pinning the trend.
      const progress = session / (sessionCount - 1)
      const target = improving ? 0.05 + 0.9 * progress : 0.95 - 0.9 * progress
      engaged = engaged ? !bernoulli(rng, 0.4 * (1 - target)) : bernoulli(rng, 0.4 * target)
      attend = bernoulli(rng, engaged ? 0.98 : 0.35)
    } else if (blockRate > 0) {
      if (blockLeft > 0) { blockLeft -= 1; attend = false }
      else if (bernoulli(rng, blockRate)) { blockLeft = archetype.absenceBlock[0] + Math.floor(rng() * (archetype.absenceBlock[1] - archetype.absenceBlock[0] + 1)) - 1; attend = false }
      else attend = true
    } else attend = bernoulli(rng, archetype.attendance)
    if (!attend) { gap += 1; continue }
    if (gap > 0) { returnGap = gap; returnLeft = 2; gap = 0 }

    const adjust = returnLeft > 0 && archetype.id === 'absent' ? 0.72 + 0.28 * Math.exp(-returnGap / 6)
      : returnLeft > 0 && archetype.id === 'inconsistent' && returnGap >= 3 ? 0.86 : 1
    returnLeft = Math.max(0, returnLeft - 1)
    const perSession = archetype.id === 'inconsistent' ? (engaged ? 8 : 4) : archetype.itemsPerSession
    const compliance = archetype.id === 'inconsistent' ? (engaged ? 0.85 : 0.15) : archetype.reviewCompliance
    const count = Math.max(1, Math.round(perSession / (1 + GATE_CHANCE + REVIEW_CHANCE * compliance)))
    const scheduled = ghostFocus.length ? ghostFocus[session % ghostFocus.length] : scheduledConcept(session)
    const revisits = lastTouched.has(scheduled) ? [...lastTouched.keys()].filter((id) => id !== scheduled) : []
    const primary = revisits.length && bernoulli(rng, REVISIT_CHANCE)
      ? pick(rng, revisits.map((id) => [id, Math.max(1, CONCEPT_BUDGET[id] - (used.get(id) ?? 0))] as const))
      : scheduled

    const makeAnswer = (conceptId: string, questionId: string): AssessmentAnswerEvidence => {
      const difficulty = pick(rng, [['easy', archetype.difficultyMix[0]], ['medium', archetype.difficultyMix[1]], ['hard', archetype.difficultyMix[2]]] as const)
      const format = pick(rng, formatTable)
      const exposure = seen.get(conceptId) ?? 0
      seen.set(conceptId, exposure + 1)
      used.set(conceptId, (used.get(conceptId) ?? 0) + 1)
      const ceiling = archetype.id === 'inconsistent' && !engaged ? DISENGAGED[difficulty] : archetype.pMax[difficulty]
      const curved = archetype.learnRate > 0 ? ceiling - (ceiling - archetype.p0) * Math.exp(-exposure / archetype.learnRate) : ceiling
      const correct = bernoulli(rng, Math.max(0.05, Math.min(0.99, curved * adjust)))
      const score = format === 'short_answer' ? (correct ? 0.82 + rng() * 0.18 : rng() * 0.45) : correct ? 1 : 0
      const flagged = !correct && format === 'short_answer' && bernoulli(rng, archetype.criticalFlagRate)
      return {
        questionId, conceptId, score: Math.round(score * 100) / 100, difficulty, format,
        ...(flagged ? { criticalMisconception: true, misconceptionSummary: `Recurring error on ${conceptId}.` } : {})
      }
    }

    lastTouched.set(primary, session)
    const checkId = `lc:${studentId}:${day}`
    const check = Array.from({ length: count }, (_, index) => makeAnswer(primary, `${checkId}:q${index}`))
    if (customPending) { check[0] = { ...check[0], conceptId: options.customConceptId! }; customPending = false }
    batches.push({ at: at(day, LEARNING_CHECK_AT), input: { source: 'prerequisite_quiz', assessmentId: checkId, sessionId: checkId, attempt: 1, answers: check } })
    if (archetype.id === 'gamer' && check.some((answer) => answer.score < 1)) {
      batches.push({ at: at(day, LEARNING_CHECK_AT + 10), input: { source: 'prerequisite_quiz', assessmentId: checkId, sessionId: checkId, attempt: 2, answers: check.map((answer) => ({ ...answer, score: bernoulli(rng, archetype.retryScore[0]) ? 1 : answer.score })) } })
    }

    if (bernoulli(rng, GATE_CHANCE)) {
      const gateId = `gate:${studentId}:${day}`
      const first = Array.from({ length: count }, (_, index) => makeAnswer(primary, `${gateId}:q${index}`))
      batches.push({ at: at(day, GATE_AT), input: { source: 'change_understanding', assessmentId: gateId, sessionId: gateId, attempt: 1, answers: first } })
      const failRate = archetype.id === 'inconsistent' ? (engaged ? 0.12 : 0.52) : archetype.gateFailRate
      if (bernoulli(rng, failRate) && archetype.retriesPerFailure > 0) {
        const retried = first.slice(0, Math.max(1, Math.round(archetype.retriesPerFailure)))
        const attempts = archetype.retriesPerFailure >= 2 ? 2 : 1
        for (let index = 0; index < attempts; index += 1) {
          batches.push({ at: at(day, GATE_AT + 15 * (index + 1)), input: { source: 'change_understanding', assessmentId: gateId, sessionId: gateId, attempt: index + 2, answers: retried.map((answer) => ({ ...answer, score: bernoulli(rng, archetype.retryScore[index]) ? 1 : 0 })) } })
        }
      } else if (archetype.id === 'gamer' && bernoulli(rng, 0.35)) {
        batches.push({ at: at(day, GATE_AT + 15), input: { source: 'change_understanding', assessmentId: gateId, sessionId: gateId, attempt: 2, answers: first.map((answer) => ({ ...answer, score: 1 })) } })
      }
    }

    const stale = [...lastTouched.keys()].filter((id) => id !== primary)
    if (stale.length && bernoulli(rng, REVIEW_CHANCE * compliance)) {
      const target = stale.reduce((oldest, id) => (lastTouched.get(id) ?? 0) < (lastTouched.get(oldest) ?? 0) ? id : oldest, stale[0])
      lastTouched.set(target, session)
      const reviewId = `rev:${studentId}:${day}:${target}`
      batches.push({ at: at(day, REVIEW_AT), input: { source: 'review', assessmentId: reviewId, sessionId: reviewId, attempt: 1, answers: Array.from({ length: count }, (_, index) => makeAnswer(target, `${reviewId}:q${index}`)) } })
    }
  }

  return { studentId, archetypeId: archetype.id, batches }
}

/** One of every archetype, then the remainder by largest-remainder apportionment: rounding each share
 * independently silently dropped the rare archetypes (ghost, absent) out of any cohort below ~20. */
function roster(size: number): Archetype[] {
  const extra = Math.max(0, size - ARCHETYPES.length)
  const quotas = ARCHETYPES.map((archetype) => ({ archetype, count: 1 + Math.floor(archetype.share * extra), remainder: (archetype.share * extra) % 1 }))
  const byRemainder = [...quotas].sort((left, right) => right.remainder - left.remainder)
  for (let left = size - quotas.reduce((sum, quota) => sum + quota.count, 0), index = 0; left > 0; left -= 1, index += 1) byRemainder[index % byRemainder.length].count += 1
  return quotas.flatMap((quota) => Array.from({ length: quota.count }, () => quota.archetype)).slice(0, size)
}

export function generateCohort(seed: string, options: SyntheticOptions = {}): SyntheticStudent[] {
  return roster(options.students ?? 25).map((archetype, index) => generateStudent(seed, archetype, { ...options, studentId: `${archetype.id}-${index + 1}` }))
}

class MemoryStorage {
  private value: unknown
  get(): unknown { return this.value }
  set(_key: string, value: unknown): void { this.value = value }
}

/**
 * Replays a student through the real MasteryService write path — dedupe, concept registration, review
 * scheduling, gamification — so the cohort regression-tests production rather than a parallel model.
 * The service clock is walked backwards to each batch's timestamp, then left at `now` for reads.
 */
export function replay(batches: readonly SyntheticBatch[], now = new Date().toISOString()): MasteryService {
  let clock = batches[0]?.at ?? now
  const service = new MasteryService(new MasteryRepository(new MemoryStorage(), [], clock), new KnowledgeGraph(canonicalConcepts), () => clock)
  for (const batch of batches) {
    clock = batch.at
    service.recordAssessment(batch.input)
  }
  clock = now
  return service
}
