import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { connect, createServer, type Server, type Socket } from 'node:net'
import os from 'node:os'
import path from 'node:path'

import type { WebChatFile } from '../../webchat/attach.js'
import { WebChatStillAnswering, type WebChatProgress } from '../../webchat/chrome.js'
import { MAX_TOTAL_BYTES } from '../../webchat/files.js'
import { WebChatFull } from '../../webchat/limit.js'
import { isHeldElsewhere } from '../../webchat/tabs.js'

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
 * What travels is the question, the files attached to it (their contents, never a path to read) and the answer, nothing else - the asking chat has already shown the user the exact text
 * and had it approved (invariant 8); the owner checks its own rules (guard.ts) before every question, as for its own.
 * Up to `AT_ONCE` questions are answered at the same time, each in a tab of its own where it needs one (`webchat/tabs.ts`).
 *
 * An answer can take many minutes, so the owner sends a line about once a second - the answer so far, or that the
 * question is waiting its turn - and the asker gives up only when nothing at all has been heard for a while.
 */

export interface RelayedAnswer {
  text: string
  note?: string
}

/** `queued`: another chat's question is being answered first. */
export type RelayProgress = WebChatProgress | { phase: 'queued'; elapsedMs: number }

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

/** More than this wait their turn: a web chat turns away somebody asking many things at once. */
const AT_ONCE = 4

/** A question, and its files as base64. */
const MAX_REQUEST_BYTES = 4 * 1024 * 1024 + Math.ceil((MAX_TOTAL_BYTES * 4) / 3)

export interface WebChatRelayServer {
  pipe: string
  dispose(): void
}

/**
 * Serves this host's web chat to the others. `ask` is the host's own (its rules, its Chrome). `dispose` closes the pipe and removes the file.
 */
