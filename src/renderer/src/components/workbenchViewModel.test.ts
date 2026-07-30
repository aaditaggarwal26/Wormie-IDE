import { describe, expect, it } from 'vitest'
import { groupProblems, markersToProblems, nextTabIndex, relativeTime } from './workbenchViewModel'

const marker = (path: string, severity: number, line = 1, column = 1) => ({
  path,
  message: 'message',
  severity,
  startLineNumber: line,
  startColumn: column
})

describe('markersToProblems', () => {
  it('maps severities, drops hints, and keeps only open documents', () => {
    const open = new Set(['/repo/a.ts'])
    const problems = markersToProblems([
      marker('/repo/a.ts', 8),
      marker('/repo/a.ts', 4),
      marker('/repo/a.ts', 2),
      marker('/repo/a.ts', 1),
      marker('/repo/closed.ts', 8)
    ], open)

    expect(problems.map((problem) => problem.severity)).toEqual(['error', 'warning', 'info'])
    expect(problems.every((problem) => problem.path === '/repo/a.ts')).toBe(true)
  })

  it('sorts by path, then line, then column', () => {
    const open = new Set(['/repo/a.ts', '/repo/b.ts'])
    const problems = markersToProblems([
      marker('/repo/b.ts', 8, 2, 1),
      marker('/repo/a.ts', 8, 5, 9),
      marker('/repo/a.ts', 8, 5, 2)
    ], open)

    expect(problems.map((problem) => [problem.path, problem.line, problem.column])).toEqual([
      ['/repo/a.ts', 5, 2],
      ['/repo/a.ts', 5, 9],
      ['/repo/b.ts', 2, 1]
    ])
  })
})

describe('groupProblems', () => {
  it('groups by file preserving order and derives display names', () => {
    const open = new Set(['/repo/src/a.ts', '/repo/src/b.ts'])
    const groups = groupProblems(markersToProblems([
      marker('/repo/src/a.ts', 8, 1),
      marker('/repo/src/b.ts', 4, 3),
      marker('/repo/src/a.ts', 4, 7)
    ], open))

    expect(groups).toHaveLength(2)
    expect(groups[0]).toMatchObject({ path: '/repo/src/a.ts', name: 'a.ts' })
    expect(groups[0].problems).toHaveLength(2)
    expect(groups[1]).toMatchObject({ path: '/repo/src/b.ts', name: 'b.ts' })
  })
})

describe('nextTabIndex', () => {
  it('moves with wrapping arrows and jumps with Home and End', () => {
    expect(nextTabIndex('ArrowRight', 0, 3)).toBe(1)
    expect(nextTabIndex('ArrowRight', 2, 3)).toBe(0)
    expect(nextTabIndex('ArrowLeft', 0, 3)).toBe(2)
    expect(nextTabIndex('Home', 2, 3)).toBe(0)
    expect(nextTabIndex('End', 0, 3)).toBe(2)
  })

  it('ignores other keys and empty tab lists', () => {
    expect(nextTabIndex('Enter', 0, 3)).toBeNull()
    expect(nextTabIndex('ArrowRight', 0, 0)).toBeNull()
  })
})

describe('relativeTime', () => {
  const now = Date.parse('2026-07-30T12:00:00Z')

  it('buckets recent timestamps', () => {
    expect(relativeTime('2026-07-30T11:59:30Z', now)).toBe('just now')
    expect(relativeTime('2026-07-30T11:15:00Z', now)).toBe('45m ago')
    expect(relativeTime('2026-07-30T04:00:00Z', now)).toBe('8h ago')
    expect(relativeTime('2026-07-27T12:00:00Z', now)).toBe('3d ago')
  })

  it('falls back to a date for old entries and empty for invalid input', () => {
    expect(relativeTime('2026-01-01T00:00:00Z', now)).toBe(new Date('2026-01-01T00:00:00Z').toLocaleDateString())
    expect(relativeTime('not-a-date', now)).toBe('')
  })
})
