import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useMutation } from '@tanstack/react-query'
import { DiffEditor, type BeforeMount } from '@monaco-editor/react'
import {
  FileCode,
  FolderGit2,
  GitBranch,
  GitCompare,
  LoaderCircle,
  Minus,
  Plus,
  RefreshCw,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
  Undo2,
  X
} from 'lucide-react'
import { UnderstandingQuiz } from '@/components/UnderstandingQuiz'
import { resolveSourcePath } from '@/components/understandingQuizModel'
import { languageForPath } from '@/components/proposalReviewModel'
import { splitChanges, type ChangeEntry } from '@/components/sourceControlModel'
import { reloadCleanDocumentsFromDisk, useWorkbench } from '@/store/workbench'
import type { GitFileDiff, GitStatusSnapshot, StagedChangeAnalysis, WorkspaceSnapshot } from '@shared/contracts'
import './SourceControlPanel.css'

type SourceControlPanelProps = {
  workspace: WorkspaceSnapshot | null
  status: GitStatusSnapshot | null
  busy: boolean
  error: string | null
  onRefresh: () => void
  onOpenFile: (filePath: string) => void
  onTrustRepository: (repositoryRoot: string) => void
  trustingRoot: string | null
}

type FileAction = 'stage' | 'unstage' | 'discard'

type DiffTarget = { path: string; staged: boolean }

const configureDiffEditor: BeforeMount = (monaco) => {
  monaco.editor.defineTheme('wormie-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '66736d', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'e7a96b' },
      { token: 'string', foreground: 'a9c98f' },
      { token: 'number', foreground: 'dfc879' },
      { token: 'type', foreground: '8fb8c9' }
    ],
    colors: {
      'editor.background': '#0d1012',
      'editor.foreground': '#c7cec9',
      'editor.lineHighlightBackground': '#151a1d',
      'editor.selectionBackground': '#314335aa',
      'editorCursor.foreground': '#dce873',
      'editorLineNumber.foreground': '#465057',
      'editorLineNumber.activeForeground': '#9ba59f',
      'editorIndentGuide.background1': '#1e2528',
      'editorIndentGuide.activeBackground1': '#364044',
      'diffEditor.insertedLineBackground': '#24351f88',
      'diffEditor.insertedTextBackground': '#3f632b88',
      'diffEditor.removedLineBackground': '#3a211c88',
      'diffEditor.removedTextBackground': '#6a342888',
      'diffEditor.diagonalFill': '#171c1e',
      'diffEditorGutter.insertedLineBackground': '#2f4b25',
      'diffEditorGutter.removedLineBackground': '#593027'
    }
  })
}

