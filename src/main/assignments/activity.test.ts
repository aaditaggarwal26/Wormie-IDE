import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { AssignmentManifestDraft } from '../../shared/contracts'
import { appendAiActivity, canRecordAiActivity, readAiActivity } from './activity'
import { assignmentStorageKey, startProgress } from './progress'
import { saveAssignment } from './storage'

const temporaryDirectories: string[] = []

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })))
})

async function startedAssignment(): Promise<{ workspace: string; storage: string; manifest: NonNullable<Awaited<ReturnType<typeof saveAssignment>>['manifest']>; revision: string; studentId: string }> {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'wormie-activity-'))
  const storage = await fs.mkdtemp(path.join(os.tmpdir(), 'wormie-activity-data-'))
  temporaryDirectories.push(workspace, storage)
  await fs.writeFile(path.join(workspace, 'screen.ts'), 'export {}\n')
  const draft: AssignmentManifestDraft = {
    title: 'Activity test', summary: 'Complete it.', instructions: 'Read first.',
    tasks: [{ id: 'screen', title: 'Screen', description: 'Complete it.', filePath: 'screen.ts', kind: 'implement', acceptanceCriteria: ['It works.'] }],
    aiPolicy: { mode: 'learning-gated', passingScore: 80, allowGeneration: true },
    evidencePolicy: { includeAiActivity: true, includeFileSnapshots: false }
  }
  const assignment = await saveAssignment(workspace, draft)
  const manifest = assignment.manifest!
  const revision = assignment.revision!
  const progress = await startProgress(storage, workspace, manifest, revision, {
    workspaceRoot: workspace,
    assignmentId: manifest.id,
    assignmentRevision: revision,
    studentName: 'Ada Student',
    evidenceConsent: manifest.evidencePolicy
  })
  return { workspace, storage, manifest, revision, studentId: progress.student.id }
}

describe('assignment AI activity', () => {
  it('prechecks whether AI activity can still be recorded', () => {
    expect(canRecordAiActivity('in-progress', 0)).toEqual({ allowed: true })
    expect(canRecordAiActivity('in-progress', 1_800).allowed).toBe(true)
    expect(canRecordAiActivity('in-progress', 1_800).warning).toContain('2,000 event limit')
    expect(canRecordAiActivity('submitted', 0).allowed).toBe(false)
  })

  it('drops the oldest events instead of failing at the 2,000 event cap', async () => {
    const { workspace, storage, manifest, revision, studentId } = await startedAssignment()
    await appendAiActivity(storage, workspace, manifest, revision, { type: 'quiz', sessionId: randomUUID(), score: 90, passed: true })
    expect(await readAiActivity(storage, workspace, manifest, revision)).toHaveLength(1)

    const events = Array.from({ length: 2_000 }, (_, index) => ({
      id: randomUUID(), occurredAt: new Date().toISOString(), type: 'quiz', sessionId: randomUUID(), score: index % 101, passed: true
    }))
    const filePath = path.join(storage, `${assignmentStorageKey(workspace, manifest.id)}.activity.json`)
    await fs.writeFile(filePath, `${JSON.stringify({ schemaVersion: 1, assignmentId: manifest.id, assignmentRevision: revision, studentId, events }, null, 2)}\n`, 'utf8')

    await appendAiActivity(storage, workspace, manifest, revision, { type: 'apply', proposalId: randomUUID(), applied: true, paths: ['screen.ts'] })
    const stored = await readAiActivity(storage, workspace, manifest, revision)
    expect(stored).toHaveLength(2_000)
    expect(stored[0].id).toBe(events[1].id)
    expect(stored.at(-1)?.type).toBe('apply')
  })
})
