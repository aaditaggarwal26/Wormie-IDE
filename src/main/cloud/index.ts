import { createHash, randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { app, clipboard, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron'
import Store from 'electron-store'
import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import {
  IPC_CHANNELS,
  type AssignmentSubmission,
  type Classroom,
  type ClassroomAiAnalyticsSnapshot,
  type ClassroomAssignmentProgressSnapshot,
  type ClassroomCreateRequest,
  type ClassroomMasterySnapshot,
  type ClassroomOpenAssignmentResult,
  type ClassroomPublishRequest,
  type ClassroomUpdateRequest,
  type CloudAuthCredentials,
  type CloudAuthState,
  type WorkspaceSnapshot
} from '../../shared/contracts'
import { createAssignmentPackage, importAssignmentPackage } from '../assignments/package'
import { assignmentManifestSchema } from '../assignments/schema'
import { validateAssignmentSubmission } from '../assignments/submission'
import { isStudentWorkspaceRoot } from '../assignments/studentWorkspace'
import { assignmentBucket, assignmentSubmissionBucket, supabasePublishableKey, supabaseUrl } from './config'
import { inviteCodeFrom } from './invite'
import { buildMasteryEvents, MasterySyncQueue, readMasteryProfile } from './masterySync'
import { SecureAuthStorage } from './secureAuthStorage'

const maxCloudPackageBytes = 40 * 1024 * 1024
const emailSchema = z.email().max(320).transform((value) => value.trim().toLowerCase())
const credentialsSchema = z.object({
  email: emailSchema,
  password: z.string().min(8).max(128)
}).strict()
const createClassroomSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000)
}).strict()
const classroomUpdateSchema = z.object({
  classroomId: z.uuid(),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000)
}).strict()
const maxCloudSubmissionBytes = 16 * 1024 * 1024
const publishSchema = z.object({
  classroomId: z.uuid(),
  workspaceRoot: z.string().min(1).max(4096),
  dueAt: z.iso.datetime().refine((value) => Date.parse(value) > Date.now(), 'The due date must be in the future.').nullable()
}).strict()
const isoTimestampSchema = z.string().refine((value) => Number.isFinite(Date.parse(value)), 'Invalid timestamp.')
const analyticsNumberSchema = z.coerce.number().finite().min(0).max(Number.MAX_SAFE_INTEGER)
const masteryRowSchema = z.object({ classroom_id: z.uuid(), student_id: z.uuid(), concept_id: z.string(), concept_name: z.string(), mastery: z.number(), attempts: z.number(), correct: z.number(), updated_at: z.string() })
const masteryEventRowSchema = z.object({ student_id: z.uuid(), assignment_id: z.uuid().nullable(), quiz_id: z.uuid(), attempt: z.number(), score: z.number(), passed: z.boolean(), title: z.string(), completed_at: z.string() })
const analyticsRowSchema = z.object({
  student_id: z.uuid(),
  request_count: analyticsNumberSchema,
  total_request_characters: analyticsNumberSchema,
  average_request_characters: analyticsNumberSchema,
  quiz_attempt_count: analyticsNumberSchema,
  quiz_question_count: analyticsNumberSchema,
  average_quiz_score: z.coerce.number().min(0).max(100).nullable(),
  micro_requests: analyticsNumberSchema,
  small_requests: analyticsNumberSchema,
  medium_requests: analyticsNumberSchema,
  large_requests: analyticsNumberSchema,
  input_tokens: analyticsNumberSchema,
  cached_input_tokens: analyticsNumberSchema,
  output_tokens: analyticsNumberSchema,
  reasoning_output_tokens: analyticsNumberSchema,
  total_tokens: analyticsNumberSchema,
  reported_credits: z.coerce.number().min(0).max(1_000_000).nullable(),
  last_activity_at: isoTimestampSchema.nullable()
})
const assignmentProgressRowSchema = z.object({
  assignment_id: z.uuid(),
  student_id: z.uuid(),
  status: z.enum(['not-started', 'in-progress', 'submitted']),
  completed_tasks: z.coerce.number().int().min(0).max(50),
  total_tasks: z.coerce.number().int().min(1).max(50),
  started_at: isoTimestampSchema.nullable(),
  updated_at: isoTimestampSchema.nullable(),
  submitted_at: isoTimestampSchema.nullable(),
  submission_available: z.boolean(),
  request_count: analyticsNumberSchema,
  average_request_characters: analyticsNumberSchema,
  quiz_attempt_count: analyticsNumberSchema,
  quiz_question_count: analyticsNumberSchema,
  average_quiz_score: z.coerce.number().min(0).max(100).nullable(),
  micro_requests: analyticsNumberSchema,
  small_requests: analyticsNumberSchema,
  medium_requests: analyticsNumberSchema,
  large_requests: analyticsNumberSchema,
  total_tokens: analyticsNumberSchema,
  reported_credits: z.coerce.number().min(0).max(1_000_000).nullable(),
  ai_last_activity_at: isoTimestampSchema.nullable()
})
const submissionMetadataSchema = z.object({
  classroom_id: z.uuid(),
  assignment_id: z.uuid(),
  student_id: z.uuid(),
  submission_path: z.string().min(1).max(500),
  submission_sha256: z.string().regex(/^[a-f0-9]{64}$/),
  submission_bytes: z.coerce.number().int().min(1).max(maxCloudSubmissionBytes)
})
const submissionAssignmentSchema = z.object({
  classroom_id: z.uuid(),
  local_assignment_id: z.uuid(),
  manifest: assignmentManifestSchema,
  manifest_revision: z.string().regex(/^[a-f0-9]{64}$/)
})
const classroomRowSchema = z.object({
  id: z.uuid(), name: z.string(), description: z.string(), owner_id: z.uuid(), created_at: z.string()
})
const memberRowSchema = z.object({
  classroom_id: z.uuid(), user_id: z.uuid(), role: z.enum(['teacher', 'student']), joined_at: z.string()
})
const inviteRowSchema = z.object({ classroom_id: z.uuid(), code: z.string().regex(/^[a-f0-9]{32}$/) })
const profileRowSchema = z.object({ id: z.uuid(), display_name: z.string() })
const assignmentRowSchema = z.object({
  id: z.uuid(), classroom_id: z.uuid(), local_assignment_id: z.uuid(), title: z.string(), summary: z.string(),
  published_at: z.string(), due_at: z.string().nullable(), published_by: z.uuid()
})
const downloadableAssignmentSchema = z.object({ id: z.uuid(), title: z.string(), package_path: z.string(), package_sha256: z.string().regex(/^[a-f0-9]{64}$/) })

