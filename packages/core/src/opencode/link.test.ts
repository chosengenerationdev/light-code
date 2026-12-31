import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { HttpClient, HttpRequestOptions, HttpResponse } from '../platform/http.js'
import type { ProviderProfile } from '../providers/types.js'
import { buildOpenCodeLayer, openCodeProviderId } from './config.js'
import { OpenCodeLink, type OpenCodeSessionState, type OpenCodeStep } from './link.js'
import { findMcpSources, readMcpSource } from './mcpSources.js'
import { currentSession, toChatMessages, userTextOf, type OpenCodeMessage } from './server.js'

/** A stand-in for OpenCode's server: answers by path, and streams the given events once. */
function fakeOpenCode(events: object[], answers: Record<string, unknown> = {}): { http: HttpClient; calls: { url: string; options?: HttpRequestOptions }[] } {
  const calls: { url: string; options?: HttpRequestOptions }[] = []
  const respond = (status: number, text: string, body: ReadableStream<Uint8Array> | null = null): HttpResponse => ({
    status,
    headers: {},
    text: () => Promise.resolve(text),
    json: <T>() => Promise.resolve(JSON.parse(text) as T),
    body,
  })
  let streamed = false
  const http: HttpClient = {
    request(url, options) {
      calls.push({ url, ...(options !== undefined ? { options } : {}) })
      const route = new URL(url).pathname
      if (route === '/event') {
        if (streamed) return new Promise(() => undefined)
        streamed = true
        const text = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('')
        return Promise.resolve(
          respond(
            200,
            '',
            new ReadableStream({
              start(controller) {
                controller.enqueue(new TextEncoder().encode(text))
                controller.close()
              },
            }),
          ),
        )
      }
      if (route in answers) return Promise.resolve(respond(200, JSON.stringify(answers[route])))
      if (route === '/global/health') return Promise.resolve(respond(200, '{"healthy":true}'))
      if (route === '/session') return Promise.resolve(respond(200, '[]'))
      if (route === '/session/status') return Promise.resolve(respond(200, '{}'))
      if (route.endsWith('/todo')) return Promise.resolve(respond(200, '[]'))
      return Promise.resolve(respond(204, ''))
    },
  }
  return { http, calls }
}

async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 20))
  expect(check()).toBe(true)
}

