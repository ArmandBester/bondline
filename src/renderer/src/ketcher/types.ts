export interface CalculateResult {
  'molecular-weight'?: string
  'most-abundant-mass'?: string
  'monoisotopic-mass'?: string
  gross?: string
  'mass-composition'?: string
  [key: string]: string | undefined
}

export interface ChangeEvent {
  operation?: string
  [key: string]: unknown
}

export interface KetcherEditor {
  subscribe(event: 'change', handler: (event: ChangeEvent) => void): unknown
  unsubscribe(event: 'change', subscriber: unknown): void
  [key: string]: unknown
}

export interface KetcherInstance {
  setMolecule(structure: string, options?: { needZoom?: boolean; position?: { x: number; y: number } }): Promise<void>
  getKet(): Promise<string>
  getMolfile(format?: 'v2000' | 'v3000'): Promise<string>
  getSdf(format?: 'v2000' | 'v3000'): Promise<string>
  getRxn(format?: 'v2000' | 'v3000'): Promise<string>
  getSmiles(isExtended?: boolean): Promise<string>
  getInchi(withAuxInfo?: boolean): Promise<string>
  getInChIKey(): Promise<string>
  getCDXml(): Promise<string>
  getCDX(): Promise<string>
  getCml(): Promise<string>
  calculate(): Promise<CalculateResult>
  generateImage(
    data: string,
    options: { outputFormat: 'png' | 'svg'; backgroundColor?: string; bondThickness?: number }
  ): Promise<Blob>
  containsReaction?(): boolean
  setZoom(value: number): void
  editor: KetcherEditor
  [key: string]: unknown
}

export type ImageFormat = 'svg' | 'png'
