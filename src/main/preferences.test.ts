import { describe, expect, it } from 'vitest'
import type { RecentWorkspace } from '../shared/contracts'
import { maxRecentWorkspaces, pushRecentWorkspace } from './preferences'

function entry(path: string, openedAt = '2026-07-30T00:00:00.000Z'): RecentWorkspace {
  return { path, name: path.split('/').at(-1) ?? path, openedAt }
}

describe('pushRecentWorkspace', () => {
  it('puts the newest workspace first', () => {
    const recents = pushRecentWorkspace([entry('/a'), entry('/b')], entry('/c'))
    expect(recents.map((recent) => recent.path)).toEqual(['/c', '/a', '/b'])
  })

  it('dedupes by path, keeping the newest entry', () => {
    const recents = pushRecentWorkspace([entry('/a'), entry('/b')], entry('/b', '2026-07-30T12:00:00.000Z'))
    expect(recents.map((recent) => recent.path)).toEqual(['/b', '/a'])
    expect(recents[0].openedAt).toBe('2026-07-30T12:00:00.000Z')
  })

  it('caps the list at the most recent entries', () => {
    let recents: RecentWorkspace[] = []
    for (let index = 0; index < maxRecentWorkspaces + 3; index += 1) {
      recents = pushRecentWorkspace(recents, entry(`/workspace-${index}`))
    }
    expect(recents).toHaveLength(maxRecentWorkspaces)
    expect(recents[0].path).toBe(`/workspace-${maxRecentWorkspaces + 2}`)
  })

  it('starts a list when none exists yet', () => {
    expect(pushRecentWorkspace(undefined, entry('/a'))).toEqual([entry('/a')])
  })
})
