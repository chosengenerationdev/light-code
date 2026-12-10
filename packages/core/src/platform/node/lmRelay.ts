import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { connect, createServer, type Server, type Socket } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import type { HostLanguageModels, HostModelInfo, HostModelRequest } from '../../providers/hostModels.js'
import type { StreamChunk } from '../../providers/types.js'
import type { DebugEvaluation, DebugReadRequest, DebugSessionSnapshot } from '../../tools/debugSession.js'

/**
 * GitHub Copilot for Fire Code, the Node host and the JetBrains plugin, through a VS Code window.
 *
 * Those hosts have no `vscode.lm`, and the only supported way to use somebody's Copilot is VS Code's
 * Language Model API (`providers/hostModels.ts` says why the direct-token route was refused). So every
 * VS Code window with the extension serves its models on a local pipe, and the other hosts connect to it.
 * Asked for in those terms ("relay via VS Code"), knowing it works only while a VS Code window is open.
 *
 * **Only this Windows user can use it.** Each window writes `{pipe, token}` to a file in the user's own
 * profile (`%LOCALAPPDATA%\light-code\lm-relay\<pid>.json`), and every request must carry that token,
 * compared in constant time. Another user cannot read the file, so finding the pipe is not enough - and
 * that holds whatever access Windows' default pipe ACL gives. A process running as the same user can
 * use it, which is true of everything else here too (CLAUDE.md §3: no protection from same-user processes).
 *
 * The wire is newline-delimited JSON: one request line, then answer lines. A request carries only
 * `ChatMessage`s and tool definitions; nothing of VS Code's types crosses.
 */

interface RelayEntry {
  /** A VS Code window's named pipe. */
  pipe?: string
  /**
   * A JetBrains IDE's loopback port: the JVM has no named-pipe server, so the plugin listens on 127.0.0.1 with the
   * same token rule. It serves the debugger only, and records itself in {@link defaultIdeDebugDir}, never beside
   * the windows that serve models - so a model request never reaches it.
   */
  port?: number
  token: string
  pid: number
  startedAt: number
}

type RelayOp =
  | { op: 'list' }
  | { op: 'chat'; request: HostModelRequest }
  /** `folder`: the asking chat's codebase, so an IDE with several projects open answers for that one. */
  | { op: 'debug'; request?: DebugReadRequest; folder?: string }
  | { op: 'debugEvaluate'; expression: string; frame?: number; folder?: string }
type RelayRequest = RelayOp & { token: string }

/** One request line may carry a long conversation with pictures in it. */
const MAX_REQUEST_BYTES = 64 * 1024 * 1024

export function defaultRelayDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  if (platform === 'win32') return path.join(env['LOCALAPPDATA'] ?? path.join(os.homedir(), 'AppData', 'Local'), 'light-code', 'lm-relay')
  return path.join(os.homedir(), '.light-code', 'lm-relay')
}

/** Where JetBrains IDEs with the Light Code plugin record how to reach their debugger. */
export function defaultIdeDebugDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  return path.join(path.dirname(defaultRelayDir(env, platform)), 'ide-debug')
}

function connectTo(entry: RelayEntry): Socket {
  return entry.pipe !== undefined ? connect(entry.pipe) : connect({ host: '127.0.0.1', port: entry.port ?? 0 })
}

function pipeName(id: string): string {
  return process.platform === 'win32' ? `\\\\.\\pipe\\light-code-lm-${id}` : path.join(os.tmpdir(), `light-code-lm-${id}.sock`)
}

