import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import type { HttpClient, HttpResponse } from '../../platform/http.js'
import { folderUsage } from '../../platform/node/folderUsage.js'
import { OpenSearchClient } from './client.js'

/** Answers by path; a path given `null` is refused with 403, as a low-privilege user is. */
function http(answers: Record<string, unknown>): { http: HttpClient; asked: string[] } {
  const asked: string[] = []
  return {
    asked,
    http: {
      async request(url: string): Promise<HttpResponse> {
        const key = Object.keys(answers).find((k) => new URL(url).pathname === k)
        asked.push(new URL(url).pathname)
        const payload = key === undefined ? null : answers[key]
        const status = payload === null || payload === undefined ? 403 : 200
        return { status, headers: {}, text: async () => JSON.stringify(payload ?? { error: 'forbidden' }), json: async <T>() => payload as T, body: null }
      },
    },
  }
}

describe('how full a cluster is', () => {
  it('reads the disks and the indexes from cluster stats, and the biggest indexes', async () => {
    const { http: client } = http({
      '/_cluster/stats': { nodes: { fs: { total_in_bytes: 1000, available_in_bytes: 250 }, count: { total: 3 } }, indices: { count: 7, store: { size_in_bytes: 600 } } },
      '/_cat/indices': [
        { index: 'logs', 'store.size': '400' },
        { index: '.kibana', 'store.size': '50' },
        { index: 'code', 'store.size': '150' },
      ],
    })
    const usage = await new OpenSearchClient(client, { url: 'https://os' }).storage()
    expect(usage).toEqual({ disk: { total: 1000, available: 250, used: 750 }, nodes: 3, indexBytes: 600, indexCount: 7, biggest: [{ name: 'logs', bytes: 400 }, { name: 'code', bytes: 150 }], problems: [] })
  })

  it('falls back to the allocation and index lists when cluster stats are refused, and says what it could not read', async () => {
    const { http: client, asked } = http({
      '/_cluster/stats': null,
      '/_cat/allocation': [
        { node: 'a', 'disk.used': '300', 'disk.avail': '700', 'disk.total': '1000' },
        { node: 'b', 'disk.used': '500', 'disk.avail': '500', 'disk.total': '1000' },
        { node: 'UNASSIGNED', 'disk.used': null, 'disk.avail': null, 'disk.total': null },
      ],
      '/_cat/indices': [{ index: 'logs', 'store.size': '90' }],
    })
    const usage = await new OpenSearchClient(client, { url: 'https://os' }).storage()
    expect(usage.disk).toEqual({ total: 2000, available: 1200, used: 800 })
    expect(usage.nodes).toBe(2)
    expect(usage.indexBytes).toBe(90)
    expect(usage.problems).toEqual([])
    expect(asked).toEqual(['/_cluster/stats', '/_cat/allocation', '/_cat/indices'])
    const none = await new OpenSearchClient(http({}).http, { url: 'https://os' }).storage()
    expect(none.disk).toBeUndefined()
    expect(none.problems.length).toBe(3)
  })
})

describe('how much a folder takes', () => {
  it('sums every file inside, however deep, and says the room on its drive', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-usage-'))
    try {
      await fs.mkdir(path.join(root, 'collections', 'a', 'segments'), { recursive: true })
      await fs.writeFile(path.join(root, 'raft_state.json'), 'x'.repeat(100))
      await fs.writeFile(path.join(root, 'collections', 'a', 'config.json'), 'y'.repeat(250))
      await fs.writeFile(path.join(root, 'collections', 'a', 'segments', 'seg'), Buffer.alloc(4096))
      const usage = await folderUsage(root)
      expect(usage).toMatchObject({ exists: true, bytes: 100 + 250 + 4096, files: 3, partial: false })
      if (usage.drive !== undefined) expect(usage.drive.total).toBeGreaterThan(usage.drive.available)
      expect((await folderUsage(path.join(root, 'missing'))).exists).toBe(false)
      expect((await folderUsage(root, 1)).partial).toBe(true)
    } finally {
      await fs.rm(root, { recursive: true, force: true })
    }
  })
})
