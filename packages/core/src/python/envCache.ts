import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { EnvironmentCheck } from './missingPackages.js'
import { detectUv, type UvInfo } from './uv.js'

/*
 * What every chat of a codebase used to find out again for itself when it started: where uv is, and which of the
 * tools' packages the environment lacks. Each answer cost a program start - `uv --version`, then a Python
 * interpreter scanning site-packages - which on a managed machine (a scanner opening every file) is seconds, in every
 * new or woken chat. Both are kept in one small file in the folder the codebase's chats share (`venvRoot`, Fire Code's
 * `projects/<id>/codebase`), so the first chat pays and the rest read.
 *
 * Kept only while what decides the answer is unchanged:
 * - uv: the configured path or PATH, as given, and uv's own file unchanged (its time and size) - so an upgrade or an
 *   uninstall is noticed at once. When the file cannot be looked at (not found, or a bare command), a day at most.
 * - packages: the interpreter, its file's time, the time of every site-packages folder beside it (installing or
 *   removing a package adds or removes a folder there, which changes it), the environment variables that move
 *   Python's search path, and the question asked. No site-packages folder found: never kept.
 * Neither expires after a day any more when what decides it is unchanged (reported: chats kept "checking uv and tools"
 * again - Fire Code prepares once at launch, and after a day open every new or woken chat found the answers expired and
 * checked for itself). 30 days at most, so a file of answers nobody can account for does not live for ever.
 * A file that cannot be read or written costs only the program start it would have saved.
 */

const FILE = 'python-env-cache.json'
/** Written by Fire Code's preparing host into the shared folder when it has worked out what chats need. */
export const PREPARED_MARKER = 'prepared.json'
const MAX_AGE_MS = 24 * 60 * 60_000
/** For an answer whose inputs are checked each time it is used. */
const CHECKED_MAX_AGE_MS = 30 * 24 * 60 * 60_000
const KEEP_CHECKS = 20

interface CacheFile {
  uv?: { key: string; at: number; info: UvInfo | null; stamp?: string }
  /** Before 0.261 answers were kept per question (the exact list asked); read no more, dropped on the next write. */
  checks?: Record<string, unknown>
  /**
   * Per environment (interpreter, its file, its site-packages folders, the variables that move Python's search path):
   * what is known of each module and distribution, true when present. Kept per name rather than per question
   * (reported: chats still checked at start) - every codebase's tools import a different set, so a whole-question key
   * missed for every codebase however many times the same modules had been checked.
   */
  envs?: Record<string, { at: number; modules: Record<string, boolean>; distributions: Record<string, boolean> }>
  /** Programs found once for every chat (git, the expert's command line), while their file is unchanged. */
  programs?: Record<string, { at: number; stamp?: string; value: unknown }>
}

async function readCache(dir: string): Promise<CacheFile> {
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(path.join(dir, FILE), 'utf8'))
    return parsed !== null && typeof parsed === 'object' ? (parsed as CacheFile) : {}
  } catch {
    return {}
  }
}

/** Re-read and merged before writing: another chat of the codebase may have written meanwhile. */
async function updateCache(dir: string, change: (cache: CacheFile) => void): Promise<void> {
  try {
    await fs.mkdir(dir, { recursive: true })
    const cache = await readCache(dir)
    change(cache)
    const temp = path.join(dir, `${FILE}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`)
    await fs.writeFile(temp, JSON.stringify(cache))
    try {
      await fs.rename(temp, path.join(dir, FILE))
    } catch {
      await fs.rm(temp, { force: true })
    }
  } catch {
    // Not kept: the next chat asks again.
  }
}

const fresh = (at: unknown, now: number, maxAge = MAX_AGE_MS): boolean => typeof at === 'number' && now - at >= 0 && now - at < maxAge

