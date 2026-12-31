/**
 * The chat's host and the OpenCode running in its tab (docs/fire-open-code.md).
 *
 * Fire Open Code starts `opencode --port <port>` and tells the host the port (`attach`). From then on this follows
 * OpenCode's event stream and keeps what the side panel and the host's own features need: which session the person
 * is in, its todo list (shown as the plan), the latest request's size (for automatic handoff), whether a reply is
 * running, and the text of each finished step (for the Auditor and the Anti Hallucinator). It also carries messages
 * the other way - into the session, or into the TUI's prompt box.
 *
 * Nothing here decides anything: listeners do. A dropped stream is reconnected; OpenCode restarting (a new port)
 * replaces the server and keeps listening.
 */
import type { HttpClient } from '../platform/http.js'
import { errorText } from './v2.js'
import { currentSession, OpenCodeServer, type OpenCodeEvent, type OpenCodeMessage, type OpenCodeServerOptions, type OpenCodeTodo } from './server.js'

export interface OpenCodeSessionState {
  id: string
  title?: string
  /** idle, busy or retry */
  status: string
  todos: OpenCodeTodo[]
  /** The model the latest reply used, as OpenCode names it. */
  model?: { providerID: string; modelID: string }
  /** The last request's size in tokens (input + cache read + cache write), from the latest finished assistant message. */
  contextTokens?: number
}

/** A step of the session that finished, in plain terms, for observers. */
export type OpenCodeStep =
  | { kind: 'user'; sessionId: string; text: string }
  | { kind: 'assistant'; sessionId: string; text: string; reasoning: string }
  | { kind: 'tool'; sessionId: string; callId: string; tool: string; input: Record<string, unknown>; output: string; failed: boolean }

export interface OpenCodeLinkListeners {
  /** The current session's state changed (status, todos, model, size). */
  onState?: (state: OpenCodeSessionState | undefined) => void
  /** A step finished (a message completed, a tool call ended). */
  onStep?: (step: OpenCodeStep) => void
  /** The session went idle after a reply. */
  onIdle?: (sessionId: string) => void
  /** A finished assistant message's tokens, once per message - sub-agents' included (their work is the issue's too). */
  onUsage?: (usage: { sessionId: string; model: string; providerID?: string; inputTokens: number; outputTokens: number; cachedTokens: number }) => void
  /** A reply failed; `error` is what the model's server said. */
  onModelError?: (failed: { sessionId: string; providerID: string; modelID: string; error: string }) => void
  /** Something worth logging. */
  log?: (text: string) => void
  /** OpenCode 2: a session was opened for work its screen cannot be told to show - start the screen on it. */
  onSessionOpened?: (sessionId: string) => void
}

export class OpenCodeLink {
  private server: OpenCodeServer | undefined
  private abort: AbortController | undefined
  private sessionId: string | undefined
  /**
   * The last top-level session worked in through this OpenCode (its own events). Unlike `session`, never a
   * conversation another chat on the same folder left as the most recent one.
   */
  workedHere: string | undefined
  private readonly states = new Map<string, OpenCodeSessionState>()
  /** Parts seen, so a part updated many times is reported once, when it is done. */
  private readonly reported = new Set<string>()
  /** Text and reasoning of assistant messages being written, by message id. */
  private readonly writing = new Map<string, { sessionId: string; text: Map<string, string>; reasoning: Map<string, string> }>()

  constructor(
    private readonly http: HttpClient,
    private readonly listeners: OpenCodeLinkListeners,
  ) {}

  /** The server, while OpenCode runs. */
  get current(): OpenCodeServer | undefined {
    return this.server
  }

  get attached(): boolean {
    return this.server !== undefined
  }

  /** The session the person is in, as last seen. */
  get session(): OpenCodeSessionState | undefined {
    return this.sessionId === undefined ? undefined : this.states.get(this.sessionId)
  }

  /** OpenCode (re)started on this port: follow it. 2.x also needs its password and the tab's folder (options). */
  attach(port: number, options: OpenCodeServerOptions = {}): void {
    if (this.server?.port === port && this.server.api === (options.api ?? 1)) return
    this.detach()
    const server = new OpenCodeServer(this.http, port, options)
    this.server = server
    const abort = new AbortController()
    this.abort = abort
    void this.follow(server, abort.signal)
  }

