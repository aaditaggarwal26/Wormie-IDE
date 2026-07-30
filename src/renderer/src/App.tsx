import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useMutation } from '@tanstack/react-query'
import { AnimatePresence } from 'framer-motion'
import { ArrowLeft, Code2, CloudOff, Search, Settings2 } from 'lucide-react'
import { ActivityRail } from '@/components/ActivityRail'
import { AuthScreen } from '@/components/AuthScreen'
import { AssignmentPanel } from '@/components/AssignmentPanel'
import { AssignmentStudio } from '@/components/AssignmentStudio'
import { BottomPanel } from '@/components/BottomPanel'
import { BrandLogo } from '@/components/BrandLogo'
import { ClassroomPortal } from '@/components/ClassroomPortal'
import { CommandPalette, type PaletteCommand } from '@/components/CommandPalette'
import { EditorPane } from '@/components/EditorPane'
import { Explorer } from '@/components/Explorer'
import { KnowledgeProfile } from '@/components/KnowledgeProfile'
import { PanelResizeHandle } from '@/components/PanelResizeHandle'
import { SearchPanel } from '@/components/SearchPanel'
import { SourceControlPanel } from '@/components/SourceControlPanel'
import { TutorPane } from '@/components/TutorPane'
import { UnderstandingSettings } from '@/components/UnderstandingSettings'
import { WormieLauncher } from '@/components/WormieLauncher'
import { isCurrentClassroomRequest } from '@/classrooms/classroomRequestGuard'
import { shouldRetainDraftWorkspace, useApplicationNavigation } from '@/navigation/applicationMode'
import { useWorkbench } from '@/store/workbench'
import type {
  AgentConfig,
  AgentProvider,
  AssignmentManifestDraft,
  AssignmentEvidencePolicy,
  AssignmentSaveRequest,
  AssignmentSubmission,
  AssignmentTask,
  AssignmentTaskProgressUpdate,
  AssignmentWorkspaceState,
  Classroom,
  ClassroomAiAnalyticsSnapshot,
  ClassroomAssignmentProgressSnapshot,
  ClassroomMasterySnapshot,
  ClassroomUpdateRequest,
  CloudAuthCredentials,
  CloudAuthState,
  CodexAccountStatus,
  FileTreeNode,
  RecentWorkspace
} from '@shared/contracts'
import './App.css'

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : 'An unexpected error occurred.'
  return message
    .replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i, '')
    .replace(/^Error:\s*/i, '')
}

function findSuggestedFile(entries: FileTreeNode[]): FileTreeNode | null {
  const textFiles: FileTreeNode[] = []
  const visit = (nodes: FileTreeNode[]) => {
    for (const node of nodes) {
      if (node.type === 'directory') visit(node.children ?? [])
      else if (/\.(md|txt|json|tsx?|jsx?|css|scss|html|ya?ml|toml|py|rs|go|java|sql)$/i.test(node.name)) textFiles.push(node)
    }
  }
  visit(entries)

  const preferredNames = ['readme.md', 'project.md', 'package.json', 'agents.md']
  return preferredNames
    .map((name) => textFiles.find((file) => file.name.toLowerCase() === name))
    .find((file) => file !== undefined) ?? textFiles[0] ?? null
}

const LANGUAGE_LABELS: Record<string, string> = {
  css: 'CSS', go: 'Go', html: 'HTML', java: 'Java', javascript: 'JavaScript', json: 'JSON',
  markdown: 'Markdown', plaintext: 'Plain text', python: 'Python', rust: 'Rust', scss: 'SCSS',
  sql: 'SQL', toml: 'TOML', typescript: 'TypeScript', yaml: 'YAML'
}

type PanelLayout = {
  left: number
  right: number
  bottom: number
}

const PANEL_LAYOUT_STORAGE_KEY = 'wormie.panel-layout.v1'
const PANEL_HANDLE_SIZE = 5
const ACTIVITY_RAIL_WIDTH = 50
const CENTER_MIN_WIDTH = 360
const EDITOR_MIN_HEIGHT = 140
const PANEL_LIMITS = {
  left: { min: 180, max: 480, initial: 238 },
  right: { min: 260, max: 600, initial: 330 },
  bottom: { min: 110, max: 520, initial: 210 }
} as const

