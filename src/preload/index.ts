import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import {
  IPC_CHANNELS,
  type AgentActivityEvent,
  type AgentStreamDelta,
  type CloudAuthUpdate,
  type DesktopApi,
  type TerminalData,
  type TerminalExit,
  type WorkspaceFileChange
} from '../shared/contracts'

const desktopApi: DesktopApi = {
  platform: process.platform,
  setWorkspacePurpose: (purpose) => ipcRenderer.invoke(IPC_CHANNELS.workspaceSetPurpose, purpose),
  openWorkspace: (purpose) => ipcRenderer.invoke(IPC_CHANNELS.openWorkspace, purpose),
  closeWorkspace: () => ipcRenderer.invoke(IPC_CHANNELS.closeWorkspace),
  cloneRepository: (remoteUrl) => ipcRenderer.invoke(IPC_CHANNELS.cloneRepository, remoteUrl),
  restoreWorkspace: () => ipcRenderer.invoke(IPC_CHANNELS.restoreWorkspace),
  refreshWorkspace: () => ipcRenderer.invoke(IPC_CHANNELS.refreshWorkspace),
  readFile: (filePath) => ipcRenderer.invoke(IPC_CHANNELS.readFile, filePath),
  writeFile: (request) => ipcRenderer.invoke(IPC_CHANNELS.writeFile, request),
  createEntry: (parentPath, name, type) => ipcRenderer.invoke(IPC_CHANNELS.createEntry, parentPath, name, type),
  renameEntry: (entryPath, name) => ipcRenderer.invoke(IPC_CHANNELS.renameEntry, entryPath, name),
  deleteEntry: (entryPath) => ipcRenderer.invoke(IPC_CHANNELS.deleteEntry, entryPath),
  searchWorkspace: (options) => ipcRenderer.invoke(IPC_CHANNELS.searchWorkspace, options),
  replaceWorkspace: (request) => ipcRenderer.invoke(IPC_CHANNELS.replaceWorkspace, request),
  listWorkspaceFiles: () => ipcRenderer.invoke(IPC_CHANNELS.listWorkspaceFiles),
  copyWorkspacePath: (filePath, kind) => ipcRenderer.invoke(IPC_CHANNELS.copyWorkspacePath, filePath, kind),
  watchWorkspaceFiles: (filePaths) => ipcRenderer.invoke(IPC_CHANNELS.watchWorkspaceFiles, filePaths),
  onWorkspaceFileChanged: (callback) => {
    const listener = (_event: IpcRendererEvent, change: WorkspaceFileChange) => callback(change)
    ipcRenderer.on(IPC_CHANNELS.workspaceFileChanged, listener)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.workspaceFileChanged, listener)
  },
  loadEditorRecovery: (workspaceRoot) => ipcRenderer.invoke(IPC_CHANNELS.editorRecoveryLoad, workspaceRoot),
  saveEditorRecovery: (state) => ipcRenderer.invoke(IPC_CHANNELS.editorRecoverySave, state),
  onBeforeAppClose: (callback) => {
    const listener = () => callback()
    ipcRenderer.on(IPC_CHANNELS.appBeforeClose, listener)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.appBeforeClose, listener)
  },
  finishAppClose: (proceed) => ipcRenderer.send(IPC_CHANNELS.appCloseReady, proceed),
  getRecentWorkspaces: () => ipcRenderer.invoke(IPC_CHANNELS.workspaceRecents),
  openWorkspacePath: (workspacePath) => ipcRenderer.invoke(IPC_CHANNELS.workspaceOpenPath, workspacePath),
  getGitStatus: () => ipcRenderer.invoke(IPC_CHANNELS.gitStatus),
  trustGitRepository: (repositoryRoot) => ipcRenderer.invoke(IPC_CHANNELS.gitTrustRepository, repositoryRoot),
  stageGitFiles: (request) => ipcRenderer.invoke(IPC_CHANNELS.gitStage, request),
  unstageGitFiles: (request) => ipcRenderer.invoke(IPC_CHANNELS.gitUnstage, request),
  discardGitFiles: (request) => ipcRenderer.invoke(IPC_CHANNELS.gitDiscard, request),
  getGitDiff: (request) => ipcRenderer.invoke(IPC_CHANNELS.gitDiff, request),
  startTerminal: (request) => ipcRenderer.invoke(IPC_CHANNELS.terminalStart, request),
  writeTerminal: (sessionId, data) => ipcRenderer.send(IPC_CHANNELS.terminalWrite, { sessionId, data }),
  resizeTerminal: (sessionId, columns, rows) => ipcRenderer.send(IPC_CHANNELS.terminalResize, { sessionId, columns, rows }),
  stopTerminal: (sessionId) => ipcRenderer.send(IPC_CHANNELS.terminalStop, sessionId),
  copyTerminalText: (text) => ipcRenderer.invoke(IPC_CHANNELS.terminalCopy, text),
  readTerminalClipboard: () => ipcRenderer.invoke(IPC_CHANNELS.terminalReadClipboard),
  onTerminalData: (callback) => {
    const listener = (_event: IpcRendererEvent, data: TerminalData) => callback(data)
    ipcRenderer.on(IPC_CHANNELS.terminalData, listener)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.terminalData, listener)
  },
  onTerminalExit: (callback) => {
    const listener = (_event: IpcRendererEvent, exit: TerminalExit) => callback(exit)
    ipcRenderer.on(IPC_CHANNELS.terminalExit, listener)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.terminalExit, listener)
  },
  getAgentConfig: () => ipcRenderer.invoke(IPC_CHANNELS.agentGetConfig),
  saveAgentConfig: (config) => ipcRenderer.invoke(IPC_CHANNELS.agentSaveConfig, config),
  setAgentPassingScore: (score) => ipcRenderer.invoke(IPC_CHANNELS.agentSetPassingScore, score),
  getCodexAccount: () => ipcRenderer.invoke(IPC_CHANNELS.agentGetCodexAccount),
  connectCodexAccount: () => ipcRenderer.invoke(IPC_CHANNELS.agentConnectCodexAccount),
  listCodexModels: () => ipcRenderer.invoke(IPC_CHANNELS.agentListCodexModels),
  listAgentModels: () => ipcRenderer.invoke(IPC_CHANNELS.agentListModels),
  getTutorHistory: (workspaceRoot) => ipcRenderer.invoke(IPC_CHANNELS.agentGetTutorHistory, workspaceRoot),
  pathForFile: (file) => webUtils.getPathForFile(file),
  startLearning: (request) => ipcRenderer.invoke(IPC_CHANNELS.agentStartLearning, request),
  submitQuiz: (submission) => ipcRenderer.invoke(IPC_CHANNELS.agentSubmitQuiz, submission),
  generateProposal: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.agentGenerateProposal, sessionId),
  applyProposal: (request) => ipcRenderer.invoke(IPC_CHANNELS.agentApplyProposal, request),
  prepareProposalQuiz: (proposalId) => ipcRenderer.invoke(IPC_CHANNELS.agentPrepareProposalQuiz, proposalId),
  rejectProposal: (proposalId) => ipcRenderer.invoke(IPC_CHANNELS.agentRejectProposal, proposalId),
  getUnderstandingSettings: () => ipcRenderer.invoke(IPC_CHANNELS.understandingGetSettings),
  saveUnderstandingSettings: (settings) => ipcRenderer.invoke(IPC_CHANNELS.understandingSaveSettings, settings),
  getUnderstandingHistory: () => ipcRenderer.invoke(IPC_CHANNELS.understandingGetHistory),
  getUnderstandingGate: (changeId, fingerprint) => ipcRenderer.invoke(IPC_CHANNELS.understandingGetGate, changeId, fingerprint),
  saveUnderstandingAnswers: (quizId, answers) => ipcRenderer.invoke(IPC_CHANNELS.understandingSaveAnswers, quizId, answers),
  submitUnderstanding: (submission) => ipcRenderer.invoke(IPC_CHANNELS.understandingSubmit, submission),
  bypassUnderstanding: (quizId, reason) => ipcRenderer.invoke(IPC_CHANNELS.understandingBypass, quizId, reason),
  getMasteryOverview: () => ipcRenderer.invoke(IPC_CHANNELS.masteryOverview),
  getMasteryDomains: () => ipcRenderer.invoke(IPC_CHANNELS.masteryDomains),
  getMasteryConcept: (conceptId) => ipcRenderer.invoke(IPC_CHANNELS.masteryConcept, conceptId),
  getMasteryEvidence: (request) => ipcRenderer.invoke(IPC_CHANNELS.masteryEvidence, request),
  getMasteryMisconceptions: (status) => ipcRenderer.invoke(IPC_CHANNELS.masteryMisconceptions, status),
  getMasteryReviews: () => ipcRenderer.invoke(IPC_CHANNELS.masteryReviews),
  startMasteryReview: (conceptId) => ipcRenderer.invoke(IPC_CHANNELS.masteryStartReview, conceptId),
  submitMasteryReview: (submission) => ipcRenderer.invoke(IPC_CHANNELS.masterySubmitReview, submission),
  getLearningPersonalization: () => ipcRenderer.invoke(IPC_CHANNELS.masteryGetPersonalization),
  saveLearningPersonalization: (update) => ipcRenderer.invoke(IPC_CHANNELS.masterySavePersonalization, update),
  resetLearningPersonalization: () => ipcRenderer.invoke(IPC_CHANNELS.masteryResetPersonalization),
  getLearningGoals: () => ipcRenderer.invoke(IPC_CHANNELS.masteryGetGoals),
  createLearningGoal: (input) => ipcRenderer.invoke(IPC_CHANNELS.masteryCreateGoal, input),
  updateLearningGoal: (id, update) => ipcRenderer.invoke(IPC_CHANNELS.masteryUpdateGoal, { id, update }),
  deleteLearningGoal: (id) => ipcRenderer.invoke(IPC_CHANNELS.masteryDeleteGoal, id),
  getLearningGamification: () => ipcRenderer.invoke(IPC_CHANNELS.masteryGamification),
  getMasterySyncStatus: () => ipcRenderer.invoke(IPC_CHANNELS.masterySyncStatus),
  analyzeStagedChange: (repositoryRoot, forceNew) => ipcRenderer.invoke(IPC_CHANNELS.gitAnalyzeStaged, repositoryRoot, forceNew),
  commitStagedChange: (request) => ipcRenderer.invoke(IPC_CHANNELS.gitCommitStaged, request),
  onAgentActivity: (callback) => {
    const listener = (_event: IpcRendererEvent, activity: AgentActivityEvent) => callback(activity)
    ipcRenderer.on(IPC_CHANNELS.agentActivity, listener)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.agentActivity, listener)
  },
  onAgentStreamDelta: (callback) => {
    const listener = (_event: IpcRendererEvent, delta: AgentStreamDelta) => callback(delta)
    ipcRenderer.on(IPC_CHANNELS.agentStreamDelta, listener)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.agentStreamDelta, listener)
  },
  cancelAgent: (runId) => ipcRenderer.send(IPC_CHANNELS.agentCancel, runId),
  getAssignment: (workspaceRoot) => ipcRenderer.invoke(IPC_CHANNELS.assignmentGet, workspaceRoot),
  saveAssignment: (request) => ipcRenderer.invoke(IPC_CHANNELS.assignmentSave, request),
  revealAssignment: () => ipcRenderer.invoke(IPC_CHANNELS.assignmentReveal),
  exportAssignment: () => ipcRenderer.invoke(IPC_CHANNELS.assignmentExport),
  importAssignment: () => ipcRenderer.invoke(IPC_CHANNELS.assignmentImport),
  startAssignment: (request) => ipcRenderer.invoke(IPC_CHANNELS.assignmentStart, request),
  updateAssignmentTask: (request) => ipcRenderer.invoke(IPC_CHANNELS.assignmentUpdateTask, request),
  submitAssignment: (request) => ipcRenderer.invoke(IPC_CHANNELS.assignmentSubmit, request),
  openAssignmentSubmission: (workspaceRoot) => ipcRenderer.invoke(IPC_CHANNELS.assignmentOpenSubmission, workspaceRoot),
  getCloudAuth: () => ipcRenderer.invoke(IPC_CHANNELS.cloudGetAuth),
  onCloudAuthChanged: (callback) => {
    const listener = (_event: IpcRendererEvent, update: CloudAuthUpdate) => callback(update)
    ipcRenderer.on(IPC_CHANNELS.cloudAuthChanged, listener)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.cloudAuthChanged, listener)
  },
  getPendingClassroomInvite: () => ipcRenderer.invoke(IPC_CHANNELS.cloudGetPendingInvite),
  onClassroomInvite: (callback) => {
    const listener = (_event: IpcRendererEvent, inviteLink: string) => {
      callback(inviteLink)
      void ipcRenderer.invoke(IPC_CHANNELS.cloudGetPendingInvite).catch(() => undefined)
    }
    ipcRenderer.on(IPC_CHANNELS.cloudInviteReceived, listener)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.cloudInviteReceived, listener)
  },
  signUp: (credentials) => ipcRenderer.invoke(IPC_CHANNELS.cloudSignUp, credentials),
  signIn: (credentials) => ipcRenderer.invoke(IPC_CHANNELS.cloudSignIn, credentials),
  requestPasswordReset: (email) => ipcRenderer.invoke(IPC_CHANNELS.cloudRequestPasswordReset, email),
  submitAuthLink: (link) => ipcRenderer.invoke(IPC_CHANNELS.cloudSubmitAuthLink, link),
  updatePassword: (password) => ipcRenderer.invoke(IPC_CHANNELS.cloudUpdatePassword, password),
  signInWithGoogle: () => ipcRenderer.invoke(IPC_CHANNELS.cloudSignInWithGoogle),
  signOut: () => ipcRenderer.invoke(IPC_CHANNELS.cloudSignOut),
  resetPassword: (email) => ipcRenderer.invoke(IPC_CHANNELS.cloudResetPassword, email),
  resendConfirmation: (email) => ipcRenderer.invoke(IPC_CHANNELS.cloudResendConfirmation, email),
  setCloudOffline: (enabled) => ipcRenderer.invoke(IPC_CHANNELS.cloudSetOffline, enabled),
  listClassrooms: () => ipcRenderer.invoke(IPC_CHANNELS.cloudListClassrooms),
  createClassroom: (request) => ipcRenderer.invoke(IPC_CHANNELS.cloudCreateClassroom, request),
  updateClassroom: (request) => ipcRenderer.invoke(IPC_CHANNELS.cloudUpdateClassroom, request),
  joinClassroom: (invite) => ipcRenderer.invoke(IPC_CHANNELS.cloudJoinClassroom, invite),
  rotateClassroomInvite: (classroomId) => ipcRenderer.invoke(IPC_CHANNELS.cloudRotateInvite, classroomId),
  addClassroomStudent: (classroomId, email) => ipcRenderer.invoke(IPC_CHANNELS.cloudAddStudent, classroomId, email),
  removeClassroomStudent: (classroomId, userId) => ipcRenderer.invoke(IPC_CHANNELS.cloudRemoveStudent, classroomId, userId),
  leaveClassroom: (classroomId) => ipcRenderer.invoke(IPC_CHANNELS.cloudLeaveClassroom, classroomId),
  beginClassroomAssignmentAuthoring: (classroomId) => ipcRenderer.invoke(IPC_CHANNELS.cloudBeginAssignmentAuthoring, classroomId),
  listClassroomMastery: (classroomId) => ipcRenderer.invoke(IPC_CHANNELS.cloudListClassroomMastery, classroomId),
  listClassroomAiAnalytics: (classroomId) => ipcRenderer.invoke(IPC_CHANNELS.cloudListClassroomAiAnalytics, classroomId),
  listClassroomAssignmentProgress: (classroomId) => ipcRenderer.invoke(IPC_CHANNELS.cloudListAssignmentProgress, classroomId),
  openClassroomAssignmentSubmission: (assignmentId, studentId) => ipcRenderer.invoke(IPC_CHANNELS.cloudOpenAssignmentSubmission, assignmentId, studentId),
  copyClassroomInvite: (inviteLink) => ipcRenderer.invoke(IPC_CHANNELS.cloudCopyInvite, inviteLink),
  publishAssignment: (request) => ipcRenderer.invoke(IPC_CHANNELS.cloudPublishAssignment, request),
  openClassroomAssignment: (assignmentId) => ipcRenderer.invoke(IPC_CHANNELS.cloudOpenAssignment, assignmentId)
}

contextBridge.exposeInMainWorld('desktop', desktopApi)
