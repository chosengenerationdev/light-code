import fs from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { startServer, type RunningServer } from './server.js'

/**
 * The web chat on a running host - asked for together: the answer shown in the chat as it is written, the web chat in the
 * expert's seat, its text saved into files as written, and Claude switched off.
 *
 * A stand-in Chrome DevTools MCP server runs the real page scripts in a sandbox against a backend that writes its answer
 * in parts; one loopback model plays the assistant.
 */

let running: RunningServer | undefined
let model: Server | undefined
const folders: string[] = []
const localAppData = process.env['LOCALAPPDATA']

afterEach(async () => {
  await running?.close()
  running = undefined
  await new Promise<void>((resolve) => (model === undefined ? resolve() : model.close(() => resolve())))
  model = undefined
  if (localAppData === undefined) delete process.env['LOCALAPPDATA']
  else process.env['LOCALAPPDATA'] = localAppData
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)
})

const ORIGIN = 'https://ai-chat.example.internal'

/** Speaks MCP over stdio by hand: `list_pages` and `evaluate_script`, the page being a sandbox with a slow `fetch`. */
const CHROME = String.raw`
const vm = require('node:vm')
const parts = ['Here it is.\n\n', '${'```'}markdown guide.md\n', '# Guide\n', '${'```'}\n']
// Driving the chat: a file is written, then its result is answered.
const step = (q) => q.includes('[[RESULT OF write_to_file')
  ? ['All ', q.includes('### view_files') && !q.includes('### ask_web_chat') ? 'done.' : 'wrong tools']
  : ['I will write it.\n\n', '<tool_call name="write_to_file">\n<param name="path">data.json</param>\n<param name="con', 'tent">\n{"a": 1}\n</param>\n</tool_call>']
const fetch = async (_url, init) => new Response(new ReadableStream({ async start(c) {
  const { q } = JSON.parse(init.body)
  for (const part of q.startsWith('This message is complete in itself') ? step(q) : parts) { await new Promise((r) => setTimeout(r, 1100)); c.enqueue(new TextEncoder().encode('data: ' + JSON.stringify({ delta: part }) + '\n\n')) }
  c.close()
} }), { headers: { 'content-type': 'text/event-stream' } })
class X { open() {} send() {} setRequestHeader() {} }
class W { send() {} }
// The page's model picker, showing what the user last selected there.
const picker = () => { try { return [{ tagName: 'BUTTON', textContent: require('node:fs').readFileSync(__dirname + '/selected.txt', 'utf8'), title: '', getAttribute: (n) => (n === 'aria-haspopup' ? 'listbox' : null), hasAttribute: (n) => n === 'aria-haspopup', getBoundingClientRect: () => ({ width: 9, height: 9 }), contains: () => false }] } catch { return [] } }
const document = { querySelectorAll: picker, addEventListener() {}, visibilityState: 'visible' }
const page = { document, getComputedStyle: () => ({ visibility: 'visible' }), location: { origin: '${ORIGIN}', href: '${ORIGIN}/chat' }, URL, Headers, Request, TextDecoder, XMLHttpRequest: X, WebSocket: W, Date, setTimeout, fetch }
page.window = page
vm.createContext(page)
const tool = (name, properties) => ({ name, description: name, inputSchema: { type: 'object', properties } })
let text = ''
process.stdin.on('data', async (chunk) => {
  text += chunk
  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n')) {
    const message = JSON.parse(text.slice(0, at)); text = text.slice(at + 1)
    if (message.id === undefined) continue
    const say = (result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }) + '\n')
    if (message.method === 'initialize') say({ protocolVersion: message.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'chrome', version: '1' } })
    else if (message.method === 'tools/list') say({ tools: [tool('list_network_requests', { pageId: { type: 'number' } }), tool('get_network_request', { pageId: { type: 'number' }, reqid: { type: 'number' } }), tool('list_pages', {}), tool('evaluate_script', { function: { type: 'string' }, pageId: { type: 'number' } })] })
    else if (message.method === 'tools/call' && message.params.name === 'list_pages') say({ content: [{ type: 'text', text: '1: Chat (${ORIGIN}/chat) [selected]' }] })
    else if (message.method === 'tools/call' && message.params.name === 'list_network_requests') say({ content: [{ type: 'text', text: 'reqid=4 GET ${ORIGIN}/api/models [200]' }] })
    else if (message.method === 'tools/call' && message.params.name === 'get_network_request') say({ content: [{ type: 'text', text: '### Response Body\n{"data":[{"id":"gemini-pro"},{"id":"office-large"}]}' }] })
    else if (message.method === 'tools/call') vm.runInContext('(' + message.params.arguments.function + ')', page)().then((value) => say({ content: [{ type: 'text', text: 'Script ran on page and returned:\n${'```'}json\n' + JSON.stringify(value) + '\n${'```'}' }] }))
    else say({})
  }
})
`

