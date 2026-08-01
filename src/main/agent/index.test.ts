import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
  draft: {
    concepts: [
      { name: 'IPC validation', whyItMatters: 'Main owns trust.', mentalModel: 'Validate at the boundary.', commonMistake: 'Trusting the renderer.' },
      { name: 'Electron process model', whyItMatters: 'Two processes.', mentalModel: 'Main and renderer.', commonMistake: 'Mixing them up.' }
    ],
    lessonSummary: 'Trust boundaries.',
    quiz: [
      { prompt: 'Where is input validated?', options: ['renderer', 'main', 'preload'], correctOption: 1, explanation: 'Main.', conceptId: 'IPC validation', difficulty: 'hard' as const, type: 'multiple_choice' as const },
      // Deliberately unlabelled: it must not be credited to the first lesson concept.
      { prompt: 'Which process owns the DOM?', options: ['main', 'renderer'], correctOption: 1, explanation: 'Renderer.' }
    ]
  }
}))

vi.mock('electron', () => ({
  app: { getPath: () => os.tmpdir(), once: () => undefined },
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, ...args: unknown[]) => unknown) => mocks.handlers.set(channel, handler),
    on: () => undefined
  },
  safeStorage: { isEncryptionAvailable: () => false, encryptString: () => Buffer.from(''), decryptString: () => '' },
  dialog: { showMessageBox: async () => ({ response: 0 }) },
  shell: { openPath: async () => '' },
  BrowserWindow: class {}
}))

vi.mock('./provider', () => ({
  ModelGateway: class {
    async generateStructured(): Promise<unknown> { return mocks.draft }
  },
  validateBaseUrl: (value: string) => value
}))

const { registerAgentHandlers } = await import('./index')
const { IPC_CHANNELS } = await import('../../shared/contracts')
const { MasteryRepository } = await import('../mastery/repository')
const { MasteryService } = await import('../mastery/service')
const { KnowledgeGraph } = await import('../mastery/graph')
const { canonicalConcepts } = await import('../mastery/catalog')
const { recordPrerequisiteQuizEvidence } = await import('./masteryIntegration')

class MemoryStorage {
  value: unknown
  get(): unknown { return this.value }
  set(_key: string, value: unknown): void { this.value = value }
}

const temporaryRoots: string[] = []
const event = { sender: { isDestroyed: () => false, send: () => undefined } }

afterEach(async () => {
  mocks.handlers.clear()
  await Promise.all(temporaryRoots.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })))
})

async function startSession() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mastery-'))
  temporaryRoots.push(root)
  await fs.writeFile(path.join(root, 'index.js'), 'console.log(1)\n')
  const repository = new MasteryRepository(new MemoryStorage(), [])
  const mastery = new MasteryService(repository, new KnowledgeGraph(canonicalConcepts))
  const store = { get: () => undefined, set: () => undefined }
  registerAgentHandlers(
    store as never,
    () => root,
    () => 'sandbox',
    { setAi: () => undefined } as never,
    path.join(root, 'progress'),
    mastery,
    () => null,
    () => undefined,
    () => true
  )
  const start = (request: string) => mocks.handlers.get(IPC_CHANNELS.agentStartLearning)?.(event, {
    runId: 'run-1', request, activePath: null, openPaths: []
  }) as Promise<{ id: string; quiz: Array<{ id: string }> }>
  const session = await start('add a thing')
  return { repository, mastery, session, start }
}

const submit = (sessionId: string, answers: Record<string, number>) =>
  mocks.handlers.get(IPC_CHANNELS.agentSubmitQuiz)?.(event, { sessionId, answers }) as Promise<{ score: number }>

describe('agentSubmitQuiz mastery evidence', () => {
  it('turns a graded learning check into mastery evidence', async () => {
    const { repository, session } = await startSession()
    const result = await submit(session.id, { [session.quiz[0].id]: 1, [session.quiz[1].id]: 1 })

    expect(result.score).toBe(100)
    const evidence = Object.values(repository.read().profile.evidence)
    // Only the labelled question becomes evidence; the unlabelled one is dropped, not mislabelled.
    expect(evidence).toHaveLength(1)
    expect(evidence[0]).toMatchObject({
      source: 'prerequisite_quiz', assessmentId: session.id, questionId: session.quiz[0].id, attempt: 1, score: 1, conceptId: 'ipc.validation'
    })
    expect(repository.read().profile.concepts['ipc.validation'].correctEvidence).toBe(1)
  })

  it('does not record the same graded answer twice', async () => {
    const { repository, mastery, session } = await startSession()
    const answers = { [session.quiz[0].id]: 1, [session.quiz[1].id]: 1 }
    await submit(session.id, answers)
    const afterSubmit = Object.keys(repository.read().profile.evidence)

    // Replaying the identical grading (a duplicated call site, an IPC retry) must dedupe on the
    // stable source:assessmentId:questionId:attempt key rather than double-count the same answer.
    recordPrerequisiteQuizEvidence(mastery, session.id, 1, {
      score: 100, passed: true,
      feedback: [{ questionId: session.quiz[0].id, correct: true, explanation: 'Main.' }]
    }, [{ questionId: session.quiz[0].id, correctOption: 1, explanation: 'Main.', conceptId: 'ipc.validation', difficulty: 'hard', format: 'multiple_choice' }])

    expect(Object.keys(repository.read().profile.evidence)).toEqual(afterSubmit)
    expect(repository.read().profile.concepts['ipc.validation'].correctEvidence).toBe(1)
  })

  it('ignores a check resubmitted through the real handler after it already passed', async () => {
    const { repository, session } = await startSession()
    const answers = { [session.quiz[0].id]: 1, [session.quiz[1].id]: 1 }
    await submit(session.id, answers)
    const afterFirst = Object.keys(repository.read().profile.evidence)

    // The previous test replays the recorder directly with a pinned attempt, so it cannot catch the
    // handler incrementing `attempts` and minting a fresh dedupe key. Drive the IPC path twice instead.
    await submit(session.id, answers)
    expect(Object.keys(repository.read().profile.evidence)).toEqual(afterFirst)
  })

  it('carries abandoned attempts on the same request into a fresh learning session', async () => {
    const { repository, session, start } = await startSession()
    const wrong = { [session.quiz[0].id]: 0, [session.quiz[1].id]: 0 }
    for (let attempt = 0; attempt < 3; attempt += 1) await submit(session.id, wrong)

    // Starting over is what the attempt-limit error tells a stuck student to do, so a fresh session on the
    // same request must not re-enter mastery as first-exposure work. The gate closes this same farm.
    const second = await start('add a thing')
    await submit(second.id, { [second.quiz[0].id]: 1, [second.quiz[1].id]: 1 })
    const farmed = Object.values(repository.read().profile.evidence).find((item) => item.assessmentId === second.id)
    expect(farmed?.attempt).toBe(4)

    // A different request is unrelated work and starts clean, so one bad topic is not a lasting tax.
    const other = await start('add a different thing')
    await submit(other.id, { [other.quiz[0].id]: 1, [other.quiz[1].id]: 1 })
    expect(Object.values(repository.read().profile.evidence).find((item) => item.assessmentId === other.id)?.attempt).toBe(1)
  })
})
