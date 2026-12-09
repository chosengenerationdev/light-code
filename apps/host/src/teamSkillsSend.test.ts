import fs from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { startServer, type RunningServer } from './server.js'

/**
 * "Send my skills to the team", on a running host. Asked for: "why does it always send all the skills to team? it should
 * send only new or updated skills".
 *
 * A stand-in Qdrant and embedding endpoint on loopback. Checked: the first send embeds every skill; a second with nothing
 * changed embeds none and says they are up to date; an edited and a new skill are the only ones embedded next; "Send all
 * again" embeds them all.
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

async function standIn(): Promise<{ baseUrl: string; embedded: string[]; fail: { fullRead: boolean } }> {
  const embedded: string[] = []
  // The full read (text and vectors) refused, the path list still answered: how OpenSearch looks when it refuses the
  // `_id` sort, reported as "some times it still send all the skills".
  const fail = { fullRead: false }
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
        collections.set(name, { size: (body['vectors'] as { size: number }).size, points: new Map() })
        json(200, { result: true })
        return
      }
      if (collection === undefined) {
        json(404, { status: { error: 'Not found' } })
        return
      }
      if (match[3] === 'scroll') {
        if (fail.fullRead && body['with_vector'] !== false) {
          json(500, { status: { error: 'sorting on _id is not allowed' } })
          return
        }
        json(200, { result: { points: [...collection.points.values()], next_page_offset: null } })
        return
      }
      if (match[3] === 'delete') {
        const any = (body['filter'] as { must: { match: { any: string[] } }[] }).must[0]?.match.any ?? []
        for (const [id, point] of collection.points) if (any.includes(String(point.payload['path']))) collection.points.delete(id)
        json(200, { result: { status: 'completed' } })
        return
      }
      if (request.method === 'PUT') {
        for (const point of body['points'] as Point[]) collection.points.set(String(point.id), point)
        json(200, { result: { status: 'completed' } })
        return
      }
      const ids = (body['ids'] as (string | number)[]).map(String)
      json(200, { result: ids.flatMap((id) => (collection.points.has(id) ? [collection.points.get(id)] : [])) })
    })
  })
  await new Promise<void>((resolve) => standInServer?.listen(0, '127.0.0.1', () => resolve()))
  return { baseUrl: `http://127.0.0.1:${String((standInServer.address() as AddressInfo).port)}`, embedded, fail }
}

const skill = (name: string, description: string): string => `---\nname: ${name}\ndescription: ${description}\n---\n\nBody of ${name}.\n`

describe('sending skills to the team', () => {
  it('sends only new and edited skills, and everything when asked', async () => {
    const { baseUrl, embedded, fail } = await standIn()
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-team-data-'))
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-team-ws-'))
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
        // Only team skills are under test: keep the tool and skill search index from embedding alongside.
        retrieval: { dispatcher: false },
      }),
    )
    running = await startServer({ workspaceRoot: workspace, dataDir, configFile, clientAssets: {}, ripgrepPath: () => undefined, noToken: true, logSink: () => undefined })
    const url = running.url
    const inbox: Message[] = []
    const poll = async (): Promise<void> => {
      inbox.push(...((await (await fetch(`${url}/api/poll`, { headers: { Origin: url } })).json()) as { messages: Message[] }).messages)
    }
    await poll()
    const send = async (all = false): Promise<{ result: Message; embeddedNow: string[] }> => {
      const mark = inbox.length
      const before = embedded.length
      const response = await fetch(`${url}/api/message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: url },
        body: JSON.stringify({ type: 'publishTeamSkills', ...(all ? { all: true } : {}) }),
      })
      expect(response.status).toBe(202)
      const deadline = Date.now() + 30_000
      for (;;) {
        const found = inbox.slice(mark).find((m) => m.type === 'teamSkillsPublished')
        if (found !== undefined) return { result: found, embeddedNow: embedded.slice(before) }
        if (Date.now() > deadline) throw new Error(`timed out; saw ${inbox.slice(mark).map((m) => m.type).join(', ')}`)
        await poll()
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
    }

    // First send: both skills go.
    const first = await send()
    expect(first.result['error']).toBeUndefined()
    expect(first.result['count']).toBe(2)
    expect(first.embeddedNow).toHaveLength(2)

    // Nothing changed: nothing embedded, both reported up to date.
    const second = await send()
    expect(second.result['count']).toBe(0)
    expect(second.result['unchanged']).toBe(2)
    expect(second.embeddedNow).toHaveLength(0)

    // One edited, one new: only those two.
    await fs.writeFile(path.join(skills, 'deploy.md'), skill('deploy', 'How the pricing service is deployed to production'))
    await fs.writeFile(path.join(skills, 'onboarding.md'), skill('onboarding', 'What a new joiner sets up first'))
    await new Promise((resolve) => setTimeout(resolve, 1500))
    const third = await send()
    expect(third.result['count']).toBe(2)
    expect(third.result['unchanged']).toBe(1)
    expect(third.embeddedNow.some((text) => text.includes('to production'))).toBe(true)
    expect(third.embeddedNow.some((text) => text.includes('new joiner'))).toBe(true)
    expect(third.embeddedNow.some((text) => text.includes('commit messages'))).toBe(false)

    // The pool's text cannot be read back: nothing changed, so still nothing sent, and the panel is told why.
    fail.fullRead = true
    const unreadable = await send()
    expect(unreadable.result['count']).toBe(0)
    expect(unreadable.result['unchanged']).toBe(3)
    expect(String(unreadable.result['poolNote'])).toContain('compared with what this machine last sent')
    // ...and an edit is still noticed, named with its reason.
    await fs.writeFile(path.join(skills, 'house-style.md'), skill('house-style', 'How we write commit messages and branch names'))
    await new Promise((resolve) => setTimeout(resolve, 1500))
    const edited = await send()
    expect(edited.result['count']).toBe(1)
    expect(edited.result['sent']).toEqual([{ name: 'house-style', reason: 'changed' }])
    fail.fullRead = false

    // Send all again: every skill, changed or not.
    const all = await send(true)
    expect(all.result['count']).toBe(3)
    expect(all.embeddedNow).toHaveLength(3)
  }, 120_000)
})
