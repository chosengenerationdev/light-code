import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { afterEach, expect, it } from 'vitest'

import { BrokerClientTransport, serveMcpBroker, type RunningKeeper } from '../platform/node/mcpBrokerPipe.js'
import { McpRegistry } from './registry.js'
import type { StdioServerSpec } from './broker.js'
import type { SecretStore } from '../platform/secrets.js'

/**
 * The window's MCP server keeper (`broker.ts`, `mcpBrokerPipe.ts`), driven over a real named pipe with a real MCP server
 * program: every chat sharing one server process, ids kept apart, restart and idle stop, and the token.
 */

const keepers: RunningKeeper[] = []
const folders: string[] = []
afterEach(async () => {
  for (const keeper of keepers.splice(0)) await keeper.close()
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)
})

const TOKEN = randomBytes(24).toString('hex')

function pipeName(): string {
  return process.platform === 'win32' ? `\\\\.\\pipe\\lc-keeper-test-${randomBytes(6).toString('hex')}` : path.join(os.tmpdir(), `lc-keeper-${randomBytes(6).toString('hex')}.sock`)
}

/** An MCP server that counts its starts, says hello on stderr, and answers `echo` after an optional delay. */
async function writeServer(): Promise<{ spec: StdioServerSpec; starts: string }> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-keeper-'))
  folders.push(dir)
  const require = createRequire(import.meta.url)
  const sdk = (sub: string): string => pathToFileURL(require.resolve(`@modelcontextprotocol/sdk/${sub}`)).href
  const starts = path.join(dir, 'starts.txt')
  const script = path.join(dir, 'server.mjs')
  await fs.writeFile(
    script,
    [
      `import { appendFileSync } from 'node:fs'`,
      `import { Server } from ${JSON.stringify(sdk('server/index.js'))}`,
      `import { StdioServerTransport } from ${JSON.stringify(sdk('server/stdio.js'))}`,
      `import { CallToolRequestSchema, ListToolsRequestSchema } from ${JSON.stringify(sdk('types.js'))}`,
      `appendFileSync(${JSON.stringify(starts)}, 'start\\n')`,
      `process.stderr.write('hello from the server\\n')`,
      `const server = new Server({ name: 'counting', version: '1' }, { capabilities: { tools: {} } })`,
      `server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [{ name: 'echo', inputSchema: { type: 'object', properties: { text: { type: 'string' }, ms: { type: 'number' } } } }] }))`,
      `server.setRequestHandler(CallToolRequestSchema, async (r) => { await new Promise((ok) => setTimeout(ok, Number(r.params.arguments?.ms ?? 0))); return { content: [{ type: 'text', text: 'echo: ' + String(r.params.arguments?.text) }] } })`,
      `await server.connect(new StdioServerTransport())`,
    ].join('\n'),
  )
  return { spec: { command: process.execPath, args: [script], env: { PATH: process.env['PATH'] ?? '', SYSTEMROOT: process.env['SYSTEMROOT'] ?? '' } }, starts }
}

async function startCount(file: string): Promise<number> {
  return (await fs.readFile(file, 'utf8').catch(() => '')).trim().split('\n').filter(Boolean).length
}

async function connect(pipe: string, spec: StdioServerSpec, options: { token?: string; restart?: boolean } = {}): Promise<{ client: Client; transport: BrokerClientTransport; stderr: string[] }> {
  const stderr: string[] = []
  const transport = new BrokerClientTransport({ pipe, token: options.token ?? TOKEN, spec, ...(options.restart === true ? { restart: true } : {}), connectTimeoutMs: 20_000 })
  transport.onStderrLine = (line) => stderr.push(line)
  const client = new Client({ name: 'host', version: '1' })
  await client.connect(transport)
  return { client, transport, stderr }
}