export function startWebChatRelay(
  ask: (question: string, signal: AbortSignal, options: { onProgress: (progress: WebChatProgress) => void; waitMs?: number; files?: WebChatFile[]; fresh?: boolean; newSession?: boolean; handoff?: string; model?: string }) => Promise<string | RelayedAnswer>,
  options: {
    dir?: string
    log?: (line: string) => void
    /** An answer already asked for, read without sending anything. */
    read?: (question: string | undefined, signal: AbortSignal, options: { onProgress: (progress: WebChatProgress) => void; waitMs: number }) => Promise<RelayedAnswer>
  } = {},
): WebChatRelayServer {
  const dir = options.dir ?? webChatRelayDir()
  const token = randomBytes(32).toString('hex')
  const pipe = pipeName(randomBytes(12).toString('hex'))
  const file = path.join(dir, `${String(process.pid)}-${pipe.slice(-8)}.json`)
  const log = options.log ?? (() => undefined)
  let running = 0
  const waiters: (() => void)[] = []

  const server: Server = createServer((socket) => {
    let buffered = ''
    let handled = false
    const controller = new AbortController()
    socket.on('close', () => controller.abort())
    socket.on('error', () => controller.abort())
    socket.setEncoding('utf8')
    socket.on('data', (chunk: string) => {
      if (handled) return
      // Only the new part is searched: a question with files arrives in hundreds of them.
      const at = chunk.indexOf('\n')
      const newline = at < 0 ? -1 : buffered.length + at
      buffered += chunk
      if (buffered.length > MAX_REQUEST_BYTES) {
        handled = true
        reply(socket, { error: 'The question was too large.' })
        return
      }
      if (newline < 0) return
      handled = true
      void answer(buffered.slice(0, newline), socket, controller.signal)
    })
  })

  function reply(socket: Socket, value: unknown): void {
    if (!socket.destroyed) socket.end(`${JSON.stringify(value)}\n`)
  }

  async function answer(line: string, socket: Socket, signal: AbortSignal): Promise<void> {
    let request: { token?: unknown; op?: unknown; question?: unknown; files?: unknown; progress?: unknown; waitMs?: unknown; fresh?: unknown; newSession?: unknown; handoff?: unknown; model?: unknown }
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
    // Lines on the way to the answer only to a chat that asked for them: an older one reads its first line as the answer.
    const wantsProgress = request.progress === true
    const waitMs = typeof request.waitMs === 'number' && Number.isFinite(request.waitMs) ? request.waitMs : undefined
    const progress = (value: RelayProgress): void => {
      if (wantsProgress && !socket.destroyed) socket.write(`${JSON.stringify({ progress: value })}\n`)
    }
    const answered = (value: string | RelayedAnswer): void =>
      reply(socket, typeof value === 'string' ? { answer: value } : { answer: value.text, ...(value.note !== undefined ? { note: value.note } : {}) })
    const failed = (error: unknown): void =>
      reply(
        socket,
        error instanceof WebChatStillAnswering
          ? { error: error.message, stillAnswering: true, ...(error.partial !== undefined ? { partial: error.partial } : {}) }
          : { error: error instanceof Error ? error.message : String(error), ...(error instanceof WebChatFull ? { full: true } : {}), ...(isHeldElsewhere(error) ? { notHolder: true } : {}) },
      )
    if (request.op === 'read' && options.read !== undefined) {
      try {
        answered(await options.read(typeof request.question === 'string' ? request.question : undefined, signal, { onProgress: progress, waitMs: waitMs ?? 60_000 }))
      } catch (error) {
        failed(error)
      }
      return
    }
    if ((request.op !== 'ask' && request.op !== 'askFiles') || typeof request.question !== 'string') {
      reply(socket, { error: 'Unknown request.' })
      return
    }
    const question = request.question
    const files = request.op === 'askFiles' ? filesFrom(request.files) : []
    if (files === undefined) {
      reply(socket, { error: 'The files did not arrive whole; nothing was sent.' })
      return
    }
    if (running >= AT_ONCE) {
      const queuedAt = Date.now()
      const waiting = setInterval(() => progress({ phase: 'queued', elapsedMs: Date.now() - queuedAt }), 5000)
      // The place is handed on by the one that finishes, so `running` already counts this one.
      await new Promise<void>((resolve) => waiters.push(resolve))
      clearInterval(waiting)
    } else running += 1
    try {
      if (signal.aborted) return
      try {
        answered(await ask(question, signal, { onProgress: progress, ...(files.length > 0 ? { files } : {}), ...(waitMs !== undefined ? { waitMs } : {}), ...(request.fresh === true ? { fresh: true } : {}), ...(request.newSession === true ? { newSession: true } : {}), ...(typeof request.handoff === 'string' ? { handoff: request.handoff } : {}), ...(typeof request.model === 'string' ? { model: request.model } : {}) }))
      } catch (error) {
        failed(error)
      }
    } finally {
      const next = waiters.shift()
      if (next !== undefined) next()
      else running -= 1
    }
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

function filesFrom(value: unknown): WebChatFile[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined
  const files: WebChatFile[] = []
  for (const entry of value as Record<string, unknown>[]) {
    if (typeof entry?.['name'] !== 'string' || typeof entry['mediaType'] !== 'string' || typeof entry['data'] !== 'string') return undefined
    files.push({ name: entry['name'], mediaType: entry['mediaType'], bytes: new Uint8Array(Buffer.from(entry['data'], 'base64')) })
  }
  return files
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

export interface RelayCallOptions {
  dir?: string
  except?: string
  signal?: AbortSignal
  /** Silence this long ends the wait; every line from the owner starts it again. */
  timeoutMs?: number
  /** A new conversation for it (`WebChatAskOptions.fresh`); an older owner ignores it. */
  fresh?: boolean
  /** The first question of the asking chat (`WebChatAskOptions.newSession`). */
  newSession?: boolean
  /** What to put before the question if a new conversation has to be started (`WebChatAskOptions.handoff`). */
  handoff?: string
  model?: string
  /** How long the owner should wait for the answer. */
  waitMs?: number
  onProgress?: (progress: RelayProgress) => void
}

/** One question through another chat's web chat session; the newest live one answers. */
export async function askThroughWebChatRelay(question: string, options: RelayCallOptions = {}): Promise<string> {
  return (await webChatRelayCall({ op: 'ask', question }, options)).text
}

/** A question, or the reading of an answer already asked for, through the chat that holds the session. */
export async function webChatRelayCall(asked: { op: 'ask'; question: string; files?: readonly WebChatFile[] } | { op: 'read'; question?: string }, options: RelayCallOptions = {}): Promise<RelayedAnswer> {
  const dir = options.dir ?? webChatRelayDir()
  // With files it is another request: a chat from before them would otherwise send the question without.
  const files = asked.op === 'ask' ? (asked.files ?? []) : []
  const request =
    asked.op === 'ask' && files.length > 0
      ? { op: 'askFiles', question: asked.question, files: files.map((file) => ({ name: file.name, mediaType: file.mediaType, data: Buffer.from(file.bytes).toString('base64') })) }
      : asked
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
      // An owner from before progress lines says nothing until the answer, so silence is allowed for a long while.
      const silence = (): ReturnType<typeof setTimeout> => setTimeout(() => finish({ error: 'The chat sharing the web chat did not answer in time.' }), options.timeoutMs ?? 600_000)
      let timer = silence()
      socket.setEncoding('utf8')
      socket.once('connect', () =>
        socket.write(`${JSON.stringify({ ...request, token: entry.token, progress: true, ...(options.fresh === true ? { fresh: true } : {}), ...(options.newSession === true ? { newSession: true } : {}), ...(options.handoff !== undefined ? { handoff: options.handoff } : {}), ...(options.model !== undefined ? { model: options.model } : {}), ...(options.waitMs !== undefined ? { waitMs: options.waitMs } : {}) })}\n`),
      )
      socket.on('data', (chunk: string) => {
        buffered += chunk
        for (let newline = buffered.indexOf('\n'); newline >= 0 && !settled; newline = buffered.indexOf('\n')) {
          const line = buffered.slice(0, newline)
          buffered = buffered.slice(newline + 1)
          try {
            const value = JSON.parse(line) as Record<string, unknown>
            if (value['progress'] === undefined) return finish(value)
            clearTimeout(timer)
            timer = silence()
            options.onProgress?.(value['progress'] as RelayProgress)
          } catch {
            return finish({ error: 'The chat sharing the web chat answered with something unreadable.' })
          }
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
    // It has no more hold on the web chat's Chrome than this one: the chat that does is another.
    if (answer['notHolder'] === true || isHeldElsewhere(answer['error'])) continue
    if (typeof answer['answer'] === 'string') return { text: answer['answer'], ...(typeof answer['note'] === 'string' ? { note: answer['note'] } : {}) }
    if (files.length > 0 && answer['error'] === 'Unknown request.') {
      throw new Error('The chat that holds the web chat session is running an older version, which cannot attach files; nothing was sent. Reload that window (or restart that chat) and ask again.')
    }
    if (answer['stillAnswering'] === true) {
      const still = new WebChatStillAnswering(0, typeof answer['partial'] === 'string' ? answer['partial'] : undefined)
      if (typeof answer['error'] === 'string') still.message = answer['error']
      throw still
    }
    if (answer['full'] === true && typeof answer['error'] === 'string') throw new WebChatFull(answer['error'])
    throw new Error(typeof answer['error'] === 'string' ? answer['error'] : 'The chat sharing the web chat gave no answer.')
  }
  throw new Error(NO_WEB_CHAT_SESSION)
}
