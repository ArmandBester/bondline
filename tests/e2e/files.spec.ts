import { expect, test } from '@playwright/test'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  clickMenu,
  closeAppGracefully,
  closeWindowByTitlePrefix,
  dismissToast,
  exportViaMenu,
  firstWindow,
  getWindowTitles,
  killApp,
  launchApp,
  makeTempDirs,
  menuLabels,
  newWindowFromMenu,
  openNewDocument,
  setMolecule,
  stubMessageBox,
  stubOpenDialog,
  stubSaveDialog,
  waitForFile,
  waitForRecoveryCount,
  waitKetcher,
  writeFixture,
  PHENOL_MOL
} from './helpers'

test.describe('Files and recent documents', () => {
  test('saves a file, lists it after relaunch, opens it from Recent, and clears Recent', async () => {
    const dirs = makeTempDirs()
    const ketPath = join(dirs.workDir, 'benzene.ket')
    let app = await launchApp(dirs.userDataDir)
    try {
      let welcome = await firstWindow(app)
      const { win, frame } = await openNewDocument(app, welcome)
      await setMolecule(frame, 'c1ccccc1')
      await win.waitForTimeout(900)
      await stubSaveDialog(app, ketPath)
      await win.getByRole('button', { name: 'Save', exact: true }).click()
      await waitForFile(ketPath)
      await expect(win.locator('.doc-name')).toHaveText('benzene.ket')
      await expect.poll(() => getWindowTitles(app)).toEqual(['benzene.ket — Bondline'])

      await closeAppGracefully(app)

      // Relaunch: the saved file is listed on the welcome screen and in the menu.
      app = await launchApp(dirs.userDataDir)
      welcome = await firstWindow(app)
      await expect(welcome.locator('.recent-item')).toHaveCount(1)
      await expect(welcome.locator('.recent-item')).toContainText('benzene.ket')
      expect(await menuLabels(app, ['File', 'Open Recent'])).toContain('benzene.ket')

      const nextWindow = app.waitForEvent('window')
      await welcome.locator('.recent-item').click()
      const reopened = await nextWindow
      await reopened.waitForLoadState('domcontentloaded')
      const reopenedFrame = await waitKetcher(reopened)
      await expect(reopened.locator('.doc-name')).toHaveText('benzene.ket')
      await expect(reopened.locator('.format-badge')).toHaveText('KET')
      await expect(reopened.locator('.properties-panel')).toContainText('C6H6')
      await expect(reopened.locator('.dirty-dot')).toHaveCount(0)
      await expect.poll(() => getWindowTitles(app)).toEqual(['benzene.ket — Bondline'])
      expect(await reopenedFrame.evaluate(async () => {
        const api = (window as unknown as { ketcher: { getSmiles(): Promise<string> } }).ketcher
        return api.getSmiles()
      })).toBe('c1ccccc1')

      await closeWindowByTitlePrefix(app, 'benzene.ket')
      await new Promise((resolve) => setTimeout(resolve, 700))
      await killApp(app)

      // Third launch: Clear removes the recent entry and resets the menu.
      app = await launchApp(dirs.userDataDir)
      welcome = await firstWindow(app)
      await expect(welcome.locator('.recent-item')).toHaveCount(1)
      await welcome.getByRole('button', { name: 'Clear', exact: true }).click()
      await expect(welcome.locator('.recent-empty')).toBeVisible()
      await expect(welcome.locator('.recent-item')).toHaveCount(0)
      expect(await menuLabels(app, ['File', 'Open Recent'])).toEqual(['No Recent Documents'])
    } finally {
      await killApp(app)
      dirs.cleanup()
    }
  })

  test('opens every supported chemical format through the Open dialog', async () => {
    const dirs = makeTempDirs()
    const app = await launchApp(dirs.userDataDir)
    try {
      const welcome = await firstWindow(app)
      const { win, frame } = await openNewDocument(app, welcome)
      await setMolecule(frame, 'Oc1ccccc1')
      await win.waitForTimeout(900)
      await expect(win.locator('.properties-panel')).toContainText('C6H6O')

      const formats: Array<{ ext: string; exportLabel: string; badge: string }> = [
        { ext: 'ket', exportLabel: 'Ketcher document…', badge: 'KET' },
        { ext: 'mol', exportLabel: 'MDL Molfile…', badge: 'MOL' },
        { ext: 'sdf', exportLabel: 'Structure-Data File…', badge: 'SDF' },
        { ext: 'smiles', exportLabel: 'SMILES…', badge: 'SMILES' },
        { ext: 'inchi', exportLabel: 'InChI…', badge: 'INCHI' },
        { ext: 'cml', exportLabel: 'Chemical Markup Language…', badge: 'CML' },
        { ext: 'cdxml', exportLabel: 'ChemDraw XML (beta)…', badge: 'CDXML · beta' },
        { ext: 'cdx', exportLabel: 'ChemDraw binary (beta)…', badge: 'CDX · beta' }
      ]

      const files: string[] = []
      for (const format of formats) {
        const target = join(dirs.workDir, `phenol.${format.ext}`)
        await exportViaMenu(app, format.exportLabel, target)
        await dismissToast(win)
        files.push(target)
      }

      for (let index = 0; index < formats.length; index += 1) {
        const format = formats[index]
        const target = files[index]
        if (!format || !target) throw new Error('Format fixture mismatch')
        const name = `phenol.${format.ext}`
        await stubOpenDialog(app, [target])
        const nextWindow = app.waitForEvent('window')
        await clickMenu(app, ['File', 'Open…'])
        const opened = await nextWindow
        await opened.waitForLoadState('domcontentloaded')
        await waitKetcher(opened)
        await expect(opened.locator('.doc-name')).toHaveText(name)
        await expect(opened.locator('.format-badge')).toHaveText(format.badge)
        await expect(opened.locator('.properties-panel')).toContainText('C6H6O')
        await expect(opened.locator('.dirty-dot')).toHaveCount(0)
        await expect.poll(() => getWindowTitles(app)).toContain(`${name} — Bondline`)
        await closeWindowByTitlePrefix(app, name)
        await expect.poll(() => getWindowTitles(app)).not.toContain(`${name} — Bondline`)
      }

      const recentLabels = await menuLabels(app, ['File', 'Open Recent'])
      for (const format of formats) {
        expect(recentLabels).toContain(`phenol.${format.ext}`)
      }

      // A recent entry whose file disappeared is reported and pruned.
      const missingPath = files[files.length - 1]
      if (!missingPath) throw new Error('Missing CDX fixture path')
      expect(existsSync(missingPath)).toBe(true)
      rmSync(missingPath)
      const boxes = await stubMessageBox(app)
      await clickMenu(app, ['File', 'Open Recent', 'phenol.cdx'])
      await expect.poll(async () => (await boxes()).length).toBe(1)
      const [box] = await boxes()
      expect(box?.title).toBe('File not found')
      expect(box?.detail).toContain(missingPath)
      const prunedLabels = await menuLabels(app, ['File', 'Open Recent'])
      expect(prunedLabels).not.toContain('phenol.cdx')
      expect(prunedLabels).toContain('phenol.ket')
      expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
    } finally {
      await killApp(app)
      dirs.cleanup()
    }
  })

  test('asks before closing unsaved work: Cancel, Don’t save and Save', async () => {
    const dirs = makeTempDirs()
    const app = await launchApp(dirs.userDataDir)
    try {
      const welcome = await firstWindow(app)
      const { win: anchor, frame: anchorFrame } = await openNewDocument(app, welcome)
      await setMolecule(anchorFrame, 'c1ccccc1')
      await anchor.waitForTimeout(900)
      const anchorPath = join(dirs.workDir, 'anchor.ket')
      await stubSaveDialog(app, anchorPath)
      await anchor.getByRole('button', { name: 'Save', exact: true }).click()
      await waitForFile(anchorPath)
      await expect(anchor.locator('.dirty-dot')).toHaveCount(0)
      await expect.poll(() => getWindowTitles(app)).toEqual(['anchor.ket — Bondline'])
      expect(await waitForRecoveryCount(dirs.userDataDir, 0)).toEqual([])

      // Window 2: dirty, then close -> Cancel.
      const second = await newWindowFromMenu(app)
      await setMolecule(second.frame, 'CCO')
      await second.win.waitForTimeout(900)
      await expect(second.win.locator('.properties-panel')).toContainText('C2H6O')
      await expect(second.win.locator('.dirty-dot')).toBeVisible()
      await expect.poll(() => getWindowTitles(app)).toContain('Untitled • — Bondline')
      await waitForRecoveryCount(dirs.userDataDir, 1)

      await closeWindowByTitlePrefix(app, 'Untitled')
      const modal = second.win.locator('.modal')
      await expect(modal).toBeVisible()
      await expect(modal).toContainText('Save changes to “Untitled”?')
      await modal.getByRole('button', { name: 'Cancel', exact: true }).click()
      await expect(modal).toHaveCount(0)
      await expect.poll(() => getWindowTitles(app)).toContain('Untitled • — Bondline')
      await waitForRecoveryCount(dirs.userDataDir, 1)

      // Close again -> Don't save: window closes and its draft is discarded.
      await closeWindowByTitlePrefix(app, 'Untitled')
      await expect(modal).toBeVisible()
      await modal.getByRole('button', { name: "Don't save" }).click()
      await expect.poll(() => getWindowTitles(app)).toEqual(['anchor.ket — Bondline'])
      expect(await waitForRecoveryCount(dirs.userDataDir, 0)).toEqual([])

      // Window 3: dirty, then close -> Save writes the file and closes.
      const third = await newWindowFromMenu(app)
      await setMolecule(third.frame, 'CCN')
      await third.win.waitForTimeout(900)
      await expect(third.win.locator('.properties-panel')).toContainText('C2H7N')
      await expect.poll(() => getWindowTitles(app)).toContain('Untitled • — Bondline')
      await waitForRecoveryCount(dirs.userDataDir, 1)

      const thirdPath = join(dirs.workDir, 'ethylamine.ket')
      await stubSaveDialog(app, thirdPath)
      await closeWindowByTitlePrefix(app, 'Untitled')
      const thirdModal = third.win.locator('.modal')
      await expect(thirdModal).toBeVisible()
      await thirdModal.getByRole('button', { name: 'Save', exact: true }).click()
      await waitForFile(thirdPath)
      await expect.poll(() => getWindowTitles(app)).toEqual(['anchor.ket — Bondline'])
      expect(await waitForRecoveryCount(dirs.userDataDir, 0)).toEqual([])
      expect(JSON.parse(readFileSync(thirdPath, 'utf8')).root.nodes.length).toBeGreaterThan(0)

      // The untouched anchor closes cleanly without a prompt. On Linux and
      // Windows closing the last window quits the app.
      const appClosed = app.waitForEvent('close')
      await closeWindowByTitlePrefix(app, 'anchor.ket')
      await appClosed
    } finally {
      await killApp(app)
      dirs.cleanup()
    }
  })

  test('opens a MOL fixture from the welcome screen', async () => {
    const dirs = makeTempDirs()
    const molPath = writeFixture(dirs.workDir, 'phenol.mol', PHENOL_MOL)
    const app = await launchApp(dirs.userDataDir)
    try {
      const welcome = await firstWindow(app)
      await stubOpenDialog(app, [molPath])
      const nextWindow = app.waitForEvent('window')
      await welcome.getByRole('button', { name: /Open file/i }).click()
      const opened = await nextWindow
      await opened.waitForLoadState('domcontentloaded')
      await waitKetcher(opened)
      await expect(opened.locator('.doc-name')).toHaveText('phenol.mol')
      await expect(opened.locator('.format-badge')).toHaveText('MOL')
      await expect(opened.locator('.properties-panel')).toContainText('C6H6O')
      await expect(opened.locator('.properties-panel')).toContainText('94.1130 g/mol')
      await expect.poll(() => getWindowTitles(app)).toEqual(['phenol.mol — Bondline'])
    } finally {
      await killApp(app)
      dirs.cleanup()
    }
  })
})
