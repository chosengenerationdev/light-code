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
