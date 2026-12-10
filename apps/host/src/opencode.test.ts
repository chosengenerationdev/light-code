import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { ADVERTISED_TO_OPENCODE, LEFT_OUT_FOR_OPENCODE, buildOpenCodeLayer, secretVariable, toolNameFromOpenCode } from '@light-code/core'
import { afterEach, expect, it } from 'vitest'

import { createOpenCodeRelay } from './opencodeRelay.js'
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
  expect(text).toContain(`{env:${secretVariable('jira-token')}}`)
  expect(layer.secretEnvironment[secretVariable('docs')]).toBe('docs')
  expect(layer.config.compaction).toEqual({ auto: false })
  const mcp = layer.config.mcp as Record<string, { type: string; command?: string[] }>
  expect(mcp.jira).toMatchObject({ type: 'local', command: ['jira-mcp'] })
  expect(mcp.docs?.type).toBe('remote')
  expect(mcp.firecode?.command).toEqual(['node', 'cli.cjs', '--opencode-mcp'])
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
