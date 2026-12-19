import { describe, expect, it } from 'vitest'

import { groupIncidents, summarisePrecedents } from './alertAnalysis.js'
import { alertSignature } from './alertIdentity.js'
import { alikeByMeaning, knownMeanings, meaningsCollection, rememberMeanings, type MeaningsStore } from './alertMeanings.js'
import { createAlertActionTool, createAlertReadTools, ALERT_READ_TOOL_NAMES } from './alertTools.js'
import { leaveAlertQuestion, type AgentAlert } from './alertAgent.js'
import type { AlertActionRecord } from './history.js'

const minute = 60_000

describe('incidents', () => {
  it('groups a burst from one source and starts again after the gap', () => {
    const at = Date.UTC(2026, 11, 19, 2, 0)
    const incidents = groupIncidents([
      { id: 'a', at, title: 'Disk 91% full on db1', source: 'db1', severity: 'warning' },
      { id: 'b', at: at + 3 * minute, title: 'Disk 95% full on db1', source: 'DB1', severity: 'critical' },
      { id: 'c', at: at + 5 * minute, title: 'Replication lag 40 s', source: 'db1', severity: 'warning' },
      { id: 'd', at: at + 60 * minute, title: 'Disk 97% full on db1', source: 'db1', severity: 'critical' },
      { id: 'e', at: at + 4 * minute, title: 'Queue depth 1,204', source: 'mq', severity: 'warning' },
    ])
    expect(incidents.map((i) => i.count)).toEqual([1, 3, 1])
    const burst = incidents.find((i) => i.count === 3)!
    // The two disk alerts are one kind: the numbers are not what tells alerts apart.
    expect(burst.kinds).toEqual([
      { signature: alertSignature({ title: 'Disk 91% full on db1', source: 'db1' }), title: 'Disk 91% full on db1', severity: 'warning', count: 2 },
      expect.objectContaining({ title: 'Replication lag 40 s', count: 1 }),
    ])
    expect(burst.docs).toEqual(['a', 'b', 'c'])
  })
})

describe('what was done before', () => {
  const action = (over: Partial<AlertActionRecord>): AlertActionRecord => ({ feed: 'f', doc: 'd1', key: 'k', action: 'dismiss', at: 1_000, by: 'Ann Lee (alee)', byId: 'alee', ...over })
  it('counts people and agents apart, and names an agent decision a person reversed', () => {
    const summary = summarisePrecedents([
      action({ action: 'dismiss', agent: true, by: "Ann Lee's agent (alee)", comment: 'information only', at: 1_000 }),
      action({ action: 'restore', by: 'Raj Patel (rpatel)', byId: 'rpatel', at: 1_600 }),
      action({ doc: 'd2', action: 'acknowledge', at: 2_000 }),
      // Reversed more than a week later: not an override.
      action({ doc: 'd3', action: 'snooze', agent: true, at: 3_000 }),
      action({ doc: 'd3', action: 'unsnooze', at: 3_000 + 8 * 86_400 }),
    ])
    expect(summary.total).toBe(5)
    expect(summary.byAction['dismiss']).toEqual({ people: 0, agents: 1 })
    expect(summary.byAction['restore']).toEqual({ people: 1, agents: 0 })
    expect(summary.overridden).toEqual([{ agentAction: 'dismiss', agentComment: 'information only', reversedBy: 'Raj Patel (rpatel)', reversal: 'restore', at: 1_600 }])
    expect(summary.recent[0]!.action).toBe('unsnooze')
  })
})

