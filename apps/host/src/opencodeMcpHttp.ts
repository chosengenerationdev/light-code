/**
 * OpenCode's MCP servers, served by the host itself (Fire Open Code 0.3.17, docs/fire-open-code.md "Lighter").
 *
 * Until 0.3.16 OpenCode started a Node program (`relay.cjs`) for `firecode` and for every MCP server, and OpenCode 2
 * starts each of them twice: six programs of ~57 MB each for two servers, in every chat. OpenCode can reach an MCP
 * server over HTTP itself (`type: "remote"`), so the host answers at `/api/opencode/mcp-http` (`firecode`) and
 * `/api/opencode/mcp-http/<server>` with the same handlers the relay program ran (`createOpenCodeRelay`,
 * `relayedServer`), and no program is started at all.
 *
 * Stateless Streamable HTTP with JSON answers: each POST gets a fresh MCP server and transport, so nothing is kept
 * between calls and a call cannot reach another's state. The token check is `handleOpenCode`'s, before this runs.
 * The web-standard transport is used rather than the SDK's Node wrapper, which loads `@hono/node-server` - that library
 * replaces Node's global Request and Response by default, under the host's own HTTP client.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { OPENCODE_MCP_HTTP_PATH } from '@light-code/core/relay'

export { OPENCODE_MCP_HTTP_PATH }

/**
 * Which MCP server a path names: `firecode` for the bare path, a server's name after it, or undefined for another path.
 * A name is one path segment, decoded.
 */
export function mcpHttpTarget(pathname: string): { kind: 'firecode' } | { kind: 'server'; name: string } | undefined {
  if (pathname === OPENCODE_MCP_HTTP_PATH || pathname === `${OPENCODE_MCP_HTTP_PATH}/`) return { kind: 'firecode' }
  if (!pathname.startsWith(`${OPENCODE_MCP_HTTP_PATH}/`)) return undefined
  const rest = pathname.slice(OPENCODE_MCP_HTTP_PATH.length + 1)
  if (rest.length === 0 || rest.includes('/')) return undefined
  try {
    const name = decodeURIComponent(rest)
    return name.length > 0 ? { kind: 'server', name } : undefined
  } catch {
    return undefined
  }
}

/** Answers one Streamable HTTP request with `server`, then closes both. A client that goes away aborts its call. */
export async function serveMcpOverHttp(request: IncomingMessage, response: ServerResponse, body: unknown, server: Server): Promise<void> {
  if (request.method !== 'POST') {
    // Stateless: no stream to open (GET) and no session to end (DELETE).
    response.writeHead(405, { allow: 'POST', 'content-type': 'application/json' })
    response.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null }))
    return
  }
  // No session id generator: stateless (no id issued, none checked).
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true })
  let closed = false
  const close = (): void => {
    if (closed) return
    closed = true
    void transport.close().catch(() => undefined)
    void server.close().catch(() => undefined)
  }
  // OpenCode stopping a call closes its connection: closing the server aborts the handler's signal, which stops the tool.
  // The response's close, not the request's: Node closes the request as soon as its body has been read.
  response.on('close', () => {
    if (!response.writableEnded) close()
  })
  try {
    await server.connect(transport)
    const headers = new Headers()
    for (const [name, value] of Object.entries(request.headers)) {
      if (typeof value === 'string') headers.set(name, value)
      else if (Array.isArray(value)) headers.set(name, value.join(', '))
    }
    const web = new Request(`http://127.0.0.1${request.url ?? '/'}`, { method: 'POST', headers, body: JSON.stringify(body ?? null) })
    const answer = await transport.handleRequest(web, { parsedBody: body })
    const out: Record<string, string> = {}
    answer.headers.forEach((value, name) => {
      out[name] = value
    })
    const payload = Buffer.from(await answer.arrayBuffer())
    if (!response.headersSent && !response.destroyed) {
      response.writeHead(answer.status, out)
      response.end(payload)
    }
  } finally {
    close()
  }
}
