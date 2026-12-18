import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import {
  app,
  BrowserWindow,
  clipboard,
  ClipboardItem,
  dialog,
  ipcMain,
  Menu,
  protocol,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent
} from 'electron'
import {
  FORMATS,
  basename,
  formatFromPath,
  type DocumentFormat
} from '../shared/formats'
import type {
  AutosaveRequest,
  ExportRequest,
  ImageExportRequest,
  InitialDocument,
  InitialState,
  MenuCommand,
  OpenPathResult,
  PdfExportRequest,
  PrintRequest,
  RecentFile,
  RecoverySummary,
  SaveRequest,
  SaveResult
} from '../shared/types'
import {
  exportDocumentFile,
  exportImageFile,
  exportPdfFile,
  pickOpenFiles,
  printSvg,
  readChemicalFile,
  saveDocumentFile
} from './files'
import { buildAppMenu } from './menu'
import { RecentStore } from './recent'
import { newRecoveryId, RecoveryStore } from './recovery'

const APP_SCHEME = 'app'
const APP_HOST = 'bondline'
const KETCHER_VERSION = '3.21.0'
const IS_DEV = !app.isPackaged

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true
    }
  }
])

app.setName('Bondline')
const userDataOverride = process.env.BONDLINE_USER_DATA
app.setPath(
  'userData',
  userDataOverride && userDataOverride.trim().length > 0
    ? resolve(userDataOverride)
    : join(app.getPath('appData'), 'Bondline')
)
if (process.platform === 'win32') app.setAppUserModelId('org.bondline.app')

const hasSingleInstanceLock = app.requestSingleInstanceLock()
if (!hasSingleInstanceLock) {
  app.quit()
}

type WindowState =
  | {
      kind: 'welcome'
      win: BrowserWindow
      closeRequested: boolean
      allowClose: boolean
    }
  | {
      kind: 'document'
      win: BrowserWindow
      filePath: string | null
      format: DocumentFormat
      displayName: string
      initialContent: string | null
      recovered: boolean
      recoveryId: string | null
      dirty: boolean
      closeRequested: boolean
      allowClose: boolean
    }

const windowStates = new Map<number, WindowState>()
const pendingOpenPaths: string[] = []
let recentStore: RecentStore
let recoveryStore: RecoveryStore

function windowForEvent(event: IpcMainEvent | IpcMainInvokeEvent): BrowserWindow | null {
  return BrowserWindow.fromWebContents(event.sender)
}

function stateForEvent(event: IpcMainEvent | IpcMainInvokeEvent): WindowState | null {
  const win = windowForEvent(event)
  if (!win) return null
  return windowStates.get(win.id) ?? null
}

function refreshTitle(state: WindowState): void {
  const { win } = state
  if (win.isDestroyed()) return
  if (state.kind === 'welcome') {
    win.setTitle('Bondline')
    return
  }
  win.setTitle(`${state.displayName}${state.dirty ? ' •' : ''} — Bondline`)
  if (process.platform === 'darwin') {
    win.setDocumentEdited(state.dirty)
    if (state.filePath) win.setRepresentedFilename(state.filePath)
    else win.setRepresentedFilename('')
  }
}

function closeWelcomeWindows(): void {
  for (const state of [...windowStates.values()]) {
    if (state.kind === 'welcome' && !state.win.isDestroyed()) {
      state.allowClose = true
      state.win.close()
    }
  }
}

function loadRenderer(win: BrowserWindow): void {
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl) {
    void win.loadURL(devUrl)
  } else {
    void win.loadURL(`${APP_SCHEME}://${APP_HOST}/index.html`)
  }
}

