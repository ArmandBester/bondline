import { expect, test } from '@playwright/test'
import {
  clickMenu,
  firstWindow,
  killApp,
  launchApp,
  makeTempDirs,
  openNewDocument,
  stubMessageBox,
  stubOpenDialog,
  stubSaveDialog,
  writeFixture
} from './helpers'

test.describe('Welcome screen', () => {
  test('presents the app, creates a new document and exposes the Ketcher editor', async () => {
    const dirs = makeTempDirs()
    const app = await launchApp(dirs.userDataDir)
    try {
      const welcome = await firstWindow(app)
      await expect(welcome).toHaveTitle('Bondline')
      await expect(welcome.getByRole('heading', { name: /Draw molecules/i })).toBeVisible()
      await expect(welcome.getByRole('button', { name: /New structure/i })).toBeVisible()
      await expect(welcome.getByRole('button', { name: /Open file/i })).toBeVisible()
      await expect(welcome.locator('.recent-empty')).toContainText('Nothing here yet')
      await expect(welcome.locator('.recovery-box')).toHaveCount(0)
      await expect(welcome.locator('.version-pill')).toContainText('Open source')

      for (const chip of ['KET', 'MOL', 'SDF', 'RXN', 'SMILES', 'InChI', 'CML', 'CDXML', 'CDX']) {
        await expect(welcome.locator('.format-chip').filter({ hasText: chip }).first()).toBeVisible()
      }
      await expect(welcome.locator('.beta-note')).toContainText('best-effort')

      const { win, frame } = await openNewDocument(app, welcome)
      await expect(win.locator('.doc-name')).toHaveText('Untitled')
      await expect(win.locator('.format-badge')).toHaveText('KET')
      await expect(win.locator('.properties-panel')).toContainText(
        'Draw a structure to see its formula'
      )
      await expect(win.locator('.dirty-dot')).toHaveCount(0)

      // Bondline hides Ketcher's duplicate file controls while keeping drawing tools.
      for (const testId of ['open-file-button', 'save-file-button', 'help-button', 'about-button']) {
        await expect(frame.locator(`[data-testid="${testId}"]:visible`)).toHaveCount(0)
      }
      await expect(frame.locator('[data-testid="clear-canvas"]:visible')).toBeVisible()
      await expect(frame.locator('[data-testid="template-0"]:visible').first()).toBeVisible()

      // The welcome window is replaced by the document window.
      await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
      await expect
        .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getTitle()))
        .toBe('Untitled — Bondline')
    } finally {
      await killApp(app)
      dirs.cleanup()
    }
  })

  test('opens the About dialog from the Help menu', async () => {
    const dirs = makeTempDirs()
    const app = await launchApp(dirs.userDataDir)
    try {
      const welcome = await firstWindow(app)
      const boxes = await stubMessageBox(app)
      await clickMenu(app, ['Help', 'About Bondline'])
      await expect.poll(async () => (await boxes()).length).toBe(1)
      const [box] = await boxes()
      expect(box?.message).toBe('Bondline')
      expect(box?.detail).toContain('Ketcher 3.21.0')
      expect(box?.detail).toContain('Apache-2.0')
      await expect(welcome.getByRole('button', { name: /New structure/i })).toBeVisible()
    } finally {
      await killApp(app)
      dirs.cleanup()
    }
  })

  test('shows an import problem modal for an unreadable file', async () => {
    const dirs = makeTempDirs()
    const badPath = writeFixture(dirs.workDir, 'broken.mol', 'this is definitely not a molfile\n@@@\n')
    const app = await launchApp(dirs.userDataDir)
    try {
      const welcome = await firstWindow(app)
      await stubOpenDialog(app, [badPath])
      const nextWindow = app.waitForEvent('window')
      await welcome.getByRole('button', { name: /Open file/i }).click()
      const doc = await nextWindow
      await doc.waitForLoadState('domcontentloaded')

      const modal = doc.locator('.modal')
      await expect(modal).toBeVisible({ timeout: 20_000 })
      await expect(modal).toContainText('This file could not be opened')
      await expect(modal).toContainText('No chemical structure was found in this file.')
      await expect(doc.locator('.doc-name')).toHaveText('Untitled')

      await modal.getByRole('button', { name: 'Continue' }).click()
      await expect(modal).toHaveCount(0)
      await expect
        .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getTitle()))
        .toBe('Untitled • — Bondline')

      const recentLabels = await app.evaluate(({ Menu }) => {
        const file = Menu.getApplicationMenu()?.items.find((item) => item.label === 'File')
        const recent = file?.submenu?.items.find((item) => item.label === 'Open Recent')
        return recent?.submenu?.items.map((item) => item.label) ?? []
      })
      expect(recentLabels).not.toContain('broken.mol')
    } finally {
      await killApp(app)
      dirs.cleanup()
    }
  })

  test('cancels Open without creating a window', async () => {
    const dirs = makeTempDirs()
    const app = await launchApp(dirs.userDataDir)
    try {
      const welcome = await firstWindow(app)
      await stubOpenDialog(app, null)
      await welcome.getByRole('button', { name: /Open file/i }).click()
      await welcome.waitForTimeout(400)
      expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
      await expect(welcome.locator('.recent-empty')).toBeVisible()
    } finally {
      await killApp(app)
      dirs.cleanup()
    }
  })
})

test.describe('Save dialog cancellation', () => {
  test('canceling a save leaves the document untouched', async () => {
    const dirs = makeTempDirs()
    const app = await launchApp(dirs.userDataDir)
    try {
      const welcome = await firstWindow(app)
      const { win } = await openNewDocument(app, welcome)
      await stubSaveDialog(app, null)
      await win.getByRole('button', { name: 'Save', exact: true }).click()
      await win.waitForTimeout(500)
      await expect(win.locator('.doc-name')).toHaveText('Untitled')
      await expect(win.locator('.toast')).toHaveCount(0)
    } finally {
      await killApp(app)
      dirs.cleanup()
    }
  })
})
