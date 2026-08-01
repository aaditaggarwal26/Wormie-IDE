import type {
  ChangeInput,
  ChangeSignificanceResult,
  ChangeSource,
  ConceptAreaId,
  KnowledgeMastery,
  PrivateQuizQuestion,
  QuizConcept,
  UnderstandingAnswer,
  UnderstandingGateStatus,
  UnderstandingQuestionFeedback,
  UnderstandingQuiz,
  UnderstandingResult,
  UnderstandingSubmission
} from '../../shared/contracts'
import { gradeDeterministicAnswers } from './grading'
import { decayedMastery, nextReviewIntervalDays, reviewDateFrom } from './review'
import type { UnderstandingRepository, UnderstandingState } from './store'
import { conceptAreaName, isConceptAreaId, normalizeConceptToArea } from './taxonomy'
import type { AssessmentEvidenceInput } from '../mastery/service'

type SemanticGrader = (
  question: PrivateQuizQuestion,
  answer: UnderstandingAnswer
) => Promise<{ correct: boolean; explanation: string; misconception?: string }>
type RemediationGenerator = (quiz: UnderstandingQuiz, feedback: UnderstandingQuestionFeedback[], priorMisconceptions: string[]) => Promise<string>
type MasteryRecorder = { recordAssessment: (input: AssessmentEvidenceInput) => unknown }

export type ClassroomUnderstandingScope = {
  classroomId: string
  assignmentId: string | null
  userId: string
}

export type UnderstandingCompletion = {
  scope: ClassroomUnderstandingScope
  quiz: UnderstandingQuiz
  result: UnderstandingResult
  mastery: KnowledgeMastery[]
  completedAt: string
}

const maxAttemptsPerGate = 3

function conceptArea(concept: QuizConcept): ConceptAreaId {
  return isConceptAreaId(concept.id) ? concept.id : normalizeConceptToArea(concept.id, concept.name)
}

function classroomScopeKey(scope: ClassroomUnderstandingScope): string {
  return `${scope.classroomId}:${scope.userId}`
}

function publicStatus(gate: UnderstandingState['gates'][string]): UnderstandingGateStatus {
  return {
    changeId: gate.quiz.changeId,
    source: gate.quiz.source,
    fingerprint: gate.quiz.fingerprint,
    state: gate.state,
    quiz: gate.quiz,
    draftAnswers: gate.draftAnswers,
    lastResult: gate.lastResult,
    unlocked: gate.state === 'passed' || gate.state === 'bypassed'
  }
}

export class UnderstandingGateService {
  private completionListener: ((completion: UnderstandingCompletion) => void) | null = null
  private readonly mastery?: MasteryRecorder
  private readonly getClassroomScope?: () => ClassroomUnderstandingScope | null

  constructor(
    private readonly repository: UnderstandingRepository,
    private readonly semanticGrader?: SemanticGrader,
    private readonly remediationGenerator?: RemediationGenerator,
    masteryOrScope?: MasteryRecorder | (() => ClassroomUnderstandingScope | null),
    getClassroomScope?: () => ClassroomUnderstandingScope | null
  ) {
    if (typeof masteryOrScope === 'function') this.getClassroomScope = masteryOrScope
    else this.mastery = masteryOrScope
    if (getClassroomScope) this.getClassroomScope = getClassroomScope
  }

  setCompletionListener(listener: (completion: UnderstandingCompletion) => void): void {
    this.completionListener = listener
  }

  getSettings() { return this.repository.read().settings }
  setSettings(settings: ReturnType<UnderstandingGateService['getSettings']>) { return this.repository.setSettings(settings) }
  getHistory() {
    const state = this.repository.read()
    const classroomScope = this.getClassroomScope?.() ?? null
    const scopeKey = classroomScope ? classroomScopeKey(classroomScope) : null
    const history = scopeKey ? state.classroomHistory[scopeKey] ?? [] : state.history
    const stored = scopeKey ? state.classroomMastery[scopeKey] ?? {} : state.mastery
    const now = Date.now()
    const mastery = Object.values(stored)
      .map((record) => ({ ...record, mastery: decayedMastery(record.mastery, record.nextReviewAt ?? null, now) }))
      .sort((left, right) => left.name.localeCompare(right.name))
    return { history, mastery }
  }

