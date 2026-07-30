import { describe, expect, it } from 'vitest'
import { conceptAreaName, isConceptAreaId, normalizeConceptToArea } from './taxonomy'

describe('normalizeConceptToArea', () => {
  it('passes canonical area slugs through unchanged', () => {
    expect(normalizeConceptToArea('react', 'Anything at all')).toBe('react')
    expect(normalizeConceptToArea('  Memory-Management ', 'Heap pressure')).toBe('memory-management')
  })

  it('maps free-form concept wording onto the same canonical area', () => {
    expect(normalizeConceptToArea('cookie-security', 'Session cookie hardening')).toBe('authentication')
    expect(normalizeConceptToArea('session_auth', 'Login token rotation')).toBe('authentication')
    expect(normalizeConceptToArea('c1', 'Promise.all error handling')).toBe('concurrency')
    expect(normalizeConceptToArea('c2', 'Vitest mocking strategy')).toBe('testing')
  })

  it('prefers the most specific area when vocabularies overlap', () => {
    expect(normalizeConceptToArea('electron-ipc', 'Electron IPC boundaries')).toBe('ipc')
    expect(normalizeConceptToArea('nosql-indexing', 'MongoDB query plans')).toBe('nosql')
    expect(normalizeConceptToArea('renderer-isolation', 'Renderer process isolation')).toBe('electron')
  })

  it('falls back to system design for unmatched concepts', () => {
    expect(normalizeConceptToArea('widget-frobbing', 'Widget frobbing')).toBe('system-design')
  })

  it('exposes area lookups used for display names', () => {
    expect(isConceptAreaId('typescript')).toBe(true)
    expect(isConceptAreaId('basket-weaving')).toBe(false)
    expect(conceptAreaName('data-structures')).toBe('Data structures')
  })
})
