import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { isStudentWorkspace, markStudentWorkspace, type StudentWorkspaceStore } from './studentWorkspace'

const temporaryDirectories: string[] = []

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })))
})

async function temporaryWorkspace(): Promise<string> {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'wormie-student-'))
  temporaryDirectories.push(workspace)
  return workspace
}

function memoryStore(): StudentWorkspaceStore {
  let roots: string[] | undefined
  return {
    get: () => roots,
    set: (_key, value) => { roots = value }
  }
}

describe('student workspace detection', () => {
  it('detects imported student copies from their marker file and remembers them', async () => {
    const workspace = await temporaryWorkspace()
    await fs.mkdir(path.join(workspace, '.wormie'))
    await fs.writeFile(path.join(workspace, '.wormie', 'student.json'), `${JSON.stringify({ schemaVersion: 1, packageId: randomUUID() }, null, 2)}\n`, 'utf8')
    const store = memoryStore()
    expect(await isStudentWorkspace(store, workspace)).toBe(true)
    expect(store.get('studentWorkspaces')).toContain(workspace)
  })

  it('keeps treating marked workspaces as student copies after the marker is deleted', async () => {
    const workspace = await temporaryWorkspace()
    const store = memoryStore()
    markStudentWorkspace(store, workspace)
    expect(await isStudentWorkspace(store, workspace)).toBe(true)
  })

  it('treats plain projects as teacher workspaces', async () => {
    const workspace = await temporaryWorkspace()
    expect(await isStudentWorkspace(memoryStore(), workspace)).toBe(false)
  })

  it('rejects invalid student workspace markers', async () => {
    const workspace = await temporaryWorkspace()
    await fs.mkdir(path.join(workspace, '.wormie'))
    await fs.writeFile(path.join(workspace, '.wormie', 'student.json'), '{"schemaVersion":2}\n', 'utf8')
    await expect(isStudentWorkspace(memoryStore(), workspace)).rejects.toThrow('The student workspace marker is invalid.')
  })
})