  createGate(change: ChangeInput, quiz: UnderstandingQuiz, privateQuestions: PrivateQuizQuestion[]): UnderstandingGateStatus {
    if (quiz.changeId !== change.id || quiz.source !== change.source) throw new Error('Quiz does not match this change.')
    if (quiz.questions.length !== privateQuestions.length) throw new Error('Quiz grading data is incomplete.')
    const existing = this.getStatus(change.id, quiz.fingerprint)
    if (existing?.quiz?.id === quiz.id) return existing
    const now = new Date().toISOString()
    const next = this.repository.update((state) => ({
      ...state,
      gates: {
        ...state.gates,
        [quiz.id]: { quiz, privateQuestions, draftAnswers: {}, state: 'required', lastResult: null, attempt: 0, startedAt: now, updatedAt: now }
      },
      auditEvents: [...state.auditEvents, {
        type: 'quiz_triggered' as const, at: now, source: quiz.source,
        significance: quiz.significance.level, reasonCount: quiz.significance.triggerReasons.length
      }]
    }))
    return publicStatus(next.gates[quiz.id])
  }

  getStatus(changeId: string, fingerprint?: string): UnderstandingGateStatus | null {
    const gates = Object.values(this.repository.read().gates)
      .filter((gate) => gate.quiz.changeId === changeId && (!fingerprint || gate.quiz.fingerprint === fingerprint))
      .sort((left, right) => right.quiz.createdAt.localeCompare(left.quiz.createdAt))
    return gates[0] ? publicStatus(gates[0]) : null
  }

  getStatusByQuiz(quizId: string): UnderstandingGateStatus | null {
    const gate = this.repository.read().gates[quizId]
    return gate ? publicStatus(gate) : null
  }

  saveAnswers(quizId: string, answers: Record<string, UnderstandingAnswer>): UnderstandingGateStatus {
    const current = this.repository.read().gates[quizId]
    if (!current) throw new Error('Understanding quiz not found.')
    if (current.state === 'passed' || current.state === 'bypassed') return publicStatus(current)
    const allowed = new Set(current.privateQuestions.map((question) => question.id))
    const sanitized = Object.fromEntries(Object.entries(answers).filter(([id]) => allowed.has(id)).map(([id, answer]) => [id, {
      value: Array.isArray(answer.value) ? answer.value.map(String).slice(0, 12) : typeof answer.value === 'string' ? answer.value.slice(0, 4_000) : Boolean(answer.value),
      savedAt: new Date().toISOString()
    }]))
    const state = this.repository.update((value) => ({
      ...value,
      gates: { ...value.gates, [quizId]: { ...value.gates[quizId], draftAnswers: sanitized, state: 'in_progress', updatedAt: new Date().toISOString() } }
    }))
    return publicStatus(state.gates[quizId])
  }