/** uv's file as it is now (time and size), or undefined when it cannot be looked at. */
async function fileStamp(file: string | undefined): Promise<string | undefined> {
  if (file === undefined) return undefined
  for (const candidate of path.isAbsolute(file) ? [file] : onPath(file)) {
    try {
      const stat = await fs.stat(candidate)
      if (stat.isFile()) return `${candidate}|${String(stat.mtimeMs)}:${String(stat.size)}`
    } catch {
      // Not this one.
    }
  }
  return undefined
}

/** Where a bare command ("uv") may be, in PATH order - as Windows finds it, with PATHEXT. */
function onPath(command: string): string[] {
  const dirs = (process.env['PATH'] ?? process.env['Path'] ?? '').split(path.delimiter).filter((dir) => dir.length > 0)
  const extensions = process.platform === 'win32' && path.extname(command) === '' ? (process.env['PATHEXT'] ?? '.EXE;.CMD;.BAT').split(';').filter((e) => e.length > 0) : ['']
  return dirs.flatMap((dir) => extensions.map((extension) => path.join(dir, command + extension.toLowerCase())))
}

/** `detectUv`, answered from the shared file while the same path or PATH was given within a day. */
export async function detectUvCached(configuredPath: string | undefined, dir: string | undefined, now = Date.now(), onAsk?: () => void): Promise<UvInfo | undefined> {
  if (dir === undefined) {
    onAsk?.()
    return detectUv(configuredPath)
  }
  const key = JSON.stringify([configuredPath?.trim() ?? '', process.env['PATH'] ?? process.env['Path'] ?? ''])
  const cached = (await readCache(dir)).uv
  if (cached !== undefined && cached.key === key) {
    const stamp = cached.stamp !== undefined ? await fileStamp(cached.info?.path) : undefined
    if (stamp !== undefined ? stamp === cached.stamp && fresh(cached.at, now, CHECKED_MAX_AGE_MS) : fresh(cached.at, now)) return cached.info ?? undefined
  }
  onAsk?.()
  const info = await detectUv(configuredPath)
  const stamp = await fileStamp(info?.path)
  await updateCache(dir, (cache) => {
    cache.uv = { key, at: now, info: info ?? null, ...(stamp !== undefined ? { stamp } : {}) }
  })
  return info
}

/** The site-packages folders an interpreter at this path uses: a venv's, or an installation's own. */
async function sitePackages(interpreter: string): Promise<string[]> {
  const bin = path.dirname(interpreter)
  const root = path.dirname(bin)
  const candidates = [path.join(bin, 'Lib', 'site-packages'), path.join(root, 'Lib', 'site-packages')]
  for (const base of [path.join(root, 'lib'), path.join(bin, 'lib')]) {
    try {
      for (const name of await fs.readdir(base)) if (/^python\d/.test(name)) candidates.push(path.join(base, name, 'site-packages'))
    } catch {
      // No such folder.
    }
  }
  const found: string[] = []
  for (const candidate of [...new Set(candidates)]) {
    try {
      if ((await fs.stat(candidate)).isDirectory()) found.push(candidate)
    } catch {
      // Not there.
    }
  }
  return found
}

/** What decides the answer, as one hash; undefined when it cannot be told (then nothing is kept). */
async function environmentKey(interpreter: string, env: NodeJS.ProcessEnv): Promise<string | undefined> {
  const folders = await sitePackages(interpreter)
  if (folders.length === 0) return undefined
  const times: string[] = []
  try {
    times.push(String((await fs.stat(interpreter)).mtimeMs))
    for (const folder of folders) times.push(`${folder}=${(await fs.stat(folder)).mtimeMs}`)
  } catch {
    return undefined
  }
  const moves = ['PYTHONPATH', 'PYTHONHOME', 'PYTHONUSERBASE', 'PYTHONNOUSERSITE', 'VIRTUAL_ENV'].map((name) => `${name}=${env[name] ?? ''}`)
  return createHash('sha256').update(JSON.stringify([path.resolve(interpreter), times, moves])).digest('hex')
}

/**
 * An `EnvironmentCheck` that asks the interpreter only about names not already known for this environment, by any
 * chat of any codebase sharing the folder - and not at all when every name is known. `onAsk` hears each real ask.
 */
