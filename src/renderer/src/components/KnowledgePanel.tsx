import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, BookOpenText, CalendarClock, CheckCircle2, Flame, Gauge, ShieldCheck, Sprout, Target, XCircle } from 'lucide-react'
import { CONCEPT_AREAS, type KnowledgeMastery, type UnderstandingHistoryEntry, type UnderstandingOverview } from '@shared/contracts'
import { useWorkbench } from '@/store/workbench'
import { dueForReview, groupByArea, learningStreakDays, overallMastery, quizAccuracy } from './knowledgeModel'
import './KnowledgePanel.css'

function masteryBand(value: number): 'low' | 'mid' | 'high' {
  if (value < 40) return 'low'
  if (value < 70) return 'mid'
  return 'high'
}

function MasteryBar({ value }: { value: number }): React.JSX.Element {
  return (
    <div aria-hidden className="kp-bar">
      <span data-band={masteryBand(value)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  )
}

function ConceptRow({ concept }: { concept: KnowledgeMastery }): React.JSX.Element {
  return (
    <div className="kp-concept">
      <div className="kp-concept-head">
        <span className="kp-concept-name">{concept.name}</span>
        <b data-band={masteryBand(concept.mastery)}>{concept.mastery}%</b>
      </div>
      <MasteryBar value={concept.mastery} />
      <small className="kp-concept-meta">
        {concept.attempts} {concept.attempts === 1 ? 'attempt' : 'attempts'} · updated {new Date(concept.updatedAt).toLocaleDateString()}
      </small>
      {concept.misconceptions.length > 0 && (
        <details className="kp-misconceptions">
          <summary>{concept.misconceptions.length} {concept.misconceptions.length === 1 ? 'misconception' : 'misconceptions'} to revisit</summary>
          <ul>{concept.misconceptions.map((misconception) => <li key={misconception}>{misconception}</li>)}</ul>
        </details>
      )}
    </div>
  )
}

const OUTCOME_ICONS: Record<UnderstandingHistoryEntry['outcome'], React.JSX.Element> = {
  passed: <CheckCircle2 size={12} />,
  failed: <XCircle size={12} />,
  bypassed: <ShieldCheck size={12} />,
  rejected: <XCircle size={12} />
}

export function KnowledgePanel(): React.JSX.Element {
  const knowledgeVersion = useWorkbench((state) => state.knowledgeVersion)
  const [overview, setOverview] = useState<UnderstandingOverview | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    void window.desktop.getUnderstandingHistory()
      .then((next) => { setOverview(next); setError(null) })
      .catch((cause) => setError(cause instanceof Error ? cause.message : 'Could not load your knowledge profile.'))
  }, [])

  useEffect(() => { load() }, [load, knowledgeVersion])
  useEffect(() => {
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [load])

  if (error) return <div className="kp-status"><AlertCircle size={14} />{error}</div>
  if (!overview) return <div className="kp-status"><Gauge size={14} />Loading knowledge profile…</div>

  const { history, mastery } = overview
  if (history.length === 0 && mastery.length === 0) {
    return (
      <div className="kp-empty">
        <div className="kp-empty-orbit"><Sprout size={22} /></div>
        <h3>Your knowledge profile starts here.</h3>
        <p>
          Every significant change you commit or accept from the AI comes with an understanding check.
          Pass your first one and this panel becomes a living map of what you have proven you know.
        </p>
      </div>
    )
  }

  const now = new Date()
  const overall = overallMastery(mastery)
  const streak = learningStreakDays(history, now)
  const accuracy = quizAccuracy(history)
  const due = dueForReview(mastery, now)
  const groups = groupByArea(mastery, CONCEPT_AREAS)

  return (
    <div className="knowledge-panel">
      <div className="kp-stats">
        {overall !== null && (
          <div className="kp-stat"><Gauge size={13} /><b>{overall}%</b><span>Mastery</span></div>
        )}
        {history.length > 0 && (
          <div className="kp-stat"><Flame size={13} /><b>{streak}d</b><span>Streak</span></div>
        )}
        {accuracy !== null && (
          <div className="kp-stat"><Target size={13} /><b>{accuracy}%</b><span>Accuracy</span></div>
        )}
      </div>

      {due.length > 0 && (
        <section aria-label="Concepts due for review" className="kp-section">
          <h4 className="kp-section-title"><CalendarClock size={12} />Due for review<em>{due.length}</em></h4>
          <div className="kp-due">
            {due.map((concept) => <ConceptRow concept={concept} key={concept.conceptId} />)}
          </div>
        </section>
      )}

      {groups.map((group) => (
        <section aria-label={`${group.name} concepts`} className="kp-section" key={group.id}>
          <h4 className="kp-section-title">{group.name}<em>{group.concepts.length}</em></h4>
          {group.concepts.map((concept) => <ConceptRow concept={concept} key={concept.conceptId} />)}
        </section>
      ))}

      {history.length > 0 && (
        <section aria-label="Understanding check history" className="kp-section">
          <h4 className="kp-section-title"><BookOpenText size={12} />History<em>{history.length}</em></h4>
          <ol className="kp-timeline">
            {history.map((entry) => (
              <li key={entry.id}>
                <span className="kp-outcome" data-outcome={entry.outcome}>{OUTCOME_ICONS[entry.outcome]}{entry.outcome}</span>
                <div className="kp-timeline-body">
                  <b>{entry.title}</b>
                  <small>
                    {entry.source === 'git_commit' ? 'Git commit' : 'AI proposal'} · {entry.significance} · {new Date(entry.completedAt).toLocaleString()}
                  </small>
                </div>
                <strong className="kp-score">{entry.score === null ? '—' : `${entry.score}%`}</strong>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  )
}
