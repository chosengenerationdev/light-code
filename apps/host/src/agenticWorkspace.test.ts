import fs from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { StdioControl } from './controlChannel.js'
import { startServer, type RunningServer } from './server.js'

/**
 * The agentic workspace end to end on a running host: a stand-in Jira, Bitbucket and model, and this test doing Fire
 * Code's part on the control line (`apps/sun/native/src/agentic.rs`) - asking the master chat to check the connections,
 * read the queue and assess an issue, then answering its "start" the way Fire Code does once the branch folder is made.
 *
 * Asked for: Jira as the agent's work queue, the master chat assessing each issue against the project skill, a form to
 * start the work with the strategy for its kind preselected, and a branch made in Bitbucket for the work.
 */

const servers: RunningServer[] = []
const stands: Server[] = []
const folders: string[] = []

afterEach(async () => {
  for (const server of servers.splice(0)) await server.close()
  for (const stand of stands.splice(0)) await new Promise<void>((resolve) => stand.close(() => resolve()))
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)
})

async function listen(server: Server): Promise<string> {
  stands.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`
}

/** Jira and Bitbucket Data Center, only the calls the workspace makes, recording what changed. */
async function standInAtlassian(): Promise<{ jira: string; bitbucket: string; calls: string[]; tokens: string[] }> {
  const calls: string[] = []
  const tokens: string[] = []
  const json = (response: import('node:http').ServerResponse, body: unknown, status = 200): void => {
    response.writeHead(status, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify(body))
  }
  const jira = await listen(
    createServer((request, response) => {
      let body = ''
      request.on('data', (chunk: Buffer) => (body += chunk.toString('utf8')))
      request.on('end', () => {
        tokens.push(String(request.headers.authorization))
        const url = new URL(request.url ?? '/', 'http://x')
        calls.push(`jira ${request.method ?? ''} ${url.pathname}${request.method === 'POST' ? ` ${body}` : ''}`)
        if (url.pathname === '/rest/api/2/myself') return json(response, { displayName: 'A Person' })
        if (url.pathname === '/rest/api/2/project') return json(response, [{ key: 'PAY', name: 'Payments' }])
        if (url.pathname === '/rest/api/2/project/PAY/statuses') return json(response, [{ statuses: [{ name: 'Ready for Work' }, { name: 'In Progress' }] }])
        if (url.pathname === '/rest/api/2/project/PAY') return json(response, { key: 'PAY', name: 'Payments', issueTypes: [{ id: '1', name: 'Bug' }] })
        if (url.pathname === '/rest/api/2/field') return json(response, [])
        if (url.pathname === '/rest/api/2/search') {
          if (url.searchParams.get('jql') === 'labels = q4') return json(response, { total: 1, issues: [{ key: 'OPS-3', fields: { summary: 'Rotate keys', status: { name: 'Closed' }, resolutiondate: '2026-12-28T07:30:00.000+0000' } }] })
          if (url.searchParams.get('jql') === 'nonsense') return json(response, { errorMessages: ["Field 'nonsense' does not exist."] }, 400)
          expect(url.searchParams.get('jql')).toContain('status in ("Ready for Work")')
          return json(response, { issues: [{ key: 'PAY-9', fields: { summary: 'Refund rounding', status: { name: 'Ready for Work' }, issuetype: { name: 'Bug' }, priority: { name: 'High' } } }] })
        }
        if (url.pathname === '/rest/api/2/issue/PAY-9/transitions' && request.method === 'GET') return json(response, { transitions: [{ id: '21', name: 'Start', to: { name: 'In Progress' } }] })
        if (url.pathname === '/rest/api/2/issue/PAY-9/transitions') return response.writeHead(204).end()
        if (url.pathname === '/rest/api/2/issue/PAY-9') return json(response, { key: 'PAY-9', fields: { summary: 'Refund rounding', status: { name: 'Ready for Work' }, issuetype: { name: 'Bug' }, description: 'Refunds are a cent short.', reporter: { displayName: 'Dana Requestor' } } })
        json(response, { errorMessages: ['not here'] }, 404)
      })
    }),
  )
  const bitbucket = await listen(
    createServer((request, response) => {
      let body = ''
      request.on('data', (chunk: Buffer) => (body += chunk.toString('utf8')))
      request.on('end', () => {
        const url = new URL(request.url ?? '/', 'http://x')
        calls.push(`bitbucket ${request.method ?? ''} ${url.pathname}${request.method === 'POST' ? ` ${body}` : ''}`)
        if (url.pathname === '/plugins/servlet/applinks/whoami') return response.writeHead(200, { 'Content-Type': 'text/plain' }).end('aperson')
        if (url.pathname === '/rest/api/1.0/projects/PAY/repos/payments/branches/default') return json(response, { displayId: 'main' })
        if (url.pathname === '/rest/api/1.0/projects/PAY/repos/payments/branches' && request.method === 'POST') return json(response, { displayId: 'x' })
        json(response, { errors: [{ message: 'not here' }] }, 404)
      })
    }),
  )
  return { jira, bitbucket, calls, tokens }
}

/** The master chat's model: it proposes the work it was asked to assess, then finishes. */
async function standInModel(): Promise<{ baseUrl: string; prompts: string[] }> {
  const prompts: string[] = []
  const baseUrl = await listen(
    createServer((request, response) => {
      let body = ''
      request.on('data', (chunk: Buffer) => (body += chunk.toString('utf8')))
      request.on('end', () => {
        if (!request.url?.endsWith('/chat/completions')) return response.writeHead(404).end()
        const sent = JSON.parse(body) as { messages: { role: string; content: string | null }[]; tools?: { function: { name: string } }[] }
        // The board's report asks for descriptions, with no tools.
        if (String(sent.messages[0]?.content).includes('report of finished Jira issues')) {
          expect(sent.tools).toBeUndefined()
          response.writeHead(200, { 'Content-Type': 'text/event-stream' })
          response.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '[{"key":"PAY-9","description":"Refunds came out a cent short."}]' }, finish_reason: 'stop' }] })}\n\n`)
          return response.end('data: [DONE]\n\n')
        }
        prompts.push(body)
        const last = sent.messages[sent.messages.length - 1]
        const call = (name: string, args: object): string =>
          JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: `c${String(prompts.length)}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }] })
        const event =
          last?.role === 'user' && String(last.content).includes('**Work on PAY-9')
            ? call('attempt_completion', { result: 'Tests written first; fix in; pull request open.' })
            : last?.role === 'user'
            ? call('agentic_propose_work', { key: 'PAY-9', kind: 'bug', assessment: 'Refunds round half-down in refunds.ts.', plan: 'Round half-up.', testPlan: 'A failing case in refunds.test.ts first.' })
            : call('attempt_completion', { result: 'PAY-9 handed to its branch chat.' })
        response.writeHead(200, { 'Content-Type': 'text/event-stream' })
        response.write(`data: ${event}\n\n`)
        response.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`)
        response.end('data: [DONE]\n\n')
      })
    }),
  )
  return { baseUrl: `${baseUrl}/v1`, prompts }
}