  async submit(submission: UnderstandingSubmission) {
    const state = this.repository.read()
    const classroomScope = this.getClassroomScope?.() ?? null
    const scopeKey = classroomScope ? classroomScopeKey(classroomScope) : null
    const gate = state.gates[submission.quizId]
    if (!gate) throw new Error('Understanding quiz not found.')
    if (gate.state === 'passed' || gate.state === 'bypassed') return gate.lastResult ?? {
      quizId: gate.quiz.id, score: 100, passed: true, attempt: gate.attempt, feedback: [], weakConceptIds: []
    }
    if (gate.attempt >= maxAttemptsPerGate) throw new Error('All attempts for this understanding check are used. Generate a fresh check to continue.')
    const answers = this.saveAnswers(submission.quizId, submission.answers).draftAnswers
    const deterministic = gradeDeterministicAnswers(gate.privateQuestions, answers)
    const feedback = [...deterministic.feedback]
    let earnedWeight = deterministic.earnedWeight
    // Sequential on purpose: the model queue serializes grades anyway, and a failure here
    // must not leave later grade calls queued for a submit that has already rejected.
    for (const questionId of deterministic.pendingQuestionIds) {
      const question = gate.privateQuestions.find((candidate) => candidate.id === questionId)!
      const answer = answers[questionId]
      const semantic = answer && this.semanticGrader
        ? await this.semanticGrader(question, answer)
        : { correct: false, explanation: question.explanation, misconception: 'A written explanation is required.' }
      if (semantic.correct) earnedWeight += question.weight
      feedback.push({ questionId, ...semantic })
    }
    const score = deterministic.totalWeight === 0 ? 0 : Math.round((earnedWeight / deterministic.totalWeight) * 100)
    const criticalQuestionsPassed = gate.quiz.significance.level !== 'critical' || gate.privateQuestions
      .filter((question) => question.difficulty === 'hard')
      .every((question) => feedback.some((item) => item.questionId === question.id && item.correct))
    const passed = score >= gate.quiz.passingScore && criticalQuestionsPassed
    const attempt = gate.attempt + 1
    const weakConceptIds = [...new Set(feedback.filter((item) => !item.correct).map((item) => gate.privateQuestions.find((question) => question.id === item.questionId)?.conceptId).filter((id): id is string => Boolean(id)))]
    const shouldRemediate = !passed && (!state.settings.allowRetryBeforeRemediation || attempt >= 2)
    const weakConcepts = gate.quiz.concepts.filter((concept) => weakConceptIds.includes(concept.id))
    const weakAreas = new Set<string>(weakConcepts.map(conceptArea))
    const scopedMastery = scopeKey ? state.classroomMastery[scopeKey] ?? {} : state.mastery
    const priorMisconceptions = [...new Set(Object.values(scopedMastery)
      .filter((record) => weakAreas.has(record.area ?? record.conceptId))
      .flatMap((record) => record.misconceptions ?? []))].slice(0, 10)
    const fallbackRemediation = `Review ${weakConcepts.map((concept) => concept.name).join(', ') || 'the change flow'} before trying fresh questions.`
    const remediation = shouldRemediate && this.remediationGenerator
      ? await this.remediationGenerator(gate.quiz, feedback, priorMisconceptions).catch(() => fallbackRemediation)
      : shouldRemediate ? fallbackRemediation : undefined
    const publicFeedback: UnderstandingQuestionFeedback[] = passed ? feedback : feedback.map((item) => item.correct
      ? { questionId: item.questionId, correct: true, explanation: item.explanation }
      : { questionId: item.questionId, correct: false, explanation: 'Incorrect. Full explanations unlock after you pass this check.' })
    const result = {
      quizId: gate.quiz.id,
      score,
      passed,
      attempt,
      feedback: publicFeedback,
      weakConceptIds,
      remediation
    }
    // A regenerated check on a change you already attempted is not attempt 1. Gates are keyed by quiz id, so
    // without this every "Generate a fresh check" mints a brand-new independence group and re-enters mastery as
    // first-exposure evidence — three failures then ten regenerations used to read the same as ten clean passes.
    // Scoped to changeId + source, not fingerprint: editing one character of the diff must not reset the count.
    // ponytail: gate storage keeps the 50 most recent gates, so this undercounts past ~50 regenerations of one
    // change — by which point the retry penalty has already floored those attempts at zero and the farmer has
    // deposited 50 worthless evidence items, so the reset buys nothing. Move to a per-change counter if that changes.
    // Only ABANDONED gates count. A gate the student eventually passed already recorded its own struggle at the
    // attempt it took, so re-counting it here would charge honest work twice — and on the git path, where many
    // commits can share a changeId, it made a student's mastery fall as they wrote more correct first-try code.
    const priorAttempts = Object.values(state.gates)
      .filter((other) => other.quiz.id !== gate.quiz.id && other.quiz.changeId === gate.quiz.changeId && other.quiz.source === gate.quiz.source)
      .filter((other) => other.state !== 'passed' && other.state !== 'bypassed')
      .reduce((sum, other) => sum + other.attempt, 0)
    this.mastery?.recordAssessment({
      source: 'change_understanding',
      assessmentId: gate.quiz.id,
      sessionId: gate.quiz.changeId,
      attempt: priorAttempts + attempt,
      answers: gate.privateQuestions.map((question) => {
        const item = feedback.find((candidate) => candidate.questionId === question.id)
        return {
          questionId: question.id,
          conceptId: question.conceptId,
          score: item?.score ?? (item?.correct ? 1 : 0),
          difficulty: question.difficulty,
          format: question.type,
          ...(item?.misconception ? { misconceptionSummary: item.misconception, correctiveExplanation: item.explanation } : {}),
          ...(Boolean(item?.misconception) && question.difficulty === 'hard' && gate.quiz.significance.level === 'critical' ? { criticalMisconception: true } : {})
        }
      })
    })
    const now = new Date().toISOString()
    const updatedState = this.repository.update((value) => {
      const mastery = { ...(scopeKey ? value.classroomMastery[scopeKey] ?? {} : value.mastery) }
      const outcomes = new Map<string, { allCorrect: boolean; misconceptions: string[] }>()
      for (const question of gate.privateQuestions) {
        const concept = gate.quiz.concepts.find((candidate) => candidate.id === question.conceptId)
        if (!concept) continue
        const area = conceptArea(concept)
        // Sandbox mastery is keyed by canonical concept area. Classroom mastery stays keyed by the quiz
        // concept id so a teacher reads back the concepts they assigned.
        const key = scopeKey ? concept.id : area
        const existing = mastery[key] ?? {
          conceptId: key,
          name: scopeKey ? concept.name : conceptAreaName(area),
          area,
          mastery: 50,
          attempts: 0,
          correct: 0,
          updatedAt: now,
          nextReviewAt: null,
          reviewIntervalDays: 0,
          misconceptions: [],
          evidenceQuizIds: []
        }
        const item = feedback.find((entry) => entry.questionId === question.id)
        const correct = Boolean(item?.correct)
        const attempts = existing.attempts + 1
        const correctCount = existing.correct + (correct ? 1 : 0)
        const evidenceWeight = question.difficulty === 'hard' ? 0.16 : question.difficulty === 'medium' ? 0.12 : 0.08
        const nextMastery = Math.round(existing.mastery + ((correct ? 100 : 0) - existing.mastery) * evidenceWeight)
        mastery[key] = { ...existing, attempts, correct: correctCount, mastery: nextMastery, updatedAt: now, evidenceQuizIds: [...new Set([...(existing.evidenceQuizIds ?? []), gate.quiz.id])].slice(-20) }
        const outcome = outcomes.get(key) ?? { allCorrect: true, misconceptions: [] }
        outcome.allCorrect = outcome.allCorrect && correct
        if (item?.misconception) outcome.misconceptions.unshift(item.misconception)
        outcomes.set(key, outcome)
      }
      for (const [key, outcome] of outcomes) {
        const record = mastery[key]
        const reviewIntervalDays = nextReviewIntervalDays(record.reviewIntervalDays ?? 0, outcome.allCorrect)
        mastery[key] = {
          ...record,
          reviewIntervalDays,
          nextReviewAt: reviewDateFrom(now, reviewIntervalDays),
          misconceptions: [...new Set([...outcome.misconceptions, ...(record.misconceptions ?? [])])].slice(0, 5)
        }
      }
      const currentHistory = scopeKey ? value.classroomHistory[scopeKey] ?? [] : value.history
      const history = passed || shouldRemediate ? [{
        id: `${gate.quiz.id}:${attempt}`,
        changeId: gate.quiz.changeId,
        source: gate.quiz.source,
        title: gate.quiz.title,
        significance: gate.quiz.significance.level,
        score,
        outcome: passed ? 'passed' as const : 'failed' as const,
        concepts: gate.quiz.concepts.map((concept) => concept.name),
        completedAt: now,
        durationSeconds: Math.max(0, Math.round((Date.now() - Date.parse(gate.startedAt)) / 1000))
      }, ...currentHistory].slice(0, 500) : currentHistory
      return {
        ...value,
        gates: { ...value.gates, [gate.quiz.id]: { ...value.gates[gate.quiz.id], draftAnswers: answers, lastResult: result, attempt, state: passed ? 'passed' : shouldRemediate ? 'remediation' : 'in_progress', updatedAt: now } },
        ...(scopeKey ? {
          classroomHistory: { ...value.classroomHistory, [scopeKey]: history },
          classroomMastery: { ...value.classroomMastery, [scopeKey]: mastery }
        } : { history, mastery }),
        auditEvents: [...value.auditEvents, { type: passed ? 'quiz_passed' as const : 'quiz_failed' as const, at: now, source: gate.quiz.source, significance: gate.quiz.significance.level }]
      }
    })
    if (classroomScope && this.completionListener) {
      this.completionListener({
        scope: classroomScope,
        quiz: gate.quiz,
        result,
        mastery: Object.values(updatedState.classroomMastery[classroomScopeKey(classroomScope)] ?? {}),
        completedAt: now
      })
    }
    return result
  }

