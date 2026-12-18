import fs from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { startServer, type RunningServer } from './server.js'

/**
 * Settings → Search → Storage on a running host (asked for: "how much space is used in the configured OpenSearch and
 * used/available"). A stand-in OpenSearch on loopback that answers cluster stats, and one that refuses; the panel's
 * message gets both, the refusal as that connection's error.
 */
let running: RunningServer | undefined
let standIn: Server | undefined
const folders: string[] = []
afterEach(async () => {
  await running?.close()
  running = undefined
  await new Promise<void>((resolve) => (standIn === undefined ? resolve() : standIn.close(() => resolve())))
  standIn = undefined
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)
})

type Message = { type: string } & Record<string, unknown>

describe('how full the search connections are', () => {
  it('answers with each OpenSearch connection\'s disks and indexes, read only', async () => {
    const methods: string[] = []
    standIn = createServer((request, response) => {
      methods.push(`${request.method ?? ''} ${request.url ?? ''}`)
      const url = request.url ?? ''
      response.setHeader('Content-Type', 'application/json')
      if (url.startsWith('/locked')) {
        response.writeHead(403)
        response.end(JSON.stringify({ error: { reason: 'no permissions' } }))
      } else if (url.startsWith('/ok/_cluster/stats')) {
        response.end(JSON.stringify({ nodes: { fs: { total_in_bytes: 1000, available_in_bytes: 100 }, count: { total: 2 } }, indices: { count: 4, store: { size_in_bytes: 700 } } }))
      } else if (url.startsWith('/ok/_cat/indices')) {
        response.end(JSON.stringify([{ index: 'logs', 'store.size': '500' }]))
      } else {
        response.writeHead(404)
        response.end('{}')
      }
    })
    await new Promise<void>((resolve) => standIn?.listen(0, '127.0.0.1', () => resolve()))
    const base = `http://127.0.0.1:${String((standIn.address() as AddressInfo).port)}`
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-storage-data-'))
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-storage-ws-'))
    folders.push(dataDir, workspace)
    const configFile = path.join(dataDir, 'config.json')
    await fs.writeFile(
      configFile,
      JSON.stringify({
        vectorStores: {
          team: { kind: 'opensearch', label: 'Team cluster', url: `${base}/ok` },
          locked: { kind: 'opensearch', label: 'Locked', url: `${base}/locked` },
          q: { kind: 'qdrant', label: 'Qdrant', url: `${base}/q` },
        },
      }),
    )
    running = await startServer({ workspaceRoot: workspace, dataDir, configFile, clientAssets: {}, ripgrepPath: () => undefined, noToken: true, logSink: () => undefined })
    const url = running.url
    const inbox: Message[] = []
    const poll = async (): Promise<void> => {
      const response = await fetch(`${url}/api/poll`, { headers: { Origin: url } })
      inbox.push(...((await response.json()) as { messages: Message[] }).messages)
    }
    await poll()
    const response = await fetch(`${url}/api/message`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify({ type: 'requestStorageUsage' }) })
    expect(response.status).toBe(202)
    const deadline = Date.now() + 20_000
    let usage: Message | undefined
    while (usage === undefined && Date.now() < deadline) {
      await poll()
      usage = inbox.find((m) => m.type === 'storageUsage')
      if (usage === undefined) await new Promise((resolve) => setTimeout(resolve, 100))
    }
    const stores = usage?.['stores'] as { id: string; disk?: unknown; indexBytes?: number; biggest?: unknown; error?: string; problems: string[] }[]
    expect(stores.map((s) => s.id)).toEqual(['team', 'locked'])
    expect(stores[0]).toMatchObject({ disk: { total: 1000, available: 100, used: 900 }, indexBytes: 700, biggest: [{ name: 'logs', bytes: 500 }] })
    expect(stores[1]?.disk).toBeUndefined()
    expect(stores[1]?.problems).toEqual(['Cluster stats: Access denied', 'Disk allocation: Access denied', 'Indexes: Access denied'])
    // Nothing but reads.
    expect(methods.every((m) => m.startsWith('GET '))).toBe(true)
  }, 60_000)
})
