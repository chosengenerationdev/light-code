import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { connect, createServer, type Server, type Socket } from 'node:net'
import os from 'node:os'
import path from 'node:path'

/**
 * One web chat session for every chat on this machine (asked for: "when chrome mcp is used to check with web chat,
 * another chat window couldnt use the ask web chat ... all the chats, even the light code should be able to [use] one
 * opened session").
 *
 * Each chat - every Fire Code tab, every VS Code window - is its own host with its own Chrome DevTools MCP server, and only
 * one of them can hold the Chrome session (a Chrome the server starts allows one; the user's own Chrome is attached once).
 * So the host whose web chat server is connected serves it on a local pipe, and every other host asks through that pipe.
 * The same arrangement, and the same protection, as the Copilot relay (`lmRelay.ts`): `{pipe, token}` in a file in this
 * user's own profile, the token on every request and compared in constant time, so another Windows user cannot use it.
 *
 * What travels is the question and the answer, nothing else - the asking chat has already shown the user the exact text
 * and had it approved (invariant 8); the owner checks its own rules (guard.ts) before every question, as for its own.
 * Questions are answered one at a time, so two chats never type into the web chat at once.
 */

interface RelayEntry {
  pipe: string
  token: string
  pid: number
  startedAt: number
}

export function webChatRelayDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  if (platform === 'win32') return path.join(env['LOCALAPPDATA'] ?? path.join(os.homedir(), 'AppData', 'Local'), 'light-code', 'webchat-relay')
  return path.join(os.homedir(), '.light-code', 'webchat-relay')
}

function pipeName(id: string): string {
  return process.platform === 'win32' ? `\\\\.\\pipe\\light-code-webchat-${id}` : path.join(os.tmpdir(), `light-code-webchat-${id}.sock`)
}

