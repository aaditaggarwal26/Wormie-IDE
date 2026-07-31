import type {
  ConceptMastery,
  MasteryEvidence,
  MasteryEvidenceFormat,
  MasteryEvidenceSource,
  MasteryProfile,
  MasteryStatus
} from '../../shared/contracts'
import { CATALOG_VERSION } from './catalog'

const DAY_MS = 86_400_000
/**
 * Calibration knobs. Tune against a real cohort; do not inline these literals.
 *
 * Recency and retention do two different jobs, deliberately split:
 *
 * RECENCY_* weights one item against another — trajectory. It answers "which of this student's answers
 * still describes them?", so recent work outvotes old work. It CANNOT express "you have not touched this
 * in a year": on a uniform body of evidence a per-item factor scales numerator and denominator alike and
 * cancels out of the ratio. The floor is deliberately high: old failures must keep real voting weight, or
 * a student washes out a bad September by waiting six months and answering a handful of questions.
 *
 * RETENTION_* decays the concept as a whole — forgetting. It multiplies the finished score by how long it
 * has been since the student last did a session's worth of work, floored at RETENTION_FLOOR because
 * disuse fades skill but does not delete it (a student who mastered closures in October still knows a lot
 * in June). Flawless work reads 100 fresh, 91 at 90 days, 84 at six months, 76 at a year, 71 at two years.
 *
 * PRACTICE_MASS is what counts as "a session": rigor-weighted, so one throwaway true/false cannot reset
 * two years of decay, while a passed review (a few real items) restores the score immediately.
 */
export const RECENCY_TAU_DAYS = 90
export const RECENCY_FLOOR = 0.35
export const RETENTION_TAU_DAYS = 250
export const RETENTION_FLOOR = 0.7
export const PRACTICE_MASS = 3
export const PRIOR_SHRINK_WEIGHT = 12
export const RETRY_PENALTY_PER_ATTEMPT = 0.15
export const CRITICAL_CLEAR_ITEMS = 3
/**
 * Ceilings, not failures. A capped concept still shows the work the student did; it just cannot read
 * higher than what they actually demonstrated. Both are `base + range * ratio`, so ratio 1 lands at 100.
 *
 * FIRST_ATTEMPT: ratio is weighted first-exposure accuracy. Because a retry-free student always has
 * mastery <= 100 * ratio and the ceiling is >= 100 * ratio for every ratio <= 1, this cap is inert
 * unless retries lifted the score above first-exposure reality. Balance: 0% first-try then all-correct
 * retries caps at 55 (below the 60 prerequisite gate, well below 'strong'); half the material learned
 * on retry caps at 77 ('proficient' — remediation is the product's learning loop, so it still clears
 * the gate); one mistake in forty caps at ~99 (no practical effect).
 *
 * RIGOR: ratio is the mean difficulty x format weight actually demonstrated. Easy true/false (0.44)
 * ceilings at 77, medium multiple choice (0.7) at 90, anything at 0.9+ at 100. A student the tutor fed
 * only easy recall reads 'proficient', never 'strong', and one harder item starts lifting the ceiling.
 */
export const FIRST_ATTEMPT_CEILING = { base: 55, range: 45 } as const
export const RIGOR_CEILING = { base: 55, range: 50 } as const
const difficultyWeight = { easy: 0.8, medium: 1, hard: 1.25 } as const
const formatWeight: Record<MasteryEvidenceFormat, number> = {
  multiple_choice: 0.7,
  multiple_select: 0.9,
  true_false: 0.55,
  predict_behavior: 1.1,
  spot_the_bug: 1.1,
  short_answer: 1.2,
  code_ordering: 1.1,
  challenge: 1.25,
  teacher_review: 1.3,
  legacy_summary: 0.2
}

