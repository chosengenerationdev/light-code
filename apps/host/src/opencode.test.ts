import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { ADVERTISED_TO_OPENCODE, LEFT_OUT_FOR_OPENCODE, buildOpenCodeLayer, secretVariable, toolNameFromOpenCode } from '@light-code/core'
import { afterEach, expect, it } from 'vitest'

import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { connectRelayedServer, createOpenCodeRelay } from './opencodeRelay.js'
import { layerDirFor } from './opencodeCli.js'
import { startServer, type RunningServer } from './server.js'

/**
 * Fire Open Code (docs/fire-open-code.md): OpenCode starts our relay as an MCP server, and the relay reaches the
 * codebase's host. Driven here through the real relay and a running host, with an in-memory MCP client in OpenCode's
 * place: what OpenCode is told about, search first, and a call going through Light Code's approval like a turn's.
 */

let running: RunningServer | undefined
const folders: string[] = []
afterEach(async () => {
  await running?.close()
  running = undefined
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)
})

const TOKEN = 'test-token-0123456789abcdef'

async function start(approvals: string[] = []): Promise<{ client: Client; url: string; dataDir: string }> {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-opencode-'))
  folders.push(dataDir)
  const configFile = path.join(dataDir, 'config.json')
  await fs.writeFile(configFile, '{}')
  running = await startServer({
    workspaceRoot: dataDir,
    dataDir,
    configFile,
    clientAssets: {},
    ripgrepPath: () => undefined,
    logSink: () => undefined,
    openCodeToken: TOKEN,
    eagerSession: true,
    onOpenCodeApproval: (tool) => approvals.push(tool),
  })
  const relay = createOpenCodeRelay({ url: running.url, token: TOKEN })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await relay.connect(serverSide)
  const client = new Client({ name: 'opencode-stand-in', version: '1' })
  await client.connect(clientSide)
  return { client, url: running.url, dataDir }
}

it('tells OpenCode only about search_docs, call_tool and help - never a tool OpenCode has', async () => {
  const { client } = await start()
  const names = (await client.listTools()).tools.map((tool) => tool.name)
  expect(names).toContain('search_docs')
  expect(names).toContain('call_tool')
  // Shown as help (firecode_help in OpenCode), not light_code_help; the relay maps it back.
  expect(names).toContain('help')
  expect(names).not.toContain('light_code_help')
  for (const name of names) expect(ADVERTISED_TO_OPENCODE.has(toolNameFromOpenCode(name))).toBe(true)
  const help = await client.callTool({ name: 'help', arguments: { question: 'how do I add an MCP server' } })
  expect(help.isError).not.toBe(true)
  for (const left of LEFT_OUT_FOR_OPENCODE.keys()) expect(names).not.toContain(left)
}, 60_000)

it('finds our tools with search_docs, and never one OpenCode already has', async () => {
  const { client } = await start()
  const found = await client.callTool({ name: 'search_docs', arguments: { query: 'read a file and run a shell command' } })
  const text = (found.content as { type: string; text: string }[]).map((part) => part.text).join('\n')
  expect(found.isError).not.toBe(true)
  // Descriptions may mention them in prose; what must never appear is an offer to call one.
  for (const left of LEFT_OUT_FOR_OPENCODE.keys()) expect(text).not.toContain(`call_tool({"name": "${left}"`)
}, 60_000)

it('runs a hidden tool through call_tool only on Light Code\'s approval - and a no stops it', async () => {
  const approvals: string[] = []
  const { client, url } = await start(approvals)
  // The page a person approves on: the handoff, then its message stream.
  const launch = running?.launchToken ?? ''
  const session = (await (await fetch(`${url}/api/session`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify({ handoff: launch }) })).json()) as { token: string }
  const headers = { Authorization: `Bearer ${session.token}`, Origin: url, 'Content-Type': 'application/json' }
  const call = client.callTool({ name: 'call_tool', arguments: { name: 'write_skill', arguments: { name: 'probe-skill', description: 'A probe skill', body: 'Nothing to see.' } } })
  let requestId: string | undefined
  let settled: unknown
  void call.then((value) => (settled = value), (error: unknown) => (settled = error))
  for (let i = 0; i < 200 && requestId === undefined && settled === undefined; i += 1) {
    const { messages } = (await (await fetch(`${url}/api/poll`, { headers })).json()) as { messages: { type: string; id?: string; toolName?: string }[] }
    requestId = messages.find((message) => message.type === 'approvalRequest' && message.toolName === 'write_skill')?.id
    if (requestId === undefined) await new Promise((resolve) => setTimeout(resolve, 50))
  }
  expect(requestId, JSON.stringify(settled)).toBeDefined()
  expect(approvals).toContain('write_skill')
  await fetch(`${url}/api/message`, { method: 'POST', headers, body: JSON.stringify({ type: 'approvalResponse', id: requestId, decision: 'deny' }) })
  const result = await call
  expect(result.isError).toBe(true)
  expect((result.content as { text: string }[])[0]?.text).toContain('denied')
}, 60_000)

