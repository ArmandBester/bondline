import { expect, test } from '@playwright/test'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import {
  clickMenu,
  dismissToast,
  exportViaMenu,
  firstWindow,
  getSmiles,
  getWindowTitles,
  killApp,
  launchApp,
  makeTempDirs,
  openNewDocument,
  setMolecule,
  stubOpenDialog,
  stubSaveDialog,
  waitForFile,
  waitKetcher
} from './helpers'

test.describe('Document editing', () => {
  test('draws, computes properties, undoes/redoes, zooms and toggles the properties panel', async () => {
    const dirs = makeTempDirs()
    const app = await launchApp(dirs.userDataDir)
    try {
      const welcome = await firstWindow(app)
      const { win, frame } = await openNewDocument(app, welcome)

      // Draw a ring with the ring template tool.
      await frame.locator('[data-testid="template-0"]').first().click()
      await win.waitForTimeout(250)
      const canvas = frame.locator('svg[data-testid="canvas"]').first()
      const box = await canvas.boundingBox()
      if (!box) throw new Error('Ketcher canvas has no bounding box')
      await canvas.click({ position: { x: Math.round(box.width / 2), y: Math.round(box.height / 2) } })
      await win.waitForTimeout(1200)

      await expect(win.locator('.dirty-dot')).toBeVisible()
      await expect.poll(() => getWindowTitles(app)).toEqual(['Untitled • — Bondline'])
      await expect.poll(() => getSmiles(frame)).not.toBe('')
      await expect(win.locator('.properties-panel')).toContainText('C6H6')
      await expect(win.locator('.properties-panel')).toContainText('78.1140 g/mol')

      // Undo and redo through the Edit menu.
      await clickMenu(app, ['Edit', 'Undo'])
      await expect.poll(() => getSmiles(frame), { timeout: 10_000 }).toBe('')
      await expect(win.locator('.properties-panel')).toContainText(
        'Draw a structure to see its formula'
      )
      await clickMenu(app, ['Edit', 'Redo'])
      await expect.poll(() => getSmiles(frame), { timeout: 10_000 }).not.toBe('')
      await expect(win.locator('.properties-panel')).toContainText('C6H6')

      // Load benzene and check every property value.
      await setMolecule(frame, 'c1ccccc1')
      await win.waitForTimeout(900)
      const panel = win.locator('.properties-panel')
      await expect(panel).toContainText('C6H6')
      await expect(panel).toContainText('78.1140 g/mol')
      await expect(panel).toContainText('78.0470 Da')
      await expect(panel).toContainText('c1ccccc1')
      await expect(panel).toContainText('UHOVQNZJYSORNB-UHFFFAOYSA-N')

      // Zoom controls.
      const zoom = frame.locator('[data-testid="zoom-selector"]:visible')
      await expect(zoom).toHaveText('100%')
      await clickMenu(app, ['View', 'Zoom In'])
      await expect(zoom).toHaveText('120%')
      await clickMenu(app, ['View', 'Reset Zoom'])
      await expect(zoom).toHaveText('100%')
      await clickMenu(app, ['View', 'Zoom Out'])
      await expect(zoom).toHaveText('83%')
      await clickMenu(app, ['View', 'Reset Zoom'])
      await expect(zoom).toHaveText('100%')

      // Properties panel via View menu and header button.
      await clickMenu(app, ['View', 'Toggle Properties Panel'])
      await expect(win.locator('.properties-panel')).toHaveCount(0)
      await clickMenu(app, ['View', 'Toggle Properties Panel'])
      await expect(win.locator('.properties-panel')).toHaveCount(1)
      const panelButton = win.locator('.doc-actions').getByRole('button', { name: 'Properties' })
      await panelButton.click()
      await expect(win.locator('.properties-panel')).toHaveCount(0)
      await panelButton.click()
      await expect(win.locator('.properties-panel')).toHaveCount(1)
    } finally {
      await killApp(app)
      dirs.cleanup()
    }
  })

  test('saves, keeps the path on Save, and uses Save As', async () => {
    const dirs = makeTempDirs()
    const app = await launchApp(dirs.userDataDir)
    try {
      const welcome = await firstWindow(app)
      const { win, frame } = await openNewDocument(app, welcome)
      await setMolecule(frame, 'c1ccccc1')
      await win.waitForTimeout(900)
      await expect(win.locator('.properties-panel')).toContainText('C6H6')

      // Saving without an extension appends the document format's extension.
      const ketPath = join(dirs.workDir, 'benzene')
      await stubSaveDialog(app, ketPath)
      await win.getByRole('button', { name: 'Save', exact: true }).click()
      const savedPath = join(dirs.workDir, 'benzene.ket')
      await waitForFile(savedPath)
      await expect(win.locator('.toast')).toContainText('Saved benzene.ket')
      await expect(win.locator('.doc-name')).toHaveText('benzene.ket')
      await expect(win.locator('.format-badge')).toHaveText('KET')
      await expect(win.locator('.dirty-dot')).toHaveCount(0)
      await expect.poll(() => getWindowTitles(app)).toEqual(['benzene.ket — Bondline'])
      const firstContent = readFileSync(savedPath, 'utf8')
      expect(JSON.parse(firstContent).root.nodes.length).toBeGreaterThan(0)
      await dismissToast(win)

      // Edit the document, then File > Save writes to the existing path without a dialog.
      await setMolecule(frame, 'CCO')
      await win.waitForTimeout(900)
      await expect(win.locator('.properties-panel')).toContainText('C2H6O')
      await expect(win.locator('.dirty-dot')).toBeVisible()
      await expect.poll(() => getWindowTitles(app)).toEqual(['benzene.ket • — Bondline'])
      const ignoredPath = join(dirs.workDir, 'ignored.ket')
      await stubSaveDialog(app, ignoredPath)
      await clickMenu(app, ['File', 'Save'])
      await expect(win.locator('.dirty-dot')).toHaveCount(0)
      await expect.poll(() => getWindowTitles(app)).toEqual(['benzene.ket — Bondline'])
      const secondContent = readFileSync(savedPath, 'utf8')
      expect(secondContent).not.toBe(firstContent)
      expect(existsSync(ignoredPath)).toBe(false)
      await expect(win.locator('.toast')).toContainText('Saved benzene.ket')
      await dismissToast(win)

      // Save As writes to a new path and updates the document identity.
      const saveAsTarget = join(dirs.workDir, 'ethanol')
      await stubSaveDialog(app, saveAsTarget)
      await clickMenu(app, ['File', 'Save As…'])
      const saveAsPath = join(dirs.workDir, 'ethanol.ket')
      await waitForFile(saveAsPath)
      await expect(win.locator('.doc-name')).toHaveText('ethanol.ket')
      await expect(win.locator('.toast')).toContainText('Saved ethanol.ket')
      await expect.poll(() => getWindowTitles(app)).toEqual(['ethanol.ket — Bondline'])
      await dismissToast(win)

      // Canceled Save As keeps the document dirty and reports nothing.
      await setMolecule(frame, 'CCN')
      await win.waitForTimeout(900)
      await expect(win.locator('.properties-panel')).toContainText('C2H7N')
      await stubSaveDialog(app, null)
      await clickMenu(app, ['File', 'Save As…'])
      await win.waitForTimeout(500)
      await expect(win.locator('.dirty-dot')).toBeVisible()
      await expect.poll(() => getWindowTitles(app)).toEqual(['ethanol.ket • — Bondline'])
      await expect(win.locator('.toast')).toHaveCount(0)
    } finally {
      await killApp(app)
      dirs.cleanup()
    }
  })

  test('exports images, PDF and every chemical format; reports missing reaction', async () => {
    const dirs = makeTempDirs()
    const app = await launchApp(dirs.userDataDir)
    try {
      const welcome = await firstWindow(app)
      const { win, frame } = await openNewDocument(app, welcome)
      await setMolecule(frame, 'Oc1ccccc1')
      await win.waitForTimeout(900)
      await expect(win.locator('.properties-panel')).toContainText('C6H6O')

      const exportAndCheck = async (
        label: string,
        fileName: string,
        expectedToast: string
      ): Promise<string> => {
        const target = join(dirs.workDir, fileName)
        await exportViaMenu(app, label, target)
        await expect(win.locator('.toast')).toContainText(expectedToast)
        await dismissToast(win)
        return target
      }

      const svgPath = await exportAndCheck('SVG Image…', 'phenol.svg', 'SVG image exported')
      const svg = readFileSync(svgPath, 'utf8')
      expect(svg).toContain('<svg')
      expect(svg.length).toBeGreaterThan(500)

      const pngPath = await exportAndCheck('PNG Image…', 'phenol.png', 'PNG image exported')
      const png = readFileSync(pngPath)
      expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
      expect(png.length).toBeGreaterThan(500)

      const pdfPath = await exportAndCheck('PDF Document…', 'phenol.pdf', 'PDF exported')
      const pdf = readFileSync(pdfPath)
      expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-')
      expect(pdf.length).toBeGreaterThan(1000)

      const ketPath = await exportAndCheck(
        'Ketcher document…',
        'phenol.ket',
        'Exported phenol.ket'
      )
      expect(JSON.parse(readFileSync(ketPath, 'utf8')).root.nodes.length).toBeGreaterThan(0)

      const molPath = await exportAndCheck('MDL Molfile…', 'phenol.mol', 'Exported phenol.mol')
      const mol = readFileSync(molPath, 'utf8')
      expect(mol).toContain('V2000')
      expect(mol).toContain('M  END')

      const sdfPath = await exportAndCheck(
        'Structure-Data File…',
        'phenol.sdf',
        'Exported phenol.sdf'
      )
      expect(readFileSync(sdfPath, 'utf8')).toContain('$$$$')

      const smilesPath = await exportAndCheck('SMILES…', 'phenol.smiles', 'Exported phenol.smiles')
      expect(readFileSync(smilesPath, 'utf8').trim()).toBe('Oc1ccccc1')

      const inchiPath = await exportAndCheck('InChI…', 'phenol.inchi', 'Exported phenol.inchi')
      expect(readFileSync(inchiPath, 'utf8').trim()).toMatch(/^InChI=1S\/C6H6O\//)

      const cmlPath = await exportAndCheck(
        'Chemical Markup Language…',
        'phenol.cml',
        'Exported phenol.cml'
      )
      const cml = readFileSync(cmlPath, 'utf8')
      expect(cml).toContain('<molecule')
      expect(cml).toContain('<atom')

      const cdxmlPath = await exportAndCheck(
        'ChemDraw XML (beta)…',
        'phenol.cdxml',
        'Exported phenol.cdxml'
      )
      const cdxml = readFileSync(cdxmlPath, 'utf8')
      expect(cdxml).toContain('<?xml')
      expect(cdxml).toContain('<CDXML')

      const cdxPath = await exportAndCheck(
        'ChemDraw binary (beta)…',
        'phenol.cdx',
        'Exported phenol.cdx'
      )
      const cdx = readFileSync(cdxPath)
      expect(cdx.subarray(0, 8).toString('latin1')).toBe('VjCD0100')
      expect(cdx.length).toBeGreaterThan(100)

      // Exporting RXN without a reaction arrow produces an error toast and no file.
      const rxnPath = join(dirs.workDir, 'should-not-exist.rxn')
      await stubSaveDialog(app, rxnPath)
      await clickMenu(app, ['File', 'Export', 'MDL Reaction…'])
      await expect(win.locator('.toast')).toContainText('RXN export needs a reaction arrow')
      expect(existsSync(rxnPath)).toBe(false)
      await dismissToast(win)

      // Canceling an export dialog writes nothing and shows no toast.
      await stubSaveDialog(app, null)
      await clickMenu(app, ['File', 'Export', 'SVG Image…'])
      await win.waitForTimeout(600)
      await expect(win.locator('.toast')).toHaveCount(0)
      expect(statSync(svgPath).size).toBeGreaterThan(0)
    } finally {
      await killApp(app)
      dirs.cleanup()
    }
  })

  test('handles reactions: properties, RXN export and reopening the RXN file', async () => {
    const dirs = makeTempDirs()
    const app = await launchApp(dirs.userDataDir)
    try {
      const welcome = await firstWindow(app)
      const { win, frame } = await openNewDocument(app, welcome)
      await setMolecule(frame, 'CCO>>CC=O')
      await win.waitForTimeout(1100)
      const panel = win.locator('.properties-panel')
      await expect(panel).toContainText('[C2H6O]>[C2H4O]')
      await expect(panel).toContainText('[C2H4O]')

      const rxnPath = join(dirs.workDir, 'reaction.rxn')
      await exportViaMenu(app, 'MDL Reaction…', rxnPath)
      await expect(win.locator('.toast')).toContainText('Exported reaction.rxn')
      await dismissToast(win)
      const rxn = readFileSync(rxnPath, 'utf8')
      expect(rxn).toContain('$RXN')
      expect(rxn).toContain('V2000')

      // Open the exported RXN in a new window via the Open dialog.
      await stubOpenDialog(app, [rxnPath])
      const nextWindow = app.waitForEvent('window')
      await clickMenu(app, ['File', 'Open…'])
      const opened = await nextWindow
      await opened.waitForLoadState('domcontentloaded')
      await waitKetcher(opened)
      await expect(opened.locator('.doc-name')).toHaveText('reaction.rxn')
      await expect(opened.locator('.format-badge')).toHaveText('RXN')
      await expect(opened.locator('.properties-panel')).toContainText('[C2H6O]>[C2H4O]')
      await expect.poll(() => getWindowTitles(app)).toContain('reaction.rxn — Bondline')
    } finally {
      await killApp(app)
      dirs.cleanup()
    }
  })

  test('copies the structure image and SMILES to the clipboard, and prints via the system pipeline', async () => {
    const dirs = makeTempDirs()
    const app = await launchApp(dirs.userDataDir)
    try {
      const welcome = await firstWindow(app)
      const { win, frame } = await openNewDocument(app, welcome)
      await setMolecule(frame, 'c1ccccc1')
      await win.waitForTimeout(900)
      await expect(win.locator('.properties-panel')).toContainText('C6H6')

      await clickMenu(app, ['Edit', 'Copy Structure as Image'])
      await expect(win.locator('.toast')).toContainText('Structure image copied to clipboard')
      await expect
        .poll(async () =>
          app.evaluate(async ({ clipboard }) => {
            const items = await clipboard.read()
            return items.flatMap((item) => item.types)
          })
        )
        .toContain('image/png')
      await dismissToast(win)

      await clickMenu(app, ['Edit', 'Copy SMILES'])
      await expect(win.locator('.toast')).toContainText('SMILES copied to clipboard')
      await expect
        .poll(() => app.evaluate(async ({ clipboard }) => clipboard.readText()))
        .toBe('c1ccccc1')
      await dismissToast(win)

      // Panel Copy button also writes SMILES.
      await app.evaluate(async ({ clipboard }) => {
        await clipboard.writeText('')
      })
      await win.locator('.identifier-card .text-button').click()
      await expect(win.locator('.toast')).toContainText('SMILES copied to clipboard')
      await expect
        .poll(() => app.evaluate(async ({ clipboard }) => clipboard.readText()))
        .toBe('c1ccccc1')
      await dismissToast(win)

      // Stub the hidden print window's print call so no system dialog appears.
      await app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows()[0]
        if (!win) return
        const proto = Object.getPrototypeOf(win.webContents) as {
          print: (options: unknown, callback?: (success: boolean) => void) => void
        }
        ;(globalThis as Record<string, unknown>).__bondlinePrintCalls = []
        proto.print = function (options, callback) {
          const calls = (globalThis as Record<string, unknown>).__bondlinePrintCalls as unknown[]
          calls.push(options)
          if (callback) setTimeout(() => callback(true), 10)
        }
      })
      await clickMenu(app, ['File', 'Print…'])
      await expect
        .poll(
          () =>
            app.evaluate(
              () =>
                ((globalThis as Record<string, unknown>).__bondlinePrintCalls as unknown[] | undefined)
                  ?.length ?? 0
            ),
          { timeout: 15_000 }
        )
        .toBe(1)
      const printCalls = await app.evaluate(
        () =>
          (globalThis as Record<string, unknown>).__bondlinePrintCalls as Array<
            Record<string, unknown>
          >
      )
      expect(printCalls[0]).toMatchObject({ silent: false, printBackground: true, color: true })
      await expect(win.locator('.toast')).toHaveCount(0)
    } finally {
      await killApp(app)
      dirs.cleanup()
    }
  })
})
