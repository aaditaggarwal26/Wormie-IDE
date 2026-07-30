import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTtlCache, findGitRepositories } from './gitDiscovery'

describe('findGitRepositories', () => {
  let temporaryRoot: string

  beforeEach(async () => {
    temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wormie-git-'))
  })

  afterEach(async () => {
    await fs.rm(temporaryRoot, { force: true, recursive: true })
  })

  it('detects a repository at the workspace root', async () => {
    await fs.mkdir(path.join(temporaryRoot, '.git'))
    await expect(findGitRepositories(temporaryRoot)).resolves.toEqual([temporaryRoot])
  })

  it('detects repositories nested under the workspace root', async () => {
    const firstRepository = path.join(temporaryRoot, 'apps', 'web')
    const secondRepository = path.join(temporaryRoot, 'services', 'api')
    await fs.mkdir(path.join(firstRepository, '.git'), { recursive: true })
    await fs.mkdir(path.join(secondRepository, '.git'), { recursive: true })

    const repositories = await findGitRepositories(temporaryRoot)
    expect(repositories.sort()).toEqual([firstRepository, secondRepository].sort())
  })

  it('reuses the cached result while the TTL has not expired', async () => {
    await expect(findGitRepositories(temporaryRoot)).resolves.toEqual([])
    await fs.mkdir(path.join(temporaryRoot, '.git'))
    await expect(findGitRepositories(temporaryRoot)).resolves.toEqual([])
  })
})

describe('createTtlCache', () => {
  it('serves entries until the TTL expires', () => {
    let clock = 0
    const cache = createTtlCache<string>(3_000, () => clock)
    cache.set('workspace', 'value')
    expect(cache.get('workspace')).toBe('value')
    clock = 2_999
    expect(cache.get('workspace')).toBe('value')
    clock = 3_000
    expect(cache.get('workspace')).toBeUndefined()
  })

  it('refreshes the expiry when a key is set again', () => {
    let clock = 0
    const cache = createTtlCache<string>(3_000, () => clock)
    cache.set('workspace', 'first')
    clock = 2_000
    cache.set('workspace', 'second')
    clock = 4_000
    expect(cache.get('workspace')).toBe('second')
  })
})
