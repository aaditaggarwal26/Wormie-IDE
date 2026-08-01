import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CodeProposal } from '@shared/contracts'
import { reloadCleanDocumentsFromDisk, useWorkbench } from './workbench'

const document = (path: string, overrides: Partial<import('./workbench').EditorDocument> = {}): import('./workbench').EditorDocument => ({
  path,
  name: path.split('/').at(-1)!,
  language: 'typescript',
  content: 'disk',
  savedContent: 'disk',
  fingerprint: 'a'.repeat(64),
  view: { line: 1, column: 1, scrollTop: 0, scrollLeft: 0 },
  ...overrides
})

afterEach(() => useWorkbench.setState({
  workspace: null,
  documents: [],
  activePath: null,
  revealLine: null,
  proposalReview: null,
  closedPaths: [],
  externalChanges: {},
  autosave: { mode: 'afterDelay', delayMs: 1000, saveOnExit: true },
  bottomView: 'output',
  output: [],
  unseenOutputCount: 0,
  problems: [],
  knowledgeVersion: 0
}))

describe('output log', () => {
  it('caps the log, keeps the current view, and counts unseen messages', () => {
    useWorkbench.setState({ bottomView: 'terminal', output: [], unseenOutputCount: 0 })
    for (let index = 0; index < 505; index += 1) useWorkbench.getState().addOutput(`line ${index}`)

    const state = useWorkbench.getState()
    expect(state.output).toHaveLength(500)
    expect(state.output[0]).toBe('line 5')
    expect(state.bottomView).toBe('terminal')
    expect(state.unseenOutputCount).toBe(505)

    useWorkbench.getState().setBottomView('output')
    expect(useWorkbench.getState().unseenOutputCount).toBe(0)
  })

  it('does not count messages while the output view is visible', () => {
    useWorkbench.setState({ bottomView: 'output', output: [], unseenOutputCount: 0 })
    useWorkbench.getState().addOutput('visible message')
    expect(useWorkbench.getState().unseenOutputCount).toBe(0)
  })
})

describe('knowledge version', () => {
  it('increments so knowledge consumers can refetch', () => {
    useWorkbench.getState().bumpKnowledgeVersion()
    useWorkbench.getState().bumpKnowledgeVersion()
    expect(useWorkbench.getState().knowledgeVersion).toBe(2)
  })
})

describe('reloadCleanDocumentsFromDisk', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('refreshes clean buffers from disk and leaves dirty buffers alone', async () => {
    const readFile = vi.fn(async (path: string) => ({
      path,
      name: 'clean.ts',
      language: 'typescript',
      content: 'replaced on disk',
      fingerprint: 'b'.repeat(64)
    }))
    vi.stubGlobal('window', { desktop: { readFile } })
    useWorkbench.setState({
      documents: [
        document('/repo/clean.ts', { content: 'stale', savedContent: 'stale' }),
        document('/repo/dirty.ts', { content: 'edited', savedContent: 'saved' })
      ]
    })

    await reloadCleanDocumentsFromDisk()

    const [clean, dirty] = useWorkbench.getState().documents
    expect(clean).toMatchObject({
      content: 'replaced on disk',
      savedContent: 'replaced on disk',
      fingerprint: 'b'.repeat(64)
    })
    expect(dirty).toMatchObject({ content: 'edited', savedContent: 'saved', fingerprint: 'a'.repeat(64) })
    expect(readFile).toHaveBeenCalledTimes(1)
    expect(readFile).toHaveBeenCalledWith('/repo/clean.ts')
  })

  it('keeps the buffer when the file can no longer be read', async () => {
    vi.stubGlobal('window', { desktop: { readFile: vi.fn(async () => { throw new Error('gone') }) } })
    useWorkbench.setState({
      documents: [document('/repo/clean.ts', { content: 'kept', savedContent: 'kept' })]
    })

    await reloadCleanDocumentsFromDisk()

    expect(useWorkbench.getState().documents[0]).toMatchObject({ content: 'kept', savedContent: 'kept' })
  })
})

