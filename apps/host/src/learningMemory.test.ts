import fs from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { startServer, type RunningServer } from './server.js'

/**
 * The agent's memory, end to end on a running host - asked for: the agent learns a user's correction itself, keeps it, and
 * is reminded of it "at the right time" in later chats: with a request it bears on, and at the step it bears on.
 *
 * The stand-in model is scripted by what it is sent: told "we use pnpm" it calls `learn`; asked to install, it runs
 * `echo npm install` (harmless) and the test reads the reminder in front of that step's result.
 */

let running: RunningServer | undefined
let model: Server | undefined
const folders: string[] = []

afterEach(async () => {
  await running?.close()
  running = undefined
  await new Promise<void>((resolve) => (model === undefined ? resolve() : model.close(() => resolve())))
  model = undefined
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)
})

type Message = { type: string } & Record<string, unknown>
type Body = { messages: { role: string; content: unknown }[]; tools?: { function: { name: string } }[] }

const text = (content: unknown): string => (typeof content === 'string' ? content : Array.isArray(content) ? content.map((part: { text?: string }) => part.text ?? '').join('') : '')

function sse(response: import('node:http').ServerResponse, chunks: object[]): void {
  response.writeHead(200, { 'Content-Type': 'text/event-stream' })
  for (const chunk of chunks) response.write(`data: ${JSON.stringify(chunk)}\n\n`)
  response.end('data: [DONE]\n\n')
}

const call = (id: string, name: string, args: object): object[] => [
  { choices: [{ delta: { tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }] },
  { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
]
const say = (words: string): object[] => [{ choices: [{ delta: { content: words } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }] }]

async function standIn(): Promise<{ baseUrl: string; requests: Body[] }> {
  const requests: Body[] = []
  model = createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk: Buffer) => (raw += chunk.toString('utf8')))
    request.on('end', () => {
      if (!(request.url ?? '').endsWith('/chat/completions')) {
        response.writeHead(404).end()
        return
      }
      const body = JSON.parse(raw) as Body
      requests.push(body)
      const last = body.messages.at(-1)
      if (last?.role === 'user' && text(last.content).includes('we use pnpm')) return sse(response, call('l1', 'learn', { text: 'Use pnpm, never npm, in this repository.', scope: 'codebase', from: 'we use pnpm' }))
      if (last?.role === 'user' && text(last.content).includes('Install the dependencies')) return sse(response, call('c1', 'execute_command', { command: 'echo npm install' }))
      sse(response, say('Done.'))
    })
  })
  await new Promise<void>((resolve) => model?.listen(0, '127.0.0.1', () => resolve()))
  return { baseUrl: `http://127.0.0.1:${String((model.address() as AddressInfo).port)}/v1`, requests }
}

async function host(baseUrl: string): Promise<{ post: (m: object) => Promise<void>; until: (match: (m: Message) => boolean) => Promise<Message>; inbox: Message[]; dataDir: string }> {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-learn-data-'))
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-learn-ws-'))
  const personalDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-learn-me-'))
  folders.push(dataDir, workspace, personalDir)
  const configFile = path.join(dataDir, 'config.json')
  await fs.writeFile(configFile, JSON.stringify({ profiles: [{ id: 'm', label: 'M', wireFormat: 'openai', baseUrl, model: 'gpt-4o', auth: { type: 'none' } }], activeProfileId: 'm' }))
  running = await startServer({ workspaceRoot: workspace, dataDir, configFile, personalDir, clientAssets: {}, ripgrepPath: () => undefined, noToken: true, logSink: () => undefined })
  const url = running.url
  const inbox: Message[] = []
  const poll = async (): Promise<void> => {
    inbox.push(...((await (await fetch(`${url}/api/poll`, { headers: { Origin: url } })).json()) as { messages: Message[] }).messages)
  }
  await poll()
  const post = async (message: object): Promise<void> => {
    const response = await fetch(`${url}/api/message`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(message) })
    expect(response.status).toBe(202)
  }
  const until = async (match: (message: Message) => boolean): Promise<Message> => {
    const deadline = Date.now() + 20_000
    for (;;) {
      const found = inbox.find(match)
      if (found !== undefined) return found
      if (Date.now() > deadline) throw new Error(`timed out; saw ${inbox.map((m) => m.type).join(', ')}`)
      await poll()
      await new Promise((resolve) => setTimeout(resolve, 40))
    }
  }
  return { post, until, inbox, dataDir }
}

describe('the agent learning, and being reminded', () => {
  it('learns a correction unasked, shows it with Undo, and reminds a later chat at the step it bears on', async () => {
    const { baseUrl, requests } = await standIn()
    const { post, until, inbox } = await host(baseUrl)

    await post({ type: 'sendMessage', text: 'No, we use pnpm here.' })
    const learned = await until((m) => m.type === 'learned')
    await until((m) => m.type === 'done')
    // No approval was asked for it, and the tool was offered with the turn.
    expect(inbox.some((m) => m.type === 'approvalRequest')).toBe(false)
    expect(requests[0]?.tools?.some((tool) => tool.function.name === 'learn')).toBe(true)
    expect(learned['learning']).toMatchObject({ scope: 'codebase', text: 'Use pnpm, never npm, in this repository.', added: true })

    // A new chat: the learning is in its instructions, and at the step that would go against it.
    await post({ type: 'newTask' })
    const before = requests.length
    await post({ type: 'sendMessage', text: 'Install the dependencies please.' })
    // `echo` is on Auto mode's safe list, so it runs unasked.
    const firstDone = inbox.findIndex((m) => m.type === 'done')
    await until((m) => m.type === 'done' && inbox.indexOf(m) > firstDone)
    const asked = requests.slice(before)
    expect(text(asked[0]?.messages[0]?.content)).toContain('Use pnpm, never npm, in this repository.')
    const stepResult = asked.at(-1)?.messages.find((m) => m.role === 'tool')
    expect(text(stepResult?.content)).toMatch(/^Reminder before your next step[^\n]*\n- Use pnpm, never npm, in this repository\./)

    // Undo takes it back, and the chat's line is told.
    const ref = learned['learning'] as { id: string; scope: string }
    await post({ type: 'undoLearning', id: ref.id, scope: ref.scope })
    await until((m) => m.type === 'learningUndone' && m['id'] === ref.id)
    await post({ type: 'requestCodebaseMemory' })
    const panel = await until((m) => m.type === 'codebaseMemory' && Array.isArray(m['entries']) && (m['entries'] as unknown[]).length === 0)
    expect(panel['search']).toMatchObject({ on: true, needsEmbedder: true })
   }, 90_000)
})
