import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { FetchHttpClient } from '../http.js'
import { LocalQdrant } from './localQdrant.js'

/**
 * Fire Code's bundled Qdrant, driven for real (asked for: bundle qdrant.exe with Fire Code, used by Light Code too, with
 * a storage folder the user chooses). Runs where `node scripts/fetch-qdrant.mjs` has put the exe in .qdrant-cache.
 */
const exe = path.join(__dirname, '../../../../../.qdrant-cache/1.20.3/qdrant.exe')
const folders: string[] = []
const running: LocalQdrant[] = []
afterEach(async () => {
  for (const qdrant of running.splice(0)) await qdrant.stop().catch(() => undefined)
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)
})

describe.skipIf(!existsSync(exe))('the local Qdrant', () => {
  it('is started by the first user, reused by the next, moved with its folder, and stopped when idle', async () => {
    const home = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-qdrant-'))
    folders.push(home)
    let storage: string | undefined = undefined
    const http = new FetchHttpClient()
    const make = () => new LocalQdrant({ exe, home, http, log: () => undefined, storageDir: () => storage })
    const first = make()
    running.push(first)
    const a = await first.ensure()
    expect(a.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    // The key is required.
    expect((await http.request(`${a.url}/collections`)).status).toBe(401)
    expect((await http.request(`${a.url}/collections`, { headers: { 'api-key': a.apiKey } })).status).toBe(200)
    // Another Light Code finds the same one.
    const second = make()
    const b = await second.ensure()
    expect(b).toEqual(a)
    const run = JSON.parse(await fs.readFile(path.join(home, 'run.json'), 'utf8')) as { pid: number; storageDir: string }
    expect(run.storageDir).toBe(path.join(home, 'storage'))
    // Telemetry off, and only on loopback.
    const log = await fs.readFile(path.join(home, 'qdrant.log'), 'utf8')
    expect(log).toContain('Telemetry reporting disabled')
    expect(log).toContain('127.0.0.1')

    // A new storage folder: the next use starts it there.
    storage = path.join(home, 'elsewhere')
    expect((await second.status()).runningStorageDir).toBe(path.join(home, 'storage'))
    await second.ensure()
    const moved = JSON.parse(await fs.readFile(path.join(home, 'run.json'), 'utf8')) as { pid: number; storageDir: string }
    expect(moved.storageDir).toBe(storage)
    expect(moved.pid).not.toBe(run.pid)
    expect(existsSync(path.join(storage, 'collections')) || existsSync(path.join(storage, 'raft_state.json'))).toBe(true)

    // Not idle yet; then idle.
    expect(await second.stopIfIdle(60_000)).toBe(false)
    expect(await second.stopIfIdle(0)).toBe(true)
    expect((await second.status()).running).toBe(false)
  }, 120_000)
})

describe.skipIf(!existsSync(exe))('a tool index made for another embedding width, on the real local Qdrant', () => {
  it('is made again at the new width instead of failing on every update', async () => {
    // Reported: "Collection stores 1536-dimensional vectors, but the configured embedding model produces 1024" after the
    // model was set to 1024 and even after the storage folder was emptied (the Qdrant still running kept the collection).
    const { QdrantIndexWriter } = await import('../../rag/qdrant/qdrant.js')
    const { ensureCollectionRebuilding } = await import('../../rag/rebuildCollection.js')
    const home = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-qdrant-width-'))
    folders.push(home)
    const http = new FetchHttpClient()
    const qdrant = new LocalQdrant({ exe, home, http, log: () => undefined, storageDir: () => undefined })
    running.push(qdrant)
    const { url, apiKey } = await qdrant.ensure()
    const writer = new QdrantIndexWriter(http, { url, password: apiKey })
    await writer.ensureCollection('docs-width', 1536)
    await expect(writer.ensureCollection('docs-width', 1024)).rejects.toThrow('1536-dimensional')
    expect(await ensureCollectionRebuilding(writer, 'docs-width', 1024)).toBe(true)
    await writer.ensureCollection('docs-width', 1024)
    await writer.upsert('docs-width', [{ id: 'a', path: 'tool:a', vector: new Array<number>(1024).fill(0.01), text: 'a' } as never])
    expect(await writer.listPaths('docs-width')).toContain('tool:a')
  }, 60_000)
})
