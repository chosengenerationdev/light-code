import fs from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { startServer, type RunningServer } from './server.js'

/** Asked for: a model's real context limit, once run into, is remembered for later chats and shown in the token bar. */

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

describe("a model's real context limit", () => {
  it('is learned from its refusal, used by the next session from the start, and forgotten on request', async () => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-limit-data-'))
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-limit-ws-'))
    folders.push(dataDir, workspace)
    model = createServer((request, response) => {
      let raw = ''
      request.on('data', (chunk: Buffer) => (raw += chunk.toString('utf8')))
      request.on('end', () => {
        if (!(request.url ?? '').endsWith('/chat/completions')) return void response.writeHead(404).end('{}')
        if (raw.includes('LONG LONG')) return void response.writeHead(400, { 'Content-Type': 'application/json' }).end('{"error":{"message":"This model\'s maximum context length is 48,000 tokens. Please reduce the length of the messages."}}')
        response.writeHead(200, { 'Content-Type': 'text/event-stream' })
        response.end('data: {"choices":[{"delta":{"content":"Hello there."}}]}\n\ndata: {"choices":[],"usage":{"prompt_tokens":9000,"completion_tokens":3}}\n\ndata: [DONE]\n\n')
      })
    })
    await new Promise<void>((resolve) => model?.listen(0, '127.0.0.1', () => resolve()))
    const baseUrl = `http://127.0.0.1:${String((model.address() as AddressInfo).port)}/v1`
    const configFile = path.join(dataDir, 'config.json')
    await fs.writeFile(configFile, JSON.stringify({ profiles: [{ id: 'gw', label: 'Gateway', wireFormat: 'openai', baseUrl, model: 'corp-model-7', auth: { type: 'none' } }], activeProfileId: 'gw' }))

    const open = async (): Promise<{ send: (m: object) => Promise<void>; until: (match: (m: Message) => boolean) => Promise<Message> }> => {
      await running?.close()
      running = await startServer({ workspaceRoot: workspace, dataDir, configFile, clientAssets: {}, ripgrepPath: () => undefined, noToken: true, logSink: () => undefined })
      const url = running.url
      const inbox: Message[] = []
      const poll = async (): Promise<void> => {
        inbox.push(...((await (await fetch(`${url}/api/poll`, { headers: { Origin: url } })).json()) as { messages: Message[] }).messages)
      }
      await poll()
      return {
        send: async (message) => {
          const response = await fetch(`${url}/api/message`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(message) })
          expect(response.status).toBe(202)
        },
        until: async (match) => {
          const deadline = Date.now() + 30_000
          for (;;) {
            const at = inbox.findIndex(match)
            if (at >= 0) return inbox.splice(0, at + 1)[at] as Message
            if (Date.now() > deadline) throw new Error(`not seen; got ${inbox.map((m) => (m.type === 'error' ? `error: ${String(m['message'])}` : m.type)).join(', ')}`)
            await poll()
            await new Promise((resolve) => setTimeout(resolve, 50))
          }
        },
      }
    }
    const usageOf = (m: Message): { contextWindow?: number; windowFrom?: string } => (m.type === 'contextUsage' ? (m['usage'] as object) : {})

    const first = await open()
    await first.send({ type: 'sendMessage', text: 'LONG LONG question' })
    // Before the refusal nobody knows.
    await first.until((m) => usageOf(m).windowFrom === 'guess')
    // The bar is put right by the refusal itself.
    await first.until((m) => usageOf(m).windowFrom === 'learned' && usageOf(m).contextWindow === 48_000)
    await first.until((m) => m.type === 'error')

    // Another session of the same person: known before anything is refused.
    const second = await open()
    // The earlier chat is reopened first; the question goes into a new one.
    await second.until((m) => m.type === 'taskRestored' && ((m['entries'] as unknown[] | undefined)?.length ?? 0) > 0)
    await second.send({ type: 'newTask' })
    await second.send({ type: 'sendMessage', text: 'hi' })
    await second.until((m) => usageOf(m).windowFrom === 'learned' && usageOf(m).contextWindow === 48_000)
    await second.until((m) => m.type === 'done')
    // Switched off, nothing learned is used; on again, it is all still there.
    await second.send({ type: 'setLearnContextLimits', value: false })
    await second.until((m) => m.type === 'capabilities' && m['windowFrom'] === 'guess')
    await second.send({ type: 'setLearnContextLimits', value: true })
    await second.until((m) => m.type === 'capabilities' && m['windowFrom'] === 'learned')
    await second.send({ type: 'forgetModelLimit' })
    expect(await second.until((m) => m.type === 'capabilities' && m['windowFrom'] === 'guess')).toMatchObject({ contextWindow: 32_768 })
  }, 90_000)
})
