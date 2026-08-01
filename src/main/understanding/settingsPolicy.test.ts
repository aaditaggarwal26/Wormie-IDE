import { describe, expect, it } from 'vitest'
import { assertGateNotWeakened } from './index'
import { defaultUnderstandingSettings } from './significance'

const settings = (overrides = {}) => ({ ...defaultUnderstandingSettings, ...overrides })

describe('assertGateNotWeakened', () => {
  it('rejects turning the gate off', () => {
    expect(() => assertGateNotWeakened(settings(), settings({ enabled: false }))).toThrow(/cannot be turned off/)
  })

  it('rejects ungating AI apply and commits', () => {
    expect(() => assertGateNotWeakened(settings(), settings({ requireBeforeAiApply: false }))).toThrow(/cannot be turned off/)
    expect(() => assertGateNotWeakened(settings(), settings({ requireBeforeCommit: false }))).toThrow(/cannot be turned off/)
  })

  it('rejects self-granted developer bypass', () => {
    expect(() => assertGateNotWeakened(settings(), settings({ developerBypass: true }))).toThrow(/Developer bypass/)
  })

  it('rejects lowering the bar or narrowing the trigger', () => {
    expect(() => assertGateNotWeakened(settings(), settings({ passingScore: 60 }))).toThrow(/passing score/)
    expect(() => assertGateNotWeakened(settings({ triggerLevel: 'minor' }), settings({ triggerLevel: 'major' }))).toThrow(/trigger/)
  })

  it('allows strengthening the gate and unrelated edits', () => {
    expect(() => assertGateNotWeakened(settings(), settings({ passingScore: 95, triggerLevel: 'minor' }))).not.toThrow()
    expect(() => assertGateNotWeakened(settings({ developerBypass: true }), settings({ developerBypass: false }))).not.toThrow()
    expect(() => assertGateNotWeakened(settings(), settings({ maximumQuestions: 8 }))).not.toThrow()
  })
})
