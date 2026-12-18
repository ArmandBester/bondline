import { randomUUID } from 'node:crypto'
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { app, BrowserWindow, dialog } from 'electron'
import {
  FORMATS,
  basename as pathBasename,
  ensureExtension,
  formatFilter,
  formatFromPath,
  openDialogFilters,
  type DocumentFormat,
  type TextEncoding
} from '../shared/formats'
import type {
  ExportRequest,
  FileResult,
  ImageExportRequest,
  InitialDocument,
  PdfExportRequest,
  PrintRequest,
  SaveRequest,
  SaveResult
} from '../shared/types'

const MAX_FILE_BYTES = 100 * 1024 * 1024

export function decodePayload(data: string, encoding: TextEncoding): Buffer | string {
  if (encoding === 'base64') return Buffer.from(data, 'base64')
  return data
}

function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim()
  return cleaned.length > 0 ? cleaned : 'Untitled'
}

async function writeFileAtomic(target: string, data: Buffer | string): Promise<void> {
  const temp = join(dirname(target), `.${basename(target)}.${randomUUID()}.tmp`)
  try {
    await writeFile(temp, data)
    await rename(temp, target)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined)
    // Some filesystems do not support rename-over-existing; fall back to a direct write.
    if ((error as NodeJS.ErrnoException).code === 'EEXIST' || (error as NodeJS.ErrnoException).code === 'EPERM') {
      await writeFile(target, data)
      return
    }
    throw error
  }
}

export async function readChemicalFile(filePath: string): Promise<InitialDocument> {
  const info = await stat(filePath)
  if (!info.isFile()) throw new Error('The selected path is not a file.')
  if (info.size > MAX_FILE_BYTES) throw new Error('The file is too large to open (limit: 100 MB).')

  const format = formatFromPath(filePath)
  if (!format) throw new Error('Unsupported file type.')

  const raw = await readFile(filePath)
  let content: string
  if (FORMATS[format].encoding === 'base64') {
    content = raw.toString('base64')
  } else {
    content = raw.toString('utf8').replace(/^\uFEFF/, '')
  }

  return {
    filePath,
    format,
    content,
    displayName: pathBasename(filePath)
  }
}

export async function pickOpenFiles(win: BrowserWindow | null): Promise<string[]> {
  const options: Electron.OpenDialogOptions = {
    title: 'Open chemical document',
    properties: ['openFile', 'multiSelections'],
    filters: openDialogFilters()
  }
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  return result.canceled ? [] : result.filePaths
}

function defaultSavePath(displayName: string, format: DocumentFormat, existingPath?: string | null): string {
  if (existingPath) return existingPath
  const base = sanitizeFileName(displayName.replace(/\.[^.]+$/, '') || 'Untitled')
  return join(app.getPath('documents'), `${base}.${FORMATS[format].extension}`)
}

export async function saveDocumentFile(
  win: BrowserWindow,
  state: { filePath: string | null; format: DocumentFormat; displayName: string },
  request: SaveRequest
): Promise<SaveResult> {
  const info = FORMATS[request.format]
  if (!info) throw new Error('Unknown save format.')

  let target = state.filePath
  if (request.saveAs || !target) {
    const result = await dialog.showSaveDialog(win, {
      title: request.saveAs ? 'Save document as' : 'Save document',
      defaultPath: defaultSavePath(state.displayName, request.format, target),
      filters: [formatFilter(request.format)],
      properties: ['createDirectory', 'showOverwriteConfirmation']
    })
    if (result.canceled || !result.filePath) return { canceled: true }
    target = ensureExtension(result.filePath, request.format)
  }

  await writeFileAtomic(target, decodePayload(request.data, info.encoding))
  return {
    canceled: false,
    filePath: target,
    displayName: pathBasename(target),
    format: request.format
  }
}

export async function exportDocumentFile(
  win: BrowserWindow,
  request: ExportRequest
): Promise<FileResult> {
  const info = FORMATS[request.format]
  if (!info) throw new Error('Unknown export format.')

  const suggested = sanitizeFileName(request.suggestedBaseName)
  const result = await dialog.showSaveDialog(win, {
    title: `Export as ${info.label}`,
    defaultPath: join(app.getPath('documents'), `${suggested}.${info.extension}`),
    filters: [formatFilter(request.format)],
    properties: ['createDirectory', 'showOverwriteConfirmation']
  })
  if (result.canceled || !result.filePath) return { canceled: true }
  const target = ensureExtension(result.filePath, request.format)
  await writeFileAtomic(target, decodePayload(request.data, request.encoding))
  return { canceled: false, filePath: target }
}

