/**
 * The running OpenCode's own server, as Fire Open Code uses it (docs/fire-open-code.md).
 *
 * Each chat tab runs `opencode --port <port>`, which serves OpenCode's HTTP API on loopback beside its TUI. The chat's
 * host talks to it here - through the one HttpClient (invariant 2) - to reload our config layer after a setting
 * changes, switch the model, read the session's todo list for the plan panel, watch the event stream for handoff and
 * the observers, and deliver messages (an agentic work order, an alert's text) into the session.
 *
 * Endpoints and shapes are from OpenCode 1.19.6's own `/doc`. Every call is best effort: OpenCode may be between
 * restarts, and a failure here must never stop a tool call or a settings save.
 */
import type { HttpClient } from '../platform/http.js'
import { V2EventMemo, v2EventToV1, v2MessagesToV1, v2SessionToInfo, type OpenCodeApi } from './v2.js'
import { openCodeFolder } from './relayNames.js'

export interface OpenCodeTodo {
  content: string
  /** pending, in_progress, completed, cancelled */
  status: string
  priority: string
}

export interface OpenCodeSessionInfo {
  id: string
  title?: string
  directory?: string
  parentID?: string
  time?: { created?: number; updated?: number }
}

/** One message as `GET /session/{id}/message` returns it: its info and its parts. */
export interface OpenCodeMessage {
  info: {
    id: string
    role: 'user' | 'assistant'
    sessionID: string
    modelID?: string
    providerID?: string
    model?: { providerID: string; modelID: string }
    tokens?: { input: number; output: number; reasoning: number; cache: { read: number; write: number } }
    time?: { created?: number; completed?: number }
    finish?: string
    summary?: unknown
  }
  parts: OpenCodePart[]
}

export type OpenCodePart =
  | { type: 'text'; id?: string; text: string; synthetic?: boolean; ignored?: boolean }
  | { type: 'reasoning'; id?: string; text: string }
  | {
      type: 'tool'
      id?: string
      callID: string
      tool: string
      state: { status: string; input?: Record<string, unknown>; output?: string; error?: string; title?: string }
    }
  | { type: string; id?: string; [key: string]: unknown }

/** An event from `GET /event`, as OpenCode sends it: a type and its properties. */
export interface OpenCodeEvent {
  type: string
  properties: Record<string, unknown>
}

/** How to reach one OpenCode's server: 1.x answers on the port as is; 2.x needs its password and the folder. */
export interface OpenCodeServerOptions {
  api?: OpenCodeApi
  /** 2.x: the `OPENCODE_PASSWORD` the server was started with (sent as Basic `opencode:<password>`). */
  password?: string
  /** 2.x: the folder the tab works in, sent as `location[directory]` so every answer is about this codebase. */
  directory?: string
}

export class OpenCodeServer {
  readonly api: OpenCodeApi

  constructor(
    private readonly http: HttpClient,
    readonly port: number,
    private readonly options: OpenCodeServerOptions = {},
  ) {
    this.api = options.api ?? 1
  }

  private url(path: string): string {
    if (this.api === 1 || this.options.directory === undefined) return `http://127.0.0.1:${this.port}${path}`
    return `http://127.0.0.1:${this.port}${path}${path.includes('?') ? '&' : '?'}location%5Bdirectory%5D=${encodeURIComponent(openCodeFolder(this.options.directory))}`
  }

  private headers(extra: Record<string, string>): Record<string, string> {
    if (this.api === 1 || this.options.password === undefined) return extra
    return { ...extra, authorization: `Basic ${Buffer.from(`opencode:${this.options.password}`).toString('base64')}` }
  }

  private async call<T>(method: string, path: string, body?: unknown, timeoutMs = 10_000): Promise<T | undefined> {
    const response = await this.http.request(this.url(path), {
      method,
      headers: this.headers({ accept: 'application/json', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }),
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (response.status === 204) return undefined
    const text = await response.text()
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`OpenCode answered ${method} ${path} with HTTP ${response.status}${text.length > 0 ? `: ${text.slice(0, 300)}` : ''}`)
    }
    return text.length === 0 ? undefined : (JSON.parse(text) as T)
  }

  /** 2.x wraps answers as `{ data }`. */
  private async data<T>(method: string, path: string, body?: unknown, timeoutMs?: number): Promise<T | undefined> {
    return (await this.call<{ data?: T }>(method, path, body, timeoutMs))?.data
  }

  /** Whether OpenCode's server answers at all. */
  async healthy(): Promise<boolean> {
    try {
      await this.call('GET', this.api === 2 ? '/api/info' : '/global/health', undefined, 3_000)
      return true
    } catch {
      return false
    }
  }