function sameToken(given: unknown, expected: string): boolean {
  if (typeof given !== 'string') return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

const MAX_REQUEST_BYTES = 4 * 1024 * 1024

export interface WebChatRelayServer {
  pipe: string
  dispose(): void
}

/**
 * Serves this host's web chat to the others. `ask` is the host's own (its rules, its Chrome); the answers queue, one at a
 * time. `dispose` closes the pipe and removes the file.
 */
export function startWebChatRelay(
  ask: (question: string, signal: AbortSignal) => Promise<string>,
  options: { dir?: string; log?: (line: string) => void } = {},
): WebChatRelayServer {
  const dir = options.dir ?? webChatRelayDir()
  const token = randomBytes(32).toString('hex')
  const pipe = pipeName(randomBytes(12).toString('hex'))
  const file = path.join(dir, `${String(process.pid)}-${pipe.slice(-8)}.json`)
  const log = options.log ?? (() => undefined)
  let queue: Promise<unknown> = Promise.resolve()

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
        reply(socket, { error: 'The question was too large.' })
        return
      }
      const newline = buffered.indexOf('\n')
      if (newline < 0) return
      handled = true
      void answer(buffered.slice(0, newline), socket, controller.signal)
    })
  })

  function reply(socket: Socket, value: unknown): void {
    if (!socket.destroyed) socket.end(`${JSON.stringify(value)}\n`)
  }

  async function answer(line: string, socket: Socket, signal: AbortSignal): Promise<void> {
    let request: { token?: unknown; op?: unknown; question?: unknown }
    try {
      request = JSON.parse(line) as typeof request
    } catch {
      reply(socket, { error: 'The request was not valid JSON.' })
      return
    }
    if (!sameToken(request.token, token)) {
      socket.destroy()
      return
    }
    if (request.op === 'ping') {
      reply(socket, { ok: true })
      return
    }
    if (request.op !== 'ask' || typeof request.question !== 'string') {
      reply(socket, { error: 'Unknown request.' })
      return
    }
    const question = request.question
    // One at a time: two chats typing into one web chat page would mix their questions.
    const turn = queue.then(async () => {
      if (signal.aborted) return
      try {
        reply(socket, { answer: await ask(question, signal) })
      } catch (error) {
        reply(socket, { error: error instanceof Error ? error.message : String(error) })
      }
    })
    queue = turn.catch(() => undefined)
    await turn
  }

  server.on('error', (error) => log(`web chat relay: ${error.message}`))
  server.listen(pipe, () => {
    try {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      const entry: RelayEntry = { pipe, token, pid: process.pid, startedAt: Date.now() }
      writeFileSync(file, JSON.stringify(entry), { mode: 0o600 })
      log('web chat relay: sharing this web chat session with the other chats on this machine')
    } catch (error) {
      log(`web chat relay: could not record the pipe: ${error instanceof Error ? error.message : String(error)}`)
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

function relayEntries(dir: string, except?: string): { entry: RelayEntry; file: string }[] {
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
      if (typeof entry.pipe === 'string' && typeof entry.token === 'string' && entry.pipe !== except) {
        entries.push({ entry: entry as RelayEntry, file, at: statSync(file).mtimeMs })
      }
    } catch {
      // Half-written or not ours: skipped, never trusted.
    }
  }
  return entries.sort((a, b) => b.at - a.at)
}

/** Whether another chat on this machine says it is sharing its web chat (its file is there). Cheap: no connection. */
export function webChatRelayOffered(options: { dir?: string; except?: string } = {}): boolean {
  return relayEntries(options.dir ?? webChatRelayDir(), options.except).length > 0
}

export const NO_WEB_CHAT_SESSION =
  'No chat on this machine has the web chat open: its Chrome DevTools MCP server is not connected in any of them. Open ' +
  'a chat whose Chrome server is connected (Settings → MCP), or connect it in this one.'

/** One question through another chat's web chat session; the newest live one answers. */
export async function askThroughWebChatRelay(
  question: string,
  options: { dir?: string; except?: string; signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<string> {
  const dir = options.dir ?? webChatRelayDir()
  for (const { entry, file } of relayEntries(dir, options.except)) {
    const answer = await new Promise<{ gone: true } | Record<string, unknown>>((resolve) => {
      let buffered = ''
      let settled = false
      const socket = connect(entry.pipe)
      const finish = (value: { gone: true } | Record<string, unknown>): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        options.signal?.removeEventListener('abort', onAbort)
        socket.destroy()
        resolve(value)
      }
      const onAbort = (): void => finish({ error: 'Stopped.' })
      options.signal?.addEventListener('abort', onAbort)
      // A web chat answer can take minutes; the owner queues questions one at a time.
      const timer = setTimeout(() => finish({ error: 'The chat sharing the web chat did not answer in time.' }), options.timeoutMs ?? 600_000)
      socket.setEncoding('utf8')
      socket.once('connect', () => socket.write(`${JSON.stringify({ op: 'ask', question, token: entry.token })}\n`))
      socket.on('data', (chunk: string) => {
        buffered += chunk
        const newline = buffered.indexOf('\n')
        if (newline < 0) return
        try {
          finish(JSON.parse(buffered.slice(0, newline)) as Record<string, unknown>)
        } catch {
          finish({ error: 'The chat sharing the web chat answered with something unreadable.' })
        }
      })
      socket.once('error', (error: NodeJS.ErrnoException) => {
        // That chat closed without tidying up (a crash, a killed process): its file goes, the next is tried.
        if (error.code === 'ENOENT' || error.code === 'ECONNREFUSED') rmSync(file, { force: true })
        finish({ gone: true })
      })
      socket.once('close', () => finish({ gone: true }))
    })
    if ('gone' in answer) continue
    if (typeof answer['answer'] === 'string') return answer['answer']
    throw new Error(typeof answer['error'] === 'string' ? answer['error'] : 'The chat sharing the web chat gave no answer.')
  }
  throw new Error(NO_WEB_CHAT_SESSION)
}
