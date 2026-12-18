import { describe, expect, it } from 'vitest'
import type { Embedder } from '../rag/embedder.js'
import type { VectorDocument, VectorIndexWriter, VectorMatch, VectorSearchOptions, VectorSearcher } from '../rag/vectorStore.js'
import { historyCollection, historyText, pastAlerts, pruneAlertHistory, recordAlertHistory } from './alertHistory.js'
import type { HistoryDay } from './alertHistory.js'

/** An in-memory store scoring by cosine, filtering `project` in the "engine" as every backend does. */
function memoryStore() {
  const points = new Map<string, VectorDocument>()
  const cosine = (a: readonly number[], b: readonly number[]) => {
    let dot = 0
    let na = 0
    let nb = 0
    for (let i = 0; i < a.length; i += 1) {
      dot += a[i]! * b[i]!
      na += a[i]! ** 2
      nb += b[i]! ** 2
    }
    return dot / Math.sqrt(na * nb)
  }
  const writer = {
    kind: 'qdrant',
    ensureCollection: async () => undefined,
    upsert: async (_c: string, docs: readonly VectorDocument[]) => {
      for (const d of docs) points.set(d.id, d)
    },
    deleteByPaths: async (_c: string, paths: readonly string[]) => {
      for (const [id, d] of points) if (paths.includes(d.path)) points.delete(id)
    },
    listPaths: async () => [...points.values()].map((d) => d.path),
  } as unknown as VectorIndexWriter
  const searcher: VectorSearcher = {
    kind: 'qdrant',
    label: 'local',
    searchByVector: async (_c: string, vector: readonly number[], options: VectorSearchOptions): Promise<VectorMatch[]> =>
      [...points.values()]
        .filter((d) => options.project === undefined || options.project.names.includes(d.project ?? ''))
        .map((d) => ({ id: d.id, score: cosine(vector, d.vector), text: d.text, path: d.path, ...(d.project !== undefined ? { project: d.project } : {}) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, options.size),
  }
  return { points, writer, searcher }
}

/** Embeds by a few telling words, so "disk full" texts are alike and others are not. */
const counter = { calls: 0 }
const embedder = {
  dimensions: 3,
  get calls() {
    return counter.calls
  },
  async embedBatch(texts: readonly string[]) {
    counter.calls += texts.length
    return texts.map(vectorOf)
  },
  async embed(text: string) {
    return vectorOf(text)
  },
} as unknown as Embedder & { calls: number }
function vectorOf(text: string): number[] {
  const t = text.toLowerCase()
  return [t.includes('disk') ? 1 : 0.01, t.includes('full') || t.includes('space') ? 1 : 0.01, t.includes('login') ? 1 : 0.01]
}

const day = (signature: string, d: string, count: number, last: number, title = 'Disk full on db1'): HistoryDay => ({
  signature,
  day: d,
  count,
  first: last - 3_600_000,
  last,
  title,
  source: 'db1',
  severity: 'critical',
  text: `${title} at 02:14, 97% used`,
})

describe('a feed\'s alert history in a vector store', () => {
  const now = Date.parse('2026-12-18T12:00:00Z')

  it('says how often the same alert came before, counting earlier days and earlier today but never this batch', async () => {
    const { writer, searcher } = memoryStore()
    const options = { writer, searcher, embedder, collection: historyCollection('Ops'), threshold: 0.9, keepDays: 30, now }
    // Two days ago three times, yesterday once - recorded as Fire Code would have.
    await recordAlertHistory(options, [day('s-disk', '2026-12-16', 3, Date.parse('2026-12-16T02:14:00Z'))])
    await recordAlertHistory(options, [day('s-disk', '2026-12-17', 1, Date.parse('2026-12-17T02:10:00Z'))])
    // Today: twice already, then a batch bringing today's count to five.
    await recordAlertHistory(options, [day('s-disk', '2026-12-18', 2, Date.parse('2026-12-18T01:00:00Z'))])
    const answer = await recordAlertHistory(options, [day('s-disk', '2026-12-18', 5, Date.parse('2026-12-18T11:00:00Z'))])
    expect(answer['s-disk']).toMatchObject({ same: 6, more: false, last: Date.parse('2026-12-18T01:00:00Z') })
    expect(answer['s-disk']?.first).toBe(Date.parse('2026-12-16T01:14:00Z'))
  })

  it('counts an alert worded alike, but not the same, as similar - and keeps one point per alert and day', async () => {
    const { writer, searcher, points } = memoryStore()
    const options = { writer, searcher, embedder, collection: 'c', threshold: 0.9, keepDays: 30, now }
    await recordAlertHistory(options, [day('s-space', '2026-12-17', 4, Date.parse('2026-12-17T03:00:00Z'), 'No space left on disk')])
    await recordAlertHistory(options, [day('s-login', '2026-12-17', 9, Date.parse('2026-12-17T03:00:00Z'), 'Login failures on api')])
    const answer = await recordAlertHistory(options, [day('s-disk', '2026-12-18', 1, now)])
    expect(answer['s-disk']).toMatchObject({ same: 0, similar: 1 })
    expect(points.size).toBe(3)
    // The window's History: the alike one, with its own count and title.
    const past = await pastAlerts(options, { signature: 's-disk', source: 'db1', title: 'Disk full on db1', text: '' })
    expect(past.map((p) => [p.title, p.same])).toEqual([
      ['Disk full on db1', true],
      ['No space left on disk', false],
    ])
  })

  it('embeds each alert once per batch however often it fired, and leaves numbers out of what it embeds', async () => {
    const { writer, searcher } = memoryStore()
    const before = embedder.calls
    await recordAlertHistory({ writer, searcher, embedder, collection: 'c', threshold: 0.9, keepDays: 30, now }, [day('s', '2026-12-17', 1, now - 86_400_000), day('s', '2026-12-18', 7, now)])
    expect(embedder.calls - before).toBe(1)
    expect(historyText({ source: 'db1', title: 'Disk 97% full', text: 'at 02:14' })).toBe('db#\nDisk #% full\nat #:#')
  })

  it('removes days older than kept', async () => {
    const { writer, searcher, points } = memoryStore()
    const options = { writer, searcher, embedder, collection: 'c', threshold: 0.9, keepDays: 30, now }
    await recordAlertHistory(options, [day('s', '2026-10-01', 1, Date.parse('2026-10-01T00:00:00Z')), day('s', '2026-12-17', 1, now - 86_400_000)])
    expect(await pruneAlertHistory(writer, 'c', 30, now)).toBe(1)
    expect([...points.values()].map((p) => p.path)).toEqual(['alerts/s/2026-12-17'])
  })
})
