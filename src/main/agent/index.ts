import { createHash, randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell, type IpcMainEvent, type IpcMainInvokeEvent, type MessageBoxOptions, type WebContents } from 'electron'
import type Store from 'electron-store'
import {
  IPC_CHANNELS,
  type AgentConfig,
  type AgentActivityEvent,
  type AgentActivityFile,
  type AgentActivityPhase,
  type AgentConfigUpdate,
  type AgentStreamDelta,
  type ApplyProposalRequest,
  type AppliedProposal,
  type ChangeUnderstandingPreparation,
  type CodeProposal,
  type ChangeInput,
  type LearningRequest,
  type LearningSession,
  type ProposedFileChange,
  type QuizResult,
  type QuizSubmission,
  type WorkspacePurpose
} from '../../shared/contracts'
import { isPathInside, validateEntryName } from '../pathSafety'
import { readAssignment } from '../assignments/storage'
import { appendAiActivity, canRecordAiActivity, readAiActivity, type AssignmentAiActivityInput } from '../assignments/activity'
import { readProgress } from '../assignments/progress'
import type { AppPreferences } from '../preferences'
import { createWorkspaceSnapshot } from '../workspace'
import { buildWorkspaceContext, bumpWorkspaceContextRevision, workspaceContextRevision } from './context'
import { CodexAppServer } from './codexAppServer'
import { sanitizeAgentActivity } from './activity'
import { gradeQuiz, learningAnswerKey, type AnswerKey } from './grading'
import { recordPrerequisiteQuizEvidence, type EvidenceRecorder } from './masteryIntegration'
import { createSerialQueue, operationTimeoutMs, timeoutErrorMessage } from './modelPolicy'
import { ModelGateway, validateBaseUrl, type ModelOperation } from './provider'
import { materializeProposalEdits, type ResolvedProposalTextEdit } from './proposalEdits'
import { hasReviewedChange, resolveReviewedChanges } from './proposalReview'
import { changeConceptDraftSchema, learningDraftSchema, proposalDraftSchema, remediationDraftSchema, reviewDraftSchema, semanticGradeSchema, understandingQuizDraftSchema, type ReviewDraft } from './schemas'
import { usesAssignmentPolicy } from './workspacePurpose'
import type { UnderstandingController } from '../understanding'

type InternalSession = {
  publicSession: LearningSession
  answerKey: AnswerKey
  contextRequest: LearningRequest
  context: { revision: number; value: string }
  workspaceRoot: string
  assignmentId: string | null
  assignmentRevision: string | null
  allowGeneration: boolean
  passed: boolean
  attempts: number
  createdAt: number
}

type InternalChange = ProposedFileChange & {
  absolutePath: string
  expectedHash: string | null
  beforeContent: string | null
  surgicalEdits: ResolvedProposalTextEdit[] | null
  additions: number
  deletions: number
  patch: string
}

type InternalProposal = {
  publicProposal: CodeProposal
  changes: InternalChange[]
  workspaceRoot: string
  createdAt: number
  changeInput: ChangeInput
  runId: string
  understandingPrep: Promise<ChangeUnderstandingPreparation> | null
}

type RunActivity = { sender: WebContents; runId: string }

const defaultConfig = {
  provider: 'openai-compatible' as const,
  model: 'gpt-5.4-mini',
  baseUrl: 'https://api.openai.com/v1'
}
const sessionTtlMs = 30 * 60 * 1000
const maxRequestLength = 4_000

function hash(content: string): string {
  return createHash('sha256').update(content).digest('hex')
}

function createdFilePatch(relativePath: string, content: string): string {
  const added = content.split(/\r?\n/).map((line) => `+${line}`).join('\n')
  return `--- /dev/null\n+++ after/${relativePath}\n${added}`.slice(0, 18_000)
}

function cleanError(error: unknown, secret?: string | null): Error {
  const fallback = 'The AI request failed. Check the provider, model, key, and network connection.'
  if (!(error instanceof Error)) return new Error(fallback)
  if (error.name === 'AbortError') return new Error('The AI request was cancelled.')
  let message = error.message.replace(/(?:sk|key)-[A-Za-z0-9_-]{8,}/g, '[redacted]')
  if (secret) message = message.split(secret).join('[redacted]')
  return new Error(message.length <= 500 ? message : fallback)
}

function validateModel(model: string, provider: AgentConfig['provider']): string {
  const trimmed = typeof model === 'string' ? model.trim() : ''
  if (provider === 'openai-compatible' && !trimmed) throw new Error('Enter a model ID.')
  if (trimmed.length > 200 || /[\r\n\0]/.test(trimmed)) throw new Error('Enter a valid model ID.')
  return trimmed
}

