export const IPC_CHANNELS = {
  openWorkspace: 'workspace:open',
  cloneRepository: 'workspace:clone-repository',
  restoreWorkspace: 'workspace:restore',
  refreshWorkspace: 'workspace:refresh',
  readFile: 'workspace:read-file',
  writeFile: 'workspace:write-file',
  createEntry: 'workspace:create-entry',
  renameEntry: 'workspace:rename-entry',
  deleteEntry: 'workspace:delete-entry',
  searchWorkspace: 'workspace:search',
  workspaceReplace: 'workspace:replace',
  workspaceRecents: 'workspace:recents',
  workspaceOpenPath: 'workspace:open-path',
  gitStatus: 'git:status',
  gitStage: 'git:stage',
  gitUnstage: 'git:unstage',
  gitDiscard: 'git:discard',
  gitDiff: 'git:diff',
  gitTrustRepository: 'git:trust-repository',
  terminalStart: 'terminal:start',
  terminalWrite: 'terminal:write',
  terminalResize: 'terminal:resize',
  terminalStop: 'terminal:stop',
  terminalCopy: 'terminal:copy',
  terminalReadClipboard: 'terminal:read-clipboard',
  terminalData: 'terminal:data',
  terminalExit: 'terminal:exit',
  agentGetConfig: 'agent:get-config',
  agentSaveConfig: 'agent:save-config',
  agentSetPassingScore: 'agent:set-passing-score',
  agentGetCodexAccount: 'agent:get-codex-account',
  agentConnectCodexAccount: 'agent:connect-codex-account',
  agentStartLearning: 'agent:start-learning',
  agentSubmitQuiz: 'agent:submit-quiz',
  agentGenerateProposal: 'agent:generate-proposal',
  agentApplyProposal: 'agent:apply-proposal',
  agentActivity: 'agent:activity',
  agentStreamDelta: 'agent:stream-delta',
  agentPrepareProposalQuiz: 'agent:prepare-proposal-quiz',
  agentRejectProposal: 'agent:reject-proposal',
  understandingGetSettings: 'understanding:get-settings',
  understandingSaveSettings: 'understanding:save-settings',
  understandingGetHistory: 'understanding:get-history',
  understandingGetGate: 'understanding:get-gate',
  understandingSaveAnswers: 'understanding:save-answers',
  understandingSubmit: 'understanding:submit',
  understandingBypass: 'understanding:bypass',
  gitAnalyzeStaged: 'git:analyze-staged',
  gitCommitStaged: 'git:commit-staged',
  agentCancel: 'agent:cancel',
  assignmentGet: 'assignment:get',
  assignmentSave: 'assignment:save',
  assignmentReveal: 'assignment:reveal',
  assignmentExport: 'assignment:export',
  assignmentImport: 'assignment:import',
  assignmentStart: 'assignment:start',
  assignmentUpdateTask: 'assignment:update-task',
  assignmentSubmit: 'assignment:submit',
  assignmentOpenSubmission: 'assignment:open-submission',
  cloudGetAuth: 'cloud:get-auth',
  cloudGetPendingInvite: 'cloud:get-pending-invite',
  cloudInviteReceived: 'cloud:invite-received',
  cloudSignUp: 'cloud:sign-up',
  cloudSignIn: 'cloud:sign-in',
  cloudSignOut: 'cloud:sign-out',
  cloudResetPassword: 'cloud:reset-password',
  cloudResendConfirmation: 'cloud:resend-confirmation',
  cloudSetOffline: 'cloud:set-offline',
  cloudListClassrooms: 'cloud:list-classrooms',
  cloudCreateClassroom: 'cloud:create-classroom',
  cloudJoinClassroom: 'cloud:join-classroom',
  cloudRotateInvite: 'cloud:rotate-invite',
  cloudCopyInvite: 'cloud:copy-invite',
  cloudPublishAssignment: 'cloud:publish-assignment',
  cloudOpenAssignment: 'cloud:open-assignment'
} as const

export type FileTreeNode = {
  name: string
  path: string
  type: 'directory' | 'file'
  children?: FileTreeNode[]
}

export type WorkspaceSnapshot = {
  name: string
  rootPath: string
  entries: FileTreeNode[]
  truncated: boolean
}

export type OpenFile = {
  path: string
  name: string
  content: string
  language: string
  /** sha256 of content when read; pass back to writeFile as expectedHash to detect on-disk drift. */
  hash?: string
}

export type WorkspaceMutation = {
  workspace: WorkspaceSnapshot
  path: string
  previousPath?: string
}

