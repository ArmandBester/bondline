import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties
} from 'react'
import type { KetcherInstance } from '../ketcher/types'

export interface KetcherFrameHandle {
  getApi(): KetcherInstance | null
  focus(): void
  dispatchHistory(action: 'undo' | 'redo'): void
  setZoom(value: number): void
}

interface KetcherFrameProps {
  onReady: (api: KetcherInstance) => void
}

const FRAME_OVERRIDE_CSS = `
  /* Bondline owns file handling and window chrome, so hide Ketcher's duplicate controls. */
  [data-testid="open-file-button"],
  [data-testid="save-file-button"],
  [data-testid="help-button"],
  [data-testid="about-button"],
  [data-testid="fullscreen-mode-button"],
  [data-testid="polymer-toggler"] {
    display: none !important;
  }
  html, body, #root {
    background: #ffffff !important;
  }
`

function isKetcherApi(value: unknown): value is KetcherInstance {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as KetcherInstance).getKet === 'function' &&
    typeof (value as KetcherInstance).setMolecule === 'function'
  )
}

function waitForKetcher(iframe: HTMLIFrameElement, timeoutMs: number): Promise<KetcherInstance> {
  return new Promise((resolve, reject) => {
    let settled = false
    let poll: number | undefined
    let timeout: number | undefined

    const cleanup = (): void => {
      window.removeEventListener('message', onMessage)
      if (poll !== undefined) window.clearInterval(poll)
      if (timeout !== undefined) window.clearTimeout(timeout)
    }

    const succeed = (api: KetcherInstance): void => {
      if (settled) return
      settled = true
      cleanup()
      resolve(api)
    }

    const fail = (message: string): void => {
      if (settled) return
      settled = true
      cleanup()
      reject(new Error(message))
    }

    const check = (): boolean => {
      try {
        const api = (iframe.contentWindow as unknown as { ketcher?: unknown } | null)?.ketcher
        if (isKetcherApi(api)) {
          succeed(api)
          return true
        }
      } catch {
        // The frame may not be same-origin yet; keep waiting.
      }
      return false
    }

    function onMessage(event: MessageEvent): void {
      if (event.source !== iframe.contentWindow) return
      if (event.data && typeof event.data === 'object' && event.data.eventType === 'init') {
        if (!check()) window.setTimeout(check, 50)
      }
    }

    window.addEventListener('message', onMessage)
    iframe.addEventListener('load', check, { once: true })
    poll = window.setInterval(check, 250)
    timeout = window.setTimeout(
      () => fail('The chemistry editor did not finish loading. Try reloading the window.'),
      timeoutMs
    )
    check()
  })
}

interface FiberNode {
  memoizedProps?: Record<string, unknown>
  child?: FiberNode | null
  sibling?: FiberNode | null
}

interface KetcherStore {
  getState: () => Record<string, unknown> | undefined
  dispatch: (action: unknown) => void
}

/**
 * Ketcher's public setZoom() only moves the canvas; the toolbar reads the zoom
 * from the micromolecules redux store. Dispatch Ketcher's own ACTION thunk so
 * both stay in sync, falling back to the public API if internals change.
 */
function dispatchZoomInFrame(frameWindow: Window, value: number): boolean {
  const root = frameWindow.document.querySelector('.Ketcher-root')
  if (!root) return false
  const containerKey = Object.keys(root).find((name) => name.startsWith('__reactContainer$'))
  const fiberKey = Object.keys(root).find((name) => name.startsWith('__reactFiber$'))
  const start = (containerKey
    ? (root as unknown as Record<string, unknown>)[containerKey]
    : undefined) ?? (fiberKey ? (root as unknown as Record<string, unknown>)[fiberKey] : undefined)
  if (!start) return false

  const stack: FiberNode[] = [start as FiberNode]
  const seen = new Set<FiberNode>()
  while (stack.length > 0) {
    const node = stack.pop()
    if (!node || seen.has(node)) continue
    seen.add(node)
    const store = node.memoizedProps?.store as KetcherStore | undefined
    if (
      store &&
      typeof store.getState === 'function' &&
      typeof store.dispatch === 'function' &&
      store.getState()?.actionState
    ) {
      store.dispatch({
        type: 'ACTION',
        action: (editor: { zoom: (next: number) => void }) => editor.zoom(value)
      })
      return true
    }
    if (node.child) stack.push(node.child)
    if (node.sibling) stack.push(node.sibling)
  }
  return false
}