export function createEmptyMasteryProfile(): MasteryProfile {
  return { evidence: {}, concepts: {}, dedupeKeys: {} }
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function validTime(value: string, fallback: string): string {
  return Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : fallback
}

function boundedEvidence(input: MasteryEvidence, now: string): MasteryEvidence {
  return {
    ...input,
    id: input.id.slice(0, 200),
    dedupeKey: input.dedupeKey.slice(0, 300),
    conceptId: input.conceptId.slice(0, 100),
    assessmentId: input.assessmentId.slice(0, 200),
    questionId: input.questionId.slice(0, 200),
    independenceGroup: input.independenceGroup.slice(0, 300),
    attempt: Math.max(1, Math.min(100, Math.round(input.attempt))),
    score: Math.max(0, Math.min(1, input.score)),
    occurredAt: validTime(input.occurredAt, now),
    ...(input.misconceptionSummary ? { misconceptionSummary: input.misconceptionSummary.slice(0, 300) } : {}),
    ...(input.correctiveExplanation ? { correctiveExplanation: input.correctiveExplanation.slice(0, 800) } : {})
  }
}

/**
 * groupFirstAt anchors decay to when the question was FIRST seen, so a retry cannot refresh the weight of stale work.
 * firstScore is the raw score of the earliest attempt in the group — the un-retryable signal of what the student knew.
 */
type EffectiveEvidence = MasteryEvidence & { groupFirstAt: string; firstScore: number }

function mergeGroup(members: MasteryEvidence[]): EffectiveEvidence {
  const scored = members.map((member) => ({ ...member, score: Math.max(0, member.score * (1 - RETRY_PENALTY_PER_ATTEMPT * (member.attempt - 1))) }))
  const best = scored.reduce((winner, item) => (item.score > winner.score || (item.score === winner.score && item.occurredAt > winner.occurredAt) ? item : winner))
  const first = members.reduce((earliest, item) => (item.attempt < earliest.attempt || (item.attempt === earliest.attempt && item.occurredAt < earliest.occurredAt) ? item : earliest))
  return {
    ...best,
    groupFirstAt: members.reduce((at, item) => (item.occurredAt < at ? item.occurredAt : at), members[0].occurredAt),
    firstScore: first.score,
    // The flag belongs to the question, not to one attempt at it: retrying the question cannot delete it.
    criticalMisconception: members.some((item) => item.criticalMisconception)
  }
}

function effectiveEvidence(profile: MasteryProfile, conceptId: string): EffectiveEvidence[] {
  const groups = new Map<string, MasteryEvidence[]>()
  for (const raw of Object.values(profile.evidence)) {
    if (raw.conceptId !== conceptId) continue
    const members = groups.get(raw.independenceGroup)
    if (members) members.push(raw)
    else groups.set(raw.independenceGroup, [raw])
  }
  return [...groups.values()].map(mergeGroup).sort((left, right) => left.occurredAt.localeCompare(right.occurredAt) || left.id.localeCompare(right.id))
}

function statusFor(mastery: number, confidence: number): MasteryStatus {
  if (confidence === 0) return 'unassessed'
  if (confidence < 0.2) return 'learning'
  if (mastery < 45) return 'weak'
  if (mastery < 70) return 'developing'
  if (mastery < 85) return 'proficient'
  return 'strong'
}

export function projectConcept(profile: MasteryProfile, conceptId: string, now: string): ConceptMastery {
  const items = effectiveEvidence(profile, conceptId)
  const previousHistory = profile.concepts[conceptId]?.scoreHistory ?? []
  if (items.length === 0) {
    return {
      conceptId, mastery: 0, confidence: 0, status: 'unassessed', correctEvidence: 0, incorrectEvidence: 0,
      firstAssessedAt: null, lastAssessedAt: null, lastCorrectAt: null, lastIncorrectAt: null,
      consecutiveSuccesses: 0, consecutiveFailures: 0, difficultyDistribution: { easy: 0, medium: 0, hard: 0 },
      evidenceSources: [], evidenceIds: [], scoreHistory: previousHistory, canonicalVersion: CATALOG_VERSION,
      reasons: ['No assessment evidence has been recorded yet.']
    }
  }

  let totalWeight = 0
  let weightedScore = 0
  let firstAttemptScore = 0
  let rigorSum = 0
  const difficultyDistribution = { easy: 0, medium: 0, hard: 0 }
  const formats = new Set<MasteryEvidenceFormat>()
  const sources = new Set<MasteryEvidenceSource>()
  const assessments = new Set<string>()
  const practice: { age: number; rigor: number }[] = []
  for (const item of items) {
    const itemAgeDays = Math.max(0, (Date.parse(now) - Date.parse(item.groupFirstAt)) / DAY_MS)
    const rigor = difficultyWeight[item.difficulty] * formatWeight[item.format]
    // Score-weighted: practice is what the student DEMONSTRATED. A failed review is not a refresh — it is
    // confirmation of the decay — so it must not reset the curve and read higher than the decayed estimate.
    practice.push({ age: itemAgeDays, rigor: rigor * item.score })
    const weight = rigor * Math.max(RECENCY_FLOOR, Math.exp(-itemAgeDays / RECENCY_TAU_DAYS))
    totalWeight += weight
    weightedScore += item.score * weight
    firstAttemptScore += item.firstScore * weight
    rigorSum += rigor
    difficultyDistribution[item.difficulty] += 1
    formats.add(item.format)
    sources.add(item.source)
    assessments.add(item.assessmentId)
  }

  // Prior shrinks as real evidence lands: still protective on thin evidence, retired once a body of work exists.
  const prior = 1.2 / (1 + totalWeight / PRIOR_SHRINK_WEIGHT)
  let mastery = Math.round(((weightedScore + prior / 2) / (totalWeight + prior)) * 100)
  const firstAttemptCeiling = Math.round(FIRST_ATTEMPT_CEILING.base + FIRST_ATTEMPT_CEILING.range * (firstAttemptScore / totalWeight))
  const rigorCeiling = Math.round(RIGOR_CEILING.base + RIGOR_CEILING.range * Math.min(1, rigorSum / items.length))
  const cappedByRetries = mastery > firstAttemptCeiling
  const cappedByRigor = mastery > rigorCeiling
  mastery = Math.min(mastery, firstAttemptCeiling, rigorCeiling)
  // Time since the last session's worth of demonstrated work, measured on groupFirstAt so re-answering an
  // old question is not fresh practice. Below PRACTICE_MASS the whole record is the session, so the oldest
  // item dates it: a student who never demonstrated a session's worth carries the age of everything.
  practice.sort((left, right) => left.age - right.age)
  let practiceMass = 0
  let practiceAgeDays = practice.at(-1)!.age
  for (const entry of practice) {
    practiceMass += entry.rigor
    if (practiceMass >= PRACTICE_MASS) { practiceAgeDays = entry.age; break }
  }
  const retention = RETENTION_FLOOR + (1 - RETENTION_FLOOR) * Math.exp(-practiceAgeDays / RETENTION_TAU_DAYS)
  const decayed = Math.round(mastery * retention)
  const cappedByDecay = decayed < mastery
  mastery = decayed
  const flagged = items.filter((item) => item.criticalMisconception)
  // A flag clears only by later, first-attempt, at-or-above-difficulty work — never by retrying the question that raised it.
  // Anchored to groupFirstAt (when the flag was raised), so retrying the flagged question cannot move the bar and
  // retroactively discount recovery work the student had already done.
  const critical = flagged.length > 0 && !flagged.every((flag) =>
    items.filter((item) => item.occurredAt > flag.groupFirstAt && item.score >= 0.9 && item.attempt === 1 && difficultyWeight[item.difficulty] >= difficultyWeight[flag.difficulty]).length >= CRITICAL_CLEAR_ITEMS)
  if (critical) mastery = Math.min(mastery, 59)
  const lastAt = items.at(-1)!.occurredAt
  const ageDays = Math.max(0, (Date.parse(now) - Date.parse(lastAt)) / DAY_MS)
  const recency = Math.max(0.35, Math.exp(-(ageDays / 365) * 0.7))
  const quantity = 1 - Math.exp(-totalWeight / 2.75)
  const diversity = Math.min(1, 0.7 + Math.min(2, formats.size - 1) * 0.08 + Math.min(2, sources.size - 1) * 0.08 + Math.min(2, assessments.size - 1) * 0.06)
  const confidence = round(Math.min(1, quantity * diversity * recency))
  const correctItems = items.filter((item) => item.score >= 0.7)
  const incorrectItems = items.filter((item) => item.score <= 0.3)
  let consecutiveSuccesses = 0
  let consecutiveFailures = 0
  for (const item of [...items].reverse()) {
    if (item.score >= 0.7 && consecutiveFailures === 0) consecutiveSuccesses += 1
    else if (item.score <= 0.3 && consecutiveSuccesses === 0) consecutiveFailures += 1
    else break
  }
  const reasons = [
    `${items.length} independent evidence ${items.length === 1 ? 'item' : 'items'} across ${formats.size} question ${formats.size === 1 ? 'format' : 'formats'}.`,
    `The latest evidence is ${Math.round(ageDays)} days old; confidence reflects recency and source diversity.`
  ]
  if (cappedByRetries) reasons.push('Much of this was answered correctly only on a retry, so the score is held to first-attempt accuracy.')
  if (cappedByRigor) reasons.push('The questions answered so far were mostly low-difficulty recall, so the score is capped until harder work lands.')
  if (cappedByDecay) reasons.push(`This concept has not been practised in about ${Math.round(practiceAgeDays)} days, so the score reads below the level last demonstrated. A review will restore it.`)
  if (critical) reasons.push('An unresolved critical misconception caps this concept below proficiency.')
  if (confidence < 0.35) reasons.push('More independent evidence is needed before this score is considered reliable.')
  return {
    conceptId, mastery, confidence, status: statusFor(mastery, confidence),
    correctEvidence: correctItems.length, incorrectEvidence: incorrectItems.length,
    firstAssessedAt: items[0].occurredAt, lastAssessedAt: lastAt,
    lastCorrectAt: correctItems.at(-1)?.occurredAt ?? null,
    lastIncorrectAt: incorrectItems.at(-1)?.occurredAt ?? null,
    consecutiveSuccesses, consecutiveFailures, difficultyDistribution,
    evidenceSources: [...sources].sort(), evidenceIds: items.map((item) => item.id),
    scoreHistory: previousHistory, canonicalVersion: CATALOG_VERSION, reasons
  }
}

export function applyEvidence(profile: MasteryProfile, rawEvidence: MasteryEvidence, now: string): MasteryProfile {
  const evidence = boundedEvidence(rawEvidence, now)
  if (!evidence.id || !evidence.dedupeKey || !evidence.conceptId || profile.evidence[evidence.id] || profile.dedupeKeys[evidence.dedupeKey]) return profile
  const next: MasteryProfile = {
    evidence: { ...profile.evidence, [evidence.id]: evidence },
    dedupeKeys: { ...profile.dedupeKeys, [evidence.dedupeKey]: evidence.id },
    concepts: { ...profile.concepts }
  }
  const projection = projectConcept(next, evidence.conceptId, now)
  const previous = profile.concepts[evidence.conceptId]
  const history = [...(previous?.scoreHistory ?? [])]
  if (!previous || previous.mastery !== projection.mastery || previous.confidence !== projection.confidence) {
    history.push({ at: validTime(now, evidence.occurredAt), mastery: projection.mastery, confidence: projection.confidence, evidenceId: evidence.id })
  }
  next.concepts[evidence.conceptId] = { ...projection, scoreHistory: history.slice(-500) }
  return next
}
