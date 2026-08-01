export const IPC_CHANNELS = {
  openWorkspace: 'workspace:open',
  closeWorkspace: 'workspace:close',
  cloneRepository: 'workspace:clone-repository',
  restoreWorkspace: 'workspace:restore',
  refreshWorkspace: 'workspace:refresh',
  workspaceSetPurpose: 'workspace:set-purpose',
  readFile: 'workspace:read-file',
  writeFile: 'workspace:write-file',
  createEntry: 'workspace:create-entry',
  renameEntry: 'workspace:rename-entry',
  deleteEntry: 'workspace:delete-entry',
  searchWorkspace: 'workspace:search',
  replaceWorkspace: 'workspace:replace',
  listWorkspaceFiles: 'workspace:list-files',
  copyWorkspacePath: 'workspace:copy-path',
  watchWorkspaceFiles: 'workspace:watch-files',
  workspaceFileChanged: 'workspace:file-changed',
  editorRecoveryLoad: 'editor-recovery:load',
  editorRecoverySave: 'editor-recovery:save',
  appBeforeClose: 'app:before-close',
  appCloseReady: 'app:close-ready',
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
  agentListCodexModels: 'agent:list-codex-models',
  agentListModels: 'agent:list-models',
  agentGetTutorHistory: 'agent:get-tutor-history',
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
  masteryOverview: 'mastery:overview',
  masteryDomains: 'mastery:domains',
  masteryConcept: 'mastery:concept',
  masteryEvidence: 'mastery:evidence',
  masteryMisconceptions: 'mastery:misconceptions',
  masteryReviews: 'mastery:reviews',
  masteryStartReview: 'mastery:start-review',
  masterySubmitReview: 'mastery:submit-review',
  masteryGetPersonalization: 'mastery:get-personalization',
  masterySavePersonalization: 'mastery:save-personalization',
  masteryResetPersonalization: 'mastery:reset-personalization',
  masteryGetGoals: 'mastery:get-goals',
  masteryCreateGoal: 'mastery:create-goal',
  masteryUpdateGoal: 'mastery:update-goal',
  masteryDeleteGoal: 'mastery:delete-goal',
  masteryGamification: 'mastery:gamification',
  masterySyncStatus: 'mastery:sync-status',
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
  cloudAuthChanged: 'cloud:auth-changed',
  cloudGetPendingInvite: 'cloud:get-pending-invite',
  cloudInviteReceived: 'cloud:invite-received',
  cloudSignUp: 'cloud:sign-up',
  cloudSignIn: 'cloud:sign-in',
  cloudRequestPasswordReset: 'cloud:request-password-reset',
  cloudSubmitAuthLink: 'cloud:submit-auth-link',
  cloudUpdatePassword: 'cloud:update-password',
  cloudSignInWithGoogle: 'cloud:sign-in-with-google',
  cloudSignOut: 'cloud:sign-out',
  cloudResetPassword: 'cloud:reset-password',
  cloudResendConfirmation: 'cloud:resend-confirmation',
  cloudSetOffline: 'cloud:set-offline',
  cloudListClassrooms: 'cloud:list-classrooms',
  cloudCreateClassroom: 'cloud:create-classroom',
  cloudUpdateClassroom: 'cloud:update-classroom',
  cloudJoinClassroom: 'cloud:join-classroom',
  cloudRotateInvite: 'cloud:rotate-invite',
  cloudAddStudent: 'cloud:add-student',
  cloudRemoveStudent: 'cloud:remove-student',
  cloudLeaveClassroom: 'cloud:leave-classroom',
  cloudBeginAssignmentAuthoring: 'cloud:begin-assignment-authoring',
  cloudListClassroomMastery: 'cloud:list-classroom-mastery',
  cloudListClassroomAiAnalytics: 'cloud:list-classroom-ai-analytics',
  cloudListAssignmentProgress: 'cloud:list-assignment-progress',
  cloudOpenAssignmentSubmission: 'cloud:open-assignment-submission',
  cloudCopyInvite: 'cloud:copy-invite',
  cloudPublishAssignment: 'cloud:publish-assignment',
  cloudOpenAssignment: 'cloud:open-assignment'
} as const

export type WorkspacePurpose = 'sandbox' | 'assignment'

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
  fingerprint: string
}

export type WriteFileRequest = {
  filePath: string
  content: string
  expectedFingerprint: string
}

export type WrittenFile = {
  path: string
  fingerprint: string
}

export type FileViewState = {
  line: number
  column: number
  scrollTop: number
  scrollLeft: number
}

