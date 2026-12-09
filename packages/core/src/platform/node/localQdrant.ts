import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, openSync, closeSync, promises as fs } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

import type { HttpClient } from '../http.js'

/**
 * Fire Code's bundled Qdrant, run on this machine for whichever Light Code needs it first (asked for: "bundle qdrant.exe
 * with fire code ... once native qdrant is available, email indexing can be done with it ... a way for user to setup
 * which directory qdrant should use"). The user chose "whoever needs it first": Fire Code, VS Code or the Node host
 * starts it, the others use the same one.
 *
 * ## One per Windows user
 *
 * A Qdrant storage folder can be opened by one Qdrant at a time, so there is one, and its state lives in a folder every
 * Light Code of this user shares (`localQdrantHome`): `run.json` (process, ports, storage folder), `key` (a generated
 * API key, created once), `start.lock` (one starter at a time) and `last-used`. A Light Code that finds it running
 * uses it; one that finds it gone - or running on another storage folder than the one now chosen - starts it again.
 *
 * ## Locked down
 *
 * 127.0.0.1 only, the API key required on every request, telemetry off (Qdrant reports usage by default - invariant
 * 4), its web dashboard off, and every `QDRANT__` variable from the inherited environment removed first, so nothing
 * outside these settings can bind it elsewhere. Nothing is downloaded: the exe is Fire Code's.
 *
 * ## Lifetime
 *
 * Detached, so it outlives the window that started it - except inside Fire Code, whose job object ends a codebase's
 * processes with it; the next request then starts it again, from the same storage. Every use touches `last-used`, and
 * a Light Code checking every few minutes stops it once nothing has used it for `idleMinutes` (mail indexing uses it on
 * every sync, so it stays up while that is on).
 */

export interface LocalQdrantRun {
  pid: number
  port: number
  grpcPort: number
  storageDir: string
  startedAt: number
  exe: string
}

export interface LocalQdrantStatus {
  running: boolean
  url?: string
  pid?: number
  storageDir: string
  /** Where it is running now, when that differs from the folder chosen (it moves at the next use). */
  runningStorageDir?: string
  lastUsed?: number
}

export function localQdrantHome(env: NodeJS.ProcessEnv = process.env, home: string = os.homedir(), platform: NodeJS.Platform = process.platform): string {
  const base = platform === 'win32' ? (env['LOCALAPPDATA'] ?? path.join(home, 'AppData', 'Local')) : (env['XDG_DATA_HOME'] ?? path.join(home, '.local', 'share'))
  return path.join(base, 'light-code', 'qdrant')
}

export interface LocalQdrantOptions {
  exe: string
  home: string
  http: HttpClient
  log: (message: string) => void
  /** The chosen storage folder, read at each use; absent means `<home>\storage`. */
  storageDir: () => string | undefined
  /** For tests. */
  alive?: (pid: number) => boolean
  kill?: (pid: number) => Promise<void>
}

const same = (a: string, b: string): boolean => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

async function killTree(pid: number): Promise<void> {
  await new Promise<void>((resolve) => {
    if (process.platform !== 'win32') {
      try {
        process.kill(pid)
      } catch {
        // Already gone.
      }
      resolve()
      return
    }
    const child = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
    child.on('close', () => resolve())
    child.on('error', () => resolve())
  })
}

async function freePort(preferred?: number): Promise<number> {
  const tryPort = (port: number): Promise<number | undefined> =>
    new Promise((resolve) => {
      const server = net.createServer()
      server.once('error', () => resolve(undefined))
      server.listen(port, '127.0.0.1', () => {
        const address = server.address()
        const chosen = typeof address === 'object' && address !== null ? address.port : undefined
        server.close(() => resolve(chosen))
      })
    })
  if (preferred !== undefined) {
    const again = await tryPort(preferred)
    if (again !== undefined) return again
  }
  const any = await tryPort(0)
  if (any === undefined) throw new Error('No free local port for Qdrant.')
  return any
}

export class LocalQdrant {
  private starting: Promise<{ url: string; apiKey: string }> | undefined
  private readonly alive: (pid: number) => boolean
  private readonly kill: (pid: number) => Promise<void>

