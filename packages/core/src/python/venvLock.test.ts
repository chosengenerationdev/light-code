import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ensureVenv, venvPythonPath } from './uv.js'
import type { EnsureVenvOptions } from './uv.js'

/**
 * Several hosts creating one shared environment at once (Fire Code, one settings file for every codebase: the
 * preparing host and every chat started at launch). Reported as "stuck while preparing, super slow": each ran
 * `uv venv`, which replaces an environment that exists, so they recreated it under one another.
 */
const dirs: string[] = []
afterEach(async () => {
  for (const dir of dirs.splice(0)) await fs.rm(dir, { recursive: true, force: true })
})

async function tempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-venv-lock-'))
  dirs.push(dir)
  return dir
}

function fakeUv(calls: { n: number }): NonNullable<EnsureVenvOptions['create']> {
  return async (options) => {
    calls.n += 1
    // Slow enough that every caller arrives while the first is still creating it.
    await new Promise((resolve) => setTimeout(resolve, 300))
    const python = venvPythonPath(options.venvDir)
    await fs.mkdir(path.dirname(python), { recursive: true })
    await fs.writeFile(python, '')
  }
}

describe('creating the shared Python environment', () => {
  it('is done once when several processes ask at the same moment; the others wait and use it', async () => {
    const venvDir = path.join(await tempDir(), 'python-venv')
    const calls = { n: 0 }
    const options = { uv: { path: 'uv', version: '0.0.0' }, venvDir, env: {}, create: fakeUv(calls) }
    const answers = await Promise.all(Array.from({ length: 6 }, () => ensureVenv(options)))
    expect(calls.n).toBe(1)
    expect(new Set(answers)).toEqual(new Set([venvPythonPath(venvDir)]))
    await expect(fs.stat(`${venvDir}.creating`)).rejects.toThrow()
  })

  it('takes over a lock left by a process that is gone', async () => {
    const venvDir = path.join(await tempDir(), 'python-venv')
    // A pid that does not exist.
    await fs.writeFile(`${venvDir}.creating`, JSON.stringify({ pid: 2 ** 30, at: Date.now() }))
    const calls = { n: 0 }
    await ensureVenv({ uv: { path: 'uv', version: '0.0.0' }, venvDir, env: {}, create: fakeUv(calls) })
    expect(calls.n).toBe(1)
  })

  it('releases the lock when creating fails, so the next try is not kept waiting', async () => {
    const venvDir = path.join(await tempDir(), 'python-venv')
    const failing: NonNullable<EnsureVenvOptions['create']> = async () => {
      throw new Error('no network')
    }
    await expect(ensureVenv({ uv: { path: 'uv', version: '0.0.0' }, venvDir, env: {}, create: failing })).rejects.toThrow('no network')
    await expect(fs.stat(`${venvDir}.creating`)).rejects.toThrow()
  })
})