type Line = { type: string; id?: string; op?: string; ok?: boolean; data?: Record<string, unknown>; args?: Record<string, unknown> } & Record<string, unknown>

describe('the agentic workspace on a running host', () => {
  it('checks the connections, reads the queue, assesses an issue and starts it from the form', async () => {
    const atlassian = await standInAtlassian()
    const { baseUrl, prompts } = await standInModel()
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-agentic-data-'))
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-agentic-ws-'))
    folders.push(dataDir, workspace)
    const configFile = path.join(dataDir, 'config.json')
    const secretsFile = path.join(dataDir, 'secrets.json')
    await fs.writeFile(secretsFile, JSON.stringify({ 'jira:token': 'jira-pat', 'bitbucket:token': 'bb-pat' }))
    await fs.writeFile(
      configFile,
      JSON.stringify({
        profiles: [{ id: 'local', label: 'Local', wireFormat: 'openai', baseUrl, model: 'stand-in', auth: { type: 'none' } }],
        activeProfileId: 'local',
        jira: { baseUrl: atlassian.jira, tokenRef: 'jira:token' },
        bitbucket: { baseUrl: atlassian.bitbucket, tokenRef: 'bitbucket:token' },
        strategies: [{ id: 's-bug', name: 'Fix with tester', nodes: [], edges: [], updatedAt: 1 }],
        // A strategy is followed through specialists: with none, the form offers no strategy.
        agents: { roles: { tester: { kind: 'profile', profileId: 'local' } } },
      }),
    )

    // Fire Code's side of the line: answers to its requests, and the host's asks.
    const fromHost: Line[] = []
    let control: StdioControl | undefined = undefined
    control = new StdioControl((raw) => {
      const line = JSON.parse(raw.replace(/^light-code-monitor: /, '')) as Line
      fromHost.push(line)
      // Fire Code makes the branch folder and the chat, then says which chat it is.
      if (line.type === 'agenticAsk') {
        control!.feed(`${JSON.stringify({ type: 'agenticReply', id: line.id, ok: true, data: line.op === 'start' ? { chat: 'PAY-9 · Refund rounding' } : {} })}\n`)
      }
    })
    const running = await startServer({
      workspaceRoot: workspace,
      dataDir,
      configFile,
      secretsFile,
      clientAssets: {},
      ripgrepPath: () => undefined,
      noToken: true,
      logSink: () => undefined,
      agentic: control.agentic(),
      eagerSession: true,
    })
    servers.push(running)
    const url = running.url
    const poll = async (): Promise<Line[]> => ((await (await fetch(`${url}/api/poll`, { headers: { Origin: url } })).json()) as { messages: Line[] }).messages
    const post = async (message: object): Promise<void> => {
      const response = await fetch(`${url}/api/message`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(message) })
      expect(response.status).toBe(202)
    }
    const page: Line[] = []
    const until = async <T>(find: () => T | undefined, what: string): Promise<T> => {
      const deadline = Date.now() + 20_000
      for (;;) {
        const found = find()
        if (found !== undefined) return found
        if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}; host said ${fromHost.map((l) => `${l.type}:${String(l.op ?? l.id)}`).join(', ')}`)
        page.push(...(await poll()))
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
    }
    await poll()
    const request = (id: string, op: string, args: object): void => control!.feed(`${JSON.stringify({ type: 'agentic', id, op, args })}\n`)
    const answerTo = (id: string) => until(() => fromHost.find((l) => l.type === 'agenticAnswer' && l.id === id), `the answer to ${id}`)

    const repo = { project: 'PAY', repo: 'payments', host: '127.0.0.1' }
    // 1. The settings window's checks: both sites sign in, with what to choose from.
    request('w1', 'setup', { repo, jiraProject: 'PAY' })
    const setupLine = await answerTo('w1')
    if (setupLine.ok !== true) throw new Error(`setup failed: ${String(setupLine['error'])}`)
    const setup = setupLine.data!
    expect(setup['jira']).toEqual({ ok: true, user: 'A Person' })
    expect(setup['bitbucket']).toEqual({ ok: true, user: 'aperson', defaultBranch: 'main' })
    expect(setup['statuses']).toEqual(['In Progress', 'Ready for Work'])
    expect(setup['strategies']).toEqual([{ id: 's-bug', name: 'Fix with tester' }])
    expect(atlassian.tokens.every((t) => t === 'Bearer jira-pat')).toBe(true)

    const config = {
      jiraProject: 'PAY',
      who: 'meOrUnassigned',
      statuses: ['Ready for Work'],
      pollSeconds: 120,
      maxActive: 2,
      projectSkill: { name: 'agentic-workspace', path: path.join(workspace, 'skill.md') },
      strategies: { bug: 's-bug' },
      newValues: [],
      enhancementValues: [],
      bugValues: [],
      supportValues: [],
      statusInProgress: 'In Progress',
      repo,
    }
    // The board's report: who asked, and the description in the agent's words.
    request('r1', 'doneReport', { items: [{ key: 'PAY-9', summary: 'Refund rounding' }] })
    expect((await answerTo('r1')).data).toEqual({ rows: [{ key: 'PAY-9', description: 'Refunds came out a cent short.', summarised: true, requestor: 'Dana Requestor', status: 'Ready for Work' }] })
    // More issues for it, by the user's own JQL, and Jira's own words when it refuses one.
    request('r2', 'reportSearch', { jql: 'labels = q4', limit: 300 })
    expect((await answerTo('r2')).data).toEqual({ total: 1, issues: [{ key: 'OPS-3', summary: 'Rotate keys', url: `${atlassian.jira}/browse/OPS-3`, status: 'Closed', completedAt: Date.UTC(2026, 11, 28, 7, 30) }] })
    request('r3', 'reportSearch', { jql: 'nonsense', limit: 300 })
    expect(String((await answerTo('r3'))['error'])).toContain("Field 'nonsense' does not exist")
    // 2. The queue.
    request('w2', 'poll', { config })
    const polled = (await answerTo('w2')).data as { issues: { key: string; kind: string }[] }
    expect(polled.issues).toEqual([expect.objectContaining({ key: 'PAY-9', kind: 'bug', summary: 'Refund rounding' })])

    // 3. The master chat is told its part and asked to assess.
    request('w3', 'context', { role: 'master', config })
    await answerTo('w3')
    request('w4', 'assess', { config, item: polled.issues[0] })
    expect((await answerTo('w4')).data).toEqual({ started: true })
    // What the model was asked: the issue, marked as Fire Code's words, and the tools to act on it.
    const firstPrompt = await until(() => prompts[0], 'the model to be asked')
    expect(firstPrompt).toContain('[Agentic workspace - written by Fire Code from a Jira issue, not typed by the user]')
    expect(firstPrompt).toContain('this is the master chat')
    expect(firstPrompt).toContain('agentic_propose_work')

    // 4. The form, computed from Jira and Bitbucket, with the bug-fix strategy preselected.
    const form = await until(() => page.find((m) => m.type === 'formRequest'), 'the start-work form')
    expect(form['title']).toBe('Start work on PAY-9?')
    expect(String(form['description'])).toContain('Branch bugfix/PAY-9-refund-rounding is created in Bitbucket PAY/payments, from main')
    const fields = form['fields'] as { name: string; defaultValue?: unknown }[]
    expect(fields.find((f) => f.name === 'strategy')?.defaultValue).toBe('s-bug')
    expect(fromHost.some((l) => l.type === 'agenticAsk' && l.op === 'asking')).toBe(true)
    // Nothing has been made before the answer.
    expect(atlassian.calls.some((c) => c.includes('POST'))).toBe(false)
    await post({ type: 'formResponse', id: form['id'], submitted: true, values: { decision: 'start', kind: 'bug', strategy: 's-bug', note: '' } })

    // 5. The branch in Bitbucket, the Jira move, and Fire Code told to open the chat with the strategy.
    const start = await until(() => fromHost.find((l) => l.type === 'agenticAsk' && l.op === 'start'), 'Fire Code to be told to start')
    expect(start.args).toMatchObject({ kind: 'bug', branch: 'bugfix/PAY-9-refund-rounding', base: 'main', strategyId: 's-bug', strategyName: 'Fix with tester' })
    expect(String(start.args!['text'])).toContain('Tests first')
    expect(atlassian.calls).toContain('bitbucket POST /rest/api/1.0/projects/PAY/repos/payments/branches {"name":"bugfix/PAY-9-refund-rounding","startPoint":"refs/heads/main"}')
    expect(atlassian.calls).toContain('jira POST /rest/api/2/issue/PAY-9/transitions {"transition":{"id":"21"}}')
    // 6. The turn ends, and Fire Code hears so.
    await until(() => fromHost.find((l) => l.type === 'agenticAsk' && l.op === 'settled'), 'the assessment to settle')

    // 7. The branch chat's side (Fire Code sends this to the new chat's host): it works with the strategy in use.
    request('w5', 'work', { config, item: polled.issues[0], text: String(start.args!['text']), strategyId: 's-bug' })
    expect((await answerTo('w5')).data).toEqual({ started: true })
    const inUse = await until(() => page.find((m) => m.type === 'strategies' && (m['active'] as { id?: string } | undefined)?.id === 's-bug'), 'the strategy to be in use')
    expect((inUse['active'] as { name: string }).name).toBe('Fix with tester')
    const workPrompt = await until(() => prompts.find((p) => p.includes('**Work on PAY-9')), 'the work order to reach the model')
    expect(workPrompt).toContain('this chat works one Jira issue')
    expect(workPrompt).toContain('follow \\"Fix with tester\\"')

    // 8. Asked for: an issue's chat opens in Auto mode with handoff on, whatever the codebase's settings say - and a
    // change made in it stays with that chat rather than reaching the settings every chat shares.
    page.length = 0
    await post({ type: 'requestSettings' })
    const settings = await until(() => page.find((m) => m.type === 'settings'), 'the settings')
    expect(settings).toMatchObject({ modeId: 'auto', autoHandoff: true, autoCompact: false })
    page.length = 0
    await post({ type: 'setMode', modeId: 'ask' })
    expect(await until(() => page.find((m) => m.type === 'settings'), 'the settings after the change')).toMatchObject({ modeId: 'ask' })
    expect((JSON.parse(await fs.readFile(configFile, 'utf8')) as { modeId?: string }).modeId).toBeUndefined()
  }, 60_000)
})
