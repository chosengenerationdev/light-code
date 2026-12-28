import { describe, expect, it } from 'vitest'

import type { HttpClient } from '../platform/http.js'
import { JiraClient } from './jira.js'

/** The agentic workspace's queue: read whole, and an account called "Unassigned" found by exactly that name. */
function jiraWith(answer: (url: URL) => unknown): { jira: JiraClient; asked: URL[] } {
  const asked: URL[] = []
  const http: HttpClient = {
    async request(url) {
      const parsed = new URL(url)
      asked.push(parsed)
      const bytes = new TextEncoder().encode(JSON.stringify(answer(parsed)))
      return {
        status: 200,
        headers: {},
        text: async () => new TextDecoder().decode(bytes),
        json: async <T>() => JSON.parse(new TextDecoder().decode(bytes)) as T,
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(bytes)
            controller.close()
          },
        }),
      }
    },
  }
  return { jira: new JiraClient(http, { baseUrl: 'https://jira.test', token: 't' }), asked }
}

describe('reading the queue', () => {
  const all = Array.from({ length: 130 }, (_, i) => ({ key: `PAY-${String(i + 1)}`, fields: { summary: 's', status: { name: 'Ready' } } }))
  const page = (cap: number, total: boolean) => (url: URL) => {
    const start = Number(url.searchParams.get('startAt'))
    const size = Math.min(cap, Number(url.searchParams.get('maxResults')))
    return { issues: all.slice(start, start + size), ...(total ? { total: all.length } : {}) }
  }

  it('reads every page, even from a server that gives fewer than asked for', async () => {
    const { jira, asked } = jiraWith(page(50, true))
    const found = await jira.searchWithField('project = "PAY"', 300, undefined)
    expect(found.map((i) => i.key)).toEqual(all.map((i) => i.key))
    expect(asked.map((u) => u.searchParams.get('startAt'))).toEqual(['0', '50', '100'])
  })

  it('stops at the limit, and at a short page when there is no total', async () => {
    const limited = jiraWith(page(100, true))
    expect(await limited.jira.searchWithField('x', 5, undefined)).toHaveLength(5)
    expect(limited.asked).toHaveLength(1)
    const untold = jiraWith(page(100, false))
    expect(await untold.jira.searchWithField('x', 300, undefined)).toHaveLength(130)
    expect(untold.asked).toHaveLength(2)
  })

  it('finds an account called exactly "Unassigned"', async () => {
    const { jira } = jiraWith(() => [
      { name: 'nobody', displayName: 'Unassigned' },
      { name: 'unassigned.queue', displayName: 'Unassigned Queue Owner' },
    ])
    expect(await jira.unassignedAccounts()).toEqual(['nobody'])
  })
})
