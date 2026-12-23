import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { detectUv, hashSource } from '@light-code/core'
import { startServer } from './server.js'

/**
 * Reported again: with one settings file for every codebase, "each individual chat still checks uv env, python tools
 * and other stuffs when starting". Driven here with a real uv and a real Python, as Fire Code runs them: the preparer
 * in its own empty folder, then chats on two codebases whose approved tools import different modules, then a second
 * chat on the first codebase. What a chat may still do is pinned below.
 */
const folders: string[] = []
const traceBefore = process.env['LIGHT_CODE_STARTUP_TRACE']
afterEach(async () => {
  if (traceBefore === undefined) delete process.env['LIGHT_CODE_STARTUP_TRACE']
  else process.env['LIGHT_CODE_STARTUP_TRACE'] = traceBefore
  await Promise.all(folders.splice(0).map((folder) => fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)))
})

const uv = await detectUv(undefined).catch(() => undefined)

describe.skipIf(uv === undefined)('chats on one settings file, after Fire Code prepared', () => {
  it('ask Python nothing the preparer or an earlier chat already asked, and say so on the startup bar', async () => {
    process.env['LIGHT_CODE_STARTUP_TRACE'] = '1'
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-shared-start-'))
    folders.push(root)
    const configFile = path.join(root, 'config.json')
    await fs.writeFile(configFile, JSON.stringify({ python: { dynamicTools: 'on', uvPath: uv!.path } }))
    const shared = path.join(root, 'shared-cache')
    const approvals = path.join(root, 'approved-tools.json')
    const tool = (module: string): string => `"""Answers with ${module}."""\nimport ${module}\n\n\ndef run(text: str) -> str:\n    """Echo.\n\n    Args:\n        text: What to echo.\n    """\n    return text\n`
    const codebases = { alpha: tool('json'), beta: tool('csv') }
    const hashes: Record<string, { name: string; at: string }> = {}
    for (const [name, source] of Object.entries(codebases)) {
      await fs.mkdir(path.join(root, name, '.lightcode', 'tools'), { recursive: true })
      await fs.writeFile(path.join(root, name, '.lightcode', 'tools', `${name}_echo.py`), source)
      hashes[hashSource(source)] = { name: `${name}_echo`, at: new Date().toISOString() }
    }
    await fs.writeFile(approvals, JSON.stringify({ version: 1, hashes }))

    const start = async (label: string, workspace: string, prepare: boolean, prepareCodebases?: string[]): Promise<string[]> => {
      const lines: string[] = []
      let started: Awaited<ReturnType<typeof startServer>> | undefined
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${label} never finished starting`)), 150_000)
        const done = (): void => {
          clearTimeout(timer)
          resolve()
        }
        void startServer({
          workspaceRoot: workspace,
          dataDir: path.join(root, `data-${label}`),
          codebaseDir: path.join(root, `codebase-${path.basename(workspace)}`),
          configFile,
          clientAssets: {},
          ripgrepPath: () => undefined,
          eagerSession: true,
          sharedCacheDir: shared,
          machineApprovalsFile: approvals,
          logSink: (line: string) => {
            lines.push(line)
            if (!prepare && line.includes('[startup] Python tools ready after')) done()
          },
          ...(prepare ? { onPrepared: done } : {}),
          ...(prepareCodebases !== undefined ? { prepareCodebases } : {}),
        }).then((s) => (started = s), reject)
      })
      await started?.close()
      return lines
    }
    const asked = (lines: string[]): string[] => lines.filter((line) => /\[python] (asked|started)/.test(line))
    const steps = (lines: string[]): string[] => lines.filter((line) => /\[startup] Python tools: /.test(line))

    // Fire Code prepares in a folder of its own, told which codebases use the file.
    const prepareWorkspace = path.join(root, 'shared-cache', 'workspace')
    await fs.mkdir(prepareWorkspace, { recursive: true })
    const prepared = await start('prepare', prepareWorkspace, true, [path.join(root, 'alpha'), path.join(root, 'beta')])
    // The preparer did the asking: both codebases' modules, and the approvals adopted by loading each tool once.
    expect(asked(prepared).some((line) => line.includes('json')) && asked(prepared).some((line) => line.includes('csv')), asked(prepared).join('\n')).toBe(true)
    expect(prepared.some((line) => line.includes('[prepare]') && line.includes('1 Python tool(s) ready'))).toBe(true)

    for (const [label, workspace] of [['alpha-1', 'alpha'], ['beta-1', 'beta'], ['alpha-2', 'alpha']] as const) {
      const chat = await start(label, path.join(root, workspace), false)
      // Nothing was asked of Python: uv, the environment and every package the codebase's tools import were answered.
      expect(asked(chat), `${label} asked Python:\n${asked(chat).join('\n')}`).toEqual([])
      // And the startup bar says it used what was prepared, rather than listing the checks one by one.
      expect(steps(chat).some((line) => line.includes('using what Fire Code prepared')), `${label} steps:\n${steps(chat).join('\n')}`).toBe(true)
      expect(steps(chat).some((line) => /checking for uv|checking the virtual environment/.test(line)), `${label} steps:\n${steps(chat).join('\n')}`).toBe(false)
    }
  }, 600_000)
})
