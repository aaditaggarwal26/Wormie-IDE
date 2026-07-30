import { promises as fs } from 'node:fs'
import path from 'node:path'

export type StudentWorkspaceStore = {
  get: (key: 'studentWorkspaces') => string[] | undefined
  set: (key: 'studentWorkspaces', value: string[]) => void
}

let boundStore: StudentWorkspaceStore | null = null

export function bindStudentWorkspaceStore(store: StudentWorkspaceStore): void {
  boundStore = store
}

export function workspaceKey(rootPath: string): string {
  const resolved = path.resolve(rootPath)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

export function markStudentWorkspace(store: StudentWorkspaceStore, rootPath: string): void {
  const roots = store.get('studentWorkspaces') ?? []
  if (!roots.some((candidate) => workspaceKey(candidate) === workspaceKey(rootPath))) {
    store.set('studentWorkspaces', [...roots.slice(-99), rootPath])
  }
}

export async function isStudentWorkspace(store: StudentWorkspaceStore, rootPath: string): Promise<boolean> {
  const key = workspaceKey(rootPath)
  if ((store.get('studentWorkspaces') ?? []).some((candidate) => workspaceKey(candidate) === key)) return true
  const markerPath = path.join(rootPath, '.wormie', 'student.json')
  const markerStats = await fs.lstat(markerPath).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (!markerStats) return false
  if (!markerStats.isFile() || markerStats.isSymbolicLink() || markerStats.size > 4_096) throw new Error('The student workspace marker is invalid.')
  let marker: unknown
  try {
    marker = JSON.parse(await fs.readFile(markerPath, 'utf8'))
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('The student workspace marker contains invalid JSON.')
    throw error
  }
  if (!marker || typeof marker !== 'object' || (marker as { schemaVersion?: unknown }).schemaVersion !== 1 || typeof (marker as { packageId?: unknown }).packageId !== 'string') {
    throw new Error('The student workspace marker is invalid.')
  }
  markStudentWorkspace(store, rootPath)
  return true
}

function requireBoundStore(): StudentWorkspaceStore {
  if (!boundStore) throw new Error('Assignment storage is not ready yet.')
  return boundStore
}

export function markStudentWorkspaceRoot(rootPath: string): void {
  markStudentWorkspace(requireBoundStore(), rootPath)
}

export async function isStudentWorkspaceRoot(rootPath: string): Promise<boolean> {
  return isStudentWorkspace(requireBoundStore(), rootPath)
}