export function SourceControlPanel({
  workspace,
  status,
  busy,
  error,
  onRefresh,
  onOpenFile,
  onTrustRepository,
  trustingRoot
}: SourceControlPanelProps): React.JSX.Element {
  const [selectedRoot, setSelectedRoot] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [analysis, setAnalysis] = useState<StagedChangeAnalysis | null>(null)
  const [statusOverride, setStatusOverride] = useState<GitStatusSnapshot | null>(null)
  const [diffTarget, setDiffTarget] = useState<DiffTarget | null>(null)
  const diffReturnFocus = useRef<HTMLElement | null>(null)
  const addOutput = useWorkbench((state) => state.addOutput)

  useEffect(() => { setStatusOverride(null) }, [status])

  const effectiveStatus = statusOverride ?? status
  const repositories = effectiveStatus?.repositories ?? []
  const problems = effectiveStatus?.problems ?? []
  const selectedRepository = repositories.find((repository) => repository.rootPath === selectedRoot) ?? repositories[0]

  useEffect(() => {
    if (!repositories.some((repository) => repository.rootPath === selectedRoot)) {
      setSelectedRoot(repositories[0]?.rootPath ?? null)
    }
  }, [effectiveStatus, selectedRoot])

  useEffect(() => { setAnalysis(null) }, [selectedRepository?.rootPath, selectedRepository?.files.map((file) => `${file.path}:${file.index}`).join('|')])
  useEffect(() => { setDiffTarget(null) }, [selectedRepository?.rootPath])

  const analyzeMutation = useMutation<StagedChangeAnalysis, Error, boolean>({
    mutationFn: (forceNew = false) => window.desktop.analyzeStagedChange(selectedRepository!.rootPath, forceNew),
    onSuccess: setAnalysis,
    onError: (cause) => addOutput(`Could not analyze staged changes: ${cause instanceof Error ? cause.message : 'Unknown error'}`)
  })

  const commitMutation = useMutation({
    mutationFn: () => window.desktop.commitStagedChange({ repositoryRoot: selectedRepository!.rootPath, message }),
    onSuccess: (result) => {
      addOutput(`Created commit ${result.commit.slice(0, 8)} · ${result.summary}.`)
      setMessage(''); setAnalysis(null); onRefresh()
    },
    onError: (cause) => addOutput(`Could not create commit: ${cause instanceof Error ? cause.message : 'Unknown error'}`)
  })

  const fileActionMutation = useMutation<GitStatusSnapshot, Error, { action: FileAction; paths: string[] }>({
    mutationFn: ({ action, paths }) => {
      const request = { repositoryRoot: selectedRepository!.rootPath, paths }
      if (action === 'stage') return window.desktop.stageGitFiles(request)
      if (action === 'unstage') return window.desktop.unstageGitFiles(request)
      return window.desktop.discardGitFiles(request)
    },
    onSuccess: (snapshot, { action }) => {
      setStatusOverride(snapshot)
      // Discard rewrites the working tree; refresh open editor buffers so a later save
      // does not write the discarded content back.
      if (action === 'discard') void reloadCleanDocumentsFromDisk()
    },
    onError: (cause, { action }) => addOutput(`Could not ${action} changes: ${cause instanceof Error ? cause.message : 'Unknown error'}`)
  })

  const closeDiff = (): void => {
    setDiffTarget(null)
    diffReturnFocus.current?.focus()
    diffReturnFocus.current = null
  }

  const diffMutation = useMutation<GitFileDiff, Error, DiffTarget>({
    mutationFn: (target) => window.desktop.getGitDiff({ repositoryRoot: selectedRepository!.rootPath, path: target.path, staged: target.staged }),
    onError: (cause) => {
      closeDiff()
      addOutput(`Could not load the diff: ${cause instanceof Error ? cause.message : 'Unknown error'}`)
    }
  })

  const openDiff = (target: DiffTarget): void => {
    diffReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setDiffTarget(target)
    diffMutation.mutate(target)
  }

  const { staged, unstaged } = selectedRepository ? splitChanges(selectedRepository.files) : { staged: [], unstaged: [] }
  const stagedCount = staged.length
  const commitUnlocked = Boolean(analysis) && (!analysis!.significance.quizRequired || analysis!.gate?.unlocked)
  const mutating = fileActionMutation.isPending
  const diff = diffTarget && !diffMutation.isPending && diffMutation.data?.path === diffTarget.path ? diffMutation.data : null

  const renderSection = (title: string, entries: ChangeEntry[], sectionStaged: boolean): React.JSX.Element => (
    <section aria-label={`${title} (${entries.length})`} className="scm-section">
      <div className="scm-heading">
        <span>{title}</span>
        <b>{entries.length}</b>
        <span className="scm-heading-actions">
          <button
            aria-label={sectionStaged ? 'Unstage all changes' : 'Stage all changes'}
            disabled={mutating}
            onClick={() => fileActionMutation.mutate({ action: sectionStaged ? 'unstage' : 'stage', paths: entries.map((entry) => entry.file.path) })}
            title={sectionStaged ? 'Unstage all changes' : 'Stage all changes'}
            type="button"
          >
            {sectionStaged ? <Minus size={12} /> : <Plus size={12} />}
          </button>
        </span>
      </div>
      <ul className="scm-list">
        {entries.map((entry) => (
          <li className="scm-row" key={`${sectionStaged ? 'staged' : 'unstaged'}:${entry.file.path}`}>
            <button
              className="scm-row-open"
              onClick={() => openDiff({ path: entry.file.path, staged: sectionStaged })}
              title={`Show ${sectionStaged ? 'staged' : 'unstaged'} diff for ${entry.file.path}`}
              type="button"
            >
              <span>{entry.file.path}</span>
            </button>
            <span className="scm-row-actions">
              <button
                aria-label={`Open ${entry.file.path} in the editor`}
                onClick={() => onOpenFile(entry.file.absolutePath)}
                title="Open file"
                type="button"
              >
                <FileCode size={13} />
              </button>
              {!sectionStaged && (
                <button
                  aria-label={`Discard changes in ${entry.file.path}`}
                  className="scm-danger"
                  disabled={mutating}
                  onClick={() => fileActionMutation.mutate({ action: 'discard', paths: [entry.file.path] })}
                  title="Discard changes"
                  type="button"
                >
                  <Undo2 size={13} />
                </button>
              )}
              <button
                aria-label={sectionStaged ? `Unstage ${entry.file.path}` : `Stage ${entry.file.path}`}
                disabled={mutating}
                onClick={() => fileActionMutation.mutate({ action: sectionStaged ? 'unstage' : 'stage', paths: [entry.file.path] })}
                title={sectionStaged ? 'Unstage change' : 'Stage change'}
                type="button"
              >
                {sectionStaged ? <Minus size={13} /> : <Plus size={13} />}
              </button>
            </span>
            <code className="scm-glyph" data-kind={entry.glyph.kind} title={entry.glyph.label}>{entry.glyph.glyph}</code>
          </li>
        ))}
      </ul>
    </section>
  )

  return (
    <aside className="side-panel source-panel">
      <div className="panel-heading">
        <span>Source Control</span>
        <button disabled={!workspace || busy} onClick={onRefresh} title="Detect repositories again" type="button">
          <RefreshCw className={busy ? 'spin' : ''} size={14} />
        </button>
      </div>

      {!workspace && <div className="panel-message">Open a workspace to detect Git repositories.</div>}
      {workspace && busy && !effectiveStatus && !error && <div className="panel-message">Detecting repositories...</div>}
      {workspace && error && (
        <div className="git-problem-card" role="alert">
          <ShieldAlert size={18} />
          <div><strong>Git status unavailable</strong><p>{error}</p></div>
          <button disabled={busy} onClick={onRefresh} type="button"><RefreshCw className={busy ? 'spin' : ''} size={12} /> Try again</button>
        </div>
      )}
      {problems.map((problem) => {
        const trusting = trustingRoot === problem.rootPath
        return (
          <div className="git-problem-card" data-kind={problem.kind} key={problem.rootPath} role="alert">
            <ShieldAlert size={18} />
            <div>
              <strong>{problem.kind === 'unsafe-ownership' ? 'Repository trust required' : 'Repository unavailable'}</strong>
              <p>{problem.message}</p>
              <code>{problem.relativePath === '.' ? problem.name : problem.relativePath}</code>
            </div>
            {problem.kind === 'unsafe-ownership'
              ? <button disabled={busy} onClick={() => onTrustRepository(problem.rootPath)} type="button">{trusting ? <LoaderCircle className="spin" size={12} /> : <ShieldCheck size={12} />} {trusting ? 'Trusting...' : 'Trust and retry'}</button>
              : <button disabled={busy} onClick={onRefresh} type="button"><RefreshCw className={busy ? 'spin' : ''} size={12} /> Try again</button>}
          </div>
        )
      })}
      {effectiveStatus && repositories.length === 0 && problems.length === 0 && (
        <div className="repository-empty">
          <FolderGit2 size={22} />
          <strong>No Git repositories found</strong>
          <span>Checked the workspace and nested folders up to five levels deep.</span>
        </div>
      )}

      {repositories.length > 0 && (
        <>
          <div className="repositories-heading"><span>Repositories</span><b>{repositories.length}</b></div>
          <div className="repository-list">
            {repositories.map((repository) => (
              <button
                data-active={selectedRepository?.rootPath === repository.rootPath}
                key={repository.rootPath}
                onClick={() => setSelectedRoot(repository.rootPath)}
                type="button"
              >
                <FolderGit2 size={13} />
                <span>{repository.relativePath === '.' ? repository.name : repository.relativePath}</span>
                <code>{repository.files.length}</code>
              </button>
            ))}
          </div>
        </>
      )}

      {selectedRepository && (
        <>
          <div className="branch-summary">
            <GitBranch size={14} />
            <strong>{selectedRepository.branch ?? 'Detached HEAD'}</strong>
            {(selectedRepository.ahead > 0 || selectedRepository.behind > 0) && (
              <span>{selectedRepository.ahead} up / {selectedRepository.behind} down</span>
            )}
          </div>
          {(fileActionMutation.error || diffMutation.error) && (
            <div className="git-problem-card" role="alert">
              <ShieldAlert size={18} />
              <div>
                <strong>Git action failed</strong>
                <p>{(fileActionMutation.error ?? diffMutation.error)?.message}</p>
              </div>
            </div>
          )}
          {selectedRepository.files.length === 0 && (
            <div className="scm-clean">
              <ShieldCheck size={18} />
              <strong>Working tree clean</strong>
              <span>No changes to stage or commit.</span>
            </div>
          )}
          {staged.length > 0 && renderSection('Staged', staged, true)}
          {unstaged.length > 0 && renderSection('Changes', unstaged, false)}
          <div className="commit-workflow">
            <label htmlFor="commit-message">Commit message</label>
            <textarea id="commit-message" maxLength={2000} onChange={(event) => setMessage(event.target.value)} placeholder="Describe the staged change…" value={message} />
            {!analysis && <button className="commit-primary" disabled={stagedCount === 0 || analyzeMutation.isPending} onClick={() => analyzeMutation.mutate(false)} type="button">
              {analyzeMutation.isPending ? <LoaderCircle className="spin" size={12} /> : <ScanSearch size={12} />} Analyze {stagedCount} staged file{stagedCount === 1 ? '' : 's'}
            </button>}
            {analysis && <UnderstandingQuiz
              preparation={analysis}
              onGateChange={(gate) => setAnalysis((current) => current ? { ...current, gate, generationError: undefined } : current)}
              onOpenSource={(relativePath) => {
                onOpenFile(resolveSourcePath(selectedRepository.rootPath, relativePath, window.desktop.platform))
              }}
              onRetry={async () => {
                const next = await window.desktop.analyzeStagedChange(selectedRepository.rootPath, true)
                setAnalysis(next)
                return next
              }}
            />}
            {analysis && <button className="commit-primary" disabled={!message.trim() || !commitUnlocked || commitMutation.isPending} onClick={() => commitMutation.mutate()} type="button">
              {commitMutation.isPending ? <LoaderCircle className="spin" size={12} /> : <GitBranch size={12} />}{commitUnlocked ? 'Create commit' : 'Pass check to commit'}
            </button>}
          </div>
        </>
      )}

      {diffTarget && createPortal(
        <div
          aria-label={`Diff for ${diffTarget.path}`}
          aria-modal="true"
          className="scm-diff-overlay"
          onKeyDown={(event) => { if (event.key === 'Escape') closeDiff() }}
          onMouseDown={closeDiff}
          role="dialog"
        >
          <div className="scm-diff-card" onMouseDown={(event) => event.stopPropagation()}>
            <div className="scm-diff-toolbar">
              <GitCompare size={13} />
              <strong>{diffTarget.path}</strong>
              <span>{diffTarget.staged ? 'Staged · HEAD → index' : 'Unstaged · index → working tree'}</span>
              <button aria-label="Close diff" autoFocus onClick={closeDiff} title="Close" type="button"><X size={14} /></button>
            </div>
            {!diff && <div className="scm-diff-status"><LoaderCircle className="spin" size={15} /> Loading diff…</div>}
            {diff?.binary && (
              <div className="scm-diff-status">
                <FileCode size={15} />
                This file is binary or too large to compare here.
              </div>
            )}
            {diff && !diff.binary && (
              <DiffEditor
                beforeMount={configureDiffEditor}
                key={`${selectedRepository?.rootPath ?? ''}:${diffTarget.staged ? 'staged' : 'unstaged'}:${diff.path}`}
                language={languageForPath(diff.path)}
                modified={diff.after}
                modifiedModelPath={`wormie-scm://modified/${diffTarget.staged ? 'staged' : 'unstaged'}/${encodeURIComponent(diff.path)}`}
                options={{
                  automaticLayout: true,
                  diffAlgorithm: 'advanced',
                  enableSplitViewResizing: false,
                  fontFamily: 'ui-monospace, "Cascadia Code", "SF Mono", Menlo, Consolas, monospace',
                  fontLigatures: true,
                  fontSize: 13,
                  hideUnchangedRegions: { enabled: true, contextLineCount: 4, minimumLineCount: 10, revealLineCount: 12 },
                  lineHeight: 21,
                  minimap: { enabled: false },
                  originalEditable: false,
                  readOnly: true,
                  renderGutterMenu: false,
                  renderOverviewRuler: true,
                  renderSideBySide: true,
                  scrollBeyondLastLine: false,
                  smoothScrolling: true
                }}
                original={diff.before}
                originalModelPath={`wormie-scm://original/${diffTarget.staged ? 'staged' : 'unstaged'}/${encodeURIComponent(diff.path)}`}
                theme="wormie-dark"
              />
            )}
          </div>
        </div>,
        document.body
      )}
    </aside>
  )
}