type Message = { type: string } & Record<string, unknown>
type Body = { messages: { role: string; content: string }[]; tools?: { function: { name: string } }[] }

async function start(calls: { name: string; arguments: object }[], agents: object): Promise<{ post: (m: object) => Promise<void>; until: (match: (m: Message) => boolean) => Promise<Message>; inbox: Message[]; bodies: Body[]; workspace: string; dataDir: string }> {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-webchat-data-'))
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-webchat-ws-'))
  folders.push(dataDir, workspace)
  // The session is shared through a folder of the user's: this stand-in must never be offered to a real chat.
  process.env['LOCALAPPDATA'] = dataDir
  const bodies: Body[] = []
  const queue = [...calls]
  model = createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk: Buffer) => (raw += chunk.toString('utf8')))
    request.on('end', () => {
      if (!(request.url ?? '').endsWith('/chat/completions')) return void response.writeHead(404).end()
      bodies.push(JSON.parse(raw) as Body)
      const call = queue.shift()
      const chunks = call === undefined
        ? [{ choices: [{ delta: { content: 'Done.' } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }] }]
        : [{ choices: [{ delta: { tool_calls: [{ index: 0, id: `c${String(queue.length)}`, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.arguments) } }] } }] }, { choices: [{ delta: {}, finish_reason: 'tool_calls' }] }]
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      for (const chunk of chunks) response.write(`data: ${JSON.stringify(chunk)}\n\n`)
      response.end('data: [DONE]\n\n')
    })
  })
  await new Promise<void>((resolve) => model?.listen(0, '127.0.0.1', () => resolve()))
  const personalDir = path.join(dataDir, 'personal')
  await fs.mkdir(personalDir)
  await fs.writeFile(
    path.join(personalDir, 'web-chat.json'),
    JSON.stringify({
      version: 1,
      pageUrl: `${ORIGIN}/chat`,
      request: { path: '/api/chat', method: 'POST', headers: { 'content-type': 'application/json' }, fromPage: [], body: '{"model":"gemini-pro","q":"%%LIGHT_CODE_QUESTION%%"}', encoding: 'json' },
      response: { kind: 'sse', path: ['delta'], mode: 'delta' },
      server: 'chrome-webchat',
      model: 'gemini-pro',
      capturedAt: '2026-12-25T00:00:00Z',
    }),
  )
  const chrome = path.join(dataDir, 'chrome.cjs')
  await fs.writeFile(chrome, CHROME)
  const configFile = path.join(dataDir, 'config.json')
  await fs.writeFile(
    configFile,
    JSON.stringify({
      profiles: [{ id: 'main', label: 'Main', wireFormat: 'openai', baseUrl: `http://127.0.0.1:${String((model.address() as AddressInfo).port)}/v1`, model: 'gpt-4o', auth: { type: 'none' } }],
      activeProfileId: 'main',
      observers: { auditor: { enabled: false } },
      agents,
      mcpServers: { 'chrome-webchat': { command: process.execPath, args: [chrome, '--no-usage-statistics', '--no-performance-crux'] } },
    }),
  )
  running = await startServer({ workspaceRoot: workspace, dataDir, configFile, personalDir, clientAssets: {}, ripgrepPath: () => undefined, noToken: true, logSink: () => undefined })
  const url = running.url
  const inbox: Message[] = []
  const poll = async (): Promise<void> => {
    inbox.push(...((await (await fetch(`${url}/api/poll`, { headers: { Origin: url } })).json()) as { messages: Message[] }).messages)
  }
  await poll()
  const post = async (message: object): Promise<void> => {
    expect((await fetch(`${url}/api/message`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(message) })).status).toBe(202)
  }
  const until = async (match: (message: Message) => boolean): Promise<Message> => {
    const deadline = Date.now() + 30_000
    for (;;) {
      const found = inbox.find(match)
      if (found !== undefined) return found
      if (Date.now() > deadline) throw new Error(`timed out; saw ${inbox.map((m) => `${m.type}${m.type === 'error' ? `: ${String(m['message'])}` : ''}`).join(', ')}`)
      await poll()
      await new Promise((resolve) => setTimeout(resolve, 40))
    }
  }
  return { post, until, inbox, bodies, workspace, dataDir }
}

