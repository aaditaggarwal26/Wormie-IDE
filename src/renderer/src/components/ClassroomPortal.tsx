import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowLeft, BarChart3, BookOpenCheck, BrainCircuit, CheckCircle2, Clipboard, Clock3, Coins, Download, DoorOpen, FileCode2, FolderInput, GraduationCap, Link2, LogOut, MessageSquareText, Plus, RefreshCw, RotateCw, Send, UserMinus, UserRoundPlus, UsersRound, X } from 'lucide-react'
import { CLASSROOM_PASS_SCORE, type AssignmentSubmission, type AssignmentWorkspaceState, type Classroom, type ClassroomAiAnalyticsSnapshot, type ClassroomAssignmentProgressSnapshot, type ClassroomAssignmentStudentProgress, type ClassroomCreateRequest, type ClassroomMasteryConcept, type ClassroomMasteryEvent, type ClassroomMasterySnapshot, type ClassroomUpdateRequest, type CloudUser, type WorkspaceSnapshot } from '@shared/contracts'
import { classroomTabsForRole, groupClassrooms, summarizeClassroomAnalytics, validClassroomTab } from '../classrooms/classroomPortalModel'
import { BAND_LABELS, BAND_ORDER, masteryBand, rankStudentsByNeed, summarizeCohort, THIN_EVIDENCE_ATTEMPTS } from './classroomMasteryModel'
import type { CohortSummary, MasteryBand, StudentRollup } from './classroomMasteryModel'
import type { ClassroomPortalTab } from '../navigation/applicationMode'
import { BrandLogo } from './BrandLogo'

type ClassroomPortalProps = {
  actionVersion: number
  assignment: AssignmentWorkspaceState | null
  analytics: ClassroomAiAnalyticsSnapshot | null
  analyticsBusy: boolean
  assignmentProgress: ClassroomAssignmentProgressSnapshot | null
  assignmentProgressBusy: boolean
  busy: boolean
  classrooms: Classroom[]
  error: string | null
  mastery: ClassroomMasterySnapshot | null
  masteryBusy: boolean
  cloudSubmission: { assignmentId: string; studentId: string; submission: AssignmentSubmission } | null
  cloudSubmissionBusy: boolean
  selectedClassroomId: string | null
  selectedTab: ClassroomPortalTab
  user: CloudUser
  workspace: WorkspaceSnapshot | null
  onBack: () => void
  onAddStudent: (classroomId: string, email: string) => void
  onCopyInvite: (inviteLink: string) => void
  onCreate: (request: ClassroomCreateRequest) => void
  onUpdateClassroom: (request: ClassroomUpdateRequest) => void
  onJoin: (invite: string) => void
  onLeaveClassroom: (classroomId: string) => void
  onAuthorAssignment: (classroom: Classroom) => void
  onOpenAssignment: (classroom: Classroom, assignmentId: string) => void
  onOpenCloudSubmission: (assignmentId: string, studentId: string) => void
  onCloseCloudSubmission: () => void
  onPublish: (classroomId: string, dueAt: string | null) => void
  onRefresh: () => void
  onRemoveStudent: (classroomId: string, userId: string) => void
  onRotateInvite: (classroomId: string) => void
  onSelectClassroom: (classroomId: string) => void
  onSelectTab: (tab: ClassroomPortalTab) => void
  onSignOut: () => void
}

