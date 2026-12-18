import { _electron as electron, type ElectronApplication, type Frame, type Page } from 'playwright'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const ROOT = process.cwd()

export interface TempDirs {
  userDataDir: string
  workDir: string
  cleanup: () => void
}

export function makeTempDirs(): TempDirs {
  const base = mkdtempSync(join(tmpdir(), 'bondline-e2e-'))
  const userDataDir = join(base, 'userdata')
  const workDir = join(base, 'work')
  mkdirSync(userDataDir, { recursive: true })
  mkdirSync(workDir, { recursive: true })
  return {
    userDataDir,
    workDir,
    cleanup: () => rmSync(base, { recursive: true, force: true })
  }
}

export async function launchApp(userDataDir: string): Promise<ElectronApplication> {
  const app = await electron.launch({
    args: ['out/main/index.js'],
    cwd: ROOT,
    env: {
      ...process.env,
      BONDLINE_USER_DATA: userDataDir,
      ELECTRON_DISABLE_SECURITY_WARNINGS: 'true'
    }
  })
  return app
}

export async function firstWindow(app: ElectronApplication): Promise<Page> {
  const win = await app.firstWindow()
  await win.waitForLoadState('domcontentloaded')
  return win
}

export async function waitKetcher(win: Page): Promise<Frame> {
  await win.waitForFunction(
    () => {
      const iframe = document.querySelector('iframe')
      try {
        return Boolean(
          iframe &&
            iframe.contentWindow &&
            (iframe.contentWindow as unknown as { ketcher?: unknown }).ketcher
        )
      } catch {
        return false
      }
    },
    undefined,
    { timeout: 45_000 }
  )
  await win.waitForTimeout(600)
  const frame = win.frames().find((candidate) => candidate.url().includes('/ketcher/'))
  if (!frame) throw new Error('Ketcher iframe was not found')
  return frame
}

interface KetcherGlobal {
  ketcher: {
    setMolecule: (input: string) => Promise<void>
    getSmiles: () => Promise<string>
    getKet: () => Promise<string>
  }
}

export async function setMolecule(frame: Frame, input: string): Promise<void> {
  await frame.evaluate(async (value) => {
    const api = (window as unknown as KetcherGlobal).ketcher
    await api.setMolecule(value)
  }, input)
}

export async function getSmiles(frame: Frame): Promise<string> {
  return frame.evaluate(async () => {
    const api = (window as unknown as KetcherGlobal).ketcher
    return api.getSmiles()
  })
}

export async function openNewDocument(
  app: ElectronApplication,
  welcome: Page
): Promise<{ win: Page; frame: Frame }> {
  const nextWindow = app.waitForEvent('window')
  await welcome.getByRole('button', { name: /New structure/i }).click()
  const win = await nextWindow
  await win.waitForLoadState('domcontentloaded')
  const frame = await waitKetcher(win)
  return { win, frame }
}

export async function newWindowFromMenu(
  app: ElectronApplication
): Promise<{ win: Page; frame: Frame }> {
  const nextWindow = app.waitForEvent('window')
  await clickMenu(app, ['File', 'New Window'])
  const win = await nextWindow
  await win.waitForLoadState('domcontentloaded')
  const frame = await waitKetcher(win)
  return { win, frame }
}

export async function clickMenu(app: ElectronApplication, labels: string[]): Promise<void> {
  await app.evaluate(({ Menu }, path) => {
    let items = Menu.getApplicationMenu()?.items ?? []
    let found: Electron.MenuItem | null = null
    for (const label of path) {
      found = items.find((item) => item.label === label) ?? null
      if (!found) {
        throw new Error(
          `Menu item not found: ${label}. Available: ${items.map((item) => item.label).join(', ')}`
        )
      }
      items = found.submenu?.items ?? []
    }
    if (!found) throw new Error('Menu path is empty')
    ;(found as unknown as { click: () => void }).click()
  }, labels)
}

export async function menuLabels(app: ElectronApplication, labels: string[]): Promise<string[]> {
  return app.evaluate(({ Menu }, path) => {
    let items = Menu.getApplicationMenu()?.items ?? []
    for (const label of path) {
      const found = items.find((item) => item.label === label)
      if (!found) return []
      items = found.submenu?.items ?? []
    }
    return items.map((item) => item.label)
  }, labels)
}

export function getWindowTitles(app: ElectronApplication): Promise<string[]> {
  return app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().map((win) => win.getTitle())
  )
}

export async function closeWindowByTitlePrefix(
  app: ElectronApplication,
  prefix: string
): Promise<void> {
  await app.evaluate(({ BrowserWindow }, titlePrefix) => {
    const win = BrowserWindow.getAllWindows().find((candidate) =>
      candidate.getTitle().startsWith(titlePrefix)
    )
    if (win) win.close()
  }, prefix)
}

export async function stubSaveDialog(
  app: ElectronApplication,
  filePath: string | null
): Promise<void> {
  await app.evaluate(
    ({ dialog }, target) => {
      const stub = async () =>
        target === null
          ? { canceled: true, filePath: '' }
          : { canceled: false, filePath: target }
      ;(
        dialog as unknown as {
          showSaveDialog: (options?: unknown) => Promise<{ canceled: boolean; filePath: string }>
        }
      ).showSaveDialog = stub
    },
    filePath
  )
}

