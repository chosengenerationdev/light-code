import fs from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { startServer, type RunningServer } from './server.js'

/**
 * Keeping the tool and skill search index current, on a running host. Reported: "some times skills, tools, new mcp tools
 * are automatically indexed, can we handle this efficiently? if its broken behind, user should know about it."
 *
 * A stand-in Qdrant and embedding endpoint on loopback. Checked: the index is built by itself at start; a new skill
 * embeds that one entry, not the whole catalogue again; an embedding failure is reported to the panel with the reason
 * and a time it is retried, and "Try now" after the endpoint recovers puts it right.
 */

let running: RunningServer | undefined
let standInServer: Server | undefined
const folders: string[] = []

afterEach(async () => {
  await running?.close()
  running = undefined
  await new Promise<void>((resolve) => (standInServer === undefined ? resolve() : standInServer.close(() => resolve())))
  standInServer = undefined
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)
})

type Message = { type: string } & Record<string, unknown>
interface Point { id: string | number; vector: number[]; payload: Record<string, unknown> }

/** `/emb/embeddings` (OpenAI shape, 4 dimensions) and `/q/collections/...` (enough of Qdrant for indexing). */
async function standIn(): Promise<{ baseUrl: string; embedded: string[]; setFailing: (on: boolean) => void }> {
  const embedded: string[] = []
  let failing = false
  const collections = new Map<string, { size: number; points: Map<string, Point> }>()
  standInServer = createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk: Buffer) => (raw += chunk.toString('utf8')))
    request.on('end', () => {
      const body = raw.length > 0 ? (JSON.parse(raw) as Record<string, unknown>) : {}
      const url = (request.url ?? '').split('?')[0] ?? ''
      const json = (status: number, value: unknown): void => {
        response.writeHead(status, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify(value))
      }
      if (url === '/emb/embeddings') {
        if (failing) {
          json(400, { error: { message: 'model not allowed for this key' } })
          return
        }
        const input = body['input'] as string[]
        embedded.push(...input)
        json(200, { data: input.map((_, index) => ({ index, embedding: [0.1, 0.2, 0.3, 0.4] })) })
        return
      }
      const match = /^\/q\/collections\/([^/]+)(\/points(?:\/(scroll|delete))?)?$/.exec(url)
      if (match === null) {
        json(404, {})
        return
      }
      const name = decodeURIComponent(match[1] ?? '')
      const collection = collections.get(name)
      const points = match[2] !== undefined
      if (!points && request.method === 'GET') {
        if (collection === undefined) json(404, { status: { error: 'Not found' } })
        else json(200, { result: { config: { params: { vectors: { size: collection.size } } } } })
        return
      }
      if (!points && request.method === 'PUT') {
        collections.set(name, { size: ((body['vectors'] as { size: number }).size), points: new Map() })
        json(200, { result: true })
        return
      }
      if (collection === undefined) {
        json(404, { status: { error: 'Not found' } })
        return
      }
      if (match[3] === 'scroll') {
        json(200, { result: { points: [...collection.points.values()].map((p) => ({ id: p.id, payload: p.payload })), next_page_offset: null } })
        return
      }
      if (match[3] === 'delete') {
        const any = ((body['filter'] as { must: { match: { any: string[] } }[] }).must[0]?.match.any) ?? []
        for (const [id, point] of collection.points) if (any.includes(String(point.payload['path']))) collection.points.delete(id)
        json(200, { result: { status: 'completed' } })
        return
      }
      if (request.method === 'PUT') {
        for (const point of body['points'] as Point[]) collection.points.set(String(point.id), point)
        json(200, { result: { status: 'completed' } })
        return
      }
      // POST /points: retrieve by ids (the ownership marker).
      const ids = (body['ids'] as (string | number)[]).map(String)
      json(200, { result: ids.flatMap((id) => (collection.points.has(id) ? [collection.points.get(id)] : [])) })
    })
  })
  await new Promise<void>((resolve) => standInServer?.listen(0, '127.0.0.1', () => resolve()))
  const baseUrl = `http://127.0.0.1:${String((standInServer.address() as AddressInfo).port)}`
  return { baseUrl, embedded, setFailing: (on) => (failing = on) }
}

const skill = (name: string, description: string): string => `---\nname: ${name}\ndescription: ${description}\n---\n\nBody of ${name}.\n`

