export type DocumentFormat =
  | 'ket'
  | 'mol'
  | 'sdf'
  | 'rxn'
  | 'smiles'
  | 'inchi'
  | 'cdxml'
  | 'cdx'
  | 'cml'

export type TextEncoding = 'utf8' | 'base64'

export interface FormatInfo {
  id: DocumentFormat
  label: string
  extension: string
  filterName: string
  encoding: TextEncoding
  /** Shown as an experimental/best-effort format in the UI. */
  beta?: boolean
  /** Whether the format can be written from an ordinary canvas. */
  canSave: boolean
}

export const FORMATS: Record<DocumentFormat, FormatInfo> = {
  ket: {
    id: 'ket',
    label: 'Ketcher document',
    extension: 'ket',
    filterName: 'Ketcher document',
    encoding: 'utf8',
    canSave: true
  },
  mol: {
    id: 'mol',
    label: 'MDL Molfile',
    extension: 'mol',
    filterName: 'MDL Molfile',
    encoding: 'utf8',
    canSave: true
  },
  sdf: {
    id: 'sdf',
    label: 'Structure-Data File',
    extension: 'sdf',
    filterName: 'Structure-Data File',
    encoding: 'utf8',
    canSave: true
  },
  rxn: {
    id: 'rxn',
    label: 'MDL Reaction',
    extension: 'rxn',
    filterName: 'MDL RXN file',
    encoding: 'utf8',
    canSave: true
  },
  smiles: {
    id: 'smiles',
    label: 'SMILES',
    extension: 'smiles',
    filterName: 'SMILES',
    encoding: 'utf8',
    canSave: true
  },
  inchi: {
    id: 'inchi',
    label: 'InChI',
    extension: 'inchi',
    filterName: 'InChI',
    encoding: 'utf8',
    canSave: true
  },
  cdxml: {
    id: 'cdxml',
    label: 'ChemDraw XML (beta)',
    extension: 'cdxml',
    filterName: 'ChemDraw XML',
    encoding: 'utf8',
    beta: true,
    canSave: true
  },
  cdx: {
    id: 'cdx',
    label: 'ChemDraw binary (beta)',
    extension: 'cdx',
    filterName: 'ChemDraw binary',
    encoding: 'base64',
    beta: true,
    canSave: true
  },
  cml: {
    id: 'cml',
    label: 'Chemical Markup Language',
    extension: 'cml',
    filterName: 'Chemical Markup Language',
    encoding: 'utf8',
    canSave: true
  }
}

export const DOCUMENT_FORMATS = Object.values(FORMATS)

/** Format used when saving a brand-new document. */
export const DEFAULT_FORMAT: DocumentFormat = 'ket'

export const FORMAT_ORDER: DocumentFormat[] = [
  'ket',
  'mol',
  'sdf',
  'rxn',
  'smiles',
  'inchi',
  'cml',
  'cdxml',
  'cdx'
]

const EXTENSION_ALIASES: Record<string, DocumentFormat> = {
  ket: 'ket',
  mol: 'mol',
  sdf: 'sdf',
  rxn: 'rxn',
  smiles: 'smiles',
  smi: 'smiles',
  inchi: 'inchi',
  cml: 'cml',
  cdxml: 'cdxml',
  cdx: 'cdx'
}

export function formatFromPath(filePath: string): DocumentFormat | null {
  const match = /\.([^.\\/]+)$/.exec(filePath)
  if (!match?.[1]) return null
  return EXTENSION_ALIASES[match[1].toLowerCase()] ?? null
}

export function basename(filePath: string): string {
  const parts = filePath.split(/[\\/]/)
  return parts[parts.length - 1] || filePath
}

export function stripExtension(fileName: string): string {
  return fileName.replace(/\.[^.\\/]+$/, '')
}

export function ensureExtension(filePath: string, format: DocumentFormat): string {
  const extension = FORMATS[format].extension
  const current = formatFromPath(filePath)
  if (current === format) return filePath
  if (/\.[^.\\/]+$/.test(filePath)) {
    return `${stripExtension(filePath)}.${extension}`
  }
  return `${filePath}.${extension}`
}

export function formatFilter(format: DocumentFormat): { name: string; extensions: string[] } {
  const info = FORMATS[format]
  const extensions = [info.extension]
  if (format === 'smiles') extensions.push('smi')
  return { name: `${info.filterName} (*.${extensions.join(', *.')})`, extensions }
}

export function openDialogFilters(): { name: string; extensions: string[] }[] {
  return [
    {
      name: 'Chemical documents',
      extensions: ['ket', 'mol', 'sdf', 'rxn', 'smiles', 'smi', 'inchi', 'cml', 'cdxml', 'cdx']
    },
    ...FORMAT_ORDER.map(formatFilter),
    { name: 'All files', extensions: ['*'] }
  ]
}
