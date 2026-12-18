import { contextBridge, ipcRenderer } from 'electron'
import type {
  AutosaveRequest,
  BondlineApi,
  ExportRequest,
  ImageExportRequest,
  MenuCommand,
  PdfExportRequest,
  PrintRequest,
  SaveRequest
} from '../shared/types'

const api: BondlineApi = {
  platform: process.platform,
  getInitialState: () => ipcRenderer.invoke('app:get-initial-state'),
  getRecentFiles: () => ipcRenderer.invoke('recent:list'),
  newDocument: () => ipcRenderer.invoke('app:new-document'),
  openFile: () => ipcRenderer.invoke('file:open'),
  openPath: (filePath: string) => ipcRenderer.invoke('file:open-path', filePath),
  clearRecentFiles: () => ipcRenderer.invoke('recent:clear'),
  saveDocument: (request: SaveRequest) => ipcRenderer.invoke('file:save', request),
  exportDocument: (request: ExportRequest) => ipcRenderer.invoke('file:export', request),
  exportImage: (request: ImageExportRequest) => ipcRenderer.invoke('file:export-image', request),
  exportPdf: (request: PdfExportRequest) => ipcRenderer.invoke('file:export-pdf', request),
  print: (request: PrintRequest) => ipcRenderer.invoke('file:print', request),
  autosave: (request: AutosaveRequest) => ipcRenderer.invoke('recovery:autosave', request),
  listRecovery: () => ipcRenderer.invoke('recovery:list'),
  restoreRecovery: (id: string) => ipcRenderer.invoke('recovery:restore', id),
  discardRecovery: (id: string) => ipcRenderer.invoke('recovery:discard', id),
  copyImage: (dataUrl: string) => ipcRenderer.invoke('clipboard:write-image', dataUrl),
  copyText: (text: string) => ipcRenderer.invoke('clipboard:write-text', text),
  setDirty: (dirty: boolean) => ipcRenderer.send('document:set-dirty', dirty),
  reportLoadFailure: (message: string) => ipcRenderer.send('document:report-load-failure', message),
  confirmClose: () => ipcRenderer.send('document:confirm-close'),
  cancelClose: () => ipcRenderer.send('document:cancel-close'),
  openExternal: (url: string) => ipcRenderer.invoke('app:open-external', url),
  onMenuCommand: (listener: (command: MenuCommand) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, command: MenuCommand): void => listener(command)
    ipcRenderer.on('menu:command', wrapped)
    return () => ipcRenderer.removeListener('menu:command', wrapped)
  },
  onCloseRequest: (listener: () => void) => {
    const wrapped = (): void => listener()
    ipcRenderer.on('app:close-request', wrapped)
    return () => ipcRenderer.removeListener('app:close-request', wrapped)
  }
}

contextBridge.exposeInMainWorld('bondline', api)
