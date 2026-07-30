import type { KnowledgeMastery, UnderstandingHistoryEntry } from '@shared/contracts'

export type ConceptArea = { id: string; name: string }
export type ConceptAreaGroup = { id: string; name: string; concepts: KnowledgeMastery[] }

export function overallMastery(mastery: KnowledgeMastery[]): number | null {
  if (mastery.length === 0) return null
  return Math.round(mastery.reduce((sum, item) => sum + item.mastery, 0) / mastery.length)
}

export function quizAccuracy(history: UnderstandingHistoryEntry[]): number | null {
  const scored = history.filter((entry) => entry.score !== null)
  if (scored.length === 0) return null
  return Math.round(scored.reduce((sum, entry) => sum + (entry.score ?? 0), 0) / scored.length)
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
}

export function learningStreakDays(history: UnderstandingHistoryEntry[], now = new Date()): number {
  const activeDays = new Set(history.map((entry) => dayKey(new Date(entry.completedAt))))
  const cursor = new Date(now)
  if (!activeDays.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1)
  let streak = 0
  while (activeDays.has(dayKey(cursor))) {
    streak += 1
    cursor.setDate(cursor.getDate() - 1)
  }
  return streak
}

export function dueForReview(mastery: KnowledgeMastery[], now = new Date()): KnowledgeMastery[] {
  return mastery
    .filter((item) => item.nextReviewAt !== null && new Date(item.nextReviewAt).getTime() <= now.getTime())
    .sort((a, b) => new Date(a.nextReviewAt ?? 0).getTime() - new Date(b.nextReviewAt ?? 0).getTime())
}

function sortWeakestFirst(concepts: KnowledgeMastery[]): KnowledgeMastery[] {
  return [...concepts].sort((a, b) => a.mastery - b.mastery)
}

export function groupByArea(mastery: KnowledgeMastery[], areas: readonly ConceptArea[]): ConceptAreaGroup[] {
  const byArea = new Map<string, KnowledgeMastery[]>()
  for (const item of mastery) byArea.set(item.area, [...(byArea.get(item.area) ?? []), item])
  const groups: ConceptAreaGroup[] = areas
    .filter((area) => byArea.has(area.id))
    .map((area) => ({ id: area.id, name: area.name, concepts: sortWeakestFirst(byArea.get(area.id) ?? []) }))
  const knownAreas = new Set(areas.map((area) => area.id))
  const other = mastery.filter((item) => !knownAreas.has(item.area))
  if (other.length > 0) groups.push({ id: 'other', name: 'Other', concepts: sortWeakestFirst(other) })
  return groups
}
