import { describe, expect, it } from 'vitest'
import { splitChanges, statusGlyph } from './sourceControlModel'
import type { GitFileChange } from '@shared/contracts'

function change(path: string, index: string, workingTree: string): GitFileChange {
  return { path, absolutePath: `/repo/${path}`, index, workingTree }
}

describe('source control model', () => {
  it('maps git status codes to glyphs', () => {
    expect(statusGlyph('A')).toMatchObject({ glyph: 'A', kind: 'added' })
    expect(statusGlyph('D')).toMatchObject({ glyph: 'D', kind: 'deleted' })
    expect(statusGlyph('R')).toMatchObject({ glyph: 'R', kind: 'renamed' })
    expect(statusGlyph('?')).toMatchObject({ glyph: 'U', kind: 'untracked' })
    expect(statusGlyph('U')).toMatchObject({ glyph: '!', kind: 'conflicted' })
    expect(statusGlyph('M')).toMatchObject({ glyph: 'M', kind: 'modified' })
  })

  it('splits files into staged and unstaged sections', () => {
    const { staged, unstaged } = splitChanges([
      change('staged.ts', 'M', ' '),
      change('both.ts', 'A', 'M'),
      change('dirty.ts', ' ', 'M'),
      change('fresh.ts', '?', '?')
    ])
    expect(staged.map((entry) => entry.file.path)).toEqual(['staged.ts', 'both.ts'])
    expect(unstaged.map((entry) => entry.file.path)).toEqual(['both.ts', 'dirty.ts', 'fresh.ts'])
    expect(staged[1].glyph.glyph).toBe('A')
    expect(unstaged[0].glyph.glyph).toBe('M')
    expect(unstaged[2].glyph).toMatchObject({ glyph: 'U', kind: 'untracked' })
  })

  it('does not treat untracked files as staged', () => {
    const { staged } = splitChanges([change('fresh.ts', '?', '?')])
    expect(staged).toHaveLength(0)
  })
})
