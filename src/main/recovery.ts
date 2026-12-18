import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app } from 'electron'
import { FORMATS, type DocumentFormat } from '../shared/formats'
import type { RecoverySummary } from '../shared/types'

export interface StoredRecovery {
  id: string
  name: string
  filePath: string | null
  format: DocumentFormat
  savedAt: number
  content: string
}

const ID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
const MAX_SNAPSHOT_BYTES = 50 * 1024 * 1024

function isStoredRecovery(value: unknown): value is StoredRecovery {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    typeof record.id === 'string' &&
    ID_PATTERN.test(record.id) &&
    typeof record.name === 'string' &&
    (record.filePath === null || typeof record.filePath === 'string') &&
    typeof record.format === 'string' &&
    Boolean(FORMATS[record.format as DocumentFormat]) &&
    typeof record.savedAt === 'number' &&
    Number.isFinite(record.savedAt) &&
    typeof record.content === 'string'
  )
}

/**
 * Crash-recovery snapshots live in `userData/recovery/<uuid>.json`. The main process owns the
 * directory so the renderer only ever deals with opaque snapshot ids.
 */
export class RecoveryStore {
  private readonly directory: string

  constructor() {
    this.directory = join(app.getPath('userData'), 'recovery')
  }

  private pathFor(id: string): string | null {
    return ID_PATTERN.test(id) ? join(this.directory, `${id}.json`) : null
  }

  async list(): Promise<RecoverySummary[]> {
    let entries: string[]
    try {
      entries = await readdir(this.directory)
    } catch {
      return []
    }
    const summaries: RecoverySummary[] = []
    for (const entry of entries) {
      if (!entry.endsWith('.json')) continue
      const snapshot = await this.read(entry.slice(0, -'.json'.length))
      if (!snapshot) continue
      summaries.push({
        id: snapshot.id,
        name: snapshot.name,
        filePath: snapshot.filePath,
        savedAt: snapshot.savedAt
      })
    }
    return summaries.sort((a, b) => b.savedAt - a.savedAt)
  }

  async read(id: string): Promise<StoredRecovery | null> {
    const target = this.pathFor(id)
    if (!target) return null
    try {
      const raw = await readFile(target, 'utf8')
      const parsed: unknown = JSON.parse(raw)
      return isStoredRecovery(parsed) ? parsed : null
    } catch {
      return null
    }
  }

  async write(snapshot: Omit<StoredRecovery, 'savedAt'>): Promise<StoredRecovery> {
    const target = this.pathFor(snapshot.id)
    if (!target) throw new Error('Invalid recovery id.')
    const record: StoredRecovery = { ...snapshot, savedAt: Date.now() }
    const data = JSON.stringify(record)
    if (Buffer.byteLength(data, 'utf8') > MAX_SNAPSHOT_BYTES) {
      throw new Error('The document is too large to autosave.')
    }
    await mkdir(this.directory, { recursive: true })
    const temp = `${target}.${randomUUID()}.tmp`
    try {
      await writeFile(temp, data, 'utf8')
      await rename(temp, target)
    } catch (error) {
      await rm(temp, { force: true }).catch(() => undefined)
      throw error
    }
    return record
  }

  async remove(id: string): Promise<void> {
    const target = this.pathFor(id)
    if (!target) return
    await rm(target, { force: true }).catch(() => undefined)
  }
}

export function newRecoveryId(): string {
  return randomUUID()
}