function cleanError(error: unknown, fallback: string): Error {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    return new Error(error.message)
  }
  return new Error(fallback)
}

const authErrorFallbacks = {
  'sign-in': 'Could not sign in.',
  'sign-up': 'Could not create your account.',
  'reset-password': 'Could not send the password reset email.',
  'resend-confirmation': 'Could not resend the confirmation email.'
} as const

function authError(error: unknown, action: keyof typeof authErrorFallbacks): Error {
  const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : null
  if (code === 'invalid_credentials') {
    return new Error("We couldn't sign you in. Check your email and password, or create an account first.")
  }
  if (code === 'email_not_confirmed') {
    return new Error('Confirm your email address before signing in.')
  }
  if (code === 'user_already_exists' || code === 'email_exists') {
    return new Error('An account already exists for this email. Sign in instead.')
  }
  if (code === 'weak_password') {
    return new Error('Choose a stronger password and try again.')
  }
  if (code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit') {
    return new Error('Too many account attempts. Wait a moment, then try again.')
  }
  if (code === 'signup_disabled') {
    return new Error('New account creation is currently unavailable.')
  }
  return cleanError(error, authErrorFallbacks[action])
}

function authState(user: { id: string; email?: string | null } | null, emailConfirmationRequired = false): CloudAuthState {
  return {
    user: user?.email ? { id: user.id, email: user.email } : null,
    ...(emailConfirmationRequired ? { emailConfirmationRequired: true } : {})
  }
}

function samePath(left: string, right: string): boolean {
  const normalize = (value: string) => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value)
  return normalize(left) === normalize(right)
}

