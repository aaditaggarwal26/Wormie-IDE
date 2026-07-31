import { describe, expect, it } from 'vitest'
import { learningDraftSchema } from './schemas'
import { schemaSummary } from './provider'

const concepts = [
  { name: 'IPC validation', whyItMatters: 'Main owns trust.', mentalModel: 'Validate at the boundary.', commonMistake: 'Trusting the renderer.' },
  { name: 'Electron process model', whyItMatters: 'Processes differ.', mentalModel: 'Main, preload, renderer.', commonMistake: 'Node in the renderer.' }
]
const legacyQuestion = {
  prompt: 'Where is renderer input validated?',
  options: ['The preload bridge', 'The main-process handler', 'The React component'],
  correctOption: 1,
  explanation: 'Main owns validation because the renderer is untrusted.'
}
const draft = (quiz: unknown[]) => ({ concepts, lessonSummary: 'Trust boundaries.', quiz })

describe('learning draft', () => {
  it('still parses the old four-field question shape with explicit defaults', () => {
    const parsed = learningDraftSchema.parse(draft([legacyQuestion, legacyQuestion, legacyQuestion]))
    expect(parsed.quiz[0].difficulty).toBe('medium')
    expect(parsed.quiz[0].type).toBe('multiple_choice')
    expect(parsed.quiz[0].conceptId).toBeUndefined()
  })

  it('keeps the labelled concept, difficulty, and format when the model supplies them', () => {
    const parsed = learningDraftSchema.parse(draft([
      { ...legacyQuestion, conceptId: 'IPC validation', difficulty: 'hard', type: 'spot_the_bug' },
      legacyQuestion,
      { ...legacyQuestion, options: ['True', 'False'], correctOption: 0, type: 'true_false', difficulty: 'easy' }
    ]))
    expect(parsed.quiz[0]).toMatchObject({ conceptId: 'IPC validation', difficulty: 'hard', type: 'spot_the_bug' })
    expect(parsed.quiz[2]).toMatchObject({ type: 'true_false', difficulty: 'easy' })
  })

  it('rejects a question concept that is not one of the lesson concepts', () => {
    const result = learningDraftSchema.safeParse(draft([
      { ...legacyQuestion, conceptId: 'Rust borrow checker' }, legacyQuestion, legacyQuestion
    ]))
    expect(result.success).toBe(false)
  })

  it('rejects option counts that contradict the declared type', () => {
    expect(learningDraftSchema.safeParse(draft([
      { ...legacyQuestion, type: 'true_false' }, legacyQuestion, legacyQuestion
    ])).success).toBe(false)
    expect(learningDraftSchema.safeParse(draft([
      { ...legacyQuestion, options: ['Yes', 'No'], correctOption: 0 }, legacyQuestion, legacyQuestion
    ])).success).toBe(false)
  })

  it('describes its own shape instead of falling back to the understanding quiz', () => {
    const summary = schemaSummary('learning')
    expect(summary).toContain('"conceptId"?: string')
    expect(summary).toContain('"difficulty"?: "easy" | "medium" | "hard"')
    expect(summary).toContain('"type"?: "multiple_choice" | "true_false" | "predict_behavior" | "spot_the_bug"')
    expect(summary).not.toContain('sourceReferences')
  })
})