function createBrowserWindow(kind: 'welcome' | 'document'): BrowserWindow {
  const win = new BrowserWindow({
    width: kind === 'welcome' ? 980 : 1380,
    height: kind === 'welcome' ? 690 : 900,
    minWidth: kind === 'welcome' ? 760 : 960,
    minHeight: 580,
    show: false,
    title: 'Bondline',
    backgroundColor: '#f4f2ec',
    autoHideMenuBar: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false
    }
  })

  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) win.show()
  })

  win.on('page-title-updated', (event) => {
    event.preventDefault()
    const state = windowStates.get(win.id)
    if (state) refreshTitle(state)
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  win.webContents.on('will-navigate', (event, url) => {
    const current = win.webContents.getURL()
    const devUrl = process.env.ELECTRON_RENDERER_URL
    const allowedPrefix = devUrl ?? `${APP_SCHEME}://${APP_HOST}/`
    if (url === current || url.startsWith(allowedPrefix)) return
    event.preventDefault()
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
  })

  win.webContents.on('will-attach-webview', (event) => event.preventDefault())

  win.on('close', (event) => {
    const state = windowStates.get(win.id)
    if (!state) return
    if (state.kind === 'document' && state.dirty && !state.allowClose) {
      event.preventDefault()
      if (!state.closeRequested && !win.webContents.isDestroyed()) {
        state.closeRequested = true
        win.webContents.send('app:close-request')
      }
    }
  })

  win.on('closed', () => {
    const state = windowStates.get(win.id)
    windowStates.delete(win.id)
    if (!state || state.kind !== 'document' || !state.recoveryId) return
    // Keep the draft around when the window died unexpectedly (renderer crash, forced quit).
    if (state.allowClose || !state.dirty) {
      const id = state.recoveryId
      state.recoveryId = null
      void recoveryStore?.remove(id)
    }
  })

  return win
}

function createWelcomeWindow(): BrowserWindow {
  for (const state of windowStates.values()) {
    if (state.kind === 'welcome' && !state.win.isDestroyed()) {
      state.win.show()
      state.win.focus()
      return state.win
    }
  }
  const win = createBrowserWindow('welcome')
  const state: WindowState = { kind: 'welcome', win, closeRequested: false, allowClose: false }
  windowStates.set(win.id, state)
  refreshTitle(state)
  loadRenderer(win)
  return win
}

function createDocumentWindow(doc?: InitialDocument, recoveryId: string | null = null): BrowserWindow {
  const win = createBrowserWindow('document')
  const recovered = doc?.recovered === true
  const state: WindowState = {
    kind: 'document',
    win,
    filePath: doc?.filePath ?? null,
    format: doc?.format ?? 'ket',
    displayName: doc?.displayName ?? 'Untitled',
    initialContent: doc?.content ?? null,
    recovered,
    recoveryId: recovered ? recoveryId : null,
    dirty: recovered,
    closeRequested: false,
    allowClose: false
  }
  windowStates.set(win.id, state)
  refreshTitle(state)
  loadRenderer(win)
  // Let the IPC call that created this window resolve before its sender
  // (the welcome screen) is torn down.
  setImmediate(closeWelcomeWindows)
  return win
}

function focusExistingFile(filePath: string): boolean {
  const normalized = resolve(filePath)
  for (const state of windowStates.values()) {
    if (state.kind === 'document' && state.filePath && resolve(state.filePath) === normalized) {
      if (state.win.isMinimized()) state.win.restore()
      state.win.show()
      state.win.focus()
      return true
    }
  }
  return false
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function openFileInNewWindow(filePath: string): Promise<OpenPathResult> {
  if (focusExistingFile(filePath)) return { ok: true }
  try {
    const doc = await readChemicalFile(filePath)
    recentStore.add(filePath)
    refreshMenu()
    createDocumentWindow(doc)
    return { ok: true }
  } catch (error) {
    const message = errorMessage(error)
    if (recentStore.list().some((item) => item.path === filePath)) {
      recentStore.remove(filePath)
      refreshMenu()
    }
    return { ok: false, error: message }
  }
}

async function openFilesFromDialog(parent: BrowserWindow | null): Promise<OpenPathResult> {
  const paths = await pickOpenFiles(parent)
  if (paths.length === 0) return { ok: true }
  let firstError: string | undefined
  for (const filePath of paths) {
    const result = await openFileInNewWindow(filePath)
    if (!result.ok) {
      firstError ??= result.error
      await showError(parent, `Could not open ${basename(filePath)}`, result.error ?? 'Unknown error')
    }
  }
  return firstError ? { ok: false, error: firstError } : { ok: true }
}

async function showError(parent: BrowserWindow | null, title: string, message: string): Promise<void> {
  const options: Electron.MessageBoxOptions = { type: 'error', title, message: title, detail: message, buttons: ['OK'] }
  if (parent && !parent.isDestroyed()) await dialog.showMessageBox(parent, options)
  else await dialog.showMessageBox(options)
}

async function openRecentPath(filePath: string): Promise<void> {
  if (!existsSync(filePath)) {
    recentStore.remove(filePath)
    refreshMenu()
    await showError(
      BrowserWindow.getFocusedWindow(),
      'File not found',
      `The file no longer exists at:\n${filePath}\n\nIt has been removed from Open Recent.`
    )
    return
  }
  const result = await openFileInNewWindow(filePath)
  if (!result.ok) {
    await showError(BrowserWindow.getFocusedWindow(), `Could not open ${basename(filePath)}`, result.error ?? 'Unknown error')
  }
}

function sendCommand(command: MenuCommand): void {
  const focused = BrowserWindow.getFocusedWindow()
  const target = focused ?? [...windowStates.values()].find((state) => state.kind === 'document')?.win ?? null
  if (!target || target.isDestroyed()) return
  const state = windowStates.get(target.id)
  if (!state || state.kind !== 'document') return
  target.webContents.send('menu:command', command)
}

async function openExternalUrl(url: string): Promise<void> {
  if (/^https?:\/\//i.test(url)) await shell.openExternal(url)
}

function showAboutDialog(parent: BrowserWindow | null): void {
  const detail = [
    `Version ${app.getVersion()}`,
    '',
    'An open-source 2D chemical structure editor for Linux, macOS and Windows.',
    '',
    `Chemistry engine: Ketcher ${KETCHER_VERSION} (Apache-2.0)`,
    `Runtime: Electron ${process.versions.electron} · Chromium ${process.versions.chrome}`,
    '',
    'License: Apache-2.0'
  ].join('\n')
  const options: Electron.MessageBoxOptions = {
    type: 'info',
    title: 'About Bondline',
    message: 'Bondline',
    detail,
    buttons: ['OK']
  }
  if (parent && !parent.isDestroyed()) void dialog.showMessageBox(parent, options)
  else void dialog.showMessageBox(options)
}

function refreshMenu(): void {
  const templateDeps = {
    isDev: IS_DEV,
    recentFiles: recentStore.list(),
    onNewWindow: () => createDocumentWindow(),
    onOpen: () => {
      void openFilesFromDialog(BrowserWindow.getFocusedWindow())
    },
    onOpenRecent: (filePath: string) => {
      void openRecentPath(filePath)
    },
    onClearRecent: () => {
      recentStore.clear()
      refreshMenu()
    },
    onAbout: () => showAboutDialog(BrowserWindow.getFocusedWindow()),
    onOpenExternal: (url: string) => {
      void openExternalUrl(url)
    },
    sendCommand
  }
  Menu.setApplicationMenu(buildAppMenu(templateDeps))
}

function registerIpcHandlers(): void {
  ipcMain.handle('app:get-initial-state', (event): InitialState => {
    const state = stateForEvent(event)
    if (!state || state.kind === 'welcome') return { mode: 'welcome' }
    return {
      mode: 'document',
      document: {
        filePath: state.filePath,
        format: state.format,
        content: state.initialContent,
        displayName: state.displayName,
        recovered: state.recovered
      }
    }
  })

  ipcMain.handle('app:new-document', () => {
    createDocumentWindow()
  })

  ipcMain.handle('file:open', async (event): Promise<OpenPathResult> => {
    return openFilesFromDialog(windowForEvent(event))
  })

  ipcMain.handle('file:open-path', async (_event, filePath: unknown): Promise<OpenPathResult> => {
    if (typeof filePath !== 'string' || !existsSync(filePath)) {
      return { ok: false, error: 'File not found.' }
    }
    return openFileInNewWindow(filePath)
  })

  ipcMain.handle('recent:list', (): RecentFile[] => recentStore.list())

  ipcMain.handle('recent:clear', () => {
    recentStore.clear()
    refreshMenu()
  })

  ipcMain.handle('file:save', async (event, request: SaveRequest): Promise<SaveResult> => {
    const state = stateForEvent(event)
    const win = windowForEvent(event)
    if (!state || state.kind !== 'document' || !win) throw new Error('No active document.')
    if (!request || typeof request.data !== 'string' || !FORMATS[request.format]) {
      throw new Error('Invalid save request.')
    }
    const result = await saveDocumentFile(win, state, request)
    if (result.canceled || !result.filePath) return result
    state.filePath = result.filePath
    state.format = result.format ?? request.format
    state.displayName = result.displayName ?? basename(result.filePath)
    state.dirty = false
    state.recovered = false
    if (state.recoveryId) {
      const id = state.recoveryId
      state.recoveryId = null
      await recoveryStore.remove(id)
    }
    recentStore.add(result.filePath)
    refreshMenu()
    refreshTitle(state)
    return result
  })

  ipcMain.handle('file:export', async (event, request: ExportRequest) => {
    const win = windowForEvent(event)
    if (!win) throw new Error('No active window.')
    return exportDocumentFile(win, request)
  })

  ipcMain.handle('file:export-image', async (event, request: ImageExportRequest) => {
    const win = windowForEvent(event)
    if (!win) throw new Error('No active window.')
    return exportImageFile(win, request)
  })

  ipcMain.handle('file:export-pdf', async (event, request: PdfExportRequest) => {
    const win = windowForEvent(event)
    if (!win) throw new Error('No active window.')
    return exportPdfFile(win, request)
  })

  ipcMain.handle('file:print', async (_event, request: PrintRequest) => {
    if (!request || typeof request.svg !== 'string') return { ok: false, error: 'Nothing to print.' }
    return printSvg(request)
  })

  ipcMain.handle('recovery:autosave', async (event, request: AutosaveRequest): Promise<void> => {
    const state = stateForEvent(event)
    if (!state || state.kind !== 'document') return
    if (!request || typeof request.content !== 'string' || request.content.trim().length === 0) return
    if (typeof request.displayName !== 'string' || !FORMATS[request.format]) return
    const id = state.recoveryId ?? newRecoveryId()
    try {
      await recoveryStore.write({
        id,
        name: request.displayName.trim() || 'Untitled',
        filePath: typeof request.filePath === 'string' ? request.filePath : null,
        format: request.format,
        content: request.content
      })
      state.recoveryId = id
    } catch (error) {
      console.error('Autosave failed:', error)
    }
  })

  ipcMain.handle('recovery:list', (): Promise<RecoverySummary[]> => recoveryStore.list())

  ipcMain.handle('recovery:restore', async (_event, id: unknown): Promise<OpenPathResult> => {
    if (typeof id !== 'string') return { ok: false, error: 'Invalid recovery id.' }
    const snapshot = await recoveryStore.read(id)
    if (!snapshot) return { ok: false, error: 'This recovered draft is no longer available.' }
    createDocumentWindow(
      {
        filePath: snapshot.filePath,
        format: snapshot.format,
        content: snapshot.content,
        displayName: snapshot.name,
        recovered: true
      },
      snapshot.id
    )
    return { ok: true }
  })

  ipcMain.handle('recovery:discard', async (_event, id: unknown): Promise<void> => {
    if (typeof id === 'string') await recoveryStore.remove(id)
  })

  ipcMain.handle('clipboard:write-image', async (_event, dataUrl: unknown): Promise<boolean> => {
    if (typeof dataUrl !== 'string') return false
    const match = /^data:image\/png;base64,(.+)$/.exec(dataUrl)
    if (!match?.[1]) return false
    const buffer = Buffer.from(match[1], 'base64')
    if (buffer.length === 0) return false
    try {
      const blob = new Blob([buffer], { type: 'image/png' })
      await clipboard.write([new ClipboardItem({ 'image/png': blob })])
      return true
    } catch (error) {
      console.error('Could not write image to clipboard:', error)
      return false
    }
  })

  ipcMain.handle('clipboard:write-text', async (_event, text: unknown): Promise<void> => {
    if (typeof text === 'string') await clipboard.writeText(text)
  })

  ipcMain.handle('app:open-external', async (_event, url: unknown): Promise<void> => {
    if (typeof url === 'string') await openExternalUrl(url)
  })

  ipcMain.on('document:set-dirty', (event, dirty: unknown) => {
    const state = stateForEvent(event)
    if (!state || state.kind !== 'document') return
    const next = Boolean(dirty)
    if (state.dirty === next) return
    state.dirty = next
    refreshTitle(state)
  })

  ipcMain.on('document:report-load-failure', (event) => {
    const state = stateForEvent(event)
    if (!state || state.kind !== 'document') return
    if (state.filePath) {
      recentStore.remove(state.filePath)
      refreshMenu()
    }
    state.filePath = null
    state.format = 'ket'
    state.displayName = 'Untitled'
    state.dirty = true
    refreshTitle(state)
  })

  ipcMain.on('document:confirm-close', (event) => {
    const state = stateForEvent(event)
    if (!state) return
    state.allowClose = true
    state.closeRequested = false
    if (!state.win.isDestroyed()) state.win.close()
  })

  ipcMain.on('document:cancel-close', (event) => {
    const state = stateForEvent(event)
    if (!state) return
    state.closeRequested = false
  })
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8'
}

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'self'"
].join('; ')

function registerAppProtocol(): void {
  const rendererDir = resolve(__dirname, '../renderer')
  protocol.handle(APP_SCHEME, async (request) => {
    try {
      const url = new URL(request.url)
      if (url.host !== APP_HOST) return new Response('Not found', { status: 404 })
      let pathname: string
      try {
        pathname = decodeURIComponent(url.pathname)
      } catch {
        return new Response('Bad request', { status: 400 })
      }
      if (pathname === '/' || pathname === '') pathname = '/index.html'
      const relative = pathname.replace(/^\/+/, '')
      const filePath = resolve(rendererDir, relative)
      if (filePath !== rendererDir && !filePath.startsWith(rendererDir + sep)) {
        return new Response('Forbidden', { status: 403 })
      }
      const data = await readFile(filePath)
      const extension = extname(filePath).toLowerCase()
      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': MIME_TYPES[extension] ?? 'application/octet-stream',
          'Content-Security-Policy': CONTENT_SECURITY_POLICY,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store'
        }
      })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}

function extractFileArgs(argv: string[]): string[] {
  return argv.filter((arg) => {
    if (!arg || arg.startsWith('-')) return false
    if (!formatFromPath(arg)) return false
    try {
      return existsSync(arg)
    } catch {
      return false
    }
  })
}

function focusFirstWindow(): void {
  const first = [...windowStates.values()][0]
  if (!first) return
  if (first.win.isMinimized()) first.win.restore()
  first.win.show()
  first.win.focus()
}

app.on('open-file', (event, filePath) => {
  event.preventDefault()
  if (app.isReady()) {
    void openRecentPath(filePath)
  } else {
    pendingOpenPaths.push(filePath)
  }
})

app.on('second-instance', (_event, argv) => {
  const files = extractFileArgs(argv)
  if (files.length > 0) {
    for (const file of files) {
      void openFileInNewWindow(file).then((result) => {
        if (!result.ok) void showError(null, `Could not open ${basename(file)}`, result.error ?? 'Unknown error')
      })
    }
  } else {
    if (windowStates.size === 0) createWelcomeWindow()
    else focusFirstWindow()
  }
})

app.whenReady().then(() => {
  if (!hasSingleInstanceLock) return
  app.setAboutPanelOptions({
    applicationName: 'Bondline',
    applicationVersion: app.getVersion(),
    version: `Ketcher ${KETCHER_VERSION}`,
    copyright: 'Copyright © Bondline contributors',
    credits: 'An open-source 2D chemical structure editor. Chemistry engine: Ketcher (Apache-2.0).'
  })

  recentStore = new RecentStore()
  recoveryStore = new RecoveryStore()
  registerAppProtocol()
  registerIpcHandlers()
  refreshMenu()

  const initialFiles = [...new Set([...pendingOpenPaths, ...extractFileArgs(process.argv)])]
  if (initialFiles.length > 0) {
    for (const file of initialFiles) {
      void openFileInNewWindow(file).then((result) => {
        if (!result.ok) {
          void showError(null, `Could not open ${basename(file)}`, result.error ?? 'Unknown error').then(() => {
            if (windowStates.size === 0) createWelcomeWindow()
          })
        }
      })
    }
  } else {
    createWelcomeWindow()
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWelcomeWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
