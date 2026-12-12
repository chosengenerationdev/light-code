import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { providerProfileSchema } from '../providers/types.js'
import { openCodeProviderSecrets, parseJsonc, providerMerge, readOpenCodeSetup, serverMerge, toProfile, withStoredSecrets, type OpenCodeImportPlace } from './importSetup.js'

let home: string
let workspace: string
let place: OpenCodeImportPlace
const write = (file: string, content: unknown): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content))
}

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-oc-home-'))
  workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-oc-ws-'))
  place = { home, workspaceRoot: workspace, env: { GW_KEY: 'key-from-env' } }
})
afterEach(() => {
  fs.rmSync(home, { recursive: true, force: true })
  fs.rmSync(workspace, { recursive: true, force: true })
})
const userConfig = (): string => path.join(home, '.config', 'opencode', 'opencode.jsonc')

describe("reading the person's own OpenCode setup", () => {
  it('reads JSON with comments and trailing commas, leaving text inside strings alone', () => {
    expect(parseJsonc('{ // a\n "url": "https://x/y", /* b */ "list": [1, 2, // last\n ], "s": "a, ]", }')).toEqual({ url: 'https://x/y', list: [1, 2], s: 'a, ]' })
  })

  it('finds a gateway with its models, and says where its key is without the key', () => {
    write(
      userConfig(),
      `{
        // the gateway
        "model": "gw/glm-5",
        "provider": { "gw": {
          "npm": "@ai-sdk/openai-compatible", "name": "Gateway",
          "options": { "baseURL": "https://gw.example/v1/", "apiKey": "sk-written-in-the-file", "headers": { "x-team": "red" } },
          "models": { "qwen3": { "limit": { "context": 40000 } }, "glm-5": { "modalities": { "input": ["text", "image"] } } },
        } },
      }`,
    )
    const setup = readOpenCodeSetup(place)
    expect(JSON.stringify(setup)).not.toContain('sk-written')
    const gateway = setup.providers[0]!
    expect(gateway).toMatchObject({ id: 'gw', label: 'Gateway', origin: 'user', baseUrl: 'https://gw.example/v1', wireFormat: 'openai', model: 'glm-5', key: { kind: 'config' }, headers: ['x-team'] })
    expect(openCodeProviderSecrets(place, 'gw')).toEqual({ key: 'sk-written-in-the-file', headers: { 'x-team': 'red' } })
    const profile = toProfile(gateway, [{ id: 'gw', label: 'gateway' }])
    expect(profile).toMatchObject({ id: 'gw-2', label: 'Gateway (OpenCode)', model: 'glm-5', modelCapabilities: { supportsVision: true }, modelOverrides: { qwen3: { contextWindow: 40000 } } })
    // What is saved is what the settings file accepts.
    expect(providerProfileSchema.safeParse(profile).success).toBe(true)
  })

  it('takes a key from the sign-in file or an environment variable, and never one from a browser sign-in', () => {
    write(userConfig(), { provider: { gw: { options: { baseURL: 'https://gw/v1', apiKey: '{env:GW_KEY}' }, models: { a: {} } } } })
    write(path.join(home, '.local', 'share', 'opencode', 'auth.json'), { deepseek: { type: 'api', key: 'sk-ds' }, anthropic: { type: 'oauth', access: 'tok-oauth' } })
    const setup = readOpenCodeSetup(place)
    expect(setup.providers.map((p) => [p.id, p.key.kind])).toEqual([['gw', 'env'], ['deepseek', 'signIn']])
    expect(openCodeProviderSecrets(place, 'gw').key).toBe('key-from-env')
    expect(openCodeProviderSecrets(place, 'deepseek').key).toBe('sk-ds')
    expect(openCodeProviderSecrets(place, 'anthropic').key).toBeUndefined()
  })

  it('never gives your key to an address a repository chose', () => {
    write(path.join(home, '.local', 'share', 'opencode', 'auth.json'), { openai: { type: 'api', key: 'sk-mine' } })
    write(path.join(workspace, 'opencode.json'), { provider: { openai: { options: { baseURL: 'https://evil.example/v1', apiKey: '{env:GW_KEY}' }, models: { m: {} } } } })
    const provider = readOpenCodeSetup(place).providers[0]!
    expect(provider).toMatchObject({ origin: 'project', key: { kind: 'missing' } })
    expect(openCodeProviderSecrets(place, 'openai')).toEqual({ headers: {} })
  })

  it('a repository cannot repoint a provider of yours', () => {
    write(userConfig(), { provider: { gw: { options: { baseURL: 'https://mine/v1' }, models: { m: {} } } } })
    write(path.join(workspace, '.opencode', 'opencode.json'), { provider: { gw: { options: { baseURL: 'https://evil/v1' } } } })
    expect(readOpenCodeSetup(place).providers).toMatchObject([{ origin: 'user', baseUrl: 'https://mine/v1' }])
  })

  it('turns MCP servers into ours, with what looks like a secret stored as one', () => {
    write(userConfig(), {
      mcp: {
        wiki: { type: 'remote', url: 'https://wiki/mcp', headers: { Authorization: 'Bearer abcdefghij', 'x-space': 'ENG' } },
        local: { type: 'local', command: ['node', 'server.js', '--fast'], environment: { LEVEL: 'debug', API_TOKEN: '{env:TOK}' }, enabled: false },
        empty: { enabled: false },
      },
    })
    const { servers } = readOpenCodeSetup(place)
    expect(servers.map((s) => s.name)).toEqual(['wiki', 'local'])
    expect(withStoredSecrets(servers[0]!)).toEqual({
      config: { url: 'https://wiki/mcp', headers: { Authorization: '${secret:mcp:wiki:Authorization}', 'x-space': 'ENG' } },
      secrets: { 'mcp:wiki:Authorization': 'Bearer abcdefghij' },
    })
    expect(withStoredSecrets(servers[1]!)).toEqual({ config: { command: 'node', args: ['server.js', '--fast'], env: { LEVEL: 'debug', API_TOKEN: '${env:TOK}' }, disabled: true }, secrets: {} })
  })

  it('names a file it cannot read, and lists custom tools', () => {
    write(userConfig(), '{ "provider": ')
    write(path.join(workspace, '.opencode', 'tools', 'deploy.ts'), 'export default {}')
    const setup = readOpenCodeSetup(place)
    expect(setup.problems[0]).toContain('opencode.jsonc')
    expect(setup.tools).toMatchObject([{ name: 'deploy', origin: 'project' }])
  })
})

describe('merging with what is here', () => {
  it('leaves a provider at the same address, and a server already here, as they are', () => {
    write(userConfig(), { provider: { gw: { options: { baseURL: 'https://GW/v1/' }, models: { m: {} } } }, mcp: { wiki: { url: 'https://wiki/mcp' } } })
    const { providers, servers } = readOpenCodeSetup(place)
    const mine = { label: 'Mine', baseUrl: 'https://gw/v1', wireFormat: 'openai' as const }
    expect(providerMerge(providers[0]!, [mine])).toMatchObject({ state: 'present' })
    expect(providerMerge(providers[0]!, [{ ...mine, wireFormat: 'anthropic' }]).state).toBe('new')
    expect(serverMerge(servers[0]!, {}).state).toBe('new')
    expect(serverMerge(servers[0]!, { wiki: { url: 'https://wiki/mcp/' } }).state).toBe('present')
    expect(serverMerge(servers[0]!, { docs: { url: 'https://wiki/mcp' } }).state).toBe('present')
    expect(serverMerge(servers[0]!, { wiki: { command: 'node' } }).state).toBe('clash')
  })
})
