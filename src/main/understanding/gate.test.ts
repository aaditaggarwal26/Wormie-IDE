import { describe, expect, it, vi } from 'vitest'
import type { ChangeInput, PrivateQuizQuestion, UnderstandingQuiz } from '../../shared/contracts'
import { canonicalConcepts } from '../mastery/catalog'
import { KnowledgeGraph } from '../mastery/graph'
import { MasteryRepository } from '../mastery/repository'
import { MasteryService } from '../mastery/service'
import { UnderstandingGateService } from './gate'
import { fingerprintChange } from './fingerprint'
import { classifyChange, defaultUnderstandingSettings } from './significance'
import { UnderstandingRepository } from './store'

class MemoryStorage {
  value: unknown
  get(): unknown { return this.value }
  set(_key: string, value: unknown): void { this.value = value }
}

const change: ChangeInput = {
  id: 'proposal-1', source: 'ai_proposal', title: 'Protect session handling', files: [
    { path: 'src/auth/session.ts', status: 'modified', additions: 10, deletions: 3, patch: '+httpOnly: true' }
  ]
}
const privateQuestions: PrivateQuizQuestion[] = [
  { id: 'q1', type: 'multiple_choice', conceptId: 'auth', prompt: 'Why httpOnly?', options: [{ id: 'xss', label: 'Limits script access' }, { id: 'style', label: 'Changes CSS' }], correctAnswer: 'xss', explanation: 'It limits script access.', difficulty: 'medium', sourceReferences: [{ path: 'src/auth/session.ts' }], weight: 1 }
]

function quiz(): UnderstandingQuiz {
  const significance = classifyChange(change, defaultUnderstandingSettings)
  return {
    id: 'quiz-1', changeId: change.id, source: change.source, fingerprint: fingerprintChange(change), diffFingerprint: fingerprintChange(change), quizVersion: 1, promptVersion: 'test-v1', modelIdentifier: 'test-model',
    title: change.title, summary: 'Session cookies are now script-inaccessible.', whyThisMatters: 'This changes the security boundary.', flowSummary: 'Request -> session middleware -> cookie.', risks: ['Incorrect flags can break sign-in.'], concepts: [{ id: 'auth', name: 'Cookie security', summary: 'Browser cookie boundaries.' }],
    questions: privateQuestions.map(({ correctAnswer: _correct, explanation: _explanation, gradingRubric: _rubric, weight: _weight, ...question }) => question),
    passingScore: 80, estimatedMinutes: 2, significance, createdAt: '2026-07-14T00:00:00.000Z', updatedAt: '2026-07-14T00:00:00.000Z'
  }
}