function validateRelativeChangePath(rootPath: string, relativePath: string): string {
  if (
    typeof relativePath !== 'string' ||
    path.isAbsolute(relativePath) ||
    path.win32.isAbsolute(relativePath) ||
    path.posix.isAbsolute(relativePath) ||
    relativePath.includes('\0')
  ) {
    throw new Error('The model proposed an invalid file path.')
  }
  const rawSegments = relativePath.split(/[\\/]/)
  if (rawSegments.some((segment) => !segment)) throw new Error('The model proposed an invalid file path.')
  rawSegments.forEach(validateEntryName)
  const normalized = path.join(...rawSegments)
  const absolutePath = path.resolve(rootPath, normalized)
  if (!normalized || normalized === '.' || !isPathInside(rootPath, absolutePath)) {
    throw new Error('The model proposed a file outside the workspace.')
  }
  const segments = normalized.split(path.sep).map((segment) => segment.toLowerCase())
  const outputName = path.basename(normalized).toLowerCase()
  const protectedNames = ['.env', '.npmrc', '.pypirc', 'auth.json', 'credentials', 'credentials.json', 'secrets.json']
  const protectedExtensions = ['.key', '.pem', '.p12', '.pfx', '.keystore']
  if (
    segments.some((segment) => ['.git', 'node_modules'].includes(segment)) ||
    protectedNames.includes(outputName) ||
    outputName.startsWith('.env.') ||
    protectedExtensions.includes(path.extname(outputName)) ||
    /(?:^|[._-])(secret|credential|private-key)/i.test(outputName)
  ) {
    throw new Error(`The model proposed a protected path: ${relativePath}`)
  }
  return absolutePath
}

type MasteryReviewTarget = EvidenceRecorder & {
  setReviewGenerator: (generator: (prompt: string) => Promise<ReviewDraft>) => void
}

