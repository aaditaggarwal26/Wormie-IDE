import type { KnowledgeMastery, LearningAward, MasteryEvidence, MasteryProfile } from '../../shared/contracts'
import { CATALOG_VERSION, resolveConcept, registerCustomConcept } from './catalog'
import { applyEvidence, createEmptyMasteryProfile } from './model'
import type { MasteryState } from './repository'
import { createDefaultPersonalization } from './personalization'
import { createEmptyGamification } from './gamification'

/** Bump whenever stored evidence or a derived projection changes shape or meaning: it forces one rebuild. */
export const MASTERY_SCHEMA_VERSION = 3
const sources = new Set(['prerequisite_quiz', 'change_understanding', 'review', 'challenge', 'assignment', 'classroom_assessment', 'teacher_assessment', 'test_out', 'legacy_import'])
const formats = new Set(['multiple_choice', 'multiple_select', 'true_false', 'predict_behavior', 'spot_the_bug', 'short_answer', 'code_ordering', 'challenge', 'teacher_review', 'legacy_summary'])

function normalizedEvidence(value: unknown): MasteryEvidence | null {
  if (!value || typeof value !== 'object') return null
  const item = value as Partial<MasteryEvidence>
  if (!item.id || !item.dedupeKey || !item.conceptId || !item.assessmentId || !item.questionId || !item.independenceGroup || !sources.has(String(item.source)) || !formats.has(String(item.format))) return null
  if (!['easy', 'medium', 'hard'].includes(String(item.difficulty)) || typeof item.score !== 'number' || !Number.isFinite(item.score) || !item.occurredAt || !Number.isFinite(Date.parse(item.occurredAt))) return null
  return {
    id: String(item.id).slice(0, 200), dedupeKey: String(item.dedupeKey).slice(0, 300), conceptId: String(item.conceptId).slice(0, 100),
    source: item.source!, assessmentId: String(item.assessmentId).slice(0, 200), questionId: String(item.questionId).slice(0, 200),
    independenceGroup: String(item.independenceGroup).slice(0, 300), attempt: Math.max(1, Math.min(100, Math.round(Number(item.attempt) || 1))),
    score: Math.max(0, Math.min(1, item.score)), difficulty: item.difficulty!, format: item.format!, occurredAt: new Date(item.occurredAt).toISOString(),
    ...(item.sessionId ? { sessionId: String(item.sessionId).slice(0, 200) } : {}),
    ...(item.criticalMisconception ? { criticalMisconception: true } : {}),
    ...(item.misconceptionSummary ? { misconceptionSummary: String(item.misconceptionSummary).slice(0, 300) } : {}),
    ...(item.correctiveExplanation ? { correctiveExplanation: String(item.correctiveExplanation).slice(0, 800) } : {}),
    ...(item.assignmentId ? { assignmentId: String(item.assignmentId).slice(0, 200) } : {}),
    ...(item.classroomId ? { classroomId: String(item.classroomId).slice(0, 200) } : {})
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/**
 * Authoritative rebuild of every derived projection from the raw evidence, for stored state written by an
 * older schema (or too damaged to trust). Costs O(evidence^2) because `applyEvidence` re-projects the whole
 * concept per item, so it may only run on a version change — never on the steady-state write path.
 *
 * Replay is chronological and each item is applied as-of its OWN `occurredAt`, not wall-clock now: a rebuild
 * has to reproduce the history that was actually recorded. Stamping with `now` collapsed every scoreHistory
 * point onto the moment of the rebuild, which flattened every trend line to a single instant.
 */
function restoreProfile(value: unknown): MasteryProfile {
  let profile = createEmptyMasteryProfile()
  if (!isRecord(value) || !isRecord(value.evidence)) return profile
  const items = Object.values(value.evidence).map(normalizedEvidence).filter((item): item is MasteryEvidence => item !== null)
  items.sort((left, right) => left.occurredAt.localeCompare(right.occurredAt) || left.id.localeCompare(right.id))
  for (const evidence of items) profile = applyEvidence(profile, evidence, evidence.occurredAt)
  return profile
}

/**
 * The invariant `applyEvidence` maintains: the concepts map keys exactly the concepts the evidence references,
 * and every projection was derived by the catalog we are running. Violated only by a stale catalog or by state
 * that skipped `applyEvidence`, and a rebuild is the only thing that can repair either. Costs one pass over
 * evidence (0.1ms at three years' worth), which is what lets the write path decide without re-deriving.
 */
export function profileNeedsRebuild(profile: MasteryProfile): boolean {
  const referenced = new Set(Object.values(profile.evidence).map((item) => item.conceptId))
  if (referenced.size !== Object.keys(profile.concepts).length) return true
  return [...referenced].some((id) => profile.concepts[id]?.canonicalVersion !== CATALOG_VERSION)
}

/**
 * Current-schema state: validate the stored evidence and keep the cached projections and their scoreHistory
 * as written. O(evidence), no re-projection — `MasteryService.liveConcepts` re-projects at read time anyway,
 * so the only thing a rebuild would add here is the history it destroys.
 *
 * Returns null on anything it cannot vouch for so the caller falls back to the full rebuild: a migration that
 * wrongly runs is a slow startup, one that wrongly skips is corrupt student data.
 */
function carryProfile(value: unknown): MasteryProfile | null {
  if (!isRecord(value) || !isRecord(value.evidence) || !isRecord(value.concepts)) return null
  const profile = createEmptyMasteryProfile()
  for (const candidate of Object.values(value.evidence)) {
    const evidence = normalizedEvidence(candidate)
    if (!evidence) return null
    profile.evidence[evidence.id] = evidence
    profile.dedupeKeys[evidence.dedupeKey] = evidence.id
  }
  profile.concepts = value.concepts as MasteryProfile['concepts']
  return profileNeedsRebuild(profile) ? null : profile
}

export type LegacyMasteryInput = Pick<KnowledgeMastery, 'conceptId' | 'name' | 'mastery' | 'attempts' | 'correct' | 'updatedAt' | 'evidenceQuizIds'>

export function migrateMasteryState(raw: unknown, legacy: LegacyMasteryInput[] = [], now = new Date().toISOString(), deviceId = 'device-local'): MasteryState {
  const candidate = raw && typeof raw === 'object' ? raw as { schemaVersion?: unknown; deviceId?: unknown; updatedAt?: unknown; profile?: unknown; reviews?: unknown; misconceptions?: unknown; personalization?: unknown; goals?: unknown; gamification?: unknown; sync?: unknown } : {}
  const rawSync = candidate.sync && typeof candidate.sync === 'object' ? candidate.sync as { accountUserId?: unknown; revision?: unknown; remoteUpdatedAt?: unknown; lastSyncedAt?: unknown; pending?: unknown; lastError?: unknown } : {}
  const isoOrNull = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null
  // Anything without the current version — including state written before the field existed (NaN) — rebuilds.
  let profile = (candidate.schemaVersion === MASTERY_SCHEMA_VERSION ? carryProfile(candidate.profile) : null) ?? restoreProfile(candidate.profile)
  for (const item of legacy) {
    if (!item || typeof item !== 'object') continue
    const concept = resolveConcept(String(item.conceptId ?? '')) ?? resolveConcept(String(item.name ?? '')) ?? registerCustomConcept(String(item.name ?? item.conceptId ?? 'Legacy concept'))
    const quizIds = Array.isArray(item.evidenceQuizIds) && item.evidenceQuizIds.length ? item.evidenceQuizIds.slice(0, 20) : [`summary-${concept.id}`]
    for (const quizId of quizIds) {
      const occurredAt = Number.isFinite(Date.parse(item.updatedAt)) ? new Date(item.updatedAt).toISOString() : now
      profile = applyEvidence(profile, {
        id: `legacy:${concept.id}:${String(quizId).slice(0, 120)}`,
        dedupeKey: `legacy:${concept.id}:${String(quizId).slice(0, 120)}`,
        conceptId: concept.id, source: 'legacy_import', assessmentId: String(quizId).slice(0, 200),
        questionId: 'legacy-summary', independenceGroup: `legacy:${concept.id}`, attempt: 1,
        score: Math.max(0, Math.min(1, Number(item.mastery) / 100 || 0)), difficulty: 'medium', format: 'legacy_summary', occurredAt
      }, occurredAt)
    }
  }
  const objectOrEmpty = <T>(value: unknown): Record<string, T> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, T> : {}
  const personalization = candidate.personalization && typeof candidate.personalization === 'object'
    ? { ...createDefaultPersonalization(), ...(candidate.personalization as object), explicit: { ...createDefaultPersonalization().explicit, ...((candidate.personalization as { explicit?: object }).explicit ?? {}) }, inferred: { ...createDefaultPersonalization().inferred, ...((candidate.personalization as { inferred?: object }).inferred ?? {}) } }
    : createDefaultPersonalization()
  const gamification = candidate.gamification && typeof candidate.gamification === 'object'
    ? { ...createEmptyGamification(), ...(candidate.gamification as object), awards: objectOrEmpty<LearningAward>((candidate.gamification as { awards?: unknown }).awards), processedEventIds: objectOrEmpty<true>((candidate.gamification as { processedEventIds?: unknown }).processedEventIds) }
    : createEmptyGamification()
  return {
    schemaVersion: MASTERY_SCHEMA_VERSION,
    deviceId: typeof candidate.deviceId === 'string' && candidate.deviceId.length <= 200 ? candidate.deviceId : deviceId,
    updatedAt: isoOrNull(candidate.updatedAt) ?? now,
    profile,
    reviews: objectOrEmpty(candidate.reviews),
    misconceptions: objectOrEmpty(candidate.misconceptions),
    personalization,
    goals: objectOrEmpty(candidate.goals),
    gamification,
    sync: {
      accountUserId: typeof rawSync.accountUserId === 'string' && rawSync.accountUserId.length <= 200 ? rawSync.accountUserId : null,
      revision: Math.max(0, Math.min(1_000_000_000, Math.round(Number(rawSync.revision) || 0))),
      remoteUpdatedAt: isoOrNull(rawSync.remoteUpdatedAt),
      lastSyncedAt: isoOrNull(rawSync.lastSyncedAt),
      pending: Boolean(rawSync.pending),
      ...(typeof rawSync.lastError === 'string' && rawSync.lastError ? { lastError: rawSync.lastError.slice(0, 500) } : {})
    }
  }
}