describe('UnderstandingGateService', () => {
  it('restores an autosaved in-progress gate after restart', () => {
    const storage = new MemoryStorage()
    const first = new UnderstandingGateService(new UnderstandingRepository(storage))
    first.createGate(change, quiz(), privateQuestions)
    first.saveAnswers('quiz-1', { q1: { value: 'style' } })
    const restored = new UnderstandingGateService(new UnderstandingRepository(storage)).getStatus(change.id, fingerprintChange(change))
    expect(restored?.state).toBe('in_progress')
    expect(restored?.draftAnswers.q1.value).toBe('style')
  })

  it('unlocks only the exact fingerprint after a passing answer', async () => {
    const service = new UnderstandingGateService(new UnderstandingRepository(new MemoryStorage()))
    service.createGate(change, quiz(), privateQuestions)
    const result = await service.submit({ quizId: 'quiz-1', answers: { q1: { value: 'xss' } } })
    expect(result.passed).toBe(true)
    expect(service.assertUnlocked(change.id, change.source, fingerprintChange(change))).toBeUndefined()
    expect(() => service.assertUnlocked(change.id, change.source, 'materially-edited')).toThrow(/changed/i)
  })

  it('records canonical question evidence in the shared mastery service', async () => {
    const recordAssessment = vi.fn(() => ({ acceptedEvidenceIds: ['e1'], conceptIds: ['authentication.sessions'] }))
    const service = new UnderstandingGateService(new UnderstandingRepository(new MemoryStorage()), undefined, undefined, { recordAssessment })
    service.createGate(change, quiz(), privateQuestions)
    await service.submit({ quizId: 'quiz-1', answers: { q1: { value: 'style' } } })
    expect(recordAssessment).toHaveBeenCalledWith(expect.objectContaining({
      source: 'change_understanding', assessmentId: 'quiz-1', attempt: 1,
      answers: [expect.objectContaining({ questionId: 'q1', score: 0, difficulty: 'medium', format: 'multiple_choice' })]
    }))
  })

  it('moves a failed retry to targeted remediation', async () => {
    const service = new UnderstandingGateService(new UnderstandingRepository(new MemoryStorage()), undefined, async () => 'Trace the cookie boundary from middleware to browser storage, then explain the XSS consequence.')
    service.createGate(change, quiz(), privateQuestions)
    await service.submit({ quizId: 'quiz-1', answers: { q1: { value: 'style' } } })
    const second = await service.submit({ quizId: 'quiz-1', answers: { q1: { value: 'style' } } })
    expect(second.passed).toBe(false)
    expect(second.remediation).toMatch(/cookie boundary/i)
    expect(service.getStatus(change.id, fingerprintChange(change))?.state).toBe('remediation')
  })

  it('audits configured bypasses and rejects strict critical bypasses', () => {
    const repository = new UnderstandingRepository(new MemoryStorage())
    repository.setSettings({ ...defaultUnderstandingSettings, developerBypass: true })
    const service = new UnderstandingGateService(repository)
    service.createGate(change, quiz(), privateQuestions)
    expect(service.bypass('quiz-1', 'Reviewed during incident response').state).toBe('bypassed')
    expect(repository.read().history[0].bypassReason).toBe('Reviewed during incident response')

    repository.setSettings({ ...defaultUnderstandingSettings, developerBypass: true, strictMode: true })
    const criticalQuiz = { ...quiz(), id: 'quiz-2', significance: { ...quiz().significance, level: 'critical' as const } }
    service.createGate({ ...change, id: 'critical' }, { ...criticalQuiz, changeId: 'critical' }, privateQuestions)
    expect(() => service.bypass('quiz-2', 'No')).toThrow(/strict mode/i)
  })

  it('records rejection without persisting source code or filenames in telemetry', () => {
    const repository = new UnderstandingRepository(new MemoryStorage())
    const service = new UnderstandingGateService(repository)
    service.recordRejected(change, classifyChange(change, defaultUnderstandingSettings))
    expect(repository.read().history[0].outcome).toBe('rejected')
    expect(JSON.stringify(repository.read().auditEvents)).not.toContain('session.ts')
  })

  it('requires every hard critical question even when the aggregate score passes', async () => {
    const service = new UnderstandingGateService(new UnderstandingRepository(new MemoryStorage()))
    const criticalQuestions: PrivateQuizQuestion[] = [
      privateQuestions[0],
      { ...privateQuestions[0], id: 'q2', difficulty: 'hard', correctAnswer: 'xss', weight: 3 }
    ]
    const criticalQuiz = { ...quiz(), id: 'quiz-critical', significance: { ...quiz().significance, level: 'critical' as const }, passingScore: 20, questions: criticalQuestions.map(({ correctAnswer: _c, explanation: _e, weight: _w, ...question }) => question) }
    service.createGate(change, criticalQuiz, criticalQuestions)
    const result = await service.submit({ quizId: criticalQuiz.id, answers: { q1: { value: 'xss' }, q2: { value: 'style' } } })
    expect(result.score).toBe(25)
    expect(result.passed).toBe(false)
    expect(result.weakConceptIds).toContain('auth')
  })

  it('caps a gate at three attempts before requiring a fresh check', async () => {
    const service = new UnderstandingGateService(new UnderstandingRepository(new MemoryStorage()))
    service.createGate(change, quiz(), privateQuestions)
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await service.submit({ quizId: 'quiz-1', answers: { q1: { value: 'style' } } })
    }
    await expect(service.submit({ quizId: 'quiz-1', answers: { q1: { value: 'xss' } } })).rejects.toThrow(/fresh check/i)
  })

  it('withholds revealing explanations until the check is passed', async () => {
    const service = new UnderstandingGateService(new UnderstandingRepository(new MemoryStorage()))
    service.createGate(change, quiz(), privateQuestions)
    const failed = await service.submit({ quizId: 'quiz-1', answers: { q1: { value: 'style' } } })
    expect(failed.feedback[0].correct).toBe(false)
    expect(failed.feedback[0].explanation).not.toMatch(/script access/i)
    expect(failed.feedback[0].misconception).toBeUndefined()
    const passed = await service.submit({ quizId: 'quiz-1', answers: { q1: { value: 'xss' } } })
    expect(passed.feedback[0].explanation).toMatch(/script access/i)
  })

  it('keys mastery by canonical concept area and schedules the first review', async () => {
    const service = new UnderstandingGateService(new UnderstandingRepository(new MemoryStorage()))
    service.createGate(change, quiz(), privateQuestions)
    await service.submit({ quizId: 'quiz-1', answers: { q1: { value: 'xss' } } })
    const record = service.getHistory().mastery[0]
    expect(record.conceptId).toBe('authentication')
    expect(record.area).toBe('authentication')
    expect(record.name).toBe('Authentication')
    expect(record.reviewIntervalDays).toBe(1)
    expect(record.nextReviewAt).not.toBeNull()
  })

  it('advances the review interval after a passing outcome', async () => {
    const repository = new UnderstandingRepository(new MemoryStorage())
    repository.update((state) => ({ ...state, mastery: { authentication: { conceptId: 'authentication', name: 'Authentication', area: 'authentication', mastery: 60, attempts: 2, correct: 1, updatedAt: '2026-07-01T00:00:00.000Z', nextReviewAt: null, reviewIntervalDays: 3, misconceptions: [], evidenceQuizIds: [] } } }))
    const service = new UnderstandingGateService(repository)
    service.createGate(change, quiz(), privateQuestions)
    await service.submit({ quizId: 'quiz-1', answers: { q1: { value: 'xss' } } })
    expect(repository.read().mastery.authentication.reviewIntervalDays).toBe(7)
  })

  it('resets the review interval and keeps the five most recent misconceptions after a failure', async () => {
    const repository = new UnderstandingRepository(new MemoryStorage())
    repository.update((state) => ({ ...state, mastery: { authentication: { conceptId: 'authentication', name: 'Authentication', area: 'authentication', mastery: 60, attempts: 2, correct: 1, updatedAt: '2026-07-01T00:00:00.000Z', nextReviewAt: null, reviewIntervalDays: 14, misconceptions: ['m1', 'm2', 'm3', 'm4', 'm5'], evidenceQuizIds: [] } } }))
    const service = new UnderstandingGateService(repository, async () => ({ correct: false, explanation: 'Not yet.', misconception: 'Thinks cookies are encrypted' }))
    const open: PrivateQuizQuestion = { id: 'open', type: 'short_answer', conceptId: 'auth', prompt: 'Explain', correctAnswer: 'rubric', gradingRubric: 'Mention script access.', explanation: 'Cookie boundary.', difficulty: 'medium', sourceReferences: [{ path: 'src/auth/session.ts' }], weight: 1 }
    const openQuiz = { ...quiz(), id: 'quiz-open', questions: [(({ correctAnswer: _c, explanation: _e, gradingRubric: _r, weight: _w, ...question }) => question)(open)] }
    service.createGate(change, openQuiz, [open])
    await service.submit({ quizId: 'quiz-open', answers: { open: { value: 'Because it is safer.' } } })
    const record = repository.read().mastery.authentication
    expect(record.reviewIntervalDays).toBe(1)
    expect(record.misconceptions).toEqual(['Thinks cookies are encrypted', 'm1', 'm2', 'm3', 'm4'])
  })

  it('decays overdue mastery on read without rewriting stored values', () => {
    const repository = new UnderstandingRepository(new MemoryStorage())
    const overdue = new Date(Date.now() - 10 * 86_400_000).toISOString()
    repository.update((state) => ({ ...state, mastery: { authentication: { conceptId: 'authentication', name: 'Authentication', area: 'authentication', mastery: 80, attempts: 4, correct: 3, updatedAt: overdue, nextReviewAt: overdue, reviewIntervalDays: 7, misconceptions: [], evidenceQuizIds: [] } } }))
    const service = new UnderstandingGateService(repository)
    expect(service.getHistory().mastery[0].mastery).toBe(60)
    expect(repository.read().mastery.authentication.mastery).toBe(80)
  })

  it('preserves answers without consuming an attempt when semantic grading fails', async () => {
    const open: PrivateQuizQuestion = { id: 'open', type: 'short_answer', conceptId: 'auth', prompt: 'Explain', correctAnswer: 'rubric', gradingRubric: 'Mention script access.', explanation: 'Cookie boundary.', difficulty: 'hard', sourceReferences: [{ path: 'src/auth/session.ts' }], weight: 2 }
    const service = new UnderstandingGateService(new UnderstandingRepository(new MemoryStorage()), async () => { throw new Error('Provider unavailable') })
    const openQuiz = { ...quiz(), id: 'quiz-open', questions: [(({ correctAnswer: _c, explanation: _e, gradingRubric: _r, weight: _w, ...question }) => question)(open)] }
    service.createGate(change, openQuiz, [open])
    await expect(service.submit({ quizId: openQuiz.id, answers: { open: { value: 'It prevents renderer script access.' } } })).rejects.toThrow(/Provider unavailable/)
    const restored = service.getStatus(change.id, fingerprintChange(change))
    expect(restored?.draftAnswers.open.value).toMatch(/renderer/)
    expect(restored?.lastResult).toBeNull()
  })

  it('keeps classroom mastery separate from sandbox mastery and emits a sync event', async () => {
    const repository = new UnderstandingRepository(new MemoryStorage())
    const service = new UnderstandingGateService(repository, undefined, undefined, () => ({
      classroomId: 'classroom-1',
      assignmentId: 'assignment-1',
      userId: 'student-1'
    }))
    let completionClassroom: string | null = null
    service.setCompletionListener((completion) => { completionClassroom = completion.scope.classroomId })
    service.createGate(change, quiz(), privateQuestions)

    await service.submit({ quizId: 'quiz-1', answers: { q1: { value: 'xss' } } })

    expect(repository.read().mastery).toEqual({})
    expect(repository.read().classroomMastery['classroom-1:student-1'].auth.mastery).toBeGreaterThan(50)
    expect(service.getHistory().mastery[0].conceptId).toBe('auth')
    expect(completionClassroom).toBe('classroom-1')
  })

  it('keeps the same student mastery independent across classrooms', async () => {
    const repository = new UnderstandingRepository(new MemoryStorage())
    let classroomId = 'classroom-1'
    const service = new UnderstandingGateService(repository, undefined, undefined, () => ({ classroomId, assignmentId: null, userId: 'student-1' }))
    service.createGate(change, quiz(), privateQuestions)
    await service.submit({ quizId: 'quiz-1', answers: { q1: { value: 'xss' } } })

    classroomId = 'classroom-2'
    service.createGate(change, { ...quiz(), id: 'quiz-2', questions: quiz().questions.map((question) => ({ ...question, id: question.id.replace('quiz-1', 'quiz-2') })) }, privateQuestions)
    await service.submit({ quizId: 'quiz-2', answers: { q1: { value: 'style' } } })

    const state = repository.read()
    expect(state.classroomMastery['classroom-1:student-1'].auth.mastery).not.toBe(state.classroomMastery['classroom-2:student-1'].auth.mastery)
  })

  it('keeps local mastery private between students in the same classroom', async () => {
    const repository = new UnderstandingRepository(new MemoryStorage())
    let userId = 'student-1'
    const service = new UnderstandingGateService(repository, undefined, undefined, () => ({ classroomId: 'classroom-1', assignmentId: null, userId }))
    service.createGate(change, quiz(), privateQuestions)
    await service.submit({ quizId: 'quiz-1', answers: { q1: { value: 'xss' } } })

    userId = 'student-2'
    expect(service.getHistory()).toEqual({ history: [], mastery: [] })
  })
})

