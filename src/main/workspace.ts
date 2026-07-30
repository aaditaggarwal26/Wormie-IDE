import { promises as fs } from 'node:fs'
import path from 'node:path'
import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron'
import type Store from 'electron-store'
import { simpleGit } from 'simple-git'
import {
  IPC_CHANNELS,
  type FileTreeNode,
  type OpenFile,
  type RecentWorkspace,
  type SearchResult,
  type WorkspaceMutation,
  type WorkspaceReplaceRequest,
  type WorkspaceReplaceResult,
  type WorkspaceSnapshot
} from '../shared/contracts'
// Function-only import; the module cycle with agent/context.ts is safe (no top-level cross-calls).
import { bumpWorkspaceContextRevision } from './agent/context'
import { isPathInside, validateEntryName } from './pathSafety'
import { pushRecentWorkspace, type AppPreferences } from './preferences'
import { parseCloneRemote } from './workspaceClone'
import { buildReplacePattern, contentHash, replaceInContent, statsReferToSameFile } from './workspaceEdit'

const ignoredDirectories = new Set([
  '.git',
  '.idea',
  '.next',
  '.turbo',
  '.vscode',
  '.wormie',
  'build',
  'coverage',
  'dist',
  'node_modules',
  'out',
  'release'
])

const maxFileBytes = 2 * 1024 * 1024
const maxTreeEntries = 5000
const maxSearchResults = 100

function isProtectedMetadataPath(workspaceRoot: string, targetPath: string): boolean {
  const relative = path.relative(workspaceRoot, targetPath)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return false
  const firstSegment = relative.split(path.sep)[0].toLowerCase()
  return firstSegment === '.git' || firstSegment === '.wormie'
}

function languageFor(filePath: string): string {
  const extension = path.extname(filePath).toLowerCase()
  const languages: Record<string, string> = {
    '.css': 'css',
    '.go': 'go',
    '.html': 'html',
    '.java': 'java',
    '.js': 'javascript',
    '.json': 'json',
    '.jsx': 'javascript',
    '.md': 'markdown',
    '.py': 'python',
    '.rs': 'rust',
    '.scss': 'scss',
    '.sql': 'sql',
    '.toml': 'toml',
    '.ts': 'typescript',
    '.tsx': 'typescript',
    '.yaml': 'yaml',
    '.yml': 'yaml'
  }

  return languages[extension] ?? 'plaintext'
}

async function readTree(directoryPath: string, count: { value: number }): Promise<FileTreeNode[]> {
  if (count.value >= maxTreeEntries) return []

  const directoryEntries = await fs.readdir(directoryPath, { withFileTypes: true })
  const visibleEntries = directoryEntries
    .filter((entry) => !entry.isSymbolicLink())
    .filter((entry) => !entry.isDirectory() || !ignoredDirectories.has(entry.name))
    .sort((left, right) => {
      if (left.isDirectory() !== right.isDirectory()) return left.isDirectory() ? -1 : 1
      return left.name.localeCompare(right.name)
    })

  const nodes = await Promise.all(
    visibleEntries.map(async (entry): Promise<FileTreeNode | null> => {
      if (count.value >= maxTreeEntries) return null
      count.value += 1

      const entryPath = path.join(directoryPath, entry.name)
      if (entry.isDirectory()) {
        return {
          name: entry.name,
          path: entryPath,
          type: 'directory',
          children: await readTree(entryPath, count)
        }
      }
      if (entry.isFile()) return { name: entry.name, path: entryPath, type: 'file' }
      return null
    })
  )

  return nodes.filter((node): node is FileTreeNode => node !== null)
}

export async function createWorkspaceSnapshot(rootPath: string): Promise<WorkspaceSnapshot> {
  const count = { value: 0 }
  const entries = await readTree(rootPath, count)

  return {
    name: path.basename(rootPath),
    rootPath,
    entries,
    truncated: count.value >= maxTreeEntries
  }
}

