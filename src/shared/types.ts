import type { DocumentFormat, TextEncoding } from './formats'

export type MenuCommand =
  | 'save'
  | 'save-as'
  | `export-${import('./formats').DocumentFormat}`
  | 'export-svg'
  | 'export-png'
  | 'export-pdf'
  | 'print'
  | 'copy-image'
  | 'copy-smiles'
  | 'undo'
  | 'redo'
  | 'zoom-in'
  | 'zoom-out'
  | 'reset-zoom'
  | 'toggle-properties'

export interface RecentFile {
  path: string
  name: string
  openedAt: number
}

export interface InitialDocument {
  filePath: string | null
  format: DocumentFormat
  /** File contents. Null for a new, empty document. */
  content: string | null
  displayName: string
  /** True when the document was restored from an autosaved draft and is still unsaved. */
  recovered?: boolean
}

export type InitialState =
  | { mode: 'welcome' }
  | { mode: 'document'; document: InitialDocument }

export interface SaveRequest {
  data: string
  format: DocumentFormat
  saveAs: boolean
}

export interface SaveResult {
  canceled: boolean
  filePath?: string
  displayName?: string
  format?: DocumentFormat
}

export interface ExportRequest {
  data: string
  format: DocumentFormat
  encoding: TextEncoding
  suggestedBaseName: string
}

export interface ImageExportRequest {
  format: 'svg' | 'png'
  data: string
  encoding: TextEncoding
  suggestedBaseName: string
}

export interface PdfExportRequest {
  svg: string
  suggestedBaseName: string
}

export interface PrintRequest {
  svg: string
}

export interface FileResult {
  canceled: boolean
  filePath?: string
}

export interface OpenPathResult {
  ok: boolean
  error?: string
}

export interface AutosaveRequest {
  content: string
  displayName: string
  filePath: string | null
  format: DocumentFormat
}

export interface RecoverySummary {
  id: string
  name: string
  filePath: string | null
  savedAt: number
}

export interface BondlineApi {
  platform: string
  getInitialState(): Promise<InitialState>
  getRecentFiles(): Promise<RecentFile[]>
  newDocument(): Promise<void>
  openFile(): Promise<OpenPathResult>
  openPath(filePath: string): Promise<OpenPathResult>
  clearRecentFiles(): Promise<void>
  saveDocument(request: SaveRequest): Promise<SaveResult>
  exportDocument(request: ExportRequest): Promise<FileResult>
  exportImage(request: ImageExportRequest): Promise<FileResult>
  exportPdf(request: PdfExportRequest): Promise<FileResult>
  print(request: PrintRequest): Promise<{ ok: boolean; error?: string }>
  autosave(request: AutosaveRequest): Promise<void>
  listRecovery(): Promise<RecoverySummary[]>
  restoreRecovery(id: string): Promise<OpenPathResult>
  discardRecovery(id: string): Promise<void>
  copyImage(dataUrl: string): Promise<boolean>
  copyText(text: string): Promise<void>
  setDirty(dirty: boolean): void
  reportLoadFailure(message: string): void
  confirmClose(): void
  cancelClose(): void
  openExternal(url: string): Promise<void>
  onMenuCommand(listener: (command: MenuCommand) => void): () => void
  onCloseRequest(listener: () => void): () => void
}
