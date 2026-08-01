import { describe, expect, it } from 'vitest'
import { gradeQuiz, requiredCorrect } from './grading'

const key = [
  { questionId: 'q1', correctOption: 1, explanation: 'One', conceptIndex: 0 },
  { questionId: 'q2', correctOption: 0, explanation: 'Two', conceptIndex: 1 },
  { questionId: 'q3', correctOption: 2, explanation: 'Three', conceptIndex: 1 }
]

describe('gradeQuiz', () => {
  it('unlocks only at the server-owned threshold', () => {
    const result = gradeQuiz({ sessionId: 'session', answers: { q1: 1, q2: 0, q3: 1 } }, key, 60)
    expect(result.score).toBe(67)
    expect(result.passed).toBe(true)
  })

  it('treats missing answers as incorrect', () => {
    const result = gradeQuiz({ sessionId: 'session', answers: {} }, key, 60)
    expect(result.score).toBe(0)
    expect(result.passed).toBe(false)
  })

  it('lets one miss through a bar the question count cannot express', () => {
    // 2/3 rounds to 67%, so a literal 80% comparison would demand a perfect score.
    const result = gradeQuiz({ sessionId: 'session', answers: { q1: 1, q2: 0, q3: 1 } }, key, 80)
    expect(result.score).toBe(67)
    expect(result.passed).toBe(true)
    expect(requiredCorrect(3, 80)).toBe(2)
  })

  it('still demands a perfect score when the bar is set to 90 or above', () => {
    const result = gradeQuiz({ sessionId: 'session', answers: { q1: 1, q2: 0, q3: 1 } }, key, 90)
    expect(result.passed).toBe(false)
    expect(requiredCorrect(3, 90)).toBe(3)
  })

  it('withholds the rationale for a miss until the check is passed', () => {
    const failed = gradeQuiz({ sessionId: 'session', answers: { q1: 0, q2: 1, q3: 1 } }, key, 80)
    expect(failed.passed).toBe(false)
    expect(failed.feedback.map((item) => item.explanation)).not.toContain('One')
    expect(failed.feedback.every((item) => item.correct || item.explanation.startsWith('Not quite.'))).toBe(true)
  })

  it('points a miss back at the concept that taught it', () => {
    const failed = gradeQuiz({ sessionId: 'session', answers: { q1: 0, q2: 1, q3: 1 } }, key, 80)
    expect(failed.feedback.flatMap((item) => item.conceptIndex ?? [])).toEqual([0, 1, 1])
  })

  it('releases every explanation once the check is passed', () => {
    const passed = gradeQuiz({ sessionId: 'session', answers: { q1: 1, q2: 0, q3: 1 } }, key, 80)
    expect(passed.passed).toBe(true)
    expect(passed.feedback.map((item) => item.explanation)).toEqual(['One', 'Two', 'Three'])
    expect(passed.feedback.every((item) => item.conceptIndex === undefined)).toBe(true)
  })
})