export function ClassroomPortal(props: ClassroomPortalProps): React.JSX.Element {
  const [form, setForm] = useState<'create' | 'join' | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [invite, setInvite] = useState('')
  const { teaching, enrolled } = useMemo(() => groupClassrooms(props.classrooms), [props.classrooms])
  const selected = props.classrooms.find((classroom) => classroom.id === props.selectedClassroomId) ?? props.classrooms[0] ?? null
  const selectedTab = selected ? validClassroomTab(selected.role, props.selectedTab) : 'assignments'

  useEffect(() => {
    if (props.classrooms.length && !props.classrooms.some((classroom) => classroom.id === props.selectedClassroomId)) {
      props.onSelectClassroom(props.classrooms[0].id)
    }
  }, [props.classrooms, props.selectedClassroomId])

  useEffect(() => {
    if (selected && selectedTab !== props.selectedTab) props.onSelectTab(selectedTab)
  }, [props.selectedTab, selected, selectedTab])

  useEffect(() => {
    if (!props.actionVersion) return
    setForm(null)
    setName('')
    setDescription('')
    setInvite('')
  }, [props.actionVersion])

  const closeForm = () => {
    setForm(null)
    setName('')
    setDescription('')
    setInvite('')
  }

  const platform = typeof window === 'undefined' ? undefined : window.desktop.platform
  return <main className="classroom-portal" data-platform={platform}>
    <header className="portal-titlebar">
      <button className="portal-back" onClick={props.onBack} type="button"><ArrowLeft size={15} /> Home</button>
      <div className="portal-brand"><BrandLogo /><b>Wormie Classrooms</b></div>
      <div className="portal-account"><span>{props.user.email}</span><button disabled={props.busy} onClick={props.onSignOut} type="button"><LogOut size={14} /><span className="sr-only">Sign out</span></button></div>
    </header>

    <div className="portal-layout">
      <aside className="portal-sidebar" aria-label="Classroom navigation">
        <div className="portal-sidebar-heading"><div><span>Learning spaces</span><b>{props.classrooms.length}</b></div><button aria-label="Refresh classrooms" disabled={props.busy} onClick={props.onRefresh} type="button"><RefreshCw className={props.busy ? 'spin' : ''} size={15} /></button></div>
        <div className="portal-actions"><button onClick={() => setForm('create')} type="button"><Plus size={14} /> Create</button><button onClick={() => setForm('join')} type="button"><UserRoundPlus size={14} /> Join</button></div>
        {props.error && <div className="portal-error" role="alert">{props.error}</div>}
        <ClassroomGroup classrooms={teaching} label="Teaching" onSelect={props.onSelectClassroom} selectedId={selected?.id ?? null} />
        <ClassroomGroup classrooms={enrolled} label="Enrolled" onSelect={props.onSelectClassroom} selectedId={selected?.id ?? null} />
        {props.busy && props.classrooms.length === 0 && <div className="portal-sidebar-empty"><RefreshCw className="spin" size={20} /><p>Loading classrooms...</p></div>}
        {!props.busy && props.classrooms.length === 0 && <div className="portal-sidebar-empty"><GraduationCap size={20} /><p>No classrooms yet.</p></div>}
      </aside>

      <section className="portal-main">
        <AnimatePresence mode="wait">
          {form ? <motion.div animate={{ opacity: 1 }} className="portal-form-shell" exit={{ opacity: 0 }} initial={{ opacity: 0 }} key={form}>
            <form className="portal-form" onSubmit={(event) => {
              event.preventDefault()
              if (form === 'create') props.onCreate({ name, description })
              else props.onJoin(invite)
            }}>
              <button aria-label="Close form" className="portal-form-close" onClick={closeForm} type="button"><X size={17} /></button>
              <span className="portal-overline">{form === 'create' ? 'Teacher workspace' : 'Student access'}</span>
              <h1>{form === 'create' ? 'Create a classroom' : 'Join your classroom'}</h1>
              <p>{form === 'create' ? 'Start a focused home for assignments, students, and classroom mastery.' : 'Paste the invitation sent by your teacher.'}</p>
              {form === 'create' ? <>
                <label><span>Name</span><input autoFocus maxLength={120} onChange={(event) => setName(event.target.value)} placeholder="Mobile App Studio" required value={name} /></label>
                <label><span>Description</span><textarea maxLength={1000} onChange={(event) => setDescription(event.target.value)} placeholder="What will this class build?" value={description} /></label>
              </> : <label><span>Invitation</span><input autoFocus onChange={(event) => setInvite(event.target.value)} placeholder="wormie://join/..." required value={invite} /></label>}
              <button className="portal-primary" disabled={props.busy} type="submit">{form === 'create' ? 'Create classroom' : 'Join classroom'}</button>
            </form>
          </motion.div> : selected ? <motion.div animate={{ opacity: 1, y: 0 }} className="portal-classroom" initial={{ opacity: 0, y: 6 }} key={selected.id}>
            <header className="portal-classroom-header">
              <div><span className="portal-overline">{selected.role === 'teacher' ? 'Teaching' : 'Enrolled'}</span><h1>{selected.name}</h1><p>{selected.description || 'No classroom description.'}</p></div>
              <div className="portal-classroom-stats"><span><UsersRound size={15} /><b>{selected.members.length}</b> people</span><span><BookOpenCheck size={15} /><b>{selected.assignments.length}</b> assignments</span></div>
            </header>
            <nav className="portal-tabs" aria-label="Classroom sections">{classroomTabsForRole(selected.role).map((tab) => <button aria-selected={selectedTab === tab} key={tab} onClick={() => props.onSelectTab(tab)} role="tab" type="button">{tab}</button>)}</nav>
            <div className="portal-tab-content">
              {selectedTab === 'assignments' && <AssignmentsTab {...props} classroom={selected} />}
              {selectedTab === 'people' && <PeopleTab {...props} classroom={selected} />}
              {selectedTab === 'mastery' && <MasteryTab {...props} classroom={selected} />}
              {selectedTab === 'analytics' && selected.role === 'teacher' && <AnalyticsTab {...props} classroom={selected} />}
              {selectedTab === 'settings' && selected.role === 'teacher' && <ClassroomSettings {...props} classroom={selected} />}
            </div>
          </motion.div> : <div className="portal-empty"><GraduationCap size={28} /><h1>Classrooms live here.</h1><p>Create a class to teach, or join one with an invitation.</p></div>}
        </AnimatePresence>
      </section>
    </div>
    {props.cloudSubmission && <CloudSubmissionDialog classroom={selected} onClose={props.onCloseCloudSubmission} review={props.cloudSubmission} />}
  </main>
}

function ClassroomGroup({ classrooms, label, onSelect, selectedId }: { classrooms: Classroom[]; label: string; onSelect: (id: string) => void; selectedId: string | null }): React.JSX.Element | null {
  if (!classrooms.length) return null
  return <section className="portal-classroom-group"><div className="portal-group-label"><span>{label}</span><b>{classrooms.length}</b></div>{classrooms.map((classroom) => <button aria-current={selectedId === classroom.id ? 'page' : undefined} key={classroom.id} onClick={() => onSelect(classroom.id)} type="button"><span>{classroom.name.slice(0, 2).toUpperCase()}</span><div><b>{classroom.name}</b><small>{classroom.assignments.length} assignment{classroom.assignments.length === 1 ? '' : 's'}</small></div></button>)}</section>
}

