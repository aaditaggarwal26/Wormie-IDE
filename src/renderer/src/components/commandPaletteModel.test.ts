import { describe, expect, it } from 'vitest'
import { matchesSubsequence } from './commandPaletteModel'

describe('matchesSubsequence', () => {
  it('matches everything on an empty or whitespace query', () => {
    expect(matchesSubsequence('', 'Open folder')).toBe(true)
    expect(matchesSubsequence('   ', 'Open folder')).toBe(true)
  })

  it('matches characters in order regardless of gaps and case', () => {
    expect(matchesSubsequence('opfo', 'Open folder')).toBe(true)
    expect(matchesSubsequence('SAVE', 'Save active file')).toBe(true)
    expect(matchesSubsequence('trm', 'Focus terminal')).toBe(true)
  })

  it('rejects characters out of order or missing', () => {
    expect(matchesSubsequence('folder open', 'Open folder')).toBe(false)
    expect(matchesSubsequence('xyz', 'Open folder')).toBe(false)
  })
})