  /** Follow this session from now on (the chat's own conversation, as its web page shows it). */
  followSession(sessionId: string): void {
    this.sessionId = sessionId
    void this.refresh().catch(() => undefined)
  }

  detach(): void {
    this.abort?.abort()
    this.abort = undefined
    this.server = undefined
  }

  private async follow(server: OpenCodeServer, signal: AbortSignal): Promise<void> {
    let failures = 0
    while (!signal.aborted && this.server === server) {
      try {
        if (!(await server.healthy())) throw new Error('not answering yet')
        await this.refresh(server)
        failures = 0
        await server.events(signal, (event) => this.onEvent(event))
      } catch (error) {
        if (signal.aborted) return
        failures += 1
        if (failures === 5) this.listeners.log?.(`OpenCode's event stream: ${error instanceof Error ? error.message : String(error)}`)
      }
      await new Promise((resolve) => setTimeout(resolve, Math.min(10_000, 500 * 2 ** Math.min(failures, 5))))
    }
  }

  /** Reads which session is current and its todos, as at (re)connection. */
  async refresh(server: OpenCodeServer | undefined = this.server): Promise<void> {
    if (server === undefined) return
    const [sessions, statuses] = await Promise.all([server.sessions(), server.statuses()])
    const chosen = currentSession(sessions, statuses, this.sessionId)
    if (chosen === undefined) return
    const state = this.stateOf(chosen.id)
    if (chosen.title !== undefined) state.title = chosen.title
    state.status = statuses[chosen.id]?.type ?? 'idle'
    state.todos = await server.todos(chosen.id).catch(() => state.todos)
    this.sessionId = chosen.id
    this.listeners.onState?.(state)
  }

  private stateOf(sessionId: string): OpenCodeSessionState {
    let state = this.states.get(sessionId)
    if (state === undefined) {
      state = { id: sessionId, status: 'idle', todos: [] }
      this.states.set(sessionId, state)
      // A long day opens many sessions; keep the last few.
      if (this.states.size > 30) this.states.delete(this.states.keys().next().value as string)
    }
    return state
  }

  /** A session is "current" once the person (or a reply) works in it. Sub-agent sessions never are. */
  private touch(sessionId: string, isRoot: boolean): void {
    if (!isRoot) return
    this.workedHere = sessionId
    if (this.sessionId !== sessionId) {
      this.sessionId = sessionId
      this.listeners.onState?.(this.stateOf(sessionId))
    }
  }