export type SearchResult = {
  path: string
  relativePath: string
  line: number
  column: number
  preview: string
}

export type WorkspaceReplaceRequest = {
  query: string
  replacement: string
  caseSensitive?: boolean
  isRegex?: boolean
  paths?: string[]
}

export type WorkspaceReplaceResult = {
  replacedCount: number
  fileCount: number
}

export type RecentWorkspace = {
  path: string
  name: string
  openedAt: string
}

export type GitFileChange = {
  path: string
  absolutePath: string
  index: string
  workingTree: string
}

export type GitRepositorySnapshot = {
  rootPath: string
  name: string
  relativePath: string
  branch: string | null
  ahead: number
  behind: number
  files: GitFileChange[]
}

export type GitRepositoryProblem = {
  rootPath: string
  name: string
  relativePath: string
  kind: 'unsafe-ownership' | 'unavailable'
  message: string
}

export type GitStatusSnapshot = {
  workspaceRoot: string
  repositories: GitRepositorySnapshot[]
  problems: GitRepositoryProblem[]
}

export type GitPathsRequest = {
  repositoryRoot: string
  paths: string[]
}

export type GitDiffRequest = {
  repositoryRoot: string
  path: string
  staged?: boolean
}

export type GitFileDiff = {
  path: string
  before: string
  after: string
  binary: boolean
}

export type TerminalSessionRequest = {
  sessionId: string
  columns: number
  rows: number
}

export type TerminalSessionInfo = {
  sessionId: string
  shellName: string
}

export type TerminalWriteRequest = {
  sessionId: string
  data: string
}

export type TerminalResizeRequest = TerminalSessionRequest

export type TerminalData = {
  sessionId: string
  data: string
}

export type TerminalExit = {
  sessionId: string
  code: number | null
  signal: number | null
}

export type AgentProvider = 'openai-compatible' | 'codex-account'

export type AgentConfig = {
  provider: AgentProvider
  model: string
  baseUrl: string
  hasApiKey: boolean
  keyStorage: 'encrypted' | 'session' | 'none'
  passingScore: number
}

export type AgentConfigUpdate = {
  provider: AgentProvider
  model: string
  baseUrl: string
  apiKey?: string
  clearApiKey?: boolean
}

export type CodexAccountStatus = {
  available: boolean
  connected: boolean
  email: string | null
  planType: string | null
  authMode: 'chatgpt' | 'apiKey' | null
  error?: string
}

export type LearningRequest = {
  runId: string
  request: string
  activePath?: string | null
  openPaths?: string[]
}

export type ConceptLesson = {
  name: string
  whyItMatters: string
  mentalModel: string
  commonMistake: string
}

export type QuizQuestion = {
  id: string
  prompt: string
  options: string[]
}

export type LearningSession = {
  id: string
  runId: string
  request: string
  concepts: ConceptLesson[]
  lessonSummary: string
  quiz: QuizQuestion[]
  passingScore: number
}

export type QuizSubmission = {
  sessionId: string
  answers: Record<string, number>
}

export type QuizResult = {
  score: number
  passed: boolean
  feedback: Array<{
    questionId: string
    correct: boolean
    explanation: string
  }>
}

export type ChangeSource = 'ai_proposal' | 'git_commit'
export type ChangeSignificanceLevel = 'trivial' | 'minor' | 'major' | 'critical'
export type QuizDepth = 'none' | 'standard' | 'deep'
export type ChangeFileStatus = 'added' | 'modified' | 'deleted' | 'renamed'

export type ChangeFileInput = {
  path: string
  status: ChangeFileStatus
  additions: number
  deletions: number
  patch?: string
  beforeContent?: string
  afterContent?: string
  binary?: boolean
}

export type ChangeInput = {
  id: string
  source: ChangeSource
  title: string
  description?: string
  files: ChangeFileInput[]
}

export type ChangeSignificanceResult = {
  level: ChangeSignificanceLevel
  score: number
  triggerReasons: string[]
  changedFiles: string[]
  detectedConcepts: string[]
  riskFactors: string[]
  recommendedQuizDepth: QuizDepth
  quizRequired: boolean
  additions: number
  deletions: number
}

export type UnderstandingSettings = {
  enabled: boolean
  triggerLevel: 'minor' | 'major'
  passingScore: number
  minimumQuestions: number
  maximumQuestions: number
  allowRetryBeforeRemediation: boolean
  requireBeforeAiApply: boolean
  requireBeforeCommit: boolean
  strictMode: boolean
  developerBypass: boolean
  bypassRequiresReason: boolean
}

