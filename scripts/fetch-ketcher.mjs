import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import AdmZip from 'adm-zip'

const KETCHER_VERSION = '3.21.0'
const KETCHER_SHA256 = '215f5ac6cd280342df3ba3a4f8347e9b72c40ec5cc1e1e9fc2751de5b3e5c73c'
const KETCHER_URL = `https://github.com/epam/ketcher/releases/download/v${KETCHER_VERSION}/ketcher-standalone-${KETCHER_VERSION}.zip`

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const target = join(root, 'src', 'renderer', 'public', 'ketcher')
const stampPath = join(target, '.version')
const cacheDir = join(root, '.cache')
const zipPath = join(cacheDir, `ketcher-standalone-${KETCHER_VERSION}.zip`)

async function isCurrent() {
  if (!existsSync(join(target, 'index.html')) || !existsSync(stampPath)) return false
  const stamp = (await readFile(stampPath, 'utf8')).trim()
  return stamp === KETCHER_VERSION
}

async function download() {
  await mkdir(cacheDir, { recursive: true })
  if (existsSync(zipPath)) {
    const existing = await readFile(zipPath)
    if (createHash('sha256').update(existing).digest('hex') === KETCHER_SHA256) return
  }

  console.log(`Downloading Ketcher ${KETCHER_VERSION}…`)
  const response = await fetch(KETCHER_URL)
  if (!response.ok) throw new Error(`Failed to download Ketcher: ${response.status} ${response.statusText}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  const hash = createHash('sha256').update(bytes).digest('hex')
  if (hash !== KETCHER_SHA256) {
    throw new Error(`Ketcher checksum mismatch: expected ${KETCHER_SHA256}, got ${hash}`)
  }
  await writeFile(zipPath, bytes)
}

async function main() {
  if (await isCurrent()) {
    console.log(`Ketcher ${KETCHER_VERSION} is ready.`)
    return
  }

  await download()
  console.log(`Extracting Ketcher ${KETCHER_VERSION}…`)
  await rm(target, { recursive: true, force: true })
  await mkdir(target, { recursive: true })
  const zip = new AdmZip(zipPath)
  zip.extractAllTo(target, true)
  await writeFile(stampPath, `${KETCHER_VERSION}\n`)
  console.log(`Ketcher ${KETCHER_VERSION} is ready.`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