export function registerAgentHandlers(
  store: Store<AppPreferences>,
  getWorkspaceRoot: () => string | null,
  getWorkspacePurpose: () => WorkspacePurpose,
  understanding: UnderstandingController,
  progressStorageRoot: string,
  mastery: MasteryReviewTarget,
  isTrustedSender: (event: IpcMainEvent | IpcMainInvokeEvent) => boolean
): void {
  const assertTrusted = (event: IpcMainInvokeEvent) => {
    if (!isTrustedSender(event)) throw new Error('AI access was denied for this window.')
  }
  const sessions = new Map<string, InternalSession>()
  const proposals = new Map<string, InternalProposal>()
  let sessionApiKey: string | null = null
  const enqueueModelTask = createSerialQueue()
  let activeModelRun: { controller: AbortController; activity: RunActivity | null } | null = null
  // Controllers for active AND queued model tasks, keyed by runId, so Stop targets the
  // user's own request and rejecting a proposal aborts its background understanding prep.
  const runControllers = new Map<string, Set<AbortController>>()

  function abortRun(runId: string): boolean {
    const controllers = runControllers.get(runId)
    if (!controllers?.size) return false
    for (const controller of [...controllers]) controller.abort()
    return true
  }

  const codexRuntime = new CodexAppServer(path.join(app.getPath('userData'), 'codex'))

  app.once('before-quit', () => codexRuntime.stop())

  function pruneExpired(): void {
    const cutoff = Date.now() - sessionTtlMs
    for (const [id, session] of sessions) if (session.createdAt < cutoff) sessions.delete(id)
    for (const [id, proposal] of proposals) if (proposal.createdAt < cutoff) proposals.delete(id)
  }

  function readApiKey(): { value: string | null; storage: AgentConfig['keyStorage'] } {
    if (sessionApiKey) return { value: sessionApiKey, storage: 'session' }
    const encrypted = store.get('agent')?.encryptedApiKey
    if (!encrypted || !safeStorage.isEncryptionAvailable()) return { value: null, storage: 'none' }
    try {
      return { value: safeStorage.decryptString(Buffer.from(encrypted, 'base64')), storage: 'encrypted' }
    } catch {
      return { value: null, storage: 'none' }
    }
  }

  function getConfig(): AgentConfig {
    const saved = store.get('agent')
    const key = readApiKey()
    return {
      provider: saved?.provider ?? defaultConfig.provider,
      model: saved?.model ?? defaultConfig.model,
      baseUrl: saved?.baseUrl ?? defaultConfig.baseUrl,
      hasApiKey: Boolean(key.value),
      keyStorage: key.storage,
      passingScore: store.get('learningPassingScore') ?? 80
    }
  }

  async function currentAssignmentPolicy(rootPath: string): Promise<{
    assignmentId: string | null
    assignmentRevision: string | null
    passingScore: number
    allowGeneration: boolean
  }> {
    // A sandbox desk never inherits a manifest that happens to sit in the opened folder.
    if (!usesAssignmentPolicy(getWorkspacePurpose())) {
      return {
        assignmentId: null,
        assignmentRevision: null,
        passingScore: store.get('learningPassingScore') ?? 80,
        allowGeneration: true
      }
    }
    const state = await readAssignment(rootPath)
    if (!state.manifest) {
      return {
        assignmentId: null,
        assignmentRevision: null,
        passingScore: store.get('learningPassingScore') ?? 80,
        allowGeneration: true
      }
    }
    if (state.manifest.aiPolicy.mode === 'disabled') throw new Error('The teacher disabled AI for this assignment.')
    return {
      assignmentId: state.manifest.id,
      assignmentRevision: state.revision,
      passingScore: state.manifest.aiPolicy.passingScore,
      allowGeneration: state.manifest.aiPolicy.allowGeneration
    }
  }

  async function assertSessionPolicy(session: InternalSession, rootPath: string, requireGeneration: boolean): Promise<void> {
    const policy = await currentAssignmentPolicy(rootPath)
    if (policy.assignmentId !== session.assignmentId || policy.assignmentRevision !== session.assignmentRevision) {
      throw new Error('The assignment policy changed after this learning session started. Start a new request.')
    }
    if (requireGeneration && (!session.allowGeneration || !policy.allowGeneration)) {
      throw new Error('This assignment allows AI tutoring but does not allow AI-generated code.')
    }
  }

  async function recordAssignmentActivity(rootPath: string, input: AssignmentAiActivityInput): Promise<void> {
    if (!usesAssignmentPolicy(getWorkspacePurpose())) return
    const assignment = await readAssignment(rootPath)
    if (!assignment.manifest || !assignment.revision) return
    await appendAiActivity(progressStorageRoot, rootPath, assignment.manifest, assignment.revision, input)
  }

  async function assertAssignmentActivityRecordable(rootPath: string): Promise<string | undefined> {
    if (!usesAssignmentPolicy(getWorkspacePurpose())) return undefined
    const assignment = await readAssignment(rootPath)
    if (!assignment.manifest || !assignment.revision) return undefined
    const progress = await readProgress(progressStorageRoot, rootPath, assignment.manifest, assignment.revision)
    if (!progress) return undefined
    const events = progress.evidenceConsent.includeAiActivity
      ? await readAiActivity(progressStorageRoot, rootPath, assignment.manifest, assignment.revision)
      : []
    const recordability = canRecordAiActivity(progress.status, events.length)
    if (!recordability.allowed) {
      throw new Error(recordability.warning ?? 'AI activity cannot be recorded for this assignment.')
    }
    return recordability.warning
  }

  function validateRunId(value: unknown): string {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(value)) throw new Error('Invalid agent activity run.')
    return value
  }

  function emitActivity(
    sender: WebContents,
    runId: string,
    input: Omit<AgentActivityEvent, 'id' | 'runId' | 'timestamp'>
  ): void {
    if (sender.isDestroyed()) return
    const activity = sanitizeAgentActivity({
      ...input,
      id: randomUUID(),
      runId,
      timestamp: new Date().toISOString()
    })
    sender.send(IPC_CHANNELS.agentActivity, activity)
  }

  function emitPhase(
    sender: WebContents,
    runId: string,
    phase: AgentActivityPhase,
    label: string,
    state: AgentActivityEvent['state'],
    detail?: string
  ): void {
    emitActivity(sender, runId, { kind: 'phase', phase, label, state, ...(detail ? { detail } : {}) })
  }

  function emitFiles(sender: WebContents, runId: string, phase: 'proposal' | 'apply', label: string, files: AgentActivityFile[]): void {
    emitActivity(sender, runId, { kind: 'files', phase, label, state: 'completed', files })
  }

  function emitStreamDelta(sender: WebContents, runId: string, operation: string, text: string, reset?: boolean): void {
    if (sender.isDestroyed() || !text) return
    const delta: AgentStreamDelta = { runId, operation, text, ...(reset ? { reset: true } : {}) }
    sender.send(IPC_CHANNELS.agentStreamDelta, delta)
  }

  function runModel<T>(
    kind: ModelOperation,
    operation: (
      gateway: ModelGateway,
      signal: AbortSignal,
      onProtocolEvent?: (method: string, detail: string) => void,
      onDelta?: (text: string, reset?: boolean) => void
    ) => Promise<T>,
    activity?: RunActivity
  ): Promise<T> {
    // Created before enqueueing so a queued task can be cancelled before it starts.
    const controller = new AbortController()
    if (activity) {
      const controllers = runControllers.get(activity.runId) ?? new Set()
      controllers.add(controller)
      runControllers.set(activity.runId, controllers)
    }
    let taskStarted = false
    const queued = enqueueModelTask(async () => {
      taskStarted = true
      const run = { controller, activity: activity ?? null }
      activeModelRun = run
      let timedOut = false
      const timeout = setTimeout(() => {
        timedOut = true
        controller.abort()
      }, operationTimeoutMs(kind))
      const key = readApiKey()
      try {
        if (controller.signal.aborted) throw new DOMException('The AI request was cancelled.', 'AbortError')
        const onProtocolEvent = activity
          ? (method: string, detail: string) => emitActivity(activity.sender, activity.runId, {
              kind: 'protocol',
              phase: 'model',
              label: 'Codex runtime event',
              state: method === 'turn/completed' ? 'completed' : 'active',
              protocolMethod: method,
              detail
            })
          : undefined
        const onDelta = activity
          ? (text: string, reset?: boolean) => emitStreamDelta(activity.sender, activity.runId, kind, text, reset)
          : undefined
        return await operation(new ModelGateway(getConfig(), key.value, codexRuntime), controller.signal, onProtocolEvent, onDelta)
      } catch (error) {
        const cleaned = timedOut && error instanceof Error && error.name === 'AbortError'
          ? new Error(timeoutErrorMessage(kind))
          : cleanError(error, key.value)
        if (activity) emitPhase(
          activity.sender,
          activity.runId,
          'model',
          cleaned.message === 'The AI request was cancelled.' ? 'AI request stopped' : 'AI request failed',
          cleaned.message === 'The AI request was cancelled.' ? 'stopped' : 'failed',
          cleaned.message
        )
        throw cleaned
      } finally {
        clearTimeout(timeout)
        if (activeModelRun === run) activeModelRun = null
      }
    })
    if (!activity) return queued
    void queued.then(() => undefined, () => undefined).then(() => {
      const controllers = runControllers.get(activity.runId)
      controllers?.delete(controller)
      if (controllers?.size === 0) runControllers.delete(activity.runId)
    })
    // Rejects promptly when the user cancels while this task is still queued; once the
    // task has started, its own catch path decides the message (cancel vs. timeout).
    return Promise.race([queued, new Promise<never>((_resolve, reject) => {
      const failIfQueued = () => {
        if (!taskStarted) reject(new DOMException('The AI request was cancelled.', 'AbortError'))
      }
      if (controller.signal.aborted) failIfQueued()
      else controller.signal.addEventListener('abort', failIfQueued, { once: true })
    })])
  }

  understanding.setAi({
    extractConcepts: (prompt, activity) => runModel('change-concepts', (gateway, signal, onProtocolEvent, onDelta) => gateway.generateStructured('change-concepts', prompt, changeConceptDraftSchema, signal, onProtocolEvent, onDelta), activity),
    generateQuiz: (prompt, activity) => runModel('understanding-quiz', (gateway, signal, onProtocolEvent, onDelta) => gateway.generateStructured('understanding-quiz', prompt, understandingQuizDraftSchema, signal, onProtocolEvent, onDelta), activity),
    gradeAnswer: (prompt) => runModel('semantic-grade', (gateway, signal) => gateway.generateStructured('semantic-grade', prompt, semanticGradeSchema, signal)),
    generateRemediation: (prompt) => runModel('remediation', (gateway, signal) => gateway.generateStructured('remediation', prompt, remediationDraftSchema, signal)),
    modelIdentifier: () => getConfig().model || 'codex-default'
  })

  mastery.setReviewGenerator((prompt) => runModel('review-quiz', (gateway, signal) => gateway.generateStructured('review-quiz', prompt, reviewDraftSchema, signal)))

  ipcMain.handle(IPC_CHANNELS.agentGetConfig, (event) => {
    assertTrusted(event)
    return getConfig()
  })

  ipcMain.handle(IPC_CHANNELS.agentGetCodexAccount, (event) => {
    assertTrusted(event)
    return codexRuntime.getAccountStatus()
  })

  ipcMain.handle(IPC_CHANNELS.agentConnectCodexAccount, (event) => {
    assertTrusted(event)
    return codexRuntime.connectChatGpt((url) => shell.openExternal(url))
  })

  ipcMain.handle(IPC_CHANNELS.agentSetPassingScore, (event, rawScore: number): number => {
    assertTrusted(event)
    if (!Number.isInteger(rawScore) || rawScore < 60 || rawScore > 100) throw new Error('Passing score must be between 60 and 100.')
    store.set('learningPassingScore', rawScore)
    return rawScore
  })

  ipcMain.handle(IPC_CHANNELS.agentSaveConfig, (event, update: AgentConfigUpdate): AgentConfig => {
    assertTrusted(event)
    if (!update || !['openai-compatible', 'codex-account'].includes(update.provider)) {
      throw new Error('Choose a supported AI provider.')
    }
    const current = store.get('agent')
    const nextBaseUrl = update.provider === 'openai-compatible'
      ? validateBaseUrl(update.baseUrl)
      : current?.baseUrl ?? defaultConfig.baseUrl
    const connectionChanged = Boolean(current) && current?.baseUrl !== nextBaseUrl
    const next = {
      provider: update.provider,
      model: validateModel(update.model, update.provider),
      baseUrl: nextBaseUrl,
      encryptedApiKey: connectionChanged ? undefined : current?.encryptedApiKey
    }

    if (connectionChanged) sessionApiKey = null

    if (update.clearApiKey) {
      next.encryptedApiKey = undefined
      sessionApiKey = null
    }
    if (typeof update.apiKey === 'string' && update.apiKey.trim()) {
      const apiKey = update.apiKey.trim()
      if (apiKey.length > 4096 || /[\r\n\0]/.test(apiKey)) throw new Error('Enter a valid API key.')
      if (safeStorage.isEncryptionAvailable()) {
        next.encryptedApiKey = safeStorage.encryptString(apiKey).toString('base64')
        sessionApiKey = null
      } else {
        next.encryptedApiKey = undefined
        sessionApiKey = apiKey
      }
    }
    store.set('agent', next)
    return getConfig()
  })

  ipcMain.handle(IPC_CHANNELS.agentStartLearning, async (event, request: LearningRequest): Promise<LearningSession> => {
    assertTrusted(event)
    pruneExpired()
    const runId = validateRunId(request?.runId)
    const rootPath = getWorkspaceRoot()
    if (!rootPath) throw new Error('Open a workspace before asking the tutor for a code change.')
    const intent = typeof request?.request === 'string' ? request.request.trim() : ''
    if (!intent || intent.length > maxRequestLength) throw new Error('Describe the change in 1 to 4,000 characters.')
    const assignmentPolicy = await currentAssignmentPolicy(rootPath)
    const activityWarning = await assertAssignmentActivityRecordable(rootPath)
    if (activityWarning) emitPhase(event.sender, runId, 'context', activityWarning, 'completed')
    const passingScore = assignmentPolicy.passingScore
    const contextRequest: LearningRequest = {
      runId,
      request: intent,
      activePath: typeof request.activePath === 'string' ? request.activePath : null,
      openPaths: Array.isArray(request.openPaths)
        ? request.openPaths.filter((filePath): filePath is string => typeof filePath === 'string').slice(0, 6)
        : []
    }
    emitPhase(event.sender, runId, 'context', 'Gathering workspace context', 'active')
    const contextRevision = workspaceContextRevision()
    const context = await buildWorkspaceContext(rootPath, contextRequest)
    emitPhase(event.sender, runId, 'context', 'Workspace context ready', 'completed', `${contextRequest.openPaths?.length ?? 0} open files considered`)
    emitPhase(event.sender, runId, 'learning', 'Preparing the learning plan', 'active')
    const draft = await runModel('learning', (gateway, signal, onProtocolEvent, onDelta) => gateway.generateStructured(
      'learning',
      `Analyze this requested change and teach only the prerequisite concepts. Do not provide implementation code yet.
Create 2-5 concise concept lessons and 3-5 multiple-choice questions that test applied understanding, not trivia.

<user-request>\n${intent}\n</user-request>\n\n${context}`,
      learningDraftSchema,
      signal,
      onProtocolEvent,
      onDelta
    ), { sender: event.sender, runId })
    emitPhase(event.sender, runId, 'validation', 'Structured learning plan validated', 'completed')

    const sessionId = randomUUID()
    const quiz = draft.quiz.map((question, index) => ({
      id: `${sessionId}:${index}`,
      prompt: question.prompt,
      options: question.options
    }))
    const publicSession: LearningSession = {
      id: sessionId,
      runId,
      request: intent,
      concepts: draft.concepts,
      lessonSummary: draft.lessonSummary,
      quiz,
      passingScore
    }
    const internalSession: InternalSession = {
      publicSession,
      answerKey: learningAnswerKey(draft, quiz.map((question) => question.id)),
      contextRequest,
      context: { revision: contextRevision, value: context },
      workspaceRoot: rootPath,
      assignmentId: assignmentPolicy.assignmentId,
      assignmentRevision: assignmentPolicy.assignmentRevision,
      allowGeneration: assignmentPolicy.allowGeneration,
      passed: false,
      attempts: 0,
      createdAt: Date.now()
    }
    await recordAssignmentActivity(rootPath, {
      type: 'learning',
      request: intent,
      concepts: draft.concepts.map((concept) => concept.name),
      lessonSummary: draft.lessonSummary
    })
    sessions.set(sessionId, internalSession)
    emitPhase(event.sender, runId, 'learning', 'Learning plan ready', 'completed', `${draft.concepts.length} concepts prepared`)
    emitPhase(event.sender, runId, 'quiz', 'Waiting for your learning check', 'active')
    return publicSession
  })

  ipcMain.handle(IPC_CHANNELS.agentSubmitQuiz, async (event, submission: QuizSubmission): Promise<QuizResult> => {
    assertTrusted(event)
    pruneExpired()
    const session = sessions.get(submission?.sessionId)
    if (!session) throw new Error('This learning session expired. Start the request again.')
    if (session.attempts >= 3 && !session.passed) throw new Error('This quiz reached its attempt limit. Start a new learning session for fresh questions.')
    // Re-submitting a check you already passed (double click, renderer retry) must not deposit a second
    // evidence item at a higher attempt number. The understanding gate returns its stored result the same way.
    if (session.passed) return gradeQuiz(submission, session.answerKey, session.publicSession.passingScore)
    session.attempts += 1
    const result = gradeQuiz(submission, session.answerKey, session.publicSession.passingScore)
    session.passed = result.passed
    // The attempt limit above tells a stuck student to start a new session, which would otherwise re-enter
    // mastery as first-exposure evidence — the same farm the understanding gate closes by carrying its count
    // forward. Abandoned sessions for this same request count; ones the student passed do not, so honest
    // repeat work on a request costs nothing. ponytail: expired sessions are pruned, so this undercounts
    // across an app restart — the retry penalty has already floored those attempts by then.
    const priorAttempts = [...sessions.values()]
      .filter((other) => other !== session && !other.passed && other.workspaceRoot === session.workspaceRoot && other.publicSession.request === session.publicSession.request)
      .reduce((sum, other) => sum + other.attempts, 0)
    // Mastery is the student's own knowledge model, not the teacher-visible activity log, so it
    // records in a sandbox too — same as the understanding gate. Only the assignment activity log
    // below stays behind usesAssignmentPolicy. assessmentId is the session uuid and attempt counts
    // per session, so the id is stable and no other recorder writes this source:assessmentId.
    recordPrerequisiteQuizEvidence(mastery, session.publicSession.id, priorAttempts + session.attempts, result, session.answerKey)
    await recordAssignmentActivity(session.workspaceRoot, { type: 'quiz', sessionId: session.publicSession.id, score: result.score, passed: result.passed })
    emitPhase(
      event.sender,
      session.publicSession.runId,
      'quiz',
      result.passed ? 'Learning check passed' : 'Learning check needs another attempt',
      result.passed ? 'completed' : 'active',
      `${result.score}% score`
    )
    return result
  })

  ipcMain.handle(IPC_CHANNELS.agentGenerateProposal, async (event, sessionId: string): Promise<CodeProposal> => {
    assertTrusted(event)
    pruneExpired()
    const session = sessions.get(sessionId)
    if (!session) throw new Error('This learning session expired. Start the request again.')
    if (!session.passed) throw new Error('Pass the learning check before generating code.')
    const rootPath = getWorkspaceRoot()
    if (!rootPath) throw new Error('Open a workspace first.')
    if (rootPath !== session.workspaceRoot) throw new Error('Return to the workspace where this learning session started.')
    await assertSessionPolicy(session, rootPath, true)
    const runId = session.publicSession.runId
    emitPhase(event.sender, runId, 'proposal', 'Preparing proposed files', 'active')
    const contextRevision = workspaceContextRevision()
    const currentContext = session.context.revision === contextRevision
      ? session.context.value
      : await buildWorkspaceContext(rootPath, session.contextRequest)
    session.context = { revision: contextRevision, value: currentContext }

    const draft = await runModel('proposal', (gateway, signal, onProtocolEvent, onDelta) => gateway.generateStructured(
      'proposal',
      `Create a minimal, production-quality implementation for the request below.
Use only relative workspace paths. For an update, return exact oldText/newText edits instead of the complete file.
Copy oldText verbatim from the supplied workspace file and include only enough surrounding text to make it unique.
Keep each edit to one contiguous changed region; unchanged context may appear only at its start or end.
Never overlap edits, and preserve every byte outside them. For an empty existing file, use one edit with empty oldText.
Only create actions may return complete UTF-8 file contents. Only update files whose contents were supplied.
You may create or update files, but never delete files. Do not modify secrets, .git, or node_modules.
Prefer the smallest coherent change and include concrete verification steps.

<user-request>\n${session.publicSession.request}\n</user-request>\n\n${currentContext}`,
      proposalDraftSchema,
      signal,
      onProtocolEvent,
      onDelta
    ), { sender: event.sender, runId })
    emitPhase(event.sender, runId, 'validation', 'Validating proposed file changes', 'active')

    const internalChanges: InternalChange[] = []
    const proposedPaths = new Set<string>()
    for (const change of draft.changes) {
      const candidatePath = validateRelativeChangePath(rootPath, change.relativePath)
      let absolutePath = candidatePath
      let expectedHash: string | null = null
      let beforeContent: string | null = null
      let content: string
      let surgicalEdits: ResolvedProposalTextEdit[] | null = null
      let additions: number
      let deletions: number
      let patch: string
      if (change.action === 'update') {
        const resolvedPath = await fs.realpath(candidatePath).catch(() => null)
        if (!resolvedPath || !isPathInside(rootPath, resolvedPath)) throw new Error(`Cannot update missing file: ${change.relativePath}`)
        absolutePath = resolvedPath
        const existing = await fs.readFile(resolvedPath, 'utf8')
        beforeContent = existing
        expectedHash = hash(existing)
        const materialized = materializeProposalEdits(existing, change.edits, change.relativePath)
        content = materialized.content
        surgicalEdits = materialized.edits
        additions = materialized.additions
        deletions = materialized.deletions
        patch = materialized.patch
      } else {
        const parent = await fs.realpath(path.dirname(candidatePath)).catch(() => null)
        if (!parent || !isPathInside(rootPath, parent)) throw new Error(`Create files only in existing workspace folders: ${change.relativePath}`)
        absolutePath = path.join(parent, path.basename(candidatePath))
        try {
          await fs.access(absolutePath)
          throw new Error(`Cannot create a file that already exists: ${change.relativePath}`)
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        }
        if (change.content.includes('\0')) throw new Error(`The proposed content for ${change.relativePath} is invalid.`)
        content = change.content
        additions = content.split(/\r?\n/).length
        deletions = 0
        patch = createdFilePatch(change.relativePath, content)
      }
      const canonicalProposalPath = process.platform === 'win32' ? absolutePath.toLowerCase() : absolutePath
      if (proposedPaths.has(canonicalProposalPath)) throw new Error(`The model proposed ${change.relativePath} more than once.`)
      proposedPaths.add(canonicalProposalPath)
      internalChanges.push({
        relativePath: change.relativePath,
        action: change.action,
        originalContent: beforeContent,
        content,
        explanation: change.explanation,
        absolutePath,
        expectedHash,
        beforeContent,
        surgicalEdits,
        additions,
        deletions,
        patch
      })
    }

    const proposalId = randomUUID()
    const changeInput: ChangeInput = {
      id: proposalId,
      source: 'ai_proposal',
      title: draft.summary.slice(0, 160),
      description: draft.summary,
      files: internalChanges.map((change) => ({
        path: change.relativePath,
        status: change.action === 'create' ? 'added' as const : 'modified' as const,
        additions: change.additions,
        deletions: change.deletions,
        beforeContent: change.beforeContent ?? undefined,
        afterContent: change.content,
        patch: change.patch
      }))
    }
    const publicProposal: CodeProposal = {
      id: proposalId,
      sessionId,
      summary: draft.summary,
      changes: internalChanges.map(({ relativePath, action, originalContent, content, explanation }) => ({
        relativePath,
        action,
        originalContent,
        content,
        explanation
      })),
      risks: draft.risks,
      verification: draft.verification
    }
    await recordAssignmentActivity(rootPath, {
      type: 'proposal',
      sessionId,
      proposalId,
      summary: draft.summary,
      paths: draft.changes.map((change) => change.relativePath)
    })
    const analysis = understanding.analyze(changeInput)
    publicProposal.understanding = { changeId: changeInput.id, ...analysis, gate: null }
    const internalProposal: InternalProposal = {
      publicProposal,
      changes: internalChanges,
      workspaceRoot: rootPath,
      createdAt: Date.now(),
      changeInput,
      runId,
      understandingPrep: null
    }
    proposals.set(proposalId, internalProposal)
    if (analysis.significance.quizRequired) {
      internalProposal.understandingPrep = prepareProposalUnderstanding(internalProposal, { sender: event.sender, runId })
    }
    emitPhase(event.sender, runId, 'validation', 'Proposal validated', 'completed')
    emitPhase(event.sender, runId, 'proposal', 'Proposal ready for review', 'completed', `${draft.changes.length} file${draft.changes.length === 1 ? '' : 's'} proposed`)
    emitFiles(event.sender, runId, 'proposal', 'Proposed files', draft.changes.map((change) => ({ path: change.relativePath, action: change.action })))
    emitPhase(event.sender, runId, 'approval', 'Waiting for your proposal review', 'active')
    return publicProposal
  })

  async function prepareProposalUnderstanding(proposal: InternalProposal, activity: RunActivity): Promise<ChangeUnderstandingPreparation> {
    emitPhase(activity.sender, activity.runId, 'quiz', 'Preparing the change understanding check', 'active')
    try {
      const prepared = await understanding.prepare(proposal.changeInput, false, activity)
      proposal.publicProposal.understanding = prepared
      emitPhase(activity.sender, activity.runId, 'quiz', 'Understanding check ready', 'completed')
      return prepared
    } catch (error) {
      const cleaned = cleanError(error)
      const prepared: ChangeUnderstandingPreparation = {
        changeId: proposal.changeInput.id,
        ...understanding.analyze(proposal.changeInput),
        gate: null,
        generationError: cleaned.message
      }
      proposal.publicProposal.understanding = prepared
      emitPhase(activity.sender, activity.runId, 'quiz', 'Understanding check generation failed', 'failed', cleaned.message)
      return prepared
    }
  }

  ipcMain.handle(IPC_CHANNELS.agentPrepareProposalQuiz, async (event, proposalId: string) => {
    assertTrusted(event)
    pruneExpired()
    if (typeof proposalId !== 'string' || proposalId.length > 200) throw new Error('Invalid proposal ID.')
    const proposal = proposals.get(proposalId)
    if (!proposal) throw new Error('This proposal expired. Generate a fresh proposal.')
    const pending = proposal.understandingPrep
    proposal.understandingPrep = null
    if (pending) {
      const prepared = await pending
      if (prepared.gate) {
        proposal.publicProposal.understanding = prepared
        return prepared
      }
    }
    const prepared = await understanding.prepare(proposal.changeInput, true)
    proposal.publicProposal.understanding = prepared
    return prepared
  })

  ipcMain.handle(IPC_CHANNELS.agentRejectProposal, (event, proposalId: string): void => {
    assertTrusted(event)
    if (typeof proposalId !== 'string' || proposalId.length > 200) throw new Error('Invalid proposal ID.')
    const proposal = proposals.get(proposalId)
    if (!proposal) return
    // Stop the rejected change's background understanding prep so it neither burns model
    // calls, blocks the queue, nor records a gate for a change the user already rejected.
    if (proposal.understandingPrep) abortRun(proposal.runId)
    understanding.gates.recordRejected(proposal.changeInput, understanding.analyze(proposal.changeInput).significance)
    proposals.delete(proposalId)
  })

  ipcMain.handle(IPC_CHANNELS.agentApplyProposal, async (event, request: ApplyProposalRequest): Promise<AppliedProposal> => {
    assertTrusted(event)
    pruneExpired()
    const proposalId = request?.proposalId
    if (typeof proposalId !== 'string' || proposalId.length > 200 || !Array.isArray(request.files)) {
      throw new Error('Invalid proposal review request.')
    }
    const proposal = proposals.get(proposalId)
    if (!proposal) throw new Error('This proposal expired or was already applied.')
    const reviewedChanges = resolveReviewedChanges(proposal.changes, request.files)
    const selectedChanges = reviewedChanges.filter(hasReviewedChange)
    if (selectedChanges.length === 0) throw new Error('Keep at least one change block, or discard the proposal.')
    const session = sessions.get(proposal.publicProposal.sessionId)
    if (!session?.passed) throw new Error('The learning gate is no longer unlocked.')
    const runId = session.publicSession.runId
    const rootPath = getWorkspaceRoot()
    if (!rootPath) throw new Error('Open a workspace first.')
    if (rootPath !== proposal.workspaceRoot) throw new Error('Return to the workspace where this proposal was generated.')
    await assertSessionPolicy(session, rootPath, true)
    if (proposal.understandingPrep) await proposal.understandingPrep
    const analysis = understanding.analyze(proposal.changeInput)
    if (analysis.significance.quizRequired) {
      understanding.gates.assertUnlocked(proposal.changeInput.id, proposal.changeInput.source, analysis.fingerprint)
    }

    for (const change of selectedChanges) {
      if (change.action === 'update') {
        const current = await fs.readFile(change.absolutePath, 'utf8')
        if (hash(current) !== change.expectedHash) {
          throw new Error(`${change.relativePath} changed after generation. Generate a fresh proposal to avoid overwriting work.`)
        }
      } else {
        try {
          await fs.access(change.absolutePath)
          throw new Error(`${change.relativePath} now exists. Generate a fresh proposal to avoid overwriting it.`)
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        }
      }
    }

    const parentWindow = BrowserWindow.fromWebContents(event.sender) ?? undefined
    const confirmationOptions: MessageBoxOptions = {
      type: 'warning',
      title: 'Apply AI proposal',
      message: `Apply ${selectedChanges.length} reviewed file change${selectedChanges.length === 1 ? '' : 's'}?`,
      detail: reviewedChanges.map((change) => {
        const action = hasReviewedChange(change) ? (change.action === 'create' ? 'Create' : 'Update') : 'Skip'
        return `${action} ${change.relativePath} · ${change.keptBlocks} kept, ${change.undoneBlocks} undone`
      }).join('\n'),
      buttons: ['Apply reviewed changes', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      noLink: true
    }
    const confirmation = parentWindow
      ? await dialog.showMessageBox(parentWindow, confirmationOptions)
      : await dialog.showMessageBox(confirmationOptions)
    if (confirmation.response !== 0) {
      await recordAssignmentActivity(rootPath, { type: 'apply', proposalId, applied: false, paths: selectedChanges.map((change) => change.relativePath) })
      emitPhase(event.sender, runId, 'approval', 'Apply cancelled', 'stopped')
      return { applied: false, changedPaths: [], workspace: await createWorkspaceSnapshot(rootPath) }
    }

    emitPhase(event.sender, runId, 'approval', 'Apply approved', 'completed')
    emitPhase(event.sender, runId, 'apply', 'Applying approved file changes', 'active')
    const originals = new Map<string, string | null>()
    try {
      for (const change of selectedChanges) {
        originals.set(change.absolutePath, change.action === 'update' ? await fs.readFile(change.absolutePath, 'utf8') : null)
        await fs.writeFile(change.absolutePath, change.reviewedContent, change.action === 'create' ? { encoding: 'utf8', flag: 'wx' } : 'utf8')
      }
    } catch (error) {
      for (const [filePath, content] of [...originals.entries()].reverse()) {
        if (content === null) await fs.unlink(filePath).catch(() => undefined)
        else await fs.writeFile(filePath, content, 'utf8').catch(() => undefined)
      }
      emitPhase(event.sender, runId, 'apply', 'File changes rolled back', 'failed', cleanError(error).message)
      throw error
    }

    bumpWorkspaceContextRevision()
    await recordAssignmentActivity(rootPath, { type: 'apply', proposalId, applied: true, paths: selectedChanges.map((change) => change.relativePath) })
      .catch((error) => console.warn('Applied files were kept, but AI activity evidence was not recorded:', cleanError(error).message))

    proposals.delete(proposalId)
    const changedPaths = selectedChanges.map((change) => change.absolutePath)
    emitFiles(event.sender, runId, 'apply', 'Changed files', changedPaths.map((filePath) => ({ path: filePath, action: 'applied' })))
    emitPhase(event.sender, runId, 'apply', 'Approved file changes applied', 'completed', `${changedPaths.length} file${changedPaths.length === 1 ? '' : 's'} changed`)
    emitPhase(event.sender, runId, 'complete', 'Agent workflow completed', 'completed')
    return {
      applied: true,
      changedPaths,
      workspace: await createWorkspaceSnapshot(rootPath)
    }
  })

  ipcMain.on(IPC_CHANNELS.agentCancel, (event, rawRunId?: unknown) => {
    if (!isTrustedSender(event)) return
    // Cancel only the caller's run when it names one, so Stop never kills an unrelated
    // background task (e.g. another proposal's understanding prep) instead of the request.
    if (typeof rawRunId === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(rawRunId)) {
      if (abortRun(rawRunId)) emitPhase(event.sender, rawRunId, 'complete', 'AI request stopped', 'stopped')
      return
    }
    const run = activeModelRun
    if (!run) return
    if (run.activity) emitPhase(run.activity.sender, run.activity.runId, 'complete', 'AI request stopped', 'stopped')
    run.controller.abort()
  })
}