export type AutosaveSettings = {
  mode: 'off' | 'afterDelay' | 'onFocusChange'
  delayMs: number
  saveOnExit: boolean
}

export type EditorRecoveryDocument = {
  path: string
  dirtyContent?: string
  view?: FileViewState
}

export type EditorRecoveryState = {
  schemaVersion: 2
  workspaceRoot: string
  activePath: string | null
  autosave: AutosaveSettings
  documents: EditorRecoveryDocument[]
  closedPaths: string[]
}

export type WorkspaceFileChange = {
  workspaceRoot: string
  filePath: string
  kind: 'changed' | 'deleted'
  fingerprint: string | null
}

export type WorkspaceMutation = {
  workspace: WorkspaceSnapshot
  path: string
  previousPath?: string
}

export type SearchOptions = {
  requestId: string
  query: string
  replacement: string
  caseSensitive: boolean
  wholeWord: boolean
  useRegex: boolean
  includeGlobs: string[]
  excludeGlobs: string[]
  folderPath: string | null
}

export type SearchMatch = {
  id: string
  start: number
  end: number
  line: number
  column: number
  preview: string
  matchText: string
  replacement: string
}

export type WorkspaceSearchFile = {
  path: string
  relativePath: string
  fingerprint: string
  matches: SearchMatch[]
}

export type WorkspaceSearchResponse = {
  requestId: string
  workspaceRoot: string
  files: WorkspaceSearchFile[]
  totalMatches: number
  truncated: boolean
}

export type WorkspaceReplacementEdit = {
  start: number
  end: number
  expectedText: string
  replacement: string
}

export type WorkspaceReplacementFile = {
  filePath: string
  expectedFingerprint: string
  edits: WorkspaceReplacementEdit[]
}

export type WorkspaceReplacementRequest = {
  workspaceRoot: string
  files: WorkspaceReplacementFile[]
}

export type WorkspaceReplacementOutcome = {
  filePath: string
  status: 'applied' | 'failed'
  replacements: number
  message?: string
  fingerprint?: string
}

export type WorkspaceReplacementResponse = {
  workspaceRoot: string
  outcomes: WorkspaceReplacementOutcome[]
}

export type WorkspaceFileEntry = {
  path: string
  relativePath: string
  name: string
}

