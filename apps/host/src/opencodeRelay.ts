/**
 * `light-code --opencode-mcp`: the MCP server OpenCode starts for Fire Open Code (docs/fire-open-code.md).
 *
 * A relay and nothing more. The tools live in the codebase's host (`--opencode-tools`), which holds the settings, the
 * secrets, the MCP and Python tool connections and the approval page; this process only answers OpenCode's
 * `tools/list` and `tools/call` by asking that host. So OpenCode can start and stop it freely, and every call goes
 * through the host's ordinary path - call_tool unwrapped, previewed, approved - however many OpenCode sessions there are.
 *
 * Reached through core's HttpClient (invariant 2), on loopback, with the token Fire Open Code gave both sides in the
 * environment (never on a command line, where any process could read it).
 */
import { FetchHttpClient, OPENCODE_SERVER_NAME, openCodeToolName, toolNameFromOpenCode, TOOLS_TOKEN_ENV, TOOLS_URL_ENV, type HttpClient } from '@light-code/core/relay'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'

export interface RelayedTool {
  name: string
  description: string
  inputSchema: unknown
}

export interface RelayedResult {
  content: string
  isError: boolean
  images: { label: string; mediaType: string; data: string }[]
}

export interface RelayedServer {
  status: string
  error?: string
  tools: { name: string; description?: string; inputSchema?: unknown }[]
}

/**
 * Where the relay's answers come from: the host over HTTP (the `relay.cjs` program, `httpRelayBackend`), or the host's own
 * functions when the host serves OpenCode's MCP itself (`/api/opencode/mcp-http`, Fire Open Code 0.3.17) - one set of
 * handlers either way, so the two cannot answer differently.
 */
export interface RelayBackend {
  tools(): Promise<{ tools: RelayedTool[] }>
  call(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<RelayedResult>
  mcp(server: string): Promise<RelayedServer>
  mcpCall(server: string, tool: string, args: Record<string, unknown>): Promise<RelayedResult>
}

export interface RelayOptions {
  url: string
  token: string
  http?: HttpClient
  /** How long the tool list waits for a host still starting (default 100 s), and how often it asks (default 1 s). */
  listWaitMs?: number
  pollMs?: number
}

/** The host's `/api/opencode/*` routes, reached through core's HttpClient (invariant 2) with the token. */
export function httpRelayBackend(options: RelayOptions): RelayBackend {
  const http = options.http ?? new FetchHttpClient()
  const base = options.url.replace(/\/+$/, '')
  const headers = { 'x-lightcode-tools-token': options.token, 'content-type': 'application/json' }

  async function ask<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    let response
    try {
      response = await http.request(`${base}${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        ...(signal !== undefined ? { signal } : {}),
      })
    } catch (error) {
      throw new Error(`Fire Open Code's tool host at ${base} did not answer (${error instanceof Error ? error.message : String(error)}). Is Fire Open Code still running?`, { cause: error })
    }
    if (response.status !== 200) {
      const text = await response.text().catch(() => '')
      throw new Error(`Fire Open Code's tool host refused the request (HTTP ${String(response.status)}): ${text.slice(0, 300)}`)
    }
    return response.json<T>()
  }

  return {
    tools: () => ask<{ tools: RelayedTool[] }>('/api/opencode/tools'),
    call: (name, args, signal) => ask<RelayedResult>('/api/opencode/call', { name, arguments: args }, signal),
    mcp: (server) => ask<RelayedServer>(`/api/opencode/mcp?server=${encodeURIComponent(server)}`),
    mcpCall: (server, tool, args) => ask<RelayedResult>('/api/opencode/mcp/call', { server, tool, arguments: args }),
  }
}

function isBackend(value: RelayOptions | RelayBackend): value is RelayBackend {
  return typeof (value as RelayBackend).tools === 'function'
}

/**
 * The `firecode` MCP server: our tools, as OpenCode sees them. Built on its own so a test can connect a client to it in
 * memory. The tool list waits for a host that is still starting (refused with 503 or not answering yet) until
 * `listWaitMs`, asking again every `pollMs` - never failed on the first try.
 */
export function createOpenCodeRelay(source: RelayOptions | RelayBackend, timing: { listWaitMs?: number; pollMs?: number } = {}): Server {
  const backend = isBackend(source) ? source : httpRelayBackend(source)
  const listWaitMs = timing.listWaitMs ?? (isBackend(source) ? undefined : source.listWaitMs) ?? 100_000
  const pollMs = timing.pollMs ?? (isBackend(source) ? undefined : source.pollMs) ?? 1000

  async function listTools(): Promise<{ tools: RelayedTool[] }> {
    const until = Date.now() + listWaitMs
    for (;;) {
      try {
        return await backend.tools()
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error)
        const starting = text.includes('(HTTP 503)') || text.includes('did not answer') || text.includes('still starting')
        if (!starting || Date.now() > until) throw error
        await new Promise((resolve) => setTimeout(resolve, pollMs))
      }
    }
  }

