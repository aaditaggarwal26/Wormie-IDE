import type { ClassroomMasteryConcept, ClassroomMasteryEvent, ClassroomMasterySnapshot, ClassroomMember } from '@shared/contracts'

/** Bands mirror the learner model's own statusFor thresholds (weak < 45 <= developing < 70 <= proficient < 85 <= strong). */
export type MasteryBand = 'weak' | 'developing' | 'proficient' | 'strong'
export const BAND_ORDER: readonly MasteryBand[] = ['weak', 'developing', 'proficient', 'strong']
export const BAND_LABELS: Record<MasteryBand, string> = { weak: 'Weak', developing: 'Developing', proficient: 'Proficient', strong: 'Strong' }

/** A concept row backed by fewer attempts than this is a coin-flip, not a measurement. */
export const THIN_EVIDENCE_ATTEMPTS = 10
export const TREND_WEEKS = 6
const WEEK_MS = 7 * 24 * 60 * 60 * 1000

export type ConceptRollup = {
  conceptId: string
  conceptName: string
  /** Attempts-weighted mean mastery, so a 1-attempt row cannot outvote a 60-attempt row. */
  mastery: number
  studentCount: number
  attempts: number
  correct: number
  accuracy: number | null
  bands: Record<MasteryBand, number>
  strugglingCount: number
  thinEvidence: boolean
}

export type StudentRollup = {
  studentId: string
  name: string
  mastery: number | null
  attempts: number
  correct: number
  conceptsCovered: number
  checks: number
  /** Share of synced checks at or above CLASSROOM_PASS_SCORE — the bar the write path applies, not a gate verdict. */
  passRate: number | null
  lastActivityAt: string | null
  daysSinceActivity: number | null
}

export type TrendPoint = { startedAt: string; averageScore: number | null; checks: number; students: number }

export type CohortSummary = {
  students: StudentRollup[]
  concepts: ConceptRollup[]
  conceptsInPlay: number
  classMastery: number | null
  attempts: number
  activeStudents: number
  silentStudents: number
  bands: Record<MasteryBand, number>
  trend: TrendPoint[]
}

export function masteryBand(value: number): MasteryBand {
  if (value < 45) return 'weak'
  if (value < 70) return 'developing'
  if (value < 85) return 'proficient'
  return 'strong'
}

/** Weighted mean that degrades to a plain mean when every row reports zero attempts. */
function weightedMastery(rows: ClassroomMasteryConcept[]): number | null {
  if (!rows.length) return null
  const weight = rows.reduce((total, row) => total + row.attempts, 0)
  if (weight <= 0) return Math.round(rows.reduce((total, row) => total + row.mastery, 0) / rows.length)
  return Math.round(rows.reduce((total, row) => total + row.mastery * row.attempts, 0) / weight)
}

