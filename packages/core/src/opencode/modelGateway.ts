import { randomUUID } from 'node:crypto'

import type { HttpClient, HttpRequestOptions, HttpResponse, TlsOptions } from '../platform/http.js'
import type { TlsFileSettings } from '../platform/connectionTls.js'
import { chatUrlFor, extraBodyOf, plainBaseUrl } from '../providers/endpoints.js'
import { isWebChatProfile, NO_HOST_MODELS, type HostLanguageModels } from '../providers/hostModels.js'
import { withProfileModel } from '../providers/seat.js'
import { describeTlsError } from '../providers/auth/apigeeMtls.js'
import type { AuthStrategy, ChatMessage, ImageAttachment, ProviderProfile, StreamChunk, ToolCall, ToolDefinition } from '../providers/types.js'

/**
 * Providers OpenCode cannot reach itself, served to it by the chat's own host.
 *
 * Reported: "Web chat cannot be used as assistant in fire opencode?" and "mtls and oauth providers are not available under
 * it to use". OpenCode calls its models over HTTP with a key in a header. It cannot present a client certificate, fetch or
 * renew a gateway token, run a token command, trust the certificates in Settings → Network, or reach a model that is not
 * an HTTP server at all (the web chat, Copilot through VS Code). So those are written into its layer with the host's own
 * loopback address, and answered here.
 *
 * - A gateway: OpenCode's request goes on byte for byte (plus the profile's extra fields), with the sign-in and TLS
 *   material added by the same `AuthStrategy` a Light Code chat uses. Nothing is translated, so tool calls, thinking and
 *   prompt caching are exactly what OpenCode's own client makes of them.
 * - The web chat and Copilot: spoken to OpenCode as an OpenAI-compatible server.
 *
 * The caller (`apps/host`) checks the per-start token first; it arrives as the "API key" and is never sent on.
 */
export const OPENCODE_MODELS_PATH = '/api/opencode/models'

/** Why OpenCode cannot use this provider by itself, or undefined when it can. */
export function needsHost(profile: ProviderProfile, globalTls?: TlsFileSettings): boolean {
  if (profile.wireFormat === 'vscode-lm') return true
  if (profile.auth.type === 'apigeeMtls' || profile.auth.type === 'tokenCommand') return true
  if (plainBaseUrl(profile) === undefined) return true
  return [profile.tls, globalTls].some((tls: TlsFileSettings | undefined) => {
    if (tls === undefined) return false
    return [tls.caFile, tls.certFile, tls.pfxFile].some((file) => (file ?? '').trim() !== '') || tls.rejectUnauthorized === false
  })
}

/** `/api/opencode/models/<profile>/chat/completions` as its parts; undefined for any other path. */
export function modelGatewayTarget(pathname: string): { profileId: string; rest: string } | undefined {
  if (!pathname.startsWith(`${OPENCODE_MODELS_PATH}/`)) return undefined
  const after = pathname.slice(OPENCODE_MODELS_PATH.length + 1)
  const slash = after.indexOf('/')
  if (slash <= 0) return undefined
  try {
    return { profileId: decodeURIComponent(after.slice(0, slash)), rest: after.slice(slash) }
  } catch {
    return undefined
  }
}

export interface ModelGatewayRequest {
  profileId: string
  /** After the profile: `/chat/completions`, `/messages`, `/models/<model>:streamGenerateContent`. */
  rest: string
  /** The query, with its `?`, or empty. */
  search: string
  headers: Record<string, string | string[] | undefined>
  body: unknown
  signal: AbortSignal
}

export interface ModelGatewayAnswer {
  status: number
  headers: Record<string, string>
  body: AsyncIterable<Uint8Array | string>
}

export interface ModelGatewayDeps {
  http: HttpClient
  /** The saved provider and its live sign-in (kept between requests, so a token is reused). */
  find(profileId: string): Promise<{ profile: ProviderProfile; auth: AuthStrategy } | undefined>
  hostModels(profile: ProviderProfile): HostLanguageModels | undefined
  log?(line: string): void
}

