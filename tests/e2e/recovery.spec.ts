import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  dismissToast,
  firstWindow,
  getWindowTitles,
  killApp,
  launchApp,
  makeTempDirs,
  openNewDocument,
  readRecoverySnapshot,
  recoveryFiles,
  setMolecule,
  stubOpenDialog,
  stubSaveDialog,
  waitForFile,
  waitForRecoveryCount,
  waitKetcher,
  writeFixture,
  PHENOL_MOL
} from './helpers'

test.describe('Autosave and crash recovery', () => {
  test('autosaves, survives a crash, restores the draft and saves it', async () => {
    const dirs = makeTempDirs()
    let app = await launchApp(dirs.userDataDir)
    try {
      const welcome = await firstWindow(app)
      const { win, frame } = await openNewDocument(app, welcome)
      await setMolecule(frame, 'CC(=O)Oc1ccccc1C(=O)O')
      await win.waitForTimeout(900)
      await expect(win.locator('.properties-panel')).toContainText('C9H8O4')

      const snapshotFiles = await waitForRecoveryCount(dirs.userDataDir, 1)
      const snapshotName = snapshotFiles[0]
      if (!snapshotName) throw new Error('Recovery snapshot missing')
      await expect
        .poll(() => {
          const snapshot = readRecoverySnapshot(dirs.userDataDir, snapshotName)
          try {
            return JSON.parse(snapshot.content).root.nodes.length
          } catch {
            return 0
          }
        })
        .toBeGreaterThan(0)
      const snapshot = readRecoverySnapshot(dirs.userDataDir, snapshotName)
      expect(snapshot.name).toBe('Untitled')
      expect(snapshot.filePath).toBeNull()
      expect(snapshot.format).toBe('ket')
      expect(typeof snapshot.savedAt).toBe('number')

      // Simulate a crash: kill the process without closing windows.
      await killApp(app)
      await new Promise((resolve) => setTimeout(resolve, 400))
      expect(recoveryFiles(dirs.userDataDir)).toEqual([snapshotName])

      app = await launchApp(dirs.userDataDir)
      const welcomeAfterCrash = await firstWindow(app)
      const recoveryBox = welcomeAfterCrash.locator('.recovery-box')
      await expect(recoveryBox).toBeVisible()
      await expect(recoveryBox.locator('.recovery-count')).toHaveText('1')
      await expect(recoveryBox.locator('.recovery-name')).toHaveText('Untitled')
      await expect(recoveryBox).toContainText('Untitled draft')

      const nextWindow = app.waitForEvent('window')
      await recoveryBox.getByRole('button', { name: 'Restore' }).click()
      const restored = await nextWindow
      await restored.waitForLoadState('domcontentloaded')
      await expect(restored.locator('.toast')).toContainText('Recovered unsaved draft', {
        timeout: 25_000
      })
      await waitKetcher(restored)
      await expect(restored.locator('.doc-name')).toHaveText('Untitled')
      await expect(restored.locator('.format-badge')).toHaveText('KET')
      await expect(restored.locator('.dirty-dot')).toBeVisible()
      await expect(restored.locator('.properties-panel')).toContainText('C9H8O4')
      await expect(restored.locator('.properties-panel')).toContainText(
        'CC(Oc1c(C(O)=O)cccc1)=O'
      )
      await expect(restored.locator('.properties-panel')).toContainText(
        'BSYNRYMUTXBXSQ-UHFFFAOYSA-N'
      )
      await expect.poll(() => getWindowTitles(app)).toEqual(['Untitled • — Bondline'])
      await dismissToast(restored)

      // Saving the restored document writes a normal file and clears the draft.
      const aspirinPath = join(dirs.workDir, 'aspirin.ket')
      await stubSaveDialog(app, aspirinPath)
      await restored.getByRole('button', { name: 'Save', exact: true }).click()
      await waitForFile(aspirinPath)
      await expect(restored.locator('.toast')).toContainText('Saved aspirin.ket')
      await expect(restored.locator('.doc-name')).toHaveText('aspirin.ket')
      await expect(restored.locator('.dirty-dot')).toHaveCount(0)
      await expect.poll(() => getWindowTitles(app)).toEqual(['aspirin.ket — Bondline'])
      await expect.poll(() => recoveryFiles(dirs.userDataDir)).toEqual([])
      expect(JSON.parse(readFileSync(aspirinPath, 'utf8')).root.nodes.length).toBeGreaterThan(0)
    } finally {
      await killApp(app)
      dirs.cleanup()
    }
  })

  test('restores an edited opened file in its original format and saves back to it', async () => {
    const dirs = makeTempDirs()
    const molPath = writeFixture(dirs.workDir, 'phenol.mol', PHENOL_MOL)
    const originalMol = readFileSync(molPath, 'utf8')
    let app = await launchApp(dirs.userDataDir)
    try {
      const welcome = await firstWindow(app)
      await stubOpenDialog(app, [molPath])
      const nextWindow = app.waitForEvent('window')
      await welcome.getByRole('button', { name: /Open file/i }).click()
      const opened = await nextWindow
      await opened.waitForLoadState('domcontentloaded')
      const frame = await waitKetcher(opened)
      await expect(opened.locator('.doc-name')).toHaveText('phenol.mol')
      await expect(opened.locator('.format-badge')).toHaveText('MOL')
      await expect(opened.locator('.properties-panel')).toContainText('C6H6O')

      // Edit the opened file (change phenol into ethanol) and let it autosave.
      await setMolecule(frame, 'CCO')
      await opened.waitForTimeout(900)
      await expect(opened.locator('.properties-panel')).toContainText('C2H6O')
      await expect(opened.locator('.dirty-dot')).toBeVisible()
      const snapshotFiles = await waitForRecoveryCount(dirs.userDataDir, 1)
      const snapshotName = snapshotFiles[0]
      if (!snapshotName) throw new Error('Recovery snapshot missing')
      const snapshot = readRecoverySnapshot(dirs.userDataDir, snapshotName)
      expect(snapshot.name).toBe('phenol.mol')
      expect(snapshot.filePath).toBe(molPath)
      expect(snapshot.format).toBe('mol')

      await killApp(app)
      await new Promise((resolve) => setTimeout(resolve, 400))

      app = await launchApp(dirs.userDataDir)
      const welcomeAfterCrash = await firstWindow(app)
      const recoveryBox = welcomeAfterCrash.locator('.recovery-box')
      await expect(recoveryBox).toBeVisible()
      await expect(recoveryBox.locator('.recovery-name')).toHaveText('phenol.mol')
      await expect(recoveryBox.locator('.recovery-sub')).toContainText(molPath)

      const restoreWindow = app.waitForEvent('window')
      await recoveryBox.getByRole('button', { name: 'Restore' }).click()
      const restored = await restoreWindow
      await restored.waitForLoadState('domcontentloaded')
      await expect(restored.locator('.toast')).toContainText('Recovered unsaved draft', {
        timeout: 25_000
      })
      await waitKetcher(restored)
      await expect(restored.locator('.doc-name')).toHaveText('phenol.mol')
      await expect(restored.locator('.format-badge')).toHaveText('MOL')
      await expect(restored.locator('.dirty-dot')).toBeVisible()
      await expect(restored.locator('.properties-panel')).toContainText('C2H6O')
      await expect.poll(() => getWindowTitles(app)).toEqual(['phenol.mol • — Bondline'])
      await dismissToast(restored)

      // Saving overwrites the original MOL file without prompting for a path.
      await restored.getByRole('button', { name: 'Save', exact: true }).click()
      await expect(restored.locator('.toast')).toContainText('Saved phenol.mol')
      await expect(restored.locator('.dirty-dot')).toHaveCount(0)
      await expect.poll(() => getWindowTitles(app)).toEqual(['phenol.mol — Bondline'])
      await expect.poll(() => readFileSync(molPath, 'utf8')).toContain('  3  2')
      const updatedMol = readFileSync(molPath, 'utf8')
      expect(updatedMol).not.toBe(originalMol)
      expect(updatedMol).toContain('V2000')
      await expect.poll(() => recoveryFiles(dirs.userDataDir)).toEqual([])
    } finally {
      await killApp(app)
      dirs.cleanup()
    }
  })

  test('discards a recovered draft from the welcome screen', async () => {
    const dirs = makeTempDirs()
    let app = await launchApp(dirs.userDataDir)
    try {
      const welcome = await firstWindow(app)
      const { win, frame } = await openNewDocument(app, welcome)
      await setMolecule(frame, 'CCO')
      await win.waitForTimeout(900)
      await expect(win.locator('.properties-panel')).toContainText('C2H6O')
      await waitForRecoveryCount(dirs.userDataDir, 1)

      await killApp(app)
      await new Promise((resolve) => setTimeout(resolve, 400))

      app = await launchApp(dirs.userDataDir)
      const welcomeAfterCrash = await firstWindow(app)
      const recoveryBox = welcomeAfterCrash.locator('.recovery-box')
      await expect(recoveryBox).toBeVisible()
      await expect(recoveryBox.locator('.recovery-name')).toHaveText('Untitled')

      await recoveryBox.getByRole('button', { name: 'Discard' }).click()
      await expect(recoveryBox).toHaveCount(0)
      await expect.poll(() => recoveryFiles(dirs.userDataDir)).toEqual([])
      await expect(welcomeAfterCrash.locator('.recent-empty')).toBeVisible()
      await expect(welcomeAfterCrash.getByRole('button', { name: /New structure/i })).toBeEnabled()
    } finally {
      await killApp(app)
      dirs.cleanup()
    }
  })
})
