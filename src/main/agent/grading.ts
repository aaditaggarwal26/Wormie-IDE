import type { QuizResult, QuizSubmission } from '../../shared/contracts'

export type AnswerKey = Array<{
  questionId: string
  correctOption: number
  explanation: string
  conceptIndex: number
  conceptId?: string
  difficulty?: 'easy' | 'medium' | 'hard'
  format?: 'multiple_choice'
}>

// A 3-5 question quiz can only express scores in steps of 20-33 points, so a rounded
// percentage turns any bar above 67% into "answer everything correctly". Allow the single
// miss the configured bar cannot express, unless it was set high enough to mean perfection.
export function allowedMisses(passingScore: number): number {
  return passingScore >= 90 ? 0 : 1
}

export function requiredCorrect(questionCount: number, passingScore: number): number {
  return Math.max(1, questionCount - allowedMisses(passingScore))
}

export function gradeQuiz(submission: QuizSubmission, answerKey: AnswerKey, passingScore: number): QuizResult {
  if (answerKey.length === 0) throw new Error('This learning session has no quiz.')
  const correct = answerKey.map((answer) => submission.answers[answer.questionId] === answer.correctOption)
  const correctAnswers = correct.filter(Boolean).length
  const score = Math.round((correctAnswers / answerKey.length) * 100)
  const passed = correctAnswers >= requiredCorrect(answerKey.length, passingScore)
  const feedback = answerKey.map((answer, index) => ({
    questionId: answer.questionId,
    correct: correct[index],
    // The same questions are re-served on retry, so releasing the rationale for a miss
    // hands over the answer key. Point at the concept instead until the check is passed.
    explanation: correct[index] || passed
      ? answer.explanation
      : 'Not quite. Re-read the concept above, then try again.',
    ...(correct[index] || passed ? {} : { conceptIndex: answer.conceptIndex })
  }))
  return { score, passed, feedback }
}