  bypass(quizId: string, rawReason: string): UnderstandingGateStatus {
    const state = this.repository.read()
    const classroomScope = this.getClassroomScope?.() ?? null
    const scopeKey = classroomScope ? classroomScopeKey(classroomScope) : null
    const gate = state.gates[quizId]
    if (!gate) throw new Error('Understanding quiz not found.')
    if (!state.settings.developerBypass) throw new Error('Developer bypass is disabled.')
    if (state.settings.strictMode && gate.quiz.significance.level === 'critical') throw new Error('Strict mode does not allow critical-change bypasses.')
    const reason = typeof rawReason === 'string' ? rawReason.trim() : ''
    if (state.settings.bypassRequiresReason && (reason.length < 8 || reason.length > 500)) throw new Error('Enter a bypass reason between 8 and 500 characters.')
    const now = new Date().toISOString()
    const next = this.repository.update((value) => {
      const entry = { id: `${quizId}:bypass`, changeId: gate.quiz.changeId, source: gate.quiz.source, title: gate.quiz.title, significance: gate.quiz.significance.level, score: null, outcome: 'bypassed' as const, concepts: gate.quiz.concepts.map((concept) => concept.name), completedAt: now, bypassReason: reason || undefined }
      return {
        ...value,
        gates: { ...value.gates, [quizId]: { ...value.gates[quizId], state: 'bypassed', updatedAt: now } },
        ...(scopeKey
          ? { classroomHistory: { ...value.classroomHistory, [scopeKey]: [entry, ...(value.classroomHistory[scopeKey] ?? [])].slice(0, 500) } }
          : { history: [entry, ...value.history].slice(0, 500) }),
        auditEvents: [...value.auditEvents, { type: 'gate_bypassed' as const, at: now, source: gate.quiz.source, significance: gate.quiz.significance.level }]
      }
    })
    return publicStatus(next.gates[quizId])
  }