async function searchDirectory(
  rootPath: string,
  directoryPath: string,
  query: string,
  results: SearchResult[]
): Promise<void> {
  if (results.length >= maxSearchResults) return

  const entries = await fs.readdir(directoryPath, { withFileTypes: true })
  for (const entry of entries) {
    if (results.length >= maxSearchResults) return
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory() && ignoredDirectories.has(entry.name)) continue

    const entryPath = path.join(directoryPath, entry.name)
    if (entry.isDirectory()) {
      await searchDirectory(rootPath, entryPath, query, results)
      continue
    }
    if (!entry.isFile()) continue

    const relativePath = path.relative(rootPath, entryPath)
    if (entry.name.toLowerCase().includes(query)) {
      results.push({ path: entryPath, relativePath, line: 1, column: 1, preview: relativePath })
      if (results.length >= maxSearchResults) return
    }

    try {
      const stats = await fs.stat(entryPath)
      if (stats.size > maxFileBytes) continue
      const content = await fs.readFile(entryPath, 'utf8')
      if (content.includes('\0')) continue

      const lines = content.split(/\r?\n/)
      let matchesInFile = 0
      for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
        const column = lines[lineIndex].toLowerCase().indexOf(query)
        if (column === -1) continue
        results.push({
          path: entryPath,
          relativePath,
          line: lineIndex + 1,
          column: column + 1,
          preview: lines[lineIndex].trim().slice(0, 180)
        })
        matchesInFile += 1
        if (matchesInFile === 3 || results.length >= maxSearchResults) break
      }
    } catch {
      continue
    }
  }
}

async function collectFilePaths(directoryPath: string, files: string[]): Promise<void> {
  if (files.length >= maxTreeEntries) return

  const entries = await fs.readdir(directoryPath, { withFileTypes: true })
  for (const entry of entries) {
    if (files.length >= maxTreeEntries) return
    if (entry.isSymbolicLink()) continue
    const entryPath = path.join(directoryPath, entry.name)
    if (entry.isDirectory()) {
      if (!ignoredDirectories.has(entry.name)) await collectFilePaths(entryPath, files)
    } else if (entry.isFile()) {
      files.push(entryPath)
    }
  }
}

