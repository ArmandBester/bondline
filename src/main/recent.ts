import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import { basename } from '../shared/formats'
import type { RecentFile } from '../shared/types'

const MAX_RECENT = 10

export class RecentStore {
  private readonly filePath: string
  private items: RecentFile[] = []

  constructor() {
    this.filePath = join(app.getPath('userData'), 'recent.json')
    this.load()
  }

  private load(): void {
    try {
      if (!existsSync(this.filePath)) return
      const parsed: unknown = JSON.parse(readFileSync(this.filePath, 'utf8'))
      if (!Array.isArray(parsed)) return
      this.items = parsed
        .filter(
          (item): item is RecentFile =>
            typeof item === 'object' &&
            item !== null &&
            typeof (item as RecentFile).path === 'string' &&
            typeof (item as RecentFile).openedAt === 'number'
        )
        .slice(0, MAX_RECENT)
        .map((item) => ({
          path: item.path,
          name: typeof item.name === 'string' ? item.name : basename(item.path),
          openedAt: item.openedAt
        }))
    } catch {
      this.items = []
    }
  }

  private persist(): void {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true })
      const temp = `${this.filePath}.tmp`
      writeFileSync(temp, JSON.stringify(this.items, null, 2), 'utf8')
      renameSync(temp, this.filePath)
    } catch (error) {
      console.error('Could not persist recent files:', error)
    }
  }

  list(): RecentFile[] {
    return this.items.map((item) => ({ ...item }))
  }

  add(filePath: string): void {
    const name = basename(filePath)
    this.items = [
      { path: filePath, name, openedAt: Date.now() },
      ...this.items.filter((item) => item.path !== filePath)
    ].slice(0, MAX_RECENT)
    this.persist()
  }

  remove(filePath: string): void {
    const next = this.items.filter((item) => item.path !== filePath)
    if (next.length === this.items.length) return
    this.items = next
    this.persist()
  }

  clear(): void {
    this.items = []
    this.persist()
  }
}