/** What OpenCode's client sent that the gateway should see too. Never its key: that is this host's own token. */
const PASSED_ON = ['accept', 'anthropic-version', 'anthropic-beta']

const once = async function* (text: string): AsyncGenerator<string> {
  yield text
}

function refusal(status: number, message: string): ModelGatewayAnswer {
  // The shape each client reads its message from: OpenAI's and Gemini's `error.message`, Anthropic's `type: error`.
  return { status, headers: { 'content-type': 'application/json' }, body: once(JSON.stringify({ type: 'error', error: { type: 'light_code', message } })) }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export async function answerModelRequest(deps: ModelGatewayDeps, request: ModelGatewayRequest): Promise<ModelGatewayAnswer> {
  const found = await deps.find(request.profileId)
  if (found === undefined) return refusal(404, 'This provider is no longer in Light Code. Choose another model.')
  if (!isRecord(request.body)) return refusal(400, 'The request has no body.')
  if (found.profile.wireFormat === 'vscode-lm') {
    if (request.rest !== '/chat/completions') return refusal(404, `Not served here: ${request.rest}`)
    return answerFromHostModel(deps, found.profile, request.body, request.signal)
  }
  return passOn(deps, found.profile, found.auth, request, request.body)
}

// ─── A gateway ───────────────────────────────────────────────────────────────────────────────────────────────

/** Where OpenCode's request goes: this provider's chat address, and nowhere else whatever path was asked for. */
export function upstreamUrl(profile: ProviderProfile, rest: string, search: string, model: string | undefined): string | undefined {
  if (profile.wireFormat === 'gemini') {
    // The model and the kind of answer are in Gemini's path.
    if (!/^\/models\/[^/?#]+:(?:streamGenerateContent|generateContent|countTokens)$/.test(rest) || rest.includes('..')) return undefined
    return `${profile.baseUrl.replace(/\/+$/, '')}${rest}${search}`
  }
  if (rest !== (profile.wireFormat === 'anthropic' ? '/messages' : '/chat/completions')) return undefined
  return chatUrlFor(model === undefined ? profile : withProfileModel(profile, model))
}

async function passOn(deps: ModelGatewayDeps, profile: ProviderProfile, auth: AuthStrategy, request: ModelGatewayRequest, body: Record<string, unknown>): Promise<ModelGatewayAnswer> {
  const url = upstreamUrl(profile, request.rest, request.search, typeof body['model'] === 'string' ? body['model'] : undefined)
  if (url === undefined) return refusal(404, `Not served here: ${request.rest}`)
  const text = JSON.stringify({ ...body, ...extraBodyOf(profile) })
  const passed = Object.fromEntries(PASSED_ON.flatMap((name) => (typeof request.headers[name] === 'string' ? [[name, request.headers[name]]] : [])))
  const send = async (): Promise<HttpResponse> => {
    const signIn = await auth.resolveHeaders()
    const tls: TlsOptions | undefined = await auth.tls?.()
    const options: HttpRequestOptions = { method: 'POST', headers: { 'Content-Type': 'application/json', ...passed, ...signIn, ...profile.headers }, body: text, signal: request.signal }
    if (tls !== undefined) options.tls = tls
    return deps.http.request(url, options)
  }
  let response: HttpResponse
  try {
    await auth.ensureTokenForStream?.()
    response = await send()
    // One renewed token, one more try - never a loop.
    if (response.status === 401 && auth.onUnauthorized !== undefined && (await auth.onUnauthorized())) response = await send()
  } catch (error) {
    if (request.signal.aborted) return refusal(499, 'Stopped.')
    const message = `Could not reach ${profile.label}: ${describeTlsError(error)}`
    deps.log?.(`opencode model: ${message}`)
    return refusal(502, message)
  }
  if (response.status >= 400) deps.log?.(`opencode model: ${url} answered HTTP ${String(response.status)}`)
  const headers: Record<string, string> = {}
  // Length and encoding are left out: the body has been decoded, and is written again as it comes.
  for (const name of ['content-type', 'retry-after', 'retry-after-ms', 'x-request-id', 'request-id']) {
    const value = response.headers[name]
    if (value !== undefined) headers[name] = value
  }
  return { status: response.status, headers, body: response.body === null ? once(await response.text()) : bytesOf(response.body) }
}

async function* bytesOf(stream: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const reader = stream.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      yield value
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}

// ─── The web chat and Copilot ────────────────────────────────────────────────────────────────────────────────

function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((part) => (typeof part === 'string' ? part : isRecord(part) && typeof part['text'] === 'string' ? part['text'] : ''))
    .filter((part) => part.length > 0)
    .join('\n')
}

/** OpenAI's messages, as OpenCode sends them, in ours. */
export function fromOpenAiMessages(value: unknown): ChatMessage[] {
  const out: ChatMessage[] = []
  for (const message of Array.isArray(value) ? value : []) {
    if (!isRecord(message)) continue
    const content = message['content']
    switch (message['role']) {
      case 'system':
      case 'developer':
        out.push({ role: 'system', content: textOf(content) })
        break
      case 'user': {
        const images: ImageAttachment[] = []
        const unread: string[] = []
        for (const part of Array.isArray(content) ? content : []) {
          if (!isRecord(part) || part['type'] === 'text') continue
          const url = isRecord(part['image_url']) ? part['image_url']['url'] : part['image_url']
          const data = typeof url === 'string' ? /^data:([^;,]+);base64,(.+)$/s.exec(url) : null
          if (data !== null) images.push({ mediaType: data[1] ?? 'image/png', data: data[2] ?? '' })
          else unread.push(String(part['type'] ?? 'attachment'))
        }
        const text = [textOf(content), ...unread.map((kind) => `(An attachment of type "${kind}" was left out: it cannot be passed on. Say so if it matters.)`)].filter((part) => part.length > 0).join('\n')
        out.push({ role: 'user', content: text, ...(images.length > 0 ? { images } : {}) })
        break
      }
      case 'assistant': {
        const calls: ToolCall[] = []
        for (const call of Array.isArray(message['tool_calls']) ? message['tool_calls'] : []) {
          if (!isRecord(call) || !isRecord(call['function'])) continue
          const { name, arguments: args } = call['function']
          if (typeof name === 'string') calls.push({ id: String(call['id'] ?? ''), name, arguments: typeof args === 'string' ? args : JSON.stringify(args ?? {}) })
        }
        const reasoning = message['reasoning_content']
        out.push({ role: 'assistant', content: textOf(content), ...(calls.length > 0 ? { toolCalls: calls } : {}), ...(typeof reasoning === 'string' && reasoning.length > 0 ? { reasoning } : {}) })
        break
      }
      case 'tool':
        out.push({ role: 'tool', toolCallId: String(message['tool_call_id'] ?? ''), content: textOf(content) })
        break
    }
  }
  return out
}

function fromOpenAiTools(value: unknown): ToolDefinition[] {
  return (Array.isArray(value) ? value : []).flatMap((entry) => {
    const fn = isRecord(entry) ? entry['function'] : undefined
    if (!isRecord(fn) || typeof fn['name'] !== 'string') return []
    return [{ name: fn['name'], description: typeof fn['description'] === 'string' ? fn['description'] : '', parameters: fn['parameters'] ?? { type: 'object', properties: {} } }]
  })
}

/**
 * OpenCode names a new conversation by asking the model for a title. Through the web chat that is a whole question of its
 * own, minutes with a slow model and one more conversation in the person's history - so the title is taken from what they
 * wrote. Undefined for any other request.
 */
export function titleAskedFor(messages: readonly ChatMessage[], tools: readonly ToolDefinition[]): string | undefined {
  if (tools.length > 0) return undefined
  // OpenCode 1.x's words, then 2.x's (read off a real 2.5.1).
  if (!messages.some((message) => message.role === 'system' && /\btitle generator\b|^\s*you name conversations\b/i.test(message.content))) return undefined
  const said = messages
    .filter((message) => message.role === 'user')
    .map((message) => (/<message>\s*([\s\S]*?)\s*<\/message>/.exec(message.content)?.[1] ?? message.content.replace(/^\s*generate a title for this conversation:?\s*/i, '')).trim())
    .find((text) => text.length > 0)
  const line = (said ?? '').split('\n').find((each) => each.trim().length > 0)?.trim().replace(/^["']+|["']+$/g, '') ?? ''
  if (line === '') return 'New conversation'
  return line.length <= 50 ? line : `${line.slice(0, 50).replace(/\s+\S*$/, '')}…`
}

/** Rough, and only for a model that does not say: OpenCode's own context bar and hand-over need a number. */
const roughTokens = (text: string): number => Math.ceil(text.length / 4)

/** Comment lines sent while nothing has come yet, so nobody takes a long think for a dead connection. */
const KEEP_ALIVE_MS = 10_000
/** How long a refusal is waited for, so it can be answered as one rather than inside a stream already begun. */
const FIRST_LOOK_MS = 2_000

async function answerFromHostModel(deps: ModelGatewayDeps, profile: ProviderProfile, body: Record<string, unknown>, signal: AbortSignal): Promise<ModelGatewayAnswer> {
  const models = deps.hostModels(profile)
  if (models === undefined) return refusal(400, NO_HOST_MODELS)
  const model = typeof body['model'] === 'string' && body['model'].length > 0 ? body['model'] : profile.model
  const messages = fromOpenAiMessages(body['messages'])
  const tools = body['tool_choice'] === 'none' ? [] : fromOpenAiTools(body['tools'])
  const title = isWebChatProfile(profile) ? titleAskedFor(messages, tools) : undefined
  const source: AsyncIterable<StreamChunk> =
    title !== undefined
      ? (async function* (): AsyncGenerator<StreamChunk> {
          yield { type: 'text', text: title }
        })()
      : models.chat({ model, messages, ...(tools.length > 0 ? { tools } : {}) }, signal)
  const chunks = source[Symbol.asyncIterator]()
  const promptTokens = roughTokens(JSON.stringify([body['messages'], body['tools'] ?? []]))
  const id = `chatcmpl-${randomUUID()}`
  const created = Math.floor(Date.now() / 1000)

  let pending = read(chunks)
  const early = await Promise.race([pending, delay(FIRST_LOOK_MS)])
  if (early !== undefined && 'error' in early) {
    if (!signal.aborted) deps.log?.(`opencode model: ${models.label}: ${early.error}`)
    // 400: OpenCode asks again by itself on a server error, and this would put the same question to the web chat twice.
    return refusal(400, early.error)
  }

  if (body['stream'] !== true) return whole()
  return { status: 200, headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform' }, body: stream() }

  async function* stream(): AsyncGenerator<string> {
    const event = (delta: Record<string, unknown>, finish: string | null = null): string =>
      `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`
    let calls = 0
    let written = 0
    let usage: Extract<StreamChunk, { type: 'usage' }> | undefined
    try {
      yield event({ role: 'assistant', content: '' })
      for (;;) {
        const next = await Promise.race([pending, delay(KEEP_ALIVE_MS)])
        if (next === undefined) {
          yield ': still working\n\n'
          continue
        }
        if ('error' in next) {
          if (signal.aborted) return
          deps.log?.(`opencode model: ${models?.label ?? ''}: ${next.error}`)
          yield `data: ${JSON.stringify({ error: { message: next.error, type: 'light_code' } })}\n\n`
          return
        }
        if ('done' in next) break
        const chunk = next.chunk
        if (chunk.type === 'text') {
          written += chunk.text.length
          yield event({ content: chunk.text })
        } else if (chunk.type === 'reasoning') {
          written += chunk.text.length
          yield event({ reasoning_content: chunk.text })
        } else if (chunk.type === 'toolCall') {
          written += chunk.toolCall.arguments.length
          yield event({ tool_calls: [{ index: calls, ...wireCall(chunk.toolCall, tools) }] })
          calls += 1
        } else if (chunk.type === 'usage') usage = chunk
        // `textWasReasoning`: a stream already read cannot be taken back, so that text stays in the reply.
        pending = read(chunks)
      }
      yield event({}, calls > 0 ? 'tool_calls' : 'stop')
      yield `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [], usage: wireUsage(usage, written) })}\n\n`
      yield 'data: [DONE]\n\n'
    } finally {
      // Not awaited: a model still thinking would hold this up, and its signal has already told it to stop.
      void chunks.return?.(undefined)?.catch?.(() => undefined)
    }
  }

  async function whole(): Promise<ModelGatewayAnswer> {
    let text = ''
    let reasoning = ''
    const calls: ToolCall[] = []
    let usage: Extract<StreamChunk, { type: 'usage' }> | undefined
    for (;;) {
      const next = await pending
      if ('error' in next) return refusal(400, next.error)
      if ('done' in next) break
      const chunk = next.chunk
      if (chunk.type === 'text') text += chunk.text
      else if (chunk.type === 'reasoning') reasoning += chunk.text
      else if (chunk.type === 'toolCall') calls.push(chunk.toolCall)
      else if (chunk.type === 'usage') usage = chunk
      else if (chunk.type === 'textWasReasoning' && text.endsWith(chunk.text)) {
        text = text.slice(0, text.length - chunk.text.length)
        reasoning += chunk.text
      }
      pending = read(chunks)
    }
    const message = { role: 'assistant', content: text, ...(reasoning.length > 0 ? { reasoning_content: reasoning } : {}), ...(calls.length > 0 ? { tool_calls: calls.map((call) => wireCall(call, tools)) } : {}) }
    const answer = { id, object: 'chat.completion', created, model, choices: [{ index: 0, message, finish_reason: calls.length > 0 ? 'tool_calls' : 'stop' }], usage: wireUsage(usage, text.length + reasoning.length) }
    return { status: 200, headers: { 'content-type': 'application/json' }, body: once(JSON.stringify(answer)) }
  }

  function wireUsage(said: Extract<StreamChunk, { type: 'usage' }> | undefined, writtenChars: number): Record<string, number> {
    const input = said?.inputTokens ?? promptTokens
    const output = said?.outputTokens ?? Math.ceil(writtenChars / 4)
    return { prompt_tokens: input, completion_tokens: output, total_tokens: input + output }
  }
}

/** A call as OpenCode expects it. One naming a Fire Code tool directly goes through our `call_tool`, as in a Light Code chat. */
function wireCall(call: ToolCall, tools: readonly ToolDefinition[]): Record<string, unknown> {
  let { name, arguments: args } = call
  const gate = tools.find((tool) => /(?:^|_)call_tool$/.test(tool.name))?.name
  if (gate !== undefined && !tools.some((tool) => tool.name === name) && /^[A-Za-z0-9_.-]{1,128}$/.test(name)) {
    try {
      args = JSON.stringify({ name, arguments: JSON.parse(args) as unknown })
      name = gate
    } catch {
      // Unreadable arguments: OpenCode says so itself.
    }
  }
  return { id: call.id.length > 0 ? call.id : `call_${randomUUID().slice(0, 12)}`, type: 'function', function: { name, arguments: args } }
}

type Read = { chunk: StreamChunk } | { done: true } | { error: string }

/** The next chunk, or how it ended - never a rejection, so one waiting behind a keep-alive cannot go unhandled. */
async function read(chunks: AsyncIterator<StreamChunk>): Promise<Read> {
  try {
    const next = await chunks.next()
    if (next.done === true || next.value.type === 'done') return { done: true }
    return next.value.type === 'error' ? { error: next.value.error } : { chunk: next.value }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

function delay(ms: number): Promise<undefined> {
  return new Promise((resolve) => {
    setTimeout(() => resolve(undefined), ms).unref()
  })
}
