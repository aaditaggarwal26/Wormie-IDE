import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CodeProposal } from '@shared/contracts'
import { reloadCleanDocumentsFromDisk, useWorkbench } from './workbench'

afterEach(() => useWorkbench.setState({
  workspace: null,
  documents: [],
  activePath: null,
  revealLine: null,
  proposalReview: null,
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
      path, name: 'clean.ts', language: 'typescript', content: 'replaced on disk', hash: 'new-hash'
    }))
    vi.stubGlobal('window', { desktop: { readFile } })
    useWorkbench.setState({
      documents: [
        { path: '/repo/clean.ts', name: 'clean.ts', language: 'typescript', content: 'stale', savedContent: 'stale', hash: 'old-hash' },
        { path: '/repo/dirty.ts', name: 'dirty.ts', language: 'typescript', content: 'edited', savedContent: 'saved', hash: 'old-hash' }
      ]
    })

    await reloadCleanDocumentsFromDisk()

    const [clean, dirty] = useWorkbench.getState().documents
    expect(clean).toMatchObject({ content: 'replaced on disk', savedContent: 'replaced on disk', hash: 'new-hash' })
    expect(dirty).toMatchObject({ content: 'edited', savedContent: 'saved', hash: 'old-hash' })
    expect(readFile).toHaveBeenCalledTimes(1)
    expect(readFile).toHaveBeenCalledWith('/repo/clean.ts')
  })

  it('keeps the buffer when the file can no longer be read', async () => {
    vi.stubGlobal('window', { desktop: { readFile: vi.fn(async () => { throw new Error('gone') }) } })
    useWorkbench.setState({
      documents: [{ path: '/repo/clean.ts', name: 'clean.ts', language: 'typescript', content: 'kept', savedContent: 'kept' }]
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
      documents: [{ path: filePath, name: 'value.ts', language: 'typescript', content: before, savedContent: before }],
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