export type UnderstandingQuestionType =
  | 'multiple_choice'
  | 'multiple_select'
  | 'true_false'
  | 'predict_behavior'
  | 'spot_the_bug'
  | 'short_answer'
  | 'code_ordering'

export type QuizOption = { id: string; label: string }
export type SourceReference = { path: string; startLine?: number; endLine?: number; label?: string }

export type PublicQuizQuestion = {
  id: string
  type: UnderstandingQuestionType
  conceptId: string
  prompt: string
  code?: string
  options?: QuizOption[]
  difficulty: 'easy' | 'medium' | 'hard'
  sourceReferences: SourceReference[]
}

export type PrivateQuizQuestion = PublicQuizQuestion & {
  correctAnswer: unknown
  explanation: string
  gradingRubric?: string
  weight: number
}

export type QuizConcept = {
  id: string
  name: string
  summary: string
}

export type UnderstandingQuiz = {
  id: string
  changeId: string
  source: ChangeSource
  fingerprint: string
  diffFingerprint: string
  quizVersion: number
  promptVersion: string
  modelIdentifier: string
  title: string
  summary: string
  whyThisMatters: string
  flowSummary: string
  risks: string[]
  concepts: QuizConcept[]
  questions: PublicQuizQuestion[]
  passingScore: number
  estimatedMinutes: number
  significance: ChangeSignificanceResult
  createdAt: string
  updatedAt: string
}

export type UnderstandingAnswer = { value: string | string[] | boolean; savedAt?: string }

export type UnderstandingSubmission = {
  quizId: string
  answers: Record<string, UnderstandingAnswer>
}

export type UnderstandingQuestionFeedback = {
  questionId: string
  correct: boolean
  explanation: string
  misconception?: string
}

export type UnderstandingResult = {
  quizId: string
  score: number
  passed: boolean
  attempt: number
  feedback: UnderstandingQuestionFeedback[]
  weakConceptIds: string[]
  remediation?: string
}

export type UnderstandingGateStatus = {
  changeId: string
  source: ChangeSource
  fingerprint: string
  state: 'not_required' | 'required' | 'in_progress' | 'remediation' | 'passed' | 'bypassed'
  quiz: UnderstandingQuiz | null
  draftAnswers: Record<string, UnderstandingAnswer>
  lastResult: UnderstandingResult | null
  unlocked: boolean
}

export type UnderstandingHistoryEntry = {
  id: string
  changeId: string
  source: ChangeSource
  title: string
  significance: ChangeSignificanceLevel
  score: number | null
  outcome: 'passed' | 'failed' | 'bypassed' | 'rejected'
  concepts: string[]
  completedAt: string
  durationSeconds?: number
  bypassReason?: string
}

export const CONCEPT_AREAS = [
  { id: 'javascript', name: 'JavaScript' },
  { id: 'typescript', name: 'TypeScript' },
  { id: 'react', name: 'React' },
  { id: 'node', name: 'Node' },
  { id: 'electron', name: 'Electron' },
  { id: 'express', name: 'Express' },
  { id: 'nextjs', name: 'Next.js' },
  { id: 'sql', name: 'SQL' },
  { id: 'nosql', name: 'NoSQL' },
  { id: 'authentication', name: 'Authentication' },
  { id: 'algorithms', name: 'Algorithms' },
  { id: 'data-structures', name: 'Data structures' },
  { id: 'networking', name: 'Networking' },
  { id: 'concurrency', name: 'Concurrency' },
  { id: 'testing', name: 'Testing' },
  { id: 'git', name: 'Git' },
  { id: 'docker', name: 'Docker' },
  { id: 'system-design', name: 'System design' },
  { id: 'electron-apis', name: 'Electron APIs' },
  { id: 'ipc', name: 'IPC' },
  { id: 'filesystems', name: 'Filesystems' },
  { id: 'security', name: 'Security' },
  { id: 'memory-management', name: 'Memory management' }
] as const

export type ConceptAreaId = (typeof CONCEPT_AREAS)[number]['id']

export type KnowledgeMastery = {
  conceptId: string
  name: string
  area: string
  mastery: number
  attempts: number
  correct: number
  updatedAt: string
  nextReviewAt: string | null
  reviewIntervalDays: number
  misconceptions: string[]
  evidenceQuizIds: string[]
}