export function cachedEnvironmentCheck(
  inner: EnvironmentCheck,
  options: { interpreter: string; env: NodeJS.ProcessEnv; dir: string | undefined; now?: () => number; onAsk?: (query: { modules: string[]; distributions: string[] }) => void },
): EnvironmentCheck {
  if (options.dir === undefined) {
    return async (query) => {
      if (query.modules.length + query.distributions.length > 0) options.onAsk?.(query)
      return inner(query)
    }
  }
  const dir = options.dir
  const now = options.now ?? Date.now
  return async (query) => {
    const key = await environmentKey(options.interpreter, options.env)
    if (key === undefined) {
      options.onAsk?.(query)
      return inner(query)
    }
    const known = (await readCache(dir)).envs?.[key]
    const usable = known !== undefined && fresh(known.at, now(), CHECKED_MAX_AGE_MS) ? known : undefined
    const modules = usable?.modules ?? {}
    const distributions = usable?.distributions ?? {}
    const unknown = {
      modules: [...new Set(query.modules)].filter((name) => typeof modules[name] !== 'boolean'),
      distributions: [...new Set(query.distributions)].filter((name) => typeof distributions[name] !== 'boolean'),
    }
    const fresher = { modules: { ...modules }, distributions: { ...distributions } }
    if (unknown.modules.length + unknown.distributions.length > 0) {
      options.onAsk?.(unknown)
      const answer = await inner(unknown)
      for (const name of unknown.modules) fresher.modules[name] = !answer.missingModules.includes(name)
      for (const name of unknown.distributions) fresher.distributions[name] = !answer.missingDistributions.includes(name)
      const at = usable?.at ?? now()
      await updateCache(dir, (cache) => {
        // Merged with what another chat may have added meanwhile; the newest few environments kept.
        const before = cache.envs?.[key]
        const envs = { ...(cache.envs ?? {}), [key]: { at, modules: { ...(before?.modules ?? {}), ...fresher.modules }, distributions: { ...(before?.distributions ?? {}), ...fresher.distributions } } }
        cache.envs = Object.fromEntries(Object.entries(envs).sort((a, b) => b[1].at - a[1].at).slice(0, KEEP_CHECKS))
        delete cache.checks
      })
    }
    return {
      missingModules: query.modules.filter((name) => fresher.modules[name] === false),
      missingDistributions: query.distributions.filter((name) => fresher.distributions[name] === false),
    }
  }
}

/**
 * A program's answer (is git there; where the expert's command line is) found once for every chat sharing the folder,
 * while the program's file is unchanged - `stampOf` names the file from the answer. Undefined `dir`: asked each time.
 */
export async function cachedProgram<T>(
  dir: string | undefined,
  name: string,
  key: string,
  probe: () => Promise<T>,
  stampOf: (value: T) => string | undefined,
  now = Date.now(),
): Promise<T> {
  if (dir === undefined) return probe()
  const slot = `${name}|${key}`
  const cached = (await readCache(dir)).programs?.[slot]
  if (cached !== undefined) {
    const stamp = cached.stamp !== undefined ? await fileStamp(cached.stamp.split('|')[0]) : undefined
    if (stamp !== undefined ? stamp === cached.stamp && fresh(cached.at, now, CHECKED_MAX_AGE_MS) : fresh(cached.at, now)) return cached.value as T
  }
  const value = await probe()
  const stamp = await fileStamp(stampOf(value))
  await updateCache(dir, (cache) => {
    cache.programs = { ...(cache.programs ?? {}), [slot]: { at: now, value, ...(stamp !== undefined ? { stamp } : {}) } }
  })
  return value
}

/** For "Install" and similar: the next check asks the interpreter whatever the file says. */
export async function forgetEnvironmentChecks(dir: string | undefined): Promise<void> {
  if (dir === undefined) return
  await updateCache(dir, (cache) => {
    delete cache.checks
    delete cache.envs
  })
}