export type WorkspaceFileList = {
  workspaceRoot: string
  files: WorkspaceFileEntry[]
  truncated: boolean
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

export type AgentModelOption = {
  id: string
  displayName: string
  description: string
}

export type CodexModelOption = AgentModelOption

export type AgentMode = 'ask' | 'plan' | 'agent'

export type LearningRequest = {
  runId: string
  request: string
  mode?: AgentMode
  activePath?: string | null
  openPaths?: string[]
  imagePaths?: string[]
}

export type ConceptLesson = {
  conceptId: string
  name: string
  whyItMatters: string
  mentalModel: string
  commonMistake: string
}

export type QuizQuestion = {
  id: string
  conceptId: string
  prompt: string
  options: string[]
  difficulty: 'easy' | 'medium' | 'hard'
  format: 'multiple_choice'
}

export type LearningSession = {
  id: string
  runId: string
  mode: 'agent'
  request: string
  concepts: ConceptLesson[]
  lessonSummary: string
  quiz: QuizQuestion[]
  passingScore: number
}

export type AgentGuidanceSession = {
  id: string
  runId: string
  mode: 'ask' | 'plan'
  request: string
  summary: string
  sections: Array<{ title: string; content: string }>
  nextSteps: string[]
}

export type AgentRunResult = LearningSession | AgentGuidanceSession

export type TutorHistoryEntry =
  | {
      id: string
      occurredAt: string
      mode: 'agent'
      request: string
      lessonSummary: string
      concepts: ConceptLesson[]
    }
  | {
      id: string
      occurredAt: string
      mode: 'ask' | 'plan'
      request: string
      summary: string
      sections: Array<{ title: string; content: string }>
      nextSteps: string[]
    }

export type TutorHistory = {
  workspaceRoot: string
  entries: TutorHistoryEntry[]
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
  generatedCodeConfidence?: number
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
  score?: number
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
  /** Set by the area-based gate; absent on records written before areas existed. */
  area?: string
  mastery: number
  attempts: number
  correct: number
  updatedAt: string
  nextReviewAt?: string | null
  reviewIntervalDays?: number
  misconceptions?: string[]
  evidenceQuizIds: string[]
}

export type ConceptDomain =
  | 'javascript' | 'typescript' | 'react' | 'node' | 'electron' | 'express' | 'nextjs'
  | 'sql' | 'nosql' | 'authentication' | 'algorithms' | 'data-structures' | 'networking'
  | 'concurrency' | 'testing' | 'git' | 'docker' | 'system-design' | 'electron-apis'
  | 'ipc' | 'filesystems' | 'security' | 'memory-management' | 'custom'

export type ConceptDepth = 'foundation' | 'intermediate' | 'advanced'
export type MasteryStatus = 'unassessed' | 'learning' | 'weak' | 'developing' | 'proficient' | 'strong' | 'review_due'

export type ConceptDefinition = {
  id: string
  name: string
  description: string
  domain: ConceptDomain
  depth: ConceptDepth
  prerequisiteIds: string[]
  requiredMastery: number
  aliases: string[]
  active: boolean
  deprecated: boolean
  version: number
}

export type ConceptMasterySummary = {
  conceptId: string
  mastery: number
  confidence: number
  status: MasteryStatus
}

export type MasteryEvidenceSource =
  | 'prerequisite_quiz' | 'change_understanding' | 'review' | 'challenge'
  | 'assignment' | 'classroom_assessment' | 'teacher_assessment' | 'test_out' | 'legacy_import'

export type MasteryEvidenceFormat = UnderstandingQuestionType | 'challenge' | 'teacher_review' | 'legacy_summary'

export type MasteryEvidence = {
  id: string
  dedupeKey: string
  conceptId: string
  source: MasteryEvidenceSource
  assessmentId: string
  sessionId?: string
  questionId: string
  independenceGroup: string
  attempt: number
  score: number
  difficulty: 'easy' | 'medium' | 'hard'
  format: MasteryEvidenceFormat
  occurredAt: string
  criticalMisconception?: boolean
  misconceptionSummary?: string
  correctiveExplanation?: string
  assignmentId?: string
  classroomId?: string
}

export type MasteryScorePoint = { at: string; mastery: number; confidence: number; evidenceId: string }

export type ConceptMastery = ConceptMasterySummary & {
  correctEvidence: number
  incorrectEvidence: number
  firstAssessedAt: string | null
  lastAssessedAt: string | null
  lastCorrectAt: string | null
  lastIncorrectAt: string | null
  consecutiveSuccesses: number
  consecutiveFailures: number
  difficultyDistribution: Record<'easy' | 'medium' | 'hard', number>
  evidenceSources: MasteryEvidenceSource[]
  evidenceIds: string[]
  scoreHistory: MasteryScorePoint[]
  canonicalVersion: number
  reasons: string[]
}

export type MasteryProfile = {
  evidence: Record<string, MasteryEvidence>
  concepts: Record<string, ConceptMastery>
  dedupeKeys: Record<string, string>
}

export type ReviewState = {
  conceptId: string
  nextReviewAt: string
  intervalDays: number
  ease: number
  stability: number
  lapseCount: number
  lastOutcome: 'passed' | 'partial' | 'failed'
  lastReviewedAt: string
}

export type MisconceptionRecord = {
  id: string
  conceptId: string
  summary: string
  correctiveExplanation: string
  source: MasteryEvidenceSource
  status: 'active' | 'remediated' | 'resolved'
  critical: boolean
  recurrenceCount: number
  firstSeenAt: string
  lastSeenAt: string
  lastEvidenceGroup: string
  evidenceIds: string[]
  remediationCompletedAt?: string
  resolvedAt?: string
  resolvingEvidenceId?: string
}

export type ExplicitLearningPreferences = {
  teachingStyle: 'balanced' | 'visual' | 'socratic' | 'example-driven'
  lessonVerbosity: 'concise' | 'standard' | 'detailed'
  exampleStyle: 'practical' | 'minimal' | 'analogy' | 'mixed'
  quizDifficulty: 'adaptive' | 'gentle' | 'challenging'
  reviewTolerance: 'low' | 'balanced' | 'high'
  inferenceEnabled: boolean
}

export type InferredLearningPreferences = {
  preferredFormats: MasteryEvidenceFormat[]
  weakConceptIds: string[]
  strongConceptIds: string[]
  recurringMisconceptions: string[]
  observations: number
  updatedAt: string | null
}

export type PersonalizationState = { explicit: ExplicitLearningPreferences; inferred: InferredLearningPreferences }

export type LearningGoal = {
  id: string
  title: string
  type: 'mastery' | 'reviews' | 'streak' | 'xp'
  target: number
  progress: number
  status: 'active' | 'completed' | 'archived'
  conceptId?: string
  domain?: ConceptDomain
  createdAt: string
  updatedAt: string
  completedAt?: string
}

export type LearningAward = {
  id: string
  ruleId: string
  kind: 'xp' | 'achievement' | 'badge' | 'milestone'
  xp: number
  reason: string
  earnedAt: string
  evidenceId?: string
  conceptId?: string
  ruleVersion: number
}

export type GamificationState = {
  totalXp: number
  level: number
  dailyStreak: number
  weeklyStreak: number
  activeDates: string[]
  awards: Record<string, LearningAward>
  processedEventIds: Record<string, true>
}

export type MasteryConceptView = {
  conceptId: string
  name: string
  description: string
  domain: ConceptDomain
  depth: ConceptDepth
  mastery: number
  confidence: number
  status: MasteryStatus
  lastAssessedAt: string | null
  nextReviewAt: string | null
}

export type MasteryOverviewView = {
  overallMastery: number | null
  overallConfidence: number
  assessedConcepts: number
  unassessedConcepts: number
  reviewDueConcepts: number
  statusCounts: Record<MasteryStatus, number>
  strongConcepts: MasteryConceptView[]
  weakConcepts: MasteryConceptView[]
  reviewDue: MasteryConceptView[]
  recentImprovements: Array<{ conceptId: string; name: string; delta: number; at: string }>
  recentRegressions: Array<{ conceptId: string; name: string; delta: number; at: string }>
  estimatedGrowth: { pointsPer30Days: number; evidenceWindowDays: number } | null
  gamification: Pick<GamificationState, 'totalXp' | 'level' | 'dailyStreak' | 'weeklyStreak'>
}

export type DomainMasteryView = {
  domain: Exclude<ConceptDomain, 'custom'>
  mastery: number | null
  confidence: number
  assessedConcepts: number
  totalConcepts: number
  weakConcepts: number
  strongConcepts: number
  reviewDueConcepts: number
}

export type MasteryEvidenceView = {
  id: string
  conceptId: string
  source: MasteryEvidenceSource
  score: number
  difficulty: 'easy' | 'medium' | 'hard'
  format: MasteryEvidenceFormat
  occurredAt: string
  assessmentId: string
  attempt: number
  assignmentId?: string
  classroomId?: string
}

export type MasteryEvidencePage = { page: number; pageSize: number; total: number; items: MasteryEvidenceView[] }

export type ReviewQueueItem = {
  concept: MasteryConceptView
  review: ReviewState
  overdueDays: number
  forgottenRisk: number
}

export type ConceptDetailView = {
  concept: MasteryConceptView
  reasons: string[]
  prerequisites: MasteryConceptView[]
  dependents: MasteryConceptView[]
  blockingPrerequisiteIds: string[]
  diagnosticPrerequisiteIds: string[]
  evidence: MasteryEvidenceView[]
  scoreHistory: MasteryScorePoint[]
  misconceptions: MisconceptionRecord[]
  review: ReviewState | null
  recommendedAction: 'learn-prerequisites' | 'take-diagnostic' | 'start-review' | 'keep-practicing' | 'continue'
}

export type ReviewQuestion = { id: string; prompt: string; options: string[]; difficulty: 'easy' | 'medium' | 'hard' }
export type ReviewSession = { id: string; conceptId: string; title: string; questions: ReviewQuestion[]; createdAt: string }
export type ReviewSubmission = { sessionId: string; answers: Record<string, number> }
export type ReviewResult = { sessionId: string; score: number; passed: boolean; feedback: Array<{ questionId: string; correct: boolean; explanation: string }> }

export type LearningGoalInput = Pick<LearningGoal, 'id' | 'title' | 'type' | 'target'> & Partial<Pick<LearningGoal, 'conceptId' | 'domain'>>
export type MasterySyncStatus = { state: 'local-only' | 'offline' | 'syncing' | 'synced' | 'error'; pending: number; lastSyncedAt: string | null; error?: string }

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
  filePath: string | null
  destination: 'cloud' | 'file'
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
  passwordResetRequired?: boolean
  offline?: boolean
}