describe('the OpenCode link', () => {
  it('follows the session the person works in: todos, model, size, and steps for the observers', async () => {
    const sid = 'ses_1'
    const { http } = fakeOpenCode([
      { type: 'session.status', properties: { sessionID: sid, status: { type: 'busy' } } },
      { type: 'todo.updated', properties: { sessionID: sid, todos: [{ content: 'Write the test', status: 'completed', priority: 'high' }, { content: 'Fix it', status: 'in_progress', priority: 'high' }] } },
      { type: 'message.part.updated', properties: { sessionID: sid, time: 1, part: { id: 'prt_r', type: 'reasoning', sessionID: sid, messageID: 'msg_a', text: 'thinking' } } },
      { type: 'message.part.updated', properties: { sessionID: sid, time: 1, part: { id: 'prt_t', type: 'text', sessionID: sid, messageID: 'msg_a', text: 'Done it.' } } },
      { type: 'message.part.updated', properties: { sessionID: sid, time: 2, part: { id: 'prt_x', type: 'tool', sessionID: sid, messageID: 'msg_a', callID: 'c1', tool: 'bash', state: { status: 'completed', input: { command: 'npm test' }, output: 'ok' } } } },
      {
        type: 'message.updated',
        properties: {
          sessionID: sid,
          info: { id: 'msg_a', sessionID: sid, role: 'assistant', providerID: 'firecode-gw', modelID: 'qwen3', time: { created: 1, completed: 2 }, tokens: { input: 1000, output: 50, reasoning: 0, cache: { read: 9000, write: 0 } } },
        },
      },
      // The same finished message again (OpenCode repeats updates): its tokens must not count twice.
      {
        type: 'message.updated',
        properties: {
          sessionID: sid,
          info: { id: 'msg_a', sessionID: sid, role: 'assistant', providerID: 'firecode-gw', modelID: 'qwen3', time: { created: 1, completed: 2 }, tokens: { input: 1000, output: 50, reasoning: 0, cache: { read: 9000, write: 0 } } },
        },
      },
      { type: 'session.error', properties: { sessionID: sid, error: { name: 'APIError', data: { message: 'maximum context length is 32768 tokens' } } } },
      { type: 'session.status', properties: { sessionID: sid, status: { type: 'idle' } } },
    ])
    const usage: unknown[] = []
    const failed: unknown[] = []
    const states: (OpenCodeSessionState | undefined)[] = []
    const steps: OpenCodeStep[] = []
    const idle: string[] = []
    const link = new OpenCodeLink(http, { onState: (s) => states.push(s && { ...s }), onStep: (s) => steps.push(s), onIdle: (s) => idle.push(s), onUsage: (u) => usage.push(u), onModelError: (f) => failed.push(f) })
    link.attach(4321)
    await until(() => idle.length === 1)
    link.detach()
    expect(link.session?.id).toBe(sid)
    expect(link.session?.todos.map((t) => t.status)).toEqual(['completed', 'in_progress'])
    expect(link.session?.model).toEqual({ providerID: 'firecode-gw', modelID: 'qwen3' })
    // The request's size: input and cache, which is what fills the window.
    expect(link.session?.contextTokens).toBe(10_000)
    expect(steps).toContainEqual({ kind: 'assistant', sessionId: sid, text: 'Done it.', reasoning: 'thinking' })
    expect(steps).toContainEqual({ kind: 'tool', sessionId: sid, callId: 'c1', tool: 'bash', input: { command: 'npm test' }, output: 'ok', failed: false })
    // Counted once, for the usage dashboard and the agentic issue's token record.
    expect(usage).toEqual([{ sessionId: sid, model: 'qwen3', providerID: 'firecode-gw', inputTokens: 10_000, outputTokens: 50, cachedTokens: 9000 }])
    // What the model's server said, by model: a refusal for length teaches its context limit.
    expect(failed).toEqual([{ sessionId: sid, providerID: 'firecode-gw', modelID: 'qwen3', error: 'maximum context length is 32768 tokens' }])
  })

  it('delivers into the current session, or a new one shown in the TUI, and never without OpenCode running', async () => {
    const { http, calls } = fakeOpenCode([], { '/session': [] })
    const link = new OpenCodeLink(http, {})
    await expect(link.deliver('hello')).rejects.toThrow(/not running/)
    link.attach(5555)
    await new Promise((resolve) => setTimeout(resolve, 50))
    const created = { id: 'ses_new' }
    ;(http as { request: HttpClient['request'] }).request = (url, options) => {
      calls.push({ url, ...(options !== undefined ? { options } : {}) })
      const route = new URL(url).pathname
      const body = route === '/session' && options?.method === 'POST' ? JSON.stringify(created) : ''
      return Promise.resolve({ status: body.length > 0 ? 200 : 204, headers: {}, text: () => Promise.resolve(body), json: () => Promise.resolve(JSON.parse(body)), body: null })
    }
    const sid = await link.deliver('Work order: KEY-1', { newSession: 'KEY-1' })
    link.detach()
    expect(sid).toBe('ses_new')
    const posted = calls.filter((c) => c.options?.method === 'POST').map((c) => [new URL(c.url).pathname, c.options?.body])
    expect(posted).toContainEqual(['/tui/select-session', JSON.stringify({ sessionID: 'ses_new' })])
    expect(posted).toContainEqual(['/session/ses_new/prompt_async', JSON.stringify({ parts: [{ type: 'text', text: 'Work order: KEY-1' }] })])
  })

  it('opens a new, empty session for the window\'s New session button and shows it in the TUI, sending nothing into it', async () => {
    const { http, calls } = fakeOpenCode([], { '/session': [] })
    const link = new OpenCodeLink(http, {})
    await expect(link.newSession()).rejects.toThrow(/not running/)
    link.attach(5556)
    await new Promise((resolve) => setTimeout(resolve, 50))
    ;(http as { request: HttpClient['request'] }).request = (url, options) => {
      calls.push({ url, ...(options !== undefined ? { options } : {}) })
      const route = new URL(url).pathname
      const body = route === '/session' && options?.method === 'POST' ? JSON.stringify({ id: 'ses_fresh' }) : ''
      return Promise.resolve({ status: body.length > 0 ? 200 : 204, headers: {}, text: () => Promise.resolve(body), json: () => Promise.resolve(JSON.parse(body)), body: null })
    }
    expect(await link.newSession()).toBe('ses_fresh')
    link.detach()
    const posted = calls.filter((c) => c.options?.method === 'POST').map((c) => new URL(c.url).pathname)
    expect(posted).toContain('/tui/select-session')
    expect(posted.some((p) => p.includes('prompt'))).toBe(false)
  })

  /*
   * Reported: choosing a model in the panel restarted OpenCode with `-m … -s <session>` and it came back on the old
   * model - its TUI takes the model of the session's last user message when it opens a session. The model is put on
   * the session as a silent message instead, and nothing is posted without a session (a fresh start uses `-m`).
   */
  it('puts a chosen model on the session as a silent, synthetic message carrying it', async () => {
    const sid = 'ses_m'
    const { http, calls } = fakeOpenCode([], { '/session': [{ id: sid, time: { created: 1, updated: 2 } }] })
    const link = new OpenCodeLink(http, {})
    expect(await link.chooseModel('p', 'm')).toBe(false)
    link.attach(6060)
    await until(() => link.session?.id === sid)
    expect(await link.chooseModel('firecode-gw', 'gemini-4-neon')).toBe(true)
    link.detach()
    const posted = calls.filter((c) => c.options?.method === 'POST').map((c) => [new URL(c.url).pathname, JSON.parse(String(c.options?.body)) as unknown])
    expect(posted).toContainEqual([
      `/session/${sid}/prompt_async`,
      { parts: [{ type: 'text', text: 'Model changed to gemini-4-neon from the Fire Code panel.', synthetic: true }], noReply: true, model: { providerID: 'firecode-gw', modelID: 'gemini-4-neon' } },
    ])
    expect(posted).toContainEqual([`/api/session/${sid}/model`, { model: { providerID: 'firecode-gw', id: 'gemini-4-neon' } }])
  })
})