const MASTERY_NOW = '2026-07-19T12:00:00.000Z'

function changeNamed(id: string): ChangeInput {
  return { ...change, id, files: [{ ...change.files[0], patch: `+httpOnly: true // ${id}` }] }
}

/** Mirrors production: every generated quiz mints a new quiz id and `${quizId}:${index}` question ids. */
function freshQuiz(quizId: string, target: ChangeInput = change) {
  const questions: PrivateQuizQuestion[] = privateQuestions.map((question, index) => ({ ...question, id: `${quizId}:${index}` }))
  const base = quiz()
  return {
    questions,
    quiz: {
      ...base, id: quizId, changeId: target.id, fingerprint: fingerprintChange(target), diffFingerprint: fingerprintChange(target),
      questions: questions.map(({ correctAnswer: _c, explanation: _e, gradingRubric: _r, weight: _w, ...question }) => question)
    } satisfies UnderstandingQuiz
  }
}

function masteryHarness() {
  const masteryRepository = new MasteryRepository(new MemoryStorage(), [], MASTERY_NOW)
  const mastery = new MasteryService(masteryRepository, new KnowledgeGraph(canonicalConcepts), () => MASTERY_NOW)
  const gates = new UnderstandingGateService(new UnderstandingRepository(new MemoryStorage()), undefined, undefined, mastery)
  const take = async (quizId: string, correct: boolean, target: ChangeInput = change) => {
    const fresh = freshQuiz(quizId, target)
    gates.createGate(target, fresh.quiz, fresh.questions)
    return gates.submit({ quizId, answers: { [fresh.questions[0].id]: { value: correct ? 'xss' : 'style' } } })
  }
  const retake = (quizId: string, correct: boolean) => gates.submit({ quizId, answers: { [`${quizId}:0`]: { value: correct ? 'xss' : 'style' } } })
  const read = () => {
    const conceptId = Object.keys(masteryRepository.read().profile.concepts)[0]
    return { ...mastery.getConceptDetail(conceptId).concept, items: masteryRepository.read().profile.concepts[conceptId].evidenceIds.length }
  }
  return { gates, mastery, take, retake, read }
}

