import type {
  KnowledgeMastery,
  PrivateQuizQuestion,
  UnderstandingAnswer,
  UnderstandingGateStatus,
  UnderstandingHistoryEntry,
  UnderstandingQuiz,
  UnderstandingResult,
  UnderstandingSettings
} from '../../shared/contracts'
import { defaultUnderstandingSettings } from './significance'
import { conceptAreaName, isConceptAreaId, normalizeConceptToArea } from './taxonomy'

export const understandingSchemaVersion = 1

const DAY_MS = 86_400_000
const maxStoredGates = 50
const resolvedGateRetentionMs = 7 * DAY_MS

export type StoredGate = {
  quiz: UnderstandingQuiz
  privateQuestions: PrivateQuizQuestion[]
  draftAnswers: Record<string, UnderstandingAnswer>
  state: UnderstandingGateStatus['state']
  lastResult: UnderstandingResult | null
  attempt: number
  startedAt: string
  updatedAt: string
}

export type UnderstandingState = {
  schemaVersion: number
  settings: UnderstandingSettings
  gates: Record<string, StoredGate>
  history: UnderstandingHistoryEntry[]
  mastery: Record<string, KnowledgeMastery>
  auditEvents: Array<{
    type: 'quiz_triggered' | 'quiz_started' | 'quiz_passed' | 'quiz_failed' | 'gate_bypassed' | 'change_rejected' | 'settings_changed'
    at: string
    source: string
    significance?: string
    reasonCount?: number
  }>
}

type KeyValueStorage = {
  get: (key: string) => unknown
  set: (key: string, value: unknown) => void
}

export type PrivateQuestionCrypto = {
  isAvailable: () => boolean
  encrypt: (plaintext: string) => string
  decrypt: (ciphertext: string) => string
}

export function createEmptyUnderstandingState(): UnderstandingState {
  return {
    schemaVersion: understandingSchemaVersion,
    settings: { ...defaultUnderstandingSettings },
    gates: {},
    history: [],
    mastery: {},
    auditEvents: []
  }
}

function boundedInteger(value: unknown, fallback: number, minimum: number, maximum: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(minimum, Math.min(maximum, Math.round(value)))
    : fallback
}

function normalizeSettings(value: unknown): UnderstandingSettings {
  const candidate = value && typeof value === 'object' ? value as Partial<UnderstandingSettings> : {}
  const maximumQuestions = boundedInteger(candidate.maximumQuestions, defaultUnderstandingSettings.maximumQuestions, 3, 8)
  const minimumQuestions = Math.min(maximumQuestions, boundedInteger(candidate.minimumQuestions, defaultUnderstandingSettings.minimumQuestions, 2, 8))
  return {
    enabled: typeof candidate.enabled === 'boolean' ? candidate.enabled : defaultUnderstandingSettings.enabled,
    triggerLevel: candidate.triggerLevel === 'minor' ? 'minor' : 'major',
    passingScore: boundedInteger(candidate.passingScore, defaultUnderstandingSettings.passingScore, 60, 100),
    minimumQuestions,
    maximumQuestions,
    allowRetryBeforeRemediation: typeof candidate.allowRetryBeforeRemediation === 'boolean' ? candidate.allowRetryBeforeRemediation : true,
    requireBeforeAiApply: typeof candidate.requireBeforeAiApply === 'boolean' ? candidate.requireBeforeAiApply : true,
    requireBeforeCommit: typeof candidate.requireBeforeCommit === 'boolean' ? candidate.requireBeforeCommit : true,
    strictMode: typeof candidate.strictMode === 'boolean' ? candidate.strictMode : false,
    developerBypass: typeof candidate.developerBypass === 'boolean' ? candidate.developerBypass : false,
    bypassRequiresReason: typeof candidate.bypassRequiresReason === 'boolean' ? candidate.bypassRequiresReason : true
  }
}

const gateStates = new Set<UnderstandingGateStatus['state']>(['required', 'in_progress', 'remediation', 'passed', 'bypassed'])

