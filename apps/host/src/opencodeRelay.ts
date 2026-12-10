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
import { FetchHttpClient, OPENCODE_SERVER_NAME, openCodeToolName, toolNameFromOpenCode, TOOLS_TOKEN_ENV, TOOLS_URL_ENV, type HttpClient } from '@light-code/core'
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

  const server = new Server({ name: OPENCODE_SERVER_NAME, version: '1.0.0' }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const { tools } = await ask<{ tools: RelayedTool[] }>('/api/opencode/tools')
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

/** Runs the relay on stdio until OpenCode closes it. */
export async function runOpenCodeRelay(): Promise<void> {
  const url = process.env[TOOLS_URL_ENV]
  const token = process.env[TOOLS_TOKEN_ENV]
  if (url === undefined || url.length === 0 || token === undefined || token.length === 0) {
    process.stderr.write(`light-code --opencode-mcp: ${TOOLS_URL_ENV} and ${TOOLS_TOKEN_ENV} must be set. Fire Open Code sets them when it starts OpenCode.\n`)
    process.exit(2)
  }
  const server = createOpenCodeRelay({ url, token })
  await server.connect(new StdioServerTransport())
}
