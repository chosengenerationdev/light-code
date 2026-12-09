#!/usr/bin/env node
/**
 * Downloads Qdrant's Windows build into `.qdrant-cache/<version>/` for Fire Code's package (asked for: "bundle
 * qdrant.exe with fire code, light code can get it from fire code when it is installed").
 *
 *   node scripts/fetch-qdrant.mjs
 *
 * A build step, like `fetch-ripgrep.mjs` - the shipped product downloads nothing (invariant 4). The version and the
 * archive's SHA-256 are pinned here; a download that does not match is refused. Qdrant is Apache-2.0: its LICENSE is
 * fetched from the same tag and ships beside the exe.
 */
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { extractArchive } from './extract.mjs'

export const QDRANT_VERSION = '1.20.3'
const ARCHIVE_SHA256 = '209ccb4f18e78d3b04f8b180658a6b9977261f4745a0f2bafc1425fe400c99b5'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const qdrantCache = path.join(repoRoot, '.qdrant-cache', QDRANT_VERSION)

function download(url, target) {
  // curl ships with Windows 10 and later; -f fails on an HTTP error instead of saving the error page.
  execFileSync(process.platform === 'win32' ? 'curl.exe' : 'curl', ['-fsSL', '--retry', '3', '-o', target, url], { stdio: 'inherit' })
}

export function fetchQdrant() {
  const exe = path.join(qdrantCache, 'qdrant.exe')
  const license = path.join(qdrantCache, 'LICENSE')
  if (fs.existsSync(exe) && fs.existsSync(license)) return { exe, license }
  fs.mkdirSync(qdrantCache, { recursive: true })
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'qdrant-'))
  try {
    const zip = path.join(work, 'qdrant.zip')
    download(`https://github.com/qdrant/qdrant/releases/download/v${QDRANT_VERSION}/qdrant-x86_64-pc-windows-msvc.zip`, zip)
    const digest = createHash('sha256').update(fs.readFileSync(zip)).digest('hex')
    if (digest !== ARCHIVE_SHA256) throw new Error(`Qdrant ${QDRANT_VERSION}: the archive's SHA-256 is ${digest}, expected ${ARCHIVE_SHA256}. Not used.`)
    const out = path.join(work, 'out')
    fs.mkdirSync(out)
    extractArchive(zip, out)
    const found = fs.readdirSync(out, { recursive: true }).map(String).find((name) => path.basename(name).toLowerCase() === 'qdrant.exe')
    if (found === undefined) throw new Error('The Qdrant archive holds no qdrant.exe.')
    fs.copyFileSync(path.join(out, found), exe)
    download(`https://raw.githubusercontent.com/qdrant/qdrant/v${QDRANT_VERSION}/LICENSE`, license)
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
  return { exe, license }
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { exe } = fetchQdrant()
  console.log(`Qdrant ${QDRANT_VERSION}: ${exe} (${(fs.statSync(exe).size / 1024 ** 2).toFixed(1)} MB)`)
}