export function registerWorkspaceHandlers(
  store: Store<AppPreferences>,
  isTrustedSender: (event: IpcMainInvokeEvent) => boolean
): {
  getWorkspaceRoot: () => string | null
  setWorkspace: (rootPath: string) => Promise<WorkspaceSnapshot>
} {
  let activeWorkspaceRoot: string | null = null
  let workspaceTransition: Promise<void> = Promise.resolve()

  const assertTrusted = (event: IpcMainInvokeEvent) => {
    if (!isTrustedSender(event)) throw new Error('Workspace access was denied for this window.')
  }

  const senderWindow = (event: IpcMainInvokeEvent) => BrowserWindow.fromWebContents(event.sender) ?? undefined

  function requireWorkspaceRoot(): string {
    if (!activeWorkspaceRoot) throw new Error('Open a workspace first.')
    return activeWorkspaceRoot
  }

  function setWorkspace(rootPath: string): Promise<WorkspaceSnapshot> {
    const operation = workspaceTransition.then(async () => {
      const resolvedRoot = await fs.realpath(rootPath)
      const stats = await fs.stat(resolvedRoot)
      if (!stats.isDirectory()) throw new Error('The selected workspace is not a directory.')
      const snapshot = await createWorkspaceSnapshot(resolvedRoot)
      activeWorkspaceRoot = resolvedRoot
      bumpWorkspaceContextRevision()
      store.set(
        'recentWorkspaces',
        pushRecentWorkspace(store.get('recentWorkspaces'), {
          path: resolvedRoot,
          name: path.basename(resolvedRoot),
          openedAt: new Date().toISOString()
        })
      )
      return snapshot
    })
    workspaceTransition = operation.then(() => undefined, () => undefined)
    return operation
  }

  async function resolveWorkspaceFile(filePath: string): Promise<string> {
    const workspaceRoot = requireWorkspaceRoot()

    const resolvedPath = await fs.realpath(filePath)
    if (!isPathInside(workspaceRoot, resolvedPath)) {
      throw new Error('The requested file is outside the active workspace.')
    }

    return resolvedPath
  }

  ipcMain.handle(IPC_CHANNELS.openWorkspace, async (event) => {
    assertTrusted(event)
    const openOptions = { properties: ['openDirectory'] as Array<'openDirectory'> }
    const parentWindow = senderWindow(event)
    const result = parentWindow
      ? await dialog.showOpenDialog(parentWindow, openOptions)
      : await dialog.showOpenDialog(openOptions)
    if (result.canceled || result.filePaths.length === 0) return null
    return setWorkspace(result.filePaths[0])
  })

  ipcMain.handle(IPC_CHANNELS.cloneRepository, async (event, rawRemoteUrl: unknown) => {
    assertTrusted(event)
    const remote = parseCloneRemote(rawRemoteUrl)
    const openOptions = {
      title: 'Choose where to clone the repository',
      properties: ['openDirectory', 'createDirectory'] as Array<'openDirectory' | 'createDirectory'>
    }
    const parentWindow = senderWindow(event)
    const result = parentWindow
      ? await dialog.showOpenDialog(parentWindow, openOptions)
      : await dialog.showOpenDialog(openOptions)
    if (result.canceled || !result.filePaths[0]) return null

    const parentPath = await fs.realpath(result.filePaths[0])
    const destinationPath = path.join(parentPath, remote.folderName)
    try {
      await fs.access(destinationPath)
      throw new Error(`A folder named "${remote.folderName}" already exists in that location.`)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }

    try {
      await simpleGit({ baseDir: parentPath, maxConcurrentProcesses: 1 }).clone(remote.remoteUrl, destinationPath)
    } catch (error) {
      await fs.rm(destinationPath, { recursive: true, force: true }).catch(() => undefined)
      const message = error instanceof Error ? error.message : 'Git could not clone that repository.'
      throw new Error(`Could not clone repository: ${message}`)
    }
    return setWorkspace(destinationPath)
  })

  ipcMain.handle(IPC_CHANNELS.restoreWorkspace, async (event) => {
    assertTrusted(event)
    const recents = store.get('recentWorkspaces') ?? []
    const recentPath = recents[0]?.path ?? store.get('recentWorkspace')
    if (!recentPath) return null

    try {
      return await setWorkspace(recentPath)
    } catch {
      store.set('recentWorkspaces', recents.filter((candidate) => candidate.path !== recentPath))
      store.delete('recentWorkspace')
      return null
    }
  })

  ipcMain.handle(IPC_CHANNELS.workspaceRecents, async (event): Promise<RecentWorkspace[]> => {
    assertTrusted(event)
    const recents = store.get('recentWorkspaces') ?? []
    const existing: RecentWorkspace[] = []
    for (const recent of recents) {
      try {
        if ((await fs.stat(recent.path)).isDirectory()) existing.push(recent)
      } catch {
        continue
      }
    }
    return existing
  })

  ipcMain.handle(IPC_CHANNELS.workspaceOpenPath, async (event, workspacePath: unknown) => {
    assertTrusted(event)
    if (typeof workspacePath !== 'string' || !workspacePath.trim() || workspacePath.length > 2_000) {
      throw new Error('Choose a valid workspace folder.')
    }
    try {
      return await setWorkspace(workspacePath)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      const recents = store.get('recentWorkspaces') ?? []
      store.set('recentWorkspaces', recents.filter((candidate) => candidate.path !== workspacePath))
      return null
    }
  })

  ipcMain.handle(IPC_CHANNELS.refreshWorkspace, (event) => {
    assertTrusted(event)
    return createWorkspaceSnapshot(requireWorkspaceRoot())
  })

  ipcMain.handle(IPC_CHANNELS.readFile, async (event, filePath: string): Promise<OpenFile> => {
    assertTrusted(event)
    const resolvedPath = await resolveWorkspaceFile(filePath)
    if (isProtectedMetadataPath(requireWorkspaceRoot(), resolvedPath)) throw new Error('Workspace metadata is managed by Wormie.')
    const stats = await fs.stat(resolvedPath)
    if (!stats.isFile()) throw new Error('The requested path is not a file.')
    if (stats.size > maxFileBytes) throw new Error('Files larger than 2 MB are not opened in the editor.')

    const content = await fs.readFile(resolvedPath, 'utf8')
    if (content.includes('\0')) throw new Error('Binary files are not supported in the text editor.')

    return {
      path: resolvedPath,
      name: path.basename(resolvedPath),
      content,
      language: languageFor(resolvedPath),
      hash: contentHash(content)
    }
  })

  ipcMain.handle(IPC_CHANNELS.writeFile, async (event, filePath: string, content: string, expectedHash?: string) => {
    assertTrusted(event)
    const resolvedPath = await resolveWorkspaceFile(filePath)
    if (isProtectedMetadataPath(requireWorkspaceRoot(), resolvedPath)) throw new Error('Workspace metadata is managed by Wormie.')
    if (typeof content !== 'string') throw new Error('Enter valid file content.')
    if (Buffer.byteLength(content, 'utf8') > maxFileBytes) throw new Error('Files larger than 2 MB are not saved from the editor.')
    const stats = await fs.stat(resolvedPath)
    if (!stats.isFile()) throw new Error('The requested path is not a file.')
    if (typeof expectedHash === 'string' && expectedHash) {
      const currentContent = await fs.readFile(resolvedPath, 'utf8')
      if (contentHash(currentContent) !== expectedHash) {
        throw new Error('The file changed on disk since it was opened. Reload it before saving.')
      }
    }
    await fs.writeFile(resolvedPath, content, 'utf8')
    bumpWorkspaceContextRevision()
    return { hash: contentHash(content) }
  })

  ipcMain.handle(
    IPC_CHANNELS.createEntry,
    async (event, parentPath: string, name: string, type: 'file' | 'directory'): Promise<WorkspaceMutation> => {
      assertTrusted(event)
      const workspaceRoot = requireWorkspaceRoot()
      if (type !== 'file' && type !== 'directory') throw new Error('Unsupported workspace entry type.')
      const resolvedParent = await fs.realpath(parentPath)
      const parentStats = await fs.stat(resolvedParent)
      if (!parentStats.isDirectory() || !isPathInside(workspaceRoot, resolvedParent)) {
        throw new Error('New entries must be created inside a workspace folder.')
      }
      if (isProtectedMetadataPath(workspaceRoot, resolvedParent)) throw new Error('Workspace metadata is managed by Wormie.')

      const entryPath = path.resolve(resolvedParent, validateEntryName(name))
      if (!isPathInside(workspaceRoot, entryPath)) throw new Error('The requested path is outside the workspace.')
      if (isProtectedMetadataPath(workspaceRoot, entryPath)) throw new Error('Workspace metadata is managed by Wormie.')

      if (type === 'directory') await fs.mkdir(entryPath)
      else await fs.writeFile(entryPath, '', { encoding: 'utf8', flag: 'wx' })
      bumpWorkspaceContextRevision()

      return { workspace: await createWorkspaceSnapshot(workspaceRoot), path: entryPath }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.renameEntry,
    async (event, entryPath: string, name: string): Promise<WorkspaceMutation> => {
      assertTrusted(event)
      const workspaceRoot = requireWorkspaceRoot()
      const resolvedPath = await resolveWorkspaceFile(entryPath)
      if (resolvedPath === workspaceRoot) throw new Error('The workspace root cannot be renamed here.')
      if (isProtectedMetadataPath(workspaceRoot, resolvedPath)) throw new Error('Workspace metadata is managed by Wormie.')

      const nextPath = path.join(path.dirname(resolvedPath), validateEntryName(name))
      if (!isPathInside(workspaceRoot, nextPath)) throw new Error('The requested path is outside the workspace.')
      if (isProtectedMetadataPath(workspaceRoot, nextPath)) throw new Error('Workspace metadata is managed by Wormie.')
      if (nextPath !== resolvedPath) {
        const currentStats = await fs.stat(resolvedPath)
        try {
          const existingStats = await fs.stat(nextPath)
          if (!statsReferToSameFile(existingStats, currentStats)) {
            throw new Error('A file or folder with that name already exists.')
          }
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        }
      }
      await fs.rename(resolvedPath, nextPath)
      bumpWorkspaceContextRevision()

      return {
        workspace: await createWorkspaceSnapshot(workspaceRoot),
        path: nextPath,
        previousPath: resolvedPath
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.deleteEntry,
    async (event, entryPath: string): Promise<WorkspaceMutation | null> => {
      assertTrusted(event)
      const workspaceRoot = requireWorkspaceRoot()
      const resolvedPath = await resolveWorkspaceFile(entryPath)
      if (resolvedPath === workspaceRoot) throw new Error('The workspace root cannot be deleted.')
      if (isProtectedMetadataPath(workspaceRoot, resolvedPath)) throw new Error('Workspace metadata is managed by Wormie.')

      const confirmationOptions = {
        type: 'warning' as const,
        title: 'Delete from workspace',
        message: `Delete "${path.basename(resolvedPath)}"?`,
        detail: 'This action cannot be undone.',
        buttons: ['Delete', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
        noLink: true
      }
      const parentWindow = senderWindow(event)
      const confirmation = parentWindow
        ? await dialog.showMessageBox(parentWindow, confirmationOptions)
        : await dialog.showMessageBox(confirmationOptions)
      if (confirmation.response !== 0) return null

      const stats = await fs.stat(resolvedPath)
      if (stats.isDirectory()) await fs.rm(resolvedPath, { recursive: true })
      else await fs.unlink(resolvedPath)
      bumpWorkspaceContextRevision()

      return { workspace: await createWorkspaceSnapshot(workspaceRoot), path: resolvedPath }
    }
  )

  ipcMain.handle(IPC_CHANNELS.searchWorkspace, async (event, rawQuery: string): Promise<SearchResult[]> => {
    assertTrusted(event)
    const workspaceRoot = requireWorkspaceRoot()
    if (typeof rawQuery !== 'string') throw new Error('Enter a valid search query.')
    const query = rawQuery.trim().toLowerCase()
    if (!query) return []
    if (query.length > 200) throw new Error('Search queries are limited to 200 characters.')

    const results: SearchResult[] = []
    await searchDirectory(workspaceRoot, workspaceRoot, query, results)
    return results
  })

  ipcMain.handle(
    IPC_CHANNELS.workspaceReplace,
    async (event, request: WorkspaceReplaceRequest): Promise<WorkspaceReplaceResult> => {
      assertTrusted(event)
      const workspaceRoot = requireWorkspaceRoot()
      if (!request || typeof request !== 'object') throw new Error('Enter a valid replace request.')
      if (typeof request.replacement !== 'string' || request.replacement.length > 10_000) {
        throw new Error('Enter a valid replacement.')
      }
      const pattern = buildReplacePattern(request.query, request)

      const targetPaths: string[] = []
      if (Array.isArray(request.paths) && request.paths.length > 0) {
        for (const requestedPath of request.paths) {
          if (typeof requestedPath !== 'string') throw new Error('Choose valid workspace files.')
          const resolvedPath = await resolveWorkspaceFile(requestedPath)
          if (isProtectedMetadataPath(workspaceRoot, resolvedPath)) throw new Error('Workspace metadata is managed by Wormie.')
          targetPaths.push(resolvedPath)
        }
      } else {
        await collectFilePaths(workspaceRoot, targetPaths)
      }

      let replacedCount = 0
      let fileCount = 0
      for (const filePath of targetPaths) {
        try {
          const stats = await fs.stat(filePath)
          if (!stats.isFile() || stats.size > maxFileBytes) continue
          const original = await fs.readFile(filePath, 'utf8')
          if (original.includes('\0')) continue
          const { content, count } = replaceInContent(original, pattern, request.replacement, !request.isRegex)
          if (count === 0) continue
          const temporaryPath = `${filePath}.wormie-replace-${process.pid}`
          await fs.writeFile(temporaryPath, content, 'utf8')
          await fs.rename(temporaryPath, filePath)
          replacedCount += count
          fileCount += 1
        } catch {
          continue
        }
      }
      if (fileCount > 0) bumpWorkspaceContextRevision()
      return { replacedCount, fileCount }
    }
  )

  return { getWorkspaceRoot: () => activeWorkspaceRoot, setWorkspace }
}