  /**
   * Re-read the configuration, our layer included. Measured on 1.19.6: providers and models added to the file named by
   * `OPENCODE_CONFIG` appear after this, with no restart. 2.x: `/api/location/reload`, which rebuilds the folder's
   * services and lets a running reply carry on at its next step.
   */
  async reloadConfig(): Promise<void> {
    await this.call('POST', this.api === 2 ? '/api/location/reload' : '/instance/dispose', undefined, 60_000)
  }

  async sessions(): Promise<OpenCodeSessionInfo[]> {
    if (this.api === 2) {
      const directory = this.options.directory !== undefined ? `&directory=${encodeURIComponent(openCodeFolder(this.options.directory))}` : ''
      const list = (await this.data<Parameters<typeof v2SessionToInfo>[0][]>('GET', `/api/session?parentID=null&limit=50${directory}`)) ?? []
      return list.map(v2SessionToInfo)
    }
    return (await this.call<OpenCodeSessionInfo[]>('GET', '/session')) ?? []
  }

  /** Every session's state: `idle`, `busy` or `retry`. Absent means idle. */
  async statuses(): Promise<Record<string, { type: string }>> {
    if (this.api === 2) {
      const active = (await this.data<Record<string, { type?: string }>>('GET', '/api/session/active')) ?? {}
      return Object.fromEntries(Object.keys(active).map((id) => [id, { type: 'busy' }]))
    }
    return (await this.call<Record<string, { type: string }>>('GET', '/session/status')) ?? {}
  }

  async messages(sessionId: string): Promise<OpenCodeMessage[]> {
    if (this.api === 2) {
      // Oldest first, page by page; a long session is read to 2,000 messages, which is more than a handoff reads.
      const all: Parameters<typeof v2MessagesToV1>[0][number][] = []
      let path = `/api/session/${encodeURIComponent(sessionId)}/message?order=asc&limit=200`
      for (let page = 0; page < 10; page++) {
        const answer = await this.call<{ data?: Parameters<typeof v2MessagesToV1>[0][number][]; cursor?: { next?: string } }>('GET', path, undefined, 30_000)
        const batch = answer?.data ?? []
        all.push(...batch)
        const next = answer?.cursor?.next
        if (batch.length < 200 || next === undefined) break
        path = `/api/session/${encodeURIComponent(sessionId)}/message?limit=200&cursor=${encodeURIComponent(next)}`
      }
      return v2MessagesToV1(all, sessionId)
    }
    return (await this.call<OpenCodeMessage[]>('GET', `/session/${encodeURIComponent(sessionId)}/message`, undefined, 30_000)) ?? []
  }

  /** 2.x has no todo list (measured on 2.5.1: no todo tool), so the plan panel is empty there. */
  async todos(sessionId: string): Promise<OpenCodeTodo[]> {
    if (this.api === 2) return []
    return (await this.call<OpenCodeTodo[]>('GET', `/session/${encodeURIComponent(sessionId)}/todo`)) ?? []
  }

  async createSession(title?: string): Promise<OpenCodeSessionInfo> {
    if (this.api === 2) {
      const created = await this.data<Parameters<typeof v2SessionToInfo>[0]>('POST', '/api/session', title !== undefined ? { title } : {})
      if (created === undefined) throw new Error('OpenCode did not return the new session.')
      return v2SessionToInfo(created)
    }
    const created = await this.call<OpenCodeSessionInfo>('POST', '/session', title !== undefined ? { title } : {})
    if (created === undefined) throw new Error('OpenCode did not return the new session.')
    return created
  }

  /** Whether the TUI can be told what to show (1.x). 2.x's TUI is not controlled over HTTP: the host restarts it on a session instead. */
  get controlsTui(): boolean {
    return this.api === 1
  }

  /** Show a session in the TUI (1.x only). */
  async selectSession(sessionId: string): Promise<void> {
    if (this.api === 2) return
    await this.call('POST', '/tui/select-session', { sessionID: sessionId })
  }

  /**
   * Send a message into a session and return at once. `noReply` adds it without starting a reply - used for an
   * observer's note, which the model should read with the next turn rather than answer on its own. 2.x: a typed
   * message is `/prompt`; anything else is `/synthetic` (read as user input the user did not type), with
   * `resume: false` for `noReply`, which waits in the session's inbox for the next turn.
   */
  async prompt(sessionId: string, text: string, options: { noReply?: boolean; synthetic?: boolean; model?: { providerID: string; modelID: string } } = {}): Promise<void> {
    if (this.api === 2) {
      if (options.model !== undefined) await this.switchModel(sessionId, options.model.providerID, options.model.modelID)
      const session = encodeURIComponent(sessionId)
      if (options.noReply === true || options.synthetic === true) {
        await this.call('POST', `/api/session/${session}/synthetic`, { text, ...(options.noReply === true ? { resume: false } : {}) })
      } else {
        await this.call('POST', `/api/session/${session}/prompt`, { text })
      }
      return
    }
    await this.call('POST', `/session/${encodeURIComponent(sessionId)}/prompt_async`, {
      parts: [{ type: 'text', text, ...(options.synthetic === true ? { synthetic: true } : {}) }],
      ...(options.noReply === true ? { noReply: true } : {}),
      ...(options.model !== undefined ? { model: options.model } : {}),
    })
  }