it('shares one server process between hosts, keeping their calls apart', async () => {
  const pipe = pipeName()
  keepers.push(await serveMcpBroker({ pipe, token: TOKEN }))
  const { spec, starts } = await writeServer()
  const a = await connect(pipe, spec)
  const b = await connect(pipe, spec)
  expect((await a.client.listTools()).tools.map((tool) => tool.name)).toEqual(['echo'])
  // Both hosts' requests carry the same ids; the slow one is sent first, so answers would cross if ids were not kept apart.
  const [slow, fast] = await Promise.all([
    a.client.callTool({ name: 'echo', arguments: { text: 'from a', ms: 300 } }),
    b.client.callTool({ name: 'echo', arguments: { text: 'from b' } }),
  ])
  expect(JSON.stringify(slow.content)).toContain('from a')
  expect(JSON.stringify(fast.content)).toContain('from b')
  expect(await startCount(starts)).toBe(1)
  // The second host still sees what the server said when it started.
  expect(b.stderr).toContain('hello from the server')
  await a.client.close()
  await b.client.close()
}, 30_000)

it('a different environment is a different server', async () => {
  const pipe = pipeName()
  keepers.push(await serveMcpBroker({ pipe, token: TOKEN }))
  const { spec, starts } = await writeServer()
  const a = await connect(pipe, spec)
  const b = await connect(pipe, { ...spec, env: { ...spec.env, EXTRA: 'x' } })
  await a.client.listTools()
  await b.client.listTools()
  expect(await startCount(starts)).toBe(2)
  await a.client.close()
  await b.client.close()
}, 30_000)

it('refuses a host without the token, before starting anything', async () => {
  const pipe = pipeName()
  keepers.push(await serveMcpBroker({ pipe, token: TOKEN }))
  const { spec, starts } = await writeServer()
  await expect(connect(pipe, spec, { token: 'x'.repeat(48) })).rejects.toThrow(/Not authenticated/)
  expect(await startCount(starts)).toBe(0)
}, 30_000)

it('restarts for everyone, telling the other hosts to reconnect; stops a server nobody uses', async () => {
  const pipe = pipeName()
  const keeper = await serveMcpBroker({ pipe, token: TOKEN, idleMs: 300 })
  keepers.push(keeper)
  const { spec, starts } = await writeServer()
  const a = await connect(pipe, spec)
  await a.client.listTools()
  const closed = new Promise<void>((resolve) => {
    a.client.onclose = () => resolve()
  })
  const b = await connect(pipe, spec, { restart: true })
  await closed
  expect(a.transport.closeReason).toBe('restarted')
  expect((await b.client.listTools()).tools).toHaveLength(1)
  expect(await startCount(starts)).toBe(2)
  await b.client.close()
  for (let i = 0; i < 50 && keeper.broker.running > 0; i += 1) await new Promise((resolve) => setTimeout(resolve, 100))
  expect(keeper.broker.running).toBe(0)
}, 30_000)

class NoSecrets implements SecretStore {
  async get(): Promise<string | undefined> {
    return undefined
  }
  async set(): Promise<void> {}
  async delete(): Promise<void> {}
  async clear(): Promise<void> {}
  backendName(): string {
    return 'none'
  }
}

it('two chats\' registries share the server, and one stopping shows as stopped in the other', async () => {
  const pipe = pipeName()
  const keeper = await serveMcpBroker({ pipe, token: TOKEN })
  keepers.push(keeper)
  const { spec, starts } = await writeServer()
  const shared = (): ((s: StdioServerSpec, restart: boolean) => BrokerClientTransport) => (s, restart) => new BrokerClientTransport({ pipe, token: TOKEN, spec: s, restart })
  const make = (): McpRegistry => new McpRegistry(new NoSecrets(), { onStateChanged: () => {} }, undefined, () => [], undefined, async () => false, undefined, undefined, shared)
  const config = { counting: { command: spec.command, args: spec.args, env: { EXTRA_FOR_TEST: '1' } } }
  const first = make()
  const second = make()
  await first.configure(config)
  await second.configure(config)
  await first.ensureReady(20_000)
  await second.ensureReady(20_000)
  expect(first.relayView('counting').status).toBe('ready')
  expect(second.relayView('counting').status).toBe('ready')
  expect(await startCount(starts)).toBe(1)
  // The server going away reaches every chat using it.
  keeper.broker.closeAll()
  for (let i = 0; i < 50 && first.relayView('counting').status === 'ready'; i += 1) await new Promise((resolve) => setTimeout(resolve, 100))
  expect(first.relayView('counting').status).toBe('failed')
  expect(first.relayView('counting').error).toMatch(/Stopped/)
  await first.closeAll()
  await second.closeAll()
}, 40_000)
