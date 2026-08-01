import { describe, expect, it } from 'vitest'
import { parseCloneRemote } from './workspaceClone'

describe('parseCloneRemote', () => {
  it('derives a portable destination name from HTTPS and SSH remotes', () => {
    expect(parseCloneRemote('https://github.com/openai/codex.git')).toEqual({
      remoteUrl: 'https://github.com/openai/codex.git',
      folderName: 'codex'
    })
    expect(parseCloneRemote('git@github.com:openai/codex.git').folderName).toBe('codex')
    expect(parseCloneRemote('ssh://git@github.com/openai/codex.git').folderName).toBe('codex')
  })

  it('rejects unsupported protocols and embedded HTTPS credentials', () => {
    expect(() => parseCloneRemote('file:///tmp/repository')).toThrow('HTTPS or SSH')
    expect(() => parseCloneRemote('https://user:secret@example.com/repository.git')).toThrow('must not contain credentials')
    expect(() => parseCloneRemote('not a repository')).toThrow('HTTPS or SSH')
  })
})