export type ChangeUnderstandingPreparation = {
  changeId: string
  fingerprint: string
  significance: ChangeSignificanceResult
  gate: UnderstandingGateStatus | null
  generationError?: string
}

export type UnderstandingOverview = {
  history: UnderstandingHistoryEntry[]
  mastery: KnowledgeMastery[]
}

export type StagedChangeAnalysis = ChangeUnderstandingPreparation & {
  repositoryRoot: string
  stagedFiles: string[]
}

export type CommitStagedRequest = {
  repositoryRoot: string
  message: string
}

export type CommitStagedResult = {
  commit: string
  summary: string
}

export type ProposedFileChange = {
  relativePath: string
  action: 'create' | 'update'
  originalContent: string | null
  content: string
  explanation: string
}

export type CodeProposal = {
  id: string
  sessionId: string
  summary: string
  changes: ProposedFileChange[]
  risks: string[]
  verification: string[]
  understanding?: ChangeUnderstandingPreparation
}

export type ReviewedProposalFile = {
  relativePath: string
  content: string
  keptBlocks: number
  undoneBlocks: number
}

export type ApplyProposalRequest = {
  proposalId: string
  files: ReviewedProposalFile[]
}

export type AppliedProposal = {
  applied: boolean
  changedPaths: string[]
  workspace: WorkspaceSnapshot
}

export type AssignmentTaskKind = 'implement' | 'fix' | 'create' | 'explain'

export type AssignmentTask = {
  id: string
  title: string
  description: string
  filePath: string
  kind: AssignmentTaskKind
  acceptanceCriteria: string[]
}

export type AssignmentAiPolicy =
  | { mode: 'learning-gated'; passingScore: number; allowGeneration: boolean }
  | { mode: 'disabled'; passingScore: number; allowGeneration: false }

export type AssignmentEvidencePolicy = {
  includeAiActivity: boolean
  includeFileSnapshots: boolean
}

export type AssignmentManifest = {
  schemaVersion: 1
  id: string
  title: string
  summary: string
  instructions: string
  createdAt: string
  updatedAt: string
  tasks: AssignmentTask[]
  aiPolicy: AssignmentAiPolicy
  evidencePolicy: AssignmentEvidencePolicy
}

export type AssignmentManifestDraft = Omit<
  AssignmentManifest,
  'schemaVersion' | 'id' | 'createdAt' | 'updatedAt'
> & {
  id?: string
}

export type AssignmentWorkspaceState = {
  workspaceRoot: string
  role: 'teacher' | 'student'
  manifest: AssignmentManifest | null
  manifestPath: string | null
  revision: string | null
  progress: AssignmentProgress | null
  error?: string
  progressError?: string
}

export type AssignmentTaskProgress = {
  status: 'not-started' | 'in-progress' | 'completed'
  notes: string
  updatedAt: string
  completedAt?: string
}

export type AssignmentProgress = {
  schemaVersion: 1
  revision: string
  assignmentId: string
  assignmentRevision: string
  student: { id: string; name: string }
  startedAt: string
  updatedAt: string
  status: 'in-progress' | 'submitted'
  evidenceConsent: AssignmentEvidencePolicy & { acceptedAt: string }
  tasks: Record<string, AssignmentTaskProgress>
}

export type AssignmentTaskProgressUpdate = {
  taskId: string
  status: AssignmentTaskProgress['status']
  notes: string
}

export type AssignmentStartRequest = {
  workspaceRoot: string
  assignmentId: string
  assignmentRevision: string
  studentName: string
  evidenceConsent: AssignmentEvidencePolicy
}

export type AssignmentTaskProgressRequest = {
  workspaceRoot: string
  assignmentId: string
  assignmentRevision: string
  expectedProgressRevision: string
  update: AssignmentTaskProgressUpdate
}

export type AssignmentSubmitRequest = {
  workspaceRoot: string
  assignmentId: string
  assignmentRevision: string
  expectedProgressRevision: string
}

export type AssignmentAiActivity =
  | { id: string; occurredAt: string; type: 'learning'; request: string; concepts: string[]; lessonSummary: string }
  | { id: string; occurredAt: string; type: 'quiz'; sessionId: string; score: number; passed: boolean }
  | { id: string; occurredAt: string; type: 'proposal'; sessionId: string; proposalId: string; summary: string; paths: string[] }
  | { id: string; occurredAt: string; type: 'apply'; proposalId: string; applied: boolean; paths: string[] }

export type AssignmentSubmissionFile = {
  path: string
  contentBase64: string
  sha256: string
  bytes: number
}

