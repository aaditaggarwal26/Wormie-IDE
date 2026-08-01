import { useEffect, useMemo, useRef, useState } from 'react'
import Editor, { loader, type BeforeMount } from '@monaco-editor/react'
import { DoorOpen, FileText, FolderGit2, FolderOpen, History, LoaderCircle, PackageOpen, Save, Sparkles, X } from 'lucide-react'
import * as monaco from 'monaco-editor'
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker'
import cssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker'
import htmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker'
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker'
import type { RecentWorkspace } from '@shared/contracts'
import { useWorkbench, type EditorDocument } from '@/store/workbench'
import { AgentDiffReview } from '@/components/AgentDiffReview'
import { markersToProblems, nextTabIndex, relativeTime } from '@/components/workbenchViewModel'
import { SafeRenameDialog } from '@/components/SafeRenameDialog'
import { useTypeScriptProject } from '@/typescript/useTypeScriptProject'
import { useSafeRename } from '@/typescript/useSafeRename'
import { fileUriToPath, isWorkspaceFilePath, workspacePathToFileUri } from '@/typescript/fileUri'
import './EditorPane.css'

const monacoScope = self as typeof self & { MonacoEnvironment: monaco.Environment }

monacoScope.MonacoEnvironment = {
  getWorker(_moduleId: string, label: string) {
    if (label === 'json') return new jsonWorker()
    if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker()
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker()
    if (label === 'typescript' || label === 'javascript') return new tsWorker()
    return new editorWorker()
  }
}

loader.config({ monaco })
let languageFeaturesConfigured = false

type EditorPaneProps = {
  hasWorkspace: boolean
  cloneError: string | null
  cloning: boolean
  classroomError: string | null
  importingAssignment: boolean
  joiningClassroom: boolean
  openingFile: boolean
  recents: RecentWorkspace[]
  saving: boolean
  suggestedFileName: string | null
  onCloneRepository: (remoteUrl: string) => void
  onImportAssignment: () => void
  onJoinClassroom: (invite: string) => void
  onOpenRecent: (path: string) => void
  onOpenSuggestedFile: () => void
  onOpenWorkspace: () => void
  onSave: () => void
  onCloseDocument?: (filePath: string) => void
  onEditorBlur?: (filePath: string) => void
  onOpenFile?: (filePath: string, line: number) => void
}

export const configureEditor: BeforeMount = (monaco) => {
  if (!languageFeaturesConfigured) {
    languageFeaturesConfigured = true
    const compilerOptions: monaco.languages.typescript.CompilerOptions = {
      allowJs: true,
      allowNonTsExtensions: true,
      allowSyntheticDefaultImports: true,
      esModuleInterop: true,
      jsx: monaco.languages.typescript.JsxEmit.ReactJSX,
      module: monaco.languages.typescript.ModuleKind.ESNext,
      moduleResolution: monaco.languages.typescript.ModuleResolutionKind.NodeJs,
      noEmit: true,
      resolveJsonModule: true,
      target: monaco.languages.typescript.ScriptTarget.ESNext
    }
    const inlayHints: monaco.languages.typescript.InlayHintsOptions = {
      includeInlayEnumMemberValueHints: true,
      includeInlayFunctionLikeReturnTypeHints: true,
      includeInlayParameterNameHints: 'literals',
      includeInlayParameterNameHintsWhenArgumentMatchesName: false,
      includeInlayVariableTypeHints: false
    }
    for (const defaults of [monaco.languages.typescript.typescriptDefaults, monaco.languages.typescript.javascriptDefaults]) {
      defaults.setCompilerOptions(compilerOptions)
      defaults.setDiagnosticsOptions({ noSemanticValidation: false, noSyntaxValidation: false, noSuggestionDiagnostics: false, onlyVisible: false })
      defaults.setEagerModelSync(true)
      defaults.setInlayHintsOptions(inlayHints)
    }
    for (const language of ['typescript', 'javascript']) {
      monaco.languages.registerRenameProvider(language, {
        provideRenameEdits: () => ({ edits: [], rejectReason: 'Use Wormie Safe Rename (F2) to preview workspace edits.' }),
        resolveRenameLocation: (model, position) => {
          const word = model.getWordAtPosition(position)
          return {
            range: word ? new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn) : new monaco.Range(position.lineNumber, position.column, position.lineNumber, position.column),
            text: word?.word ?? '',
            rejectReason: 'Use Wormie Safe Rename (F2) to preview workspace edits.'
          }
        }
      })
    }
  }
  monaco.editor.defineTheme('wormie-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '6a9955', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'c586c0' },
      { token: 'string', foreground: 'ce9178' },
      { token: 'number', foreground: 'b5cea8' },
      { token: 'type', foreground: '4ec9b0' }
    ],
    colors: {
      'editor.background': '#1e1e1e',
      'editor.foreground': '#d4d4d4',
      'editor.lineHighlightBackground': '#242424',
      'editor.selectionBackground': '#264f78',
      'editorCursor.foreground': '#79a8d8',
      'editorLineNumber.foreground': '#858585',
      'editorLineNumber.activeForeground': '#c6c6c6',
      'editorIndentGuide.background1': '#303030',
      'editorIndentGuide.activeBackground1': '#505050',
      'diffEditor.insertedLineBackground': '#1f3d2a66',
      'diffEditor.insertedTextBackground': '#37664277',
      'diffEditor.removedLineBackground': '#4b252566',
      'diffEditor.removedTextBackground': '#7a3e3e77',
      'diffEditor.diagonalFill': '#252526',
      'diffEditorGutter.insertedLineBackground': '#315c3b',
      'diffEditorGutter.removedLineBackground': '#6b3838'
    }
  })
}