  private onEvent(event: OpenCodeEvent): void {
    const p = event.properties
    const sessionId = typeof p['sessionID'] === 'string' ? p['sessionID'] : undefined
    switch (event.type) {
      case 'session.status': {
        if (sessionId === undefined) return
        const status = (p['status'] as { type?: string } | undefined)?.type ?? 'idle'
        const state = this.stateOf(sessionId)
        const was = state.status
        state.status = status
        if (status === 'busy') this.touch(sessionId, this.isRoot(sessionId))
        if (status === 'busy' && was !== 'busy' && this.isRoot(sessionId)) void this.reportLatestUser(sessionId)
        if (sessionId === this.sessionId) this.listeners.onState?.(state)
        if (status === 'idle' && was !== 'idle') this.listeners.onIdle?.(sessionId)
        return
      }
      case 'session.error': {
        const model = sessionId === undefined ? undefined : this.states.get(sessionId)?.model
        if (sessionId !== undefined && model !== undefined && p['error'] !== undefined) this.listeners.onModelError?.({ sessionId, ...model, error: errorText(p['error']) })
        return
      }
      case 'session.idle': {
        if (sessionId === undefined) return
        const state = this.stateOf(sessionId)
        if (state.status !== 'idle') {
          state.status = 'idle'
          if (sessionId === this.sessionId) this.listeners.onState?.(state)
          this.listeners.onIdle?.(sessionId)
        }
        return
      }
      case 'session.created':
      case 'session.updated': {
        const info = p['info'] as { id?: string; title?: string; parentID?: string } | undefined
        if (info?.id === undefined) return
        this.roots.set(info.id, info.parentID === undefined)
        if (info.title !== undefined) this.stateOf(info.id).title = info.title
        if (info.id === this.sessionId) this.listeners.onState?.(this.stateOf(info.id))
        return
      }
      case 'lightcode.session.model': {
        // OpenCode 2 says when a session's model changes; 1.x only showed it on the next reply.
        if (sessionId === undefined || typeof p['providerID'] !== 'string' || typeof p['modelID'] !== 'string') return
        const state = this.stateOf(sessionId)
        state.model = { providerID: p['providerID'], modelID: p['modelID'] }
        if (sessionId === this.sessionId) this.listeners.onState?.(state)
        return
      }
      case 'todo.updated': {
        if (sessionId === undefined) return
        const state = this.stateOf(sessionId)
        state.todos = Array.isArray(p['todos']) ? (p['todos'] as OpenCodeTodo[]) : []
        this.touch(sessionId, this.isRoot(sessionId))
        if (sessionId === this.sessionId) this.listeners.onState?.(state)
        return
      }
      case 'message.updated': {
        const info = p['info'] as OpenCodeMessage['info'] | undefined
        if (info === undefined) return
        const sid = info.sessionID
        if (info.role === 'assistant') {
          const state = this.stateOf(sid)
          if (info.providerID !== undefined && info.modelID !== undefined) state.model = { providerID: info.providerID, modelID: info.modelID }
          const t = info.tokens
          if (t !== undefined && info.time?.completed !== undefined) {
            const size = t.input + t.cache.read + t.cache.write
            if (size > 0) state.contextTokens = size
            if (!this.counted.has(info.id) && (size > 0 || t.output > 0)) {
              this.counted.add(info.id)
              if (this.counted.size > 5_000) this.counted.delete(this.counted.values().next().value as string)
              this.listeners.onUsage?.({
                sessionId: sid,
                model: info.modelID ?? 'opencode',
                ...(info.providerID !== undefined ? { providerID: info.providerID } : {}),
                inputTokens: size,
                outputTokens: t.output + t.reasoning,
                cachedTokens: t.cache.read,
              })
            }
          }
          if (info.time?.completed !== undefined) this.finishAssistant(info.id)
          if (sid === this.sessionId) this.listeners.onState?.(state)
        }
        return
      }
      case 'message.part.updated': {
        const part = p['part'] as { id?: string; type?: string; messageID?: string; sessionID?: string; text?: string; synthetic?: boolean; callID?: string; tool?: string; state?: { status?: string; input?: Record<string, unknown>; output?: string; error?: string }; time?: { end?: number } } | undefined
        if (part?.id === undefined || part.sessionID === undefined || part.messageID === undefined) return
        if (part.type === 'text' || part.type === 'reasoning') {
          const writing = this.writing.get(part.messageID) ?? { sessionId: part.sessionID, text: new Map(), reasoning: new Map() }
          this.writing.set(part.messageID, writing)
          ;(part.type === 'text' ? writing.text : writing.reasoning).set(part.id, part.text ?? '')
          return
        }
        if (part.type === 'tool' && (part.state?.status === 'completed' || part.state?.status === 'error') && !this.reported.has(part.id)) {
          this.remember(part.id)
          this.listeners.onStep?.({
            kind: 'tool',
            sessionId: part.sessionID,
            callId: part.callID ?? part.id,
            tool: part.tool ?? 'tool',
            input: part.state.input ?? {},
            output: part.state.status === 'error' ? (part.state.error ?? 'failed') : (part.state.output ?? ''),
            failed: part.state.status === 'error',
          })
        }
        return
      }
      default:
        return
    }
  }

  private readonly roots = new Map<string, boolean>()

  private isRoot(sessionId: string): boolean {
    return this.roots.get(sessionId) ?? true
  }

  /** Assistant messages whose tokens were reported: an update repeats a finished message, and must not count twice. */
  private readonly counted = new Set<string>()

  private remember(id: string): void {
    this.reported.add(id)
    if (this.reported.size > 5_000) this.reported.delete(this.reported.values().next().value as string)
  }

  private finishAssistant(messageId: string): void {
    const writing = this.writing.get(messageId)
    if (writing === undefined || this.reported.has(messageId)) return
    this.writing.delete(messageId)
    this.remember(messageId)
    const text = [...writing.text.values()].join('\n').trim()
    const reasoning = [...writing.reasoning.values()].join('\n').trim()
    if (text.length > 0 || reasoning.length > 0) this.listeners.onStep?.({ kind: 'assistant', sessionId: writing.sessionId, text, reasoning })
  }

