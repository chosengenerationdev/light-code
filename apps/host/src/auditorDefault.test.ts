import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { startServer, type RunningServer } from './server.js'

/**
 * Asked for: the Auditor "enabled by default, it should use default model chosen by user". A running host with nothing
 * saved about the Auditor: it records, and reviews with the chat's model. Saved as off, it does neither.
 */

const helper = [
  path.resolve(import.meta.dirname, '../../sun/native/target/slim/release/fire-fs.exe'),
  path.resolve(import.meta.dirname, '../../sun/native/target/slim/debug/fire-fs.exe'),
  path.resolve(import.meta.dirname, '../../vscode/dist/bin/fire-fs.exe'),
].find((p) => existsSync(p))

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

async function start(observers?: object) {
  const reviews: { model: string }[] = []
  model = createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk: Buffer) => (raw += chunk.toString('utf8')))
    request.on('end', () => {
      if (!(request.url ?? '').endsWith('/chat/completions')) return void response.writeHead(404).end()
      const body = JSON.parse(raw) as { model: string; stream?: boolean }
      // The chat streams; the reviewer (observer.rs) does not.
      if (body.stream !== true) {
        reviews.push({ model: body.model })
        response.writeHead(200, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify({ choices: [{ message: { content: '{"summary":"answered","risk":"none","concerns":[],"state":"fine"}' } }] }))
        return
      }
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      response.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Hello.' } }] })}\n\n`)
      response.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`)
      response.end('data: [DONE]\n\n')
    })
  })
  await new Promise<void>((resolve) => model?.listen(0, '127.0.0.1', () => resolve()))
  const baseUrl = `http://127.0.0.1:${String((model.address() as AddressInfo).port)}/v1`

  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-auditor-data-'))
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-auditor-ws-'))
  folders.push(dataDir, workspace)
  const configFile = path.join(dataDir, 'config.json')
  await fs.writeFile(
    configFile,
    JSON.stringify({
      profiles: [
        { id: 'other', label: 'Other', wireFormat: 'openai', baseUrl, auth: { type: 'none' }, model: 'not-this-one' },
        { id: 'chat', label: 'Chat', wireFormat: 'openai', baseUrl, auth: { type: 'none' }, model: 'the-chat-model' },
      ],
      activeProfileId: 'chat',
      vectorStores: { team: { label: 'Team', kind: 'opensearch', url: baseUrl, auth: { type: 'none' } } },
      ...(observers !== undefined ? { observers } : {}),
    }),
  )
  running = await startServer({
    workspaceRoot: workspace, dataDir, configFile, clientAssets: {}, ripgrepPath: () => undefined, noToken: true, logSink: () => undefined,
    ...(helper !== undefined ? { windowsHelper: helper } : {}),
  })
  const url = running.url
  const inbox: Message[] = []
  const post = async (message: object): Promise<void> => {
    const response = await fetch(`${url}/api/message`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(message) })
    expect(response.status).toBe(202)
  }
  const poll = async (): Promise<void> => {
    const response = await fetch(`${url}/api/poll`, { headers: { Origin: url } })
    inbox.push(...((await response.json()) as { messages: Message[] }).messages)
  }
  const until = async (what: string, done: () => boolean): Promise<void> => {
    const deadline = Date.now() + 20_000
    while (!done()) {
      if (Date.now() > deadline) throw new Error(`timed out: ${what}; saw ${inbox.map((m) => m.type).join(', ')}`)
      await new Promise((resolve) => setTimeout(resolve, 40))
      await poll()
    }
  }
  await poll()
  return { post, until, inbox, reviews }
}

type Observers = { state: { settings: { auditor: { enabled: boolean } }; journalFolder: string; index?: object; auditorProblem?: string } }
const latest = (inbox: Message[]): Observers | undefined => inbox.filter((m) => m.type === 'observers').at(-1) as unknown as Observers | undefined

async function chat(h: Awaited<ReturnType<typeof start>>): Promise<Observers> {
  await h.post({ type: 'sendMessage', text: 'hello there' })
  await h.until('the reply', () => h.inbox.some((m) => m.type === 'done'))
  const seen = h.inbox.length
  await h.post({ type: 'requestObservers' })
  await h.until('the panel', () => h.inbox.slice(seen).some((m) => m.type === 'observers'))
  return latest(h.inbox) as Observers
}

describe('the Auditor with nothing saved about it', () => {
  it('records on this machine, and sends nothing to the search cluster', async () => {
    const h = await start()
    const panel = await chat(h)
    expect(panel.state.settings.auditor.enabled).toBe(true)
    expect(panel.state.index).toBeUndefined()
    const folder = panel.state.journalFolder
    const read = async (): Promise<string> => (await Promise.all((await fs.readdir(folder)).map((f) => fs.readFile(path.join(folder, f), 'utf8')))).join('')
    await expect.poll(read, { timeout: 10_000 }).toContain('hello there')
  })

  it.skipIf(process.platform !== 'win32' || helper === undefined)("reviews with the chat's model", async () => {
    const h = await start()
    await chat(h)
    await h.until('a review', () => h.reviews.length > 0)
    expect(h.reviews.every((r) => r.model === 'the-chat-model')).toBe(true)
  })
})

describe('the Auditor as saved', () => {
  it('stays off where it was switched off', async () => {
    const h = await start({ auditor: { enabled: false } })
    const panel = await chat(h)
    expect(panel.state.settings.auditor.enabled).toBe(false)
    expect(existsSync(panel.state.journalFolder)).toBe(false)
    expect(h.reviews).toEqual([])
  })

  it('records without a review when set to record only', async () => {
    const h = await start({ auditor: { review: false } })
    const panel = await chat(h)
    expect(panel.state.settings.auditor.enabled).toBe(true)
    expect(panel.state.auditorProblem).toContain('Recording only')
    expect(h.reviews).toEqual([])
  })
})