function injectFrameStyles(iframe: HTMLIFrameElement): void {
  try {
    const doc = iframe.contentDocument
    if (!doc) return
    if (doc.getElementById('bondline-frame-overrides')) return
    const style = doc.createElement('style')
    style.id = 'bondline-frame-overrides'
    style.textContent = FRAME_OVERRIDE_CSS
    doc.head.appendChild(style)
  } catch {
    // Styling overrides are cosmetic; ignore cross-origin errors.
  }
}

export const KetcherFrame = forwardRef<KetcherFrameHandle, KetcherFrameProps>(function KetcherFrame(
  { onReady },
  ref
) {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const apiRef = useRef<KetcherInstance | null>(null)
  const onReadyRef = useRef(onReady)
  onReadyRef.current = onReady

  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)

  useImperativeHandle(ref, () => ({
    getApi: () => apiRef.current,
    focus: () => {
      try {
        iframeRef.current?.contentWindow?.focus()
      } catch {
        // Ignore focus failures.
      }
    },
    dispatchHistory: (action: 'undo' | 'redo') => {
      try {
        const frameWindow = iframeRef.current?.contentWindow
        if (!frameWindow) return
        frameWindow.focus()
        const isMac = window.bondline.platform === 'darwin'
        frameWindow.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'z',
            code: 'KeyZ',
            keyCode: 90,
            which: 90,
            ctrlKey: !isMac,
            metaKey: isMac,
            shiftKey: action === 'redo',
            bubbles: true,
            cancelable: true
          } as KeyboardEventInit)
        )
      } catch {
        // Ignore dispatch failures.
      }
    },
    setZoom: (value: number) => {
      let applied = false
      try {
        const frameWindow = iframeRef.current?.contentWindow
        if (frameWindow) applied = dispatchZoomInFrame(frameWindow, value)
      } catch {
        applied = false
      }
      if (!applied) {
        try {
          apiRef.current?.setZoom(value)
        } catch {
          // Ignore zoom failures.
        }
      }
    }
  }))

  useEffect(() => {
    let cancelled = false
    const iframe = iframeRef.current
    apiRef.current = null
    if (!iframe) return

    setStatus('loading')
    setError(null)

    waitForKetcher(iframe, 45_000)
      .then((api) => {
        if (cancelled) return
        apiRef.current = api
        injectFrameStyles(iframe)
        setStatus('ready')
        onReadyRef.current(api)
      })
      .catch((reason: unknown) => {
        if (cancelled) return
        setStatus('error')
        setError(reason instanceof Error ? reason.message : 'The chemistry editor could not be loaded.')
      })

    return () => {
      cancelled = true
    }
  }, [attempt])

  const retry = (): void => {
    setAttempt((value) => value + 1)
  }

  const frameStyle: CSSProperties = { visibility: status === 'ready' ? 'visible' : 'hidden' }

  return (
    <div className="ketcher-host">
      <iframe
        key={attempt}
        ref={iframeRef}
        className="ketcher-iframe"
        style={frameStyle}
        src="./ketcher/index.html"
        title="Bondline chemical structure editor"
        allow="clipboard-read; clipboard-write"
      />
      {status === 'loading' && (
        <div className="ketcher-overlay" role="status" aria-live="polite">
          <div className="spinner" aria-hidden="true" />
          <div>
            <strong>Starting the chemistry engine</strong>
            <p>Loading Ketcher and Indigo…</p>
          </div>
        </div>
      )}
      {status === 'error' && (
        <div className="ketcher-overlay ketcher-overlay-error" role="alert">
          <div className="error-mark" aria-hidden="true">!</div>
          <div>
            <strong>Editor unavailable</strong>
            <p>{error}</p>
            <button type="button" className="button secondary" onClick={retry}>
              Try again
            </button>
          </div>
        </div>
      )}
    </div>
  )
})
