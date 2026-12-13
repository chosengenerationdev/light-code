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

interface RelayedTool {
  name: string
  description: string
  inputSchema: unknown
}

interface RelayedResult {
  content: string
  isError: boolean
  images: { label: string; mediaType: string; data: string }[]
}

export interface RelayOptions {
  url: string
  token: string
  http?: HttpClient
  /** How long the tool list waits for a host still starting (default 100 s), and how often it asks (default 1 s). */
  listWaitMs?: number
  pollMs?: number
}

/** The relay's MCP server, built on its own so a test can connect a client to it in memory. */
export function createOpenCodeRelay(options: RelayOptions): Server {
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

  /**
   * The tool list, waiting for a host that is still starting (its session opens a moment after OpenCode starts this
   * relay): refused with 503 or not answering yet, asked again until `listWaitMs` - never failed on the first try.
   */
  async function listTools(): Promise<{ tools: RelayedTool[] }> {
    const until = Date.now() + (options.listWaitMs ?? 100_000)
    for (;;) {
      try {
        return await ask<{ tools: RelayedTool[] }>('/api/opencode/tools')
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error)
        const starting = text.includes('(HTTP 503)') || text.includes('did not answer')
        if (!starting || Date.now() > until) throw error
        await new Promise((resolve) => setTimeout(resolve, options.pollMs ?? 1000))
      }
    }
  }

  const server = new Server({ name: OPENCODE_SERVER_NAME, version: '1.0.0' }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const { tools } = await listTools()
    return { tools: tools.map((tool) => ({ name: openCodeToolName(tool.name), description: tool.description, inputSchema: tool.inputSchema as { type: 'object' } })) }
  })
  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const result = await ask<RelayedResult>('/api/opencode/call', { name: toolNameFromOpenCode(request.params.name), arguments: request.params.arguments ?? {} }, extra.signal)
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

interface RelayedServer {
  status: string
  error?: string
  tools: { name: string; description?: string; inputSchema?: unknown }[]
}

/** How long a relayed server may take to start in Light Code before OpenCode is told it failed. */
export const RELAYED_SERVER_WAIT_MS = 110_000

/**
 * `--opencode-mcp --mcp-server <name>`: one of the codebase's MCP servers, as Light Code runs it. OpenCode starts this
 * relay instead of a second copy of the server, so a server that keeps a file, port or lock open, or a Python server in
 * a virtual environment, runs once - in Light Code - and OpenCode shows the state the MCP tab shows. A server that
 * failed or is switched off in Light Code fails here with Light Code's reason.
 */
export async function connectRelayedServer(options: RelayOptions & { server: string; waitMs?: number; pollMs?: number }): Promise<Server> {
  const http = options.http ?? new FetchHttpClient()
  const base = options.url.replace(/\/+$/, '')
  const headers = { 'x-lightcode-tools-token': options.token, 'content-type': 'application/json' }
  async function ask<T>(path: string, body?: unknown): Promise<T> {
    const response = await http.request(`${base}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    })
    if (response.status !== 200) {
      const text = await response.text().catch(() => '')
      throw new Error(`Fire Open Code's tool host refused the request (HTTP ${String(response.status)}): ${text.slice(0, 300)}`)
    }
    return response.json<T>()
  }
  const view = (): Promise<RelayedServer> => ask<RelayedServer>(`/api/opencode/mcp?server=${encodeURIComponent(options.server)}`)
  const deadline = Date.now() + (options.waitMs ?? RELAYED_SERVER_WAIT_MS)
  let current: RelayedServer
  for (;;) {
    try {
      current = await view()
    } catch (error) {
      // The host may still be starting (503); keep asking until the deadline.
      if (Date.now() > deadline) throw error
      current = { status: 'connecting', tools: [] }
    }
    if (current.status === 'ready') break
    if (current.status === 'failed') throw new Error(`"${options.server}" failed to start in Light Code: ${current.error ?? 'no reason given'}. See Light Code's MCP settings.`)
    if (current.status === 'disabled') throw new Error(`"${options.server}" is switched off in Light Code's MCP settings.`)
    if (current.status === 'unknown') throw new Error(`"${options.server}" is not one of this codebase's MCP servers any more.`)
    if (Date.now() > deadline) throw new Error(`"${options.server}" was still starting in Light Code after ${String(Math.round((options.waitMs ?? RELAYED_SERVER_WAIT_MS) / 1000))} seconds.`)
    await new Promise((resolve) => setTimeout(resolve, options.pollMs ?? 500))
  }

  const server = new Server({ name: options.server, version: '1.0.0' }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const latest = await view()
    if (latest.status !== 'ready') throw new Error(`"${options.server}" is ${latest.status} in Light Code${latest.error !== undefined ? `: ${latest.error}` : ''}.`)
    return {
      tools: latest.tools.map((tool) => ({
        name: tool.name,
        ...(tool.description !== undefined ? { description: tool.description } : {}),
        inputSchema: (tool.inputSchema ?? { type: 'object' }) as { type: 'object' },
      })),
    }
  })
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const result = await ask<RelayedResult>('/api/opencode/mcp/call', { server: options.server, tool: request.params.name, arguments: request.params.arguments ?? {} })
    return { content: [{ type: 'text' as const, text: result.content }], ...(result.isError ? { isError: true } : {}) }
  })
  return server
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