export async function stubOpenDialog(
  app: ElectronApplication,
  filePaths: string[] | null
): Promise<void> {
  await app.evaluate(
    ({ dialog }, targets) => {
      const stub = async () =>
        targets === null
          ? { canceled: true, filePaths: [] }
          : { canceled: false, filePaths: targets }
      ;(
        dialog as unknown as {
          showOpenDialog: (options?: unknown) => Promise<{ canceled: boolean; filePaths: string[] }>
        }
      ).showOpenDialog = stub
    },
    filePaths
  )
}

export interface MessageBoxRecord {
  title: string
  message: string
  detail: string
  type: string
}

export async function stubMessageBox(
  app: ElectronApplication
): Promise<() => Promise<MessageBoxRecord[]>> {
  await app.evaluate(({ dialog }) => {
    const store: MessageBoxRecord[] = []
    ;(globalThis as Record<string, unknown>).__bondlineMessageBoxes = store
    const stub = async (...args: unknown[]) => {
      const first = args[0] as Record<string, unknown> | undefined
      const second = args[1] as Record<string, unknown> | undefined
      const options = (second ?? first ?? {}) as {
        title?: string
        message?: string
        detail?: string
        type?: string
      }
      store.push({
        title: options.title ?? '',
        message: options.message ?? '',
        detail: options.detail ?? '',
        type: options.type ?? ''
      })
      return { response: 0, checkboxChecked: false }
    }
    ;(
      dialog as unknown as { showMessageBox: (...args: unknown[]) => Promise<unknown> }
    ).showMessageBox = stub
  })
  return () =>
    app.evaluate(
      () =>
        ((globalThis as Record<string, unknown>).__bondlineMessageBoxes as
          | MessageBoxRecord[]
          | undefined) ?? []
    )
}

export async function waitForFile(filePath: string, timeoutMs = 15_000): Promise<void> {
  const started = Date.now()
  while (!existsSync(filePath)) {
    if (Date.now() - started > timeoutMs) {
      throw new Error(`Timed out waiting for file: ${filePath}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

export function recoveryFiles(userDataDir: string): string[] {
  const dir = join(userDataDir, 'recovery')
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter((name) => name.endsWith('.json'))
}

export async function waitForRecoveryCount(
  userDataDir: string,
  expected: number,
  timeoutMs = 10_000
): Promise<string[]> {
  const started = Date.now()
  for (;;) {
    const files = recoveryFiles(userDataDir)
    if (files.length === expected) return files
    if (Date.now() - started > timeoutMs) {
      throw new Error(
        `Timed out waiting for ${expected} recovery file(s); found ${files.length}: ${files.join(', ')}`
      )
    }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
}

export function readRecoverySnapshot(
  userDataDir: string,
  fileName: string
): {
  id: string
  name: string
  filePath: string | null
  format: string
  savedAt: number
  content: string
} {
  return JSON.parse(readFileSync(join(userDataDir, 'recovery', fileName), 'utf8'))
}

export async function exportViaMenu(
  app: ElectronApplication,
  label: string,
  filePath: string
): Promise<void> {
  await stubSaveDialog(app, filePath)
  await clickMenu(app, ['File', 'Export', label])
  await waitForFile(filePath)
}

export async function dismissToast(win: Page): Promise<void> {
  const close = win.locator('.toast-close')
  if ((await close.count()) > 0) {
    await close.first().click()
    await win.locator('.toast').waitFor({ state: 'detached' }).catch(() => undefined)
  }
}

export async function killApp(app: ElectronApplication): Promise<void> {
  let proc: ReturnType<ElectronApplication['process']> | undefined
  try {
    proc = app.process()
  } catch {
    proc = undefined
  }
  if (proc && proc.exitCode === null) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 2_000)
      proc?.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
      try {
        proc?.kill('SIGKILL')
      } catch {
        clearTimeout(timer)
        resolve()
      }
    })
  }
  await Promise.race([
    app.close().catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, 2_000))
  ])
}

export async function closeAppGracefully(app: ElectronApplication): Promise<void> {
  await app
    .evaluate(({ BrowserWindow }) => {
      for (const win of BrowserWindow.getAllWindows()) win.close()
    })
    .catch(() => undefined)
  await new Promise((resolve) => setTimeout(resolve, 800))
  await killApp(app)
}

export const PHENOL_MOL = `
  -INDIGO-12172614362D

  7  7  0  0  0  0  0  0  0  0999 V2000
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.5000    0.8660    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.0000    1.7321    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    0.0000    1.7321    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   -0.5000    0.8660    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    2.5000    0.8660    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  2  0  0  0  0
  2  3  1  0  0  0  0
  3  4  2  0  0  0  0
  4  5  1  0  0  0  0
  5  6  2  0  0  0  0
  6  1  1  0  0  0  0
  3  7  1  0  0  0  0
M  END
`

export function writeFixture(workDir: string, name: string, content: string): string {
  const target = join(workDir, name)
  writeFileSync(target, content, 'utf8')
  return target
}