function sameToken(given: unknown, expected: string): boolean {
  if (typeof given !== 'string') return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

function writeLine(socket: Socket, value: unknown): void {
  if (!socket.destroyed) socket.write(`${JSON.stringify(value)}\n`)
}

/**
 * Serves this VS Code window to other hosts of this user: its language models (Copilot), and its live
 * debug session (`debug`, for Fire Code to investigate a paused program - asked for alongside the
 * handoff). Called by the VS Code extension once per window; `dispose` closes the pipe and removes the
 * window's file. Either half may be absent: an older VS Code with no `vscode.lm` still serves its debugger.
 */
export function startLmRelay(
  models: HostLanguageModels | undefined,
  options: {
    dir?: string
    log?: (line: string) => void
    debug?: (request?: DebugReadRequest) => Promise<DebugSessionSnapshot | undefined>
    evaluate?: (request: { expression: string; frame?: number }) => Promise<DebugEvaluation | undefined>
  } = {},
): { dispose(): void; pipe: string } {
  const dir = options.dir ?? defaultRelayDir()
  const token = randomBytes(32).toString('hex')
  const pipe = pipeName(randomBytes(12).toString('hex'))
  // The pipe's own random id in the name too: two relays in one process (a test, a reloaded window) must not share a file.
  const file = path.join(dir, `${String(process.pid)}-${pipe.slice(-8)}.json`)
  const log = options.log ?? (() => undefined)

  const server: Server = createServer((socket) => {
    let buffered = ''
    let handled = false
    const controller = new AbortController()
    socket.on('close', () => controller.abort())
    socket.on('error', () => controller.abort())
    socket.setEncoding('utf8')
    socket.on('data', (chunk: string) => {
      if (handled) return
      buffered += chunk
      if (buffered.length > MAX_REQUEST_BYTES) {
        handled = true
        writeLine(socket, { error: 'The request was too large.' })
        socket.end()
        return
      }
      const newline = buffered.indexOf('\n')
      if (newline < 0) return
      handled = true
      void answer(buffered.slice(0, newline), socket, controller.signal)
    })
  })

  async function answer(line: string, socket: Socket, signal: AbortSignal): Promise<void> {
    let request: RelayRequest
    try {
      request = JSON.parse(line) as RelayRequest
    } catch {
      writeLine(socket, { error: 'The request was not valid JSON.' })
      socket.end()
      return
    }
    // Nothing about the models, not even an error naming them, before the token checks out.
    if (!sameToken(request.token, token)) {
      socket.destroy()
      return
    }
    try {
      if (request.op === 'debug') {
        writeLine(socket, { debug: (await options.debug?.(request.request)) ?? null })
      } else if (request.op === 'debugEvaluate') {
        writeLine(socket, { evaluation: (await options.evaluate?.({ expression: request.expression, ...(request.frame !== undefined ? { frame: request.frame } : {}) })) ?? null })
      } else if (request.op === 'list' || request.op === 'chat') {
        if (models === undefined) {
          writeLine(socket, { error: 'This VS Code window offers no language models (it is too old for the Language Model API).' })
        } else if (request.op === 'list') {
          writeLine(socket, { models: await models.listModels(signal) })
        } else {
          for await (const chunk of models.chat(request.request, signal)) {
            if (signal.aborted) return
            writeLine(socket, { chunk })
          }
          writeLine(socket, { done: true })
        }
      } else {
        writeLine(socket, { error: 'Unknown request.' })
      }
    } catch (error) {
      writeLine(socket, { error: error instanceof Error ? error.message : String(error) })
    }
    socket.end()
  }

  server.on('error', (error) => log(`Copilot relay: ${error.message}`))
  server.listen(pipe, () => {
    try {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      const entry: RelayEntry = { pipe, token, pid: process.pid, startedAt: Date.now() }
      writeFileSync(file, JSON.stringify(entry), { mode: 0o600 })
      log(`Copilot relay: serving VS Code's models to Fire Code and the Light Code host on this machine`)
    } catch (error) {
      log(`Copilot relay: could not record the pipe: ${error instanceof Error ? error.message : String(error)}`)
    }
  })

  return {
    pipe,
    dispose() {
      server.close()
      rmSync(file, { force: true })
    },
  }
}

/** The windows that say they are serving, newest first. A file whose pipe is gone is removed when found. */
function relayEntries(dir: string): { entry: RelayEntry; file: string }[] {
  let names: string[]
  try {
    names = readdirSync(dir).filter((name) => name.endsWith('.json'))
  } catch {
    return []
  }
  const entries: { entry: RelayEntry; file: string; at: number }[] = []
  for (const name of names) {
    const file = path.join(dir, name)
    try {
      const entry = JSON.parse(readFileSync(file, 'utf8')) as Partial<RelayEntry>
      const reachable = typeof entry.pipe === 'string' || (typeof entry.port === 'number' && Number.isInteger(entry.port) && entry.port > 0 && entry.port < 65536)
      if (reachable && typeof entry.token === 'string') {
        entries.push({ entry: entry as RelayEntry, file, at: statSync(file).mtimeMs })
      }
    } catch {
      // Half-written or not ours: skipped, never trusted.
    }
  }
  return entries.sort((a, b) => b.at - a.at)
}

export const NO_VSCODE_WINDOW =
  'No VS Code window with the Light Code extension is open, so GitHub Copilot cannot be reached. Open VS Code ' +
  '(Copilot signed in, Light Code 0.161.0 or later) and try again - the first request asks there whether Light Code may use Copilot.'

/** Opens a connection to the newest live window and sends one request; the answer lines are yielded. */
async function* exchange(dir: string, request: RelayOp, signal?: AbortSignal): AsyncGenerator<Record<string, unknown>> {
  for (const { entry, file } of relayEntries(dir)) {
    const pipe = entry.pipe
    if (pipe === undefined) continue
    const socket = await new Promise<Socket | undefined>((resolve) => {
      const candidate = connect(pipe)
      candidate.once('connect', () => resolve(candidate))
      candidate.once('error', () => resolve(undefined))
    })
    if (socket === undefined) {
      // That window closed without tidying up (a crash, a killed process).
      rmSync(file, { force: true })
      continue
    }
    const onAbort = (): void => {
      socket.destroy()
    }
    signal?.addEventListener('abort', onAbort)
    try {
      socket.setEncoding('utf8')
      socket.write(`${JSON.stringify({ ...request, token: entry.token })}\n`)
      let buffered = ''
      let ended = false
      const queue: string[] = []
      let wake: (() => void) | undefined
      socket.on('data', (chunk: string) => {
        buffered += chunk
        let newline = buffered.indexOf('\n')
        while (newline >= 0) {
          queue.push(buffered.slice(0, newline))
          buffered = buffered.slice(newline + 1)
          newline = buffered.indexOf('\n')
        }
        wake?.()
      })
      const finish = (): void => {
        ended = true
        wake?.()
      }
      socket.on('close', finish)
      socket.on('error', finish)
      for (;;) {
        const line = queue.shift()
        if (line !== undefined) {
          yield JSON.parse(line) as Record<string, unknown>
          continue
        }
        if (ended) break
        await new Promise<void>((resolve) => (wake = resolve))
        wake = undefined
      }
      if (signal?.aborted === true) return
    } finally {
      signal?.removeEventListener('abort', onAbort)
      socket.destroy()
    }
    return
  }
  throw new Error(NO_VSCODE_WINDOW)
}

/** VS Code's models, from Fire Code, the Node host or the JetBrains plugin on this machine. */
export function createRelayLanguageModels(options: { dir?: string } = {}): HostLanguageModels {
  const dir = options.dir ?? defaultRelayDir()
  return {
    label: 'VS Code (relayed)',
    async listModels(signal) {
      for await (const line of exchange(dir, { op: 'list' }, signal)) {
        if (typeof line['error'] === 'string') throw new Error(line['error'])
        if (Array.isArray(line['models'])) return line['models'] as HostModelInfo[]
      }
      throw new Error('VS Code closed the connection without an answer.')
    },
    async *chat(request, signal) {
      for await (const line of exchange(dir, { op: 'chat', request }, signal)) {
        if (typeof line['error'] === 'string') throw new Error(line['error'])
        if (line['done'] === true) return
        if (line['chunk'] !== undefined) yield line['chunk'] as StreamChunk
      }
      if (signal?.aborted !== true) throw new Error('VS Code closed the connection before the answer finished - was the window closed?')
    },
  }
}

export const NO_VSCODE_DEBUG =
  'No VS Code window with the Light Code extension, and no IntelliJ or PyCharm with the Light Code plugin, is open, so ' +
  'no debugger can be read. Start the program in one of their debuggers, pause it at a breakpoint, and ask again.'

/** One request to one window, answered by its first line; undefined when the window is gone or silent. */
function askWindow(entry: RelayEntry, file: string, request: RelayOp, timeoutMs: number): Promise<Record<string, unknown> | undefined> {
  return new Promise((resolve) => {
    let settled = false
    let buffered = ''
    const finish = (value: Record<string, unknown> | undefined): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.destroy()
      resolve(value)
    }
    const socket = connectTo(entry)
    const timer = setTimeout(() => finish(undefined), timeoutMs)
    socket.setEncoding('utf8')
    socket.once('connect', () => socket.write(`${JSON.stringify({ ...request, token: entry.token })}\n`))
    socket.on('data', (chunk: string) => {
      buffered += chunk
      const newline = buffered.indexOf('\n')
      if (newline < 0) return
      try {
        finish(JSON.parse(buffered.slice(0, newline)) as Record<string, unknown>)
      } catch {
        finish(undefined)
      }
    })
    socket.once('error', (error: NodeJS.ErrnoException) => {
      // That window closed without tidying up (a crash, a killed process).
      if (error.code === 'ENOENT' || error.code === 'ECONNREFUSED') rmSync(file, { force: true })
      finish(undefined)
    })
    socket.once('close', () => finish(undefined))
  })
}