function normalizeGate(value: unknown, decrypt?: (ciphertext: string) => string): StoredGate | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<StoredGate> & { encryptedPrivateQuestions?: unknown }
  const quiz = candidate.quiz as UnderstandingQuiz | undefined
  if (!quiz || typeof quiz !== 'object') return null
  if (typeof quiz.id !== 'string' || typeof quiz.changeId !== 'string' || typeof quiz.fingerprint !== 'string' || typeof quiz.createdAt !== 'string') return null
  if (!Array.isArray(quiz.questions) || !Array.isArray(quiz.concepts) || !quiz.significance || typeof quiz.significance !== 'object') return null
  let privateQuestions = Array.isArray(candidate.privateQuestions) && candidate.privateQuestions.length > 0 ? candidate.privateQuestions : null
  if (!privateQuestions && typeof candidate.encryptedPrivateQuestions === 'string') {
    if (!decrypt) return null
    try {
      const parsed = JSON.parse(decrypt(candidate.encryptedPrivateQuestions))
      privateQuestions = Array.isArray(parsed) && parsed.length > 0 ? parsed : null
    } catch {
      return null
    }
  }
  if (!privateQuestions || privateQuestions.length !== quiz.questions.length) return null
  const updatedAt = typeof candidate.updatedAt === 'string' ? candidate.updatedAt : new Date().toISOString()
  return {
    quiz,
    privateQuestions,
    draftAnswers: candidate.draftAnswers && typeof candidate.draftAnswers === 'object' ? candidate.draftAnswers : {},
    state: candidate.state && gateStates.has(candidate.state) ? candidate.state : 'required',
    lastResult: candidate.lastResult && typeof candidate.lastResult === 'object' ? candidate.lastResult : null,
    attempt: boundedInteger(candidate.attempt, 0, 0, 100),
    startedAt: typeof candidate.startedAt === 'string' ? candidate.startedAt : updatedAt,
    updatedAt
  }
}

function normalizeGates(value: unknown, decrypt?: (ciphertext: string) => string): Record<string, StoredGate> {
  if (!value || typeof value !== 'object') return {}
  const now = Date.now()
  const entries = Object.entries(value as Record<string, unknown>)
    .flatMap(([id, raw]) => {
      const gate = normalizeGate(raw, decrypt)
      return gate ? [[id, gate] as const] : []
    })
    .filter(([, gate]) => {
      if (gate.state !== 'passed' && gate.state !== 'bypassed') return true
      const age = now - Date.parse(gate.updatedAt)
      return !Number.isFinite(age) || age <= resolvedGateRetentionMs
    })
    .sort(([, left], [, right]) => right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, maxStoredGates)
  return Object.fromEntries(entries)
}

const historyOutcomes = new Set<UnderstandingHistoryEntry['outcome']>(['passed', 'failed', 'bypassed', 'rejected'])
const significanceLevels = new Set<UnderstandingHistoryEntry['significance']>(['trivial', 'minor', 'major', 'critical'])

function normalizeHistoryEntry(value: unknown): UnderstandingHistoryEntry | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<UnderstandingHistoryEntry>
  if (typeof candidate.id !== 'string' || typeof candidate.changeId !== 'string' || typeof candidate.title !== 'string' || typeof candidate.completedAt !== 'string') return null
  if (!candidate.outcome || !historyOutcomes.has(candidate.outcome)) return null
  return {
    id: candidate.id,
    changeId: candidate.changeId,
    source: candidate.source === 'git_commit' ? 'git_commit' : 'ai_proposal',
    title: candidate.title,
    significance: candidate.significance && significanceLevels.has(candidate.significance) ? candidate.significance : 'minor',
    score: typeof candidate.score === 'number' && Number.isFinite(candidate.score) ? candidate.score : null,
    outcome: candidate.outcome,
    concepts: Array.isArray(candidate.concepts) ? candidate.concepts.filter((concept): concept is string => typeof concept === 'string') : [],
    completedAt: candidate.completedAt,
    durationSeconds: typeof candidate.durationSeconds === 'number' && Number.isFinite(candidate.durationSeconds) ? candidate.durationSeconds : undefined,
    bypassReason: typeof candidate.bypassReason === 'string' ? candidate.bypassReason : undefined
  }
}

function normalizeMasteryRecord(key: string, value: unknown): KnowledgeMastery | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<KnowledgeMastery>
  if (typeof candidate.mastery !== 'number' || !Number.isFinite(candidate.mastery)) return null
  const conceptId = typeof candidate.conceptId === 'string' && candidate.conceptId ? candidate.conceptId : key
  const name = typeof candidate.name === 'string' && candidate.name ? candidate.name : conceptId
  const area = typeof candidate.area === 'string' && isConceptAreaId(candidate.area) ? candidate.area : normalizeConceptToArea(conceptId, name)
  return {
    conceptId: area,
    name: conceptAreaName(area),
    area,
    mastery: boundedInteger(candidate.mastery, 50, 0, 100),
    attempts: boundedInteger(candidate.attempts, 0, 0, 1_000_000),
    correct: boundedInteger(candidate.correct, 0, 0, 1_000_000),
    updatedAt: typeof candidate.updatedAt === 'string' ? candidate.updatedAt : new Date().toISOString(),
    nextReviewAt: typeof candidate.nextReviewAt === 'string' ? candidate.nextReviewAt : null,
    reviewIntervalDays: boundedInteger(candidate.reviewIntervalDays, 0, 0, 365),
    misconceptions: Array.isArray(candidate.misconceptions) ? candidate.misconceptions.filter((item): item is string => typeof item === 'string').slice(0, 5) : [],
    evidenceQuizIds: Array.isArray(candidate.evidenceQuizIds) ? candidate.evidenceQuizIds.filter((id): id is string => typeof id === 'string').slice(-20) : []
  }
}

