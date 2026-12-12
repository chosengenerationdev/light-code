/* eslint-disable no-restricted-globals -- a test talking to its own server on loopback */
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { startServer, type RunningServer } from './server.js'

/** Importing from the person's own OpenCode, on a running host: added beside what is here, keys stored, nothing of OpenCode's changed. */
let running: RunningServer | undefined
const folders: string[] = []
const temp = async (name: string): Promise<string> => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), `lc-ocimport-${name}-`))
  folders.push(folder)
  return folder
}

afterEach(async () => {
  await running?.close()
  running = undefined
  vi.unstubAllEnvs()
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)
})

type Message = { type: string } & Record<string, unknown>

describe('importing an OpenCode setup', () => {
  it('adds what was chosen, keeps what was here, stores the key, and leaves OpenCode alone', async () => {
    const [home, dataDir, workspace, personalDir] = [await temp('home'), await temp('data'), await temp('ws'), await temp('personal')]
    for (const [name, value] of [['USERPROFILE', home], ['HOME', home], ['XDG_CONFIG_HOME', path.join(home, '.config')], ['XDG_DATA_HOME', path.join(home, '.local', 'share')]] as const) vi.stubEnv(name, value)
    const openCodeFile = path.join(home, '.config', 'opencode', 'opencode.json')
    const skillFile = path.join(home, '.config', 'opencode', 'skills', 'release-notes', 'SKILL.md')
    await fs.mkdir(path.dirname(skillFile), { recursive: true })
    await fs.writeFile(
      openCodeFile,
      JSON.stringify({
        provider: { gw: { name: 'Gateway', options: { baseURL: 'http://127.0.0.1:9/v1', apiKey: 'sk-planted-key' }, models: { 'glm-5': {}, qwen3: {} } } },
        mcp: { wiki: { type: 'remote', url: 'http://127.0.0.1:9/mcp', headers: { Authorization: 'Bearer planted-token' }, enabled: false } },
      }),
    )
    await fs.writeFile(skillFile, '---\nname: release-notes\ndescription: How we write them\n---\nShort.\n')
    const before = await fs.readFile(openCodeFile, 'utf8')

    const configFile = path.join(dataDir, 'config.json')
    const mine = { id: 'gw', label: 'Mine', wireFormat: 'openai', baseUrl: 'http://127.0.0.1:8/v1', model: 'm', auth: { type: 'none' } }
    await fs.writeFile(configFile, JSON.stringify({ profiles: [mine], activeProfileId: 'gw', mcpServers: { kept: { command: 'node', disabled: true } } }))
    running = await startServer({ workspaceRoot: workspace, dataDir, configFile, personalDir, clientAssets: {}, ripgrepPath: () => undefined, noToken: true, logSink: () => undefined })
    const url = running.url
    const inbox: Message[] = []
    const setup = async (message: object, wanted: (m: Message) => boolean): Promise<Message> => {
      const from = inbox.length
      expect((await fetch(`${url}/api/message`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(message) })).status).toBe(202)
      for (const deadline = Date.now() + 30_000; Date.now() < deadline; await new Promise((r) => setTimeout(r, 50))) {
        inbox.push(...((await (await fetch(`${url}/api/poll`, { headers: { Origin: url } })).json()) as { messages: Message[] }).messages)
        const found = inbox.slice(from).find((m) => m.type === 'openCodeSetup' && wanted(m))
        if (found !== undefined) return found
      }
      throw new Error('no openCodeSetup message')
    }
    await fetch(`${url}/api/poll`, { headers: { Origin: url } })

    const shown = await setup({ type: 'requestOpenCodeSetup' }, () => true)
    expect(shown).toMatchObject({ available: true, inOpenCode: false, providers: [{ id: 'gw', state: 'new' }], servers: [{ id: 'wiki', state: 'new' }], skills: [{ id: 'release-notes', state: 'new' }] })

    const done = await setup({ type: 'importOpenCodeSetup', providers: ['gw'], servers: ['wiki'], skills: ['release-notes'], audience: 'me' }, (m) => m['result'] !== undefined)
    expect(done['result']).toMatchObject({ ok: true })
    expect(done).toMatchObject({ providers: [{ state: 'present' }], servers: [{ state: 'present' }], skills: [{ state: 'present' }] })

    const text = await fs.readFile(configFile, 'utf8')
    const saved = JSON.parse(text) as { profiles: Record<string, unknown>[]; activeProfileId: string; mcpServers: Record<string, unknown> }
    expect(saved.profiles[0]).toEqual(mine)
    expect(saved.activeProfileId).toBe('gw')
    expect(saved.profiles[1]).toMatchObject({ id: 'gw-2', label: 'Gateway', model: 'glm-5', auth: { type: 'apiKey' } })
    expect(Object.keys(saved.mcpServers)).toEqual(['kept', 'wiki'])
    expect(text).not.toContain('planted')
    expect(await fs.readFile(path.join(personalDir, 'skills', 'release-notes', 'SKILL.md'), 'utf8')).toContain('Short.')
    // No value crossed to the page, and OpenCode's own file is untouched.
    expect(JSON.stringify(inbox)).not.toContain('planted')
    expect(await fs.readFile(openCodeFile, 'utf8')).toBe(before)
  }, 60_000)
})
