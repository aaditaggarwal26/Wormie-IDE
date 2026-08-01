import { describe, expect, it } from 'vitest'
import type { MasteryEvidence } from '../../shared/contracts'
import { applyEvidence, createEmptyMasteryProfile, projectConcept } from './model'

const NOW = '2026-07-19T12:00:00.000Z'
const LATER = '2027-01-19T12:00:00.000Z'

function evidence(overrides: Partial<MasteryEvidence> = {}): MasteryEvidence {
  return {
    id: 'e1', dedupeKey: 'quiz:s1:q1:1', conceptId: 'javascript.functions-closures', source: 'prerequisite_quiz',
    assessmentId: 's1', questionId: 'q1', independenceGroup: 's1:q1', attempt: 1, score: 1,
    difficulty: 'medium', format: 'multiple_choice', occurredAt: NOW, ...overrides
  }
}

const DAY = 86_400_000
const YEAR_START = Date.parse('2026-01-05T09:00:00.000Z')
const YEAR_END = new Date(YEAR_START + 180 * DAY).toISOString()

function day(index: number): string {
  return new Date(YEAR_START + index * DAY).toISOString()
}

/** Builds `count` items on distinct independence groups, so every one of them adds fresh weight. */
function batch(profile: ReturnType<typeof createEmptyMasteryProfile>, count: number, tag: string, at: string, overrides: Partial<MasteryEvidence> = {}) {
  let next = profile
  for (let index = 0; index < count; index += 1) {
    const key = `${tag}:${index}`
    next = applyEvidence(next, evidence({ id: key, dedupeKey: key, assessmentId: tag, questionId: key, independenceGroup: key, occurredAt: at, ...overrides }), at)
  }
  return next
}

const RIGOROUS = { difficulty: 'hard' as const, format: 'short_answer' as const }
const TRIVIAL = { difficulty: 'easy' as const, format: 'true_false' as const }

/** Re-answers `tag:<index>` correctly on attempt 2 — the exact loop gate.ts permits (same quiz, same question ids). */
function retryAll(profile: ReturnType<typeof createEmptyMasteryProfile>, count: number, tag: string, at: string, overrides: Partial<MasteryEvidence> = {}) {
  let next = profile
  for (let index = 0; index < count; index += 1) {
    const key = `${tag}:${index}`
    next = applyEvidence(next, evidence({ id: `${key}:a2`, dedupeKey: `${key}:a2`, assessmentId: tag, questionId: key, independenceGroup: key, attempt: 2, occurredAt: at, ...overrides }), at)
  }
  return next
}

