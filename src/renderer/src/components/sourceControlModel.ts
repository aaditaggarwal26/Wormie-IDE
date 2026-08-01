import type { GitFileChange } from '@shared/contracts'

export type ChangeGlyphKind = 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflicted'

export type ChangeGlyph = {
  glyph: string
  kind: ChangeGlyphKind
  label: string
}

export type ChangeEntry = {
  file: GitFileChange
  staged: boolean
  glyph: ChangeGlyph
}

export type SplitChanges = {
  staged: ChangeEntry[]
  unstaged: ChangeEntry[]
}

export function statusGlyph(code: string): ChangeGlyph {
  switch (code) {
    case 'A':
      return { glyph: 'A', kind: 'added', label: 'Added' }
    case 'D':
      return { glyph: 'D', kind: 'deleted', label: 'Deleted' }
    case 'R':
      return { glyph: 'R', kind: 'renamed', label: 'Renamed' }
    case 'C':
      return { glyph: 'C', kind: 'added', label: 'Copied' }
    case '?':
      return { glyph: 'U', kind: 'untracked', label: 'Untracked' }
    case 'U':
      return { glyph: '!', kind: 'conflicted', label: 'Conflicted' }
    default:
      return { glyph: 'M', kind: 'modified', label: 'Modified' }
  }
}

export function splitChanges(files: GitFileChange[]): SplitChanges {
  const staged: ChangeEntry[] = []
  const unstaged: ChangeEntry[] = []
  for (const file of files) {
    const index = file.index.trim()
    const workingTree = file.workingTree.trim()
    if (index && index !== '?') staged.push({ file, staged: true, glyph: statusGlyph(index) })
    if (workingTree || index === '?') {
      unstaged.push({ file, staged: false, glyph: statusGlyph(workingTree || index) })
    }
  }
  return { staged, unstaged }
}
