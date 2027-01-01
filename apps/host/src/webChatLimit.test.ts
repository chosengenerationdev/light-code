import fs from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { startServer, type RunningServer } from './server.js'

/**
 * A web chat with a length limit of its own, on a running host: its conversations hold only so much, and the one the setup was
 * captured in is already full. Asked for: "we should start a new session with it along with automatic handoff".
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

const CHROME = String.raw`
const vm = require('node:vm')
const fs = require('node:fs')
const LIMIT = 260000
const held = { abc: LIMIT - 10 }
const fetch = async (_url, init) => {
  const { q, conversation_id: id } = JSON.parse(init.body)
  held[id] = (held[id] || 0) + q.length
  const full = held[id] > LIMIT
  fs.appendFileSync(process.env.LC_LOG, JSON.stringify({ id, chars: q.length, full, note: q.includes('handing this work over') && !q.includes('### write_to_file'), handedOver: q.includes('# Handoff'), start: q.slice(0, 60) }) + '\n')
  if (full) return new Response('{"error":"This conversation is too long. Please start a new chat."}', { status: 400 })
  const text = q.includes('handing this work over') && !q.includes('### write_to_file') ? '## Goal\nFix the totals in invoice.py for every currency, keeping the API as it is.\n## Next steps\nRun the tests again and read the log from the start.' : 'Looked at it.'
  return new Response('data: ' + JSON.stringify({ delta: text }) + '\n\n', { headers: { 'content-type': 'text/event-stream' } })
}
class X { open() {} send() {} setRequestHeader() {} }
class W { send() {} }
const page = { location: { origin: '${ORIGIN}', href: '${ORIGIN}/chat' }, URL, Headers, Request, TextDecoder, XMLHttpRequest: X, WebSocket: W, Date, setTimeout, fetch }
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
    else if (message.method === 'tools/list') say({ tools: [tool('list_pages', {}), tool('evaluate_script', { function: { type: 'string' }, pageId: { type: 'number' } })] })
    else if (message.method === 'tools/call' && message.params.name === 'list_pages') say({ content: [{ type: 'text', text: '1: Chat (${ORIGIN}/chat) [selected]' }] })
    else if (message.method === 'tools/call') vm.runInContext('(' + message.params.arguments.function + ')', page)().then((value) => say({ content: [{ type: 'text', text: 'Script ran on page and returned:\n${'```'}json\n' + JSON.stringify(value) + '\n${'```'}' }] }), (error) => say({ isError: true, content: [{ type: 'text', text: String(error) }] }))
    else say({})
  }
})
`

type Message = { type: string } & Record<string, unknown>
type Asked = { id: string; chars: number; full: boolean; note: boolean; handedOver: boolean; start: string }
type Body = { messages: { role: string; content: string }[]; tools?: { function: { name: string } }[] }

async function start(calls: { name: string; arguments: object }[], extra: object): Promise<{ post: (m: object) => Promise<void>; until: (match: (m: Message) => boolean) => Promise<Message>; inbox: Message[]; bodies: Body[]; setup: () => Promise<Record<string, unknown>>; asked: () => Promise<Asked[]> }> {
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
      request: { path: '/api/chat', method: 'POST', headers: { 'content-type': 'application/json' }, fromPage: [], body: '{"conversation_id":"abc","model":"gemini-pro","q":"%%LIGHT_CODE_QUESTION%%"}', encoding: 'json' },
      response: { kind: 'sse', path: ['delta'], mode: 'delta' },
      server: 'chrome-webchat',
      model: 'gemini-pro',
      capturedAt: '2026-12-25T00:00:00Z',
    }),
  )
  const log = path.join(dataDir, 'asked.jsonl')
  const chrome = path.join(dataDir, 'chrome.cjs')
  await fs.writeFile(chrome, CHROME)
  const configFile = path.join(dataDir, 'config.json')
  await fs.writeFile(
    configFile,
    JSON.stringify({
      profiles: [{ id: 'main', label: 'Main', wireFormat: 'openai', baseUrl: `http://127.0.0.1:${String((model.address() as AddressInfo).port)}/v1`, model: 'gpt-4o', auth: { type: 'none' } }],
      activeProfileId: 'main',
      observers: { auditor: { enabled: false } },
      ...extra,
      mcpServers: { 'chrome-webchat': { command: process.execPath, args: [chrome, '--no-usage-statistics', '--no-performance-crux'], env: { LC_LOG: log } } },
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
  return {
    post,
    until,
    inbox,
    bodies,
    setup: async () => JSON.parse(await fs.readFile(path.join(personalDir, 'web-chat.json'), 'utf8')) as Record<string, unknown>,
    asked: async () => (await fs.readFile(log, 'utf8')).trim().split('\n').map((line) => JSON.parse(line) as Asked),
  }
}

describe('a full web chat', () => {
  it('starts a new conversation there for a new chat here, never using the full one', async () => {
    const { post, until, asked, setup, inbox } = await start([{ name: 'ask_web_chat', arguments: { question: 'Is this right?' } }], {})
    await until((m) => m.type === 'mcp' && JSON.stringify(m).includes('"status":"ready"'))
    await post({ type: 'sendMessage', text: 'Ask the web chat.' })
    const approval = await until((m) => m.type === 'approvalRequest')
    await post({ type: 'approvalResponse', id: approval['id'], decision: 'approve' })
    await until((m) => m.type === 'done')
    expect(JSON.stringify(inbox.find((m) => m.type === 'toolResult'))).toContain('Looked at it.')
    const sent = await asked()
    expect(sent).toHaveLength(1)
    expect(sent[0]?.id).not.toBe('abc')
    // Found to work, so every question renews it from now on.
    expect((await setup())['freshIds']).toEqual([{ path: ['conversation_id'], as: 'uuid' }])
  }, 60_000)

  const fill = async (extra: object): Promise<Awaited<ReturnType<typeof start>>> => {
    const host = await start([], extra)
    await host.until((m) => m.type === 'mcp' && JSON.stringify(m).includes('"status":"ready"'))
    await host.post({ type: 'useWebChatAsModel' })
    await host.until((m) => m.type === 'webChat' && m['driving'] === true)
    await host.post({ type: 'sendMessage', text: 'Fix the totals.' })
    await host.until((m) => m.type === 'done')
    // More than the web chat takes, and far less than the model is known for: only its refusal can tell.
    await host.post({ type: 'sendMessage', text: `Here is the log:\n${'2026-12-31 ERROR mismatch\n'.repeat(12_000)}` })
    return host
  }

  it('hands off to a new chat by itself while it drives, and carries on there', async () => {
    const { until, asked, inbox, setup } = await fill({ autoHandoff: true })
    const done = await until((m) => m.type === 'handoffProgress' && (m['phase'] === 'done' || m['phase'] === 'failed'))
    expect(done, JSON.stringify(done)).toMatchObject({ phase: 'done', continuing: true })
    const at = inbox.indexOf(done)
    await until((m) => m.type === 'done' && inbox.indexOf(m) > at)
    const restored = JSON.stringify(inbox.filter((m) => m.type === 'taskRestored').at(-1))
    expect(restored).toContain('# Handoff')
    expect(restored).toContain('Fix the totals.')
    const sent = await asked()
    // Every step in a conversation of its own, the refused ones included; the last is the new chat's.
    expect(sent.some((entry) => entry.id === 'abc')).toBe(false)
    expect(new Set(sent.map((entry) => entry.id)).size).toBe(sent.length)
    expect(sent.some((entry) => entry.full)).toBe(true)
    expect(sent.at(-1)).toMatchObject({ full: false, note: false, handedOver: true })
    // The length is remembered, so the next chat hands off before it is refused.
    const limits = (await setup())['limits'] as Record<string, number>
    expect(limits['web-chat']).toBeGreaterThan(30_000)
    expect(inbox.some((m) => m.type === 'error')).toBe(false)
  }, 90_000)

  // Asked for: "Make it respect automatic handoff check box".
  it('says so and waits when automatic handoff is not ticked', async () => {
    const { until, inbox } = await fill({})
    const error = await until((m) => m.type === 'error')
    expect(String(error['message'])).toContain('New chat with a handoff')
    expect(inbox.some((m) => m.type === 'handoffProgress')).toBe(false)
  }, 90_000)
})
