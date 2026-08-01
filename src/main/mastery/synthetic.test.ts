import { beforeAll, describe, expect, it } from 'vitest'
import { ARCHETYPES, CONCEPT_BUDGET, GHOST_CONCEPTS, YEAR_CONCEPTS, generateCohort, generateStudent, replay, type ArchetypeId, type SyntheticStudent } from './synthetic'

const SEED = 'cohort-2026'
const END = '2026-03-01T00:00:00.000Z'
const MIDYEAR = Date.parse('2025-12-01T00:00:00.000Z')
const BUDGET = Object.values(CONCEPT_BUDGET).reduce((sum, items) => sum + items, 0)

const cohort = generateCohort(SEED)
// Replaying a year through the real service costs ~7s/student (recordAssessment re-normalizes the whole
// profile on every write), so the mastery table runs one student per archetype, not the full 25.
const replayed = generateCohort(SEED, { students: ARCHETYPES.length })

function report(student: SyntheticStudent) {
  const service = replay(student.batches, END)
  const overview = service.getOverview()
  const live = service.promptContext().profile
  const evidence = Object.values(service.repository.read().profile.evidence)
  return {
    evidence, items: evidence.length,
    covered: overview.assessedConcepts,
    overall: overview.overallMastery ?? 0,
    best: Math.max(0, ...live.map((concept) => concept.mastery)),
    strong: live.filter((concept) => concept.status === 'strong').length,
    due: overview.reviewDueConcepts,
    confidence: overview.overallConfidence
  }
}

const reports = new Map<ArchetypeId, ReturnType<typeof report>>()
const of = (id: ArchetypeId) => reports.get(id)!

/** First-attempt answers split at the midpoint of the school year: engagement trend, not a formula restated. */
function halves(student: SyntheticStudent) {
  const answers = student.batches.filter((batch) => batch.input.attempt === 1)
    .flatMap((batch) => batch.input.answers.map((answer) => ({ at: Date.parse(batch.at), score: answer.score })))
  const part = (keep: (item: { at: number }) => boolean) => {
    const items = answers.filter(keep)
    return { count: items.length, mean: items.reduce((sum, item) => sum + item.score, 0) / Math.max(1, items.length) }
  }
  return { first: part((item) => item.at < MIDYEAR), second: part((item) => item.at >= MIDYEAR) }
}

beforeAll(() => {
  for (const student of replayed) reports.set(student.archetypeId, report(student))
  const cell = (value: string | number, width: number) => String(value).padStart(width)
  console.log(`\ncohort '${SEED}' replayed through MasteryService, read ${END}\n${['archetype  ', 'items', 'cov', 'ovr', 'best', 'strong', 'due', 'conf'].join(' ')}`)
  for (const [id, row] of reports) console.log([id.padEnd(11), cell(row.items, 5), cell(row.covered, 3), cell(row.overall, 3), cell(row.best, 4), cell(row.strong, 6), cell(row.due, 3), cell(row.confidence, 4)].join(' '))
}, 600_000)