describe('the tool and skill search index', () => {
  it('builds by itself, embeds only what changed, and says when it is broken', async () => {
    const { baseUrl, embedded, setFailing } = await standIn()
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-docs-data-'))
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-docs-ws-'))
    folders.push(dataDir, workspace)
    const skills = path.join(workspace, '.lightcode', 'skills')
    await fs.mkdir(skills, { recursive: true })
    await fs.writeFile(path.join(skills, 'deploy.md'), skill('deploy', 'How the pricing service is deployed'))
    await fs.writeFile(path.join(skills, 'house-style.md'), skill('house-style', 'How we write commit messages'))
    const configFile = path.join(dataDir, 'config.json')
    await fs.writeFile(
      configFile,
      JSON.stringify({
        profiles: [
          { id: 'main', label: 'Main', wireFormat: 'openai', baseUrl: `${baseUrl}/v1`, model: 'main', auth: { type: 'none' } },
          { id: 'emb', label: 'Embedder', wireFormat: 'openai', baseUrl: `${baseUrl}/emb`, model: 'e', auth: { type: 'none' } },
        ],
        activeProfileId: 'main',
        vectorStores: { q: { kind: 'qdrant', label: 'Local Qdrant', url: `${baseUrl}/q` } },
        activeVectorStoreId: 'q',
        embedder: { profileId: 'emb', model: 'e', dimensions: 4 },
      }),
    )
    running = await startServer({ workspaceRoot: workspace, dataDir, configFile, clientAssets: {}, ripgrepPath: () => undefined, noToken: true, logSink: () => undefined })
    const url = running.url
    const inbox: Message[] = []
    const poll = async (): Promise<void> => {
      const response = await fetch(`${url}/api/poll`, { headers: { Origin: url } })
      inbox.push(...((await response.json()) as { messages: Message[] }).messages)
    }
    await poll()
    const post = async (message: object): Promise<void> => {
      const response = await fetch(`${url}/api/message`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(message) })
      expect(response.status).toBe(202)
    }
    const health = async (match: (h: Record<string, unknown>) => boolean, after = 0): Promise<Record<string, unknown>> => {
      const deadline = Date.now() + 40_000
      for (;;) {
        const found = inbox.slice(after).find((m) => m.type === 'docsIndexHealth' && m['health'] !== undefined && match(m['health'] as Record<string, unknown>))
        if (found !== undefined) return found['health'] as Record<string, unknown>
        if (Date.now() > deadline) throw new Error(`timed out; saw ${JSON.stringify(inbox.filter((m) => m.type === 'docsIndexHealth'))}`)
        await poll()
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    }

    // Built at start, with nobody asking: both skills are in it.
    const first = await health((h) => h['state'] === 'ok')
    expect(first['count']).toBeGreaterThanOrEqual(2)
    expect(first['embedded']).toBe(first['count'])
    expect(embedded.some((text) => text.includes('pricing service'))).toBe(true)
    const before = embedded.length

    // A new skill: that one entry is embedded, not the catalogue again.
    let mark = inbox.length
    await fs.writeFile(path.join(skills, 'onboarding.md'), skill('onboarding', 'What a new joiner sets up first'))
    const second = await health((h) => h['state'] === 'ok' && h['embedded'] === 1, mark)
    expect(second['count']).toBe((first['count'] as number) + 1)
    expect(embedded.length - before).toBe(1)
    expect(embedded.at(-1)).toContain('new joiner')

    // The endpoint starts refusing: the panel is told why, and when it is tried again.
    setFailing(true)
    mark = inbox.length
    await fs.writeFile(path.join(skills, 'deploy.md'), skill('deploy', 'How the pricing service is deployed to production'))
    const failed = await health((h) => h['state'] === 'failed', mark)
    expect(String(failed['error'])).toContain('model not allowed')
    expect(failed['retryAt']).toBeGreaterThan(Date.now())

    // It recovers, and "Try now" puts it right without waiting for the timer.
    setFailing(false)
    mark = inbox.length
    await post({ type: 'retryDocsIndex' })
    const fixed = await health((h) => h['state'] === 'ok', mark)
    expect(fixed['embedded']).toBe(1)
    expect(embedded.at(-1)).toContain('to production')
  }, 120_000)
})