export function summarizeCohort(snapshot: ClassroomMasterySnapshot | null, members: ClassroomMember[], now: number): CohortSummary {
  const conceptRows = snapshot?.concepts ?? []
  const events = snapshot?.events ?? []
  const roster = members.filter((member) => member.role === 'student')
  const rosterIds = new Set(roster.map((member) => member.userId))
  // Students with cloud rows but no roster entry (removed, or roster not loaded) still need to be visible.
  const extraIds = [...new Set([...conceptRows, ...events].map((row) => row.studentId))].filter((id) => !rosterIds.has(id))
  const studentIds = [...roster.map((member) => member.userId), ...extraIds]
  const nameOf = (studentId: string): string => roster.find((member) => member.userId === studentId)?.displayName ?? 'Unknown student'

  const byConcept = new Map<string, ClassroomMasteryConcept[]>()
  for (const row of conceptRows) {
    const bucket = byConcept.get(row.conceptId)
    if (bucket) bucket.push(row)
    else byConcept.set(row.conceptId, [row])
  }

  const concepts: ConceptRollup[] = [...byConcept.values()].map((rows) => {
    const bands: Record<MasteryBand, number> = { weak: 0, developing: 0, proficient: 0, strong: 0 }
    for (const row of rows) bands[masteryBand(row.mastery)] += 1
    const attempts = rows.reduce((total, row) => total + row.attempts, 0)
    const correct = rows.reduce((total, row) => total + row.correct, 0)
    return {
      conceptId: rows[0].conceptId,
      conceptName: rows[0].conceptName,
      mastery: weightedMastery(rows) ?? 0,
      studentCount: rows.length,
      attempts,
      correct,
      accuracy: attempts > 0 ? Math.round((correct / attempts) * 100) : null,
      bands,
      strugglingCount: bands.weak + bands.developing,
      thinEvidence: attempts < THIN_EVIDENCE_ATTEMPTS
    }
  }).sort((left, right) => right.strugglingCount - left.strugglingCount || left.mastery - right.mastery || right.attempts - left.attempts || left.conceptName.localeCompare(right.conceptName))

  const students: StudentRollup[] = studentIds.map((studentId) => {
    const rows = conceptRows.filter((row) => row.studentId === studentId)
    const checks = events.filter((event) => event.studentId === studentId)
    const stamps = [...rows.map((row) => row.updatedAt), ...checks.map((event) => event.completedAt)]
      .map((value) => Date.parse(value))
      .filter((value) => Number.isFinite(value))
    const lastActivity = stamps.length ? Math.max(...stamps) : null
    return {
      studentId,
      name: nameOf(studentId),
      mastery: weightedMastery(rows),
      attempts: rows.reduce((total, row) => total + row.attempts, 0),
      correct: rows.reduce((total, row) => total + row.correct, 0),
      conceptsCovered: rows.length,
      checks: checks.length,
      passRate: checks.length ? Math.round((checks.filter((event) => event.passed).length / checks.length) * 100) : null,
      lastActivityAt: lastActivity === null ? null : new Date(lastActivity).toISOString(),
      daysSinceActivity: lastActivity === null ? null : Math.max(0, Math.floor((now - lastActivity) / 86_400_000))
    }
  })

  const bands: Record<MasteryBand, number> = { weak: 0, developing: 0, proficient: 0, strong: 0 }
  for (const student of students) if (student.mastery !== null) bands[masteryBand(student.mastery)] += 1

  return {
    students,
    concepts,
    conceptsInPlay: byConcept.size,
    classMastery: weightedMastery(conceptRows),
    attempts: conceptRows.reduce((total, row) => total + row.attempts, 0),
    activeStudents: students.filter((student) => student.conceptsCovered > 0 || student.checks > 0).length,
    silentStudents: students.filter((student) => student.conceptsCovered === 0 && student.checks === 0).length,
    bands,
    trend: weeklyScoreTrend(events, now)
  }
}

/**
 * Falling-behind order: no evidence at all first, then low mastery, then thin coverage.
 * Coverage is scored against what the rest of the class has actually been assessed on,
 * so a student who touched 2 of 14 live concepts does not read as a strong student.
 */
export function rankStudentsByNeed(students: StudentRollup[], conceptsInPlay: number): StudentRollup[] {
  return [...students].sort((left, right) => needScore(right, conceptsInPlay) - needScore(left, conceptsInPlay) || left.name.localeCompare(right.name))
}

export function needScore(student: StudentRollup, conceptsInPlay: number): number {
  if (student.mastery === null) return 200
  const weakness = Math.max(0, 85 - student.mastery)
  // Weighted below weakness on purpose: a low score is a confirmed problem, thin coverage is only an unknown.
  const coverageGap = conceptsInPlay > 0 ? (1 - Math.min(1, student.conceptsCovered / conceptsInPlay)) * 35 : 0
  return weakness + coverageGap
}

/** Fixed 7-day buckets ending at `now`; an empty week reports null rather than zero. */
export function weeklyScoreTrend(events: ClassroomMasteryEvent[], now: number, weeks = TREND_WEEKS): TrendPoint[] {
  return Array.from({ length: weeks }, (_unused, index) => {
    const end = now - (weeks - index - 1) * WEEK_MS
    const start = end - WEEK_MS
    const window = events.filter((event) => {
      const at = Date.parse(event.completedAt)
      return Number.isFinite(at) && at > start && at <= end
    })
    return {
      startedAt: new Date(start).toISOString(),
      averageScore: window.length ? Math.round(window.reduce((total, event) => total + event.score, 0) / window.length) : null,
      checks: window.length,
      students: new Set(window.map((event) => event.studentId)).size
    }
  })
}
