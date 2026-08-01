import type { QuizResult } from '../../shared/contracts'
import type { AssessmentAnswerEvidence, MasteryService } from '../mastery/service'
import type { AnswerKey } from './grading'

export type EvidenceRecorder = Pick<MasteryService, 'recordAssessment'>

export function recordPrerequisiteQuizEvidence(
  mastery: EvidenceRecorder,
  sessionId: string,
  attempt: number,
  result: QuizResult,
  answerKey: AnswerKey
): void {
  const answers = result.feedback.flatMap((feedback): AssessmentAnswerEvidence[] => {
    const key = answerKey.find((candidate) => candidate.questionId === feedback.questionId)
    // No concept, no evidence: mislabelled evidence corrupts a concept's mastery, missing evidence only thins it.
    if (!key?.conceptId) return []
    return [{
      questionId: feedback.questionId,
      conceptId: key.conceptId,
      score: feedback.correct ? 1 : 0,
      difficulty: key.difficulty ?? 'medium',
      format: key.format ?? 'multiple_choice'
    }]
  })
  if (answers.length === 0) return
  mastery.recordAssessment({ source: 'prerequisite_quiz', assessmentId: sessionId, sessionId, attempt, answers })
}