describe('OpenCode sessions in our shape', () => {
  const messages: OpenCodeMessage[] = [
    { info: { id: 'm1', role: 'user', sessionID: 's' }, parts: [{ type: 'text', text: 'Fix the login at api.example.test' }, { type: 'text', text: 'injected', synthetic: true }] },
    {
      info: { id: 'm2', role: 'assistant', sessionID: 's' },
      parts: [
        { type: 'reasoning', text: 'look first' },
        { type: 'text', text: 'Reading it.' },
        { type: 'tool', callID: 'c1', tool: 'read', state: { status: 'completed', input: { filePath: 'src/login.ts' }, output: '1: code' } },
        { type: 'tool', callID: 'c2', tool: 'bash', state: { status: 'error', input: { command: 'npm test' }, error: 'exit 1' } },
      ],
    },
  ]
  it('keeps the person’s words, never synthetic text, and maps the tools the handoff facts read', () => {
    expect(userTextOf(messages)).toEqual(['Fix the login at api.example.test'])
    const chat = toChatMessages(messages)
    expect(chat[0]).toEqual({ role: 'user', content: 'Fix the login at api.example.test' })
    expect(chat[1]).toMatchObject({ role: 'assistant', content: 'Reading it.', reasoning: 'look first', toolCalls: [{ id: 'c1', name: 'read_file' }] })
    expect(JSON.parse((chat[1] as { toolCalls: { arguments: string }[] }).toolCalls[0]?.arguments ?? '{}')).toMatchObject({ path: 'src/login.ts' })
    expect(chat[2]).toEqual({ role: 'tool', toolCallId: 'c1', content: '1: code' })
    expect(chat[3]).toMatchObject({ toolCalls: [{ name: 'execute_command' }] })
    expect(chat[4]).toEqual({ role: 'tool', toolCallId: 'c2', content: 'Error: exit 1' })
  })

  it('picks the busy session, else the latest top-level one, and never a sub-agent’s', () => {
    const sessions = [
      { id: 'a', time: { updated: 5 } },
      { id: 'b', time: { updated: 9 }, parentID: 'a' },
      { id: 'c', time: { updated: 7 } },
    ]
    expect(currentSession(sessions, {})?.id).toBe('c')
    expect(currentSession(sessions, { a: { type: 'busy' } })?.id).toBe('a')
    expect(currentSession(sessions, { b: { type: 'busy' } })?.id).toBe('c')
  })
})