describe('understanding gate mastery evidence', () => {
  it('sinks the fresh-check farmer far below the honest control', async () => {
    const honest = masteryHarness()
    for (let index = 0; index < 10; index += 1) await honest.take(`honest-${index}`, true, changeNamed(`change-${index}`))
    const control = honest.read()

    const farmer = masteryHarness()
    await farmer.take('farm-0', false)
    await farmer.retake('farm-0', false)
    await farmer.retake('farm-0', false)
    await expect(farmer.retake('farm-0', true)).rejects.toThrow(/fresh check/i)
    for (let index = 1; index <= 10; index += 1) await farmer.take(`farm-${index}`, true)
    const farmed = farmer.read()

    // Boundary: the farmer must land below 60 — the prerequisite gate — and never read 'strong'. Measured
    // control 90 'strong'; farmer 87 'strong' before this fix, 15 'weak' after. Both still carry the same
    // 11 evidence items and near-identical confidence, so the separation is mastery, not volume.
    expect(control.mastery).toBeGreaterThanOrEqual(85)
    expect(control.status).toBe('strong')
    expect(farmed.mastery).toBeLessThan(60)
    expect(farmed.status).not.toBe('strong')
    expect(control.mastery - farmed.mastery).toBeGreaterThan(30)
  })

  it('lets a student who fails, studies, and passes a fresh check keep making progress', async () => {
    const quitter = masteryHarness()
    await quitter.take('quit-0', false)
    await quitter.retake('quit-0', false)
    await quitter.retake('quit-0', false)
    const gaveUp = quitter.read()

    const student = masteryHarness()
    await student.take('study-0', false)
    await student.retake('study-0', false)
    await student.retake('study-0', false)
    await student.take('study-1', true)
    // Measured: gave up 31, passed the fresh check 37. Discounted, because it took four tries — but progress.
    const afterRemediation = student.read()
    expect(afterRemediation.mastery).toBeGreaterThan(gaveUp.mastery)

    // And the discount is scoped to the change they struggled with: eight honest checks on new changes take
    // the same student to a measured 82 'proficient'. One bad day is not a lock-out.
    for (let index = 0; index < 8; index += 1) await student.take(`recovered-${index}`, true, changeNamed(`later-${index}`))
    const recovered = student.read()
    expect(recovered.mastery).toBeGreaterThan(70)
    expect(recovered.status).not.toBe('weak')
  })

  it('does not charge an honest student for gates they passed on the same change', async () => {
    // Every staged commit in a repository used to share one changeId, so summing prior attempts across gates
    // made mastery FALL as a student wrote more correct first-try code: measured 74 at three perfect commits,
    // 54 by seven — under the prerequisite gate — and 27 by fifteen. Passed gates now contribute nothing.
    const student = masteryHarness()
    for (let index = 0; index < 15; index += 1) await student.take(`commit-${index}`, true)
    const after = student.read()
    expect(after.mastery).toBeGreaterThanOrEqual(85)
    expect(after.status).toBe('strong')
  })

  it('counts ten distinct questions on one concept as ten independent evidence items', async () => {
    const student = masteryHarness()
    for (let index = 0; index < 10; index += 1) await student.take(`distinct-${index}`, true, changeNamed(`distinct-change-${index}`))
    expect(student.read().items).toBe(10)
  })
})
