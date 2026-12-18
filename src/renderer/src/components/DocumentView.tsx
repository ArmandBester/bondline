import { useCallback, useEffect, useRef, useState } from 'react'
import {
  FORMATS,
  stripExtension,
  type DocumentFormat,
  type TextEncoding
} from '@shared/formats'
import type { InitialDocument, MenuCommand } from '@shared/types'
import { BrandMark } from './BrandMark'
import { KetcherFrame, type KetcherFrameHandle } from './KetcherFrame'
import {
  EMPTY_PROPERTIES,
  PropertiesPanel,
  type StructureProperties
} from './PropertiesPanel'
import type { ChangeEvent, KetcherInstance } from '../ketcher/types'

interface DocumentViewProps {
  initial: InitialDocument
}

interface Toast {
  id: number
  kind: 'ok' | 'error'
  text: string
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  if (typeof error === 'string' && error) return error
  return 'Something went wrong.'
}

function exportBaseName(displayName: string): string {
  const base = stripExtension(displayName).trim()
  return base && base.toLowerCase() !== 'untitled' ? base : 'structure'
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

function cleanValue(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function cleanFormula(value: string | null | undefined): string | null {
  const cleaned = cleanValue(value)
  return cleaned ? cleaned.replace(/\s+/g, '') : null
}

function cleanMass(value: string | null | undefined): string | null {
  const cleaned = cleanValue(value)
  if (!cleaned) return null
  const numeric = Number(cleaned)
  return Number.isFinite(numeric) ? numeric.toFixed(4) : cleaned
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

function formatBadge(format: DocumentFormat): string {
  const info = FORMATS[format]
  const ext = info.extension.toUpperCase()
  return info.beta ? `${ext} · beta` : ext
}

function ketHasNodes(ket: string): boolean {
  try {
    const parsed = JSON.parse(ket) as { root?: { nodes?: unknown } }
    return Array.isArray(parsed.root?.nodes) && parsed.root.nodes.length > 0
  } catch {
    return true
  }
}

export function DocumentView({ initial }: DocumentViewProps) {
  const frameRef = useRef<KetcherFrameHandle>(null)
  const apiRef = useRef<KetcherInstance | null>(null)
  const loadingRef = useRef(false)
  const dirtyRef = useRef(false)
  const busyRef = useRef(false)
  const subscriptionRef = useRef<{ api: KetcherInstance; subscriber: unknown } | null>(null)
  const propertiesTimerRef = useRef<number | undefined>(undefined)
  const propertiesSeqRef = useRef(0)
  const conversionQueueRef = useRef<Promise<void>>(Promise.resolve())
  const autosaveTimerRef = useRef<number | undefined>(undefined)
  const zoomRef = useRef(1)
  const commandHandlerRef = useRef<(command: MenuCommand) => void>(() => undefined)
  const changeHandlerRef = useRef<(event: ChangeEvent) => void>(() => undefined)

  const [format, setFormat] = useState<DocumentFormat>(initial.format)
  const [displayName, setDisplayName] = useState(initial.displayName)
  const [dirty, setDirty] = useState(false)
  const displayNameRef = useRef(initial.displayName)
  const filePathRef = useRef<string | null>(initial.filePath)
  const formatRef = useRef<DocumentFormat>(initial.format)
  displayNameRef.current = displayName
  formatRef.current = format
  const [properties, setProperties] = useState<StructureProperties>(EMPTY_PROPERTIES)
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem('bondline.panel') !== 'closed')
  const [toast, setToast] = useState<Toast | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [showUnsaved, setShowUnsaved] = useState(false)

  useEffect(() => {
    localStorage.setItem('bondline.panel', panelOpen ? 'open' : 'closed')
  }, [panelOpen])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 3600)
    return () => window.clearTimeout(timer)
  }, [toast])

  const showToast = useCallback((kind: Toast['kind'], text: string): void => {
    setToast({ id: Date.now(), kind, text })
  }, [])

  const markDirty = useCallback((next: boolean): void => {
    dirtyRef.current = next
    setDirty(next)
    window.bondline.setDirty(next)
  }, [])

  /**
   * Ketcher's standalone Indigo bridge can hand back the previous response when two conversions are
   * issued back-to-back. Serialising calls through this queue with a short pause keeps exports and
   * the live properties panel reliable.
   */
  const enqueueConversion = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const run = conversionQueueRef.current.then(async () => {
      try {
        return await task()
      } finally {
        await pause(60)
      }
    })
    conversionQueueRef.current = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }, [])

  const refreshProperties = useCallback(
    (immediate = false): void => {
      window.clearTimeout(propertiesTimerRef.current)
      propertiesTimerRef.current = window.setTimeout(
        () => {
          const api = apiRef.current
          if (!api) return
          const sequence = ++propertiesSeqRef.current
          setProperties((current) => ({ ...current, loading: true }))
          void (async () => {
            try {
              const calc = await enqueueConversion(() => api.calculate()).catch(() => undefined)
              if (sequence !== propertiesSeqRef.current) return
              const smiles = cleanValue(
                await enqueueConversion(() => api.getSmiles()).catch(() => null)
              )
              if (sequence !== propertiesSeqRef.current) return
              const formula = cleanFormula(calc?.gross)
              const populated = Boolean(formula || smiles)
              const inchiKey = populated
                ? cleanValue(await enqueueConversion(() => api.getInChIKey()).catch(() => null))
                : null
              if (sequence !== propertiesSeqRef.current) return
              setProperties({
                formula,
                molecularWeight: populated ? cleanMass(calc?.['molecular-weight']) : null,
                monoisotopicMass: populated ? cleanMass(calc?.['monoisotopic-mass']) : null,
                mostAbundantMass: populated ? cleanMass(calc?.['most-abundant-mass']) : null,
                smiles,
                inchiKey,
                loading: false,
                error:
                  populated && !inchiKey
                    ? 'InChIKey is not available for mixtures or reactions.'
                    : null
              })
            } catch (error) {
              if (sequence !== propertiesSeqRef.current) return
              setProperties({ ...EMPTY_PROPERTIES, error: messageOf(error) })
            }
          })()
        },
        immediate ? 0 : 450
      )
    },
    [enqueueConversion]
  )

  const runAutosave = useCallback(async (): Promise<void> => {
    if (!dirtyRef.current) return
    const api = apiRef.current
    if (!api) return
    try {
      const content = await enqueueConversion(() => api.getKet())
      if (!dirtyRef.current || typeof content !== 'string' || content.trim().length === 0) return
      await window.bondline.autosave({
        content,
        displayName: displayNameRef.current,
        filePath: filePathRef.current,
        format: formatRef.current
      })
    } catch (error) {
      console.warn('Autosave skipped', error)
    }
  }, [enqueueConversion])

  const scheduleAutosave = useCallback((): void => {
    window.clearTimeout(autosaveTimerRef.current)
    autosaveTimerRef.current = window.setTimeout(() => {
      void runAutosave()
    }, 900)
  }, [runAutosave])

  const handleChange = useCallback(
    (event: ChangeEvent): void => {
      if (loadingRef.current) return
      if (event.operation === 'Load canvas') return
      markDirty(true)
      refreshProperties()
      scheduleAutosave()
    },
    [markDirty, refreshProperties, scheduleAutosave]
  )
  changeHandlerRef.current = handleChange

  const requireApi = (): KetcherInstance => {
    const api = apiRef.current
    if (!api) throw new Error('The chemistry editor is not ready yet.')
    return api
  }

  const serialize = async (
    targetFormat: DocumentFormat
  ): Promise<{ data: string; encoding: TextEncoding }> => {
    const api = requireApi()
    const convert = <T,>(task: () => Promise<T>): Promise<T> => enqueueConversion(task)
    const convertWithVersionFallback = (primary: () => Promise<string>, fallback: () => Promise<string>): Promise<string> =>
      convert(async () => {
        try {
          return await primary()
        } catch (error) {
          return await fallback().catch(() => {
            throw error
          })
        }
      })
    let data: string
    switch (targetFormat) {
      case 'ket':
        data = await convert(() => api.getKet())
        break
      case 'mol':
        data = await convertWithVersionFallback(
          () => api.getMolfile('v2000'),
          () => api.getMolfile('v3000')
        )
        break
      case 'sdf':
        data = await convertWithVersionFallback(
          () => api.getSdf('v2000'),
          () => api.getSdf('v3000')
        )
        break
      case 'rxn':
        if (api.containsReaction && !api.containsReaction()) {
          throw new Error('RXN export needs a reaction arrow on the canvas.')
        }
        data = await convertWithVersionFallback(
          () => api.getRxn('v2000'),
          () => api.getRxn('v3000')
        )
        break
      case 'smiles':
        data = await convert(() => api.getSmiles())
        break
      case 'inchi':
        data = await convert(() => api.getInchi())
        break
      case 'cml':
        data = await convert(() => api.getCml())
        break
      case 'cdxml':
        data = await convert(() => api.getCDXml())
        break
      case 'cdx':
        data = (await convert(() => api.getCDX())).replace(/^data:[^,]*,/, '')
        break
      default: {
        const exhaustive: never = targetFormat
        throw new Error(`Unsupported format: ${String(exhaustive)}`)
      }
    }
    if (typeof data !== 'string' || data.trim().length === 0) {
      throw new Error('The canvas is empty — nothing to save or export.')
    }
    return { data, encoding: FORMATS[targetFormat].encoding }
  }

  const generateImageBlob = async (outputFormat: 'svg' | 'png'): Promise<Blob> => {
    const api = requireApi()
    return enqueueConversion(async () => {
      const ket = await api.getKet()
      return api.generateImage(ket, {
        outputFormat,
        backgroundColor: '255, 255, 255',
        bondThickness: 2
      })
    })
  }

  const generateSvg = async (): Promise<string> => {
    const blob = await generateImageBlob('svg')
    const svg = await blob.text()
    if (!svg.trim()) throw new Error('The canvas is empty — nothing to export.')
    return svg
  }

  const handleReady = useCallback(
    (api: KetcherInstance): void => {
      apiRef.current = api
      loadingRef.current = initial.content !== null
      try {
        const subscriber = api.editor.subscribe('change', (event) => changeHandlerRef.current(event))
        subscriptionRef.current = { api, subscriber }
      } catch (error) {
        console.error('Could not subscribe to editor changes', error)
      }

      if (initial.content === null) {
        markDirty(false)
        refreshProperties(true)
        return
      }

      void (async () => {
        try {
          const source = initial.content ?? ''
          await api.setMolecule(source)
          if (source.trim().length > 0) {
            const ket = await enqueueConversion(() => api.getKet())
            if (!ketHasNodes(ket)) {
              throw new Error('No chemical structure was found in this file.')
            }
          }
          loadingRef.current = false
          const recovered = initial.recovered === true
          markDirty(recovered)
          if (recovered) {
            showToast('ok', 'Recovered unsaved draft')
            scheduleAutosave()
          }
          refreshProperties(true)
        } catch (error) {
          loadingRef.current = false
          const message = messageOf(error)
          window.bondline.reportLoadFailure(message)
          setFormat('ket')
          setDisplayName('Untitled')
          filePathRef.current = null
          formatRef.current = 'ket'
          displayNameRef.current = 'Untitled'
          markDirty(true)
          setLoadError(message)
        }
      })()
    },
    [enqueueConversion, initial.content, initial.recovered, markDirty, refreshProperties, scheduleAutosave, showToast]
  )

  const handleSave = async (saveAs: boolean): Promise<boolean> => {
    if (busyRef.current) return false
    busyRef.current = true
    try {
      const { data } = await serialize(format)
      const result = await window.bondline.saveDocument({ data, format, saveAs })
      if (result.canceled || !result.filePath) return false
      const nextFormat = result.format ?? format
      const nextName = result.displayName ?? displayName
      window.clearTimeout(autosaveTimerRef.current)
      setFormat(nextFormat)
      setDisplayName(nextName)
      filePathRef.current = result.filePath
      formatRef.current = nextFormat
      displayNameRef.current = nextName
      markDirty(false)
      showToast('ok', `Saved ${nextName}`)
      return true
    } catch (error) {
      showToast('error', messageOf(error))
      return false
    } finally {
      busyRef.current = false
    }
  }

  const handleExportChemical = async (targetFormat: DocumentFormat): Promise<void> => {
    try {
      const { data, encoding } = await serialize(targetFormat)
      const result = await window.bondline.exportDocument({
        data,
        format: targetFormat,
        encoding,
        suggestedBaseName: exportBaseName(displayName)
      })
      if (!result.canceled && result.filePath) {
        showToast('ok', `Exported ${result.filePath.split(/[\\/]/).pop() ?? 'file'}`)
      }
    } catch (error) {
      showToast('error', messageOf(error))
    }
  }

  const handleExportImage = async (imageFormat: 'svg' | 'png'): Promise<void> => {
    try {
      const blob = await generateImageBlob(imageFormat)
      if (imageFormat === 'svg') {
        const svg = await blob.text()
        if (!svg.trim()) throw new Error('The canvas is empty — nothing to export.')
        const result = await window.bondline.exportImage({
          format: 'svg',
          data: svg,
          encoding: 'utf8',
          suggestedBaseName: exportBaseName(displayName)
        })
        if (!result.canceled) showToast('ok', 'SVG image exported')
      } else {
        const base64 = await blobToBase64(blob)
        const result = await window.bondline.exportImage({
          format: 'png',
          data: base64,
          encoding: 'base64',
          suggestedBaseName: exportBaseName(displayName)
        })
        if (!result.canceled) showToast('ok', 'PNG image exported')
      }
    } catch (error) {
      showToast('error', messageOf(error))
    }
  }

  const handleExportPdf = async (): Promise<void> => {
    try {
      const svg = await generateSvg()
      const result = await window.bondline.exportPdf({
        svg,
        suggestedBaseName: exportBaseName(displayName)
      })
      if (!result.canceled) showToast('ok', 'PDF exported')
    } catch (error) {
      showToast('error', messageOf(error))
    }
  }

  const handlePrint = async (): Promise<void> => {
    try {
      const svg = await generateSvg()
      const result = await window.bondline.print({ svg })
      if (!result.ok && result.error && !/cancel/i.test(result.error)) {
        showToast('error', result.error)
      }
    } catch (error) {
      showToast('error', messageOf(error))
    }
  }

  const handleCopyImage = async (): Promise<void> => {
    try {
      const blob = await generateImageBlob('png')
      const dataUrl = `data:image/png;base64,${await blobToBase64(blob)}`
      const copied = await window.bondline.copyImage(dataUrl)
      if (!copied) throw new Error('Could not copy the structure image.')
      showToast('ok', 'Structure image copied to clipboard')
    } catch (error) {
      showToast('error', messageOf(error))
    }
  }

  const handleCopySmiles = async (): Promise<void> => {
    try {
      const smiles = cleanValue(await requireApi().getSmiles())
      if (!smiles) throw new Error('The canvas is empty — nothing to copy.')
      await window.bondline.copyText(smiles)
      showToast('ok', 'SMILES copied to clipboard')
    } catch (error) {
      showToast('error', messageOf(error))
    }
  }

  const applyZoom = (next: number): void => {
    const clamped = Math.min(4, Math.max(0.2, next))
    zoomRef.current = clamped
    const frame = frameRef.current
    if (frame) frame.setZoom(clamped)
    else apiRef.current?.setZoom(clamped)
  }

  const runHistory = (action: 'undo' | 'redo'): void => {
    const api = apiRef.current
    if (!api) return
    const editor = api.editor as unknown as Record<string, unknown>
    const candidate = editor[action]
    if (typeof candidate === 'function') {
      try {
        candidate.call(editor)
        return
      } catch {
        // Fall through to the keyboard shortcut.
      }
    }
    frameRef.current?.dispatchHistory(action)
  }

  const handleMenuCommand = (command: MenuCommand): void => {
    if (command === 'save') {
      void handleSave(false)
    } else if (command === 'save-as') {
      void handleSave(true)
    } else if (command === 'export-svg') {
      void handleExportImage('svg')
    } else if (command === 'export-png') {
      void handleExportImage('png')
    } else if (command === 'export-pdf') {
      void handleExportPdf()
    } else if (command === 'print') {
      void handlePrint()
    } else if (command === 'copy-image') {
      void handleCopyImage()
    } else if (command === 'copy-smiles') {
      void handleCopySmiles()
    } else if (command === 'undo') {
      runHistory('undo')
    } else if (command === 'redo') {
      runHistory('redo')
    } else if (command === 'zoom-in') {
      applyZoom(zoomRef.current * 1.2)
    } else if (command === 'zoom-out') {
      applyZoom(zoomRef.current / 1.2)
    } else if (command === 'reset-zoom') {
      applyZoom(1)
    } else if (command === 'toggle-properties') {
      setPanelOpen((open) => !open)
    } else if (command.startsWith('export-')) {
      const target = command.slice('export-'.length) as DocumentFormat
      if (FORMATS[target]) void handleExportChemical(target)
    }
  }
  commandHandlerRef.current = handleMenuCommand

  useEffect(() => {
    const offMenu = window.bondline.onMenuCommand((command) => commandHandlerRef.current(command))
    const offClose = window.bondline.onCloseRequest(() => setShowUnsaved(true))
    return () => {
      offMenu()
      offClose()
    }
  }, [])

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (dirtyRef.current) void runAutosave()
    }, 20_000)
    return () => {
      window.clearInterval(interval)
      window.clearTimeout(autosaveTimerRef.current)
      window.clearTimeout(propertiesTimerRef.current)
      const subscription = subscriptionRef.current
      if (subscription) {
        try {
          subscription.api.editor.unsubscribe('change', subscription.subscriber)
        } catch {
          // The frame may already be gone.
        }
        subscriptionRef.current = null
      }
    }
  }, [])

  const cancelClose = (): void => {
    setShowUnsaved(false)
    window.bondline.cancelClose()
  }

  const discardAndClose = (): void => {
    setShowUnsaved(false)
    window.bondline.confirmClose()
  }

  const saveAndClose = async (): Promise<void> => {
    const saved = await handleSave(false)
    setShowUnsaved(false)
    if (saved) window.bondline.confirmClose()
    else window.bondline.cancelClose()
  }

  return (
    <div className="document-view">
      <header className="doc-topbar">
        <div className="doc-brand">
          <BrandMark size={23} />
          <span>Bondline</span>
        </div>
        <div className="doc-title" title={displayName}>
          <span className="doc-name">{displayName}</span>
          {dirty && <span className="dirty-dot" title="Unsaved changes" aria-label="Unsaved changes" />}
          <span className="format-badge">{formatBadge(format)}</span>
        </div>
        <div className="doc-actions">
          <button
            type="button"
            className="button ghost small"
            onClick={() => void handleSave(false)}
            title="Save (Ctrl/⌘+S)"
          >
            <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true">
              <path
                d="M4.2 3.5h9.3l2.3 2.3v10.7H4.2V3.5Z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              <path d="M6.8 3.5v4.2h6V3.5M6.8 16.5v-5h6.4v5" fill="none" stroke="currentColor" strokeWidth="1.4" />
            </svg>
            Save
          </button>
          <button
            type="button"
            className={`button ghost small ${panelOpen ? 'active' : ''}`}
            onClick={() => setPanelOpen((open) => !open)}
            aria-pressed={panelOpen}
            title="Toggle properties panel (Ctrl/⌘+Alt+P)"
          >
            <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true">
              <rect x="3.2" y="3.8" width="13.6" height="12.4" rx="1.8" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <path d="M12.2 3.8v12.4" stroke="currentColor" strokeWidth="1.5" />
            </svg>
            Properties
          </button>
        </div>
      </header>

      <div className="doc-body">
        <KetcherFrame ref={frameRef} onReady={handleReady} />
        {panelOpen && (
          <PropertiesPanel
            properties={properties}
            onCopySmiles={() => void handleCopySmiles()}
            onClose={() => setPanelOpen(false)}
          />
        )}
      </div>

      {toast && (
        <div className={`toast toast-${toast.kind}`} role="status" aria-live="polite">
          <span className="toast-mark" aria-hidden="true">
            {toast.kind === 'ok' ? '✓' : '!'}
          </span>
          <span>{toast.text}</span>
          <button type="button" className="toast-close" onClick={() => setToast(null)} aria-label="Dismiss notification">
            ×
          </button>
        </div>
      )}

      {showUnsaved && (
        <div className="modal-backdrop">
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="unsaved-title">
            <span className="eyebrow">Unsaved changes</span>
            <h2 id="unsaved-title">Save changes to “{displayName}”?</h2>
            <p>Your edits will be lost if you close this window without saving.</p>
            <div className="modal-actions">
              <button type="button" className="button ghost" onClick={cancelClose}>
                Cancel
              </button>
              <button type="button" className="button danger-ghost" onClick={discardAndClose}>
                Don&apos;t save
              </button>
              <button type="button" className="button primary" onClick={() => void saveAndClose()} autoFocus>
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {loadError && (
        <div className="modal-backdrop">
          <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="load-error-title">
            <span className="eyebrow">Import problem</span>
            <h2 id="load-error-title">This file could not be opened</h2>
            <p>
              Ketcher could not read the file. You can continue with a new, unsaved document or close the
              window and try another file.
            </p>
            <pre className="error-detail">{loadError}</pre>
            <div className="modal-actions">
              <button type="button" className="button primary" onClick={() => setLoadError(null)} autoFocus>
                Continue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