describe('the meanings cache', () => {
  function fakeStore(): MeaningsStore & { docs: Map<string, { path: string; text: string; vector: number[] }>; embedded: string[] } {
    const docs = new Map<string, { path: string; text: string; vector: number[] }>()
    const embedded: string[] = []
    // A toy embedding: which of a few words the text holds, so "disk" alerts are near each other.
    const vec = (t: string): number[] => ['disk', 'full', 'space', 'queue'].map((w) => (t.toLowerCase().includes(w) ? 1 : 0))
    return {
      docs,
      embedded,
      embedder: {
        embed: async (t: string) => (embedded.push(t), vec(t)),
        embedBatch: async (ts: string[]) => ts.map((t) => (embedded.push(t), vec(t))),
      } as unknown as MeaningsStore['embedder'],
      writer: {
        ensureCollection: async () => undefined,
        upsert: async (_c: string, list: { id: string; path: string; text: string; vector: number[] }[]) => {
          for (const d of list) docs.set(d.id, d)
        },
        listPaths: async () => [...docs.values()].map((d) => d.path),
      } as unknown as MeaningsStore['writer'],
      searcher: {
        searchByVector: async (_c: string, v: number[], o: { size: number }) =>
          [...docs.values()]
            .map((d) => ({ path: d.path, text: d.text, score: d.vector.reduce((s, x, i) => s + x * (v[i] ?? 0), 0) }))
            .sort((a, b) => b.score - a.score)
            .slice(0, o.size),
      } as unknown as MeaningsStore['searcher'],
    }
  }

  it('embeds each kind once, and finds alike kinds worded differently - never the alert itself', async () => {
    const store = fakeStore()
    const known = await knownMeanings(store, 'Prod alerts')
    const added = await rememberMeanings(store, 'Prod alerts', [
      { title: 'Disk 91% full on db1', source: 'db1', severity: 'warning' },
      { title: 'Disk 95% full on db1', source: 'db1', severity: 'critical' },
      { title: 'No space left on device /data', source: 'db1', severity: 'critical' },
      { title: 'Queue depth 1,204', source: 'mq', severity: 'warning' },
    ], known)
    expect(added).toBe(3)
    expect(await rememberMeanings(store, 'Prod alerts', [{ title: 'Disk 99% full on db1', source: 'db1' }], known)).toBe(0)
    expect(meaningsCollection('Prod alerts')).toBe('light-code-alert-meanings-prod-alerts')
    const alike = await alikeByMeaning(store, 'Prod alerts', { title: 'Disk 97% full on db1', source: 'db1' }, 2)
    expect(alike.map((a) => a.title)).toEqual(['No space left on device /data', 'Queue depth 1,204'])
    expect(alike.some((a) => a.signature === alertSignature({ title: 'Disk 1% full on db1', source: 'db1' }))).toBe(false)
  })
})

describe('the alert tools', () => {
  it('reads with six read tools and acts only through an always-asking edit tool that shows each alert', async () => {
    const access = { feeds: async () => [], client: async () => { throw new Error('none') }, team: async () => undefined } as unknown as Parameters<typeof createAlertReadTools>[0]
    const read = createAlertReadTools(access)
    expect(read.map((t) => t.name)).toEqual([...ALERT_READ_TOOL_NAMES])
    expect(read.every((t) => t.group === 'read')).toBe(true)
    const asked: [string, Record<string, unknown>][] = []
    const tool = createAlertActionTool(async (op, args) => {
      asked.push([op, args])
      return op === 'alertDescribe' ? { alerts: [{ doc: 'd1', title: 'Disk full', source: 'db1', severity: 'critical', at: Date.UTC(2026, 11, 19, 2, 0) }] } : { changed: 1, missing: ['d9'] }
    })
    expect(tool.group).toBe('edit')
    expect(tool.alwaysAsk).toBe(true)
    const preview = await tool.preview!({ feed: 'Prod', docs: ['d1', 'd9'], action: 'dismiss', comment: 'handled in the incident call' }, {} as never)
    expect(preview).toEqual({ kind: 'text', text: expect.stringContaining('2026-12-19') })
    const text = (preview as { text: string }).text
    expect(text).toContain('"Disk full" (db1, critical)')
    expect(text).toContain('d9: not among the alerts')
    expect(text).toContain('Comment: handled in the incident call')
    const done = await tool.execute({ feed: 'Prod', docs: ['d1', 'd9'], action: 'dismiss' }, {} as never)
    expect(done.content).toBe('Done: 1 alert(s) changed; not kept here: d9.')
    expect(asked.map(([op]) => op)).toEqual(['alertDescribe', 'alertAct'])
  })
})

describe('the decision model is asked about every change', () => {
  const alert: AgentAlert = { key: 'k', title: 'Nightly load finished', severity: 'info', level: 'information (blue)', source: 'etl', at: '2026-12-19T02:00:00Z', text: 'Loaded 1,204 rows.' }
  it('asks whether information really needs nobody, and a problem whether it is safe to leave', () => {
    const info = leaveAlertQuestion(alert, { key: 'k', action: 'dismiss', comment: 'success message' }, false)
    expect(info.kind).toBe('yesno')
    expect(info.question).toContain('really only information')
    const problem = leaveAlertQuestion({ ...alert, level: 'failing (red)' }, { key: 'k', action: 'acknowledge', comment: 'known' }, true)
    expect(problem.question).toContain('reports a problem')
    expect(JSON.stringify(problem.inputs)).toContain('"reason":"known"')
  })
})