export async function exportImageFile(
  win: BrowserWindow,
  request: ImageExportRequest
): Promise<FileResult> {
  const extension = request.format
  const result = await dialog.showSaveDialog(win, {
    title: `Export ${request.format.toUpperCase()} image`,
    defaultPath: join(app.getPath('documents'), `${sanitizeFileName(request.suggestedBaseName)}.${extension}`),
    filters: [{ name: `${request.format.toUpperCase()} image (*.${extension})`, extensions: [extension] }],
    properties: ['createDirectory', 'showOverwriteConfirmation']
  })
  if (result.canceled || !result.filePath) return { canceled: true }
  const target = result.filePath.toLowerCase().endsWith(`.${extension}`)
    ? result.filePath
    : `${result.filePath}.${extension}`
  const payload = decodePayload(request.data, request.encoding)
  await writeFileAtomic(target, payload)
  return { canceled: false, filePath: target }
}

function sanitizeSvg(svg: string): string {
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
}

function buildPrintHtml(svg: string): string {
  const safeSvg = sanitizeSvg(svg)
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;">
<title>Bondline print</title>
<style>
  @page { size: A4; margin: 16mm; }
  html, body { margin: 0; padding: 0; background: #ffffff; }
  body { width: 100%; height: 100%; }
  .sheet { box-sizing: border-box; width: 100%; height: 100vh; display: flex; align-items: center; justify-content: center; overflow: hidden; }
  .sheet svg { max-width: 100%; max-height: 100%; height: auto; width: auto; }
  @media print { .sheet { height: 100vh; } }
</style>
</head>
<body><div class="sheet">${safeSvg}</div></body>
</html>`
}

async function withPrintWindow<T>(html: string, task: (win: BrowserWindow) => Promise<T>): Promise<T> {
  const htmlPath = join(app.getPath('temp'), `bondline-print-${randomUUID()}.html`)
  await writeFile(htmlPath, html, 'utf8')
  const win = new BrowserWindow({
    show: false,
    width: 900,
    height: 1200,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false
    }
  })
  try {
    await win.loadFile(htmlPath)
    return await task(win)
  } finally {
    if (!win.isDestroyed()) win.destroy()
    await rm(htmlPath, { force: true }).catch(() => undefined)
  }
}

export async function exportPdfFile(win: BrowserWindow, request: PdfExportRequest): Promise<FileResult> {
  const result = await dialog.showSaveDialog(win, {
    title: 'Export PDF',
    defaultPath: join(app.getPath('documents'), `${sanitizeFileName(request.suggestedBaseName)}.pdf`),
    filters: [{ name: 'PDF document (*.pdf)', extensions: ['pdf'] }],
    properties: ['createDirectory', 'showOverwriteConfirmation']
  })
  if (result.canceled || !result.filePath) return { canceled: true }
  const target = result.filePath.toLowerCase().endsWith('.pdf') ? result.filePath : `${result.filePath}.pdf`

  const pdf = await withPrintWindow(buildPrintHtml(request.svg), (printWin) =>
    printWin.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      pageSize: 'A4'
    })
  )
  await writeFileAtomic(target, pdf)
  return { canceled: false, filePath: target }
}

export async function printSvg(request: PrintRequest): Promise<{ ok: boolean; error?: string }> {
  return withPrintWindow(buildPrintHtml(request.svg), (printWin) => {
    return new Promise((resolve) => {
      printWin.webContents.print(
        { silent: false, printBackground: true, color: true },
        (success, failureReason) => {
          if (success) resolve({ ok: true })
          else resolve({ ok: false, error: failureReason || 'Printing was canceled.' })
        }
      )
    })
  })
}

export function exportFileName(filePath: string | null | undefined, fallback: string): string {
  return filePath ? pathBasename(filePath) : fallback
}

export function formatLabel(format: DocumentFormat): string {
  return FORMATS[format].label
}