describe('the layer offers every model a provider lists, and the chosen one', () => {
  const profile = { id: 'gw', label: 'Gateway', wireFormat: 'openai', baseUrl: 'https://gw.example.test/v1', model: 'qwen3', auth: { type: 'apiKey', apiKeyRef: 'profile:gw:apiKey' } } as ProviderProfile
  it('adds the listed models and the default model', () => {
    const layer = buildOpenCodeLayer({ relayCommand: ['r'], instructionsPath: 'i', skillPaths: [], profiles: [profile], listedModels: { gw: ['qwen3', 'glm-5', 'gemma-4'] }, model: `${openCodeProviderId(profile)}/glm-5` })
    const provider = (layer.config['provider'] as Record<string, { models: Record<string, unknown> }>)[openCodeProviderId(profile)]
    expect(Object.keys(provider?.models ?? {})).toEqual(['qwen3', 'glm-5', 'gemma-4'])
    expect(layer.config['model']).toBe('firecode-gw/glm-5')
    // Still no secret in the file.
    expect(JSON.stringify(layer.config)).not.toContain('sk-')
  })
})

describe('MCP servers set up elsewhere', () => {
  it('finds Light Code, Fire Code and VS Code setups and reads each shape', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'lc-mcp-sources-'))
    const appData = path.join(root, 'Roaming')
    const local = path.join(root, 'Local')
    const vsc = path.join(appData, 'Code', 'User', 'globalStorage', 'chosengeneration.light-code-vscode')
    mkdirSync(vsc, { recursive: true })
    writeFileSync(path.join(vsc, 'config.json'), JSON.stringify({ mcpServers: { jira: { command: 'npx', args: ['-y', 'jira-mcp@1.0.0'], env: { TOKEN: '${secret:jira}' } } } }))
    writeFileSync(path.join(appData, 'Code', 'User', 'mcp.json'), JSON.stringify({ servers: { docs: { type: 'http', url: 'https://mcp.example.test/mcp', headers: { Authorization: 'Bearer ${input:token}' } } } }))
    const fireCodeConfig = path.join(local, 'fire-code', 'projects', 'p1', 'config.json')
    mkdirSync(path.dirname(fireCodeConfig), { recursive: true })
    writeFileSync(fireCodeConfig, JSON.stringify({ mcpServers: { db: { command: 'db-mcp' } } }))
    writeFileSync(path.join(local, 'fire-code', 'state.json'), JSON.stringify({ projects: [{ name: 'payments', configFile: fireCodeConfig }] }))
    const sources = findMcpSources({ APPDATA: appData, LOCALAPPDATA: local })
    expect(sources.map((s) => s.label)).toEqual(['Light Code in VS Code', 'VS Code (mcp.json)', 'Fire Code - payments'])
    const [light, vscode, fire] = sources.map((s) => readMcpSource(s))
    expect(light?.[0]).toMatchObject({ name: 'jira', summary: 'npx -y jira-mcp@1.0.0', unresolvable: [] })
    expect(vscode?.[0]).toMatchObject({ name: 'docs', unresolvable: ['${input:token}'] })
    expect(fire?.[0]?.name).toBe('db')
  })
})
