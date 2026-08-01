import { createHash } from 'node:crypto'

export function contentHash(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex')
}

export function statsReferToSameFile(
  left: { dev: number; ino: number },
  right: { dev: number; ino: number }
): boolean {
  return left.dev === right.dev && left.ino === right.ino
}

export function buildReplacePattern(
  rawQuery: unknown,
  options: { caseSensitive?: boolean; isRegex?: boolean }
): RegExp {
  if (typeof rawQuery !== 'string' || !rawQuery) throw new Error('Enter text to replace.')
  if (rawQuery.length > 200) throw new Error('Search queries are limited to 200 characters.')
  const source = options.isRegex ? rawQuery : rawQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  try {
    return new RegExp(source, options.caseSensitive ? 'g' : 'gi')
  } catch {
    throw new Error('Enter a valid regular expression.')
  }
}

export function replaceInContent(
  content: string,
  pattern: RegExp,
  replacement: string,
  literalReplacement: boolean
): { content: string; count: number } {
  const matches = content.match(pattern)
  if (!matches || matches.length === 0) return { content, count: 0 }
  const safeReplacement = literalReplacement ? replacement.replaceAll('$', '$$$$') : replacement
  return { content: content.replace(pattern, safeReplacement), count: matches.length }
}
