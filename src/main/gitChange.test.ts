import { describe, expect, it } from 'vitest'
import { buildStagedChangeInput } from './gitChange'

const numstat = (path: string) => `4\t1\t${path}`
const nameStatus = (path: string) => `M\t${path}`
const patch = (path: string, line: string) => `diff --git a/${path} b/${path}\n@@ -1 +1 @@\n+${line}`

function stagedChange(path: string, line = 'const value = 1'): ReturnType<typeof buildStagedChangeInput> {
  return buildStagedChangeInput('/repo', numstat(path), nameStatus(path), patch(path, line))
}

describe('staged change identity', () => {
  // Mastery treats a changeId as "the same piece of work" and discounts repeated attempts at it, so an id
  // covering the whole repository made every commit a student ever wrote look like one endlessly-retried change.
  it('gives separate commits separate ids', () => {
    expect(stagedChange('src/a.ts').id).not.toBe(stagedChange('src/b.ts').id)
  })

  it('keeps one id while a student edits inside the same staged files', () => {
    expect(stagedChange('src/a.ts', 'first attempt').id).toBe(stagedChange('src/a.ts', 'second attempt').id)
  })

  it('ignores the order git happens to list files in', () => {
    const forward = buildStagedChangeInput('/repo', `${numstat('src/a.ts')}\n${numstat('src/b.ts')}`, `${nameStatus('src/a.ts')}\n${nameStatus('src/b.ts')}`, '')
    const reversed = buildStagedChangeInput('/repo', `${numstat('src/b.ts')}\n${numstat('src/a.ts')}`, `${nameStatus('src/b.ts')}\n${nameStatus('src/a.ts')}`, '')
    expect(forward.id).toBe(reversed.id)
  })

  it('separates the same file path in different repositories', () => {
    const other = buildStagedChangeInput('/other-repo', numstat('src/a.ts'), nameStatus('src/a.ts'), patch('src/a.ts', 'x'))
    expect(stagedChange('src/a.ts').id).not.toBe(other.id)
  })
})
