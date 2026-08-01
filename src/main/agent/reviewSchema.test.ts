import { describe, expect, it } from 'vitest'
import { reviewDraftSchema } from './schemas'
import { schemaSummary } from './provider'

const question = {
  prompt: 'Which call validates renderer input before a write?',
  options: ['The preload bridge', 'The main-process handler', 'The React component'],
  correctOption: 1,
  difficulty: 'medium' as const,
  explanation: 'Main owns validation because the renderer is untrusted.'
}

describe('mastery review draft', () => {
  it('accepts a grounded review quiz', () => {
    const draft = reviewDraftSchema.parse({ title: 'IPC trust review', questions: [question, question, question] })
    expect(draft.questions).toHaveLength(3)
  })

  it('rejects a correct option that references a missing answer', () => {
    const result = reviewDraftSchema.safeParse({
      title: 'IPC trust review',
      questions: [{ ...question, correctOption: 4 }, question, question]
    })
    expect(result.success).toBe(false)
  })

  it('rejects a quiz with too few questions', () => {
    expect(reviewDraftSchema.safeParse({ title: 'Short', questions: [question] }).success).toBe(false)
  })

  it('describes its own shape instead of falling back to the understanding quiz', () => {
    expect(schemaSummary('review-quiz')).toContain('correctOption')
    expect(schemaSummary('review-quiz')).not.toContain('sourceReferences')
  })
})