describe('mastery evidence model', () => {
  it('represents unseen concepts as unassessed with zero confidence', () => {
    expect(projectConcept(createEmptyMasteryProfile(), 'javascript.functions-closures', NOW)).toMatchObject({
      mastery: 0, confidence: 0, status: 'unassessed', correctEvidence: 0, incorrectEvidence: 0
    })
  })

  it('updates deterministically for correct, incorrect, and partial evidence', () => {
    const correct = projectConcept(applyEvidence(createEmptyMasteryProfile(), evidence(), NOW), evidence().conceptId, NOW)
    const incorrect = projectConcept(applyEvidence(createEmptyMasteryProfile(), evidence({ score: 0 }), NOW), evidence().conceptId, NOW)
    const partial = projectConcept(applyEvidence(createEmptyMasteryProfile(), evidence({ score: 0.5 }), NOW), evidence().conceptId, NOW)
    expect(correct.mastery).toBeGreaterThan(partial.mastery)
    expect(partial.mastery).toBeGreaterThan(incorrect.mastery)
    expect(correct.correctEvidence).toBe(1)
    expect(incorrect.incorrectEvidence).toBe(1)
  })

  it('weights difficulty and format reliability including guessing risk', () => {
    const easyGuess = projectConcept(applyEvidence(createEmptyMasteryProfile(), evidence({ difficulty: 'easy', format: 'true_false' }), NOW), evidence().conceptId, NOW)
    const hardApplied = projectConcept(applyEvidence(createEmptyMasteryProfile(), evidence({ difficulty: 'hard', format: 'short_answer' }), NOW), evidence().conceptId, NOW)
    expect(hardApplied.mastery).toBeGreaterThan(easyGuess.mastery)
    expect(hardApplied.confidence).toBeGreaterThan(easyGuess.confidence)
  })

  it('deduplicates evidence IDs and keys and bounds repeated attempts to one influence group', () => {
    const once = applyEvidence(createEmptyMasteryProfile(), evidence(), NOW)
    expect(applyEvidence(once, evidence(), NOW)).toEqual(once)
    expect(applyEvidence(once, evidence({ id: 'other-id' }), NOW)).toEqual(once)
    const retried = applyEvidence(once, evidence({ id: 'e2', dedupeKey: 'quiz:s1:q1:2', attempt: 2, score: 0 }), NOW)
    expect(projectConcept(retried, evidence().conceptId, NOW).correctEvidence).toBe(1)
  })

  it('raises confidence with independent diverse evidence and decays confidence over time', () => {
    const once = applyEvidence(createEmptyMasteryProfile(), evidence(), NOW)
    const diverse = applyEvidence(once, evidence({ id: 'e2', dedupeKey: 'review:r1:q2:1', assessmentId: 'r1', questionId: 'q2', independenceGroup: 'r1:q2', source: 'review', format: 'short_answer' }), NOW)
    expect(projectConcept(diverse, evidence().conceptId, NOW).confidence).toBeGreaterThan(projectConcept(once, evidence().conceptId, NOW).confidence)
    expect(projectConcept(diverse, evidence().conceptId, LATER).confidence).toBeLessThan(projectConcept(diverse, evidence().conceptId, NOW).confidence)
  })

  it('caps proficiency for unresolved critical misconceptions and explains the score', () => {
    const profile = applyEvidence(createEmptyMasteryProfile(), evidence({ criticalMisconception: true, misconceptionSummary: 'Closures copy values.' }), NOW)
    const projection = projectConcept(profile, evidence().conceptId, NOW)
    expect(projection.mastery).toBeLessThan(60)
    expect(projection.reasons.join(' ')).toMatch(/critical misconception/i)
  })

  it('scores trajectory, not the all-time ratio: the improving student beats the coasting one on identical totals', () => {
    const improving = batch(batch(createEmptyMasteryProfile(), 20, 'old', day(0), { score: 0 }), 20, 'new', day(180))
    const coasting = batch(batch(createEmptyMasteryProfile(), 20, 'old', day(0)), 20, 'new', day(180), { score: 0 })
    const improved = projectConcept(improving, evidence().conceptId, YEAR_END)
    const coasted = projectConcept(coasting, evidence().conceptId, YEAR_END)
    expect(improved.correctEvidence).toBe(coasted.correctEvidence)
    expect(improved.mastery - coasted.mastery).toBeGreaterThan(20)
  })

  it('does not let a wall of old correct answers be banked and coasted on', () => {
    // Rigorous evidence on both sides so the rigor ceiling is not the binding constraint; recency is what is under test.
    const stale = projectConcept(batch(createEmptyMasteryProfile(), 40, 'old', day(0), RIGOROUS), evidence().conceptId, YEAR_END)
    const fresh = projectConcept(batch(createEmptyMasteryProfile(), 40, 'new', day(180), RIGOROUS), evidence().conceptId, YEAR_END)
    expect(stale.mastery).toBeLessThan(fresh.mastery)
  })

  it('lets a large flawless recent record reach 100 without loosening the early-evidence gate', () => {
    const deep = projectConcept(batch(createEmptyMasteryProfile(), 60, 'deep', day(180), { difficulty: 'hard', format: 'short_answer' }), evidence().conceptId, YEAR_END)
    expect(deep.mastery).toBe(100)
    const thin = projectConcept(batch(createEmptyMasteryProfile(), 2, 'thin', day(180)), evidence().conceptId, YEAR_END)
    expect(thin.mastery).toBeGreaterThan(70)
    expect(thin.mastery).toBeLessThan(80)
  })

  it('keeps the retry farm below honest first-attempt work', () => {
    const honest = batch(createEmptyMasteryProfile(), 40, 'q', day(180))
    let farmed = batch(createEmptyMasteryProfile(), 40, 'q', day(180), { score: 0 })
    for (let index = 0; index < 40; index += 1) {
      const key = `q:${index}`
      farmed = applyEvidence(farmed, evidence({ id: `${key}:a2`, dedupeKey: `${key}:a2`, assessmentId: 'q', questionId: key, independenceGroup: key, attempt: 2, occurredAt: day(180) }), day(180))
    }
    const honestScore = projectConcept(honest, evidence().conceptId, YEAR_END).mastery
    const farmedScore = projectConcept(farmed, evidence().conceptId, YEAR_END).mastery
    expect(honestScore - farmedScore).toBeGreaterThanOrEqual(8)
    expect(farmedScore).toBeGreaterThan(projectConcept(batch(createEmptyMasteryProfile(), 40, 'q', day(180), { score: 0 }), evidence().conceptId, YEAR_END).mastery)
  })

  it('cannot refresh stale weight by re-answering an old question', () => {
    const original = batch(createEmptyMasteryProfile(), 20, 'old', day(0))
    const rehashed = applyEvidence(original, evidence({ id: 'old:0:a2', dedupeKey: 'old:0:a2', assessmentId: 'old', questionId: 'old:0', independenceGroup: 'old:0', attempt: 2, occurredAt: day(180) }), day(180))
    expect(projectConcept(rehashed, evidence().conceptId, YEAR_END).mastery).toBeLessThanOrEqual(projectConcept(original, evidence().conceptId, YEAR_END).mastery)
  })

  it('holds the pure retry farmer under the prerequisite gate while leaving genuine remediation intact', () => {
    const concept = evidence().conceptId
    // Farmer: 60 questions wrong on attempt 1, all correct on attempt 2. Was 85 ('strong', 25 above the graph.ts gate of 60).
    const farmer = projectConcept(retryAll(batch(createEmptyMasteryProfile(), 60, 'q', day(180), { score: 0 }), 60, 'q', day(181)), concept, YEAR_END)
    expect(farmer.mastery).toBeLessThan(60)
    expect(farmer.status).not.toBe('strong')
    // Honest control: same 60 questions, right the first time. A fix that nukes legitimate scores fails here.
    const honest = projectConcept(batch(createEmptyMasteryProfile(), 60, 'q', day(180)), concept, YEAR_END)
    expect(honest.status).toBe('strong')
    expect(honest.mastery - farmer.mastery).toBeGreaterThanOrEqual(30)
    // One honest mistake, remediated on retry: the intended learning loop, so it must land level with the honest student.
    const oneMistake = projectConcept(retryAll(batch(batch(createEmptyMasteryProfile(), 59, 'q', day(180)), 1, 'slip', day(180), { score: 0 }), 1, 'slip', day(181)), concept, YEAR_END)
    expect(honest.mastery - oneMistake.mastery).toBeLessThanOrEqual(1)
    // Half the material learned only on retry: real remediation, so it clears the 60 gate but does not read 'strong'.
    const halfLearned = projectConcept(retryAll(batch(batch(createEmptyMasteryProfile(), 30, 'q', day(180)), 30, 'fix', day(180), { score: 0 }), 30, 'fix', day(181)), concept, YEAR_END)
    expect(halfLearned.mastery).toBeGreaterThan(60)
    expect(halfLearned.status).toBe('proficient')
  })

  it('keeps a critical misconception flagged when the flagged question itself is retried', () => {
    const concept = evidence().conceptId
    const flag = evidence({ id: 'flag', dedupeKey: 'flag', questionId: 'qf', independenceGroup: 'g-flag', ...RIGOROUS, criticalMisconception: true, score: 0, occurredAt: day(100) })
    // Two later clean items: one short of CRITICAL_CLEAR_ITEMS, so the cap still binds.
    const capped = batch(applyEvidence(createEmptyMasteryProfile(), flag, day(100)), 2, 'ok', day(120), RIGOROUS)
    expect(projectConcept(capped, concept, YEAR_END).mastery).toBe(59)
    // Retrying the flagged question used to make the flag vanish from the merged group: 59 -> 72.
    const retried = applyEvidence(capped, evidence({ id: 'flag:a2', dedupeKey: 'flag:a2', questionId: 'qf', independenceGroup: 'g-flag', ...RIGOROUS, attempt: 2, score: 1, occurredAt: day(130) }), day(130))
    const afterRetry = projectConcept(retried, concept, YEAR_END)
    expect(afterRetry.mastery).toBe(59)
    expect(afterRetry.reasons.join(' ')).toMatch(/critical misconception/i)
    // Recovery control: a third piece of NEW independent first-attempt work still clears the cap, retry present or not.
    const recovered = projectConcept(batch(retried, 1, 'new', day(140), RIGOROUS), concept, YEAR_END)
    expect(recovered.mastery).toBeGreaterThan(59)
    expect(recovered.reasons.join(' ')).not.toMatch(/critical misconception/i)
  })

  it('caps a concept evidenced only by easy recall below strong without failing the student', () => {
    const concept = evidence().conceptId
    const trivialProfile = batch(createEmptyMasteryProfile(), 150, 't', day(180), TRIVIAL)
    const trivial = projectConcept(trivialProfile, concept, YEAR_END)
    expect(trivial.mastery).toBe(77) // was a literal 100 for 150 flawless easy true_false items
    expect(trivial.status).toBe('proficient') // capped, not failed: the tutor chose the difficulty, not the student
    expect(trivial.mastery).toBeGreaterThan(60) // still clears the graph.ts prerequisite gate
    // Rigour control: an identically flawless body of hard applied work is untouched.
    expect(projectConcept(batch(createEmptyMasteryProfile(), 150, 'r', day(180), RIGOROUS), concept, YEAR_END).mastery).toBe(100)
    // And the cap lifts as soon as harder evidence lands, so it is never a permanent mark.
    expect(projectConcept(batch(trivialProfile, 60, 'up', day(181), RIGOROUS), concept, YEAR_END).mastery).toBeGreaterThan(trivial.mastery)
  })

  it('clears a critical misconception only through later independent first-attempt work', () => {
    const flag = evidence({ id: 'flag', dedupeKey: 'flag', independenceGroup: 'flag', difficulty: 'hard', format: 'short_answer', criticalMisconception: true, score: 0, occurredAt: day(10) })
    const flagged = applyEvidence(createEmptyMasteryProfile(), flag, day(10))
    const recovery = { difficulty: 'hard' as const, format: 'short_answer' as const }
    expect(projectConcept(batch(flagged, 2, 'fix', day(120), recovery), evidence().conceptId, YEAR_END).mastery).toBe(59)
    // Was a literal 59 (the cap). Three easy true/false items are under PRACTICE_MASS, so this record also
    // carries the age of its oldest item and decays to 45 — still capped, and the flag is still unresolved.
    const easyOnly = projectConcept(batch(flagged, 3, 'easy', day(120), { difficulty: 'easy', format: 'true_false' }), evidence().conceptId, YEAR_END)
    expect(easyOnly.mastery).toBe(45)
    expect(easyOnly.reasons.join(' ')).toMatch(/critical misconception/i)
    expect(projectConcept(batch(flagged, 3, 'retry', day(120), { ...recovery, attempt: 2 }), evidence().conceptId, YEAR_END).mastery).toBe(59)
    const cleared = projectConcept(batch(flagged, 3, 'fix', day(120), recovery), evidence().conceptId, YEAR_END)
    expect(cleared.mastery).toBeGreaterThan(59)
    expect(cleared.reasons.join(' ')).not.toMatch(/critical misconception/i)
  })

  /** Mastery is what the student can do NOW, so unpractised work fades — to a floor, never to zero. */
  it('reads materially lower the longer a concept goes unpractised, without collapsing', () => {
    const curve = (profile: ReturnType<typeof createEmptyMasteryProfile>) =>
      [0, 30, 90, 184, 365, 730].map((days) => projectConcept(profile, evidence().conceptId, day(days)).mastery)
    // Flawless: 60 hard short-answer items, all correct, all on day 0. Was a flat 98 at every horizon.
    expect(curve(batch(createEmptyMasteryProfile(), 60, 'f', day(0), RIGOROUS))).toEqual([100, 97, 91, 84, 76, 71])
    // Mediocre: 60 medium multiple-choice items, 39 right and 21 wrong.
    const mediocre = batch(batch(createEmptyMasteryProfile(), 39, 'ok', day(0)), 21, 'no', day(0), { score: 0 })
    expect(curve(mediocre)).toEqual([65, 63, 59, 54, 49, 46])
    // Two years of silence costs a mastered concept 29 points and one status band — it does not erase it.
    expect(projectConcept(batch(createEmptyMasteryProfile(), 60, 'f', day(0), RIGOROUS), evidence().conceptId, day(730)).status).toBe('proficient')
    expect(projectConcept(batch(createEmptyMasteryProfile(), 60, 'f', day(0), RIGOROUS), evidence().conceptId, day(730)).reasons.join(' ')).toMatch(/not been practised/i)
  })

  it('restores a decayed concept on a passed review but not on a failed one or a single throwaway answer', () => {
    const concept = evidence().conceptId
    const mastered = batch(createEmptyMasteryProfile(), 60, 'f', day(0), RIGOROUS)
    expect(projectConcept(mastered, concept, day(365)).mastery).toBe(76)
    // One item is under PRACTICE_MASS, so it cannot buy back a year of decay by itself.
    expect(projectConcept(batch(mastered, 1, 'rev', day(365), { ...RIGOROUS, source: 'review' }), concept, day(366)).mastery).toBe(77)
    // A real review session restores immediately: the student is not punished for the gap they just closed.
    expect(projectConcept(batch(mastered, 2, 'rev', day(365), { ...RIGOROUS, source: 'review' }), concept, day(366)).mastery).toBe(100)
    // Failing the review is confirmation of the decay, not a refresh: it must land below the decayed estimate.
    expect(projectConcept(batch(mastered, 5, 'rev', day(365), { ...RIGOROUS, source: 'review', score: 0 }), concept, day(366)).mastery).toBe(62)
  })

  it('does not let decay wash out failures: waiting is not remediation', () => {
    const concept = evidence().conceptId
    const failed = batch(createEmptyMasteryProfile(), 20, 'sept', day(0), { score: 0, ...RIGOROUS })
    // Waiting alone never lifts a failed concept: the recency floor keeps old failures voting.
    expect(projectConcept(failed, concept, day(1)).mastery).toBe(1)
    expect(projectConcept(failed, concept, day(184)).mastery).toBe(3)
    expect(projectConcept(failed, concept, day(730)).mastery).toBeLessThan(10)
    // Answering a few correctly six months later cannot buy back twenty failures, and every level stays
    // far below the same amount of honest work — remediation still has to outweigh what it is remediating.
    const washed = (count: number) => projectConcept(batch(failed, count, 'march', day(184), RIGOROUS), concept, day(185)).mastery
    const honest = (count: number) => projectConcept(batch(createEmptyMasteryProfile(), count, 'h', day(184), RIGOROUS), concept, day(185)).mastery
    expect(washed(5)).toBe(42)
    expect(washed(10)).toBeLessThan(60) // still under the graph.ts prerequisite gate
    expect(washed(20)).toBe(74)
    for (const count of [5, 10, 20]) expect(honest(count) - washed(count)).toBeGreaterThan(20)
  })
})
