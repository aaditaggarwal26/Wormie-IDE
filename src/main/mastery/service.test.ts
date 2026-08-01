import { describe, expect, it } from 'vitest'
import { KnowledgeGraph } from './graph'
import { STANDARD_DOMAINS, canonicalConcepts } from './catalog'
import { MasteryRepository } from './repository'
import { MasteryService } from './service'

class MemoryStorage {
  value: unknown
  get(): unknown { return this.value }
  set(_key: string, value: unknown): void { this.value = value }
}

const NOW = '2026-07-19T12:00:00.000Z'

describe('MasteryService', () => {
  it('records canonical question evidence idempotently across attempts', () => {
    const repository = new MasteryRepository(new MemoryStorage(), [], NOW)
    const service = new MasteryService(repository, new KnowledgeGraph(canonicalConcepts), () => NOW)
    const input = {
      source: 'prerequisite_quiz' as const, assessmentId: 's1', attempt: 1,
      answers: [{ questionId: 'q1', conceptId: 'IPC security', score: 1, difficulty: 'hard' as const, format: 'multiple_choice' as const }]
    }
    expect(service.recordAssessment(input).acceptedEvidenceIds).toHaveLength(1)
    expect(service.recordAssessment(input).acceptedEvidenceIds).toHaveLength(0)
    service.recordAssessment({ ...input, attempt: 2, answers: [{ ...input.answers[0], score: 0 }] })
    expect(Object.keys(repository.read().profile.evidence)).toHaveLength(2)
    expect(repository.read().profile.concepts['ipc.validation'].correctEvidence).toBe(1)
    expect(repository.read().reviews['ipc.validation'].nextReviewAt).toBeTruthy()
    expect(repository.read().gamification.totalXp).toBeGreaterThan(0)
    expect(repository.read().personalization.inferred.observations).toBe(2)
  })

  it('identifies weak blockers and diagnostic prerequisites without blocking on missing history', () => {
    const repository = new MasteryRepository(new MemoryStorage(), [], NOW)
    const service = new MasteryService(repository, new KnowledgeGraph(canonicalConcepts), () => NOW)
    service.recordAssessment({
      source: 'test_out', assessmentId: 'known-js', attempt: 1,
      answers: [{ questionId: 'q1', conceptId: 'javascript.runtime.execution', score: 1, difficulty: 'hard', format: 'short_answer' }]
    })
    service.recordAssessment({
      source: 'test_out', assessmentId: 'weak-electron', attempt: 1,
      answers: [
        { questionId: 'q1', conceptId: 'electron.process-model', score: 0, difficulty: 'hard', format: 'short_answer' },
        { questionId: 'q2', conceptId: 'electron.process-model', score: 0, difficulty: 'hard', format: 'spot_the_bug' }
      ]
    })
    const plan = service.learningPlan(['context isolation'])
    expect(plan.conceptIds).toContain('electron.security.context-isolation')
    expect(plan.blockingConceptIds).toContain('electron.process-model')
    expect(plan.diagnosticConceptIds).toContain('security.input-validation')
  })

  it('decays a concept that goes quiet instead of serving the score cached at write time', () => {
    // Anchored to the wall clock: applyEvidence projects at the real time of write, so the cached value is
    // only the undecayed baseline when the evidence is recorded "now".
    let now = new Date().toISOString()
    const repository = new MasteryRepository(new MemoryStorage(), [], now)
    const service = new MasteryService(repository, new KnowledgeGraph(canonicalConcepts), () => now)
    service.recordAssessment({
      source: 'test_out', assessmentId: 'term-one', attempt: 1,
      answers: Array.from({ length: 60 }, (_, index) => ({ questionId: `q${index}`, conceptId: 'node.runtime', score: 1, difficulty: 'hard' as const, format: 'short_answer' as const }))
    })
    const cached = repository.read().profile.concepts['node.runtime']
    expect(cached.mastery).toBe(100)
    expect(cached.confidence).toBeGreaterThanOrEqual(0.7)
    expect(service.getConceptDetail('node.runtime').concept.mastery).toBe(100)

    now = new Date(Date.parse(now) + 200 * 86_400_000).toISOString()
    const later = service.getConceptDetail('node.runtime')
    expect(later.concept.mastery).toBeLessThan(cached.mastery)
    expect(later.concept.confidence).toBeLessThan(cached.confidence)
    expect(later.concept.mastery).toBeGreaterThan(50)
    expect(service.getOverview().overallMastery).toBe(later.concept.mastery)
    expect(service.getDomainSummaries().find((domain) => domain.domain === 'node')!.mastery).toBe(later.concept.mastery)
    // The cache is untouched, and re-projection neither loses nor duplicates score history.
    expect(repository.read().profile.concepts['node.runtime'].mastery).toBe(100)
    expect(later.scoreHistory).toEqual(cached.scoreHistory)
  })

  it('serves off-catalog concepts instead of throwing, and counts them toward overall mastery', () => {
    const repository = new MasteryRepository(new MemoryStorage(), [], NOW)
    const service = new MasteryService(repository, new KnowledgeGraph(canonicalConcepts), () => NOW)
    const recorded = service.recordAssessment({
      source: 'test_out', assessmentId: 'invented', attempt: 1,
      answers: [
        { questionId: 'q1', conceptId: 'a concept the model invented', score: 1, difficulty: 'hard', format: 'short_answer' },
        { questionId: 'q2', conceptId: 'a concept the model invented', score: 1, difficulty: 'hard', format: 'spot_the_bug' }
      ]
    })
    const customId = recorded.conceptIds[0]
    expect(customId).toMatch(/^custom\./)

    const reviews = service.getReviews()
    expect(reviews.map((item) => item.concept.conceptId)).toEqual([customId])
    expect(reviews[0].concept.name).toBe('a concept the model invented')
    expect(reviews[0].concept.mastery).toBeGreaterThan(0)

    const overview = service.getOverview()
    expect(overview.assessedConcepts).toBe(1)
    expect(overview.unassessedConcepts).toBe(canonicalConcepts.length)
    expect(overview.overallMastery).toBe(reviews[0].concept.mastery)
    expect(Object.values(overview.statusCounts).reduce((sum, count) => sum + count, 0)).toBe(canonicalConcepts.length + 1)

    const detail = service.getConceptDetail(customId)
    expect(detail.concept.domain).toBe('custom')
    expect(detail.prerequisites).toEqual([])
    expect(detail.evidence).toHaveLength(2)
    expect(() => service.getConceptDetail('not a concept anyone recorded')).toThrow(/not found/i)
  })

  it('survives a custom concept id this process never registered', () => {
    const repository = new MasteryRepository(new MemoryStorage(), [], NOW)
    const service = new MasteryService(repository, new KnowledgeGraph(canonicalConcepts), () => NOW)
    service.recordAssessment({
      source: 'test_out', assessmentId: 'invented', attempt: 1,
      answers: [{ questionId: 'q1', conceptId: 'another invented concept', score: 1, difficulty: 'hard', format: 'short_answer' }]
    })
    // Custom ids are one-way hashes with no persisted definition, so state written by an earlier run carries
    // ids the catalog cannot name. One of those used to take down every list endpoint.
    const orphan = 'custom.ffffffffffff'
    repository.update((state) => ({
      ...state,
      reviews: Object.fromEntries(Object.entries(state.reviews).map(([, review]) => [orphan, { ...review, conceptId: orphan }])),
      profile: { ...state.profile, evidence: Object.fromEntries(Object.entries(state.profile.evidence).map(([id, item]) => [id, { ...item, conceptId: orphan }])) }
    }))
    expect(Object.keys(repository.read().profile.concepts)).toEqual([orphan])

    expect(service.getReviews().map((item) => item.concept.conceptId)).toEqual([orphan])
    expect(service.getReviews()[0].concept.name).toBe('Unrecognized concept')
    expect(service.getOverview().assessedConcepts).toBe(1)
    expect(service.getDomainSummaries()).toHaveLength(STANDARD_DOMAINS.length)
    expect(service.getConceptDetail(orphan).concept.mastery).toBeGreaterThan(0)
  })

  it('keeps ten distinct questions on one concept as ten independent evidence items', () => {
    // Guards against keying independenceGroup semantically (concept + change under test): over-merging would
    // collapse a whole quiz into one item and mastery could never accumulate.
    const repository = new MasteryRepository(new MemoryStorage(), [], NOW)
    const service = new MasteryService(repository, new KnowledgeGraph(canonicalConcepts), () => NOW)
    service.recordAssessment({
      source: 'change_understanding', assessmentId: 'one-quiz', attempt: 1,
      answers: Array.from({ length: 10 }, (_, index) => ({ questionId: `q${index}`, conceptId: 'node.runtime', score: 1, difficulty: 'medium' as const, format: 'short_answer' as const }))
    })
    const concept = repository.read().profile.concepts['node.runtime']
    expect(concept.evidenceIds).toHaveLength(10)
    expect(concept.reasons[0]).toContain('10 independent evidence items')
  })

  it('records no evidence for bypassed assessments', () => {
    const repository = new MasteryRepository(new MemoryStorage(), [], NOW)
    const service = new MasteryService(repository, new KnowledgeGraph(canonicalConcepts), () => NOW)
    expect(service.recordAssessment({ source: 'change_understanding', assessmentId: 'bypass', attempt: 1, bypassed: true, answers: [] }).acceptedEvidenceIds).toEqual([])
    expect(repository.read().profile.evidence).toEqual({})
  })
})
