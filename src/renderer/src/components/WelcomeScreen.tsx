import { useCallback, useEffect, useState } from 'react'
import type { RecentFile, RecoverySummary } from '@shared/types'
import { BrandMark } from './BrandMark'

function relativeTime(timestamp: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000))
  if (seconds < 60) return 'just now'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  if (days < 30) return `${days} d ago`
  return new Date(timestamp).toLocaleDateString()
}

function baseName(filePath: string): string {
  const parts = filePath.split(/[\\/]/)
  return parts[parts.length - 1] || filePath
}

const FORMAT_CHIPS = ['KET', 'MOL', 'SDF', 'RXN', 'SMILES', 'InChI', 'CML', 'CDXML', 'CDX']

export function WelcomeScreen() {
  const [recent, setRecent] = useState<RecentFile[]>([])
  const [recoveries, setRecoveries] = useState<RecoverySummary[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const refreshRecent = useCallback(async () => {
    try {
      const [recentFiles, drafts] = await Promise.all([
        window.bondline.getRecentFiles(),
        window.bondline.listRecovery()
      ])
      setRecent(recentFiles)
      setRecoveries(drafts)
    } catch {
      setRecent([])
      setRecoveries([])
    }
  }, [])

  useEffect(() => {
    void refreshRecent()
  }, [refreshRecent])

  const handleRestore = async (draft: RecoverySummary): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const result = await window.bondline.restoreRecovery(draft.id)
      if (!result.ok) {
        setError(result.error ?? 'The draft could not be restored.')
        await refreshRecent()
      }
    } finally {
      setBusy(false)
    }
  }

  const handleDiscard = async (draft: RecoverySummary): Promise<void> => {
    setError(null)
    await window.bondline.discardRecovery(draft.id)
    await refreshRecent()
  }

  const handleNew = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await window.bondline.newDocument()
    } finally {
      setBusy(false)
    }
  }

  const handleOpen = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const result = await window.bondline.openFile()
      if (!result.ok) setError(result.error ?? 'The file could not be opened.')
      await refreshRecent()
    } finally {
      setBusy(false)
    }
  }

  const handleRecent = async (file: RecentFile): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const result = await window.bondline.openPath(file.path)
      if (!result.ok) {
        setError(`Could not open ${file.name}: ${result.error ?? 'Unknown error'}`)
        await refreshRecent()
      }
    } finally {
      setBusy(false)
    }
  }

  const handleClear = async (): Promise<void> => {
    await window.bondline.clearRecentFiles()
    await refreshRecent()
  }

  return (
    <div className="welcome">
      <div className="welcome-topbar">
        <div className="brand-lockup">
          <BrandMark size={26} />
          <span>Bondline</span>
        </div>
        <span className="version-pill">Open source · v0.1.0</span>
      </div>

      <main className="welcome-main">
        <section className="welcome-hero">
          <span className="eyebrow">2D chemical structure editor</span>
          <h1>
            Draw molecules
            <br />
            <em>at the speed of thought.</em>
          </h1>
          <p className="hero-copy">
            A focused desktop workspace for structures and reactions. Built on the open-source Ketcher
            engine, it works entirely offline on Linux, macOS and Windows.
          </p>

          <div className="hero-actions">
            <button type="button" className="button primary large" onClick={() => void handleNew()} disabled={busy}>
              <svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true">
                <path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
              New structure
            </button>
            <button type="button" className="button secondary large" onClick={() => void handleOpen()} disabled={busy}>
              <svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true">
                <path
                  d="M2.8 6.2c0-.8.6-1.4 1.4-1.4h3.1l1.5 1.7h6.9c.8 0 1.4.6 1.4 1.4v6.9c0 .8-.6 1.4-1.4 1.4H4.2c-.8 0-1.4-.6-1.4-1.4V6.2Z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
              </svg>
              Open file…
            </button>
          </div>

          {error && (
            <div className="welcome-error" role="alert">
              {error}
            </div>
          )}

          <div className="hero-formats">
            <span>Reads and writes</span>
            <div className="chip-row">
              {FORMAT_CHIPS.map((chip) => (
                <span key={chip} className="format-chip">
                  {chip}
                </span>
              ))}
            </div>
            <p className="beta-note">ChemDraw CDXML and CDX support is best-effort.</p>
          </div>

          <div className="hero-art" aria-hidden="true">
            <svg viewBox="0 0 360 210" fill="none">
              <g opacity="0.55" stroke="#1f4d3f" strokeWidth="1.2">
                <path d="M56 112 92 91l36 21v42l-36 21-36-21v-42Z" />
                <path d="M70 120l22-13 22 13v26l-22 13-22-13v-26Z" opacity="0.45" />
                <path d="M128 112h42" />
                <path d="M164 100l12 12-12 12" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M200 154V94l42-24 42 24v48l-42 24-42-24Z" />
                <path d="M214 146v-38l28-16 28 16v38l-28 16-28-16Z" opacity="0.45" />
                <path d="M242 76V58M242 154v18" />
                <path d="M276 142l28-16M284 122l20 12" />
              </g>
              <g fill="#1f4d3f">
                <circle cx="56" cy="112" r="4" />
                <circle cx="128" cy="112" r="4" />
                <circle cx="242" cy="70" r="5" fill="#d97736" />
                <circle cx="284" cy="164" r="4" />
                <circle cx="304" cy="126" r="4" />
              </g>
              <g fill="#1f4d3f" fontFamily="ui-sans-serif, system-ui" fontSize="11" fontWeight="600">
                <text x="45" y="190">aromatic ring</text>
                <text x="219" y="196">substituent</text>
              </g>
              <g opacity="0.25" stroke="#1f4d3f" strokeWidth="1">
                <path d="M0 40h360M0 172h360M28 0v210M332 0v210" strokeDasharray="2 6" />
              </g>
            </svg>
          </div>
        </section>

        <section className="welcome-recent" aria-label="Recent documents">
          {recoveries.length > 0 && (
            <div className="recovery-box" role="region" aria-label="Recovered drafts">
              <div className="recovery-head">
                <span className="eyebrow">Recovered drafts</span>
                <span className="recovery-count">{recoveries.length}</span>
              </div>
              <p className="recovery-copy">
                Bondline found unsaved work from a window that closed unexpectedly.
              </p>
              <ul className="recovery-list">
                {recoveries.map((draft) => (
                  <li key={draft.id} className="recovery-item">
                    <span className="recovery-mark" aria-hidden="true">
                      <svg viewBox="0 0 20 20" width="16" height="16" fill="none">
                        <path
                          d="M4 10a6 6 0 1 0 1.8-4.3M4 4.2v3.4h3.4"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </span>
                    <span className="recovery-meta">
                      <span className="recovery-name">{draft.name}</span>
                      <span className="recovery-sub">
                        {draft.filePath ? draft.filePath : 'Untitled draft'} · {relativeTime(draft.savedAt)}
                      </span>
                    </span>
                    <span className="recovery-actions">
                      <button
                        type="button"
                        className="button primary small"
                        onClick={() => void handleRestore(draft)}
                        disabled={busy}
                      >
                        Restore
                      </button>
                      <button
                        type="button"
                        className="button ghost small"
                        onClick={() => void handleDiscard(draft)}
                        disabled={busy}
                      >
                        Discard
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="recent-head">
            <div>
              <span className="eyebrow">Pick up where you left off</span>
              <h2>Recent documents</h2>
            </div>
            {recent.length > 0 && (
              <button type="button" className="text-button" onClick={() => void handleClear()}>
                Clear
              </button>
            )}
          </div>

          {recent.length === 0 ? (
            <div className="recent-empty">
              <div className="recent-empty-mark" aria-hidden="true">
                <svg viewBox="0 0 40 40" width="40" height="40" fill="none">
                  <path d="M20 5.5 32.5 12.8v14.4L20 34.5 7.5 27.2V12.8L20 5.5Z" stroke="currentColor" strokeWidth="1.6" />
                  <path d="M20 14v12M14 20h12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
              </div>
              <p>Nothing here yet. Start a new structure or open a file.</p>
            </div>
          ) : (
            <ul className="recent-list">
              {recent.map((file) => (
                <li key={file.path}>
                  <button
                    type="button"
                    className="recent-item"
                    onClick={() => void handleRecent(file)}
                    disabled={busy}
                    title={file.path}
                  >
                    <span className="recent-icon" aria-hidden="true">
                      <svg viewBox="0 0 24 24" width="20" height="20" fill="none">
                        <path d="M12 3.2 20 7.8v8.4L12 20.8 4 16.2V7.8L12 3.2Z" stroke="currentColor" strokeWidth="1.5" />
                        <path d="M8.5 14.6v-5.2L12 7.4l3.5 2v5.2L12 16.6l-3.5-2Z" stroke="currentColor" strokeWidth="1.2" opacity="0.55" />
                      </svg>
                    </span>
                    <span className="recent-meta">
                      <span className="recent-name">{file.name}</span>
                      <span className="recent-path">{file.path}</span>
                    </span>
                    <span className="recent-time">{relativeTime(file.openedAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="recent-footer">
            <div className="tip-card">
              <span className="tip-label">Tip</span>
              <p>
                Open or save structures with <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>O</kbd> / <kbd>S</kbd>. Export
                images, PDFs and other chemical formats from the <strong>File</strong> menu.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="welcome-footer">
        <span>Apache-2.0 licensed · Chemistry by Ketcher</span>
        <button
          type="button"
          className="link-button"
          onClick={() => void window.bondline.openExternal('https://github.com/epam/ketcher#readme')}
        >
          About Ketcher ↗
        </button>
      </footer>
    </div>
  )
}