function AssignmentsTab(props: ClassroomPortalProps & { classroom: Classroom }): React.JSX.Element {
  const classroom = props.classroom
  const [dueDate, setDueDate] = useState('')
  const [selectedAssignmentId, setSelectedAssignmentId] = useState(classroom.assignments[0]?.id ?? null)
  const publishableAssignment = props.assignment?.manifest && props.workspace && props.assignment.workspaceRoot === props.workspace.rootPath && props.assignment.role !== 'student'
    ? props.assignment
    : null
  const dueTimestamp = dueDate ? Date.parse(dueDate) : null
  const invalidDueDate = dueTimestamp !== null && (!Number.isFinite(dueTimestamp) || dueTimestamp <= Date.now())
  useEffect(() => setDueDate(''), [classroom.id, props.actionVersion])
  useEffect(() => {
    if (!classroom.assignments.some((assignment) => assignment.id === selectedAssignmentId)) setSelectedAssignmentId(classroom.assignments[0]?.id ?? null)
  }, [classroom.id, classroom.assignments, selectedAssignmentId])
  const selectedAssignment = classroom.assignments.find((assignment) => assignment.id === selectedAssignmentId) ?? null
  return <div className="portal-section-grid portal-section-grid-single">
    <section className="portal-section-main">
      <div className="portal-section-heading portal-assignment-heading"><div><h2>Assignments</h2></div>{classroom.role === 'teacher' && <div className="portal-assignment-actions"><button className="portal-secondary-button" disabled={props.busy} onClick={() => props.onAuthorAssignment(classroom)} type="button"><FolderInput size={14} /> Author from folder</button><label className="portal-due-date"><span>Due date</span><input aria-invalid={invalidDueDate} aria-label="Assignment due date" onChange={(event) => setDueDate(event.target.value)} title={invalidDueDate ? 'Choose a future date and time.' : undefined} type="datetime-local" value={dueDate} /></label><button className="portal-accent-button" disabled={props.busy || !publishableAssignment || invalidDueDate} onClick={() => props.onPublish(classroom.id, dueTimestamp === null ? null : new Date(dueTimestamp).toISOString())} type="button"><Send size={14} /> {publishableAssignment ? `Publish ${publishableAssignment.manifest!.title}` : 'No draft ready'}</button></div>}</div>
      {classroom.assignments.length === 0 ? <div className="portal-section-empty"><BookOpenCheck size={21} /><p>No assignments have been published.</p></div> : <div className="portal-assignment-grid">{classroom.assignments.map((assignment, index) => <article aria-current={selectedAssignmentId === assignment.id ? 'true' : undefined} key={assignment.id}><span className="portal-assignment-number">{String(index + 1).padStart(2, '0')}</span><div><h3>{assignment.title}</h3><div className="portal-assignment-dates"><time dateTime={assignment.publishedAt}>Assigned {new Date(assignment.publishedAt).toLocaleDateString()}</time>{assignment.dueAt && <time data-due dateTime={assignment.dueAt}>Due {new Date(assignment.dueAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</time>}</div></div><div className="portal-assignment-row-actions">{classroom.role === 'teacher' && <button data-secondary onClick={() => setSelectedAssignmentId(assignment.id)} type="button"><BarChart3 size={14} /> Progress</button>}<button disabled={props.busy} onClick={() => props.onOpenAssignment(classroom, assignment.id)} type="button">{classroom.role === 'student' ? <><Download size={14} /> Open assignment</> : <><DoorOpen size={14} /> Open project</>}</button></div></article>)}</div>}
      {classroom.role === 'teacher' && selectedAssignment && <AssignmentProgressDashboard assignment={selectedAssignment} classroom={classroom} loading={props.assignmentProgressBusy} onOpenSubmission={props.onOpenCloudSubmission} openingSubmission={props.cloudSubmissionBusy} snapshot={props.assignmentProgress} />}
    </section>
  </div>
}

function progressPresentation(progress: ClassroomAssignmentStudentProgress, dueAt: string | null): { label: string; tone: string } {
  const due = dueAt ? Date.parse(dueAt) : null
  const overdue = due !== null && Number.isFinite(due) && Date.now() > due
  if (progress.status === 'submitted') {
    const late = due !== null && progress.submittedAt !== null && Date.parse(progress.submittedAt) > due
    return { label: late ? 'Submitted late' : 'Submitted', tone: late ? 'late' : 'submitted' }
  }
  if (overdue) return { label: progress.status === 'in-progress' ? 'Late' : 'Missing', tone: 'late' }
  return progress.status === 'in-progress' ? { label: 'In progress', tone: 'active' } : { label: 'Not started', tone: 'idle' }
}

function AssignmentProgressDashboard({ assignment, classroom, loading, onOpenSubmission, openingSubmission, snapshot }: {
  assignment: Classroom['assignments'][number]
  classroom: Classroom
  loading: boolean
  onOpenSubmission: (assignmentId: string, studentId: string) => void
  openingSubmission: boolean
  snapshot: ClassroomAssignmentProgressSnapshot | null
}): React.JSX.Element {
  const students = classroom.members.filter((member) => member.role === 'student')
  const entries = snapshot?.classroomId === classroom.id ? snapshot.entries.filter((entry) => entry.assignmentId === assignment.id) : []
  const byStudent = new Map(entries.map((entry) => [entry.studentId, entry]))
  const fallbackTotal = Math.max(1, entries[0]?.totalTasks ?? 1)
  const rows = students.map((student) => ({
    student,
    progress: byStudent.get(student.userId) ?? {
      assignmentId: assignment.id,
      studentId: student.userId,
      status: 'not-started' as const,
      completedTasks: 0,
      totalTasks: fallbackTotal,
      startedAt: null,
      updatedAt: null,
      submittedAt: null,
      submissionAvailable: false,
      aiUsage: {
        requestCount: 0,
        averageRequestCharacters: 0,
        quizAttemptCount: 0,
        quizQuestionCount: 0,
        averageQuizScore: null,
        requestScopes: { micro: 0, small: 0, medium: 0, large: 0 },
        totalTokens: 0,
        reportedCredits: null,
        lastActivityAt: null
      }
    }
  }))
  const submitted = rows.filter(({ progress }) => progress.status === 'submitted').length
  const active = rows.filter(({ progress }) => progress.status === 'in-progress').length
  const notStarted = rows.length - submitted - active

  return <section className="portal-progress-dashboard">
    <header><div><span className="portal-overline">Live coursework</span><h3>{assignment.title}</h3></div><div className="portal-progress-summary"><span data-tone="submitted"><b>{submitted}</b> submitted</span><span data-tone="active"><b>{active}</b> working</span><span data-tone="idle"><b>{notStarted}</b> not started</span></div></header>
    {loading && !snapshot ? <div className="portal-progress-state"><RefreshCw className="spin" size={18} /> Loading student progress...</div> : students.length === 0 ? <div className="portal-progress-state"><UsersRound size={18} /> No students are enrolled.</div> : <div className="portal-progress-table" role="table" aria-label={`Student progress for ${assignment.title}`}>
      <div className="portal-progress-row portal-progress-columns" role="row"><span role="columnheader">Student</span><span role="columnheader">Progress</span><span role="columnheader">AI usage</span><span role="columnheader">Status</span><span role="columnheader">Last activity</span><span role="columnheader">Submission</span></div>
      {rows.map(({ progress, student }) => {
        const presentation = progressPresentation(progress, assignment.dueAt)
        const percentage = progress.totalTasks ? Math.round((progress.completedTasks / progress.totalTasks) * 100) : 0
        const scopeEntries = Object.entries(progress.aiUsage.requestScopes) as Array<[keyof typeof progress.aiUsage.requestScopes, number]>
        const dominantScope = scopeEntries.reduce((largest, current) => current[1] > largest[1] ? current : largest, scopeEntries[0])[1] > 0
          ? scopeEntries.reduce((largest, current) => current[1] > largest[1] ? current : largest, scopeEntries[0])[0]
          : null
        const activityTimes = [progress.updatedAt, progress.aiUsage.lastActivityAt].filter((value): value is string => Boolean(value))
        const lastActivityAt = activityTimes.sort((left, right) => Date.parse(right) - Date.parse(left))[0] ?? null
        const hasAiActivity = progress.aiUsage.requestCount > 0 || progress.aiUsage.quizAttemptCount > 0 || progress.aiUsage.totalTokens > 0
        return <div className="portal-progress-row" key={student.userId} role="row"><span role="cell"><b>{student.displayName}</b><small>{student.email ?? 'No email available'}</small></span><span role="cell" className="portal-student-progress"><span><b>{progress.completedTasks}/{progress.totalTasks}</b><small>{percentage}%</small></span><i><em style={{ width: `${percentage}%` }} /></i></span><span className="portal-assignment-ai" role="cell">{hasAiActivity ? <><span><b>{formatCount(progress.aiUsage.requestCount)} request{progress.aiUsage.requestCount === 1 ? '' : 's'}</b><small>{formatCount(progress.aiUsage.totalTokens)} tokens</small></span><div>{progress.aiUsage.requestCount > 0 && <small>{formatCount(progress.aiUsage.averageRequestCharacters)} avg chars{dominantScope ? ` / ${dominantScope}` : ''}</small>}{progress.aiUsage.quizAttemptCount > 0 && <small>{progress.aiUsage.averageQuizScore === null ? '-' : `${Math.round(progress.aiUsage.averageQuizScore)}%`} quiz avg / {formatCount(progress.aiUsage.quizQuestionCount)} questions</small>}{progress.aiUsage.reportedCredits !== null && <small>{formatCredits(progress.aiUsage.reportedCredits)} credits</small>}</div></> : <small>No AI activity</small>}</span><span role="cell"><strong className="portal-progress-status" data-tone={presentation.tone}>{presentation.label}</strong></span><span role="cell"><time>{lastActivityAt ? new Date(lastActivityAt).toLocaleString() : '-'}</time></span><span role="cell">{progress.submissionAvailable ? <button disabled={openingSubmission} onClick={() => onOpenSubmission(assignment.id, student.userId)} type="button"><FileCode2 size={13} /> Review</button> : <small>Not available</small>}</span></div>
      })}
    </div>}
  </section>
}

function CloudSubmissionDialog({ classroom, onClose, review }: {
  classroom: Classroom | null
  onClose: () => void
  review: { assignmentId: string; studentId: string; submission: AssignmentSubmission }
}): React.JSX.Element {
  const [selectedPath, setSelectedPath] = useState(review.submission.files[0]?.path ?? '')
  const selectedFile = review.submission.files.find((file) => file.path === selectedPath)
  const member = classroom?.members.find((candidate) => candidate.userId === review.studentId)
  let content = ''
  if (selectedFile) {
    try {
      const bytes = Uint8Array.from(atob(selectedFile.contentBase64), (character) => character.charCodeAt(0))
      content = new TextDecoder().decode(bytes)
    } catch {
      content = 'This snapshot could not be displayed as UTF-8 text.'
    }
  }
  return <div className="portal-submission-backdrop" role="presentation"><section aria-labelledby="cloud-submission-title" aria-modal="true" className="portal-submission-dialog" role="dialog"><header><div><span className="portal-overline">Cloud submission</span><h2 id="cloud-submission-title">{member?.displayName ?? review.submission.student.name}</h2><p>{member?.email ?? ''}</p></div><button aria-label="Close submission" onClick={onClose} type="button"><X size={18} /></button></header><div className="portal-submission-meta"><span><CheckCircle2 size={14} /> Submitted {new Date(review.submission.submittedAt).toLocaleString()}</span><span><MessageSquareText size={14} /> {review.submission.aiActivity.length} AI evidence events</span><span><FileCode2 size={14} /> {review.submission.files.length} file snapshots</span></div>{review.submission.files.length ? <div className="portal-submission-code"><label><span>Submitted file</span><select onChange={(event) => setSelectedPath(event.target.value)} value={selectedPath}>{review.submission.files.map((file) => <option key={file.path} value={file.path}>{file.path}</option>)}</select></label><pre>{content}</pre></div> : <div className="portal-progress-state"><Clock3 size={18} /> This assignment did not request file snapshots.</div>}</section></div>
}

function PeopleTab(props: ClassroomPortalProps & { classroom: Classroom }): React.JSX.Element {
  const { classroom } = props
  const [studentEmail, setStudentEmail] = useState('')

  useEffect(() => setStudentEmail(''), [props.actionVersion])

  return <div className="portal-people"><div className="portal-section-heading"><div><span>Class roster</span><h2>People</h2></div>{classroom.role === 'teacher' && <form className="portal-add-student" onSubmit={(event) => { event.preventDefault(); props.onAddStudent(classroom.id, studentEmail) }}><label className="sr-only" htmlFor="portal-student-email">Student email</label><input id="portal-student-email" onChange={(event) => setStudentEmail(event.target.value)} placeholder="student@example.com" required type="email" value={studentEmail} /><button disabled={props.busy} type="submit"><UserRoundPlus size={14} /> Add student</button></form>}</div>{(['teacher', 'student'] as const).map((role) => {
    const members = classroom.members.filter((member) => member.role === role)
    return <section className="portal-people-group" key={role}><header><h3>{role === 'teacher' ? 'Teachers' : 'Students'}</h3><span>{members.length}</span></header>{members.length === 0 ? <p>No {role === 'teacher' ? 'teachers' : 'students'} yet.</p> : <div>{members.map((member) => <article key={member.userId}><span>{member.displayName.slice(0, 1).toUpperCase()}</span><div><b>{member.displayName}</b><small>{member.email ?? (role === 'teacher' ? 'Teacher' : 'Student')}</small></div>{classroom.role === 'teacher' && role === 'student' && <button aria-label={`Remove ${member.displayName}`} disabled={props.busy} onClick={() => { if (window.confirm(`Remove ${member.displayName} from ${classroom.name}?`)) props.onRemoveStudent(classroom.id, member.userId) }} type="button"><UserMinus size={14} /></button>}</article>)}</div>}</section>
  })}{classroom.role === 'student' && <section className="portal-leave-class"><div><h3>Leave classroom</h3><p>Your local assignment files remain on this computer, but you will lose access to future classroom updates.</p></div><button disabled={props.busy} onClick={() => { if (window.confirm(`Leave ${classroom.name}?`)) props.onLeaveClassroom(classroom.id) }} type="button"><LogOut size={14} /> Leave classroom</button></section>}</div>
}

function ClassroomSettings(props: ClassroomPortalProps & { classroom: Classroom }): React.JSX.Element {
  const classroom = props.classroom
  const [name, setName] = useState(classroom.name)
  const [description, setDescription] = useState(classroom.description)

  useEffect(() => {
    setName(classroom.name)
    setDescription(classroom.description)
  }, [classroom.id, classroom.name, classroom.description])

  return <div className="portal-settings">
    <div className="portal-section-heading"><div><span>Teacher controls</span><h2>Classroom settings</h2></div></div>
    <form className="portal-settings-card portal-details-form" onSubmit={(event) => {
      event.preventDefault()
      props.onUpdateClassroom({ classroomId: classroom.id, name, description })
    }}>
      <div><BookOpenCheck size={18} /><div><h3>Classroom details</h3></div></div>
      <label><span>Name</span><input maxLength={120} onChange={(event) => setName(event.target.value)} required value={name} /></label>
      <label><span>Description</span><textarea maxLength={1000} onChange={(event) => setDescription(event.target.value)} value={description} /></label>
      <button disabled={props.busy || !name.trim() || (name.trim() === classroom.name && description.trim() === classroom.description)} type="submit">Save changes</button>
    </form>
    <section className="portal-settings-card"><div><Link2 size={18} /><div><h3>Student invitation</h3></div></div>{classroom.inviteLink ? <><code>{classroom.inviteLink}</code><div><button onClick={() => props.onCopyInvite(classroom.inviteLink!)} type="button"><Clipboard size={13} /> Copy invitation</button><button disabled={props.busy} onClick={() => props.onRotateInvite(classroom.id)} type="button"><RotateCw size={13} /> Replace link</button></div></> : <p className="portal-settings-unavailable">Invitation data is unavailable. Refresh the classroom and try again.</p>}</section>
  </div>
}

function MasteryTab(props: ClassroomPortalProps & { classroom: Classroom }): React.JSX.Element {
  const isTeacher = props.classroom.role === 'teacher'
  const [view, setView] = useState<'cohort' | 'student'>('cohort')
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null)
  const summary = useMemo(() => summarizeCohort(props.mastery, props.classroom.members, Date.now()), [props.mastery, props.classroom.members])
  const ranked = useMemo(() => rankStudentsByNeed(summary.students, summary.conceptsInPlay), [summary])
  const withEvidence = summary.students.filter((student) => student.conceptsCovered > 0 || student.checks > 0)
  const effectiveStudentId = summary.students.some((student) => student.studentId === selectedStudentId) ? selectedStudentId : withEvidence[0]?.studentId ?? summary.students[0]?.studentId ?? null
  const selectedStudent = summary.students.find((student) => student.studentId === effectiveStudentId) ?? null
  const openStudent = (studentId: string) => { setSelectedStudentId(studentId); setView('student') }

  const pending = props.mastery?.pendingSyncCount ?? 0
  const pendingNotice = pending > 0 ? <div className="portal-sync-notice">{pending} check{pending === 1 ? '' : 's'} recorded on this device {pending === 1 ? 'is' : 'are'} still waiting to reach the classroom.</div> : null

  if (props.masteryBusy && !props.mastery) return <div className="portal-mastery-state"><RefreshCw className="spin" size={22} /><p>Loading classroom mastery...</p></div>
  if (!props.mastery || (summary.activeStudents === 0 && summary.students.length === 0)) return <div className="portal-mastery-state">{pendingNotice}<BrainCircuit size={24} /><h2>No mastery activity yet.</h2><p>Completed understanding checks appear here once a student device syncs them.</p></div>

  const showCohort = isTeacher && view === 'cohort'
  return <div className="portal-mastery-shell">
    {pendingNotice}
    <p className="portal-mastery-note">Every score is the student's own learner-model mastery for that catalog concept, re-projected when their device syncs. A check counts as passed at {CLASSROOM_PASS_SCORE}% or higher.</p>
    {isTeacher && <nav aria-label="Mastery view" className="portal-mastery-switch">
      <button aria-pressed={view === 'cohort'} onClick={() => setView('cohort')} type="button"><UsersRound size={13} /> Whole class</button>
      <button aria-pressed={view === 'student'} onClick={() => setView('student')} type="button"><BrainCircuit size={13} /> One student</button>
    </nav>}
    {showCohort
      ? <CohortMastery onOpenStudent={openStudent} ranked={ranked} summary={summary} />
      : <div className="portal-mastery">
        {isTeacher && <aside className="portal-mastery-students"><span>Students</span>{ranked.map((student) => <button aria-current={effectiveStudentId === student.studentId ? 'true' : undefined} key={student.studentId} onClick={() => setSelectedStudentId(student.studentId)} type="button"><b>{student.name}</b><small>{student.mastery === null ? 'No evidence' : `${student.mastery}% / ${student.conceptsCovered} concept${student.conceptsCovered === 1 ? '' : 's'}`}</small></button>)}</aside>}
        <StudentMasteryDetail concepts={props.mastery.concepts.filter((item) => item.studentId === effectiveStudentId)} conceptsInPlay={summary.conceptsInPlay} events={props.mastery.events.filter((item) => item.studentId === effectiveStudentId)} student={selectedStudent} />
      </div>}
  </div>
}

function bandBar(bands: Record<MasteryBand, number>, total: number): React.JSX.Element {
  return <i className="portal-band-bar">{BAND_ORDER.map((band) => bands[band] > 0 && <em data-band={band} key={band} style={{ width: `${(bands[band] / total) * 100}%` }} title={`${bands[band]} ${BAND_LABELS[band].toLowerCase()}`} />)}</i>
}

function CohortMastery({ onOpenStudent, ranked, summary }: { onOpenStudent: (studentId: string) => void; ranked: StudentRollup[]; summary: CohortSummary }): React.JSX.Element {
  const assessedStudents = summary.activeStudents
  const trendChecks = summary.trend.reduce((total, point) => total + point.checks, 0)
  return <div className="portal-cohort">
    <section className="portal-cohort-cards" aria-label="Cohort mastery summary">
      <article><span>Class mastery</span><strong>{summary.classMastery === null ? '—' : `${summary.classMastery}%`}</strong><small>{summary.attempts} attempt{summary.attempts === 1 ? '' : 's'} across {assessedStudents} student{assessedStudents === 1 ? '' : 's'}</small></article>
      <article><span>Concepts in play</span><strong>{summary.conceptsInPlay}</strong><small>Concepts anyone has been assessed on</small></article>
      <article data-alert={summary.silentStudents > 0 ? 'true' : undefined}><span>No evidence yet</span><strong>{summary.silentStudents}</strong><small>of {summary.students.length} enrolled student{summary.students.length === 1 ? '' : 's'}</small></article>
      <article><span>Student spread</span><strong>{summary.bands.weak + summary.bands.developing}<small> / {assessedStudents}</small></strong><small>Below proficient (70%)</small></article>
    </section>

    <section className="portal-cohort-panel">
      <header><div><span className="portal-overline">Reteach first</span><h3>Weakest concepts across the class</h3></div><small>Attempts-weighted</small></header>
      {summary.concepts.length === 0 ? <p className="portal-cohort-empty">No concept evidence yet.</p> : <div className="portal-cohort-concepts">{summary.concepts.map((concept) => <article key={concept.conceptId}>
        <div><b>{concept.conceptName}</b><small>{concept.studentCount} student{concept.studentCount === 1 ? '' : 's'} · {concept.attempts} attempt{concept.attempts === 1 ? '' : 's'}{concept.accuracy === null ? '' : ` · ${concept.accuracy}% correct`}{concept.thinEvidence ? ' · thin evidence' : ''}</small></div>
        <span data-band={masteryBand(concept.mastery)}>{concept.mastery}%</span>
        {bandBar(concept.bands, concept.studentCount)}
        <small className="portal-cohort-split">{BAND_ORDER.filter((band) => concept.bands[band] > 0).map((band) => `${concept.bands[band]} ${BAND_LABELS[band].toLowerCase()}`).join(' · ')}</small>
      </article>)}</div>}
    </section>

    <div className="portal-cohort-grid">
      <section className="portal-cohort-panel">
        <header><div><span className="portal-overline">Check in with</span><h3>Students falling behind</h3></div><small>Score and coverage</small></header>
        <div className="portal-cohort-students">{ranked.map((student) => <button key={student.studentId} onClick={() => onOpenStudent(student.studentId)} type="button">
          <span><b>{student.name}</b><small>{student.conceptsCovered} of {summary.conceptsInPlay} concept{summary.conceptsInPlay === 1 ? '' : 's'} · {student.attempts} attempt{student.attempts === 1 ? '' : 's'}{student.daysSinceActivity === null ? '' : ` · ${student.daysSinceActivity === 0 ? 'active today' : `${student.daysSinceActivity}d since activity`}`}</small></span>
          <strong data-band={student.mastery === null ? undefined : masteryBand(student.mastery)}>{student.mastery === null ? '—' : `${student.mastery}%`}</strong>
        </button>)}</div>
      </section>

      <section className="portal-cohort-panel">
        <header><div><span className="portal-overline">Last {summary.trend.length} weeks</span><h3>Understanding check scores</h3></div><small>{trendChecks} check{trendChecks === 1 ? '' : 's'}</small></header>
        {trendChecks === 0 ? <p className="portal-cohort-empty">No checks recorded in this window.</p> : <div className="portal-cohort-trend">{summary.trend.map((point) => <div key={point.startedAt}>
          <i><em style={{ height: `${point.averageScore ?? 0}%` }} data-band={point.averageScore === null ? undefined : masteryBand(point.averageScore)} /></i>
          <b>{point.averageScore === null ? '—' : `${point.averageScore}%`}</b>
          <small>{new Date(point.startedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</small>
          <small>{point.checks === 0 ? 'no checks' : `${point.checks} check${point.checks === 1 ? '' : 's'} · ${point.students} student${point.students === 1 ? '' : 's'}`}</small>
        </div>)}</div>}
      </section>
    </div>
  </div>
}

function StudentMasteryDetail({ concepts, conceptsInPlay, events, student }: {
  concepts: ClassroomMasteryConcept[]
  conceptsInPlay: number
  events: ClassroomMasteryEvent[]
  student: StudentRollup | null
}): React.JSX.Element {
  return <section className="portal-mastery-detail">
    <header><div><span className="portal-overline">Classroom mastery</span><h2>{student?.name ?? 'Student'}</h2><small>{student && student.mastery !== null ? `${student.attempts} attempt${student.attempts === 1 ? '' : 's'} across ${student.conceptsCovered} of ${conceptsInPlay} concept${conceptsInPlay === 1 ? '' : 's'}` : 'No evidence recorded yet'}</small></div><strong>{student?.mastery === null || !student ? '—' : <>{student.mastery}<small>%</small></>}</strong></header>
    <div className="portal-mastery-concepts">{concepts.length ? [...concepts].sort((left, right) => left.mastery - right.mastery).map((concept) => <article key={concept.conceptId}><div><b>{concept.conceptName}</b><small>{concept.correct} correct across {concept.attempts} attempt{concept.attempts === 1 ? '' : 's'}{concept.attempts < THIN_EVIDENCE_ATTEMPTS ? ' · thin evidence' : ''}</small></div><span data-band={masteryBand(concept.mastery)}>{concept.mastery}%</span><i><em data-band={masteryBand(concept.mastery)} style={{ width: `${concept.mastery}%` }} /></i></article>) : <p className="portal-cohort-empty">No concept evidence yet.</p>}</div>
    <div className="portal-mastery-events"><h3>Recent checks</h3>{events.length ? events.map((event) => <article key={`${event.quizId}:${event.attempt}`}><CheckCircle2 aria-label={event.passed ? `Scored ${CLASSROOM_PASS_SCORE}% or higher` : `Scored below ${CLASSROOM_PASS_SCORE}%`} data-passed={event.passed} size={15} /><div><b>{event.title}</b><time>{new Date(event.completedAt).toLocaleString()} · attempt {event.attempt}</time></div><strong>{event.score}%</strong></article>) : <p className="portal-cohort-empty">No checks in the synced window.</p>}</div>
  </section>
}

function formatCount(value: number): string {
  return new Intl.NumberFormat(undefined, { notation: value >= 100_000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(value)
}

function formatCredits(value: number | null): string {
  return value === null ? 'Not reported' : value.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 6 })
}

function AnalyticsTab(props: ClassroomPortalProps & { classroom: Classroom }): React.JSX.Element {
  if (props.analyticsBusy && !props.analytics) return <div className="portal-mastery-state"><RefreshCw className="spin" size={22} /><p>Loading AI analytics...</p></div>
  if (!props.analytics) return <div className="portal-mastery-state"><BarChart3 size={24} /><h2>Analytics unavailable.</h2><p>Refresh the classroom to try again.</p></div>

  const summary = summarizeClassroomAnalytics(props.analytics.students)
  const trackedScopes = Object.values(summary.requestScopes).reduce((total, count) => total + count, 0)
  const memberName = (studentId: string) => props.classroom.members.find((member) => member.userId === studentId)?.displayName ?? 'Student'
  const memberEmail = (studentId: string) => props.classroom.members.find((member) => member.userId === studentId)?.email ?? ''

  return <div className="portal-analytics">
    <header className="portal-analytics-heading"><div><span className="portal-overline">Classroom signals</span><h2>AI learning analytics</h2></div>{summary.lastActivityAt && <time>Updated {new Date(summary.lastActivityAt).toLocaleString()}</time>}</header>
    <section className="portal-analytics-cards" aria-label="Classroom AI analytics summary">
      <article><MessageSquareText size={17} /><span>AI requests</span><strong>{formatCount(summary.requestCount)}</strong><small>{formatCount(summary.averageRequestCharacters)} average characters</small></article>
      <article><CheckCircle2 size={17} /><span>Average quiz score</span><strong>{summary.averageQuizScore === null ? '-' : `${Math.round(summary.averageQuizScore)}%`}</strong><small>{formatCount(summary.quizAttemptCount)} quiz attempts</small></article>
      <article><BookOpenCheck size={17} /><span>Quiz questions</span><strong>{formatCount(summary.quizQuestionCount)}</strong><small>Across all attempts</small></article>
      <article><BarChart3 size={17} /><span>Total tokens</span><strong>{formatCount(summary.totalTokens)}</strong><small>{formatCount(summary.inputTokens)} input, {formatCount(summary.outputTokens)} output</small></article>
      <article><Coins size={17} /><span>Credits used</span><strong>{formatCredits(summary.reportedCredits)}</strong><small>Provider-reported only</small></article>
    </section>
    <div className="portal-analytics-grid">
      <section className="portal-analytics-scope"><div><span>Agent request scope</span><h3>Micro to large</h3></div>{(['micro', 'small', 'medium', 'large'] as const).map((scope) => {
        const count = summary.requestScopes[scope]
        const percentage = trackedScopes ? Math.round((count / trackedScopes) * 100) : 0
        return <div className="portal-scope-row" key={scope}><b>{scope}</b><i><em data-scope={scope} style={{ width: `${percentage}%` }} /></i><span>{count} <small>{percentage}%</small></span></div>
      })}{trackedScopes === 0 && <p>No classified Agent requests yet. Ask and Plan requests count toward usage totals but do not receive a coding scope.</p>}</section>
      <section className="portal-token-detail"><div><span>Token detail</span><h3>Reported model usage</h3></div><dl><div><dt>Input</dt><dd>{formatCount(summary.inputTokens)}</dd></div><div><dt>Cached input</dt><dd>{formatCount(summary.cachedInputTokens)}</dd></div><div><dt>Output</dt><dd>{formatCount(summary.outputTokens)}</dd></div><div><dt>Reasoning output</dt><dd>{formatCount(summary.reasoningOutputTokens)}</dd></div></dl></section>
    </div>
    <section className="portal-analytics-students"><header><div><span>Student detail</span><h3>Usage by student</h3></div><b>{props.analytics.students.length}</b></header>{props.analytics.students.length === 0 ? <p>No students are enrolled.</p> : <div className="portal-analytics-table" role="table" aria-label="AI usage by student">
      <div className="portal-analytics-row portal-analytics-columns" role="row"><span role="columnheader">Student</span><span role="columnheader">Requests</span><span role="columnheader">Avg length</span><span role="columnheader">Quiz score</span><span role="columnheader">Questions</span><span role="columnheader">Tokens</span><span role="columnheader">Credits</span></div>
      {props.analytics.students.map((student) => <div className="portal-analytics-row" key={student.studentId} role="row"><span role="cell"><b>{memberName(student.studentId)}</b><small>{memberEmail(student.studentId) || 'No email available'}</small></span><span role="cell">{formatCount(student.requestCount)}</span><span role="cell">{formatCount(student.averageRequestCharacters)} chars</span><span role="cell">{student.averageQuizScore === null ? '-' : `${Math.round(student.averageQuizScore)}%`}</span><span role="cell">{formatCount(student.quizQuestionCount)}</span><span role="cell">{formatCount(student.totalTokens)}</span><span role="cell">{formatCredits(student.reportedCredits)}</span></div>)}
    </div>}</section>
  </div>
}
