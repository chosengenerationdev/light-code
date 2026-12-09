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

export class OpenCodeServer {
  constructor(
    private readonly http: HttpClient,
    readonly port: number,
  ) {}

  private url(path: string): string {
    return `http://127.0.0.1:${this.port}${path}`
  }

  private async call<T>(method: string, path: string, body?: unknown, timeoutMs = 10_000): Promise<T | undefined> {
    const response = await this.http.request(this.url(path), {
      method,
      headers: { accept: 'application/json', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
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

  /** Whether OpenCode's server answers at all. */
  async healthy(): Promise<boolean> {
    try {
      await this.call('GET', '/global/health', undefined, 3_000)
      return true
    } catch {
      return false
    }
  }

  /**
   * Re-read the configuration, our layer included. Measured on 1.19.6: providers and models added to the file named by
   * `OPENCODE_CONFIG` appear after this, with no restart.
   */
  async reloadConfig(): Promise<void> {
    await this.call('POST', '/instance/dispose')
  }

  async sessions(): Promise<OpenCodeSessionInfo[]> {
    return (await this.call<OpenCodeSessionInfo[]>('GET', '/session')) ?? []
  }

  /** Every session's state: `idle`, `busy` or `retry`. Absent means idle. */
  async statuses(): Promise<Record<string, { type: string }>> {
    return (await this.call<Record<string, { type: string }>>('GET', '/session/status')) ?? {}
  }

  async messages(sessionId: string): Promise<OpenCodeMessage[]> {
    return (await this.call<OpenCodeMessage[]>('GET', `/session/${encodeURIComponent(sessionId)}/message`, undefined, 30_000)) ?? []
  }

  async todos(sessionId: string): Promise<OpenCodeTodo[]> {
    return (await this.call<OpenCodeTodo[]>('GET', `/session/${encodeURIComponent(sessionId)}/todo`)) ?? []
  }

  async createSession(title?: string): Promise<OpenCodeSessionInfo> {
    const created = await this.call<OpenCodeSessionInfo>('POST', '/session', title !== undefined ? { title } : {})
    if (created === undefined) throw new Error('OpenCode did not return the new session.')
    return created
  }

  /** Show a session in the TUI. */
  async selectSession(sessionId: string): Promise<void> {
    await this.call('POST', '/tui/select-session', { sessionID: sessionId })
  }

  /**
   * Send a message into a session and return at once. `noReply` adds it without starting a reply - used for an
   * observer's note, which the model should read with the next turn rather than answer on its own.
   */
  async prompt(sessionId: string, text: string, options: { noReply?: boolean; synthetic?: boolean; model?: { providerID: string; modelID: string } } = {}): Promise<void> {
    await this.call('POST', `/session/${encodeURIComponent(sessionId)}/prompt_async`, {
      parts: [{ type: 'text', text, ...(options.synthetic === true ? { synthetic: true } : {}) }],
      ...(options.noReply === true ? { noReply: true } : {}),
      ...(options.model !== undefined ? { model: options.model } : {}),
    })
  }

  /** Put text in the TUI's prompt box, for the person to read and send. */
  async appendPrompt(text: string): Promise<void> {
    await this.call('POST', '/tui/append-prompt', { text })
  }

  /** The model later turns of a session use. */
  async switchModel(sessionId: string, providerID: string, modelID: string): Promise<void> {
    await this.call('POST', `/api/session/${encodeURIComponent(sessionId)}/model`, { model: { providerID, id: modelID } })
  }

  async showToast(message: string, variant: 'info' | 'success' | 'warning' | 'error' = 'info'): Promise<void> {
    await this.call('POST', '/tui/show-toast', { title: 'Light Code', message, variant, duration: 8000 })
  }

  /** A model's context window as OpenCode knows it (its catalogue, or our layer's `limit`), when it knows one. */
  async contextWindow(providerID: string, modelID: string): Promise<number | undefined> {
    const answer = await this.call<{ providers?: { id: string; models?: Record<string, { limit?: { context?: number } }> }[] }>('GET', '/config/providers')
    const context = answer?.providers?.find((p) => p.id === providerID)?.models?.[modelID]?.limit?.context
    return typeof context === 'number' && context > 0 ? context : undefined
  }

  /**
   * The event stream, until `signal` aborts or the connection ends. Each `data:` line is one JSON event; anything
   * unreadable is skipped. Resolves when the stream ends, so the caller reconnects.
   */
  async events(signal: AbortSignal, onEvent: (event: OpenCodeEvent) => void): Promise<void> {
    const response = await this.http.request(this.url('/event'), { headers: { accept: 'text/event-stream' }, signal })
    if (response.status !== 200 || response.body === null) throw new Error(`OpenCode's event stream answered HTTP ${response.status}.`)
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
            const event = JSON.parse(line.slice(5).trim()) as OpenCodeEvent
            if (typeof event?.type === 'string') onEvent({ type: event.type, properties: event.properties ?? {} })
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
