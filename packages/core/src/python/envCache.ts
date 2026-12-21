import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { EnvironmentAnswer, EnvironmentCheck } from './missingPackages.js'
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
const MAX_AGE_MS = 24 * 60 * 60_000
/** For an answer whose inputs are checked each time it is used. */
const CHECKED_MAX_AGE_MS = 30 * 24 * 60 * 60_000
const KEEP_CHECKS = 20

interface CacheFile {
  uv?: { key: string; at: number; info: UvInfo | null; stamp?: string }
  checks?: Record<string, { at: number; answer: EnvironmentAnswer }>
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
export async function detectUvCached(configuredPath: string | undefined, dir: string | undefined, now = Date.now()): Promise<UvInfo | undefined> {
  if (dir === undefined) return detectUv(configuredPath)
  const key = JSON.stringify([configuredPath?.trim() ?? '', process.env['PATH'] ?? process.env['Path'] ?? ''])
  const cached = (await readCache(dir)).uv
  if (cached !== undefined && cached.key === key) {
    const stamp = cached.stamp !== undefined ? await fileStamp(cached.info?.path) : undefined
    if (stamp !== undefined ? stamp === cached.stamp && fresh(cached.at, now, CHECKED_MAX_AGE_MS) : fresh(cached.at, now)) return cached.info ?? undefined
  }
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
async function checkKey(interpreter: string, env: NodeJS.ProcessEnv, query: { modules: string[]; distributions: string[] }): Promise<string | undefined> {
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
  const asked = [[...query.modules].sort(), [...query.distributions].sort()]
  return createHash('sha256').update(JSON.stringify([path.resolve(interpreter), times, moves, asked])).digest('hex')
}

/** An `EnvironmentCheck` that asks the interpreter only when nothing deciding its answer changed since the last ask. */
export function cachedEnvironmentCheck(
  inner: EnvironmentCheck,
  options: { interpreter: string; env: NodeJS.ProcessEnv; dir: string | undefined; now?: () => number },
): EnvironmentCheck {
  if (options.dir === undefined) return inner
  const dir = options.dir
  const now = options.now ?? Date.now
  return async (query) => {
    const key = await checkKey(options.interpreter, options.env, query)
    if (key === undefined) return inner(query)
    const hit = (await readCache(dir)).checks?.[key]
    if (hit !== undefined && fresh(hit.at, now(), CHECKED_MAX_AGE_MS) && Array.isArray(hit.answer?.missingModules) && Array.isArray(hit.answer?.missingDistributions)) {
      return hit.answer
    }
    const answer = await inner(query)
    const at = now()
    await updateCache(dir, (cache) => {
      const checks = { ...(cache.checks ?? {}), [key]: { at, answer } }
      // The newest few: an environment changing often must not grow the file for ever.
      const kept = Object.entries(checks)
        .sort((a, b) => b[1].at - a[1].at)
        .slice(0, KEEP_CHECKS)
      cache.checks = Object.fromEntries(kept)
    })
    return answer
  }
}

/** For "Install" and similar: the next check asks the interpreter whatever the file says. */
export async function forgetEnvironmentChecks(dir: string | undefined): Promise<void> {
  if (dir === undefined) return
  await updateCache(dir, (cache) => {
    delete cache.checks
  })
}
