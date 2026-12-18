import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

import { FetchHttpClient } from '../platform/http.js'
import { LocalQdrant } from '../platform/node/localQdrant.js'
import type { Embedder } from '../rag/embedder.js'
import { createVectorIndexWriter, createVectorSearcher } from '../rag/vectorStoreFactory.js'
import { historyCollection, pastAlerts, pruneAlertHistory, recordAlertHistory } from './alertHistory.js'

/**
 * A feed's alert history against Fire Code's bundled Qdrant, run for real (asked for: "maintain local history of alerts
 * using local qdrant"). The embedder is a stand-in; the store - filters, scores, deletes - is the real one. Runs where
 * `node scripts/fetch-qdrant.mjs` has put the exe in .qdrant-cache.
 */
const exe = path.join(__dirname, '../../../../.qdrant-cache/1.20.3/qdrant.exe')
const cleanup: Array<() => Promise<unknown>> = []
afterAll(async () => {
  for (const step of cleanup.reverse()) await step().catch(() => undefined)
})

const vectorOf = (t: string): number[] => {
  const s = t.toLowerCase()
  return [s.includes('disk') ? 1 : 0.01, s.includes('full') || s.includes('space') ? 1 : 0.01, s.includes('login') ? 1 : 0.01]
}
const embedder = {
  dimensions: 3,
  embedBatch: async (texts: readonly string[]) => texts.map(vectorOf),
  embed: async (text: string) => vectorOf(text),
} as unknown as Embedder

describe.skipIf(!existsSync(exe))('alert history in the real local Qdrant', () => {
  it('counts the same alert across days, finds alike ones, and prunes old days', async () => {
    const home = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-alert-history-'))
    cleanup.push(() => fs.rm(home, { recursive: true, force: true }))
    const http = new FetchHttpClient()
    const qdrant = new LocalQdrant({ exe, home, http, log: () => undefined, storageDir: () => undefined })
    cleanup.push(() => qdrant.stop())
    const { url, apiKey } = await qdrant.ensure()
    const connection = { url, password: apiKey, label: 'local' }
    const writer = createVectorIndexWriter(http, { kind: 'qdrant' }, connection)
    const searcher = createVectorSearcher(http, { kind: 'qdrant' }, connection)
    const now = Date.parse('2026-12-18T12:00:00Z')
    const options = { writer, searcher, embedder, collection: historyCollection('Ops'), threshold: 0.9, keepDays: 30, now }
    const day = (signature: string, d: string, count: number, title: string) => {
      const last = Date.parse(`${d}T03:00:00Z`)
      return { signature, day: d, count, first: last - 60_000, last, title, source: 'db1', severity: 'critical', text: title }
    }
    await recordAlertHistory(options, [day('s-disk', '2026-10-01', 2, 'Disk full on db1'), day('s-disk', '2026-12-16', 3, 'Disk full on db1')])
    await recordAlertHistory(options, [day('s-space', '2026-12-17', 4, 'No space left on disk'), day('s-login', '2026-12-17', 9, 'Login failures')])
    const answer = await recordAlertHistory(options, [day('s-disk', '2026-12-18', 1, 'Disk full on db1')])
    // The October day is past the 30 days kept, so not counted even before it is pruned.
    expect(answer['s-disk']).toMatchObject({ same: 3, similar: 1 })
    const past = await pastAlerts(options, { signature: 's-disk', source: 'db1', title: 'Disk full on db1', text: '' })
    expect(past.filter((p) => p.same).length).toBeGreaterThan(0)
    expect(past.some((p) => !p.same && p.title === 'No space left on disk')).toBe(true)
    expect(past.some((p) => p.title === 'Login failures')).toBe(false)
    expect(await pruneAlertHistory(writer, options.collection, 30, now)).toBe(1)
    expect((await writer.listPaths(options.collection)).sort()).toEqual(['alerts/s-disk/2026-12-16', 'alerts/s-disk/2026-12-18', 'alerts/s-login/2026-12-17', 'alerts/s-space/2026-12-17'])
  }, 120_000)
})