describe('synthetic cohort generator', () => {
  it('reproduces exactly from a seed and diverges from any other', () => {
    expect(generateCohort(SEED)).toEqual(cohort)
    expect(generateCohort('other-seed')).not.toEqual(cohort)
    expect(generateStudent(SEED, ARCHETYPES[0], { studentId: 'x' })).toEqual(generateStudent(SEED, ARCHETYPES[0], { studentId: 'x' }))
    expect(generateStudent(SEED, ARCHETYPES[0], { studentId: 'y' })).not.toEqual(generateStudent(SEED, ARCHETYPES[0], { studentId: 'x' }))
  })

  it('keeps every archetype alive down to one student each', () => {
    const composition = (size: number) => ARCHETYPES.map((archetype) => generateCohort(SEED, { students: size }).filter((student) => student.archetypeId === archetype.id).length)
    for (const size of [ARCHETYPES.length, 10, 18, 25, 40]) {
      expect(composition(size).reduce((sum, count) => sum + count, 0)).toBe(size)
      expect(Math.min(...composition(size))).toBeGreaterThanOrEqual(1)
    }
    expect(composition(25)).toEqual([4, 6, 4, 4, 2, 3, 2])
    expect(new Set(cohort.map((student) => student.studentId)).size).toBe(cohort.length)
  })

  it('backdates evidence in ascending order across the school year against catalog concepts', () => {
    for (const student of cohort) {
      const times = student.batches.map((batch) => batch.at)
      expect([...times].sort()).toEqual(times)
      expect(Date.parse(times[0])).toBeGreaterThanOrEqual(Date.parse('2025-09-01T00:00:00.000Z'))
      expect(Date.parse(times.at(-1)!)).toBeLessThan(Date.parse(END))
      expect(student.batches.flatMap((batch) => batch.input.answers).every((answer) => YEAR_CONCEPTS.includes(answer.conceptId as (typeof YEAR_CONCEPTS)[number]))).toBe(true)
    }
  })

  it('lands attending students on their concept budget and dedupes a replayed batch', () => {
    expect(of('steady').items).toBeGreaterThan(BUDGET * 0.85)
    expect(of('thriving').items).toBeGreaterThan(BUDGET * 0.9)
    expect(of('absent').items).toBeLessThan(of('steady').items * 0.75)
    expect(of('ghost').items).toBeLessThan(BUDGET * 0.1)

    const ghost = replayed.find((student) => student.archetypeId === 'ghost')!
    const service = replay(ghost.batches, END)
    const before = Object.keys(service.repository.read().profile.evidence).length
    expect(ghost.batches.flatMap((batch) => service.recordAssessment(batch.input).acceptedEvidenceIds)).toEqual([])
    expect(Object.keys(service.repository.read().profile.evidence)).toHaveLength(before)
  })

  it('orders archetypes by the work their answers actually demonstrate', () => {
    expect(of('thriving').overall).toBeGreaterThan(of('steady').overall + 5)
    expect(of('steady').overall).toBeGreaterThan(of('struggling').overall + 10)
    expect(of('thriving').strong).toBeGreaterThan(of('steady').strong)
    expect(of('struggling').strong).toBe(0)
    const overalls = [...reports.values()].map((item) => item.overall)
    expect(Math.min(...overalls)).toBeGreaterThan(40)
    expect(Math.max(...overalls)).toBeLessThanOrEqual(100)
    expect(Math.max(...overalls) - Math.min(...overalls)).toBeGreaterThan(25)
  })

  it('denies the retry farmer the strength its raw volume would otherwise buy', () => {
    const evidence = of('gamer').evidence
    const retried = evidence.filter((item) => item.attempt > 1)
    expect(retried.length).toBeGreaterThan(50)
    expect(retried.every((item) => evidence.some((first) => first.independenceGroup === item.independenceGroup && first.attempt === 1))).toBe(true)
    expect(of('gamer').items).toBeGreaterThan(of('thriving').items)
    expect(of('gamer').strong).toBe(0)
    expect(of('gamer').overall).toBeLessThan(of('steady').overall)
  })

  it('trends inconsistent students apart into a rising and a falling half', () => {
    const inconsistent = cohort.filter((student) => student.archetypeId === 'inconsistent').map(halves)
    const declining = inconsistent.filter((student) => student.second.mean <= student.first.mean - 0.12)
    const improving = inconsistent.filter((student) => student.second.mean >= student.first.mean + 0.05)
    expect(declining.length).toBeGreaterThanOrEqual(1)
    expect(improving.length).toBeGreaterThanOrEqual(1)
    // A student who slides also goes quiet: fewer items landing, on top of worse ones.
    expect(declining.every((student) => student.second.count < student.first.count * 0.8)).toBe(true)
    for (const student of cohort.filter((student) => student.archetypeId === 'steady').map(halves)) {
      expect(Math.abs(student.second.mean - student.first.mean)).toBeLessThan(0.05)
    }
  })

  it('reads the thin ghost above the struggling student who did ten times the work', () => {
    expect(of('ghost').covered).toBeLessThanOrEqual(GHOST_CONCEPTS)
    expect(of('struggling').covered).toBe(YEAR_CONCEPTS.length)
    expect(of('struggling').items).toBeGreaterThan(of('ghost').items * 10)
    // getOverview averages over ASSESSED concepts only, so nine untouched concepts cost the ghost nothing.
    expect(of('ghost').overall).toBeGreaterThan(of('struggling').overall)
    expect(of('ghost').confidence).toBeLessThan(of('struggling').confidence / 2)
  })

  it('schedules the review backlog against the students who keep failing', () => {
    expect(of('thriving').due).toBeLessThanOrEqual(2)
    expect(of('struggling').due).toBeGreaterThan(8)
    expect(of('gamer').due).toBeGreaterThan(of('steady').due)
  })

  it('survives an off-catalog concept id through the whole read path', () => {
    const student = generateStudent(SEED, ARCHETYPES[6], { studentId: 'ghost-custom', customConceptId: 'a concept the model invented' })
    expect(student.batches.flatMap((batch) => batch.input.answers).filter((answer) => answer.conceptId === 'a concept the model invented')).toHaveLength(1)
    const service = replay(student.batches, END)
    const custom = Object.values(service.repository.read().profile.evidence).filter((item) => item.conceptId.startsWith('custom.'))
    expect(custom).toHaveLength(1)
    expect(service.getReviews().map((item) => item.concept.conceptId)).toContain(custom[0].conceptId)
    expect(service.getOverview().assessedConcepts).toBe(GHOST_CONCEPTS + 1)
    expect(service.getConceptDetail(custom[0].conceptId).concept.mastery).toBeGreaterThan(0)
  })
})