/**
 * Whether a session belongs to the chat's codebase: its folder is the workspace, or holds it, or sits inside it.
 * Compared case-insensitively on Windows, with either slash.
 */
export function debugSessionInWorkspace(folder: string | undefined, workspaceRoot: string | undefined): boolean {
  if (folder === undefined || workspaceRoot === undefined) return false
  const norm = (value: string): string => {
    const plain = path.resolve(value).replace(/[\\/]+$/, '')
    return process.platform === 'win32' ? plain.toLowerCase() : plain
  }
  const a = norm(folder)
  const b = norm(workspaceRoot)
  return a === b || b.startsWith(a + path.sep) || a.startsWith(b + path.sep)
}

/**
 * Which session to use when several debuggers answer (asked for: "read debug session under intellij or pycharm too,
 * in the chat session based on current codebase"): one paused in this codebase, then any in this codebase, then one
 * paused anywhere, then any. Index into `sessions`, or -1.
 */
export function chooseDebugSession(sessions: readonly (DebugSessionSnapshot | undefined)[], workspaceRoot: string | undefined): number {
  const score = (session: DebugSessionSnapshot | undefined): number =>
    session === undefined ? -1 : (debugSessionInWorkspace(session.folder, workspaceRoot) ? 2 : 0) + (session.stopped !== undefined ? 1 : 0)
  let best = -1
  let bestScore = -1
  sessions.forEach((session, index) => {
    const value = score(session)
    if (value > bestScore) {
      best = index
      bestScore = value
    }
  })
  return best
}

