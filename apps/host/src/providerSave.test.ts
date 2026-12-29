import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { startServer, type RunningServer } from './server.js'

/** Saving a provider from its form keeps what the form does not show, and never overwrites a stored credential. */

let running: RunningServer | undefined
const folders: string[] = []
afterEach(async () => {
  await running?.close()
  running = undefined
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)
})

describe('a provider that signs in with a header', () => {
  it('keeps its stored value when opened and saved again, with its addresses and hand-set fields', async () => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-provider-data-'))
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-provider-ws-'))
    folders.push(dataDir, workspace)
    const configFile = path.join(dataDir, 'config.json')
    const secretsFile = path.join(dataDir, 'secrets.json')
    const profile = { id: 'gw', label: 'Gateway', wireFormat: 'openai', baseUrl: 'http://127.0.0.1:9/v1', model: 'qwen', auth: { type: 'none' }, headers: { 'x-team': 'pricing' }, temperature: 0.2 }
    await fs.writeFile(configFile, JSON.stringify({ profiles: [profile], activeProfileId: 'gw' }))
    running = await startServer({ workspaceRoot: workspace, dataDir, configFile, secretsFile, clientAssets: {}, ripgrepPath: () => undefined, noToken: true, logSink: () => undefined })
    const url = running.url
    const poll = async (): Promise<unknown> => (await fetch(`${url}/api/poll`, { headers: { Origin: url } })).json()
    const send = async (message: object): Promise<void> => {
      expect((await fetch(`${url}/api/message`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(message) })).status).toBe(202)
    }
    type Saved = { profiles: { label: string; auth: { headers?: { valueRef: string }[] }; headers?: object; temperature?: number; endpoints?: object }[] }
    const savedWith = async (label: string): Promise<Saved['profiles'][number]> => {
      const deadline = Date.now() + 20_000
      for (;;) {
        const found = (JSON.parse(await fs.readFile(configFile, 'utf8')) as Saved).profiles[0]
        if (found?.label === label) return found
        if (Date.now() > deadline) throw new Error('not saved')
        await poll()
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    }
    await poll()
    const input = { id: 'gw', wireFormat: 'openai', baseUrl: profile.baseUrl, model: 'qwen', authType: 'header', apiKey: '', endpoints: { modelsUrl: '/catalogue', chatUrl: '' } }
    await send({ type: 'saveProfile', profile: { ...input, label: 'First', authHeaders: [{ name: 'X-Key', valueRef: 'the-credential' }] } })
    const first = await savedWith('First')
    const ref = first.auth.headers?.[0]?.valueRef ?? ''
    expect(ref).toMatch(/^profile:gw:header:/)
    expect(first).toMatchObject({ headers: { 'x-team': 'pricing' }, temperature: 0.2, endpoints: { modelsUrl: '/catalogue' } })

    // As the form sends it back: the pointer, untouched, and a second header added in front.
    await send({ type: 'saveProfile', profile: { ...input, label: 'Second', authHeaders: [{ name: 'X-Tenant', valueRef: 'tenant-7' }, { name: 'X-Key', valueRef: ref }] } })
    const second = await savedWith('Second')
    const stored = await fs.readFile(secretsFile, 'utf8')
    expect(stored).toContain('the-credential')
    expect(stored).toContain('tenant-7')
    expect(new Set(second.auth.headers?.map((header) => header.valueRef)).size).toBe(2)
    expect(second.auth.headers?.[1]?.valueRef).toBe(ref)
  }, 60_000)

  it('can be saved unfinished, is used by nothing, and becomes a provider once finished with its secret kept', async () => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-provider-data-'))
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-provider-ws-'))
    folders.push(dataDir, workspace)
    const configFile = path.join(dataDir, 'config.json')
    await fs.writeFile(configFile, JSON.stringify({ maxIterations: 9 }))
    running = await startServer({ workspaceRoot: workspace, dataDir, configFile, secretsFile: path.join(dataDir, 'secrets.json'), clientAssets: {}, ripgrepPath: () => undefined, noToken: true, logSink: () => undefined })
    const url = running.url
    type Message = { type: string; message?: string; drafts?: { id: string; missing: string[]; hasClientSecret: boolean }[]; profiles?: { id: string; hasClientSecret: boolean }[] }
    const seen: Message[] = []
    const until = async (wanted: (m: Message) => boolean): Promise<Message> => {
      const deadline = Date.now() + 20_000
      for (;;) {
        const body = (await (await fetch(`${url}/api/poll`, { headers: { Origin: url } })).json()) as { messages?: Message[] } | Message[]
        seen.push(...(Array.isArray(body) ? body : (body.messages ?? [])))
        const found = seen.find(wanted)
        if (found !== undefined) return found
        if (Date.now() > deadline) throw new Error(`not seen: ${seen.map((m) => m.type).join(', ')}`)
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    }
    const save = (profile: object) => fetch(`${url}/api/message`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify({ type: 'saveProfile', profile: { label: '', wireFormat: 'openai', model: '', apiKey: '', authType: 'apigeeMtls', ...profile } }) })
    const read = async () => JSON.parse(await fs.readFile(configFile, 'utf8')) as { profiles?: { id: string }[]; providerDrafts?: { label: string }[]; activeProfileId?: string }

    await until(() => true)
    await save({ baseUrl: 'https://gw.test/v1' })
    expect((await until((m) => m.type === 'profileSaveProblem')).message).toContain('Model')

    await save({ baseUrl: 'https://gw.test/v1', unfinished: true, clientSecret: 'half-secret', apigee: { clientId: 'team' } })
    const draft = (await until((m) => m.type === 'profiles' && (m.drafts?.length ?? 0) > 0)).drafts![0]!
    expect(draft).toMatchObject({ missing: ['model'], hasClientSecret: true })
    expect(await read()).toMatchObject({ providerDrafts: [{ label: 'gw.test' }] })
    expect((await read()).profiles ?? []).toEqual([])

    await save({ id: draft.id, label: 'Gateway', baseUrl: 'https://gw.test/v1', model: 'qwen', unfinished: true, clientSecret: '', apigee: { clientId: 'team' } })
    const done = await until((m) => m.type === 'profiles' && (m.profiles?.length ?? 0) > 0)
    expect(done.drafts).toEqual([])
    expect(done.profiles![0]).toMatchObject({ id: draft.id, hasClientSecret: true })
    expect((await read()).activeProfileId).toBe(draft.id)
  }, 60_000)
})
