import { describe, expect, it } from 'vitest'
import type { HttpClient, WebSocketConnection } from '@light-code/core'
import { withHeadersDeadline } from './httpDeadline.js'

/**
 * Reported from Fire Code: `hub_run` always failed with "This host cannot open the WebSocket a kernel
 * needs", while every other hub call worked. The deadline wrapper rebuilt the client with `request`
 * alone, so the WebSocket a kernel speaks over was dropped on the way.
 */
describe('the headers deadline', () => {
  it('keeps the WebSocket the client had', () => {
    const socket = {} as WebSocketConnection
    let asked: string | undefined
    const inner: HttpClient = {
      request: () => Promise.reject(new Error('unused')),
      openWebSocket(url) {
        asked = url
        return socket
      },
    }
    const wrapped = withHeadersDeadline(inner)
    expect(wrapped.openWebSocket?.('wss://hub/api/kernels/1/channels')).toBe(socket)
    expect(asked).toBe('wss://hub/api/kernels/1/channels')
  })

  it('does not invent one the client lacks', () => {
    expect(withHeadersDeadline({ request: () => Promise.reject(new Error('unused')) }).openWebSocket).toBeUndefined()
  })
})

/**
 * Reported from Fire Code: an HTTP MCP server failed with "Streamable HTTP failed: fetch failed, SSE also failed" while
 * the same server worked in VS Code. The wrapper dropped `fetchFunction`, so the MCP SDK used Node's global fetch.
 */
describe('every optional capability of the client is kept', () => {
  it('keeps the fetch the MCP transports use', async () => {
    const fetchLike = (): Promise<Response> => Promise.resolve(new Response('ok'))
    const inner: HttpClient = { request: () => Promise.reject(new Error('unused')), fetchFunction: () => fetchLike }
    expect(withHeadersDeadline(inner).fetchFunction?.()).toBe(fetchLike)
  })

  it('forwards every optional method the HttpClient interface declares', async () => {
    const { readFile } = await import('node:fs/promises')
    const { fileURLToPath } = await import('node:url')
    const source = await readFile(fileURLToPath(new URL('../../../packages/core/src/platform/http.ts', import.meta.url)), 'utf8')
    const block = /export interface HttpClient \{([\s\S]*?)\n\}/.exec(source)?.[1] ?? ''
    const optional = [...block.matchAll(/^\s+(\w+)\?\(/gm)].map((match) => match[1] ?? '')
    expect(optional.length).toBeGreaterThan(1)
    const inner = { request: () => Promise.reject(new Error('unused')) } as unknown as Record<string, unknown>
    for (const name of optional) inner[name] = () => name
    const wrapped = withHeadersDeadline(inner as unknown as HttpClient) as unknown as Record<string, (() => string) | undefined>
    for (const name of optional) expect(wrapped[name]?.(), `${name} is dropped by withHeadersDeadline`).toBe(name)
  })
})
