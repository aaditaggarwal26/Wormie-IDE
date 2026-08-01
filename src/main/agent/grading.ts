import type { MasteryEvidenceFormat, QuizResult, QuizSubmission } from '../../shared/contracts'
import { resolveOrRegisterConcept } from '../mastery/catalog'
import type { LearningDraft } from './schemas'

export type AnswerKey = Array<{
  questionId: string
  correctOption: number
  explanation: string
  conceptId?: string
  difficulty?: 'easy' | 'medium' | 'hard'
  format?: MasteryEvidenceFormat
}>

// resolveOrRegisterConcept mints custom.<hash> ids that resolveConcept can never resolve again,
// and MasteryService.recordAssessment resolves a second time — so only canonical hits are safe to
// pre-resolve. Anything else passes through as its raw term for the service to register once.
function catalogConceptId(term: string): string {
  const concept = resolveOrRegisterConcept(term)
  return concept.id.startsWith('custom.') ? term : concept.id
}

export function learningAnswerKey(draft: LearningDraft, questionIds: string[]): AnswerKey {
  return draft.quiz.map((question, index) => ({
    questionId: questionIds[index],
    correctOption: question.correctOption,
    explanation: question.explanation,
    // An unlabelled question stays unmapped: it is dropped as evidence downstream, which beats
    // crediting the lesson's first concept for an answer that may test something else entirely.
    ...(question.conceptId ? { conceptId: catalogConceptId(question.conceptId) } : {}),
    difficulty: question.difficulty,
    format: question.type
  }))
}

export function gradeQuiz(submission: QuizSubmission, answerKey: AnswerKey, passingScore: number): QuizResult {
  if (answerKey.length === 0) throw new Error('This learning session has no quiz.')
  const feedback = answerKey.map((answer) => ({
    questionId: answer.questionId,
    correct: submission.answers[answer.questionId] === answer.correctOption,
    explanation: answer.explanation
  }))
  const correctAnswers = feedback.filter((answer) => answer.correct).length
  const score = Math.round((correctAnswers / answerKey.length) * 100)
  return { score, passed: score >= passingScore, feedback }
}
