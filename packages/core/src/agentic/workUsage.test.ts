import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import type { JiraClient } from '../atlassian/jira.js'
import type { BitbucketClient } from '../atlassian/bitbucket.js'
import type { HttpClient } from '../platform/http.js'
import type { Tool, ToolExecutionContext } from '../tools/types.js'
import type { FormAnswer } from '../tools/askUserForm.js'
import { createAgenticTools, tokenFieldId, verifyAgenticSetup, type WorkTokenReport } from './tools.js'
import type { AgenticConfig } from './workspace.js'
import { addUsage, compactUsageJson, describeUsage, summariseUsage, totalTokens, WorkUsageIndex, WorkUsageStore } from './workUsage.js'

const config: AgenticConfig = {
  jiraProject: 'PAY',
  who: 'meOrUnassigned',
  statuses: ['Ready for Work'],
  pollSeconds: 120,
  maxActive: 2,
  projectSkill: { name: 'how-we-work' },
  strategies: {},
  newValues: [],
  enhancementValues: [],
  bugValues: [],
  supportValues: [],
  tokenField: 'Tokens used',
  tokenDetailField: 'Token detail',
  repo: { project: 'PAY', repo: 'payments', host: 'git.example.com' },
}

describe('counting the tokens a piece of work took', () => {
  it('adds up by model and by agent, sub-agents and specialists included, and marks estimates', () => {
    let usage = addUsage(undefined, 'PAY-1', 'main', 'glm-5', { inputTokens: 1000, outputTokens: 200, cachedTokens: 600, estimated: false }, 1)
    usage = addUsage(usage, 'PAY-1', 'main', 'glm-5', { inputTokens: 500, outputTokens: 100, estimated: false }, 2)
    usage = addUsage(usage, 'PAY-1', 'Tester', 'qwen3-32b', { inputTokens: 300, outputTokens: 50, estimated: true }, 3)
    usage = addUsage(usage, 'PAY-1', 'sub: parser', 'glm-5', { inputTokens: 100, outputTokens: 10, estimated: false }, 4)
    const summary = summariseUsage(usage)
    expect(summary.total).toMatchObject({ inputTokens: 1900, outputTokens: 360, cachedTokens: 600, requests: 4, estimated: 1 })
    expect(summary.byModel['glm-5']).toMatchObject({ inputTokens: 1600, outputTokens: 310 })
    expect(summary.byAgent['Tester']).toMatchObject({ inputTokens: 300, models: ['qwen3-32b'] })
    expect(totalTokens(usage)).toBe(2260)
    const json = JSON.parse(compactUsageJson(usage)) as Record<string, unknown>
    expect(json['total']).toBe(2260)
    expect(Object.keys(json['models'] as object)).toEqual(['glm-5', 'qwen3-32b'])
    expect(Object.keys(json['agents'] as object)).toEqual(['main', 'Tester', 'sub: parser'])
    const text = describeUsage(usage)
    expect(text).toContain('Total: 2,260 tokens')
    expect(text).toContain('Tester (qwen3-32b): 350 (1 of 1 requests estimated)')
  })

  it('keeps counting across a restart, and forgets an issue once written', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-work-'))
    try {
      const file = path.join(dir, 'agentic-usage.json')
      const first = new WorkUsageStore(file)
      await Promise.all([1, 2, 3].map(() => first.record('PAY-2', 'main', 'glm-5', { inputTokens: 10, outputTokens: 1, estimated: false })))
      const again = new WorkUsageStore(file)
      expect(totalTokens((await again.get('PAY-2'))!)).toBe(33)
      await again.clear('PAY-2')
      expect(await new WorkUsageStore(file).get('PAY-2')).toBeUndefined()
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('writes the full record to OpenSearch as a new document and returns its id', async () => {
    const calls: { method: string; url: string; body: unknown }[] = []
    const http = {
      request: async (url: string, options: { method?: string; body?: string }) => {
        calls.push({ method: options.method ?? 'GET', url, body: options.body !== undefined ? JSON.parse(options.body) : undefined })
        const exists = calls.length === 1
        return { status: exists ? 400 : 201, text: async () => (exists ? JSON.stringify({ error: { type: 'resource_already_exists_exception' } }) : '{}') }
      },
    } as unknown as HttpClient
    const usage = addUsage(undefined, 'PAY-3', 'main', 'glm-5', { inputTokens: 5, outputTokens: 5, estimated: false })
    const id = await new WorkUsageIndex(http, { url: 'https://search.example.com/' }, 'light-code-work-pay', 'jsmith').write(usage, { project: 'pay' })
    expect(id).toMatch(/^light-code-work-pay\/PAY-3-\d+-[0-9a-f]{8}$/)
    expect(calls[1]!.method).toBe('PUT')
    expect(calls[1]!.url).toContain('/light-code-work-pay/_create/PAY-3-')
    expect(calls[1]!.body).toMatchObject({ key: 'PAY-3', by: 'jsmith', total: 10, models: ['glm-5'], agents: ['main'] })
  })
})

describe('the token fields in Jira', () => {
  const jira = {
    fields: async () => [
      { id: 'customfield_1', name: 'Tokens used', type: 'number', custom: 'com.atlassian.jira.plugin.system.customfieldtypes:float' },
      { id: 'customfield_2', name: 'Token detail', type: 'string', custom: 'com.atlassian.jira.plugin.system.customfieldtypes:textarea' },
      { id: 'customfield_3', name: 'Team', type: 'string', custom: 'com.atlassian.jira.plugin.system.customfieldtypes:select' },
    ],
  } as unknown as JiraClient

  it('takes a name or an id, and refuses a field of the wrong kind before any work is done', async () => {
    expect(await tokenFieldId(jira, 'tokens used', 'number')).toBe('customfield_1')
    expect(await tokenFieldId(jira, 'customfield_2', 'text')).toBe('customfield_2')
    await expect(tokenFieldId(jira, 'Token detail', 'number')).rejects.toThrow(/not a number field/)
    await expect(tokenFieldId(jira, 'Team', 'text')).rejects.toThrow(/not a text field/)
    await expect(tokenFieldId(jira, 'Nope', 'text')).rejects.toThrow(/no field called/)
  })

  it('Turn On checks them', async () => {
    const full = {
      ...jira,
      currentUser: async () => 'A Person',
      project: async () => ({ name: 'Payments', issueTypes: [] }),
      projectStatuses: async () => ['Ready for Work', 'In Progress'],
      site: () => 'https://three/',
      unassignedAccounts: async () => [],
      searchWithField: async () => [],
    } as unknown as JiraClient
    const bitbucket = { currentUser: async () => 'a.person', defaultBranch: async () => 'main', branchHead: async () => 'abc' } as unknown as BitbucketClient
    const result = await verifyAgenticSetup(
      {
        clients: { jira: async () => full, bitbucket: async () => bitbucket },
        skillProblem: async () => undefined,
        strategies: async () => ({ list: [], usable: false }),
        model: async () => ({ ok: true, detail: 'answers' }),
      },
      { ...config, tokenDetailField: 'Team' },
    )
    expect(result.checks.find((r) => r.id === 'tokenField')).toMatchObject({ ok: true })
    expect(result.checks.find((r) => r.id === 'tokenDetailField')).toMatchObject({ ok: false })
    expect(result.ok).toBe(false)
  })
})

describe('the done report', () => {
  function harness(report: WorkTokenReport | undefined, answer: FormAnswer | undefined) {
    const written: string[] = []
    const forms: { title: string; description?: string }[] = []
    const tools = createAgenticTools({
      channel: { onRequest: () => undefined, ask: async () => ({}) },
      context: () => ({ role: 'item', config, item: { key: 'PAY-4', summary: 's', type: 'Bug', status: 'In Progress', kind: 'bug', url: 'u' } }),
      clients: { jira: async () => ({}) as JiraClient, bitbucket: async () => ({}) as BitbucketClient },
      tester: () => false,
      strategies: async () => ({ list: [], usable: false }),
      openStrategyEditor: () => undefined,
      useStrategy: async () => undefined,
      workTokens: async () =>
        report === undefined
          ? undefined
          : {
              preview: report.preview,
              write: async () => {
                written.push('yes')
                return report.write()
              },
            },
    })
    const tool = tools.find((t) => t.name === 'agentic_report') as Tool
    const ctx = {
      ...(answer !== undefined
        ? {
            requestForm: async (form: { title: string; description?: string }) => {
              forms.push(form)
              return answer
            },
          }
        : {}),
    } as unknown as ToolExecutionContext
    return { written, forms, run: (outcome: string) => tool.execute({ key: 'PAY-4', outcome, summary: 'Merged.' }, ctx) }
  }
  const report = { preview: 'Total: 2,260 tokens\n- Tokens used: 2260', write: async () => 'Recorded 2,260 tokens on PAY-4.' }

  it('shows the values and writes them only when the user says yes', async () => {
    const yes = harness(report, { submitted: true, values: { write: true } })
    const result = await yes.run('done')
    expect(yes.forms[0]!.description).toContain('Tokens used: 2260')
    expect(yes.written).toEqual(['yes'])
    expect(String(result.content)).toContain('Recorded 2,260 tokens on PAY-4.')

    const no = harness(report, { submitted: true, values: { write: false } })
    expect(String((await no.run('done')).content)).toContain('chose not to record')
    expect(no.written).toEqual([])
  })

  it('asks nothing for other outcomes, or when no field is set', async () => {
    const review = harness(report, { submitted: true, values: { write: true } })
    await review.run('review')
    expect(review.forms).toEqual([])
    const none = harness(undefined, { submitted: true, values: { write: true } })
    await none.run('done')
    expect(none.forms).toEqual([])
  })
})