  const server = new Server({ name: OPENCODE_SERVER_NAME, version: '1.0.0' }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const { tools } = await listTools()
    return { tools: tools.map((tool) => ({ name: openCodeToolName(tool.name), description: tool.description, inputSchema: tool.inputSchema as { type: 'object' } })) }
  })
  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const result = await backend.call(toolNameFromOpenCode(request.params.name), request.params.arguments ?? {}, extra.signal)
    return {
      content: [
        { type: 'text' as const, text: result.content },
        ...result.images.map((image) => ({ type: 'image' as const, data: image.data, mimeType: image.mediaType })),
      ],
      ...(result.isError ? { isError: true } : {}),
    }
  })
  return server
}

/** How long a relayed server may take to start in Light Code before OpenCode is told it failed. */
export const RELAYED_SERVER_WAIT_MS = 110_000

/**
 * Waits until Light Code has the server ready, or throws Light Code's reason: failed, switched off, gone, or still
 * starting after `waitMs`. A host that is itself still starting (503, no answer) is asked again until then.
 */
export async function waitForRelayedServer(backend: RelayBackend, name: string, waitMs = RELAYED_SERVER_WAIT_MS, pollMs = 500): Promise<RelayedServer> {
  const deadline = Date.now() + waitMs
  for (;;) {
    let current: RelayedServer
    try {
      current = await backend.mcp(name)
    } catch (error) {
      if (Date.now() > deadline) throw error
      current = { status: 'connecting', tools: [] }
    }
    if (current.status === 'ready') return current
    if (current.status === 'failed') throw new Error(`"${name}" failed to start in Light Code: ${current.error ?? 'no reason given'}. See Light Code's MCP settings.`)
    if (current.status === 'disabled') throw new Error(`"${name}" is switched off in Light Code's MCP settings.`)
    if (current.status === 'unknown') throw new Error(`"${name}" is not one of this codebase's MCP servers any more.`)
    if (Date.now() > deadline) throw new Error(`"${name}" was still starting in Light Code after ${String(Math.round(waitMs / 1000))} seconds.`)
    await new Promise((resolve) => setTimeout(resolve, pollMs))
  }
}

/**
 * One of the codebase's MCP servers, as Light Code runs it: OpenCode reaches this instead of a second copy of the
 * server, so a server that keeps a file, port or lock open, or a Python server in a virtual environment, runs once - in
 * Light Code - and OpenCode shows the state the MCP tab shows. The tool list waits for the server to be ready
 * (`waitForRelayedServer`), so a server that failed or is switched off fails here with Light Code's reason.
 */
export function relayedServer(backend: RelayBackend, name: string, waitMs = RELAYED_SERVER_WAIT_MS, pollMs = 500): Server {
  const server = new Server({ name, version: '1.0.0' }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const latest = await waitForRelayedServer(backend, name, waitMs, pollMs)
    return {
      tools: latest.tools.map((tool) => ({
        name: tool.name,
        ...(tool.description !== undefined ? { description: tool.description } : {}),
        inputSchema: (tool.inputSchema ?? { type: 'object' }) as { type: 'object' },
      })),
    }
  })
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const result = await backend.mcpCall(name, request.params.name, request.params.arguments ?? {})
    return { content: [{ type: 'text' as const, text: result.content }], ...(result.isError ? { isError: true } : {}) }
  })
  return server
}

/**
 * `--opencode-mcp --mcp-server <name>`: the relay program for one server. It waits for the server before serving, so
 * OpenCode shows a failed one with Light Code's reason in its log.
 */
export async function connectRelayedServer(options: RelayOptions & { server: string; waitMs?: number; pollMs?: number }): Promise<Server> {
  const backend = httpRelayBackend(options)
  await waitForRelayedServer(backend, options.server, options.waitMs, options.pollMs)
  return relayedServer(backend, options.server, options.waitMs, options.pollMs)
}

/** Runs the relay on stdio until OpenCode closes it. With a server name, relays that one MCP server of Light Code's. */
export async function runOpenCodeRelay(mcpServer?: string): Promise<void> {
  const url = process.env[TOOLS_URL_ENV]
  const token = process.env[TOOLS_TOKEN_ENV]
  if (url === undefined || url.length === 0 || token === undefined || token.length === 0) {
    process.stderr.write(`light-code --opencode-mcp: ${TOOLS_URL_ENV} and ${TOOLS_TOKEN_ENV} must be set. Fire Open Code sets them when it starts OpenCode.\n`)
    process.exit(2)
  }
  if (mcpServer !== undefined) {
    try {
      const relayed = await connectRelayedServer({ url, token, server: mcpServer })
      await relayed.connect(new StdioServerTransport())
    } catch (error) {
      // OpenCode shows a server that exits as failed; stderr carries Light Code's reason into its log.
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
      process.exit(1)
    }
    return
  }
  const server = createOpenCodeRelay({ url, token })
  await server.connect(new StdioServerTransport())
}
