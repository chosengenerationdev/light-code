import fs from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { startServer, type RunningServer } from './server.js'

/**
 * A read-only OpenSearch connection on a running host. Asked for: "can only be used for reference and querying but no
 * changes or updates should be able to made to it". One stand-in plays the model and the cluster and records every
 * request the cluster gets: the connection is saved read-only from the panel, the assistant queries it, everything that
 * would normally keep something in OpenSearch is on - and the cluster sees reads only.
 */
let running: RunningServer | undefined
let standIn: Server | undefined
const folders: string[] = []
afterEach(async () => {
  await running?.close()
  running = undefined
  await new Promise<void>((resolve) => (standIn === undefined ? resolve() : standIn.close(() => resolve())))
  standIn = undefined
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)
})

type Message = { type: string } & Record<string, unknown>

describe('a read-only OpenSearch connection', () => {
  it('is searched by the assistant and never written to', async () => {
    const cluster: string[] = []
    const prompts: string[] = []
    standIn = createServer((request, response) => {
      let raw = ''
      request.on('data', (chunk: Buffer) => (raw += chunk.toString('utf8')))
      request.on('end', () => {
        const url = request.url ?? ''
        if (url.startsWith('/os')) {
          cluster.push(`${request.method ?? ''} ${url.replace(/\?.*/, '')}`)
          response.setHeader('Content-Type', 'application/json')
          if (url.includes('/_search')) response.end(JSON.stringify({ took: 1, hits: { total: { value: 1 }, hits: [{ _id: 'd1', _score: 1, _source: { message: 'order 42 failed' } }] } }))
          else if (url.includes('/_cat/indices')) response.end(JSON.stringify([{ index: 'orders', 'docs.count': '1', 'store.size': '1' }]))
          else if (url.includes('/_mapping')) response.end(JSON.stringify({ orders: { mappings: { properties: { message: { type: 'text' } } } } }))
          else response.end(JSON.stringify({ cluster_name: 'prod', version: { number: '2.11' }, tagline: 'The OpenSearch Project' }))
          return
        }
        if (!url.endsWith('/chat/completions')) {
          response.writeHead(404).end('{}')
          return
        }
        prompts.push(raw)
        response.setHeader('Content-Type', 'text/event-stream')
        const chunks =
          prompts.length === 1
            ? [
                { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'search_opensearch', arguments: JSON.stringify({ query: 'failed orders', index: 'orders' }) } }] } }] },
                { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
              ]
            : [{ choices: [{ delta: { content: 'Order 42 failed.' } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }] }]
        for (const chunk of chunks) response.write(`data: ${JSON.stringify(chunk)}\n\n`)
        response.end('data: [DONE]\n\n')
      })
    })
    await new Promise<void>((resolve) => standIn?.listen(0, '127.0.0.1', () => resolve()))
    const base = `http://127.0.0.1:${String((standIn.address() as AddressInfo).port)}`
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-readonly-data-'))
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-readonly-ws-'))
    folders.push(dataDir, workspace)
    const configFile = path.join(dataDir, 'config.json')
    await fs.writeFile(
      configFile,
      JSON.stringify({
        profiles: [{ id: 'main', label: 'Main', wireFormat: 'openai', baseUrl: base, model: 'main', auth: { type: 'none' } }],
        activeProfileId: 'main',
        // Everything that keeps something in OpenSearch by itself: usage (automatic), the Auditor's record, code search.
        observers: { auditor: { enabled: true, opensearch: true, review: false } },
        vectorStores: { prod: { kind: 'opensearch', label: 'Prod', url: `${base}/os`, readOnly: true } },
      }),
    )
    running = await startServer({ workspaceRoot: workspace, dataDir, configFile, clientAssets: {}, ripgrepPath: () => undefined, noToken: true, logSink: () => undefined })
    const url = running.url
    const inbox: Message[] = []
    const poll = async (): Promise<void> => {
      inbox.push(...((await (await fetch(`${url}/api/poll`, { headers: { Origin: url } })).json()) as { messages: Message[] }).messages)
    }
    const post = async (message: object): Promise<void> => {
      const answer = await fetch(`${url}/api/message`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(message) })
      expect(answer.status).toBe(202)
    }
    const until = async (match: (m: Message) => boolean): Promise<Message> => {
      const deadline = Date.now() + 40_000
      for (;;) {
        const found = inbox.find(match)
        if (found !== undefined) return found
        if (Date.now() > deadline) throw new Error(`timed out; saw ${inbox.map((m) => m.type).join(', ')}`)
        await poll()
        await new Promise((resolve) => setTimeout(resolve, 40))
      }
    }
    await poll()

    // It cannot be made the connection Light Code writes to.
    await post({ type: 'setActiveSearchConnection', id: 'prod' })
    expect(String((await until((m) => m.type === 'error'))['message'])).toContain('read-only')

    // The assistant queries it with no connection in use.
    await post({ type: 'sendMessage', text: 'which orders failed?' })
    const approval = await until((m) => m.type === 'approvalRequest')
    expect(approval['toolName']).toBe('search_opensearch')
    await post({ type: 'approvalResponse', id: approval['id'], decision: 'approve' })
    await until((m) => m.type === 'done')
    expect(prompts).toHaveLength(2)
    expect(prompts[1]).toContain('order 42 failed')

    // Saving it from the panel keeps the flag, twice over, and the panel is told.
    await post({ type: 'saveSearchConnection', connection: { id: 'prod', label: 'Prod', kind: 'opensearch', url: `${base}/os`, readOnly: true } })
    await until((m) => m.type === 'searchConnectionSaved')
    const saved = JSON.parse(await fs.readFile(configFile, 'utf8')) as { vectorStores: Record<string, { readOnly?: boolean }>; readOnlyStoreIds?: string[]; activeVectorStoreId?: string }
    expect(saved.vectorStores['prod']?.readOnly).toBe(true)
    expect(saved.readOnlyStoreIds).toEqual(['prod'])
    expect(saved.activeVectorStoreId).toBeUndefined()
    const shown = await until((m) => m.type === 'search')
    expect(shown['connections']).toMatchObject([{ id: 'prod', readOnly: true }])

    // Everything the cluster was ever asked is a read.
    expect(cluster.some((line) => line === 'POST /os/orders/_search')).toBe(true)
    expect(cluster.filter((line) => !line.startsWith('GET ') && !line.endsWith('/_search'))).toEqual([])
  }, 60_000)
})