  /** A reply started: the message that started it, once, for observers. */
  private async reportLatestUser(sessionId: string): Promise<void> {
    try {
      const messages = await this.messages(sessionId)
      const latest = [...messages].reverse().find((message) => message.info.role === 'user')
      if (latest === undefined || this.reported.has(latest.info.id)) return
      this.remember(latest.info.id)
      const text = latest.parts
        .filter((part) => part.type === 'text' && (part as { synthetic?: boolean }).synthetic !== true)
        .map((part) => String((part as { text?: unknown }).text ?? ''))
        .join('\n')
        .trim()
      if (text.length > 0) this.listeners.onStep?.({ kind: 'user', sessionId, text })
    } catch {
      // Observers miss one message; nothing else depends on it.
    }
  }

  /** The person's (and our) messages in the current session, oldest first, as OpenCode stored them. */
  async messages(sessionId = this.sessionId): Promise<OpenCodeMessage[]> {
    if (this.server === undefined || sessionId === undefined) return []
    return this.server.messages(sessionId)
  }

  /**
   * Sends text into the current session as a message - a reply starts at once unless `noReply`. With no session yet,
   * one is made and shown in the TUI.
   */
  async deliver(text: string, options: { noReply?: boolean; newSession?: string } = {}): Promise<string> {
    const server = this.server
    if (server === undefined) throw new Error('OpenCode is not running in this tab yet.')
    let sessionId = options.newSession === undefined ? this.sessionId : undefined
    if (sessionId === undefined) {
      const created = await server.createSession(options.newSession)
      sessionId = created.id
      this.roots.set(sessionId, true)
      this.sessionId = sessionId
      await server.selectSession(sessionId).catch(() => undefined)
    }
    await server.prompt(sessionId, text, options.noReply === true ? { noReply: true } : {})
    // OpenCode 2's screen cannot be told to show another session: the host starts it again on this one.
    if (!server.controlsTui && options.newSession !== undefined) this.listeners.onSessionOpened?.(sessionId)
    return sessionId
  }

  /**
   * A new, empty conversation for this tab (the window's New session button), shown in the TUI - OpenCode 2's screen is
   * started again on it by the host (`onSessionOpened`), and the web page with it. The old one stays in OpenCode's list.
   */
  async newSession(title?: string): Promise<string> {
    const server = this.server
    if (server === undefined) throw new Error('OpenCode is not running in this tab yet.')
    const created = await server.createSession(title)
    this.roots.set(created.id, true)
    this.sessionId = created.id
    await server.selectSession(created.id).catch(() => undefined)
    if (!server.controlsTui) this.listeners.onSessionOpened?.(created.id)
    return created.id
  }

  /**
   * Makes `providerID/modelID` the model the current session continues with. Measured on 1.19.6: when its TUI opens
   * a session it takes the model of that session's last user message, which overrides `-m` - so restarting with
   * `-m … -s <session>` came back on the old model. A silent (`noReply`, synthetic) user message carrying the new
   * model is what it then reads; the v2 `switchModel` is set too for OpenCode's own later turns. Returns false when
   * there is no session (a fresh start, where `-m` alone is enough).
   */
  async chooseModel(providerID: string, modelID: string): Promise<boolean> {
    const server = this.server
    const sessionId = this.sessionId
    if (server === undefined || sessionId === undefined) return false
    if (server.api === 2) {
      // OpenCode 2 keeps a model per session, and its screen follows it: nothing more is needed.
      await server.switchModel(sessionId, providerID, modelID)
      return true
    }
    await server.prompt(sessionId, `Model changed to ${modelID} from the Fire Code panel.`, { noReply: true, synthetic: true, model: { providerID, modelID } })
    await server.switchModel(sessionId, providerID, modelID).catch(() => undefined)
    return true
  }

  /** Puts text in the TUI's prompt box for the person to read and send. */
  async prefill(text: string): Promise<void> {
    if (this.server === undefined) throw new Error('OpenCode is not running in this tab yet.')
    await this.server.appendPrompt(text)
  }
}