/** Every debugger to ask: VS Code windows, then JetBrains IDEs. */
function debugEntries(dir: string, ideDir: string): { entry: RelayEntry; file: string }[] {
  return [...relayEntries(dir), ...(ideDir === dir ? [] : relayEntries(ideDir))]
}

/**
 * The live debug session of a VS Code window or a JetBrains IDE, for Fire Code and the Light Code host. Every open window is
 * asked - the program being debugged need not be in the newest one - and a session paused at a breakpoint
 * is preferred over one that is merely running. Undefined when windows are open but none is debugging.
 */
export function createRelayDebugReader(options: { dir?: string; ideDir?: string; workspaceRoot?: string } = {}): (request?: DebugReadRequest) => Promise<DebugSessionSnapshot | undefined> {
  const dir = options.dir ?? defaultRelayDir()
  const ideDir = options.ideDir ?? defaultIdeDebugDir()
  const folder = options.workspaceRoot
  return async (request) => {
    const entries = debugEntries(dir, ideDir)
    // `folder` lets an IDE with several projects open pick the session of this codebase's project.
    const answers = await Promise.all(
      entries.map(({ entry, file }) => askWindow(entry, file, { op: 'debug', ...(request !== undefined ? { request } : {}), ...(folder !== undefined ? { folder } : {}) }, 8_000)),
    )
    if (!answers.some((answer) => answer !== undefined)) throw new Error(NO_VSCODE_DEBUG)
    const sessions = answers.map((answer) => {
      const debug = answer?.['debug']
      return debug !== null && debug !== undefined && typeof debug === 'object' ? (debug as DebugSessionSnapshot) : undefined
    })
    const chosen = chooseDebugSession(sessions, folder)
    return chosen < 0 ? undefined : sessions[chosen]
  }
}

/**
 * An expression evaluated in a VS Code window's paused debug session, for Fire Code and the Light Code host. Every
 * window is first asked which has a paused session, and the expression is sent to that one window only - evaluating
 * runs code in the program, and must never run twice. Undefined when nothing is paused anywhere.
 */
export function createRelayDebugEvaluator(options: { dir?: string; ideDir?: string; workspaceRoot?: string } = {}): (request: { expression: string; frame?: number }) => Promise<DebugEvaluation | undefined> {
  const dir = options.dir ?? defaultRelayDir()
  const ideDir = options.ideDir ?? defaultIdeDebugDir()
  const folder = options.workspaceRoot
  return async (request) => {
    const entries = debugEntries(dir, ideDir)
    const answers = await Promise.all(entries.map(({ entry, file }) => askWindow(entry, file, { op: 'debug', ...(folder !== undefined ? { folder } : {}) }, 8_000)))
    if (!answers.some((answer) => answer !== undefined)) throw new Error(NO_VSCODE_DEBUG)
    const sessions = answers.map((answer) => {
      const debug = answer?.['debug'] as DebugSessionSnapshot | null | undefined
      // Only a paused session can evaluate; the same preference for this codebase as reading.
      return debug !== null && debug !== undefined && debug.stopped !== undefined ? debug : undefined
    })
    const chosen = chooseDebugSession(sessions, folder)
    const target = chosen < 0 ? undefined : entries[chosen]
    if (target === undefined) return undefined
    const answer = await askWindow(target.entry, target.file, { op: 'debugEvaluate', expression: request.expression, ...(request.frame !== undefined ? { frame: request.frame } : {}), ...(folder !== undefined ? { folder } : {}) }, 30_000)
    const evaluation = answer?.['evaluation']
    if (evaluation === null || evaluation === undefined || typeof evaluation !== 'object') return undefined
    return evaluation as DebugEvaluation
  }
}
