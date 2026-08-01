import { AlertTriangle, CheckCircle2, CircleX, Info, TerminalSquare } from 'lucide-react'
import { TerminalPane } from '@/components/TerminalPane'
import { useWorkbench } from '@/store/workbench'
import { QuizHistory } from '@/components/QuizHistory'
import { groupProblems, nextTabIndex, type WorkbenchProblem } from '@/components/workbenchViewModel'
import './BottomPanel.css'

const VIEWS = [
  { id: 'problems', label: 'Problems' },
  { id: 'output', label: 'Output' },
  { id: 'terminal', label: 'Terminal' },
  { id: 'quiz', label: 'Quiz results' }
] as const

function SeverityIcon({ severity }: { severity: WorkbenchProblem['severity'] }): React.JSX.Element {
  if (severity === 'error') return <CircleX size={12} />
  if (severity === 'warning') return <AlertTriangle size={12} />
  return <Info size={12} />
}

export function BottomPanel(): React.JSX.Element {
  const bottomView = useWorkbench((state) => state.bottomView)
  const setBottomView = useWorkbench((state) => state.setBottomView)
  const output = useWorkbench((state) => state.output)
  const unseenOutputCount = useWorkbench((state) => state.unseenOutputCount)
  const problems = useWorkbench((state) => state.problems)
  const openDocument = useWorkbench((state) => state.openDocument)
  const addOutput = useWorkbench((state) => state.addOutput)
  const workspaceRoot = useWorkbench((state) => state.workspace?.rootPath ?? null)
  const hasErrors = problems.some((problem) => problem.severity === 'error')

  const openProblem = (problem: WorkbenchProblem) => {
    const openedDocument = useWorkbench.getState().documents.find((candidate) => candidate.path === problem.path)
    if (openedDocument) {
      openDocument(openedDocument, problem.line)
      return
    }
    void window.desktop.readFile(problem.path)
      .then((file) => openDocument(file, problem.line))
      .catch((error) => addOutput(`Could not open file: ${error instanceof Error ? error.message : 'An unexpected error occurred.'}`))
  }

  const handleTabListKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const currentIndex = VIEWS.findIndex((view) => view.id === bottomView)
    const targetIndex = nextTabIndex(event.key, currentIndex, VIEWS.length)
    if (targetIndex === null || targetIndex === currentIndex) return
    event.preventDefault()
    setBottomView(VIEWS[targetIndex].id)
    const tabs = event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')
    tabs[targetIndex]?.focus()
  }

  return (
    <section className="bottom-panel">
      <div aria-label="Panel views" className="bottom-tabs" onKeyDown={handleTabListKeyDown} role="tablist">
        {VIEWS.map((view) => (
          <button
            aria-controls={`bottom-panel-${view.id}`}
            aria-selected={bottomView === view.id}
            data-active={bottomView === view.id}
            id={`bottom-tab-${view.id}`}
            key={view.id}
            onClick={() => setBottomView(view.id)}
            role="tab"
            tabIndex={bottomView === view.id ? 0 : -1}
            type="button"
          >
            {view.label}
            {view.id === 'problems' && problems.length > 0 && (
              <span className="tab-badge" data-tone={hasErrors ? 'error' : undefined}>{problems.length}</span>
            )}
            {view.id === 'output' && unseenOutputCount > 0 && (
              <span aria-label={`${unseenOutputCount} new messages`} className="tab-badge" data-tone="alert">{unseenOutputCount}</span>
            )}
          </button>
        ))}
      </div>
      <div className="bottom-content" data-terminal={bottomView === 'terminal'}>
        {bottomView === 'output' && (
          <div aria-labelledby="bottom-tab-output" className="output-lines" id="bottom-panel-output" role="tabpanel" tabIndex={0}>
            {output.map((line, index) => <p key={`${line}-${index}`}><TerminalSquare size={12} /> {line}</p>)}
          </div>
        )}
        {bottomView === 'problems' && (
          <div aria-labelledby="bottom-tab-problems" className="problems-view" id="bottom-panel-problems" role="tabpanel">
            {problems.length === 0 ? (
              <div className="empty-row"><CheckCircle2 size={14} /> No problems detected in open files.</div>
            ) : (
              groupProblems(problems).map((group) => (
                <section className="problem-group" key={group.path}>
                  <h3>{group.name} <span>{group.path}</span></h3>
                  <ul>
                    {group.problems.map((problem, index) => (
                      <li key={`${problem.line}:${problem.column}:${index}`}>
                        <button
                          className="problem-row"
                          data-severity={problem.severity}
                          onClick={() => openProblem(problem)}
                          type="button"
                        >
                          <SeverityIcon severity={problem.severity} />
                          <span className="problem-message">{problem.message}</span>
                          <span className="problem-loc">[{problem.line}, {problem.column}]</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))
            )}
          </div>
        )}
        {bottomView === 'quiz' && (
          <div aria-labelledby="bottom-tab-quiz" id="bottom-panel-quiz" role="tabpanel">
            <QuizHistory />
          </div>
        )}
        <div
          aria-labelledby="bottom-tab-terminal"
          className="terminal-host"
          data-active={bottomView === 'terminal'}
          id="bottom-panel-terminal"
          role="tabpanel"
        >
          <TerminalPane active={bottomView === 'terminal'} workspaceRoot={workspaceRoot} />
        </div>
      </div>
    </section>
  )
}