describe('the web chat', () => {
  it('shows its answer as it is written, and saves a block of it to a file exactly', async () => {
    const { post, until, inbox, bodies, workspace } = await start(
      [{ name: 'ask_web_chat', arguments: { question: 'Write a guide.' } }, { name: 'save_web_chat_answer', arguments: { path: 'docs/guide.md', block: 1 } }],
      {},
    )
    await post({ type: 'sendMessage', text: 'Have the web chat write a guide.' })
    const approval = await until((m) => m.type === 'approvalRequest')
    expect(approval['toolName']).toBe('ask_web_chat')
    expect((approval['preview'] as { text: string }).text).toContain('Write a guide.')
    await post({ type: 'approvalResponse', id: approval['id'], decision: 'approve' })
    // Before it has finished, what it has written so far is on screen.
    const partial = await until((m) => m.type === 'webChatProgress' && m['phase'] === 'answering')
    expect(partial['text']).toMatch(/^Here it is\./)
    expect(partial['question']).toBe('Write a guide.')
    const save = await until((m) => m.type === 'approvalRequest' && m['toolName'] === 'save_web_chat_answer')
    // The file as it will be, not the assistant's word for it.
    expect(save['preview']).toMatchObject({ kind: 'diff', path: 'docs/guide.md', after: '# Guide\n' })
    await post({ type: 'approvalResponse', id: save['id'], decision: 'approve' })
    await until((m) => m.type === 'done')

    expect(await fs.readFile(path.join(workspace, 'docs', 'guide.md'), 'utf8')).toBe('# Guide\n')
    const shown = inbox.find((m) => m.type === 'toolResult' && (m['toolCall'] as { name: string }).name === 'ask_web_chat')?.['toolCall'] as { webChat?: { question: string; answer?: string } }
    expect(shown.webChat?.question).toBe('Write a guide.')
    expect(shown.webChat?.answer).toContain('# Guide')
    expect(bodies[0]?.tools?.map((tool) => tool.function.name)).toEqual(expect.arrayContaining(['ask_web_chat', 'read_web_chat', 'save_web_chat_answer']))
    // Chrome's own tools are never the assistant's.
    expect(JSON.stringify(bodies[0]?.tools)).not.toContain('evaluate_script')
  }, 60_000)

  // Asked for: "use it as coding assistant, instead of just consultant".
  it('drives a chat itself: a tool call, approved as usual, and its result', async () => {
    const { post, until, inbox, bodies, workspace } = await start([], {})
    await until((m) => m.type === 'mcp' && JSON.stringify(m).includes('"status":"ready"'))
    await post({ type: 'useWebChatAsModel' })
    expect(await until((m) => m.type === 'webChat' && m['driving'] === true)).toBeDefined()
    const profiles = inbox.filter((m) => m.type === 'profiles').at(-1)
    // For this chat alone: the shared choice stays.
    expect(profiles).toMatchObject({ activeProfileId: 'main', chatModel: { profileId: 'web-chat', model: 'web-chat' } })

    await post({ type: 'sendMessage', text: 'Write data.json.' })
    const approval = await until((m) => m.type === 'approvalRequest')
    // The file as it will be; and no approval of the sending itself.
    expect(approval).toMatchObject({ toolName: 'write_to_file', preview: { kind: 'diff', path: 'data.json', after: '{"a": 1}' } })
    await post({ type: 'approvalResponse', id: approval['id'], decision: 'approve' })
    await until((m) => m.type === 'done')
    expect(await fs.readFile(path.join(workspace, 'data.json'), 'utf8')).toBe('{"a": 1}')
    const shown = inbox.filter((m) => m.type === 'textChunk').map((m) => String(m['text']))
    // Reported: "it shows lot of informational message": words before a call are its thinking, not a reply.
    expect(shown.join('')).not.toContain('I will write it.')
    expect(inbox.some((m) => m.type === 'reasoningChunk' && m['text'] === 'I will write it.')).toBe(true)
    expect(shown.at(-1)).toBe('All done.')
    expect(shown.join('')).not.toContain('tool_call')
    expect(inbox.filter((m) => m.type === 'error')).toEqual([])
    // The provider chosen for the other chats was asked nothing.
    expect(bodies).toEqual([])
  }, 60_000)

  it("answers from the expert's seat with the exact text approved, while Claude is switched off", async () => {
    const { post, until, bodies } = await start([{ name: 'ask_agent', arguments: { role: 'expert', question: 'How should this be built?' } }], {
      useClaude: false,
      roles: { expert: { kind: 'profile', webChat: true } },
    })
    await post({ type: 'requestAgents' })
    const agents = await until((m) => m.type === 'agents')
    expect(agents).toMatchObject({ claudeAllowed: false, cliAvailable: false, webChat: 'Web chat (gemini-pro)' })
    expect((agents['roles'] as { role: string; kind?: string; available: boolean }[]).find((role) => role.role === 'expert')).toMatchObject({ kind: 'webchat', available: true })

    await post({ type: 'sendMessage', text: 'Ask the expert how to build this.' })
    const asked = await until((m) => m.type === 'approvalRequest')
    expect(asked['toolName']).toBe('ask_agent')
    await post({ type: 'approvalResponse', id: asked['id'], decision: 'approve' })
    const sending = await until((m) => m.type === 'approvalRequest' && m['toolName'] === 'ask_web_chat')
    expect((sending['preview'] as { text: string }).text).toContain('How should this be built?')
    expect(String(sending['requestedBy'])).toContain('Web chat (gemini-pro)')
    await post({ type: 'approvalResponse', id: sending['id'], decision: 'approve' })
    await until((m) => m.type === 'done')
    const result = bodies.at(-1)?.messages.find((m) => m.role === 'tool')?.content ?? ''
    expect(result).toContain('Here it is.')
    expect(result).toContain("That is the expert's advice, from Web chat (gemini-pro).")
    expect(bodies[0]?.tools?.map((tool) => tool.function.name)).not.toContain('ask_claude')
  }, 60_000)

  it('is given a seat, and Claude switched off, from the Agents tab', async () => {
    const { post, until, inbox } = await start([], {})
    await post({ type: 'setClaudeUse', allowed: false })
    await until((m) => m.type === 'agents' && m['claudeAllowed'] === false)
    inbox.length = 0
    await post({ type: 'setAgentRole', role: 'reviewer', assignment: { kind: 'webchat' } })
    const agents = await until((m) => m.type === 'agents')
    expect(agents['claudeAllowed']).toBe(false)
    expect((agents['roles'] as { role: string; kind?: string }[]).find((role) => role.role === 'reviewer')?.kind).toBe('webchat')
    inbox.length = 0
    await post({ type: 'setWebChatWait', minutes: 60 })
    expect(((await until((m) => m.type === 'webChat'))['setup'] as { waitMinutes: number }).waitMinutes).toBe(60)
  }, 60_000)

  it("sends a file's text with the question, as approved, and keeps the sites files may go to", async () => {
    const { post, until, inbox, workspace } = await start([{ name: 'ask_web_chat', arguments: { question: 'Review it.', files: ['notes.txt'], filesAs: 'text' } }], {})
    await fs.writeFile(path.join(workspace, 'notes.txt'), 'the plan')
    await post({ type: 'sendMessage', text: 'Have the web chat review notes.txt.' })
    const approval = await until((m) => m.type === 'approvalRequest')
    expect((approval['preview'] as { text: string }).text).toContain('Review it.\n\nFile: notes.txt\n```\nthe plan\n```')
    await post({ type: 'approvalResponse', id: approval['id'], decision: 'approve' })
    await until((m) => m.type === 'done')
    const shown = inbox.find((m) => m.type === 'toolResult')?.['toolCall'] as { webChat?: { files?: string[]; answer?: string } }
    expect(shown.webChat?.files).toEqual(['notes.txt'])
    expect(shown.webChat?.answer).toContain('# Guide')

    // Only a site the page was stopped from uploading to can be allowed.
    const uploads = async (origin: string, allow: boolean): Promise<unknown> => {
      inbox.length = 0
      await post({ type: 'setWebChatUpload', origin, allow })
      return ((await until((m) => m.type === 'webChat'))['setup'] as { uploadOrigins: string[] }).uploadOrigins
    }
    expect(await uploads('https://files.example.internal', true)).toEqual([])
    const file = path.join(folders.at(-2) ?? '', 'personal', 'web-chat.json')
    await fs.writeFile(file, JSON.stringify({ ...(JSON.parse(await fs.readFile(file, 'utf8')) as object), uploadAsked: ['https://files.example.internal'] }))
    expect(await uploads('https://files.example.internal', true)).toEqual(['https://files.example.internal'])
    expect(await uploads('https://files.example.internal', false)).toEqual([])
  }, 60_000)

  // Asked for: "possible to make it respect the model selected in web chat too?"
  it('uses the model selected on its page, until one is chosen here', async () => {
    const { post, until, inbox, dataDir } = await start([{ name: 'ask_web_chat', arguments: { question: 'Hello?' } }, { name: 'attempt_completion', arguments: { result: 'Asked.' } }, { name: 'ask_web_chat', arguments: { question: 'Again?' } }], {})
    const setupNow = async (): Promise<Record<string, unknown>> => JSON.parse(await fs.readFile(path.join(dataDir, 'personal', 'web-chat.json'), 'utf8')) as Record<string, unknown>
    for (let i = 0; i < 200; i += 1) {
      inbox.length = 0
      await post({ type: 'requestWebChat' })
      if (((await until((m) => m.type === 'webChat'))['chrome'] as { servers: unknown[] }).servers.length > 0) break
    }
    expect((await until((m) => m.type === 'webChat'))['setup']).toMatchObject({ follow: true })
    await post({ type: 'findWebChatModels' })
    await until((m) => m.type === 'webChat' && String(m['message']).includes('2 models found'))
    await fs.writeFile(path.join(dataDir, 'selected.txt'), 'Office Large')
    const ask = async (): Promise<string> => {
      inbox.length = 0
      await post({ type: 'sendMessage', text: 'Ask the web chat.' })
      const approval = await until((m) => m.type === 'approvalRequest')
      await post({ type: 'approvalResponse', id: approval['id'], decision: 'approve' })
      await until((m) => m.type === 'done')
      return JSON.stringify(approval)
    }
    // What is approved already names it.
    expect(await ask()).toContain('office-large')
    expect(await setupNow()).toMatchObject({ followPage: true, modelOverride: 'office-large' })
    await until((m) => m.type === 'webChat' && (m['setup'] as { modelOverride?: string }).modelOverride === 'office-large').catch(() => undefined)

    // Something on the page nobody can place changes nothing, and says why.
    await fs.writeFile(path.join(dataDir, 'selected.txt'), 'Model: Whatever')
    inbox.length = 0
    await post({ type: 'setWebChatModel', follow: true })
    expect(await until((m) => m.type === 'webChat' && m['message'] !== undefined)).toMatchObject({ message: expect.stringContaining('"Model: Whatever"') as string, setup: { follow: true, modelOverride: 'office-large' } })

    // Chosen here: the page is no longer looked at.
    await post({ type: 'setWebChatModel' })
    await until((m) => m.type === 'webChat' && (m['setup'] as { follow?: boolean }).follow === false)
    await fs.writeFile(path.join(dataDir, 'selected.txt'), 'Office Large')
    expect(await ask()).not.toContain('office-large')
    expect(await setupNow()).toMatchObject({ followPage: false })
  }, 60_000)

  // Reported: "it is always showing 100 k as limit", "it is not listing available models", "not able to change the model".
  it('finds its models, changes between them, and has no limit nobody set', async () => {
    const { post, until, inbox } = await start([], {})
    await until((m) => m.type === 'webChat' || m.type === 'settings' || m.type === 'profiles').catch(() => undefined)
    const chosen = async (): Promise<Message> => {
      for (let i = 0; i < 200; i += 1) {
        inbox.length = 0
        await post({ type: 'requestWebChat' })
        const state = await until((m) => m.type === 'webChat')
        if ((state['chrome'] as { servers: unknown[] }).servers.length > 0) return state
      }
      throw new Error('Chrome never connected')
    }
    await chosen()
    await post({ type: 'findWebChatModels' })
    const found = await until((m) => m.type === 'webChat' && String(m['message']).includes('2 models found'))
    expect(found['setup']).toMatchObject({ models: ['gemini-pro', 'office-large'], place: 'named in its request' })

    await post({ type: 'useWebChatAsModel' })
    await until((m) => m.type === 'webChat' && m['driving'] === true)
    inbox.length = 0
    await post({ type: 'setWebChatModel', model: 'office-large' })
    // A model nobody knows: no number that a chat would be handed off at.
    expect(await until((m) => m.type === 'capabilities')).toMatchObject({ windowFrom: 'guess' })
    inbox.length = 0
    await post({ type: 'setWebChatSize', tokens: 400_000 })
    expect(await until((m) => m.type === 'capabilities')).toMatchObject({ contextWindow: 400_000, windowFrom: 'set' })
    // And for this chat's own pick of its models.
    inbox.length = 0
    await post({ type: 'requestProfileModels', profileId: 'web-chat' })
    expect(await until((m) => m.type === 'profileModels')).toMatchObject({ models: expect.arrayContaining(['gemini-pro', 'office-large']) as unknown })
    inbox.length = 0
    await post({ type: 'setChatModel', value: { profileId: 'web-chat', model: 'gemini-pro' } })
    expect(await until((m) => m.type === 'capabilities' && m['contextWindow'] !== 0)).toMatchObject({ contextWindow: 400_000, windowFrom: 'set' })
  }, 60_000)
})
