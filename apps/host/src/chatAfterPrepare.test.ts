import { createRequire } from 'node:module'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import url from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { startServer } from './server.js'

/**
 * Reported more than once: with one settings file for every codebase, "each chat still checks tools and uv". Measured
 * with a real preparer and then real chats on one shared folder, every start-up step named (LIGHT_CODE_STARTUP_TRACE):
 * a chat read every skill folder six to eight times (the schedule list reloaded them on each MCP and tool change), and
 * the shared answers expired a day after Fire Code prepared. This holds what a chat after the preparer may still do.
 */
const coreRequire = createRequire(path.join(path.dirname(url.fileURLToPath(import.meta.url)), '..', '..', '..', 'packages', 'core', 'package.json'))
const esm = (name: string): string => url.pathToFileURL(coreRequire.resolve(name).replace(/[\\/]cjs[\\/]/, `${path.sep}esm${path.sep}`)).href
const zod = url.pathToFileURL(coreRequire.resolve('zod')).href

const folders: string[] = []
const traceBefore = process.env['LIGHT_CODE_STARTUP_TRACE']
afterEach(async () => {
  if (traceBefore === undefined) delete process.env['LIGHT_CODE_STARTUP_TRACE']
  else process.env['LIGHT_CODE_STARTUP_TRACE'] = traceBefore
  await Promise.all(folders.splice(0).map((folder) => fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)))
})

describe('a chat started after Fire Code prepared', () => {
  it('reuses what the preparer found and reads its skill folders a few times at most', async () => {
    process.env['LIGHT_CODE_STARTUP_TRACE'] = '1'
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-after-prepare-'))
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
    // node stands in for uv: it answers --version, and it is a real file whose stamp the cache keeps.
    await fs.writeFile(configFile, JSON.stringify({ python: { dynamicTools: 'on', uvPath: process.execPath }, mcpServers: { good: { command: process.execPath, args: [server] } } }))
    const shared = path.join(root, 'shared-cache')

    const start = async (label: string, prepare: boolean): Promise<string[]> => {
      const workspace = path.join(root, `ws-${label}`)
      await fs.mkdir(path.join(workspace, '.lightcode', 'skills'), { recursive: true })
      await fs.writeFile(path.join(workspace, '.lightcode', 'skills', 'deploy.md'), '---\nname: deploy\ndescription: How to deploy.\n---\nSteps.\n')
      const lines: string[] = []
      let started: Awaited<ReturnType<typeof startServer>> | undefined
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${label} never finished starting`)), 60_000)
        const done = (): void => {
          clearTimeout(timer)
          // A moment for the start's later events (MCP connecting, the tool list changing) to run.
          setTimeout(resolve, prepare ? 0 : 2_500)
        }
        void startServer({
          workspaceRoot: workspace,
          dataDir: path.join(root, `data-${label}`),
          configFile,
          clientAssets: {},
          ripgrepPath: () => undefined,
          eagerSession: true,
          sharedCacheDir: shared,
          logSink: (line: string) => {
            lines.push(line)
            if (!prepare && line.includes('[startup] MCP servers ready after')) done()
          },
          ...(prepare ? { onPrepared: done } : {}),
        }).then((s) => (started = s), reject)
      })
      await started?.close()
      return lines
    }

    await start('prepare', true)
    const cacheFile = path.join(shared, 'python-env-cache.json')
    const prepared = JSON.parse(await fs.readFile(cacheFile, 'utf8')) as { uv?: { at: number; stamp?: string } }
    expect(prepared.uv?.stamp).toBeDefined()

    const chat = await start('chat', false)
    const skillReads = chat.filter((line) => line.includes('[startup] Skills: reading')).length
    expect(skillReads).toBeGreaterThan(0)
    expect(skillReads).toBeLessThanOrEqual(3)
    // uv was not looked for again: the preparer's answer is the one in the file.
    const after = JSON.parse(await fs.readFile(cacheFile, 'utf8')) as { uv?: { at: number } }
    expect(after.uv?.at).toBe(prepared.uv?.at)
    // The MCP tools came from the shared list: the chat was ready before its own server had started and listed them.
    const ready = chat.findIndex((line) => line.includes('[startup] MCP servers ready after'))
    const listed = chat.findIndex((line) => /MCP server "good" took/.test(line))
    expect(ready).toBeGreaterThanOrEqual(0)
    if (listed >= 0) expect(ready).toBeLessThan(listed)
  }, 180_000)
})
