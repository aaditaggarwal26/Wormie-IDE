import { describe, expect, it } from 'vitest'
import { buildReplacePattern, contentHash, replaceInContent, statsReferToSameFile } from './workspaceEdit'

describe('contentHash', () => {
  it('is stable for identical content and differs when content changes', () => {
    expect(contentHash('const value = 1')).toBe(contentHash('const value = 1'))
    expect(contentHash('const value = 1')).not.toBe(contentHash('const value = 2'))
    expect(contentHash('')).toHaveLength(64)
  })
})

describe('statsReferToSameFile', () => {
  it('matches only when device and inode agree', () => {
    expect(statsReferToSameFile({ dev: 1, ino: 42 }, { dev: 1, ino: 42 })).toBe(true)
    expect(statsReferToSameFile({ dev: 1, ino: 42 }, { dev: 1, ino: 43 })).toBe(false)
    expect(statsReferToSameFile({ dev: 1, ino: 42 }, { dev: 2, ino: 42 })).toBe(false)
  })
})

describe('buildReplacePattern', () => {
  it('escapes literal queries and honors case sensitivity', () => {
    expect(buildReplacePattern('a.b(c)', {}).test('axbxc')).toBe(false)
    expect(buildReplacePattern('a.b(c)', {}).test('a.b(c)')).toBe(true)
    expect(buildReplacePattern('Foo', {}).test('foo')).toBe(true)
    expect(buildReplacePattern('Foo', { caseSensitive: true }).test('foo')).toBe(false)
  })

  it('compiles regex queries and rejects invalid ones', () => {
    expect(buildReplacePattern('fo+', { isRegex: true }).test('food')).toBe(true)
    expect(() => buildReplacePattern('(unclosed', { isRegex: true })).toThrow('valid regular expression')
    expect(() => buildReplacePattern('', {})).toThrow('Enter text to replace.')
    expect(() => buildReplacePattern('x'.repeat(201), {})).toThrow('200 characters')
  })
})

describe('replaceInContent', () => {
  it('counts and replaces every match', () => {
    const pattern = buildReplacePattern('foo', {})
    expect(replaceInContent('foo Foo bar foo', pattern, 'baz', true)).toEqual({
      content: 'baz baz bar baz',
      count: 3
    })
  })

  it('treats replacement text literally for plain queries', () => {
    const pattern = buildReplacePattern('price', {})
    expect(replaceInContent('price', pattern, "$&'$1", true).content).toBe("$&'$1")
  })

  it('supports capture group substitution for regex queries', () => {
    const pattern = buildReplacePattern('(\\w+)@example', { isRegex: true })
    expect(replaceInContent('team@example', pattern, '$1@wormie', false).content).toBe('team@wormie')
  })

  it('leaves content untouched when nothing matches', () => {
    const pattern = buildReplacePattern('missing', {})
    expect(replaceInContent('present', pattern, 'anything', true)).toEqual({ content: 'present', count: 0 })
  })
})
