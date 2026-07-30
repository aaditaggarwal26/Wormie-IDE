export function matchesSubsequence(query: string, text: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  const haystack = text.toLowerCase()
  let position = 0
  for (const character of needle) {
    position = haystack.indexOf(character, position)
    if (position === -1) return false
    position += 1
  }
  return true
}