export function registerCloudHandlers(
  getWorkspaceRoot: () => string | null,
  setWorkspace: (rootPath: string) => Promise<WorkspaceSnapshot>,
  isTrustedSender: (event: IpcMainInvokeEvent) => boolean,
  takePendingInvite: () => string | null
): void {
  const client = createClient(supabaseUrl, supabasePublishableKey, {
    auth: {
      autoRefreshToken: true,
      detectSessionInUrl: false,
      persistSession: true,
      storage: new SecureAuthStorage()
    }
  })
  const preferences = new Store<{ offline?: boolean }>({ name: 'cloud-preferences' })
  const masterySyncStore = new Store({ name: 'classroom-mastery-sync' })
  const masteryQueue = new MasterySyncQueue(masterySyncStore)
  const masteryMarksSchema = z.record(z.string(), z.string())
  const masterySyncIntervalMs = 5 * 60_000

  function assertTrusted(event: IpcMainInvokeEvent): void {
    if (!isTrustedSender(event)) throw new Error('Cloud access was denied for this window.')
  }

  function isOffline(): boolean {
    return preferences.get('offline') === true
  }

  /**
   * Queues every local assessment the student has not sent to each classroom they are enrolled in, then
   * flushes the queue through record_classroom_mastery_event. Building and sending are separate on purpose:
   * an offline or signed-out session still queues nothing new (no membership list) but never drops what is
   * already queued, and a failed send stays queued for the next call.
   */
  async function syncClassroomMastery(): Promise<number> {
    if (isOffline()) return masteryQueue.pendingCount()
    const session = await client.auth.getUser()
    const studentId = session.data.user?.id
    if (!studentId) return masteryQueue.pendingCount()
    const profile = readMasteryProfile()
    if (profile) {
      const memberships = await client.from('classroom_members').select('classroom_id').eq('user_id', studentId).eq('role', 'student')
      if (!memberships.error) {
        const marks = masteryMarksSchema.safeParse(masterySyncStore.get('marks')).data ?? {}
        const now = new Date().toISOString()
        const next = { ...marks }
        for (const row of z.array(z.object({ classroom_id: z.uuid() })).parse(memberships.data ?? [])) {
          const since = marks[row.classroom_id] ?? null
          for (const masteryEvent of buildMasteryEvents(profile, { classroomId: row.classroom_id, studentId, since, now })) {
            masteryQueue.enqueue(masteryEvent)
            // The mark advances at queue time, not at send time: the queue itself owns the retry.
            if (!next[row.classroom_id] || masteryEvent.completedAt > next[row.classroom_id]) next[row.classroom_id] = masteryEvent.completedAt
          }
        }
        masterySyncStore.set('marks', next)
      }
    }
    await masteryQueue.flush(async (masteryEvent) => {
      const { error } = await client.rpc('record_classroom_mastery_event', { event_payload: masteryEvent })
      if (error) throw cleanError(error, 'Could not sync mastery evidence.')
    })
    return masteryQueue.pendingCount()
  }

  async function requireUser(): Promise<{ id: string; email: string }> {
    if (isOffline()) throw new Error('Classrooms are unavailable in offline mode. Sign in to use them again.')
    const { data, error } = await client.auth.getUser()
    if (error || !data.user?.email) throw new Error('Sign in to use classrooms.')
    return { id: data.user.id, email: data.user.email }
  }

  async function listClassrooms(user?: { id: string; email: string }): Promise<Classroom[]> {
    const currentUser = user ?? await requireUser()
    const [classroomsResult, membersResult, invitesResult, assignmentsResult] = await Promise.all([
      client.from('classrooms').select('id,name,description,owner_id,created_at').order('created_at'),
      client.from('classroom_members').select('classroom_id,user_id,role,joined_at'),
      client.from('classroom_invites').select('classroom_id,code').is('revoked_at', null),
      client.from('classroom_assignments').select('id,classroom_id,local_assignment_id,title,summary,published_at,due_at,published_by').order('published_at', { ascending: false })
    ])
    for (const result of [classroomsResult, membersResult, invitesResult, assignmentsResult]) {
      if (result.error) throw cleanError(result.error, 'Could not load classrooms.')
    }

    const classroomRows = z.array(classroomRowSchema).parse(classroomsResult.data ?? [])
    const memberRows = z.array(memberRowSchema).parse(membersResult.data ?? [])
    const inviteRows = z.array(inviteRowSchema).parse(invitesResult.data ?? [])
    const assignmentRows = z.array(assignmentRowSchema).parse(assignmentsResult.data ?? [])
    const userIds = [...new Set(memberRows.map((member) => member.user_id))]
    let profileRows: z.infer<typeof profileRowSchema>[] = []
    if (userIds.length > 0) {
      const profilesResult = await client.from('profiles').select('id,display_name').in('id', userIds)
      if (profilesResult.error) throw cleanError(profilesResult.error, 'Could not load classroom members.')
      profileRows = z.array(profileRowSchema).parse(profilesResult.data ?? [])
    }
    const profiles = new Map(profileRows.map((profile) => [profile.id, profile]))
    const invites = new Map(inviteRows.map((invite) => [invite.classroom_id, invite.code]))

    return classroomRows.map((classroom) => {
      const members = memberRows
        .filter((member) => member.classroom_id === classroom.id)
        .map((member) => {
          const profile = profiles.get(member.user_id)
          return {
            userId: member.user_id,
            email: member.user_id === currentUser.id ? currentUser.email : null,
            displayName: profile?.display_name ?? 'Wormie user',
            role: member.role,
            joinedAt: member.joined_at
          }
        })
        .sort((left, right) => left.role.localeCompare(right.role) || left.displayName.localeCompare(right.displayName))
      const role = memberRows.find((member) => member.classroom_id === classroom.id && member.user_id === currentUser.id)?.role ?? 'student'
      const code = invites.get(classroom.id) ?? null
      return {
        id: classroom.id,
        name: classroom.name,
        description: classroom.description,
        ownerId: classroom.owner_id,
        role,
        inviteCode: role === 'teacher' ? code : null,
        inviteLink: role === 'teacher' && code ? `wormie://join/${code}` : null,
        createdAt: classroom.created_at,
        members,
        assignments: assignmentRows
          .filter((assignment) => assignment.classroom_id === classroom.id)
          .map((assignment) => ({
            id: assignment.id,
            localAssignmentId: assignment.local_assignment_id,
            title: assignment.title,
            summary: assignment.summary,
            publishedAt: assignment.published_at,
            dueAt: assignment.due_at,
            publishedBy: assignment.published_by
          }))
      }
    })
  }

  ipcMain.handle(IPC_CHANNELS.cloudGetAuth, async (event): Promise<CloudAuthState> => {
    assertTrusted(event)
    if (isOffline()) return { user: null, offline: true }
    const { data, error } = await client.auth.getSession()
    if (error) throw cleanError(error, 'Could not restore your account session.')
    return authState(data.session?.user ?? null)
  })

  ipcMain.handle(IPC_CHANNELS.cloudGetPendingInvite, (event): string | null => {
    assertTrusted(event)
    return takePendingInvite()
  })

  ipcMain.handle(IPC_CHANNELS.cloudSignUp, async (event, input: CloudAuthCredentials): Promise<CloudAuthState> => {
    assertTrusted(event)
    const credentials = credentialsSchema.parse(input)
    const { data, error } = await client.auth.signUp({
      email: credentials.email,
      password: credentials.password,
      options: { data: { display_name: credentials.email.split('@')[0] } }
    })
    if (error) throw authError(error, 'sign-up')
    if (data.session?.user) preferences.delete('offline')
    return authState(data.session?.user ?? null, Boolean(data.user && !data.session))
  })

  ipcMain.handle(IPC_CHANNELS.cloudSignIn, async (event, input: CloudAuthCredentials): Promise<CloudAuthState> => {
    assertTrusted(event)
    const credentials = credentialsSchema.parse(input)
    const { data, error } = await client.auth.signInWithPassword(credentials)
    if (error) throw authError(error, 'sign-in')
    preferences.delete('offline')
    // Anything recorded while signed out or offline drains here.
    void syncClassroomMastery().catch(() => undefined)
    return authState(data.user)
  })

  ipcMain.handle(IPC_CHANNELS.cloudResetPassword, async (event, input: string): Promise<void> => {
    assertTrusted(event)
    const email = emailSchema.parse(input)
    const { error } = await client.auth.resetPasswordForEmail(email)
    if (error) throw authError(error, 'reset-password')
  })

  ipcMain.handle(IPC_CHANNELS.cloudResendConfirmation, async (event, input: string): Promise<void> => {
    assertTrusted(event)
    const email = emailSchema.parse(input)
    const { error } = await client.auth.resend({ type: 'signup', email })
    if (error) throw authError(error, 'resend-confirmation')
  })

  ipcMain.handle(IPC_CHANNELS.cloudSetOffline, async (event, enabled: boolean): Promise<CloudAuthState> => {
    assertTrusted(event)
    if (typeof enabled !== 'boolean') throw new Error('The offline mode request is invalid.')
    if (enabled) {
      preferences.set('offline', true)
      return { user: null, offline: true }
    }
    // Restore the session before clearing the preference, so a failed attempt (e.g. no
    // network) leaves the app in offline mode on the next launch instead of half-signed-out.
    const { data, error } = await client.auth.getSession()
    if (error) throw cleanError(error, 'Could not restore your account session.')
    preferences.delete('offline')
    return authState(data.session?.user ?? null)
  })

  ipcMain.handle(IPC_CHANNELS.cloudSignOut, async (event): Promise<void> => {
    assertTrusted(event)
    const { error } = await client.auth.signOut()
    if (error) throw cleanError(error, 'Could not sign out.')
  })

  ipcMain.handle(IPC_CHANNELS.cloudListClassrooms, async (event): Promise<Classroom[]> => {
    assertTrusted(event)
    void syncClassroomMastery().catch(() => undefined)
    return listClassrooms()
  })

  ipcMain.handle(IPC_CHANNELS.cloudCreateClassroom, async (event, input: ClassroomCreateRequest): Promise<Classroom[]> => {
    assertTrusted(event)
    const request = createClassroomSchema.parse(input)
    const user = await requireUser()
    const { error } = await client.rpc('create_classroom', {
      classroom_name: request.name,
      classroom_description: request.description
    })
    if (error) throw cleanError(error, 'Could not create the classroom.')
    return listClassrooms(user)
  })

  ipcMain.handle(IPC_CHANNELS.cloudUpdateClassroom, async (event, input: ClassroomUpdateRequest): Promise<Classroom[]> => {
    assertTrusted(event)
    const request = classroomUpdateSchema.parse(input)
    const user = await requireUser()
    const { error } = await client.from('classrooms')
      .update({ name: request.name, description: request.description })
      .eq('id', request.classroomId)
      .select('id')
      .single()
    if (error) throw cleanError(error, 'Could not update the classroom. Only its teacher can change these details.')
    return listClassrooms(user)
  })

  ipcMain.handle(IPC_CHANNELS.cloudAddStudent, async (event, classroomId: string, email: string): Promise<Classroom[]> => {
    assertTrusted(event)
    const id = z.uuid().parse(classroomId)
    const normalizedEmail = emailSchema.parse(email)
    const user = await requireUser()
    const { data, error } = await client.rpc('add_classroom_student_by_email', {
      student_email: normalizedEmail,
      target_classroom_id: id
    })
    if (error) throw cleanError(error, 'Could not add the student.')
    if (data !== true) throw new Error('No eligible account could be added. Check the email or send an invitation instead.')
    return listClassrooms(user)
  })

  ipcMain.handle(IPC_CHANNELS.cloudRemoveStudent, async (event, classroomId: string, userId: string): Promise<Classroom[]> => {
    assertTrusted(event)
    const id = z.uuid().parse(classroomId)
    const studentId = z.uuid().parse(userId)
    const user = await requireUser()
    const { data, error } = await client.rpc('remove_classroom_student', {
      student_user_id: studentId,
      target_classroom_id: id
    })
    if (error) throw cleanError(error, 'Could not remove the student.')
    if (data !== true) throw new Error('The student is no longer enrolled in this classroom.')
    return listClassrooms(user)
  })

  ipcMain.handle(IPC_CHANNELS.cloudLeaveClassroom, async (event, classroomId: string): Promise<Classroom[]> => {
    assertTrusted(event)
    const id = z.uuid().parse(classroomId)
    const user = await requireUser()
    const { data, error } = await client.rpc('leave_classroom', { target_classroom_id: id })
    if (error) throw cleanError(error, 'Could not leave the classroom.')
    if (data !== true) throw new Error('Only enrolled students can leave this classroom.')
    return listClassrooms(user)
  })

  ipcMain.handle(IPC_CHANNELS.cloudListClassroomMastery, async (event, classroomId: string): Promise<ClassroomMasterySnapshot> => {
    assertTrusted(event)
    const id = z.uuid().parse(classroomId)
    await requireUser()
    // Send this device's own evidence first so a student reading the tab sees their own work land.
    await syncClassroomMastery().catch(() => undefined)
    const [masteryResult, eventsResult] = await Promise.all([
      client.from('classroom_mastery').select('classroom_id,student_id,concept_id,concept_name,mastery,attempts,correct,updated_at').eq('classroom_id', id).order('updated_at', { ascending: false }),
      client.from('classroom_mastery_events').select('student_id,assignment_id,quiz_id,attempt,score,passed,title,completed_at').eq('classroom_id', id).order('completed_at', { ascending: false }).limit(100)
    ])
    if (masteryResult.error) throw cleanError(masteryResult.error, 'Could not load classroom mastery.')
    if (eventsResult.error) throw cleanError(eventsResult.error, 'Could not load classroom mastery activity.')
    return {
      classroomId: id,
      concepts: z.array(masteryRowSchema).parse(masteryResult.data ?? []).map((row) => ({
        studentId: row.student_id,
        conceptId: row.concept_id,
        conceptName: row.concept_name,
        mastery: row.mastery,
        attempts: row.attempts,
        correct: row.correct,
        updatedAt: row.updated_at
      })),
      events: z.array(masteryEventRowSchema).parse(eventsResult.data ?? []).map((row) => ({
        studentId: row.student_id,
        assignmentId: row.assignment_id,
        quizId: row.quiz_id,
        attempt: row.attempt,
        score: row.score,
        passed: row.passed,
        title: row.title,
        completedAt: row.completed_at
      })),
      pendingSyncCount: masteryQueue.pendingCount(id)
    }
  })

  ipcMain.handle(IPC_CHANNELS.cloudListClassroomAiAnalytics, async (event, classroomId: string): Promise<ClassroomAiAnalyticsSnapshot> => {
    assertTrusted(event)
    const id = z.uuid().parse(classroomId)
    await requireUser()
    const result = await client.rpc('get_classroom_ai_analytics', { target_classroom_id: id })
    if (result.error) throw cleanError(result.error, 'Could not load classroom AI analytics.')
    return {
      classroomId: id,
      students: z.array(analyticsRowSchema).parse(result.data ?? []).map((row) => ({
        studentId: row.student_id,
        requestCount: row.request_count,
        totalRequestCharacters: row.total_request_characters,
        averageRequestCharacters: row.average_request_characters,
        quizAttemptCount: row.quiz_attempt_count,
        quizQuestionCount: row.quiz_question_count,
        averageQuizScore: row.average_quiz_score,
        requestScopes: { micro: row.micro_requests, small: row.small_requests, medium: row.medium_requests, large: row.large_requests },
        inputTokens: row.input_tokens,
        cachedInputTokens: row.cached_input_tokens,
        outputTokens: row.output_tokens,
        reasoningOutputTokens: row.reasoning_output_tokens,
        totalTokens: row.total_tokens,
        reportedCredits: row.reported_credits,
        lastActivityAt: row.last_activity_at
      })),
      pendingSyncCount: 0
    }
  })

  ipcMain.handle(IPC_CHANNELS.cloudListAssignmentProgress, async (event, classroomId: string): Promise<ClassroomAssignmentProgressSnapshot> => {
    assertTrusted(event)
    const id = z.uuid().parse(classroomId)
    await requireUser()
    const result = await client.rpc('get_classroom_assignment_overview', { target_classroom_id: id })
    if (result.error) throw cleanError(result.error, 'Could not load assignment progress.')
    return {
      classroomId: id,
      entries: z.array(assignmentProgressRowSchema).parse(result.data ?? []).map((row) => ({
        assignmentId: row.assignment_id,
        studentId: row.student_id,
        status: row.status,
        completedTasks: row.completed_tasks,
        totalTasks: row.total_tasks,
        startedAt: row.started_at,
        updatedAt: row.updated_at,
        submittedAt: row.submitted_at,
        submissionAvailable: row.submission_available,
        aiUsage: {
          requestCount: row.request_count,
          averageRequestCharacters: row.average_request_characters,
          quizAttemptCount: row.quiz_attempt_count,
          quizQuestionCount: row.quiz_question_count,
          averageQuizScore: row.average_quiz_score,
          requestScopes: { micro: row.micro_requests, small: row.small_requests, medium: row.medium_requests, large: row.large_requests },
          totalTokens: row.total_tokens,
          reportedCredits: row.reported_credits,
          lastActivityAt: row.ai_last_activity_at
        }
      }))
    }
  })

  ipcMain.handle(IPC_CHANNELS.cloudOpenAssignmentSubmission, async (event, assignmentId: string, studentId: string): Promise<AssignmentSubmission> => {
    assertTrusted(event)
    const targetAssignmentId = z.uuid().parse(assignmentId)
    const targetStudentId = z.uuid().parse(studentId)
    await requireUser()
    const [metadataResult, assignmentResult] = await Promise.all([
      client.from('classroom_assignment_progress')
        .select('classroom_id,assignment_id,student_id,submission_path,submission_sha256,submission_bytes')
        .eq('assignment_id', targetAssignmentId)
        .eq('student_id', targetStudentId)
        .eq('status', 'submitted')
        .single(),
      client.from('classroom_assignments')
        .select('classroom_id,local_assignment_id,manifest,manifest_revision')
        .eq('id', targetAssignmentId)
        .single()
    ])
    if (metadataResult.error) throw cleanError(metadataResult.error, 'Could not find this student submission.')
    if (assignmentResult.error) throw cleanError(assignmentResult.error, 'Could not verify the submitted assignment.')
    const metadata = submissionMetadataSchema.parse(metadataResult.data)
    const assignment = submissionAssignmentSchema.parse(assignmentResult.data)
    if (metadata.assignment_id !== targetAssignmentId || metadata.student_id !== targetStudentId || metadata.classroom_id !== assignment.classroom_id) {
      throw new Error('The submission metadata does not match the classroom assignment.')
    }
    const download = await client.storage.from(assignmentSubmissionBucket).download(metadata.submission_path)
    if (download.error) throw cleanError(download.error, 'Could not download the student submission.')
    if (download.data.size !== metadata.submission_bytes || download.data.size > maxCloudSubmissionBytes) {
      throw new Error('The cloud submission size does not match its recorded metadata.')
    }
    const payload = Buffer.from(await download.data.arrayBuffer())
    if (createHash('sha256').update(payload).digest('hex') !== metadata.submission_sha256) {
      throw new Error('The cloud submission failed its integrity check.')
    }
    let raw: unknown
    try {
      raw = JSON.parse(payload.toString('utf8'))
    } catch {
      throw new Error('The cloud submission contains invalid JSON.')
    }
    return validateAssignmentSubmission(raw, assignment.manifest, assignment.manifest_revision)
  })

  ipcMain.handle(IPC_CHANNELS.cloudJoinClassroom, async (event, invite: string): Promise<Classroom[]> => {
    assertTrusted(event)
    const user = await requireUser()
    const { error } = await client.rpc('join_classroom', { invite_code: inviteCodeFrom(invite) })
    if (error) throw cleanError(error, 'Could not join the classroom.')
    return listClassrooms(user)
  })

  ipcMain.handle(IPC_CHANNELS.cloudRotateInvite, async (event, classroomId: string): Promise<Classroom[]> => {
    assertTrusted(event)
    const id = z.uuid().parse(classroomId)
    const user = await requireUser()
    const { error } = await client.rpc('rotate_classroom_invite', { target_classroom_id: id })
    if (error) throw cleanError(error, 'Could not replace the classroom invitation.')
    return listClassrooms(user)
  })

  ipcMain.handle(IPC_CHANNELS.cloudCopyInvite, (event, inviteLink: string): void => {
    assertTrusted(event)
    if (!/^wormie:\/\/join\/[a-f0-9]{32}$/.test(inviteLink)) throw new Error('The classroom invitation is invalid.')
    clipboard.writeText(inviteLink)
  })

  ipcMain.handle(IPC_CHANNELS.cloudPublishAssignment, async (event, input: ClassroomPublishRequest): Promise<Classroom[]> => {
    assertTrusted(event)
    const request = publishSchema.parse(input)
    const activeRoot = getWorkspaceRoot()
    if (!activeRoot || !samePath(activeRoot, request.workspaceRoot)) throw new Error('The active workspace changed. Open the assignment again before publishing.')
    if (await isStudentWorkspaceRoot(activeRoot)) throw new Error('Student assignment copies cannot be published as classroom assignments.')
    const user = await requireUser()
    const assignmentPackage = await createAssignmentPackage(activeRoot)
    const cloudAssignmentId = randomUUID()
    const packagePath = `${request.classroomId}/${cloudAssignmentId}/package.json`
    const packageSha256 = createHash('sha256').update(assignmentPackage.payload).digest('hex')
    const payload = new Blob([assignmentPackage.payload], { type: 'application/json' })
    const upload = await client.storage.from(assignmentBucket).upload(packagePath, payload, {
      contentType: 'application/json',
      upsert: false
    })
    if (upload.error) throw cleanError(upload.error, 'Could not upload the assignment project.')

    const manifest = assignmentPackage.value.assignment
    const insert = await client.from('classroom_assignments').insert({
      id: cloudAssignmentId,
      classroom_id: request.classroomId,
      local_assignment_id: manifest.id,
      title: manifest.title,
      summary: manifest.summary,
      due_at: request.dueAt,
      manifest,
      manifest_revision: assignmentPackage.assignmentRevision,
      package_sha256: packageSha256,
      package_path: packagePath,
      published_by: user.id
    })
    if (insert.error) {
      await client.storage.from(assignmentBucket).remove([packagePath])
      throw cleanError(insert.error, 'Could not publish the assignment.')
    }
    return listClassrooms(user)
  })

  ipcMain.handle(IPC_CHANNELS.cloudOpenAssignment, async (event, assignmentId: string): Promise<ClassroomOpenAssignmentResult | null> => {
    assertTrusted(event)
    const id = z.uuid().parse(assignmentId)
    await requireUser()
    const assignmentResult = await client.from('classroom_assignments').select('id,title,package_path,package_sha256').eq('id', id).single()
    if (assignmentResult.error) throw cleanError(assignmentResult.error, 'Could not find the assignment.')
    const assignment = downloadableAssignmentSchema.parse(assignmentResult.data)
    const destination = await dialog.showOpenDialog({
      title: 'Choose where to create the assignment project',
      properties: ['openDirectory', 'createDirectory']
    })
    if (destination.canceled || !destination.filePaths[0]) return null

    const download = await client.storage.from(assignmentBucket).download(assignment.package_path)
    if (download.error) throw cleanError(download.error, 'Could not download the assignment project.')
    if (download.data.size > maxCloudPackageBytes) throw new Error('The classroom assignment package is larger than 40 MB.')

    const temporaryDirectory = await fs.mkdtemp(path.join(app.getPath('temp'), 'wormie-assignment-'))
    const temporaryPath = path.join(temporaryDirectory, 'package.json')
    try {
      const packageBuffer = Buffer.from(await download.data.arrayBuffer())
      if (createHash('sha256').update(packageBuffer).digest('hex') !== assignment.package_sha256) {
        throw new Error('The classroom assignment failed its integrity check.')
      }
      await fs.writeFile(temporaryPath, packageBuffer, { flag: 'wx' })
      const imported = await importAssignmentPackage(temporaryPath, destination.filePaths[0])
      return {
        workspace: await setWorkspace(imported.rootPath),
        assignmentTitle: imported.assignmentTitle,
        fileCount: imported.fileCount
      }
    } finally {
      await fs.rm(temporaryDirectory, { recursive: true, force: true }).catch(() => undefined)
    }
  })

  // A student who never opens the classroom portal still reports in, and a queue that failed while
  // the network was down drains without needing the user to do anything.
  setInterval(() => void syncClassroomMastery().catch(() => undefined), masterySyncIntervalMs).unref()
}