it('refuses a relay without the token', async () => {
  await start()
  const relay = createOpenCodeRelay({ url: running?.url ?? '', token: 'wrong-token-0123456789abcd' })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await relay.connect(serverSide)
  const client = new Client({ name: 'intruder', version: '1' })
  await client.connect(clientSide)
  await expect(client.listTools()).rejects.toThrow(/401/)
}, 60_000)

it('writes no secret into the layer, and keeps it inside our own folder', () => {
  const layer = buildOpenCodeLayer({
    relayCommand: ['node', 'cli.cjs', '--opencode-mcp'],
    instructionsPath: 'x.md',
    skillPaths: ['C:/skills'],
    mcpServers: { jira: { command: 'jira-mcp', env: { TOKEN: '${secret:jira-token}' } }, docs: { url: 'https://docs.example.test/mcp', headers: { Authorization: 'Bearer ${secret:docs}' } } },
    autoHandoff: true,
  })
  const text = JSON.stringify(layer.config)
  expect(text).not.toContain('${secret:')
  // MCP servers are relayed to the copy Light Code runs, so their secrets never reach OpenCode at all.
  expect(text).not.toContain(secretVariable('jira-token'))
  expect(layer.secretEnvironment[secretVariable('docs')]).toBeUndefined()
  expect(layer.config.compaction).toEqual({ auto: false })
  // Reached over HTTP at the chat's host: no program per server, and the address and token stay OpenCode's environment.
  const mcp = layer.config.mcp as Record<string, { type: string; url?: string; headers?: Record<string, string>; oauth?: unknown; command?: string[] }>
  expect(mcp.jira).toMatchObject({ type: 'remote', url: '{env:LIGHTCODE_TOOLS_URL}/api/opencode/mcp-http/jira', oauth: false })
  expect(mcp.docs).toMatchObject({ type: 'remote', url: '{env:LIGHTCODE_TOOLS_URL}/api/opencode/mcp-http/docs' })
  expect(mcp.firecode).toMatchObject({ type: 'remote', url: '{env:LIGHTCODE_TOOLS_URL}/api/opencode/mcp-http', headers: { 'x-lightcode-tools-token': '{env:LIGHTCODE_TOOLS_TOKEN}' } })
  expect(Object.values(mcp).some((entry) => entry.command !== undefined)).toBe(false)
  const dataDir = path.join(os.tmpdir(), 'foc')
  expect(layerDirFor(dataDir, 'C:/work/My Repo').startsWith(path.join(dataDir, 'opencode') + path.sep)).toBe(true)
})

it('answers help through call_tool without asking: finding things never asks under OpenCode', async () => {
  const approvals: string[] = []
  const { client } = await start(approvals)
  const result = await client.callTool({ name: 'call_tool', arguments: { name: 'light_code_help', arguments: { question: 'how do I add an MCP server' } } })
  expect(result.isError).not.toBe(true)
  expect(approvals).toEqual([])
}, 60_000)

/**
 * A stdio MCP server that records each start in a file: the relay must use the copy Light Code runs, never start one.
 * (Two copies were how Python servers holding a file, port or lock failed under OpenCode and worked in the MCP tab.)
 */
async function writeCountingServer(dir: string): Promise<{ script: string; starts: string }> {
  const require = createRequire(import.meta.url)
  const sdk = (sub: string): string => pathToFileURL(require.resolve(`@modelcontextprotocol/sdk/${sub}`)).href
  const starts = path.join(dir, 'starts.txt')
  const script = path.join(dir, 'counting-server.mjs')
  await fs.writeFile(
    script,
    [
      `import { appendFileSync } from 'node:fs'`,
      `import { Server } from ${JSON.stringify(sdk('server/index.js'))}`,
      `import { StdioServerTransport } from ${JSON.stringify(sdk('server/stdio.js'))}`,
      `import { CallToolRequestSchema, ListToolsRequestSchema } from ${JSON.stringify(sdk('types.js'))}`,
      `appendFileSync(${JSON.stringify(starts)}, 'start\\n')`,
      `const server = new Server({ name: 'counting', version: '1' }, { capabilities: { tools: {} } })`,
      `server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [{ name: 'echo', description: 'Echoes', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } }, { name: 'hidden', inputSchema: { type: 'object' } }] }))`,
      `server.setRequestHandler(CallToolRequestSchema, async (r) => ({ content: [{ type: 'text', text: 'echo: ' + String(r.params.arguments?.text) }] }))`,
      `await server.connect(new StdioServerTransport())`,
    ].join('\n'),
  )
  return { script, starts }
}

