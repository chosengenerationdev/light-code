import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cachedEnvironmentCheck } from './envCache.js'
import type { EnvironmentCheck } from './missingPackages.js'

describe('the package check shared by a codebase’s chats', () => {
  let root: string
  let interpreter: string
  let site: string
  let cache: string
  let asked: number
  const inner: EnvironmentCheck = async (query) => {
    asked++
    return { missingModules: query.modules.filter((m) => m === 'polars'), missingDistributions: [] }
  }

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-envcache-'))
    interpreter = path.join(root, 'venv', 'Scripts', 'python.exe')
    site = path.join(root, 'venv', 'Lib', 'site-packages')
    cache = path.join(root, 'shared')
    await fs.mkdir(path.dirname(interpreter), { recursive: true })
    await fs.writeFile(interpreter, '')
    await fs.mkdir(site, { recursive: true })
    asked = 0
  })
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true })
  })

  const check = (dir: string | undefined = cache): EnvironmentCheck => cachedEnvironmentCheck(inner, { interpreter, env: {}, dir })

  it('asks Python once for every chat while the environment is unchanged', async () => {
    const query = { modules: ['polars', 'json'], distributions: [] }
    expect(await check()(query)).toEqual({ missingModules: ['polars'], missingDistributions: [] })
    // Another chat: its own check, the same shared folder.
    expect(await check()(query)).toEqual({ missingModules: ['polars'], missingDistributions: [] })
    expect(asked).toBe(1)
  })

  it('asks again once a package is installed, or the question changes', async () => {
    const query = { modules: ['polars'], distributions: [] }
    await check()(query)
    await check()({ modules: ['polars', 'requests'], distributions: [] })
    expect(asked).toBe(2)
    // Installing adds a folder to site-packages, which changes its time.
    await fs.mkdir(path.join(site, 'polars'))
    const later = new Date(Date.now() + 5000)
    await fs.utimes(site, later, later)
    await check()(query)
    expect(asked).toBe(3)
  })

  it('keeps nothing where it cannot tell what decides the answer', async () => {
    await fs.rm(site, { recursive: true })
    const query = { modules: ['polars'], distributions: [] }
    await check()(query)
    await check()(query)
    await check(undefined)(query)
    expect(asked).toBe(3)
  })
})
