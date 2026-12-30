import { describe, expect, it } from 'vitest'

import type { JiraClient } from '../atlassian/jira.js'
import type { ChatMessage } from '../providers/types.js'
import { JiraClient as RealJira } from '../atlassian/jira.js'
import type { HttpClient } from '../platform/http.js'
import { buildDoneReport, parseDescriptions, searchForReport } from './doneReport.js'

const jira = (site: string, over: Partial<Record<'currentUser' | 'brief', unknown>> = {}): JiraClient =>
  ({
    site: () => site,
    currentUser: async () => 'A Person',
    brief: async (key: string) => ({ summary: `Title of ${key}`, description: `Long text of ${key}`, reporter: 'Dana Requestor' }),
    ...over,
  }) as unknown as JiraClient

const answer = async (messages: ChatMessage[]): Promise<string> => {
  const issues = JSON.parse(String(messages[1]?.content)) as { key: string }[]
  return `Here you are:\n\`\`\`json\n${JSON.stringify(issues.map((i) => ({ key: i.key, description: `Summary of ${i.key}` })))}\n\`\`\``
}
const items = (count: number) => Array.from({ length: count }, (_, i) => ({ key: `P-${String(i + 1)}`, summary: `s${String(i + 1)}` }))

describe('the report of finished issues', () => {
  it('gives every issue its summary and requestor, in the order asked, and asks for each text once', async () => {
    let calls = 0
    const ask = async (m: ChatMessage[]) => (calls++, answer(m))
    const report = await buildDoneReport(jira('one'), ask, items(20))
    expect(report.rows.map((r) => r.key)).toEqual(items(20).map((i) => i.key))
    expect(report.rows[0]).toEqual({ key: 'P-1', description: 'Summary of P-1', summarised: true, requestor: 'Dana Requestor' })
    expect(report.problem).toBeUndefined()
    expect(calls).toBe(3)
    await buildDoneReport(jira('one'), ask, items(20))
    expect(calls).toBe(3)
  })

  it('keeps the row of an issue Jira will not show, and of all when the model cannot be asked', async () => {
    const brief = async (key: string) => {
      if (key === 'P-2') throw new Error('gone')
      return { summary: 'Real title', description: '', reporter: undefined }
    }
    const report = await buildDoneReport(jira('two', { brief }), async () => Promise.reject(new Error('no model')), items(2))
    expect(report.rows).toEqual([
      { key: 'P-1', description: 'Real title', summarised: false },
      { key: 'P-2', description: 's2', summarised: false, problem: 'gone' },
    ])
    expect(report.problem).toContain('no model')
  })

  it('stops at a refused sign-in, without trying it for every issue', async () => {
    let reads = 0
    const refused = jira('three', { currentUser: async () => Promise.reject(new Error('401')), brief: async () => (reads++, {}) })
    await expect(buildDoneReport(refused, answer, items(5))).rejects.toThrow('401')
    expect(reads).toBe(0)
  })

  it('finds more issues by JQL as typed, page by page, with when Jira says each was resolved', async () => {
    const asked: URLSearchParams[] = []
    const http = {
      request: async (address: string) => {
        const query = new URL(address).searchParams
        asked.push(query)
        const start = Number(query.get('startAt'))
        const issues = Array.from({ length: Math.min(50, 120 - start) }, (_, i) => ({
          key: `OPS-${String(start + i + 1)}`,
          fields: { summary: 'x', status: { name: start + i === 0 ? 'Closed' : 'Open' }, resolutiondate: start + i === 0 ? '2026-12-28T15:30:00.000+0800' : null },
        }))
        const body = JSON.stringify({ total: 120, issues })
        return { status: 200, headers: {}, body: (async function* () { yield new TextEncoder().encode(body) })(), text: async () => body }
      },
    } as unknown as HttpClient
    const client = new RealJira(http, { baseUrl: 'https://jira.example.com', token: 't' } as never)
    const found = await searchForReport(client, '  labels = "q4" ORDER BY key ', 70)
    expect(asked.map((q) => [q.get('jql'), q.get('startAt')])).toEqual([['labels = "q4" ORDER BY key', '0'], ['labels = "q4" ORDER BY key', '50']])
    expect(found.total).toBe(120)
    expect(found.issues[0]).toEqual({ key: 'OPS-1', summary: 'x', url: 'https://jira.example.com/browse/OPS-1', status: 'Closed', completedAt: Date.UTC(2026, 11, 28, 7, 30) })
    expect(found.issues[1]).not.toHaveProperty('completedAt')
    await expect(searchForReport(client, ' ', 70)).rejects.toThrow('No JQL')
  })

  it('takes only the keys it asked about from a reply', () => {
    expect([...parseDescriptions('[{"key":"p-1","description":" a  b "},{"key":"X-9","description":"no"},{"key":"P-2"}]', ['P-1', 'P-2'])]).toEqual([['P-1', 'a b']])
    expect(parseDescriptions('Sorry, no.', ['P-1']).size).toBe(0)
  })
})