export type AssignmentSubmission = {
  schemaVersion: 1
  id: string
  assignmentId: string
  assignmentRevision: string
  assignmentTitle: string
  submittedAt: string
  student: AssignmentProgress['student']
  progress: AssignmentProgress
  aiActivity: AssignmentAiActivity[]
  files: AssignmentSubmissionFile[]
}

export type AssignmentSubmissionExportResult = {
  filePath: string
  submission: AssignmentSubmission
}

export type AssignmentSaveRequest = {
  workspaceRoot: string
  draft: AssignmentManifestDraft
  expectedRevision: string | null
  replaceInvalid: boolean
}

export type AssignmentExportResult = {
  filePath: string
  fileCount: number
  totalBytes: number
}

export type AssignmentImportResult = {
  workspace: WorkspaceSnapshot
  assignmentTitle: string
  fileCount: number
}

export type CloudUser = {
  id: string
  email: string
}

export type CloudAuthState = {
  user: CloudUser | null
  emailConfirmationRequired?: boolean
  offline?: boolean
}

export type CloudAuthCredentials = {
  email: string
  password: string
}

export type ClassroomMember = {
  userId: string
  email: string | null
  displayName: string
  role: 'teacher' | 'student'
  joinedAt: string
}

export type ClassroomAssignment = {
  id: string
  localAssignmentId: string
  title: string
  summary: string
  publishedAt: string
  publishedBy: string
}

export type Classroom = {
  id: string
  name: string
  description: string
  ownerId: string
  role: 'teacher' | 'student'
  inviteCode: string | null
  inviteLink: string | null
  createdAt: string
  members: ClassroomMember[]
  assignments: ClassroomAssignment[]
}

export type ClassroomCreateRequest = {
  name: string
  description: string
}

export type ClassroomPublishRequest = {
  classroomId: string
  workspaceRoot: string
}

export type ClassroomOpenAssignmentResult = AssignmentImportResult

export type AgentActivityState = 'pending' | 'active' | 'completed' | 'failed' | 'stopped'
export type AgentActivityPhase = 'context' | 'learning' | 'model' | 'validation' | 'quiz' | 'proposal' | 'approval' | 'apply' | 'complete'
export type AgentActivityFile = { path: string; action: 'create' | 'update' | 'applied' }
export type AgentActivityEvent = {
  id: string
  runId: string
  timestamp: string
  kind: 'phase' | 'protocol' | 'files'
  phase: AgentActivityPhase
  label: string
  state: AgentActivityState
  detail?: string
  protocolMethod?: string
  files?: AgentActivityFile[]
}

export type AgentStreamDelta = {
  runId: string
  operation: string
  text: string
  /** True when this delta starts a fresh stream (e.g. a retried attempt) that replaces prior text. */
  reset?: boolean
}

