import path from 'node:path'
import { app, BrowserWindow, ipcMain, screen, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import Store from 'electron-store'
import { registerAgentHandlers } from './agent'
import { registerAssignmentHandlers } from './assignments'
import { registerCloudHandlers } from './cloud'
import { registerGitHandlers } from './git'
import { createRendererUrlValidator } from './ipcTrust'
import type { AppPreferences } from './preferences'
import { registerTerminalHandlers } from './terminal'
import { UnderstandingController } from './understanding'
import { safeStoragePrivateQuestionCrypto } from './understanding/secureQuestionStorage'
import { UnderstandingRepository } from './understanding/store'
import { registerWorkspaceHandlers } from './workspace'
import { IPC_CHANNELS, type WorkspacePurpose } from '../shared/contracts'
import { classroomInviteFromArguments, classroomInviteLink } from './cloud/invite'
import { MasteryRepository } from './mastery/repository'
import { MasteryService } from './mastery/service'
import { KnowledgeGraph } from './mastery/graph'
import { canonicalConcepts } from './mastery/catalog'
import { registerMasteryIpc } from './mastery/ipc'

const store = new Store<AppPreferences>({ name: 'preferences' })
const trustedWebContents = new Set<number>()
const rendererFilePath = path.join(__dirname, '../renderer/index.html')
const isTrustedRendererUrl = createRendererUrlValidator(process.env.ELECTRON_RENDERER_URL, rendererFilePath)
const understandingStore = new Store({ name: 'understanding-state' })
const understandingRepository = new UnderstandingRepository(understandingStore, safeStoragePrivateQuestionCrypto)
const masteryStore = new Store({ name: 'mastery-state' })
const masteryRepository = new MasteryRepository(masteryStore, Object.values(understandingRepository.read().mastery))
const mastery = new MasteryService(masteryRepository, new KnowledgeGraph(canonicalConcepts))
const understanding = new UnderstandingController(understandingRepository, mastery)
let workspacePurpose: WorkspacePurpose = 'sandbox'
let pendingClassroomInvite = classroomInviteFromArguments(process.argv)

if (process.defaultApp) {
  if (process.argv[1]) app.setAsDefaultProtocolClient('wormie', process.execPath, [path.resolve(process.argv[1])])
} else {
  app.setAsDefaultProtocolClient('wormie')
}

function queueClassroomInvite(value: string): void {
  const inviteLink = classroomInviteLink(value)
  if (!inviteLink) return
  pendingClassroomInvite = inviteLink
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC_CHANNELS.cloudInviteReceived, inviteLink)
  }
}

function takePendingClassroomInvite(): string | null {
  const inviteLink = pendingClassroomInvite
  pendingClassroomInvite = null
  return inviteLink
}

app.on('open-url', (event, url) => {
  event.preventDefault()
  queueClassroomInvite(url)
})

function restoredWindowPosition(
  bounds: { x?: number; y?: number; width?: number; height?: number } | undefined,
  width: number,
  height: number
): { x: number; y: number } | null {
  const x = bounds?.x
  const y = bounds?.y
  if (typeof x !== 'number' || typeof y !== 'number') return null
  const visible = screen.getAllDisplays().some(({ workArea }) =>
    x < workArea.x + workArea.width &&
    x + width > workArea.x &&
    y >= workArea.y &&
    y < workArea.y + workArea.height)
  return visible ? { x, y } : null
}

function createWindow(): void {
  const savedBounds = store.get('windowBounds')
  const width = savedBounds?.width ?? 1440
  const height = savedBounds?.height ?? 900
  const position = restoredWindowPosition(savedBounds, width, height)
  const mainWindow = new BrowserWindow({
    width,
    height,
    ...(position ?? {}),
    minWidth: 1040,
    minHeight: 680,
    title: 'Wormie',
    backgroundColor: '#090b0d',
    show: false,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    // macOS draws the traffic lights at a fixed window position, so pin them to a known
    // spot every screen's header can reserve space around (see the darwin header insets in styles.css).
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 18, y: 15 } } : {}),
    titleBarOverlay:
      process.platform === 'darwin'
        ? undefined
        : { color: '#090b0d', symbolColor: '#a9b2b9', height: 42 },
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  const webContentsId = mainWindow.webContents.id
  trustedWebContents.add(webContentsId)
  mainWindow.webContents.once('destroyed', () => trustedWebContents.delete(webContentsId))

  mainWindow.once('ready-to-show', () => {
    if (process.argv.includes('--smoke-test')) {
      app.quit()
      return
    }
    mainWindow.show()
  })
  mainWindow.on('close', () => {
    store.set('windowBounds', mainWindow.getBounds())
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedRendererUrl(url)) event.preventDefault()
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(rendererFilePath)
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  const isTrustedSender = (event: IpcMainEvent | IpcMainInvokeEvent) =>
    trustedWebContents.has(event.sender.id) &&
    event.senderFrame === event.sender.mainFrame &&
    isTrustedRendererUrl(event.senderFrame.url)
  const workspace = registerWorkspaceHandlers(store, isTrustedSender)
  const progressStorageRoot = path.join(app.getPath('userData'), 'assignment-progress')
  registerAssignmentHandlers(
    store,
    progressStorageRoot,
    workspace.getWorkspaceRoot,
    workspace.setWorkspace,
    isTrustedSender
  )
  understanding.registerIpc(isTrustedSender, () => workspacePurpose)
  registerMasteryIpc(mastery, isTrustedSender)
  ipcMain.handle(IPC_CHANNELS.workspaceSetPurpose, (event, purpose: unknown): void => {
    if (!isTrustedSender(event)) throw new Error('Untrusted renderer request.')
    if (purpose !== 'sandbox' && purpose !== 'assignment') throw new Error('Invalid workspace purpose.')
    workspacePurpose = purpose
  })
  registerGitHandlers(workspace.getWorkspaceRoot, understanding, isTrustedSender)
  registerTerminalHandlers(workspace.getWorkspaceRoot, isTrustedSender)
  registerAgentHandlers(store, workspace.getWorkspaceRoot, () => workspacePurpose, understanding, progressStorageRoot, mastery, isTrustedSender)

  app.on('second-instance', (_event, commandLine) => {
    const inviteLink = classroomInviteFromArguments(commandLine)
    if (inviteLink) queueClassroomInvite(inviteLink)
    const mainWindow = BrowserWindow.getAllWindows()[0]
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  void app.whenReady().then(() => {
    registerCloudHandlers(workspace.getWorkspaceRoot, workspace.setWorkspace, isTrustedSender, takePendingClassroomInvite)
    createWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