export type CloudAuthUpdate = {
  auth: CloudAuthState | null
  error: string | null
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
  dueAt: string | null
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

export type ClassroomUpdateRequest = ClassroomCreateRequest & {
  classroomId: string
}

export type ClassroomPublishRequest = {
  classroomId: string
  workspaceRoot: string
  dueAt: string | null
}

export type ClassroomAssignmentContext = {
  classroomId: string
  classroomName: string
  assignmentId: string | null
  assignmentTitle: string
  role: 'teacher' | 'student'
}

export type ClassroomOpenAssignmentResult = AssignmentImportResult & { context: ClassroomAssignmentContext }

export type ClassroomAssignmentStudentProgress = {
  assignmentId: string
  studentId: string
  status: 'not-started' | 'in-progress' | 'submitted'
  completedTasks: number
  totalTasks: number
  startedAt: string | null
  updatedAt: string | null
  submittedAt: string | null
  submissionAvailable: boolean
  aiUsage: {
    requestCount: number
    averageRequestCharacters: number
    quizAttemptCount: number
    quizQuestionCount: number
    averageQuizScore: number | null
    requestScopes: { micro: number; small: number; medium: number; large: number }
    totalTokens: number
    reportedCredits: number | null
    lastActivityAt: string | null
  }
}

export type ClassroomAssignmentProgressSnapshot = {
  classroomId: string
  entries: ClassroomAssignmentStudentProgress[]
}

/**
 * A synced classroom check counts as passed at or above this score. Local evidence stores a score per
 * question, not the gate's own passing mark, so the classroom write path applies this bar and the portal
 * labels it rather than implying the student's gate said "passed".
 */
export const CLASSROOM_PASS_SCORE = 80

/**
 * Teacher-facing mastery, written by the student's device from its own learner model: `conceptId` is a
 * catalog concept id and `mastery` is that model's projection — the same number the student sees. The
 * understanding gate's separate per-area score is a local gating heuristic and never reaches this table.
 * `attempts`/`correct` are answered questions, retries included, so `correct / attempts` is plain accuracy.
 */
export type ClassroomMasteryConcept = {
  studentId: string
  conceptId: string
  conceptName: string
  mastery: number
  attempts: number
  correct: number
  updatedAt: string
}

export type ClassroomMasteryEvent = {
  studentId: string
  assignmentId: string | null
  quizId: string
  attempt: number
  score: number
  passed: boolean
  title: string
  completedAt: string
}

export type ClassroomMasterySnapshot = {
  classroomId: string
  concepts: ClassroomMasteryConcept[]
  events: ClassroomMasteryEvent[]
  pendingSyncCount: number
}

export type ClassroomAiAnalyticsStudent = {
  studentId: string
  requestCount: number
  totalRequestCharacters: number
  averageRequestCharacters: number
  quizAttemptCount: number
  quizQuestionCount: number
  averageQuizScore: number | null
  requestScopes: { micro: number; small: number; medium: number; large: number }
  inputTokens: number
  cachedInputTokens: number
  outputTokens: number
  reasoningOutputTokens: number
  totalTokens: number
  reportedCredits: number | null
  lastActivityAt: string | null
}

export type ClassroomAiAnalyticsSnapshot = {
  classroomId: string
  students: ClassroomAiAnalyticsStudent[]
  pendingSyncCount: number
}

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
  setWorkspacePurpose: (purpose: WorkspacePurpose) => Promise<void>
  openWorkspace: (purpose?: WorkspacePurpose) => Promise<WorkspaceSnapshot | null>
  closeWorkspace: () => Promise<void>
  cloneRepository: (remoteUrl: string) => Promise<WorkspaceSnapshot | null>
  restoreWorkspace: () => Promise<WorkspaceSnapshot | null>
  refreshWorkspace: () => Promise<WorkspaceSnapshot>
  readFile: (filePath: string) => Promise<OpenFile>
  writeFile: (request: WriteFileRequest) => Promise<WrittenFile>
  createEntry: (parentPath: string, name: string, type: 'file' | 'directory') => Promise<WorkspaceMutation>
  renameEntry: (entryPath: string, name: string) => Promise<WorkspaceMutation>
  deleteEntry: (entryPath: string) => Promise<WorkspaceMutation | null>
  searchWorkspace: (options: SearchOptions) => Promise<WorkspaceSearchResponse>
  replaceWorkspace: (request: WorkspaceReplacementRequest) => Promise<WorkspaceReplacementResponse>
  listWorkspaceFiles: () => Promise<WorkspaceFileList>
  copyWorkspacePath: (filePath: string, kind: 'absolute' | 'relative') => Promise<void>
  watchWorkspaceFiles: (filePaths: string[]) => Promise<void>
  onWorkspaceFileChanged: (callback: (change: WorkspaceFileChange) => void) => () => void
  loadEditorRecovery: (workspaceRoot: string) => Promise<EditorRecoveryState | null>
  saveEditorRecovery: (state: EditorRecoveryState) => Promise<void>
  onBeforeAppClose: (callback: () => void) => () => void
  finishAppClose: (proceed: boolean) => void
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
  listCodexModels: () => Promise<CodexModelOption[]>
  listAgentModels: () => Promise<AgentModelOption[]>
  getTutorHistory: (workspaceRoot: string) => Promise<TutorHistory>
  pathForFile: (file: File) => string
  startLearning: (request: LearningRequest) => Promise<AgentRunResult>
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
  getMasteryOverview: () => Promise<MasteryOverviewView>
  getMasteryDomains: () => Promise<DomainMasteryView[]>
  getMasteryConcept: (conceptId: string) => Promise<ConceptDetailView>
  getMasteryEvidence: (request: { conceptId?: string; page: number; pageSize: number }) => Promise<MasteryEvidencePage>
  getMasteryMisconceptions: (status?: MisconceptionRecord['status']) => Promise<MisconceptionRecord[]>
  getMasteryReviews: () => Promise<ReviewQueueItem[]>
  startMasteryReview: (conceptId: string) => Promise<ReviewSession>
  submitMasteryReview: (submission: ReviewSubmission) => Promise<ReviewResult>
  getLearningPersonalization: () => Promise<PersonalizationState>
  saveLearningPersonalization: (update: Partial<ExplicitLearningPreferences>) => Promise<PersonalizationState>
  resetLearningPersonalization: () => Promise<PersonalizationState>
  getLearningGoals: () => Promise<LearningGoal[]>
  createLearningGoal: (input: LearningGoalInput) => Promise<LearningGoal>
  updateLearningGoal: (id: string, update: Partial<Pick<LearningGoal, 'title' | 'target' | 'status'>>) => Promise<LearningGoal>
  deleteLearningGoal: (id: string) => Promise<void>
  getLearningGamification: () => Promise<GamificationState>
  getMasterySyncStatus: () => Promise<MasterySyncStatus>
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
  onCloudAuthChanged: (callback: (update: CloudAuthUpdate) => void) => () => void
  getPendingClassroomInvite: () => Promise<string | null>
  onClassroomInvite: (callback: (inviteLink: string) => void) => () => void
  signUp: (credentials: CloudAuthCredentials) => Promise<CloudAuthState>
  signIn: (credentials: CloudAuthCredentials) => Promise<CloudAuthState>
  requestPasswordReset: (email: string) => Promise<void>
  submitAuthLink: (link: string) => Promise<void>
  updatePassword: (password: string) => Promise<CloudAuthState>
  signInWithGoogle: () => Promise<void>
  signOut: () => Promise<void>
  resetPassword: (email: string) => Promise<void>
  resendConfirmation: (email: string) => Promise<void>
  setCloudOffline: (enabled: boolean) => Promise<CloudAuthState>
  listClassrooms: () => Promise<Classroom[]>
  createClassroom: (request: ClassroomCreateRequest) => Promise<Classroom[]>
  updateClassroom: (request: ClassroomUpdateRequest) => Promise<Classroom[]>
  joinClassroom: (invite: string) => Promise<Classroom[]>
  rotateClassroomInvite: (classroomId: string) => Promise<Classroom[]>
  addClassroomStudent: (classroomId: string, email: string) => Promise<Classroom[]>
  removeClassroomStudent: (classroomId: string, userId: string) => Promise<Classroom[]>
  leaveClassroom: (classroomId: string) => Promise<Classroom[]>
  beginClassroomAssignmentAuthoring: (classroomId: string) => Promise<ClassroomAssignmentContext>
  listClassroomMastery: (classroomId: string) => Promise<ClassroomMasterySnapshot>
  listClassroomAiAnalytics: (classroomId: string) => Promise<ClassroomAiAnalyticsSnapshot>
  listClassroomAssignmentProgress: (classroomId: string) => Promise<ClassroomAssignmentProgressSnapshot>
  openClassroomAssignmentSubmission: (assignmentId: string, studentId: string) => Promise<AssignmentSubmission>
  copyClassroomInvite: (inviteLink: string) => Promise<void>
  publishAssignment: (request: ClassroomPublishRequest) => Promise<Classroom[]>
  openClassroomAssignment: (assignmentId: string) => Promise<ClassroomOpenAssignmentResult | null>
}