it('relays an MCP server to OpenCode from the one copy Light Code runs, with Light Code\'s state and Never respected', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-opencode-mcp-'))
  folders.push(dataDir)
  const { script, starts } = await writeCountingServer(dataDir)
  const configFile = path.join(dataDir, 'config.json')
  await fs.writeFile(
    configFile,
    JSON.stringify({
      mcpServers: {
        counting: { command: process.execPath, args: [script], disabledTools: ['hidden'] },
        broken: { command: process.execPath, args: ['-e', 'process.exit(3)'] },
        off: { command: process.execPath, args: [script], disabled: true },
      },
    }),
  )
  running = await startServer({ workspaceRoot: dataDir, dataDir, configFile, clientAssets: {}, ripgrepPath: () => undefined, logSink: () => undefined, openCodeToken: TOKEN, eagerSession: true })
  const url = running.url

  const connect = async (server: Server): Promise<Client> => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
    await server.connect(serverSide)
    const client = new Client({ name: 'opencode-stand-in', version: '1' })
    await client.connect(clientSide)
    return client
  }
  const first = await connect(await connectRelayedServer({ url, token: TOKEN, server: 'counting', waitMs: 30_000, pollMs: 100 }))
  const second = await connect(await connectRelayedServer({ url, token: TOKEN, server: 'counting', waitMs: 30_000, pollMs: 100 }))
  const { tools } = await first.listTools()
  expect(tools.map((t) => t.name)).toEqual(['echo'])
  const result = await second.callTool({ name: 'echo', arguments: { text: 'hi' } })
  expect(JSON.stringify(result.content)).toContain('echo: hi')
  const refused = await first.callTool({ name: 'hidden', arguments: {} })
  expect(refused.isError).toBe(true)
  // Two OpenCode sessions, one server process.
  expect((await fs.readFile(starts, 'utf8')).trim().split('\n')).toHaveLength(1)

  await expect(connectRelayedServer({ url, token: TOKEN, server: 'broken', waitMs: 30_000, pollMs: 100 })).rejects.toThrow(/failed to start in Light Code/)
  await expect(connectRelayedServer({ url, token: TOKEN, server: 'off', waitMs: 30_000, pollMs: 100 })).rejects.toThrow(/switched off/)
  await expect(connectRelayedServer({ url, token: TOKEN, server: 'nope', waitMs: 30_000, pollMs: 100 })).rejects.toThrow(/not one of this codebase/)
}, 90_000)

it('waits for a host still starting instead of failing firecode on the first refusal (reported: retry fixed it)', async () => {
  let asked = 0
  const http = {
    request: async () => {
      asked += 1
      if (asked === 1) throw new Error('connect ECONNREFUSED')
      if (asked === 2) return { status: 503, text: async () => 'The session is still starting.', json: async () => ({}) }
      return { status: 200, text: async () => '', json: async () => ({ tools: [{ name: 'search_docs', description: 'd', inputSchema: { type: 'object' } }] }) }
    },
  } as unknown as import('@light-code/core').HttpClient
  const relay = createOpenCodeRelay({ url: 'http://127.0.0.1:1', token: TOKEN, http, pollMs: 5 })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await relay.connect(serverSide)
  const client = new Client({ name: 'opencode-stand-in', version: '1' })
  await client.connect(clientSide)
  expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual(['search_docs'])
  expect(asked).toBe(3)
})

/** An MCP client speaking Streamable HTTP to the host, as OpenCode does with the layer's `remote` entries. */
async function httpClient(url: string, pathSuffix: string, token = TOKEN): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(`${url}/api/opencode/mcp-http${pathSuffix}`), { requestInit: { headers: { 'x-lightcode-tools-token': token } } })
  const client = new Client({ name: 'opencode-http-stand-in', version: '1' })
  await client.connect(transport as unknown as Parameters<Client['connect']>[0])
  return client
}

