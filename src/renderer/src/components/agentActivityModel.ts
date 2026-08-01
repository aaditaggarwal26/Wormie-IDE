import type {
  AgentActivityEvent,
  AgentActivityFile,
  AgentActivityPhase,
  AgentActivityState,
  AgentStreamDelta
} from '@shared/contracts'

export type AgentStreamView = {
  operation: string
  text: string
}

export type AgentActivityViewState = {
  runId: string
  phases: AgentActivityEvent[]
  technical: AgentActivityEvent[]
  files: Partial<Record<'proposal' | 'apply', AgentActivityFile[]>>
  stream: AgentStreamView | null
}

const phaseOrder: AgentActivityPhase[] = ['context', 'learning', 'model', 'validation', 'quiz', 'proposal', 'approval', 'apply', 'complete']
const phaseSet = new Set<AgentActivityPhase>(phaseOrder)
const stateSet = new Set<AgentActivityState>(['pending', 'active', 'completed', 'failed', 'stopped'])
const kindSet = new Set<AgentActivityEvent['kind']>(['phase', 'protocol', 'files'])
const protocolSet = new Set(['item/started', 'item/completed', 'item/agentMessage/delta', 'turn/completed'])
const actionSet = new Set<AgentActivityFile['action']>(['create', 'update', 'applied'])
const streamTextCap = 24_000

const streamOperationLabels: Record<string, string> = {
  learning: 'Drafting your lesson',
  proposal: 'Drafting the code proposal',
  'change-concepts': 'Mapping the concepts in this change',
  'understanding-quiz': 'Writing your understanding check',
  'semantic-grade': 'Grading your answer',
  remediation: 'Preparing remediation'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function isRenderableAgentActivity(value: unknown): value is AgentActivityEvent {
  if (!isRecord(value)) return false
  if (
    typeof value.id !== 'string' || !value.id || value.id.length > 100 ||
    typeof value.runId !== 'string' || !value.runId || value.runId.length > 100 ||
    typeof value.timestamp !== 'string' || Number.isNaN(Date.parse(value.timestamp)) ||
    typeof value.kind !== 'string' || !kindSet.has(value.kind as AgentActivityEvent['kind']) ||
    typeof value.phase !== 'string' || !phaseSet.has(value.phase as AgentActivityPhase) ||
    typeof value.label !== 'string' || !value.label || value.label.length > 120 ||
    typeof value.state !== 'string' || !stateSet.has(value.state as AgentActivityState)
  ) return false
  if (value.detail !== undefined && (typeof value.detail !== 'string' || value.detail.length > 240)) return false
  if (value.protocolMethod !== undefined && (typeof value.protocolMethod !== 'string' || !protocolSet.has(value.protocolMethod))) return false
  if (value.files !== undefined) {
    if (!Array.isArray(value.files) || value.files.length > 50) return false
    if (!value.files.every((file) => isRecord(file) && typeof file.path === 'string' && file.path.length <= 260 && typeof file.action === 'string' && actionSet.has(file.action as AgentActivityFile['action']))) return false
  }
  return true
}

export function isRenderableStreamDelta(value: unknown): value is AgentStreamDelta {
  if (!isRecord(value)) return false
  return (
    typeof value.runId === 'string' && value.runId.length > 0 && value.runId.length <= 100 &&
    typeof value.operation === 'string' && value.operation.length > 0 && value.operation.length <= 60 &&
    typeof value.text === 'string' && value.text.length > 0 && value.text.length <= 16_000 &&
    (value.reset === undefined || typeof value.reset === 'boolean')
  )
}

export function streamOperationLabel(operation: string): string {
  return streamOperationLabels[operation] ?? `Streaming ${operation.replace(/[-_]/g, ' ')}`
}

export function initialAgentActivityState(runId: string): AgentActivityViewState {
  return { runId, phases: [], technical: [], files: {}, stream: null }
}

export function reduceAgentActivity(state: AgentActivityViewState, event: AgentActivityEvent): AgentActivityViewState {
  if (event.runId !== state.runId) return state
  if (event.kind === 'protocol') {
    return { ...state, technical: [...state.technical, event].slice(-120) }
  }
  if (event.kind === 'files') {
    if (event.phase !== 'proposal' && event.phase !== 'apply') return state
    return { ...state, files: { ...state.files, [event.phase]: event.files ?? [] } }
  }
  const terminal = event.state === 'failed' || event.state === 'stopped'
  const incomingPhaseIndex = phaseOrder.indexOf(event.phase)
  const phases = [
    ...state.phases
      .filter((item) => item.phase !== event.phase)
      // A failure or stop ends the run: no earlier phase keeps spinning.
      .map((item) => {
        if (item.state !== 'active') return item
        if (terminal) return { ...item, state: 'stopped' as const }
        if (event.state !== 'pending' && phaseOrder.indexOf(item.phase) < incomingPhaseIndex) {
          return { ...item, state: 'completed' as const }
        }
        return item
      }),
    event
  ].sort((left, right) => phaseOrder.indexOf(left.phase) - phaseOrder.indexOf(right.phase))
  const structuredResultLanded = event.state === 'completed' || event.state === 'failed' || event.state === 'stopped'
  return { ...state, phases, stream: structuredResultLanded ? null : state.stream }
}

export function reduceStreamDelta(state: AgentActivityViewState, delta: AgentStreamDelta): AgentActivityViewState {
  if (delta.runId !== state.runId) return state
  const text = !delta.reset && state.stream?.operation === delta.operation ? state.stream.text + delta.text : delta.text
  return { ...state, stream: { operation: delta.operation, text: text.length > streamTextCap ? text.slice(-streamTextCap) : text } }
}