export type DesktopApi = {
  platform: string
  openWorkspace: () => Promise<WorkspaceSnapshot | null>
  cloneRepository: (remoteUrl: string) => Promise<WorkspaceSnapshot | null>
  restoreWorkspace: () => Promise<WorkspaceSnapshot | null>
  refreshWorkspace: () => Promise<WorkspaceSnapshot>
  readFile: (filePath: string) => Promise<OpenFile>
  writeFile: (filePath: string, content: string, expectedHash?: string) => Promise<{ hash: string }>
  createEntry: (parentPath: string, name: string, type: 'file' | 'directory') => Promise<WorkspaceMutation>
  renameEntry: (entryPath: string, name: string) => Promise<WorkspaceMutation>
  deleteEntry: (entryPath: string) => Promise<WorkspaceMutation | null>
  searchWorkspace: (query: string) => Promise<SearchResult[]>
  replaceInWorkspace: (request: WorkspaceReplaceRequest) => Promise<WorkspaceReplaceResult>
  getRecentWorkspaces: () => Promise<RecentWorkspace[]>
  openWorkspacePath: (workspacePath: string) => Promise<WorkspaceSnapshot | null>
  getGitStatus: () => Promise<GitStatusSnapshot>
  trustGitRepository: (repositoryRoot: string) => Promise<void>
  stageGitFiles: (request: GitPathsRequest) => Promise<GitStatusSnapshot>
  unstageGitFiles: (request: GitPathsRequest) => Promise<GitStatusSnapshot>
  discardGitFiles: (request: GitPathsRequest) => Promise<GitStatusSnapshot>
  getGitDiff: (request: GitDiffRequest) => Promise<GitFileDiff>
  startTerminal: (request: TerminalSessionRequest) => Promise<TerminalSessionInfo>
  writeTerminal: (sessionId: string, data: string) => void
  resizeTerminal: (sessionId: string, columns: number, rows: number) => void
  stopTerminal: (sessionId: string) => void
  copyTerminalText: (text: string) => Promise<void>
  readTerminalClipboard: () => Promise<string>
  onTerminalData: (callback: (event: TerminalData) => void) => () => void
  onTerminalExit: (callback: (event: TerminalExit) => void) => () => void
  getAgentConfig: () => Promise<AgentConfig>
  saveAgentConfig: (config: AgentConfigUpdate) => Promise<AgentConfig>
  setAgentPassingScore: (score: number) => Promise<number>
  getCodexAccount: () => Promise<CodexAccountStatus>
  connectCodexAccount: () => Promise<CodexAccountStatus>
  startLearning: (request: LearningRequest) => Promise<LearningSession>
  submitQuiz: (submission: QuizSubmission) => Promise<QuizResult>
  generateProposal: (sessionId: string) => Promise<CodeProposal>
  applyProposal: (request: ApplyProposalRequest) => Promise<AppliedProposal>
  prepareProposalQuiz: (proposalId: string) => Promise<ChangeUnderstandingPreparation>
  rejectProposal: (proposalId: string) => Promise<void>
  getUnderstandingSettings: () => Promise<UnderstandingSettings>
  saveUnderstandingSettings: (settings: UnderstandingSettings) => Promise<UnderstandingSettings>
  getUnderstandingHistory: () => Promise<UnderstandingOverview>
  getUnderstandingGate: (changeId: string, fingerprint?: string) => Promise<UnderstandingGateStatus | null>
  saveUnderstandingAnswers: (quizId: string, answers: Record<string, UnderstandingAnswer>) => Promise<UnderstandingGateStatus>
  submitUnderstanding: (submission: UnderstandingSubmission) => Promise<UnderstandingResult>
  bypassUnderstanding: (quizId: string, reason: string) => Promise<UnderstandingGateStatus>
  analyzeStagedChange: (repositoryRoot: string, forceNew?: boolean) => Promise<StagedChangeAnalysis>
  commitStagedChange: (request: CommitStagedRequest) => Promise<CommitStagedResult>
  onAgentActivity: (callback: (event: AgentActivityEvent) => void) => () => void
  onAgentStreamDelta: (listener: (delta: AgentStreamDelta) => void) => () => void
  cancelAgent: (runId?: string) => void
  getAssignment: (workspaceRoot: string) => Promise<AssignmentWorkspaceState>
  saveAssignment: (request: AssignmentSaveRequest) => Promise<AssignmentWorkspaceState>
  revealAssignment: () => Promise<void>
  exportAssignment: () => Promise<AssignmentExportResult | null>
  importAssignment: () => Promise<AssignmentImportResult | null>
  startAssignment: (request: AssignmentStartRequest) => Promise<AssignmentProgress>
  updateAssignmentTask: (request: AssignmentTaskProgressRequest) => Promise<AssignmentProgress>
  submitAssignment: (request: AssignmentSubmitRequest) => Promise<AssignmentSubmissionExportResult | null>
  openAssignmentSubmission: (workspaceRoot: string) => Promise<AssignmentSubmission | null>
  getCloudAuth: () => Promise<CloudAuthState>
  getPendingClassroomInvite: () => Promise<string | null>
  onClassroomInvite: (callback: (inviteLink: string) => void) => () => void
  signUp: (credentials: CloudAuthCredentials) => Promise<CloudAuthState>
  signIn: (credentials: CloudAuthCredentials) => Promise<CloudAuthState>
  signOut: () => Promise<void>
  resetPassword: (email: string) => Promise<void>
  resendConfirmation: (email: string) => Promise<void>
  setCloudOffline: (enabled: boolean) => Promise<CloudAuthState>
  listClassrooms: () => Promise<Classroom[]>
  createClassroom: (request: ClassroomCreateRequest) => Promise<Classroom[]>
  joinClassroom: (invite: string) => Promise<Classroom[]>
  rotateClassroomInvite: (classroomId: string) => Promise<Classroom[]>
  copyClassroomInvite: (inviteLink: string) => Promise<void>
  publishAssignment: (request: ClassroomPublishRequest) => Promise<Classroom[]>
  openClassroomAssignment: (assignmentId: string) => Promise<ClassroomOpenAssignmentResult | null>
}