  recordRejected(change: ChangeInput, significance: ChangeSignificanceResult): void {
    const classroomScope = this.getClassroomScope?.() ?? null
    const scopeKey = classroomScope ? classroomScopeKey(classroomScope) : null
    const now = new Date().toISOString()
    this.repository.update((state) => {
      const entry = {
        id: `${change.id}:rejected:${now}`,
        changeId: change.id,
        source: change.source,
        title: change.title.slice(0, 160),
        significance: significance.level,
        score: null,
        outcome: 'rejected' as const,
        concepts: significance.detectedConcepts,
        completedAt: now
      }
      return {
        ...state,
        ...(scopeKey
          ? { classroomHistory: { ...state.classroomHistory, [scopeKey]: [entry, ...(state.classroomHistory[scopeKey] ?? [])].slice(0, 500) } }
          : { history: [entry, ...state.history].slice(0, 500) }),
        auditEvents: [...state.auditEvents, {
        type: 'change_rejected' as const,
        at: now,
        source: change.source,
        significance: significance.level,
        reasonCount: significance.triggerReasons.length
      }]
      }
    })
  }

  assertUnlocked(changeId: string, source: ChangeSource, fingerprint: string): void {
    const matchingChange = Object.values(this.repository.read().gates).filter((gate) => gate.quiz.changeId === changeId && gate.quiz.source === source)
    const exact = matchingChange.find((gate) => gate.quiz.fingerprint === fingerprint)
    if (!exact && matchingChange.length > 0) throw new Error('This change changed after the understanding check. Complete a fresh quiz.')
    if (!exact || !['passed', 'bypassed'].includes(exact.state)) throw new Error('Pass the understanding check before continuing.')
  }
}
