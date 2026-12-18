import { createRequire } from 'node:module'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import url from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import type { PreparedReport } from '@light-code/core'
import { startServer } from './server.js'

/**
 * Fire Code's "one settings file for every codebase" (asked for: "we can do this check only once when Fire Code
 * starts and future chats or sessions can be started very quick"). Fire Code starts one host with `--prepare`: it
 * does what a chat does when it starts - skills, Python, every MCP server - and says what it found, writing what it
 * learned into the shared cache folder every later chat reads. This drives a real host with a real MCP server that
 * starts and one that cannot.
 */
const coreRequire = createRequire(path.join(path.dirname(url.fileURLToPath(import.meta.url)), '..', '..', '..', 'packages', 'core', 'package.json'))
const esm = (name: string): string => url.pathToFileURL(coreRequire.resolve(name).replace(/[\\/]cjs[\\/]/, `${path.sep}esm${path.sep}`)).href
const zod = url.pathToFileURL(coreRequire.resolve('zod')).href

let running: Awaited<ReturnType<typeof startServer>> | undefined
const folders: string[] = []
afterEach(async () => {
  await running?.close()
  running = undefined
  await Promise.all(folders.splice(0).map((folder) => fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)))
})

describe('preparing once for every codebase', () => {
  it('starts every MCP server, reports which answered and which could not, and leaves their tools in the shared cache', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-prepare-'))
    folders.push(root)
    const server = path.join(root, 'server.mjs')
    await fs.writeFile(
      server,
      [
        `import { McpServer } from '${esm('@modelcontextprotocol/sdk/server/mcp.js')}'`,
        `import { StdioServerTransport } from '${esm('@modelcontextprotocol/sdk/server/stdio.js')}'`,
        `import { z } from '${zod}'`,
        `const server = new McpServer({ name: 'good', version: '1.0.0' })`,
        `server.registerTool('greet', { description: 'Greets someone.', inputSchema: { name: z.string() } }, async ({ name }) => ({ content: [{ type: 'text', text: name }] }))`,
        `await server.connect(new StdioServerTransport())`,
      ].join('\n'),
    )
    const configFile = path.join(root, 'config.json')
    await fs.writeFile(configFile, JSON.stringify({ mcpServers: { good: { command: process.execPath, args: [server] }, broken: { command: path.join(root, 'no-such-program.exe') } } }))
    const workspace = path.join(root, 'workspace')
    const shared = path.join(root, 'shared-cache')
    await fs.mkdir(workspace, { recursive: true })

    const report = await new Promise<PreparedReport>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('the host never said it was prepared')), 60_000)
      void startServer({
        workspaceRoot: workspace,
        dataDir: path.join(root, 'data'),
        configFile,
        clientAssets: {},
        ripgrepPath: () => undefined,
        // No noToken: an eager session is opened only for the single local user, as in Fire Code.
        logSink: () => undefined,
        eagerSession: true,
        sharedCacheDir: shared,
        onPrepared: (prepared) => {
          clearTimeout(timer)
          resolve(prepared)
        },
      }).then((started) => (running = started), reject)
    })

    expect(report.mcpReady).toEqual(['good'])
    expect(report.mcpFailed.map((f) => f.name)).toEqual(['broken'])
    expect(report.mcpFailed[0]?.reason.length).toBeGreaterThan(0)
    expect(report.seconds).toBeGreaterThanOrEqual(0)
    // What every later chat reads instead of waiting for the server: in the shared folder, not the chat's own.
    await expect.poll(async () => (await fs.readFile(path.join(shared, 'mcp-tools.json'), 'utf8').catch(() => '')).includes('greet'), { timeout: 10_000 }).toBe(true)
  }, 120_000)
})
