import { useEffect, useState } from 'react'
import type { InitialState } from '@shared/types'
import { BrandMark } from './components/BrandMark'
import { DocumentView } from './components/DocumentView'
import { WelcomeScreen } from './components/WelcomeScreen'

export default function App() {
  const [state, setState] = useState<InitialState | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    window.bondline
      .getInitialState()
      .then((initial) => {
        if (!cancelled) setState(initial)
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : 'Could not start Bondline.')
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (error) {
    return (
      <div className="boot-screen">
        <BrandMark size={42} />
        <h1>Bondline could not start</h1>
        <p>{error}</p>
      </div>
    )
  }

  if (!state) {
    return (
      <div className="boot-screen">
        <BrandMark size={42} />
        <p>Opening Bondline…</p>
      </div>
    )
  }

  if (state.mode === 'welcome') return <WelcomeScreen />
  return <DocumentView initial={state.document} />
}