  /** Put text in the TUI's prompt box, for the person to read and send (1.x only). */
  async appendPrompt(text: string): Promise<void> {
    if (this.api === 2) throw new Error('OpenCode 2 cannot be given text to put in its message box. Copy it from the Light Code panel instead.')
    await this.call('POST', '/tui/append-prompt', { text })
  }

  /** The model later turns of a session use. */
  async switchModel(sessionId: string, providerID: string, modelID: string): Promise<void> {
    await this.call('POST', `/api/session/${encodeURIComponent(sessionId)}/model`, { model: { providerID, id: modelID } })
  }

  async showToast(message: string, variant: 'info' | 'success' | 'warning' | 'error' = 'info'): Promise<void> {
    if (this.api === 2) return
    await this.call('POST', '/tui/show-toast', { title: 'Light Code', message, variant, duration: 8000 })
  }

  /**
   * Every model OpenCode offers here, with whether it takes pictures. `listed`: OpenCode's published catalogue says so;
   * for a model written in a settings file OpenCode assumes pictures unless told otherwise (measured on 2.5.1), so that
   * "yes" means nothing.
   */
  async models(): Promise<{ providerID: string; modelID: string; name: string; images?: boolean; listed: boolean }[]> {
    if (this.api === 2) {
      const models = (await this.data<{ id?: string; modelID?: string; providerID?: string; name?: string; capabilities?: { input?: string[] }; time?: { released?: number } }[]>('GET', '/api/model')) ?? []
      return models.flatMap((m) => {
        const modelID = m.modelID ?? m.id
        if (m.providerID === undefined || modelID === undefined) return []
        const input = m.capabilities?.input
        return [{ providerID: m.providerID, modelID, name: m.name ?? modelID, listed: (m.time?.released ?? 0) > 0, ...(Array.isArray(input) ? { images: input.includes('image') } : {}) }]
      })
    }
    const answer = await this.call<{ providers?: { id: string; models?: Record<string, { name?: string; release_date?: string; capabilities?: { input?: { image?: boolean } } }> }[] }>('GET', '/config/providers')
    return (answer?.providers ?? []).flatMap((p) =>
      Object.entries(p.models ?? {}).map(([modelID, m]) => {
        const images = m.capabilities?.input?.image
        return { providerID: p.id, modelID, name: m.name ?? modelID, listed: (m.release_date ?? '').length > 0, ...(typeof images === 'boolean' ? { images } : {}) }
      }),
    )
  }

  /** A model's context window as OpenCode knows it (its catalogue, or our layer's `limit`), when it knows one. */
  async contextWindow(providerID: string, modelID: string): Promise<number | undefined> {
    if (this.api === 2) {
      const models = (await this.data<{ id?: string; modelID?: string; providerID?: string; limit?: { context?: number } }[]>('GET', '/api/model')) ?? []
      const context = models.find((m) => m.providerID === providerID && (m.modelID ?? m.id) === modelID)?.limit?.context
      return typeof context === 'number' && context > 0 ? context : undefined
    }
    const answer = await this.call<{ providers?: { id: string; models?: Record<string, { limit?: { context?: number } }> }[] }>('GET', '/config/providers')
    const context = answer?.providers?.find((p) => p.id === providerID)?.models?.[modelID]?.limit?.context
    return typeof context === 'number' && context > 0 ? context : undefined
  }

  /**
   * The event stream, until `signal` aborts or the connection ends. Each `data:` line is one JSON event; anything
   * unreadable is skipped. Resolves when the stream ends, so the caller reconnects. 2.x events are converted to the
   * 1.x events they correspond to (`v2EventToV1`).
   */
  async events(signal: AbortSignal, onEvent: (event: OpenCodeEvent) => void): Promise<void> {
    const response = await this.http.request(this.url(this.api === 2 ? '/api/event' : '/event'), { headers: this.headers({ accept: 'text/event-stream' }), signal })
    if (response.status !== 200 || response.body === null) throw new Error(`OpenCode's event stream answered HTTP ${response.status}.`)
    const memo = new V2EventMemo()
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) return
        buffer += decoder.decode(value, { stream: true })
        let newline = buffer.indexOf('\n')
        while (newline >= 0) {
          const line = buffer.slice(0, newline).replace(/\r$/, '')
          buffer = buffer.slice(newline + 1)
          newline = buffer.indexOf('\n')
          if (!line.startsWith('data:')) continue
          try {
            const event = JSON.parse(line.slice(5).trim()) as { type?: unknown; properties?: Record<string, unknown>; data?: Record<string, unknown>; created?: number }
            if (typeof event?.type !== 'string') continue
            if (this.api === 2) {
              for (const converted of v2EventToV1(event as Parameters<typeof v2EventToV1>[0], memo)) onEvent(converted)
            } else {
              onEvent({ type: event.type, properties: event.properties ?? {} })
            }
          } catch {
            // A line that is not JSON is not an event.
          }
        }
      }
    } finally {
      reader.releaseLock()
    }
  }
}

