import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cachedEnvironmentCheck, cachedProgram, detectUvCached } from './envCache.js'
import type { EnvironmentCheck } from './missingPackages.js'

describe('the package check shared by a codebase’s chats', () => {
  let root: string
  let interpreter: string
  let site: string
  let cache: string
  let asked: number
  let questions: string[][]
  const inner: EnvironmentCheck = async (query) => {
    asked++
    questions.push([...query.modules, ...query.distributions])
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
    questions = []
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

  it('asks again once a package is installed, or about a module not asked before - and only about that one', async () => {
    const query = { modules: ['polars'], distributions: [] }
    await check()(query)
    expect(await check()({ modules: ['polars', 'requests'], distributions: [] })).toEqual({ missingModules: ['polars'], missingDistributions: [] })
    expect(asked).toBe(2)
    expect(questions[1]).toEqual(['requests'])
    // Installing adds a folder to site-packages, which changes its time.
    await fs.mkdir(path.join(site, 'polars'))
    const later = new Date(Date.now() + 5000)
    await fs.utimes(site, later, later)
    await check()(query)
    expect(asked).toBe(3)
  })

  // Reported: each chat still checked at start. Every codebase's tools import a different set of modules, and the
  // answers were kept per whole question, so the second codebase asked again about modules the first had settled.
  it('answers a codebase whose tools import a different set from what other codebases asked', async () => {
    await check()({ modules: ['json', 'polars'], distributions: [] })
    await check()({ modules: ['csv', 'requests'], distributions: [] })
    expect(asked).toBe(2)
    // A third codebase, any mix of names already asked: nothing is asked.
    expect(await check()({ modules: ['requests', 'polars', 'json'], distributions: [] })).toEqual({ missingModules: ['polars'], missingDistributions: [] })
    expect(await check()({ modules: ['csv'], distributions: [] })).toEqual({ missingModules: [], missingDistributions: [] })
    expect(asked).toBe(2)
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

// Reported: chats kept "checking uv and tools" again. Fire Code prepares once at launch; the answers used to expire after
// a day, so after a day open every new or woken chat checked for itself. Kept now while what decides them is unchanged.
describe('the shared answers do not expire while nothing they depend on changed', () => {
  let root: string
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-envcache-age-'))
  })
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true })
  })
  const day = 24 * 60 * 60_000

  it('keeps the package answer for days while the environment is unchanged', async () => {
    const interpreter = path.join(root, 'venv', 'Scripts', 'python.exe')
    await fs.mkdir(path.dirname(interpreter), { recursive: true })
    await fs.writeFile(interpreter, '')
    await fs.mkdir(path.join(root, 'venv', 'Lib', 'site-packages'), { recursive: true })
    let asked = 0
    const inner: EnvironmentCheck = async () => {
      asked++
      return { missingModules: [], missingDistributions: [] }
    }
    const start = Date.now()
    const at = (offset: number) => cachedEnvironmentCheck(inner, { interpreter, env: {}, dir: path.join(root, 'shared'), now: () => start + offset })
    const query = { modules: ['json'], distributions: [] }
    await at(0)(query)
    await at(3 * day)(query)
    expect(asked).toBe(1)
    // Still a limit, so an answer nobody can account for does not live for ever.
    await at(31 * day)(query)
    expect(asked).toBe(2)
  })

  it("keeps where uv is for days while uv's own file is unchanged", async () => {
    const shared = path.join(root, 'shared')
    // node answers --version like uv does: a real program to look for, and a real file to stamp.
    const first = await detectUvCached(process.execPath, shared)
    expect(first?.path).toBe(process.execPath)
    const written = JSON.parse(await fs.readFile(path.join(shared, 'python-env-cache.json'), 'utf8')) as { uv: { at: number; stamp?: string } }
    expect(written.uv.stamp).toBeDefined()
    // Three days on: the same answer, not asked again (the entry is not rewritten).
    expect(await detectUvCached(process.execPath, shared, written.uv.at + 3 * day)).toEqual(first)
    const after = JSON.parse(await fs.readFile(path.join(shared, 'python-env-cache.json'), 'utf8')) as { uv: { at: number } }
    expect(after.uv.at).toBe(written.uv.at)
  })

  it('asks again when the program it found has changed or gone', async () => {
    const shared = path.join(root, 'shared')
    await fs.mkdir(shared, { recursive: true })
    const key = JSON.stringify([process.execPath, process.env['PATH'] ?? process.env['Path'] ?? ''])
    // A stamp that no longer matches the file: an upgrade of uv.
    await fs.writeFile(path.join(shared, 'python-env-cache.json'), JSON.stringify({ uv: { key, at: Date.now(), info: { path: process.execPath, version: '0.0.1' }, stamp: 'old' } }))
    expect((await detectUvCached(process.execPath, shared))?.version).not.toBe('0.0.1')
  })
})

// git and the expert's command line, looked for once for every chat sharing the folder.
describe('a program found once for every chat', () => {
  it('is answered from the shared file while its file is unchanged, and found again when it changes', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-envcache-program-'))
    try {
      const program = path.join(root, 'git.exe')
      await fs.writeFile(program, 'one')
      let probes = 0
      const probe = async () => {
        probes++
        return { path: program, ok: true }
      }
      const ask = () => cachedProgram(path.join(root, 'shared'), 'git', 'PATH', probe, (value) => value.path)
      expect(await ask()).toEqual({ path: program, ok: true })
      expect(await ask()).toEqual({ path: program, ok: true })
      expect(probes).toBe(1)
      await fs.writeFile(program, 'a newer git')
      await ask()
      expect(probes).toBe(2)
      // No shared folder: asked each time.
      await cachedProgram(undefined, 'git', 'PATH', probe, (value) => value.path)
      expect(probes).toBe(3)
    } finally {
      await fs.rm(root, { recursive: true, force: true })
    }
  })
})