function mergeMastery(left: KnowledgeMastery, right: KnowledgeMastery): KnowledgeMastery {
  const [older, newer] = left.updatedAt <= right.updatedAt ? [left, right] : [right, left]
  const leftWeight = Math.max(1, left.attempts)
  const rightWeight = Math.max(1, right.attempts)
  return {
    ...newer,
    mastery: Math.round((left.mastery * leftWeight + right.mastery * rightWeight) / (leftWeight + rightWeight)),
    attempts: left.attempts + right.attempts,
    correct: left.correct + right.correct,
    misconceptions: [...new Set([...newer.misconceptions, ...older.misconceptions])].slice(0, 5),
    evidenceQuizIds: [...new Set([...older.evidenceQuizIds, ...newer.evidenceQuizIds])].slice(-20)
  }
}

function normalizeMastery(value: unknown): Record<string, KnowledgeMastery> {
  if (!value || typeof value !== 'object') return {}
  const merged: Record<string, KnowledgeMastery> = {}
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const record = normalizeMasteryRecord(key, raw)
    if (!record) continue
    merged[record.area] = merged[record.area] ? mergeMastery(merged[record.area], record) : record
  }
  return merged
}

export function migrateUnderstandingState(value: unknown, decrypt?: (ciphertext: string) => string): UnderstandingState {
  if (!value || typeof value !== 'object') return createEmptyUnderstandingState()
  const candidate = value as Partial<UnderstandingState>
  return {
    schemaVersion: understandingSchemaVersion,
    settings: normalizeSettings(candidate.settings),
    gates: normalizeGates(candidate.gates, decrypt),
    history: Array.isArray(candidate.history)
      ? candidate.history.map(normalizeHistoryEntry).filter((entry): entry is UnderstandingHistoryEntry => entry !== null).slice(0, 500)
      : [],
    mastery: normalizeMastery(candidate.mastery),
    auditEvents: Array.isArray(candidate.auditEvents) ? candidate.auditEvents.slice(-1000) : []
  }
}

export class UnderstandingRepository {
  private readonly key = 'state'
  private state: UnderstandingState

  constructor(
    private readonly storage: KeyValueStorage,
    private readonly crypto?: PrivateQuestionCrypto
  ) {
    this.state = migrateUnderstandingState(storage.get(this.key), crypto ? (ciphertext) => crypto.decrypt(ciphertext) : undefined)
    this.persist()
  }

  read(): UnderstandingState {
    return structuredClone(this.state)
  }

  update(mutator: (state: UnderstandingState) => UnderstandingState): UnderstandingState {
    this.state = migrateUnderstandingState(mutator(this.read()))
    this.persist()
    return this.read()
  }

  setSettings(settings: UnderstandingSettings): UnderstandingSettings {
    const next = normalizeSettings(settings)
    const previous = this.state.settings
    // Weakening the gate is the cheapest way past it, so it is never a silent edit.
    const weakened = (['enabled', 'requireBeforeAiApply', 'requireBeforeCommit'] as const)
      .some((key) => previous[key] && !next[key])
      || (!previous.developerBypass && next.developerBypass)
      || next.passingScore < previous.passingScore
      || (previous.triggerLevel === 'minor' && next.triggerLevel === 'major')
    this.state = {
      ...this.state,
      settings: next,
      ...(weakened
        ? { auditEvents: [...this.state.auditEvents, { type: 'settings_changed' as const, at: new Date().toISOString(), source: 'settings' }] }
        : {})
    }
    this.persist()
    return { ...this.state.settings }
  }

  private persist(): void {
    if (!this.crypto?.isAvailable()) {
      this.storage.set(this.key, this.state)
      return
    }
    const gates = Object.fromEntries(Object.entries(this.state.gates).map(([id, gate]) => {
      const { privateQuestions, ...rest } = gate
      return [id, { ...rest, encryptedPrivateQuestions: this.crypto!.encrypt(JSON.stringify(privateQuestions)) }]
    }))
    this.storage.set(this.key, { ...this.state, gates })
  }
}