it('answers OpenCode over HTTP itself: firecode and each MCP server, with no relay program (Fire Open Code 0.3.17)', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-opencode-http-'))
  folders.push(dataDir)
  const { script, starts } = await writeCountingServer(dataDir)
  const configFile = path.join(dataDir, 'config.json')
  await fs.writeFile(
    configFile,
    JSON.stringify({
      mcpServers: {
        counting: { command: process.execPath, args: [script], disabledTools: ['hidden'] },
        broken: { command: process.execPath, args: ['-e', 'process.exit(3)'] },
        off: { command: process.execPath, args: [script], disabled: true },
      },
    }),
  )
  running = await startServer({ workspaceRoot: dataDir, dataDir, configFile, clientAssets: {}, ripgrepPath: () => undefined, logSink: () => undefined, openCodeToken: TOKEN, eagerSession: true })
  const url = running.url

  const firecode = await httpClient(url, '')
  const names = (await firecode.listTools()).tools.map((tool) => tool.name)
  expect(names).toContain('search_docs')
  expect(names).toContain('call_tool')
  const found = await firecode.callTool({ name: 'search_docs', arguments: { query: 'help' } })
  expect(found.isError).not.toBe(true)

  const first = await httpClient(url, '/counting')
  const second = await httpClient(url, '/counting')
  expect((await first.listTools()).tools.map((t) => t.name)).toEqual(['echo'])
  expect(JSON.stringify((await second.callTool({ name: 'echo', arguments: { text: 'hi' } })).content)).toContain('echo: hi')
  expect((await first.callTool({ name: 'hidden', arguments: {} })).isError).toBe(true)
  // Two OpenCode clients, one server process.
  expect((await fs.readFile(starts, 'utf8')).trim().split('\n')).toHaveLength(1)

  await expect((await httpClient(url, '/broken')).listTools()).rejects.toThrow(/failed to start in Light Code/)
  await expect((await httpClient(url, '/off')).listTools()).rejects.toThrow(/switched off/)
  await expect((await httpClient(url, '/nope')).listTools()).rejects.toThrow(/not one of this codebase/)

  // No token, no tools: refused before MCP is spoken at all.
  await expect(httpClient(url, '', 'wrong-token-0123456789abcd')).rejects.toThrow(/Not authenticated/)
}, 90_000)

it("starts the web chat's Chrome server as it was set up in Fire Code, and keeps it from OpenCode's model", async () => {
  // Reported: "Ask web chat opens blank chrome , please make it use the setup done in fire code".
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-opencode-chat-'))
  folders.push(dataDir)
  const [setUp, own] = [path.join(dataDir, 'set-up'), path.join(dataDir, 'own')]
  await Promise.all([setUp, own].map((dir) => fs.mkdir(dir)))
  const [fireCode, here] = [await writeCountingServer(setUp), await writeCountingServer(own)]
  const flags = ['--no-usage-statistics', '--no-performance-crux']
  const entry = (script: string): { command: string; args: string[] } => ({ command: process.execPath, args: [script, ...flags] })
  const personalDir = path.join(dataDir, 'personal')
  await fs.mkdir(personalDir)
  const setupFile = path.join(personalDir, 'web-chat.json')
  const setup = { version: 1, pageUrl: 'https://chat.example.test/', request: { path: '/api', method: 'POST', headers: {}, fromPage: [], body: '%%LIGHT_CODE_QUESTION%%', encoding: 'raw' }, response: { kind: 'text' }, server: 'chat', capturedAt: '2026-01-01' }
  await fs.writeFile(setupFile, JSON.stringify(setup))
  const configs = { fireCode: path.join(dataDir, 'fc.json'), openCode: path.join(dataDir, 'oc.json') }
  await fs.writeFile(configs.fireCode, JSON.stringify({ mcpServers: { chat: entry(fireCode.script) } }))
  await fs.writeFile(configs.openCode, JSON.stringify({ mcpServers: { chat: entry(here.script) } }))
  const options = { workspaceRoot: dataDir, clientAssets: {}, ripgrepPath: () => undefined, logSink: () => undefined, personalDir, eagerSession: true }

  // Fire Code, where it was set up, keeps how its server is started with the setup.
  running = await startServer({ ...options, dataDir: path.join(dataDir, 'a'), configFile: configs.fireCode })
  await expect.poll(async () => (JSON.parse(await fs.readFile(setupFile, 'utf8')) as { chrome?: unknown }).chrome, { timeout: 20_000 }).toEqual(entry(fireCode.script))
  await expect.poll(async () => fs.readFile(fireCode.starts, 'utf8').catch(() => ''), { timeout: 20_000 }).toContain('start')
  await running.close()
  await fs.rm(fireCode.starts)

  running = await startServer({ ...options, dataDir: path.join(dataDir, 'b'), configFile: configs.openCode, openCodeToken: TOKEN })
  await expect.poll(async () => fs.readFile(fireCode.starts, 'utf8').catch(() => ''), { timeout: 20_000 }).toContain('start')
  await expect(fs.readFile(here.starts, 'utf8')).rejects.toThrow()
  const layer = await (await running.openCode())?.layer({ relayCommand: ['node'], instructionsPath: 'i.md' })
  expect(Object.keys(layer?.config.mcp as object)).toEqual(['firecode'])
}, 90_000)
