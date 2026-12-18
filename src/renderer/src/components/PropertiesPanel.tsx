import type { ReactNode } from 'react'

export interface StructureProperties {
  formula: string | null
  molecularWeight: string | null
  monoisotopicMass: string | null
  mostAbundantMass: string | null
  smiles: string | null
  inchiKey: string | null
  loading: boolean
  error: string | null
}

export const EMPTY_PROPERTIES: StructureProperties = {
  formula: null,
  molecularWeight: null,
  monoisotopicMass: null,
  mostAbundantMass: null,
  smiles: null,
  inchiKey: null,
  loading: false,
  error: null
}

interface PropertiesPanelProps {
  properties: StructureProperties
  onCopySmiles: () => void
  onClose: () => void
}

function renderFormula(formula: string): ReactNode[] {
  const parts = formula.match(/[A-Z][a-z]?|\(|\)|\d+|[+\-]+|./g) ?? [formula]
  return parts.map((part, index) =>
    /^\d+$/.test(part) ? <sub key={index}>{part}</sub> : <span key={index}>{part}</span>
  )
}

function hasValues(properties: StructureProperties): boolean {
  return Boolean(properties.formula || properties.smiles || properties.inchiKey)
}

export function PropertiesPanel({ properties, onCopySmiles, onClose }: PropertiesPanelProps) {
  const populated = hasValues(properties)

  return (
    <aside className="properties-panel" aria-label="Structure properties">
      <div className="panel-header">
        <div>
          <span className="eyebrow">Structure</span>
          <h2>Properties</h2>
        </div>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Hide properties panel" title="Hide properties">
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      <div className="panel-body">
        {properties.loading && !populated && (
          <div className="panel-empty">
            <div className="spinner small" aria-hidden="true" />
            <p>Calculating properties…</p>
          </div>
        )}

        {!properties.loading && !populated && (
          <div className="panel-empty">
            <div className="empty-hex" aria-hidden="true">
              <svg viewBox="0 0 48 48" width="48" height="48">
                <path d="M24 4l17.3 10v20L24 44 6.7 34V14z" fill="none" stroke="currentColor" strokeWidth="2" />
                <path d="M17 30l7-12 7 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
              </svg>
            </div>
            <p>Draw a structure to see its formula, mass and identifiers.</p>
          </div>
        )}

        {populated && (
          <>
            {properties.formula && (
              <section className="formula-card">
                <span className="field-label">Molecular formula</span>
                <div className="formula-value">{renderFormula(properties.formula)}</div>
              </section>
            )}

            <dl className="property-list">
              {properties.molecularWeight && (
                <div>
                  <dt>Molecular weight</dt>
                  <dd>{properties.molecularWeight} g/mol</dd>
                </div>
              )}
              {properties.monoisotopicMass && (
                <div>
                  <dt>Monoisotopic mass</dt>
                  <dd>{properties.monoisotopicMass} Da</dd>
                </div>
              )}
              {properties.mostAbundantMass && (
                <div>
                  <dt>Most abundant mass</dt>
                  <dd>{properties.mostAbundantMass} Da</dd>
                </div>
              )}
            </dl>

            {properties.smiles && (
              <section className="identifier-card">
                <div className="identifier-head">
                  <span className="field-label">Canonical SMILES</span>
                  <button type="button" className="text-button" onClick={onCopySmiles}>
                    Copy
                  </button>
                </div>
                <code>{properties.smiles}</code>
              </section>
            )}

            {properties.inchiKey && (
              <section className="identifier-card">
                <div className="identifier-head">
                  <span className="field-label">InChIKey</span>
                </div>
                <code>{properties.inchiKey}</code>
              </section>
            )}

            {properties.error && <p className="panel-note">{properties.error}</p>}
          </>
        )}
      </div>

      <div className="panel-footer">
        <span className="live-dot" aria-hidden="true" />
        Updates as you edit
      </div>
    </aside>
  )
}