function clampPanelSize(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function loadPanelLayout(): PanelLayout {
  const fallback = {
    left: PANEL_LIMITS.left.initial,
    right: PANEL_LIMITS.right.initial,
    bottom: PANEL_LIMITS.bottom.initial
  }
  try {
    const raw = window.localStorage.getItem(PANEL_LAYOUT_STORAGE_KEY)
    if (!raw) return fallback
    const stored = JSON.parse(raw) as Partial<Record<keyof PanelLayout, unknown>>
    const readSize = (key: keyof PanelLayout) => {
      const value = stored[key]
      const limit = PANEL_LIMITS[key]
      return typeof value === 'number' && Number.isFinite(value)
        ? clampPanelSize(value, limit.min, limit.max)
        : fallback[key]
    }
    return { left: readSize('left'), right: readSize('right'), bottom: readSize('bottom') }
  } catch {
    return fallback
  }
}

export default function App(): React.JSX.Element {
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  const [assignmentStudioOpen, setAssignmentStudioOpen] = useState(false)
  const [assignmentRecovering, setAssignmentRecovering] = useState(false)
  const [assignmentState, setAssignmentState] = useState<AssignmentWorkspaceState | null>(null)
  const [assignmentError, setAssignmentError] = useState<string | null>(null)
  const [assignmentProgressError, setAssignmentProgressError] = useState<string | null>(null)
  const [reviewedSubmission, setReviewedSubmission] = useState<AssignmentSubmission | null>(null)
  const [assignmentLoading, setAssignmentLoading] = useState(false)
  const [cloudAuth, setCloudAuth] = useState<CloudAuthState | null>(null)
  const [cloudAuthLoaded, setCloudAuthLoaded] = useState(false)
  const [cloudError, setCloudError] = useState<string | null>(null)
  const [gitError, setGitError] = useState<string | null>(null)
  const [classrooms, setClassrooms] = useState<Classroom[]>([])
  const [classroomActionVersion, setClassroomActionVersion] = useState(0)
  const [pendingClassroomInvite, setPendingClassroomInvite] = useState<string | null>(null)
  const [recents, setRecents] = useState<RecentWorkspace[]>([])
  const [panelLayout, setPanelLayout] = useState<PanelLayout>(loadPanelLayout)
  const restored = useRef(false)
  const assignmentLoadSequence = useRef(0)
  const assignmentEditorRevision = useRef<string | null>(null)
  const assignmentReturnFocus = useRef<HTMLElement | null>(null)
  const assignmentOpenLoad = useRef(false)
  const automaticallyOpenedWorkspace = useRef<string | null>(null)
  const workbenchRef = useRef<HTMLDivElement | null>(null)
  const centerStackRef = useRef<HTMLDivElement | null>(null)
  const workspace = useWorkbench((state) => state.workspace)
  const documents = useWorkbench((state) => state.documents)
  const activePath = useWorkbench((state) => state.activePath)
  const activity = useWorkbench((state) => state.activity)
  const cursorLine = useWorkbench((state) => state.cursorLine)
  const cursorColumn = useWorkbench((state) => state.cursorColumn)
  const setWorkspace = useWorkbench((state) => state.setWorkspace)
  const openDocument = useWorkbench((state) => state.openDocument)
  const markSaved = useWorkbench((state) => state.markSaved)
  const moveDocuments = useWorkbench((state) => state.moveDocuments)
  const removeDocuments = useWorkbench((state) => state.removeDocuments)
  const setActivity = useWorkbench((state) => state.setActivity)
  const setBottomView = useWorkbench((state) => state.setBottomView)
  const addOutput = useWorkbench((state) => state.addOutput)
  const clearWorkspace = useWorkbench((state) => state.clearWorkspace)

  const applicationMode = useApplicationNavigation((state) => state.mode)
  const showLauncher = useApplicationNavigation((state) => state.showLauncher)
  const leaveCurrentIde = useApplicationNavigation((state) => state.leaveIde)
  const openSandbox = useApplicationNavigation((state) => state.openSandbox)
  const openClassrooms = useApplicationNavigation((state) => state.openClassrooms)
  const beginModeTransition = useApplicationNavigation((state) => state.beginTransition)
  const openAssignmentMode = useApplicationNavigation((state) => state.openAssignment)
  const isCurrentModeTransition = useApplicationNavigation((state) => state.isCurrentTransition)
  const resetApplicationNavigation = useApplicationNavigation((state) => state.reset)

  const [classroomAssignmentProgress, setClassroomAssignmentProgress] = useState<ClassroomAssignmentProgressSnapshot | null>(null)
  const [classroomMastery, setClassroomMastery] = useState<ClassroomMasterySnapshot | null>(null)
  const [classroomAnalytics, setClassroomAnalytics] = useState<ClassroomAiAnalyticsSnapshot | null>(null)
  const [cloudSubmission, setCloudSubmission] = useState<{ assignmentId: string; studentId: string; submission: AssignmentSubmission } | null>(null)
  const classroomMasterySequence = useRef(0)
  const classroomAnalyticsSequence = useRef(0)
  const classroomProgressSequence = useRef(0)
  const cloudSubmissionSequence = useRef(0)

  useEffect(() => {
    try {
      window.localStorage.setItem(PANEL_LAYOUT_STORAGE_KEY, JSON.stringify(panelLayout))
    } catch {
      // The layout remains usable for this session when storage is unavailable.
    }
  }, [panelLayout])

  useEffect(() => {
    if (!cloudAuthLoaded || (!cloudAuth?.user && !cloudAuth?.offline)) return
    const workbench = workbenchRef.current
    const centerStack = centerStackRef.current
    if (!workbench || !centerStack) return

    const constrainLayout = () => {
      setPanelLayout((current) => {
        const availableSideWidth = Math.max(
          PANEL_LIMITS.left.min + PANEL_LIMITS.right.min,
          workbench.clientWidth - ACTIVITY_RAIL_WIDTH - (PANEL_HANDLE_SIZE * 2) - CENTER_MIN_WIDTH
        )
        let left = clampPanelSize(current.left, PANEL_LIMITS.left.min, PANEL_LIMITS.left.max)
        let right = clampPanelSize(current.right, PANEL_LIMITS.right.min, PANEL_LIMITS.right.max)
        let overflow = left + right - availableSideWidth
        if (overflow > 0) {
          const rightReduction = Math.min(overflow, right - PANEL_LIMITS.right.min)
          right -= rightReduction
          overflow -= rightReduction
          left -= Math.min(overflow, left - PANEL_LIMITS.left.min)
        }
        const bottomMax = Math.max(
          PANEL_LIMITS.bottom.min,
          Math.min(PANEL_LIMITS.bottom.max, centerStack.clientHeight - PANEL_HANDLE_SIZE - EDITOR_MIN_HEIGHT)
        )
        const bottom = clampPanelSize(current.bottom, PANEL_LIMITS.bottom.min, bottomMax)
        return left === current.left && right === current.right && bottom === current.bottom
          ? current
          : { left, right, bottom }
      })
    }

    constrainLayout()
    const observer = new ResizeObserver(constrainLayout)
    observer.observe(workbench)
    observer.observe(centerStack)
    return () => observer.disconnect()
  }, [cloudAuth?.user?.id, cloudAuth?.offline, cloudAuthLoaded])

  const resizeLeftPanel = useCallback((delta: number) => {
    setPanelLayout((current) => {
      const available = (workbenchRef.current?.clientWidth ?? window.innerWidth)
        - ACTIVITY_RAIL_WIDTH - (PANEL_HANDLE_SIZE * 2) - current.right - CENTER_MIN_WIDTH
      const max = Math.max(PANEL_LIMITS.left.min, Math.min(PANEL_LIMITS.left.max, available))
      const left = clampPanelSize(current.left + delta, PANEL_LIMITS.left.min, max)
      return left === current.left ? current : { ...current, left }
    })
  }, [])

  const resizeRightPanel = useCallback((delta: number) => {
    setPanelLayout((current) => {
      const available = (workbenchRef.current?.clientWidth ?? window.innerWidth)
        - ACTIVITY_RAIL_WIDTH - (PANEL_HANDLE_SIZE * 2) - current.left - CENTER_MIN_WIDTH
      const max = Math.max(PANEL_LIMITS.right.min, Math.min(PANEL_LIMITS.right.max, available))
      const right = clampPanelSize(current.right - delta, PANEL_LIMITS.right.min, max)
      return right === current.right ? current : { ...current, right }
    })
  }, [])

  const resizeBottomPanel = useCallback((delta: number) => {
    setPanelLayout((current) => {
      const available = (centerStackRef.current?.clientHeight ?? window.innerHeight)
        - PANEL_HANDLE_SIZE - EDITOR_MIN_HEIGHT
      const max = Math.max(PANEL_LIMITS.bottom.min, Math.min(PANEL_LIMITS.bottom.max, available))
      const bottom = clampPanelSize(current.bottom - delta, PANEL_LIMITS.bottom.min, max)
      return bottom === current.bottom ? current : { ...current, bottom }
    })
  }, [])

  const loadAssignment = useCallback(async (workspaceRoot: string) => {
    const sequence = ++assignmentLoadSequence.current
    setAssignmentLoading(true)
    try {
      const result = await window.desktop.getAssignment(workspaceRoot)
      if (sequence !== assignmentLoadSequence.current || result.workspaceRoot !== workspaceRoot || useWorkbench.getState().workspace?.rootPath !== workspaceRoot) return null
      setAssignmentState(result)
      setAssignmentError(result.error ?? null)
      setAssignmentProgressError(result.progressError ?? null)
      return result
    } catch (error) {
      if (sequence !== assignmentLoadSequence.current || useWorkbench.getState().workspace?.rootPath !== workspaceRoot) return null
      setAssignmentState(null)
      setAssignmentError(errorMessage(error))
      return null
    } finally {
      if (sequence === assignmentLoadSequence.current && useWorkbench.getState().workspace?.rootPath === workspaceRoot) setAssignmentLoading(false)
    }
  }, [])

  const workspaceMutation = useMutation({
    mutationFn: window.desktop.openWorkspace,
    onSuccess: (result) => {
      if (result) setWorkspace(result)
    },
    onError: (error) => addOutput(`Could not open workspace: ${errorMessage(error)}`)
  })

  const openRecentMutation = useMutation({
    mutationFn: window.desktop.openWorkspacePath,
    onSuccess: (result) => {
      if (result) setWorkspace(result)
    },
    onError: (error) => addOutput(`Could not open recent workspace: ${errorMessage(error)}`)
  })

  const cloneRepositoryMutation = useMutation({
    mutationFn: window.desktop.cloneRepository,
    onSuccess: (result) => {
      if (result) setWorkspace(result)
    },
    onError: (error) => addOutput(`Could not clone repository: ${errorMessage(error)}`)
  })

  const fileMutation = useMutation({
    mutationFn: ({ filePath }: { filePath: string; line?: number }) => window.desktop.readFile(filePath),
    onSuccess: (file, variables) => openDocument(file, variables.line),
    onError: (error) => addOutput(`Could not open file: ${errorMessage(error)}`)
  })

  const refreshMutation = useMutation({
    mutationFn: async (workspaceRoot: string) => {
      const result = await window.desktop.refreshWorkspace()
      return { result, workspaceRoot }
    },
    onSuccess: ({ result, workspaceRoot }) => {
      if (useWorkbench.getState().workspace?.rootPath !== workspaceRoot || result.rootPath !== workspaceRoot) return
      setWorkspace(result)
      void loadAssignment(result.rootPath)
    },
    onError: (error) => addOutput(`Could not refresh workspace: ${errorMessage(error)}`)
  })

  const createMutation = useMutation({
    mutationFn: ({ parentPath, name, type }: { parentPath: string; name: string; type: 'file' | 'directory' }) =>
      window.desktop.createEntry(parentPath, name, type),
    onSuccess: (result, variables) => {
      setWorkspace(result.workspace)
      if (variables.type === 'file') fileMutation.mutate({ filePath: result.path })
    },
    onError: (error) => addOutput(`Could not create entry: ${errorMessage(error)}`)
  })

  const renameMutation = useMutation({
    mutationFn: ({ entryPath, name }: { entryPath: string; name: string }) => window.desktop.renameEntry(entryPath, name),
    onSuccess: (result) => {
      setWorkspace(result.workspace)
      if (result.previousPath) moveDocuments(result.previousPath, result.path)
    },
    onError: (error) => addOutput(`Could not rename entry: ${errorMessage(error)}`)
  })

  const deleteMutation = useMutation({
    mutationFn: window.desktop.deleteEntry,
    onSuccess: (result) => {
      if (!result) return
      setWorkspace(result.workspace)
      removeDocuments(result.path)
    },
    onError: (error) => addOutput(`Could not delete entry: ${errorMessage(error)}`)
  })

  const searchMutation = useMutation({
    mutationFn: window.desktop.searchWorkspace,
    onError: (error) => addOutput(`Could not search workspace: ${errorMessage(error)}`)
  })

  const gitMutation = useMutation({
    mutationFn: window.desktop.getGitStatus,
    onMutate: () => setGitError(null),
    onSuccess: () => setGitError(null),
    onError: (error) => {
      const message = errorMessage(error)
      setGitError(message)
      addOutput(`Could not read Git status: ${message}`)
    }
  })

  const gitTrustMutation = useMutation({
    mutationFn: window.desktop.trustGitRepository,
    onSuccess: () => {
      setGitError(null)
      gitMutation.mutate()
    },
    onError: (error) => {
      const message = errorMessage(error)
      setGitError(message)
      addOutput(`Could not trust Git repository: ${message}`)
    }
  })

  const saveMutation = useMutation({
    mutationFn: async () => {
      const state = useWorkbench.getState()
      const activeDocument = state.documents.find((document) => document.path === state.activePath)
      if (!activeDocument) return null
      if (state.proposalReview?.files.some((file) => file.absolutePath === activeDocument.path)) {
        throw new Error('Keep or undo every AI change block before saving this file.')
      }
      const { hash } = await window.desktop.writeFile(activeDocument.path, activeDocument.content, activeDocument.hash)
      return { path: activeDocument.path, hash }
    },
    onSuccess: (saved) => {
      if (!saved) return
      markSaved(saved.path, saved.hash)
      if (saved.path === assignmentState?.manifestPath && workspace) void loadAssignment(workspace.rootPath)
    },
    onError: (error) => addOutput(`Could not save file: ${errorMessage(error)}`)
  })

  const saveAssignmentMutation = useMutation({
    mutationFn: ({ request }: { request: AssignmentSaveRequest; workspaceRoot: string }) => window.desktop.saveAssignment(request),
    onSuccess: (result, variables) => {
      if (useWorkbench.getState().workspace?.rootPath !== variables.workspaceRoot) return
      setAssignmentState(result)
      setAssignmentError(null)
      setAssignmentStudioOpen(false)
      setAssignmentRecovering(false)
      addOutput(`Saved assignment ${result.manifest?.title ?? ''}.`)
      refreshMutation.mutate(variables.workspaceRoot)
    },
    onError: (error) => setAssignmentError(errorMessage(error))
  })

  const revealAssignmentMutation = useMutation({
    mutationFn: window.desktop.revealAssignment,
    onError: (error) => addOutput(`Could not reveal assignment manifest: ${errorMessage(error)}`)
  })

  const exportAssignmentMutation = useMutation({
    mutationFn: window.desktop.exportAssignment,
    onSuccess: (result) => {
      if (result) addOutput(`Exported ${result.fileCount} starter files to ${result.filePath}.`)
    },
    onError: (error) => addOutput(`Could not export assignment package: ${errorMessage(error)}`)
  })

  const importAssignmentMutation = useMutation({
    mutationFn: window.desktop.importAssignment,
    onSuccess: (result) => {
      if (!result) return
      setWorkspace(result.workspace)
      setActivity('assignments')
      addOutput(`Imported ${result.assignmentTitle} with ${result.fileCount} starter files.`)
    },
    onError: (error) => addOutput(`Could not import assignment package: ${errorMessage(error)}`)
  })

  const startAssignmentMutation = useMutation({
    mutationFn: window.desktop.startAssignment,
    onSuccess: (progress, request) => {
      setAssignmentState((current) => current?.workspaceRoot === request.workspaceRoot && current.revision === request.assignmentRevision ? { ...current, progress } : current)
      setAssignmentProgressError(null)
    },
    onError: (error) => setAssignmentProgressError(errorMessage(error))
  })

  const updateTaskMutation = useMutation({
    mutationFn: window.desktop.updateAssignmentTask,
    onSuccess: (progress, request) => {
      setAssignmentState((current) => current?.workspaceRoot === request.workspaceRoot && current.revision === request.assignmentRevision ? { ...current, progress } : current)
      setAssignmentProgressError(null)
    },
    onError: (error) => setAssignmentProgressError(errorMessage(error))
  })

  const submitAssignmentMutation = useMutation({
    mutationFn: window.desktop.submitAssignment,
    onSuccess: (result, request) => {
      if (!result) return
      setAssignmentState((current) => current?.workspaceRoot === request.workspaceRoot ? { ...current, progress: result.submission.progress } : current)
      setAssignmentProgressError(null)
      addOutput(`Saved submission to ${result.filePath}.`)
    },
    onError: (error) => setAssignmentProgressError(errorMessage(error))
  })

  const openSubmissionMutation = useMutation({
    mutationFn: window.desktop.openAssignmentSubmission,
    onSuccess: (submission) => {
      if (submission) setReviewedSubmission(submission)
    },
    onError: (error) => addOutput(`Could not open submission: ${errorMessage(error)}`)
  })

  const authMutation = useMutation({
    mutationFn: ({ mode, credentials }: { mode: 'sign-in' | 'sign-up'; credentials: CloudAuthCredentials }) =>
      mode === 'sign-in' ? window.desktop.signIn(credentials) : window.desktop.signUp(credentials),
    onSuccess: (result) => {
      setCloudAuth(result)
      setCloudError(null)
    },
    onError: (error) => setCloudError(errorMessage(error))
  })

  const classroomListMutation = useMutation({
    mutationFn: window.desktop.listClassrooms,
    onSuccess: (result) => {
      setClassrooms(result)
      setCloudError(null)
    },
    onError: (error) => setCloudError(errorMessage(error))
  })

  const createClassroomMutation = useMutation({
    mutationFn: window.desktop.createClassroom,
    onSuccess: (result) => {
      setClassrooms(result)
      setClassroomActionVersion((version) => version + 1)
      setCloudError(null)
    },
    onError: (error) => setCloudError(errorMessage(error))
  })

  const joinClassroomMutation = useMutation({
    mutationFn: window.desktop.joinClassroom,
    onMutate: () => setCloudError(null),
    onSuccess: (result) => {
      setClassrooms(result)
      setClassroomActionVersion((version) => version + 1)
      setCloudError(null)
    },
    onError: (error) => setCloudError(errorMessage(error))
  })

  const updateClassroomMutation = useMutation({
    mutationFn: (request: ClassroomUpdateRequest) => window.desktop.updateClassroom(request),
    onSuccess: (result) => {
      setClassrooms(result)
      setClassroomActionVersion((version) => version + 1)
      setCloudError(null)
    },
    onError: (error) => setCloudError(errorMessage(error))
  })

  const addClassroomStudentMutation = useMutation({
    mutationFn: ({ classroomId, email }: { classroomId: string; email: string }) => window.desktop.addClassroomStudent(classroomId, email),
    onSuccess: (result) => {
      setClassrooms(result)
      setClassroomActionVersion((version) => version + 1)
      setCloudError(null)
    },
    onError: (error) => setCloudError(errorMessage(error))
  })

  const removeClassroomStudentMutation = useMutation({
    mutationFn: ({ classroomId, userId }: { classroomId: string; userId: string }) => window.desktop.removeClassroomStudent(classroomId, userId),
    onSuccess: (result) => {
      setClassrooms(result)
      setClassroomActionVersion((version) => version + 1)
      setCloudError(null)
    },
    onError: (error) => setCloudError(errorMessage(error))
  })

  const leaveClassroomMutation = useMutation({
    mutationFn: window.desktop.leaveClassroom,
    onSuccess: (result) => {
      setClassrooms(result)
      setClassroomActionVersion((version) => version + 1)
      setCloudError(null)
    },
    onError: (error) => setCloudError(errorMessage(error))
  })

  const classroomMasteryMutation = useMutation({
    mutationFn: async ({ classroomId, requestId }: { classroomId: string; requestId: number }) => ({
      classroomId,
      requestId,
      snapshot: await window.desktop.listClassroomMastery(classroomId)
    }),
    onSuccess: (result) => {
      if (isCurrentClassroomRequest(useApplicationNavigation.getState().mode, result.classroomId, 'mastery', result.requestId, classroomMasterySequence.current)) setClassroomMastery(result.snapshot)
    },
    onError: (error, request) => {
      if (isCurrentClassroomRequest(useApplicationNavigation.getState().mode, request.classroomId, 'mastery', request.requestId, classroomMasterySequence.current)) setCloudError(errorMessage(error))
    }
  })

  const classroomAnalyticsMutation = useMutation({
    mutationFn: async ({ classroomId, requestId }: { classroomId: string; requestId: number }) => ({
      classroomId,
      requestId,
      snapshot: await window.desktop.listClassroomAiAnalytics(classroomId)
    }),
    onSuccess: (result) => {
      if (isCurrentClassroomRequest(useApplicationNavigation.getState().mode, result.classroomId, 'analytics', result.requestId, classroomAnalyticsSequence.current)) setClassroomAnalytics(result.snapshot)
    },
    onError: (error, request) => {
      if (isCurrentClassroomRequest(useApplicationNavigation.getState().mode, request.classroomId, 'analytics', request.requestId, classroomAnalyticsSequence.current)) setCloudError(errorMessage(error))
    }
  })

  const classroomAssignmentProgressMutation = useMutation({
    mutationFn: async ({ classroomId, requestId }: { classroomId: string; requestId: number }) => ({
      classroomId,
      requestId,
      snapshot: await window.desktop.listClassroomAssignmentProgress(classroomId)
    }),
    onSuccess: (result) => {
      const mode = useApplicationNavigation.getState().mode
      if (result.requestId === classroomProgressSequence.current && mode.kind === 'classrooms' && mode.classroomId === result.snapshot.classroomId && mode.tab === 'assignments') {
        setClassroomAssignmentProgress(result.snapshot)
      }
    },
    onError: (error, request) => {
      if (isCurrentClassroomRequest(useApplicationNavigation.getState().mode, request.classroomId, 'assignments', request.requestId, classroomProgressSequence.current)) setCloudError(errorMessage(error))
    }
  })

  const cloudSubmissionMutation = useMutation({
    mutationFn: async ({ assignmentId, classroomId, requestId, studentId }: { assignmentId: string; classroomId: string; requestId: number; studentId: string }) => ({
      assignmentId,
      classroomId,
      requestId,
      studentId,
      submission: await window.desktop.openClassroomAssignmentSubmission(assignmentId, studentId)
    }),
    onSuccess: (result) => {
      const mode = useApplicationNavigation.getState().mode
      if (result.requestId === cloudSubmissionSequence.current && mode.kind === 'classrooms' && mode.classroomId === result.classroomId && mode.tab === 'assignments' && result.submission) {
        setCloudSubmission({ assignmentId: result.assignmentId, studentId: result.studentId, submission: result.submission })
      }
    },
    onError: (error, request) => {
      if (isCurrentClassroomRequest(useApplicationNavigation.getState().mode, request.classroomId, 'assignments', request.requestId, cloudSubmissionSequence.current)) setCloudError(errorMessage(error))
    }
  })

  const rotateInviteMutation = useMutation({
    mutationFn: window.desktop.rotateClassroomInvite,
    onSuccess: (result) => {
      setClassrooms(result)
      setCloudError(null)
    },
    onError: (error) => setCloudError(errorMessage(error))
  })

  const publishAssignmentMutation = useMutation({
    mutationFn: (variables: { classroomId: string; workspaceRoot: string; dueAt: string | null }) => window.desktop.publishAssignment(variables),
    onSuccess: (result) => {
      clearWorkspace()
      setAssignmentState(null)
      setClassrooms(result)
      setClassroomActionVersion((version) => version + 1)
      setCloudError(null)
      addOutput('Published the assignment to the classroom.')
    },
    onError: (error) => setCloudError(errorMessage(error))
  })

  // Opens a published classroom assignment and enters assignment mode. The mode context is
  // synthesized from the classroom + assignment the portal already holds, so no extra backend
  // round-trip is needed. ponytail: synthesize context here, revisit if the manifest carries richer context.
  const openClassroomAssignmentMutation = useMutation({
    mutationFn: async ({ assignmentId, classroom, transitionId }: { assignmentId: string; classroom: Classroom; transitionId: number }) => ({
      assignmentId,
      classroom,
      transitionId,
      result: await window.desktop.setWorkspacePurpose('assignment').then(() => window.desktop.openClassroomAssignment(assignmentId))
    }),
    onSuccess: ({ assignmentId, classroom, result, transitionId }) => {
      if (!result || !isCurrentModeTransition(transitionId)) {
        void window.desktop.setWorkspacePurpose('sandbox')
        return
      }
      const context = { classroomId: classroom.id, classroomName: classroom.name, assignmentId, assignmentTitle: result.assignmentTitle, role: classroom.role }
      if (!openAssignmentMode(transitionId, context)) return
      setWorkspace(result.workspace)
      setActivity('assignments')
      addOutput(`Opened classroom assignment ${result.assignmentTitle}.`)
    },
    onError: (error, variables) => {
      void window.desktop.setWorkspacePurpose('sandbox')
      if (isCurrentModeTransition(variables.transitionId)) setCloudError(errorMessage(error))
    }
  })

  const authorClassroomAssignmentMutation = useMutation({
    mutationFn: async ({ classroom, transitionId }: { classroom: Classroom; transitionId: number }) => ({
      classroom,
      transitionId,
      result: await window.desktop.setWorkspacePurpose('assignment').then(() => window.desktop.openWorkspace())
    }),
    onSuccess: ({ classroom, result, transitionId }) => {
      if (!result || !isCurrentModeTransition(transitionId)) {
        void window.desktop.setWorkspacePurpose('sandbox')
        return
      }
      const context = { classroomId: classroom.id, classroomName: classroom.name, assignmentId: null, assignmentTitle: 'New assignment', role: 'teacher' as const }
      if (!openAssignmentMode(transitionId, context)) return
      setWorkspace(result)
      setActivity('assignments')
      addOutput(`Opened ${result.name} for assignment authoring.`)
    },
    onError: (error, variables) => {
      void window.desktop.setWorkspacePurpose('sandbox')
      if (isCurrentModeTransition(variables.transitionId)) setCloudError(errorMessage(error))
    }
  })

  const signOutMutation = useMutation({
    mutationFn: window.desktop.signOut,
    onMutate: () => {
      beginModeTransition()
      void window.desktop.setWorkspacePurpose('sandbox')
    },
    onSuccess: () => {
      setCloudAuth({ user: null })
      setClassrooms([])
      setCloudError(null)
      resetApplicationNavigation()
    },
    onError: (error) => setCloudError(errorMessage(error))
  })

  const openAssignmentStudio = useCallback((recovering = false) => {
    if (!workspace) return
    assignmentReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (recovering) {
      assignmentEditorRevision.current = assignmentState?.revision ?? null
      setAssignmentRecovering(true)
      setAssignmentStudioOpen(true)
      return
    }
    const workspaceRoot = workspace.rootPath
    if (activity !== 'assignments') assignmentOpenLoad.current = true
    void loadAssignment(workspaceRoot).then((result) => {
      if (!result || useWorkbench.getState().workspace?.rootPath !== workspaceRoot) return
      assignmentEditorRevision.current = result.revision
      setAssignmentRecovering(Boolean(result.error))
      setAssignmentStudioOpen(true)
    })
  }, [activity, assignmentState?.revision, loadAssignment, workspace])

  const reloadAssignmentStudio = useCallback(() => {
    if (!workspace || !window.confirm('Reload the assignment from disk and discard this draft?')) return
    const workspaceRoot = workspace.rootPath
    setAssignmentStudioOpen(false)
    void loadAssignment(workspaceRoot).then((result) => {
      if (!result || useWorkbench.getState().workspace?.rootPath !== workspaceRoot) return
      assignmentEditorRevision.current = result.revision
      setAssignmentRecovering(Boolean(result.error))
      setAssignmentStudioOpen(true)
    })
  }, [loadAssignment, workspace])

  useEffect(() => {
    let active = true
    void window.desktop.getCloudAuth()
      .then((result) => {
        if (!active) return
        setCloudAuth(result)
        setCloudError(null)
      })
      .catch((error) => {
        if (!active) return
        setCloudAuth({ user: null })
        setCloudError(errorMessage(error))
      })
      .finally(() => {
        if (active) setCloudAuthLoaded(true)
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    const removeListener = window.desktop.onClassroomInvite(setPendingClassroomInvite)
    void window.desktop.getPendingClassroomInvite()
      .then((inviteLink) => {
        if (inviteLink) setPendingClassroomInvite(inviteLink)
      })
      .catch((error) => setCloudError(errorMessage(error)))
    return removeListener
  }, [])

  useEffect(() => {
    let active = true
    void window.desktop.getRecentWorkspaces()
      .then((result) => {
        if (active) setRecents(result)
      })
      .catch(() => {
        // Recents are a convenience; the welcome screen and palette simply omit them.
      })
    return () => { active = false }
  }, [workspace?.rootPath])

  useEffect(() => {
    if (cloudAuth?.user) classroomListMutation.mutate()
  }, [cloudAuth?.user?.id])

  // Offline sessions drop straight into the sandbox on first load, but only once — otherwise
  // returning to the launcher (e.g. the IDE back button) is immediately bounced back into the IDE.
  const autoEnteredSandbox = useRef(false)
  useEffect(() => {
    if (cloudAuth?.offline && !cloudAuth.user && applicationMode.kind === 'launcher' && !autoEnteredSandbox.current) {
      autoEnteredSandbox.current = true
      openSandbox()
    }
  }, [cloudAuth?.offline, cloudAuth?.user, applicationMode.kind, openSandbox])

  useEffect(() => {
    const requestId = ++classroomMasterySequence.current
    if (applicationMode.kind !== 'classrooms' || applicationMode.tab !== 'mastery' || !applicationMode.classroomId) return
    setClassroomMastery(null)
    classroomMasteryMutation.mutate({ classroomId: applicationMode.classroomId, requestId })
  }, [applicationMode.kind, applicationMode.kind === 'classrooms' ? applicationMode.classroomId : null, applicationMode.kind === 'classrooms' ? applicationMode.tab : null])

  useEffect(() => {
    const requestId = ++classroomAnalyticsSequence.current
    if (applicationMode.kind !== 'classrooms' || applicationMode.tab !== 'analytics' || !applicationMode.classroomId) return
    setClassroomAnalytics(null)
    classroomAnalyticsMutation.mutate({ classroomId: applicationMode.classroomId, requestId })
  }, [applicationMode.kind, applicationMode.kind === 'classrooms' ? applicationMode.classroomId : null, applicationMode.kind === 'classrooms' ? applicationMode.tab : null])

  useEffect(() => {
    cloudSubmissionSequence.current += 1
    classroomProgressSequence.current += 1
    setCloudSubmission(null)
    if (applicationMode.kind !== 'classrooms' || applicationMode.tab !== 'assignments' || !applicationMode.classroomId) {
      setClassroomAssignmentProgress(null)
      return
    }
    const classroom = classrooms.find((candidate) => candidate.id === applicationMode.classroomId)
    if (classroom?.role !== 'teacher') {
      setClassroomAssignmentProgress(null)
      return
    }
    setClassroomAssignmentProgress(null)
    classroomAssignmentProgressMutation.mutate({ classroomId: applicationMode.classroomId, requestId: classroomProgressSequence.current })
  }, [applicationMode.kind, applicationMode.kind === 'classrooms' ? applicationMode.classroomId : null, applicationMode.kind === 'classrooms' ? applicationMode.tab : null, classrooms])

  useEffect(() => {
    if (restored.current) return
    restored.current = true
    void window.desktop.restoreWorkspace().then((result) => {
      if (result) setWorkspace(result)
    })
  }, [setWorkspace])

  useEffect(() => {
    setAssignmentState(null)
    setAssignmentError(null)
    setAssignmentProgressError(null)
    setReviewedSubmission(null)
    setAssignmentStudioOpen(false)
    if (!workspace || applicationMode.kind !== 'assignment') return

    void loadAssignment(workspace.rootPath)
  }, [applicationMode.kind, loadAssignment, workspace?.rootPath])

  useEffect(() => {
    if (activity === 'sourceControl' && workspace) gitMutation.mutate()
    if (activity === 'assignments' && workspace && applicationMode.kind === 'assignment') {
      if (assignmentOpenLoad.current) assignmentOpenLoad.current = false
      else void loadAssignment(workspace.rootPath)
    }
  }, [activity, applicationMode.kind, workspace?.rootPath])

  useEffect(() => {
    const refreshOnFocus = () => {
      const current = useWorkbench.getState().workspace
      if (current && useApplicationNavigation.getState().mode.kind === 'assignment' && useWorkbench.getState().activity === 'assignments' && !assignmentStudioOpen) {
        void loadAssignment(current.rootPath)
      }
    }
    window.addEventListener('focus', refreshOnFocus)
    return () => window.removeEventListener('focus', refreshOnFocus)
  }, [assignmentStudioOpen, loadAssignment])

  const inviteDialogOpen = Boolean(cloudAuth?.user && pendingClassroomInvite)

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (assignmentStudioOpen || inviteDialogOpen) return
      const modifier = window.desktop.platform === 'darwin' ? event.metaKey : event.ctrlKey
      if (!modifier) return

      if (event.key.toLowerCase() === 'k' || event.key.toLowerCase() === 'p') {
        event.preventDefault()
        setCommandPaletteOpen((value) => !value)
      }
      if (event.shiftKey && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        setActivity('search')
      }
      if (event.key === '`') {
        event.preventDefault()
        setBottomView('terminal')
      }
      if (event.key.toLowerCase() === 's') {
        event.preventDefault()
        saveMutation.mutate()
      }
      if (event.key.toLowerCase() === 'o') {
        event.preventDefault()
        workspaceMutation.mutate()
      }
    }

    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [assignmentStudioOpen, inviteDialogOpen, saveMutation, setActivity, setBottomView, workspaceMutation])

  const explorerBusy =
    workspaceMutation.isPending ||
    refreshMutation.isPending ||
    createMutation.isPending ||
    renameMutation.isPending ||
    deleteMutation.isPending

  const suggestedFile = useMemo(
    () => workspace ? findSuggestedFile(workspace.entries) : null,
    [workspace]
  )

  useEffect(() => {
    if ((applicationMode.kind !== 'sandbox' && applicationMode.kind !== 'assignment') || !workspace || documents.length > 0 || automaticallyOpenedWorkspace.current === workspace.rootPath) return
    automaticallyOpenedWorkspace.current = workspace.rootPath
    const initialFile = findSuggestedFile(workspace.entries)
    if (initialFile) fileMutation.mutate({ filePath: initialFile.path })
  }, [applicationMode.kind, workspace?.rootPath])

  const classroomBusy =
    classroomListMutation.isPending ||
    createClassroomMutation.isPending ||
    updateClassroomMutation.isPending ||
    joinClassroomMutation.isPending ||
    rotateInviteMutation.isPending ||
    addClassroomStudentMutation.isPending ||
    removeClassroomStudentMutation.isPending ||
    leaveClassroomMutation.isPending ||
    publishAssignmentMutation.isPending ||
    openClassroomAssignmentMutation.isPending ||
    authorClassroomAssignmentMutation.isPending ||
    signOutMutation.isPending

  if (!cloudAuthLoaded || (!cloudAuth?.user && !cloudAuth?.offline)) {
    return <AuthScreen
      busy={authMutation.isPending}
      confirmationRequired={Boolean(cloudAuth?.emailConfirmationRequired)}
      error={cloudError}
      loading={!cloudAuthLoaded}
      onContinueOffline={() => {
        void window.desktop.setCloudOffline(true)
          .then((result) => {
            setCloudAuth(result)
            setCloudError(null)
          })
          .catch((error) => setCloudError(errorMessage(error)))
      }}
      onSubmit={(mode, credentials) => authMutation.mutate({ mode, credentials })}
    />
  }

  const leaveOfflineMode = () => {
    void window.desktop.setCloudOffline(false)
      .then((result) => {
        setCloudAuth(result)
        setCloudError(null)
      })
      .catch((error) => setCloudError(errorMessage(error)))
  }

  const enterSandbox = () => {
    void window.desktop.setWorkspacePurpose('sandbox').then(() => {
      setActivity('explorer')
      openSandbox()
    }).catch((error) => setCloudError(errorMessage(error)))
  }

  const returnToLauncher = () => {
    void window.desktop.setWorkspacePurpose('sandbox').then(showLauncher).catch((error) => setCloudError(errorMessage(error)))
  }

  const navigateClassrooms = (classroomId: string | null = null, tab = applicationMode.kind === 'classrooms' ? applicationMode.tab : ('assignments' as const)) => {
    void window.desktop.setWorkspacePurpose('sandbox').then(() => openClassrooms(classroomId, tab)).catch((error) => setCloudError(errorMessage(error)))
  }

  const leaveIde = () => {
    const leavingAssignment = applicationMode.kind === 'assignment'
    const retainDraftWorkspace = shouldRetainDraftWorkspace(
      applicationMode,
      Boolean(workspace && assignmentState?.manifest && assignmentState.workspaceRoot === workspace.rootPath)
    )
    void window.desktop.setWorkspacePurpose('sandbox').then(async () => {
      if (leavingAssignment && !retainDraftWorkspace) {
        clearWorkspace()
      }
      leaveCurrentIde()
    }).catch((error) => addOutput(`Could not leave the IDE: ${errorMessage(error)}`))
  }

  const openClassroomAssignment = (classroom: Classroom, assignmentId: string) => {
    const transitionId = beginModeTransition()
    openClassroomAssignmentMutation.mutate({ assignmentId, classroom, transitionId })
  }

  const authorClassroomAssignment = (classroom: Classroom) => {
    const transitionId = beginModeTransition()
    authorClassroomAssignmentMutation.mutate({ classroom, transitionId })
  }

  if (cloudAuth.user && applicationMode.kind === 'launcher') {
    return <WormieLauncher
      user={cloudAuth.user}
      workspace={workspace}
      teachingCount={classrooms.filter((classroom) => classroom.role === 'teacher').length}
      enrolledCount={classrooms.filter((classroom) => classroom.role === 'student').length}
      onOpenSandbox={enterSandbox}
      onOpenClassrooms={() => navigateClassrooms()}
      onSignOut={() => signOutMutation.mutate()}
    />
  }

  if (cloudAuth.user && applicationMode.kind === 'classrooms') {
    return <ClassroomPortal
      actionVersion={classroomActionVersion}
      assignment={assignmentState}
      assignmentProgress={classroomAssignmentProgress}
      assignmentProgressBusy={classroomAssignmentProgressMutation.isPending}
      analytics={classroomAnalytics}
      analyticsBusy={classroomAnalyticsMutation.isPending}
      busy={classroomBusy}
      mastery={classroomMastery}
      masteryBusy={classroomMasteryMutation.isPending}
      classrooms={classrooms}
      cloudSubmission={cloudSubmission}
      cloudSubmissionBusy={cloudSubmissionMutation.isPending}
      error={cloudError}
      user={cloudAuth.user}
      workspace={workspace}
      selectedClassroomId={applicationMode.classroomId}
      selectedTab={applicationMode.tab}
      onBack={returnToLauncher}
      onCreate={(request) => createClassroomMutation.mutate(request)}
      onUpdateClassroom={(request) => updateClassroomMutation.mutate(request)}
      onJoin={(invite) => joinClassroomMutation.mutate(invite)}
      onRotateInvite={(classroomId) => rotateInviteMutation.mutate(classroomId)}
      onCopyInvite={(inviteLink) => {
        void window.desktop.copyClassroomInvite(inviteLink)
          .then(() => addOutput('Copied the classroom invitation.'))
          .catch((error) => setCloudError(errorMessage(error)))
      }}
      onAddStudent={(classroomId, email) => addClassroomStudentMutation.mutate({ classroomId, email })}
      onRemoveStudent={(classroomId, userId) => removeClassroomStudentMutation.mutate({ classroomId, userId })}
      onLeaveClassroom={(classroomId) => leaveClassroomMutation.mutate(classroomId)}
      onAuthorAssignment={authorClassroomAssignment}
      onOpenAssignment={openClassroomAssignment}
      onOpenCloudSubmission={(assignmentId, studentId) => {
        if (applicationMode.classroomId) {
          const requestId = ++cloudSubmissionSequence.current
          cloudSubmissionMutation.mutate({ assignmentId, classroomId: applicationMode.classroomId, requestId, studentId })
        }
      }}
      onCloseCloudSubmission={() => {
        cloudSubmissionSequence.current += 1
        setCloudSubmission(null)
      }}
      onPublish={(classroomId, dueAt) => {
        if (workspace) publishAssignmentMutation.mutate({ classroomId, workspaceRoot: workspace.rootPath, dueAt })
      }}
      onRefresh={() => {
        classroomListMutation.mutate()
        if (applicationMode.tab === 'assignments' && applicationMode.classroomId) {
          const requestId = ++classroomProgressSequence.current
          classroomAssignmentProgressMutation.mutate({ classroomId: applicationMode.classroomId, requestId })
        }
        if (applicationMode.tab === 'mastery' && applicationMode.classroomId) {
          const requestId = ++classroomMasterySequence.current
          classroomMasteryMutation.mutate({ classroomId: applicationMode.classroomId, requestId })
        }
        if (applicationMode.tab === 'analytics' && applicationMode.classroomId) {
          const requestId = ++classroomAnalyticsSequence.current
          classroomAnalyticsMutation.mutate({ classroomId: applicationMode.classroomId, requestId })
        }
      }}
      onSelectClassroom={(classroomId) => navigateClassrooms(classroomId, applicationMode.tab)}
      onSelectTab={(tab) => navigateClassrooms(applicationMode.classroomId, tab)}
      onSignOut={() => signOutMutation.mutate()}
    />
  }

  const modKey = window.desktop.platform === 'darwin' ? 'Cmd' : 'Ctrl'
  const activeDocument = documents.find((document) => document.path === activePath) ?? null
  const dirtyCount = documents.filter((document) => document.content !== document.savedContent).length

  const paletteCommands: PaletteCommand[] = [
    { id: 'open-folder', label: 'Open folder…', hint: `${modKey} O`, run: () => workspaceMutation.mutate() },
    ...recents
      .filter((recent) => recent.path !== workspace?.rootPath)
      .map((recent) => ({
        // Encoded so the id stays a valid HTML id / aria-activedescendant target
        // even when the workspace path contains spaces.
        id: `recent-${encodeURIComponent(recent.path)}`,
        label: `Open recent: ${recent.name}`,
        detail: recent.path,
        run: () => openRecentMutation.mutate(recent.path)
      })),
    {
      id: 'save-file',
      label: 'Save active file',
      hint: `${modKey} S`,
      disabledReason: activePath ? null : 'No file is open',
      run: () => saveMutation.mutate()
    },
    {
      id: 'search-project',
      label: 'Search project',
      hint: `${modKey} Shift F`,
      disabledReason: workspace ? null : 'Open a folder first',
      run: () => setActivity('search')
    },
    {
      id: 'focus-terminal',
      label: 'Focus terminal',
      hint: `${modKey} \``,
      disabledReason: workspace ? null : 'Open a folder first',
      run: () => setBottomView('terminal')
    },
    { id: 'view-problems', label: 'Show problems panel', run: () => setBottomView('problems') },
    { id: 'view-output', label: 'Show output panel', run: () => setBottomView('output') },
    { id: 'view-quiz', label: 'Show quiz panel', run: () => setBottomView('quiz') },
    { id: 'go-explorer', label: 'Go to Explorer', run: () => setActivity('explorer') },
    { id: 'go-search', label: 'Go to Search', run: () => setActivity('search') },
    { id: 'go-source-control', label: 'Go to Source Control', run: () => setActivity('sourceControl') },
    {
      id: 'go-classrooms',
      label: 'Open classrooms',
      run: () => cloudAuth.user ? navigateClassrooms() : leaveOfflineMode()
    },
    {
      id: 'return-launcher',
      label: 'Switch desk (back to launcher)',
      disabledReason: cloudAuth.user ? null : 'Sign in to switch desks',
      run: () => leaveIde()
    },
    { id: 'go-assignments', label: 'Go to Assignments', run: () => setActivity('assignments') },
    { id: 'go-knowledge', label: 'Go to Knowledge', run: () => setActivity('learning') },
    { id: 'go-settings', label: 'Go to Settings', run: () => setActivity('settings') },
    {
      id: 'edit-assignment',
      label: assignmentState?.manifest ? 'Edit assignment' : 'Create assignment',
      disabledReason: workspace ? null : 'Open a folder first',
      run: () => {
        setActivity('assignments')
        openAssignmentStudio(false)
      }
    },
    { id: 'import-assignment', label: 'Import assignment package', run: () => importAssignmentMutation.mutate() }
  ]

  return (
    <div className="app-shell" data-platform={window.desktop.platform}>
      <header className="titlebar" inert={assignmentStudioOpen || inviteDialogOpen ? true : undefined}>
        {cloudAuth.user
          ? <button className="titlebar-brand titlebar-home" onClick={leaveIde} type="button"><ArrowLeft size={13} /><BrandLogo /><span>{applicationMode.kind === 'assignment' ? 'Classroom' : 'Wormie'}</span></button>
          : <div className="titlebar-brand"><BrandLogo /><span>Wormie</span></div>}
        <button className="command-trigger" onClick={() => setCommandPaletteOpen(true)} type="button">
          <Search size={13} />
          <span>Search commands</span>
          <kbd>{window.desktop.platform === 'darwin' ? 'Cmd' : 'Ctrl'} K</kbd>
        </button>
        <div className="titlebar-workspace">{applicationMode.kind === 'assignment'
          ? <><span className="titlebar-role">{applicationMode.context.role}</span>{applicationMode.context.classroomName} / {assignmentState?.manifest?.title ?? applicationMode.context.assignmentTitle}</>
          : (workspace?.name ?? 'No workspace')}</div>
      </header>

      <div
        className="workbench"
        inert={assignmentStudioOpen || inviteDialogOpen ? true : undefined}
        ref={workbenchRef}
        style={{
          '--left-panel-width': `${panelLayout.left}px`,
          '--right-panel-width': `${panelLayout.right}px`
        } as CSSProperties}
      >
        <ActivityRail />
        {activity === 'explorer' && (
          <Explorer
            busy={explorerBusy}
            onCreate={(parentPath, name, type) => createMutation.mutate({ parentPath, name, type })}
            onDelete={(entryPath) => deleteMutation.mutate(entryPath)}
            onOpenFile={(filePath) => fileMutation.mutate({ filePath })}
            onOpenWorkspace={() => workspaceMutation.mutate()}
            onRefresh={() => workspace && refreshMutation.mutate(workspace.rootPath)}
            onRename={(entryPath, name) => renameMutation.mutate({ entryPath, name })}
            workspace={workspace}
          />
        )}
        {activity === 'search' && (
          <SearchPanel
            busy={searchMutation.isPending}
            onOpenFile={(filePath, line) => fileMutation.mutate({ filePath, line })}
            onSearch={(query) => searchMutation.mutate(query)}
            results={searchMutation.data ?? []}
            workspace={workspace}
          />
        )}
        {activity === 'sourceControl' && (
          <SourceControlPanel
            busy={gitMutation.isPending || gitTrustMutation.isPending}
            error={gitError}
            onOpenFile={(filePath) => fileMutation.mutate({ filePath })}
            onRefresh={() => gitMutation.mutate()}
            onTrustRepository={(repositoryRoot) => gitTrustMutation.mutate(repositoryRoot)}
            status={workspace && gitMutation.data?.workspaceRoot === workspace.rootPath ? gitMutation.data : null}
            trustingRoot={gitTrustMutation.isPending ? gitTrustMutation.variables : null}
            workspace={workspace}
          />
        )}
        {activity === 'assignments' && (
          <AssignmentPanel
            assignment={assignmentState}
            busy={assignmentLoading}
            error={assignmentError}
            progressError={assignmentProgressError}
            exporting={exportAssignmentMutation.isPending}
            importing={importAssignmentMutation.isPending}
            openingSubmission={openSubmissionMutation.isPending}
            onEdit={() => openAssignmentStudio(false)}
            onExport={() => exportAssignmentMutation.mutate()}
            onImport={() => importAssignmentMutation.mutate()}
            onOpenTask={(task) => {
              if (!workspace) return
              const separator = window.desktop.platform === 'win32' ? '\\' : '/'
              const segments = task.filePath.split('/')
              const filePath = `${workspace.rootPath}${separator}${segments.join(separator)}`
              if (task.kind !== 'create') {
                fileMutation.mutate({ filePath })
                return
              }
              void window.desktop.readFile(filePath).then((file) => openDocument(file)).catch(async () => {
                const parentPath = `${workspace.rootPath}${separator}${segments.slice(0, -1).join(separator)}`
                try {
                  const created = await window.desktop.createEntry(parentPath, segments.at(-1)!, 'file')
                  if (useWorkbench.getState().workspace?.rootPath !== workspace.rootPath) return
                  setWorkspace(created.workspace)
                  fileMutation.mutate({ filePath: created.path })
                } catch (error) {
                  addOutput(`Could not create task file: ${errorMessage(error)}`)
                }
              })
            }}
            onOpenSubmission={() => workspace && openSubmissionMutation.mutate(workspace.rootPath)}
            onRecover={() => openAssignmentStudio(true)}
            onReveal={() => revealAssignmentMutation.mutate()}
            onStart={(name: string, evidenceConsent: AssignmentEvidencePolicy) => {
              if (!workspace || !assignmentState?.manifest || !assignmentState.revision) return
              startAssignmentMutation.mutate({
                workspaceRoot: workspace.rootPath,
                assignmentId: assignmentState.manifest.id,
                assignmentRevision: assignmentState.revision,
                studentName: name,
                evidenceConsent
              })
            }}
            onUpdateTask={(update: AssignmentTaskProgressUpdate) => {
              if (!workspace || !assignmentState?.manifest || !assignmentState.revision || !assignmentState.progress) return
              updateTaskMutation.mutate({
                workspaceRoot: workspace.rootPath,
                assignmentId: assignmentState.manifest.id,
                assignmentRevision: assignmentState.revision,
                expectedProgressRevision: assignmentState.progress.revision,
                update
              })
            }}
            onSubmit={() => {
              if (!workspace || !assignmentState?.manifest || !assignmentState.revision || !assignmentState.progress) return
              submitAssignmentMutation.mutate({
                workspaceRoot: workspace.rootPath,
                assignmentId: assignmentState.manifest.id,
                assignmentRevision: assignmentState.revision,
                expectedProgressRevision: assignmentState.progress.revision
              })
            }}
            progressBusy={startAssignmentMutation.isPending || updateTaskMutation.isPending || submitAssignmentMutation.isPending}
            reviewedSubmission={reviewedSubmission}
            submitting={submitAssignmentMutation.isPending}
            workspace={workspace}
          />
        )}
        {activity === 'learning' && <KnowledgeProfile />}
        {activity === 'settings' && <SettingsSidebar />}

        <PanelResizeHandle
          ariaLabel="Resize primary sidebar"
          max={PANEL_LIMITS.left.max}
          min={PANEL_LIMITS.left.min}
          onReset={() => setPanelLayout((current) => ({ ...current, left: PANEL_LIMITS.left.initial }))}
          onResize={resizeLeftPanel}
          orientation="vertical"
          value={panelLayout.left}
        />

        <div
          className="center-stack"
          ref={centerStackRef}
          style={{ '--bottom-panel-height': `${panelLayout.bottom}px` } as CSSProperties}
        >
          <EditorPane
            classroomError={joinClassroomMutation.error ? errorMessage(joinClassroomMutation.error) : null}
            cloneError={cloneRepositoryMutation.error ? errorMessage(cloneRepositoryMutation.error) : null}
            cloning={cloneRepositoryMutation.isPending}
            hasWorkspace={Boolean(workspace)}
            importingAssignment={importAssignmentMutation.isPending}
            joiningClassroom={joinClassroomMutation.isPending}
            onCloneRepository={(remoteUrl) => cloneRepositoryMutation.mutate(remoteUrl)}
            onImportAssignment={() => importAssignmentMutation.mutate()}
            onJoinClassroom={(invite) => joinClassroomMutation.mutate(invite)}
            onOpenRecent={(path) => openRecentMutation.mutate(path)}
            onOpenSuggestedFile={() => suggestedFile && fileMutation.mutate({ filePath: suggestedFile.path })}
            onOpenWorkspace={() => workspaceMutation.mutate()}
            onSave={() => saveMutation.mutate()}
            openingFile={fileMutation.isPending}
            recents={recents}
            saving={saveMutation.isPending}
            suggestedFileName={suggestedFile?.name ?? null}
          />
          <PanelResizeHandle
            ariaLabel="Resize bottom panel"
            max={PANEL_LIMITS.bottom.max}
            min={PANEL_LIMITS.bottom.min}
            onReset={() => setPanelLayout((current) => ({ ...current, bottom: PANEL_LIMITS.bottom.initial }))}
            onResize={resizeBottomPanel}
            orientation="horizontal"
            value={panelLayout.bottom}
          />
          <BottomPanel />
        </div>
        <PanelResizeHandle
          ariaLabel="Resize AI tutor sidebar"
          max={PANEL_LIMITS.right.max}
          min={PANEL_LIMITS.right.min}
          onReset={() => setPanelLayout((current) => ({ ...current, right: PANEL_LIMITS.right.initial }))}
          onResize={resizeRightPanel}
          orientation="vertical"
          value={panelLayout.right}
        />
        <TutorPane />
      </div>

      <footer className="statusbar" inert={assignmentStudioOpen || inviteDialogOpen ? true : undefined}>
        <span className="status-mode"><Code2 size={12} /> {applicationMode.kind === 'assignment' ? 'Assignment mode' : 'Sandbox mode'}</span>
        {!cloudAuth.user && <span className="status-offline"><CloudOff size={11} /> Offline</span>}
        <span className="status-open-files">{documents.length} open {documents.length === 1 ? 'file' : 'files'}</span>
        {dirtyCount > 0 && <span className="status-dirty">{dirtyCount} unsaved</span>}
        <span className="status-spacer" />
        {activeDocument && <>
          <span className="status-language">{LANGUAGE_LABELS[activeDocument.language] ?? activeDocument.language}</span>
          <span>UTF-8</span>
          <span>Ln {cursorLine}, Col {cursorColumn}</span>
        </>}
      </footer>

      <AnimatePresence>
        {commandPaletteOpen && (
          <CommandPalette commands={paletteCommands} onClose={() => setCommandPaletteOpen(false)} />
        )}
      </AnimatePresence>

      {inviteDialogOpen && pendingClassroomInvite && (
        <JoinInviteDialog
          busy={joinClassroomMutation.isPending}
          inviteLink={pendingClassroomInvite}
          onConfirm={() => {
            const inviteLink = pendingClassroomInvite
            setPendingClassroomInvite(null)
            navigateClassrooms()
            joinClassroomMutation.mutate(inviteLink)
          }}
          onDecline={() => setPendingClassroomInvite(null)}
        />
      )}

      <AnimatePresence>
        {assignmentStudioOpen && workspace && (
          <AssignmentStudio
            error={assignmentError}
            manifest={assignmentState?.manifest ?? null}
            onClearError={() => {
              if (!assignmentError?.includes('outside this editor')) setAssignmentError(null)
            }}
            onClose={() => { setAssignmentStudioOpen(false); setAssignmentRecovering(false); setAssignmentError(null) }}
            onSave={(draft: AssignmentManifestDraft) => saveAssignmentMutation.mutate({
              request: { workspaceRoot: workspace.rootPath, draft, expectedRevision: assignmentEditorRevision.current, replaceInvalid: assignmentRecovering },
              workspaceRoot: workspace.rootPath
            })}
            onReload={reloadAssignmentStudio}
            recovering={assignmentRecovering}
            returnFocus={assignmentReturnFocus.current}
            saving={saveAssignmentMutation.isPending}
            workspace={workspace}
          />
        )}
      </AnimatePresence>
    </div>
  )
}

type JoinInviteDialogProps = {
  busy: boolean
  inviteLink: string
  onConfirm: () => void
  onDecline: () => void
}

function JoinInviteDialog({ busy, inviteLink, onConfirm, onDecline }: JoinInviteDialogProps): React.JSX.Element {
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const returnFocus = useRef<HTMLElement | null>(null)

  useEffect(() => {
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialogRef.current?.querySelector('button')?.focus()
    return () => returnFocus.current?.focus()
  }, [])

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onDecline()
      return
    }
    if (event.key !== 'Tab') return
    const buttons = dialogRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
    if (!buttons?.length) return
    const first = buttons[0]
    const last = buttons[buttons.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  return (
    <div className="invite-backdrop" onMouseDown={onDecline} role="presentation">
      <div
        aria-describedby="invite-dialog-description invite-dialog-link"
        aria-labelledby="invite-dialog-title"
        aria-modal="true"
        className="invite-dialog"
        onKeyDown={handleKeyDown}
        onMouseDown={(event) => event.stopPropagation()}
        ref={dialogRef}
        role="dialog"
      >
        <h2 id="invite-dialog-title">Join classroom from this invitation?</h2>
        <p id="invite-dialog-description">Wormie was opened with a classroom invitation. Joining shares your account email with the classroom's teacher.</p>
        <code id="invite-dialog-link">{inviteLink}</code>
        <p className="invite-caution">Only join classrooms from people you know and trust.</p>
        <div className="invite-actions">
          <button onClick={onDecline} type="button">Decline</button>
          <button className="invite-confirm" disabled={busy} onClick={onConfirm} type="button">
            {busy ? 'Joining…' : 'Join classroom'}
          </button>
        </div>
      </div>
    </div>
  )
}

function SettingsSidebar(): React.JSX.Element {
  const passingScore = useWorkbench((state) => state.passingScore)
  const setPassingScore = useWorkbench((state) => state.setPassingScore)
  const addOutput = useWorkbench((state) => state.addOutput)
  const [provider, setProvider] = useState<AgentProvider>('openai-compatible')
  const [model, setModel] = useState('gpt-5.4-mini')
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1')
  const [apiKey, setApiKey] = useState('')
  const [savedConfig, setSavedConfig] = useState<AgentConfig | null>(null)
  const [codexAccount, setCodexAccount] = useState<CodexAccountStatus | null>(null)

  const loadCodexAccount = useCallback(() => window.desktop.getCodexAccount().then((status) => {
    setCodexAccount(status)
    return status
  }), [])

  useEffect(() => {
    void window.desktop.getAgentConfig()
      .then((config) => {
        setSavedConfig(config)
        setProvider(config.provider)
        setModel(config.model)
        setBaseUrl(config.baseUrl)
        setPassingScore(config.passingScore)
        if (config.provider === 'codex-account') {
          void loadCodexAccount().catch((error) => addOutput(`Could not check Codex account: ${errorMessage(error)}`))
        }
      })
      .catch((error) => addOutput(`Could not load AI settings: ${errorMessage(error)}`))
  }, [addOutput, loadCodexAccount, setPassingScore])

  const codexStatusMutation = useMutation({
    mutationFn: loadCodexAccount,
    onError: (error) => addOutput(`Could not check Codex account: ${errorMessage(error)}`)
  })

  const connectCodexMutation = useMutation({
    mutationFn: window.desktop.connectCodexAccount,
    onSuccess: (status) => {
      setCodexAccount(status)
      addOutput(`Connected Codex account${status.email ? ` for ${status.email}` : ''}.`)
    },
    onError: (error) => addOutput(`Could not connect Codex account: ${errorMessage(error)}`)
  })

  const saveAgentMutation = useMutation({
    mutationFn: () => window.desktop.saveAgentConfig({ provider, model, baseUrl, apiKey: apiKey || undefined }),
    onSuccess: (config) => {
      setSavedConfig(config)
      setApiKey('')
      addOutput('Saved AI provider settings.')
    },
    onError: (error) => addOutput(`Could not save AI settings: ${errorMessage(error)}`)
  })

  const clearKeyMutation = useMutation({
    mutationFn: () => window.desktop.saveAgentConfig({ provider, model, baseUrl, clearApiKey: true }),
    onSuccess: (config) => {
      setSavedConfig(config)
      setApiKey('')
      addOutput('Removed the stored AI API key.')
    },
    onError: (error) => addOutput(`Could not remove AI key: ${errorMessage(error)}`)
  })

  const codexReady = codexAccount?.connected === true && codexAccount.authMode === 'chatgpt'
  const connectionLabel = provider === 'codex-account'
    ? codexReady ? 'Connected' : codexAccount?.available === false ? 'Unavailable' : 'Sign in required'
    : savedConfig?.hasApiKey ? 'Connected' : 'Key required'

  const selectProvider = (nextProvider: AgentProvider) => {
    setProvider(nextProvider)
    if (nextProvider === 'codex-account') {
      if (provider !== 'codex-account') setModel('')
      codexStatusMutation.mutate()
    } else if (!model.trim()) {
      setModel('gpt-5.4-mini')
    }
  }

  return (
    <aside className="side-panel info-panel">
      <div className="panel-heading"><span>Settings</span><Settings2 size={15} /></div>
      <div className="settings-block">
        <label htmlFor="passing-score"><span>Passing score</span><b>{passingScore}%</b></label>
        <input
          id="passing-score"
          max="100"
          min="60"
          onChange={(event) => {
            const score = Number(event.target.value)
            setPassingScore(score)
            void window.desktop.setAgentPassingScore(score).catch((error) => addOutput(`Could not save passing score: ${errorMessage(error)}`))
          }}
          step="5"
          type="range"
          value={passingScore}
        />
        <p>Code generation unlocks after this threshold.</p>
      </div>
      <div className="settings-block ai-settings">
        <div className="settings-title"><span>AI provider</span><b>{connectionLabel}</b></div>
        <label className="field-label" htmlFor="ai-provider">Connection</label>
        <select id="ai-provider" onChange={(event) => selectProvider(event.target.value as AgentProvider)} value={provider}>
          <option value="openai-compatible">OpenAI-compatible API</option>
          <option value="codex-account">ChatGPT / Codex account</option>
        </select>
        {provider === 'codex-account' ? (
          <>
            <div className="codex-account-card" data-connected={codexReady}>
              <span className="codex-account-dot" />
              <div>
                <b>{codexReady ? codexAccount.email ?? 'ChatGPT account connected' : 'Connect your ChatGPT account'}</b>
                <small>{codexReady
                  ? `${codexAccount.planType ?? 'ChatGPT'} plan · Codex usage`
                  : codexAccount?.error ?? 'A secure browser window will open for official Codex sign-in.'}</small>
              </div>
            </div>
            <label className="field-label" htmlFor="ai-model">Model override · optional</label>
            <input
              id="ai-model"
              onChange={(event) => setModel(event.target.value)}
              placeholder="Use the Codex default"
              spellCheck={false}
              type="text"
              value={model}
            />
            <div className="settings-actions">
              <button
                disabled={connectCodexMutation.isPending || codexStatusMutation.isPending || codexReady}
                onClick={() => connectCodexMutation.mutate()}
                type="button"
              >
                {connectCodexMutation.isPending ? 'Waiting for sign-in…' : codexReady ? 'Account connected' : 'Connect ChatGPT'}
              </button>
              <button
                disabled={saveAgentMutation.isPending || !codexReady}
                onClick={() => saveAgentMutation.mutate()}
                type="button"
              >Use Codex</button>
            </div>
            <button
              className="settings-link-button"
              disabled={codexStatusMutation.isPending}
              onClick={() => codexStatusMutation.mutate()}
              type="button"
            >Refresh account status</button>
            <p>Uses your ChatGPT plan's Codex allowance through the official bundled runtime. It does not turn your ChatGPT login into an API key.</p>
            <p>Wormie runs Codex in an isolated, read-only profile with tools, browsing, MCP, and shell access disabled.</p>
          </>
        ) : (
          <>
            <label className="field-label" htmlFor="ai-model">Model ID</label>
            <input id="ai-model" onChange={(event) => setModel(event.target.value)} spellCheck={false} type="text" value={model} />
            <label className="field-label" htmlFor="ai-base-url">Base URL</label>
            <input id="ai-base-url" onChange={(event) => setBaseUrl(event.target.value)} spellCheck={false} type="url" value={baseUrl} />
            <label className="field-label" htmlFor="ai-key">API key</label>
            <input
              autoComplete="off"
              id="ai-key"
              onChange={(event) => setApiKey(event.target.value)}
              placeholder={savedConfig?.hasApiKey ? 'Stored securely · enter to replace' : 'Paste a provider key'}
              spellCheck={false}
              type="password"
              value={apiKey}
            />
            <div className="settings-actions">
              <button disabled={saveAgentMutation.isPending || !model.trim() || !baseUrl.trim()} onClick={() => saveAgentMutation.mutate()} type="button">Save provider</button>
              {savedConfig?.hasApiKey && <button disabled={clearKeyMutation.isPending} onClick={() => clearKeyMutation.mutate()} type="button">Remove key</button>}
            </div>
            <p>
              Keys never enter the renderer. {savedConfig?.keyStorage === 'session'
                ? 'Secure OS storage is unavailable, so this key lasts only until the app closes.'
                : 'When available, the OS credential encryption service protects the stored key.'}
            </p>
            <p>Custom providers must expose an OpenAI-compatible <code>/chat/completions</code> API. Local HTTP is allowed only on loopback.</p>
          </>
        )}
      </div>
      <UnderstandingSettings />
    </aside>
  )
}