  constructor(private readonly options: LocalQdrantOptions) {
    this.alive = options.alive ?? isAlive
    this.kill = options.kill ?? killTree
  }

  defaultStorageDir(): string {
    return path.join(this.options.home, 'storage')
  }

  storageDir(): string {
    const chosen = this.options.storageDir()?.trim()
    return chosen !== undefined && chosen !== '' ? path.resolve(chosen) : this.defaultStorageDir()
  }

  private file(name: string): string {
    return path.join(this.options.home, name)
  }

  private async readRun(): Promise<LocalQdrantRun | undefined> {
    try {
      const run = JSON.parse(await fs.readFile(this.file('run.json'), 'utf8')) as LocalQdrantRun
      return typeof run.pid === 'number' && typeof run.port === 'number' ? run : undefined
    } catch {
      return undefined
    }
  }

  /** The API key, created once and kept: a restart keeps the same key, so connections built earlier keep working. */
  private async apiKey(): Promise<string> {
    await fs.mkdir(this.options.home, { recursive: true })
    try {
      await fs.writeFile(this.file('key'), randomBytes(24).toString('hex'), { flag: 'wx' })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    return (await fs.readFile(this.file('key'), 'utf8')).trim()
  }

  private async healthy(run: LocalQdrantRun, key: string): Promise<boolean> {
    if (!this.alive(run.pid)) return false
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 3000)
    try {
      const response = await this.options.http.request(`http://127.0.0.1:${String(run.port)}/collections`, { headers: { 'api-key': key }, signal: controller.signal })
      return response.status === 200
    } catch {
      return false
    } finally {
      clearTimeout(timer)
    }
  }

  private async touch(): Promise<void> {
    await fs.writeFile(this.file('last-used'), String(Date.now())).catch(() => undefined)
  }

  /** Its address and key, starting it first when it is not running here (or runs on another storage folder). */
  async ensure(): Promise<{ url: string; apiKey: string }> {
    this.starting ??= this.ensureNow().finally(() => {
      this.starting = undefined
    })
    return this.starting
  }

