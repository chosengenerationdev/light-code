import fs from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { StdioControl } from './controlChannel.js'
import { startServer, type RunningServer } from './server.js'

/**
 * Fire Code asking its executor's monitoring agent about an alert again (asked for: "question it on why it didn't take
 * certain action", "redo the full check again"), on a running host with a stand-in model. Also that every part of the
 * request arrives: the feeds and the team's history were dropped on the way, so the agent never had its alert tools.
 */
let server: RunningServer | undefined
let model: Server | undefined
const folders: string[] = []
afterEach(async () => {
  await server?.close()
  await new Promise<void>((resolve) => (model === undefined ? resolve() : model.close(() => resolve())))
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)
})

describe('the monitoring agent asked again', () => {
  it('answers a question in words, and a check with a decision, with its alert tools', async () => {
    const asked: { messages: { content: string }[]; tools?: { function: { name: string } }[] }[] = []
    model = createServer((request, response) => {
      let body = ''
      request.on('data', (chunk: Buffer) => (body += chunk.toString('utf8')))
      request.on('end', () => {
        if (!request.url?.endsWith('/chat/completions')) return response.writeHead(404).end()
        const sent = JSON.parse(body) as (typeof asked)[number]
        asked.push(sent)
        const why = sent.messages[0]!.content.includes('Nothing is changed by this answer')
        const result = why ? 'No success alert arrived in this feed.' : '[{"key":"k1","action":"dismiss","comment":"It ran at 10:05."}]'
        response.writeHead(200, { 'Content-Type': 'text/event-stream' })
        response.write(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'attempt_completion', arguments: JSON.stringify({ result }) } }] }, finish_reason: 'tool_calls' }] })}\n\n`)
        response.end('data: [DONE]\n\n')
      })
    })
    await new Promise<void>((resolve) => model!.listen(0, '127.0.0.1', () => resolve()))
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-review-'))
    const workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-review-ws-'))
    folders.push(dataDir, workspaceRoot)
    const configFile = path.join(dataDir, 'config.json')
    await fs.writeFile(configFile, JSON.stringify({ profiles: [{ id: 'local', label: 'Local', wireFormat: 'openai', baseUrl: `http://127.0.0.1:${String((model.address() as AddressInfo).port)}/v1`, model: 'stand-in', auth: { type: 'none' } }], activeProfileId: 'local' }))
    const answers = new Map<string, { ok: boolean; data?: unknown; error?: string }>()
    const control = new StdioControl((raw) => {
      const line = JSON.parse(raw.replace(/^light-code-monitor: /, '')) as { type: string; id: string; ok: boolean }
      if (line.type === 'answer') answers.set(line.id, line)
      if (line.type === 'ready') answers.set('ready', line)
    })
    server = await startServer({ workspaceRoot, dataDir, configFile, secretsFile: path.join(dataDir, 'secrets.json'), clientAssets: {}, ripgrepPath: () => undefined, logSink: () => undefined, monitorExecutor: control.executor(), eagerSession: true })
    for (let i = 0; i < 400 && !answers.has('ready'); i += 1) await new Promise((resolve) => setTimeout(resolve, 50))
    const ask = async (id: string, review: object): Promise<{ ok: boolean; data?: unknown; error?: string }> => {
      control.feed(`${JSON.stringify({ type: 'monitorRequest', id, kind: 'alertAgent', feed: 'Ops', feedName: 'ops', prompt: 'Rules.', feeds: [{ name: 'ops', title: 'Ops', storeId: 'none', spec: { index: 'ops-*' } }], alerts: [{ key: 'k1', doc: 'd1', title: 'LOAD_EOD failed', severity: 'critical', level: 'Failure - needs attention', source: 's', at: 'x', text: 't', allowed: ['dismiss', 'keep'], facts: ['No later success has arrived.'], later: [] }], review })}\n`)
      for (let i = 0; i < 400 && !answers.has(id); i += 1) await new Promise((resolve) => setTimeout(resolve, 50))
      return answers.get(id) ?? { ok: false, error: 'no answer' }
    }
    expect(await ask('w1', { mode: 'why', question: 'Why is it open?' })).toMatchObject({ ok: true, data: { answer: 'No success alert arrived in this feed.' } })
    const user = asked.at(-1)!.messages.at(-1)!.content
    expect(user).toContain('No later success has arrived.')
    expect(user).toContain('Their question: Why is it open?')
    expect(asked.at(-1)!.tools?.map((t) => t.function.name)).toContain('investigate_alert')
    expect(await ask('w2', { mode: 'check' })).toMatchObject({ ok: true, data: [{ key: 'k1', action: 'dismiss', comment: 'It ran at 10:05.' }] })
  }, 60_000)
})