/**
 * The session the person is working in: the busy one if any (a reply is running there), else the most recently
 * updated top-level session in this folder. Sub-agent sessions (with a parent) are never chosen.
 */
export function currentSession(
  sessions: readonly OpenCodeSessionInfo[],
  statuses: Record<string, { type: string }>,
  lastActive?: string,
): OpenCodeSessionInfo | undefined {
  const roots = sessions.filter((session) => session.parentID === undefined)
  const busy = roots.filter((session) => statuses[session.id]?.type === 'busy' || statuses[session.id]?.type === 'retry')
  if (lastActive !== undefined) {
    const last = roots.find((session) => session.id === lastActive)
    if (last !== undefined && (busy.length === 0 || busy.some((session) => session.id === lastActive))) return last
  }
  const pool = busy.length > 0 ? busy : roots
  return [...pool].sort((a, b) => (b.time?.updated ?? 0) - (a.time?.updated ?? 0))[0]
}

/**
 * A session's messages in our `ChatMessage` shape, for code that reads a conversation - the handoff writer (the
 * narrative and the facts: user messages, files read and changed, commands run) and the answer given back to
 * another codebase's agent. Tool parts become an assistant tool call and its result, OpenCode's tool names mapped to
 * ours where the facts depend on them (read, write, edit, bash).
 */
export function toChatMessages(messages: readonly OpenCodeMessage[]): import('../providers/types.js').ChatMessage[] {
  const out: import('../providers/types.js').ChatMessage[] = []
  const NAMES: Record<string, string> = { read: 'read_file', write: 'write_to_file', edit: 'apply_diff', apply_patch: 'apply_diff', bash: 'execute_command', glob: 'list_files', grep: 'search_files' }
  for (const message of messages) {
    const texts = message.parts
      .filter((part) => part.type === 'text' && (part as { synthetic?: boolean }).synthetic !== true)
      .map((part) => String((part as { text?: unknown }).text ?? ''))
      .join('\n')
      .trim()
    if (message.info.role === 'user') {
      if (texts.length > 0) out.push({ role: 'user', content: texts })
      continue
    }
    const reasoning = message.parts
      .filter((part) => part.type === 'reasoning')
      .map((part) => String((part as { text?: unknown }).text ?? ''))
      .join('\n')
      .trim()
    const tools = message.parts.filter((part): part is Extract<OpenCodePart, { type: 'tool' }> & { callID: string; tool: string } => part.type === 'tool' && typeof (part as { callID?: unknown }).callID === 'string')
    if (tools.length === 0) {
      if (texts.length > 0) out.push({ role: 'assistant', content: texts, ...(reasoning.length > 0 ? { reasoning } : {}) })
      continue
    }
    for (const [index, tool] of tools.entries()) {
      const input = { ...(tool.state.input ?? {}) }
      // Our file tools take `path`; OpenCode's take `filePath`.
      if (typeof input['filePath'] === 'string' && input['path'] === undefined) input['path'] = input['filePath']
      out.push({
        role: 'assistant',
        content: index === 0 ? texts : '',
        toolCalls: [{ id: tool.callID, name: NAMES[tool.tool] ?? tool.tool, arguments: JSON.stringify(input) }],
        ...(index === 0 && reasoning.length > 0 ? { reasoning } : {}),
      })
      out.push({ role: 'tool', toolCallId: tool.callID, content: tool.state.status === 'error' ? `Error: ${tool.state.error ?? 'failed'}` : (tool.state.output ?? '') })
    }
  }
  return out
}

/** What the person typed in a session, oldest first - text parts of user messages, never synthetic ones. */
export function userTextOf(messages: readonly OpenCodeMessage[]): string[] {
  const out: string[] = []
  for (const message of messages) {
    if (message.info.role !== 'user') continue
    const text = message.parts
      .filter((part): part is { type: 'text'; text: string; synthetic?: boolean } => part.type === 'text' && typeof (part as { text?: unknown }).text === 'string')
      .filter((part) => part.synthetic !== true)
      .map((part) => part.text)
      .join('\n')
      .trim()
    if (text.length > 0) out.push(text)
  }
  return out
}