  private async ensureNow(): Promise<{ url: string; apiKey: string }> {
    if (!existsSync(this.options.exe)) throw new Error(`Fire Code's Qdrant is not at ${this.options.exe} any more. Reinstall or update Fire Code.`)
    const key = await this.apiKey()
    const wanted = this.storageDir()
    const deadline = Date.now() + 60_000
    for (;;) {
      const run = await this.readRun()
      if (run !== undefined && same(run.storageDir, wanted) && (await this.healthy(run, key))) {
        await this.touch()
        return { url: `http://127.0.0.1:${String(run.port)}`, apiKey: key }
      }
      // One starter at a time: whoever creates start.lock starts it; the others wait for it to answer.
      const lock = this.file('start.lock')
      let mine = false
      try {
        await fs.writeFile(lock, `${String(process.pid)} ${String(Date.now())}`, { flag: 'wx' })
        mine = true
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
        const [pid, at] = (await fs.readFile(lock, 'utf8').catch(() => '')).split(' ').map(Number)
        if (pid === undefined || !Number.isFinite(pid) || !this.alive(pid) || at === undefined || Date.now() - at > 60_000) {
          await fs.rm(lock, { force: true })
          continue
        }
      }
      if (mine) {
        try {
          return await this.start(run, wanted, key)
        } finally {
          await fs.rm(lock, { force: true }).catch(() => undefined)
        }
      }
      if (Date.now() > deadline) throw new Error('Qdrant is being started by another Light Code window and did not answer within a minute.')
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
  }

  private async start(previous: LocalQdrantRun | undefined, storageDir: string, key: string): Promise<{ url: string; apiKey: string }> {
    // A Qdrant still running - on the old folder, or not answering - is stopped first: one storage, one process.
    if (previous !== undefined && this.alive(previous.pid)) {
      this.options.log(`Local Qdrant: stopping the one on ${previous.storageDir} (pid ${String(previous.pid)}) to start on ${storageDir}`)
      await this.kill(previous.pid)
    }
    await fs.mkdir(storageDir, { recursive: true })
    await fs.mkdir(path.join(this.options.home, 'snapshots'), { recursive: true })
    const port = await freePort(previous?.port)
    const grpcPort = await freePort(previous?.grpcPort !== undefined && previous.grpcPort !== port ? previous.grpcPort : undefined)
    const env: NodeJS.ProcessEnv = {}
    for (const [name, value] of Object.entries(process.env)) if (!name.toUpperCase().startsWith('QDRANT__')) env[name] = value
    Object.assign(env, {
      QDRANT__SERVICE__HOST: '127.0.0.1',
      QDRANT__SERVICE__HTTP_PORT: String(port),
      QDRANT__SERVICE__GRPC_PORT: String(grpcPort),
      QDRANT__SERVICE__API_KEY: key,
      QDRANT__SERVICE__ENABLE_STATIC_CONTENT: 'false',
      QDRANT__STORAGE__STORAGE_PATH: storageDir,
      QDRANT__STORAGE__SNAPSHOTS_PATH: path.join(this.options.home, 'snapshots'),
      QDRANT__TELEMETRY_DISABLED: 'true',
    })
    const logFile = this.file('qdrant.log')
    const out = openSync(logFile, 'w')
    let pid: number | undefined
    try {
      const child = spawn(this.options.exe, ['--disable-telemetry'], { cwd: this.options.home, env, detached: true, windowsHide: true, stdio: ['ignore', out, out] })
      child.on('error', (error) => this.options.log(`Local Qdrant could not start: ${error.message}`))
      child.unref()
      pid = child.pid
    } finally {
      closeSync(out)
    }
    if (pid === undefined) throw new Error(`Qdrant could not be started from ${this.options.exe}.`)
    const run: LocalQdrantRun = { pid, port, grpcPort, storageDir, startedAt: Date.now(), exe: this.options.exe }
    await fs.writeFile(this.file('run.json'), JSON.stringify(run, null, 2))
    const deadline = Date.now() + 30_000
    while (Date.now() < deadline) {
      if (await this.healthy(run, key)) {
        this.options.log(`Local Qdrant started on 127.0.0.1:${String(port)} with storage ${storageDir} (pid ${String(pid)})`)
        await this.touch()
        return { url: `http://127.0.0.1:${String(port)}`, apiKey: key }
      }
      if (!this.alive(pid)) break
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
    const tail = (await fs.readFile(logFile, 'utf8').catch(() => '')).split('\n').filter((line) => /error|panic/i.test(line)).slice(-3).join(' ')
    await this.kill(pid)
    throw new Error(`Qdrant did not start${tail !== '' ? `: ${tail}` : ''}. Its log is ${logFile}.`)
  }

  async status(): Promise<LocalQdrantStatus> {
    const run = await this.readRun()
    const storageDir = this.storageDir()
    const lastUsed = Number(await fs.readFile(this.file('last-used'), 'utf8').catch(() => ''))
    const running = run !== undefined && this.alive(run.pid)
    return {
      running,
      storageDir,
      ...(running ? { url: `http://127.0.0.1:${String(run.port)}`, pid: run.pid } : {}),
      ...(running && !same(run.storageDir, storageDir) ? { runningStorageDir: run.storageDir } : {}),
      ...(Number.isFinite(lastUsed) && lastUsed > 0 ? { lastUsed } : {}),
    }
  }

  async stop(): Promise<boolean> {
    const run = await this.readRun()
    if (run === undefined || !this.alive(run.pid)) return false
    await this.kill(run.pid)
    this.options.log(`Local Qdrant stopped (pid ${String(run.pid)})`)
    return true
  }

  /** Stops it when nothing has used it for `idleMs`. */
  async stopIfIdle(idleMs: number): Promise<boolean> {
    const lastUsed = Number(await fs.readFile(this.file('last-used'), 'utf8').catch(() => '0'))
    if (Number.isFinite(lastUsed) && Date.now() - lastUsed < idleMs) return false
    return this.stop()
  }
}
