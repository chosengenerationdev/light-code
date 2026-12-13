import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaultRelayCommand } from './opencodeCli.js'

describe("OpenCode's relay runs from its own small bundle", () => {
  it('uses relay.cjs beside the host bundle when it is there', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'lc-relay-'))
    const bundle = path.join(dir, 'light-code.cjs')
    writeFileSync(bundle, '')
    expect(defaultRelayCommand(bundle)).toEqual([process.execPath, bundle, '--opencode-mcp'])
    writeFileSync(path.join(dir, 'relay.cjs'), '')
    expect(defaultRelayCommand(bundle)).toEqual([process.execPath, path.join(dir, 'relay.cjs'), '--opencode-mcp'])
  })

  it('falls back to the host bundle with no bundle path', () => {
    expect(defaultRelayCommand(undefined)).toEqual([process.execPath, '--opencode-mcp'])
  })
})

const built = path.join(import.meta.dirname, '..', 'dist', 'relay.cjs')

describe.skipIf(!existsSync(built))('the built relay.cjs', () => {
  it('answers tools/list and tools/call through the host, with the token', async () => {
    const seen: string[] = []
    const host = createServer((request, response) => {
      seen.push(`${request.method ?? ''} ${request.url ?? ''} ${String(request.headers['x-lightcode-tools-token'])}`)
      response.setHeader('content-type', 'application/json')
      if (request.url === '/api/opencode/tools') response.end(JSON.stringify({ tools: [{ name: 'search_docs', description: 'Search.', inputSchema: { type: 'object' } }] }))
      else response.end(JSON.stringify({ content: 'found it', isError: false, images: [] }))
    })
    await new Promise<void>((resolve) => host.listen(0, '127.0.0.1', resolve))
    const port = (host.address() as { port: number }).port
    const child = spawn(process.execPath, [built, '--opencode-mcp'], { env: { ...process.env, LIGHTCODE_TOOLS_URL: `http://127.0.0.1:${String(port)}`, LIGHTCODE_TOOLS_TOKEN: 'tok' }, stdio: ['pipe', 'pipe', 'inherit'] })
    const answers = new Map<number, unknown>()
    let buffer = ''
    child.stdout.on('data', (chunk: Buffer) => {
      buffer += chunk.toString()
      let at
      while ((at = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, at)
        buffer = buffer.slice(at + 1)
        const message = JSON.parse(line) as { id?: number; result?: unknown }
        if (message.id !== undefined) answers.set(message.id, message.result)
      }
    })
    const send = (message: unknown) => child.stdin.write(`${JSON.stringify(message)}\n`)
    const answer = async (id: number) => {
      for (let i = 0; i < 200 && !answers.has(id); i++) await new Promise((resolve) => setTimeout(resolve, 25))
      return answers.get(id)
    }
    try {
      send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } })
      await answer(1)
      send({ jsonrpc: '2.0', method: 'notifications/initialized' })
      send({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
      expect(await answer(2)).toMatchObject({ tools: [{ name: 'search_docs' }] })
      send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'search_docs', arguments: { query: 'x' } } })
      expect(await answer(3)).toMatchObject({ content: [{ type: 'text', text: 'found it' }] })
      expect(seen).toContain('GET /api/opencode/tools tok')
      expect(seen).toContain('POST /api/opencode/call tok')
    } finally {
      child.kill()
      host.close()
    }
  }, 15_000)
})