export function EditorPane({
  hasWorkspace,
  cloneError,
  cloning,
  classroomError,
  importingAssignment,
  joiningClassroom,
  openingFile,
  recents,
  saving,
  suggestedFileName,
  onCloneRepository,
  onImportAssignment,
  onJoinClassroom,
  onOpenRecent,
  onOpenSuggestedFile,
  onOpenWorkspace,
  onSave,
  onCloseDocument,
  onEditorBlur,
  onOpenFile
}: EditorPaneProps): React.JSX.Element {
  useTypeScriptProject()
  const [cloneOpen, setCloneOpen] = useState(false)
  const [cloneUrl, setCloneUrl] = useState('')
  const [joinOpen, setJoinOpen] = useState(false)
  const [classroomInvite, setClassroomInvite] = useState('')
  const documents = useWorkbench((state) => state.documents)
  const activePath = useWorkbench((state) => state.activePath)
  const setActivePath = useWorkbench((state) => state.setActivePath)
  const closeDocument = useWorkbench((state) => state.closeDocument)
  const updateDocument = useWorkbench((state) => state.updateDocument)
  const revealLine = useWorkbench((state) => state.revealLine)
  const consumeRevealLine = useWorkbench((state) => state.consumeRevealLine)
  const setCursorPosition = useWorkbench((state) => state.setCursorPosition)
  const setProblems = useWorkbench((state) => state.setProblems)
  const setDocumentView = useWorkbench((state) => state.setDocumentView)
  const proposalReview = useWorkbench((state) => state.proposalReview)
  const openProposalFile = useWorkbench((state) => state.openProposalFile)
  const updateProposalReviewFile = useWorkbench((state) => state.updateProposalReviewFile)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const editorContainerRef = useRef<HTMLDivElement | null>(null)
  const safeRename = useSafeRename(editorRef)
  const activeDocument = documents.find((document) => document.path === activePath)
  const activeReviewFile = proposalReview?.files.find((file) => file.absolutePath === activePath)
  // Models are created from the file URI handed to <Editor path>, so map marker resources back
  // through the same transform; comparing fsPath to document.path directly breaks on Windows
  // drive-letter paths, where Uri.parse treats "C" as a scheme.
  const documentPathsByUri = useMemo(
    () => new Map(documents.map((document) => [
      monaco.Uri.parse(workspacePathToFileUri(document.path, window.desktop.platform)).toString(),
      document.path
    ])),
    [documents]
  )

  useEffect(() => {
    const rename = () => { void safeRename.begin() }
    const runAction = (event: Event) => {
      const actionId = (event as CustomEvent<string>).detail
      if (actionId) void editorRef.current?.getAction(actionId)?.run()
    }
    window.addEventListener('wormie:rename-symbol', rename)
    window.addEventListener('wormie:editor-action', runAction)
    return () => {
      window.removeEventListener('wormie:rename-symbol', rename)
      window.removeEventListener('wormie:editor-action', runAction)
    }
  }, [safeRename.begin])

  useEffect(() => {
    const openPaths = new Set(documentPathsByUri.values())
    const pushMarkers = () => {
      setProblems(markersToProblems(
        monaco.editor.getModelMarkers({}).map((marker) => ({
          path: documentPathsByUri.get(marker.resource.toString()) ?? marker.resource.fsPath,
          message: marker.message,
          severity: marker.severity,
          startLineNumber: marker.startLineNumber,
          startColumn: marker.startColumn
        })),
        openPaths
      ))
    }
    pushMarkers()
    const subscription = monaco.editor.onDidChangeMarkers(pushMarkers)
    return () => subscription.dispose()
  }, [documentPathsByUri, setProblems])

  const requestClose = (document: EditorDocument) => {
    if (proposalReview?.files.some((file) => file.absolutePath === document.path)) return
    // App owns the dirty-file prompt when it wires onCloseDocument; otherwise confirm here.
    if (onCloseDocument) return onCloseDocument(document.path)
    if (document.content !== document.savedContent && !window.confirm(`Discard unsaved changes to ${document.name}?`)) return
    closeDocument(document.path)
  }

  const handleTabListKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const currentIndex = documents.findIndex((document) => document.path === activePath)
    const targetIndex = nextTabIndex(event.key, currentIndex, documents.length)
    if (targetIndex === null || targetIndex === currentIndex) return
    event.preventDefault()
    setActivePath(documents[targetIndex].path)
    const tabs = event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')
    tabs[targetIndex]?.focus()
  }

  useEffect(() => {
    const container = editorContainerRef.current
    if (!container || activeReviewFile) return
    let layoutFrame: number | null = null

    const scheduleLayout = () => {
      if (layoutFrame !== null) return
      layoutFrame = requestAnimationFrame(() => {
        layoutFrame = null
        const width = container.clientWidth
        const height = container.clientHeight
        if (width > 0 && height > 0) editorRef.current?.layout({ width, height })
      })
    }

    const observer = new ResizeObserver(scheduleLayout)
    observer.observe(container)
    scheduleLayout()
    return () => {
      observer.disconnect()
      if (layoutFrame !== null) cancelAnimationFrame(layoutFrame)
    }
  }, [activePath, activeReviewFile])

  useEffect(() => {
    if (!revealLine || !editorRef.current) return
    requestAnimationFrame(() => {
      editorRef.current?.setPosition({ lineNumber: revealLine, column: 1 })
      editorRef.current?.revealLineInCenter(revealLine)
      editorRef.current?.focus()
      consumeRevealLine()
    })
  }, [activePath, consumeRevealLine, revealLine])

  useEffect(() => {
    if (!activePath || activeReviewFile || !editorRef.current) return
    const view = useWorkbench.getState().documents.find((document) => document.path === activePath)?.view
    if (!view) return
    requestAnimationFrame(() => {
      editorRef.current?.setPosition({ lineNumber: view.line, column: view.column })
      editorRef.current?.setScrollPosition({ scrollTop: view.scrollTop, scrollLeft: view.scrollLeft })
    })
  }, [activePath, activeReviewFile])

  if (!activeDocument) {
    return (
      <main className="editor-pane welcome-pane">
        <div className="welcome-card">
          <div className="welcome-brand">
            <h1>Wormie</h1>
            <p>Understand first. Generate second.</p>
          </div>
          {hasWorkspace ? (
            <button
              className="welcome-action"
              disabled={!suggestedFileName || openingFile}
              onClick={onOpenSuggestedFile}
              type="button"
            >
              <FileText size={17} />
              {openingFile ? 'Opening...' : suggestedFileName ? `Open ${suggestedFileName}` : 'No text files found'}
            </button>
          ) : (
            <div className="welcome-actions">
              <button className="welcome-action" onClick={onOpenWorkspace} type="button">
                <FolderOpen size={17} /> Open project
              </button>
              <button className="welcome-action welcome-action-secondary" onClick={() => { setJoinOpen(false); setCloneOpen((open) => !open) }} type="button">
                <FolderGit2 size={17} /> Clone repository
              </button>
              <button className="welcome-action welcome-action-secondary" onClick={() => { setCloneOpen(false); setJoinOpen((open) => !open) }} type="button">
                <DoorOpen size={17} /> Join classroom
              </button>
              <button className="welcome-action welcome-action-secondary" disabled={importingAssignment} onClick={onImportAssignment} type="button">
                {importingAssignment ? <LoaderCircle className="spin" size={17} /> : <PackageOpen size={17} />} Import assignment
              </button>
            </div>
          )}
          {!hasWorkspace && cloneOpen && (
            <form className="welcome-inline-form" onSubmit={(event) => {
              event.preventDefault()
              if (cloneUrl.trim() && !cloning) onCloneRepository(cloneUrl)
            }}>
              <label htmlFor="clone-repository-url">Repository URL</label>
              <div>
                <input
                  autoFocus
                  disabled={cloning}
                  id="clone-repository-url"
                  onChange={(event) => setCloneUrl(event.target.value)}
                  placeholder="https://github.com/owner/repository.git"
                  spellCheck={false}
                  type="text"
                  value={cloneUrl}
                />
                <button disabled={cloning || !cloneUrl.trim()} type="submit">
                  {cloning ? <LoaderCircle className="spin" size={15} /> : 'Clone'}
                </button>
              </div>
              {cloneError && <p role="alert">{cloneError}</p>}
            </form>
          )}
          {!hasWorkspace && joinOpen && (
            <form className="welcome-inline-form" onSubmit={(event) => {
              event.preventDefault()
              if (classroomInvite.trim() && !joiningClassroom) onJoinClassroom(classroomInvite)
            }}>
              <label htmlFor="classroom-invite">Classroom invite</label>
              <div>
                <input
                  autoFocus
                  disabled={joiningClassroom}
                  id="classroom-invite"
                  onChange={(event) => setClassroomInvite(event.target.value)}
                  placeholder="wormie://join/... or invite code"
                  spellCheck={false}
                  type="text"
                  value={classroomInvite}
                />
                <button disabled={joiningClassroom || !classroomInvite.trim()} type="submit">
                  {joiningClassroom ? <LoaderCircle className="spin" size={15} /> : 'Join'}
                </button>
              </div>
              {classroomError && <p role="alert">{classroomError}</p>}
            </form>
          )}
          {!hasWorkspace && recents.length > 0 && (
            <section className="welcome-recents">
              <h2 id="welcome-recents-heading">Open recent</h2>
              <ul aria-labelledby="welcome-recents-heading">
                {recents.slice(0, 6).map((recent) => (
                  <li key={recent.path}>
                    <button className="welcome-recent" onClick={() => onOpenRecent(recent.path)} title={recent.path} type="button">
                      <History size={14} />
                      <span className="welcome-recent-name">{recent.name}</span>
                      <span className="welcome-recent-path">{recent.path}</span>
                      <span className="welcome-recent-time">{relativeTime(recent.openedAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </main>
    )
  }

  return (
    <main className="editor-pane">
      <div className="editor-tabs">
        <div aria-label="Open files" className="tabs-scroll" onKeyDown={handleTabListKeyDown} role="tablist">
          {documents.map((document) => {
            const dirty = document.content !== document.savedContent
            const reviewFile = proposalReview?.files.find((file) => file.absolutePath === document.path)
            const active = document.path === activePath
            return (
              <div
                aria-controls="editor-tabpanel"
                aria-selected={active}
                className="editor-tab"
                data-active={active}
                data-review={Boolean(reviewFile)}
                key={document.path}
                onAuxClick={(event) => {
                  if (event.button === 1) requestClose(document)
                }}
                onClick={() => setActivePath(document.path)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setActivePath(document.path)
                  } else if (event.key === 'Delete') {
                    event.preventDefault()
                    requestClose(document)
                  }
                }}
                onMouseDown={(event) => {
                  if (event.button === 1) event.preventDefault()
                }}
                role="tab"
                tabIndex={active ? 0 : -1}
              >
                <FileCode2Icon />
                <span>{document.name}</span>
                {reviewFile ? (
                  <span className="review-dot" title={reviewFile.pendingBlocks === 0 ? 'AI changes reviewed' : 'AI changes pending review'}><Sparkles size={10} /></span>
                ) : (
                  <>
                    {dirty && <span className="dirty-dot" title="Unsaved changes" />}
                    <button
                      aria-label={`Close ${document.name}`}
                      className="tab-close"
                      onClick={(event) => {
                        event.stopPropagation()
                        requestClose(document)
                      }}
                      tabIndex={-1}
                      type="button"
                    ><X size={12} /></button>
                  </>
                )}
              </div>
            )
          })}
        </div>
        <button className="save-button" disabled={saving || Boolean(activeReviewFile)} onClick={onSave} title={activeReviewFile ? 'Resolve AI changes before saving' : 'Save file'} type="button">
          <Save size={14} />
        </button>
      </div>
      <div className="breadcrumb-bar">
        {activeDocument.path.split(/[\\/]/).slice(-3).map((part, index) => (
          <span key={`${part}-${index}`}>{part}</span>
        ))}
      </div>
      <div aria-label={activeDocument.name} className="monaco-wrap" id="editor-tabpanel" ref={editorContainerRef} role="tabpanel">
        {activeReviewFile && proposalReview ? (
          <AgentDiffReview
            beforeMount={configureEditor}
            file={activeReviewFile}
            key={`${proposalReview.proposalId}:${activeReviewFile.relativePath}`}
            onPendingBlocksChange={(pendingBlocks) => {
              updateProposalReviewFile(activeReviewFile.relativePath, { pendingBlocks })
              if (pendingBlocks !== 0) return
              const next = useWorkbench.getState().proposalReview?.files.find((file) =>
                file.relativePath !== activeReviewFile.relativePath && file.pendingBlocks !== 0
              )
              if (next) queueMicrotask(() => openProposalFile(next.relativePath))
            }}
            onResolveBlock={(update) => updateProposalReviewFile(activeReviewFile.relativePath, update)}
            proposalId={proposalReview.proposalId}
          />
        ) : (
          <Editor
            beforeMount={configureEditor}
            language={activeDocument.language}
            onChange={(value) => updateDocument(activeDocument.path, value ?? '')}
            onMount={(mountedEditor) => {
              editorRef.current = mountedEditor
              const opener = monaco.editor.registerEditorOpener({
                openCodeEditor: (_source, resource, selectionOrPosition) => {
                  const workspaceRoot = useWorkbench.getState().workspace?.rootPath
                  if (!workspaceRoot || resource.scheme !== 'file' || !onOpenFile) return false
                  const filePath = fileUriToPath(resource.toString(), window.desktop.platform)
                  if (!isWorkspaceFilePath(workspaceRoot, filePath, window.desktop.platform)) return false
                  const line = selectionOrPosition
                    ? ('startLineNumber' in selectionOrPosition ? selectionOrPosition.startLineNumber : selectionOrPosition.lineNumber)
                    : 1
                  onOpenFile(filePath, line)
                  return true
                }
              })
              const container = editorContainerRef.current
              if (container?.clientWidth && container.clientHeight) {
                mountedEditor.layout({ width: container.clientWidth, height: container.clientHeight })
              }
              const restoredView = useWorkbench.getState().documents.find((document) => document.path === useWorkbench.getState().activePath)?.view
              if (restoredView) {
                mountedEditor.setPosition({ lineNumber: restoredView.line, column: restoredView.column })
                mountedEditor.setScrollPosition({ scrollTop: restoredView.scrollTop, scrollLeft: restoredView.scrollLeft })
              }
              mountedEditor.onDidDispose(() => {
                opener.dispose()
                if (editorRef.current === mountedEditor) editorRef.current = null
              })
              mountedEditor.onDidChangeCursorPosition(({ position }) => {
                setCursorPosition(position.lineNumber, position.column)
              })
              mountedEditor.onDidScrollChange(({ scrollTop, scrollLeft }) => {
                const filePath = useWorkbench.getState().activePath
                if (filePath) setDocumentView(filePath, { scrollTop, scrollLeft })
              })
              mountedEditor.onDidBlurEditorText(() => {
                const filePath = useWorkbench.getState().activePath
                if (filePath) onEditorBlur?.(filePath)
              })
            }}
            options={{
              automaticLayout: false,
              bracketPairColorization: { enabled: true },
              cursorBlinking: 'smooth',
              cursorSmoothCaretAnimation: 'on',
              fontFamily: 'ui-monospace, "Cascadia Code", "SF Mono", Menlo, Consolas, monospace',
              fontLigatures: true,
              fontSize: 13,
              inlayHints: { enabled: 'on' },
              lineHeight: 21,
              minimap: { enabled: true, scale: 0.8 },
              padding: { top: 14 },
              renderLineHighlight: 'all',
              'semanticHighlighting.enabled': true,
              scrollBeyondLastLine: false,
              smoothScrolling: true
            }}
            path={workspacePathToFileUri(activeDocument.path, window.desktop.platform)}
            theme="wormie-dark"
            value={activeDocument.content}
          />
        )}
      </div>
      {safeRename.state && (
        <SafeRenameDialog
          onApply={() => void safeRename.apply()}
          onClose={safeRename.close}
          onPreview={(newName) => void safeRename.preview(newName)}
          onSetNewName={safeRename.setNewName}
          onToggleFile={safeRename.toggleFile}
          state={safeRename.state}
        />
      )}
    </main>
  )
}

function FileCode2Icon(): React.JSX.Element {
  return <span className="tab-file-icon">&lt;/&gt;</span>
}