describe('proposal preview state', () => {
  it('keeps editor content unchanged until reviewed changes are applied', () => {
    const filePath = '/repo/src/value.ts'
    const before = 'export const value = 1\n'
    const after = 'export const value = 2\n'
    const proposal: CodeProposal = {
      id: 'proposal-1',
      sessionId: 'session-1',
      summary: 'Update the value',
      changes: [{
        relativePath: 'src/value.ts',
        action: 'update',
        originalContent: before,
        content: after,
        explanation: 'Use the new value'
      }],
      risks: [],
      verification: ['Run tests']
    }
    useWorkbench.setState({
      documents: [{
        path: filePath,
        name: 'value.ts',
        language: 'typescript',
        content: before,
        savedContent: before,
        fingerprint: '0'.repeat(64),
        view: { line: 1, column: 1, scrollTop: 0, scrollLeft: 0 }
      }],
      activePath: filePath,
      proposalReview: null
    })

    useWorkbench.getState().beginProposalReview(proposal, '/repo', 'darwin')

    expect(useWorkbench.getState().documents[0]).toMatchObject({ content: before, savedContent: before })
    expect(useWorkbench.getState().proposalReview?.files[0]).toMatchObject({
      originalContent: before,
      modifiedContent: after
    })

    useWorkbench.getState().updateProposalReviewFile('src/value.ts', {
      modifiedContent: after,
      pendingBlocks: 0,
      keptBlocks: 1
    })
    useWorkbench.getState().completeProposalReview([filePath])

    expect(useWorkbench.getState().documents[0]).toMatchObject({ content: after, savedContent: after })
  })
})

describe('safe editor state', () => {
  it('records closed editors and removes them after reopening', () => {
    useWorkbench.setState({ documents: [document('/repo/a.ts')], activePath: '/repo/a.ts', closedPaths: [] })
    useWorkbench.getState().closeDocument('/repo/a.ts')
    expect(useWorkbench.getState().closedPaths).toEqual(['/repo/a.ts'])
    useWorkbench.getState().removeClosedPath('/repo/a.ts')
    expect(useWorkbench.getState().closedPaths).toEqual([])
  })

  it('clears assignment workspace state before entering another IDE mode', () => {
    useWorkbench.setState({
      workspace: { name: 'Assignment', rootPath: '/repo', entries: [], truncated: false },
      documents: [document('/repo/a.ts', { content: 'local' })],
      activePath: '/repo/a.ts',
      proposalReview: { proposalId: 'proposal-1', files: [] },
      closedPaths: ['/repo/closed.ts'],
      externalChanges: { '/repo/a.ts': { kind: 'deleted', diskFile: null } }
    })

    useWorkbench.getState().clearWorkspace()

    expect(useWorkbench.getState()).toMatchObject({
      workspace: null,
      documents: [],
      activePath: null,
      proposalReview: null,
      closedPaths: [],
      externalChanges: {}
    })
  })

  it('reloads clean disk content and preserves local content when explicitly kept', () => {
    useWorkbench.setState({ documents: [document('/repo/a.ts', { content: 'local' })], activePath: '/repo/a.ts', externalChanges: {} })
    const diskFile = { path: '/repo/a.ts', name: 'a.ts', language: 'typescript', content: 'external', fingerprint: 'b'.repeat(64) }
    useWorkbench.getState().setExternalChange('/repo/a.ts', { kind: 'changed', diskFile })
    useWorkbench.getState().keepLocalVersion('/repo/a.ts', diskFile.fingerprint)
    expect(useWorkbench.getState().documents[0]).toMatchObject({ content: 'local', savedContent: 'disk', fingerprint: diskFile.fingerprint })
    expect(useWorkbench.getState().externalChanges).toEqual({})

    useWorkbench.getState().replaceDocumentFromDisk(diskFile)
    expect(useWorkbench.getState().documents[0]).toMatchObject({ content: 'external', savedContent: 'external' })
  })
})
