import { describe, expect, it } from 'vitest'
import { gradeQuiz, learningAnswerKey } from './grading'
import { learningDraftSchema } from './schemas'

const key = [
  { questionId: 'q1', correctOption: 1, explanation: 'One' },
  { questionId: 'q2', correctOption: 0, explanation: 'Two' },
  { questionId: 'q3', correctOption: 2, explanation: 'Three' }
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
})

const concepts = [
  { name: 'IPC validation', whyItMatters: 'Main owns trust.', mentalModel: 'Validate at the boundary.', commonMistake: 'Trusting the renderer.' },
  { name: 'Quantum bogosort', whyItMatters: 'It is not in the catalog.', mentalModel: 'Off-catalog.', commonMistake: 'Assuming it resolves.' }
]
const question = { prompt: 'Where?', options: ['a', 'b', 'c'], correctOption: 1, explanation: 'Main.' }

describe('learningAnswerKey', () => {
  it('lands each question on its own catalog concept with its real difficulty and format', () => {
    const draft = learningDraftSchema.parse({
      concepts,
      lessonSummary: 'Trust boundaries.',
      quiz: [
        { ...question, conceptId: 'IPC validation', difficulty: 'hard', type: 'spot_the_bug' },
        { ...question, conceptId: 'Quantum bogosort' },
        question
      ]
    })
    expect(learningAnswerKey(draft, ['q1', 'q2', 'q3'])).toEqual([
      { questionId: 'q1', correctOption: 1, explanation: 'Main.', conceptId: 'ipc.validation', difficulty: 'hard', format: 'spot_the_bug' },
      // Off-catalog concepts stay raw so MasteryService mints one stable custom id instead of re-hashing ours.
      { questionId: 'q2', correctOption: 1, explanation: 'Main.', conceptId: 'Quantum bogosort', difficulty: 'medium', format: 'multiple_choice' },
      // Unlabelled questions stay unmapped rather than being credited to the lesson's first concept.
      { questionId: 'q3', correctOption: 1, explanation: 'Main.', difficulty: 'medium', format: 'multiple_choice' }
    ])
  })
})
