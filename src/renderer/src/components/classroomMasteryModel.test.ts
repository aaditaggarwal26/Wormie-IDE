import { describe, expect, it } from 'vitest'
import { masteryBand, needScore, rankStudentsByNeed, summarizeCohort, weeklyScoreTrend } from './classroomMasteryModel'
import type { ClassroomMasteryConcept, ClassroomMasteryEvent, ClassroomMasterySnapshot, ClassroomMember } from '@shared/contracts'

const NOW = Date.parse('2026-03-01T00:00:00.000Z')
const DAY = 86_400_000

function member(userId: string, displayName: string, role: 'teacher' | 'student' = 'student'): ClassroomMember {
  return { userId, displayName, email: `${userId}@example.com`, role, joinedAt: '2025-09-01T00:00:00.000Z' }
}

function concept(studentId: string, conceptId: string, mastery: number, attempts: number, correct = attempts, daysAgo = 1): ClassroomMasteryConcept {
  return { studentId, conceptId, conceptName: conceptId.toUpperCase(), mastery, attempts, correct, updatedAt: new Date(NOW - daysAgo * DAY).toISOString() }
}

function event(studentId: string, score: number, daysAgo: number, passed = score >= 70): ClassroomMasteryEvent {
  return { studentId, assignmentId: null, quizId: `${studentId}:${daysAgo}`, attempt: 1, score, passed, title: 'Check', completedAt: new Date(NOW - daysAgo * DAY).toISOString() }
}

function snapshot(concepts: ClassroomMasteryConcept[], events: ClassroomMasteryEvent[] = []): ClassroomMasterySnapshot {
  return { classroomId: 'class-1', concepts, events, pendingSyncCount: 0 }
}

describe('classroom mastery cohort model', () => {
  it('weights concept mastery by attempts instead of taking a naive mean', () => {
    const summary = summarizeCohort(snapshot([
      concept('a', 'loops', 90, 2),
      concept('b', 'loops', 40, 58)
    ]), [member('a', 'Ana'), member('b', 'Ben')], NOW)
    const loops = summary.concepts[0]
    // Naive mean would be 65; attempts-weighted is 41.7 -> 42.
    expect(loops.mastery).toBe(42)
    expect(loops.studentCount).toBe(2)
    expect(loops.attempts).toBe(60)
    expect(loops.bands).toMatchObject({ weak: 1, strong: 1 })
  })

  it('flags thin evidence and reports accuracy from correct/attempts', () => {
    const summary = summarizeCohort(snapshot([concept('a', 'http', 80, 4, 3)]), [member('a', 'Ana')], NOW)
    expect(summary.concepts[0]).toMatchObject({ thinEvidence: true, accuracy: 75, attempts: 4 })
    const dense = summarizeCohort(snapshot([concept('a', 'http', 80, 40, 30)]), [member('a', 'Ana')], NOW)
    expect(dense.concepts[0]).toMatchObject({ thinEvidence: false, accuracy: 75 })
  })

  it('ranks the weakest and most widely-struggled concepts first', () => {
    const summary = summarizeCohort(snapshot([
      concept('a', 'strong-topic', 95, 20),
      concept('b', 'strong-topic', 92, 20),
      concept('a', 'shaky', 50, 20),
      concept('b', 'shaky', 40, 20)
    ]), [member('a', 'Ana'), member('b', 'Ben')], NOW)
    expect(summary.concepts.map((row) => row.conceptId)).toEqual(['shaky', 'strong-topic'])
    expect(summary.concepts[0].strugglingCount).toBe(2)
  })

  it('keeps roster students with zero evidence visible and counts them as silent', () => {
    const summary = summarizeCohort(snapshot([concept('a', 'loops', 80, 10)]), [member('a', 'Ana'), member('ghost', 'Gil'), member('t', 'Teach', 'teacher')], NOW)
    expect(summary.students.map((student) => student.studentId)).toEqual(['a', 'ghost'])
    expect(summary.students.find((student) => student.studentId === 'ghost')).toMatchObject({ mastery: null, conceptsCovered: 0, checks: 0, lastActivityAt: null })
    expect(summary.silentStudents).toBe(1)
    expect(summary.activeStudents).toBe(1)
  })

  it('surfaces students with rows but no roster entry', () => {
    const summary = summarizeCohort(snapshot([concept('stray', 'loops', 60, 5)]), [], NOW)
    expect(summary.students).toHaveLength(1)
    expect(summary.students[0].name).toBe('Unknown student')
  })

  it('tracks last activity across both concept rows and events', () => {
    const summary = summarizeCohort(snapshot([concept('a', 'loops', 80, 10, 10, 9)], [event('a', 90, 2)]), [member('a', 'Ana')], NOW)
    expect(summary.students[0]).toMatchObject({ daysSinceActivity: 2, checks: 1, passRate: 100 })
  })

  it('puts no-evidence students ahead of low-coverage and low-mastery ones', () => {
    const summary = summarizeCohort(snapshot([
      concept('ana', 'a', 90, 20),
      concept('ana', 'b', 88, 20),
      concept('ana', 'c', 86, 20),
      concept('ben', 'a', 55, 20),
      concept('ben', 'b', 58, 20),
      concept('ben', 'c', 52, 20),
      concept('cara', 'a', 92, 20)
    ]), [member('ana', 'Ana'), member('ben', 'Ben'), member('cara', 'Cara'), member('gil', 'Gil')], NOW)
    expect(rankStudentsByNeed(summary.students, summary.conceptsInPlay).map((student) => student.studentId)).toEqual(['gil', 'ben', 'cara', 'ana'])
    // Cara's 92 outranks Ben's 55 on raw mastery, but she has been assessed on 1 of 3 live concepts.
    expect(needScore(summary.students.find((student) => student.studentId === 'cara')!, 3)).toBeGreaterThan(0)
  })

  it('buckets recent check scores into fixed weeks and reports empty weeks as null', () => {
    const trend = weeklyScoreTrend([event('a', 80, 2), event('b', 60, 3), event('a', 40, 30)], NOW, 3)
    expect(trend).toHaveLength(3)
    expect(trend[2]).toMatchObject({ averageScore: 70, checks: 2, students: 2 })
    expect(trend[1]).toMatchObject({ averageScore: null, checks: 0, students: 0 })
  })

  it('returns an empty but well-formed summary when the snapshot is missing', () => {
    const summary = summarizeCohort(null, [member('a', 'Ana')], NOW)
    expect(summary).toMatchObject({ classMastery: null, conceptsInPlay: 0, attempts: 0, activeStudents: 0, silentStudents: 1 })
    expect(summary.concepts).toEqual([])
    expect(summary.trend).toHaveLength(6)
  })

  it('maps mastery values onto the learner model bands', () => {
    expect([masteryBand(10), masteryBand(45), masteryBand(69), masteryBand(70), masteryBand(85)]).toEqual(['weak', 'developing', 'developing', 'proficient', 'strong'])
  })
})
