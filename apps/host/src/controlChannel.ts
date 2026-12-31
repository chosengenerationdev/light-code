import {
  isAgenticRequestOp,
  type AgenticChannel,
  type AgenticRequestOp,
  type CodebaseAgentChannel,
  type CodebaseAgentReply,
  type CodebaseAgentTask,
  type MonitorAnswer,
  type MonitorExecutorChannel,
  type MonitoringChannel,
  type MonitorRequest,
} from '@light-code/core'

/**
 * Fire Code's control channel (`--control-stdin`): this host's stdin, after the vault key, carries Fire
 * Code's answers, one JSON line each; this host's stdout carries its questions on `light-code-monitor:`
 * lines. Monitoring is the only user. A pipe the parent holds, so there is no socket or port to secure and
 * nothing else on the machine can reach it.
 */

const PREFIX = 'light-code-monitor: '
/** How long an agent waits for Fire Code to answer. Fire Code answers at once; this only covers it being gone. */
const REPLY_TIMEOUT_MS = 30_000

interface Waiting {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export class StdioControl {
  private readonly waiting = new Map<string, Waiting>()
  private requestHandler: ((request: MonitorRequest) => Promise<MonitorAnswer>) | undefined
  private buffer = ''
  private next = 0

  constructor(private readonly write: (line: string) => void = (line) => void process.stdout.write(line)) {}

  /** Starts reading: `rest` is whatever arrived after the key on the same read. */
  start(rest: string, input: NodeJS.ReadableStream = process.stdin): void {
    this.feed(rest)
    input.setEncoding?.('utf8')
    input.on('data', (chunk: string | Buffer) => this.feed(typeof chunk === 'string' ? chunk : chunk.toString('utf8')))
    // Fire Code gone: nobody will answer what is waiting.
    input.on('end', () => {
      for (const [id, w] of this.waiting) {
        clearTimeout(w.timer)
        w.reject(new Error('Fire Code is no longer listening.'))
        this.waiting.delete(id)
      }
      for (const [id, w] of this.asking) {
        w.finish()
        w.resolve({ ok: false, text: 'Fire Code is no longer listening.' })
        this.asking.delete(id)
      }
    })
    input.resume()
  }

  private openCodeHandler: ((op: string, message: Record<string, unknown>) => void) | undefined

  /** Fire Open Code's requests about OpenCode (`announce`: say again how to start it). */
  onOpenCode(handler: (op: string, message: Record<string, unknown>) => void): void {
    this.openCodeHandler = handler
  }

  feed(chunk: string): void {
    this.buffer += chunk
    let at = this.buffer.indexOf('\n')
    while (at !== -1) {
      const line = this.buffer.slice(0, at).trim()
      this.buffer = this.buffer.slice(at + 1)
      if (line.length > 0) this.handle(line)
      at = this.buffer.indexOf('\n')
    }
  }

  private send(message: Record<string, unknown>): void {
    // JSON keeps it to one line whatever it holds, so Fire Code can split on lines.
    this.write(`${PREFIX}${JSON.stringify(message)}\n`)
  }

  private handle(line: string): void {
    let message: { type?: string; id?: unknown; ok?: boolean; data?: unknown; error?: string } & Record<string, unknown>
    try {
      message = JSON.parse(line) as typeof message
    } catch {
      return
    }
    // Fire Open Code asks for OpenCode's start details again (OpenCode was quit and is started anew).
    if (message.type === 'opencode') {
      this.openCodeHandler?.(typeof message['op'] === 'string' ? message['op'] : '', message)
      return
    }
    // Another codebase's agent answered what this chat asked.
    if (message.type === 'agentReply' && typeof message.id === 'string') {
      const w = this.asking.get(message.id)
      if (w === undefined) return
      this.asking.delete(message.id)
      w.finish()
      w.resolve({
        ok: message.ok === true,
        text: typeof message['text'] === 'string' ? message['text'] : message.error ?? 'No answer.',
        ...(typeof message['chat'] === 'string' ? { chat: message['chat'] } : {}),
      })
      return
    }
    // Another codebase's agent asks this chat something: Fire Code opened this tab for it.
    if (message.type === 'agentTask' && typeof message.id === 'string' && typeof message['message'] === 'string') {
      const task: CodebaseAgentTask = {
        id: message.id,
        from: typeof message['from'] === 'string' ? message['from'] : 'another codebase',
        message: message['message'],
        depth: typeof message['depth'] === 'number' ? message['depth'] : 1,
        ...(message['origin'] === 'acceptance' ? { origin: 'acceptance' as const } : {}),
      }
      if (this.taskHandler !== undefined) this.taskHandler(task)
      else this.queuedTasks.push(task)
      return
    }
    // The agentic workspace: Fire Code asks (context, setup, poll, assess, work), and answers what this host told it.
    if (message.type === 'agentic' && typeof message.id === 'string') {
      const id = message.id
      const op = message['op']
      const args = (typeof message['args'] === 'object' && message['args'] !== null ? message['args'] : {}) as Record<string, unknown>
      if (!isAgenticRequestOp(op)) {
        this.send({ type: 'agenticAnswer', id, ok: false, error: `"${String(op)}" is not something this host answers.` })
        return
      }
      const answer = (handler: (op: AgenticRequestOp, args: Record<string, unknown>) => Promise<unknown>): void => {
        void handler(op, args).then(
          (data) => this.send({ type: 'agenticAnswer', id, ok: true, data: data ?? null }),
          (error: unknown) => this.send({ type: 'agenticAnswer', id, ok: false, error: error instanceof Error ? error.message : String(error) }),
        )
      }
      if (this.agenticHandler !== undefined) answer(this.agenticHandler)
      else this.agenticQueued.push(answer)
      return
    }
    if (message.type === 'agenticReply' && typeof message.id === 'string') {
      const w = this.waiting.get(message.id)
      if (w === undefined) return
      this.waiting.delete(message.id)
      clearTimeout(w.timer)
      if (message.ok === true) w.resolve(message.data ?? {})
      else w.reject(new Error(message.error ?? 'Fire Code refused.'))
      return
    }
    if (message.type === 'monitorReply' && typeof message.id === 'string') {
      const w = this.waiting.get(message.id)
      if (w === undefined) return
      this.waiting.delete(message.id)
      clearTimeout(w.timer)
      if (message.ok === true) w.resolve(message.data)
      else w.reject(new Error(message.error ?? 'Fire Code refused.'))
      return
    }
    if (message.type === 'monitorRequest' && typeof message.id === 'string' && this.requestHandler !== undefined) {
      const id = message.id
      const kind = message['kind']
      const args = (message['args'] ?? {}) as Record<string, unknown>
      const request: MonitorRequest | undefined =
        kind === 'fetch'
          ? { kind, id, tool: String(message['tool'] ?? ''), args, timeoutMs: Number(message['timeoutMs'] ?? 120_000), ...(typeof message['monitor'] === 'string' ? { monitor: message['monitor'] } : {}) }
          : kind === 'store'
            ? { kind, id, op: String(message['op'] ?? ''), storeId: String(message['storeId'] ?? ''), index: String(message['index'] ?? ''), args }
            : kind === 'explain'
              ? { kind, id, context: (message['context'] ?? {}) as Record<string, unknown> }
              : kind === 'probe'
                ? { kind, id, tool: String(message['tool'] ?? '') }
              : kind === 'triage'
                ? { kind, id, context: (message['context'] ?? {}) as Record<string, unknown> }
              : kind === 'sync'
                ? { kind, id }
              : kind === 'history'
                ? { kind, id, file: String(message['file'] ?? '') }
              : kind === 'alertFeed' && (message['op'] === 'poll' || message['op'] === 'test' || message['op'] === 'past' || message['op'] === 'search')
                ? { kind, id, op: message['op'], storeId: String(message['storeId'] ?? ''), args }
              : kind === 'alertAgent'
                ? {
                    kind,
                    id,
                    feed: String(message['feed'] ?? ''),
                    prompt: String(message['prompt'] ?? ''),
                    ...(typeof message['skill'] === 'string' && message['skill'].trim().length > 0 ? { skill: message['skill'].trim() } : {}),
                    ...(Array.isArray(message['tools']) && message['tools'].length > 0 ? { tools: (message['tools'] as unknown[]).map(String).filter((t) => t.trim().length > 0) } : {}),
                    ...(typeof message['profileId'] === 'string' && message['profileId'].length > 0 ? { profileId: message['profileId'] } : {}),
                    ...(typeof message['model'] === 'string' && message['model'].length > 0 ? { model: message['model'] } : {}),
                    alerts: Array.isArray(message['alerts']) ? (message['alerts'] as Record<string, unknown>[]) : [],
                    ...(typeof message['storeId'] === 'string' && message['storeId'].length > 0 ? { storeId: message['storeId'] } : {}),
                    ...(message['spec'] !== null && typeof message['spec'] === 'object' ? { spec: message['spec'] as Record<string, unknown> } : {}),
                    // These three were left out here, so the agent never had its alert tools or what people did before.
                    ...(typeof message['feedName'] === 'string' ? { feedName: message['feedName'] } : {}),
                    ...(Array.isArray(message['feeds']) ? { feeds: message['feeds'] as Record<string, unknown>[] } : {}),
                    ...(message['team'] !== null && typeof message['team'] === 'object' ? { team: message['team'] as { storeId?: string; index?: string } } : {}),
                    ...(message['review'] !== null && typeof message['review'] === 'object' ? { review: message['review'] as Record<string, unknown> } : {}),
                  }
              : kind === 'jobCheck'
                ? {
                    kind,
                    id,
                    feed: String(message['feed'] ?? ''),
                    ...(typeof message['profileId'] === 'string' && message['profileId'].length > 0 ? { profileId: message['profileId'] } : {}),
                    ...(typeof message['model'] === 'string' && message['model'].length > 0 ? { model: message['model'] } : {}),
                    alerts: Array.isArray(message['alerts']) ? (message['alerts'] as Record<string, unknown>[]) : [],
                  }
              : kind === 'repairHtml'
                ? { kind, id, html: String(message['html'] ?? ''), ...(typeof message['problem'] === 'string' ? { problem: message['problem'] } : {}) }
              : kind === 'agentTools'
                ? { kind, id }
              : kind === 'skillCheck'
                ? { kind, id, names: Array.isArray(message['names']) ? (message['names'] as unknown[]).map(String) : [] }
              : kind === 'skill' && (message['op'] === 'write' || message['op'] === 'delete')
                ? {
                    kind,
                    id,
                    op: message['op'] === 'write' ? 'write' : 'delete',
                    name: String(message['name'] ?? ''),
                    file: String(message['file'] ?? ''),
                    ...(typeof message['content'] === 'string' ? { content: message['content'] } : {}),
                  }
                : undefined
      if (request === undefined) {
        this.send({ type: 'answer', id, ok: false, error: `"${String(kind)}" is not something this host answers.` })
        return
      }
      void this.requestHandler(request)
        .catch((error: unknown): MonitorAnswer => ({ ok: false, error: error instanceof Error ? error.message : String(error) }))
        .then((answer) => this.send({ type: 'answer', id, ...answer }))
    }
  }

  /** What a chat's agent asks the monitoring engine through. */
  channel(): MonitoringChannel {
    return {
      request: (op, args = {}) =>
        new Promise((resolve, reject) => {
          const id = `r${String(++this.next)}`
          const timer = setTimeout(() => {
            this.waiting.delete(id)
            reject(new Error('Fire Code did not answer. Is monitoring switched on in Settings → Monitoring?'))
          }, REPLY_TIMEOUT_MS)
          this.waiting.set(id, { resolve, reject, timer })
          this.send({ type: 'request', id, op, args })
        }),
    }
  }

  private readonly asking = new Map<string, { resolve: (reply: CodebaseAgentReply) => void; finish: () => void }>()
  private taskHandler: ((task: CodebaseAgentTask) => void) | undefined
  /** Requests that arrived before the session registered its handler - a new tab's host is still starting. */
  private readonly queuedTasks: CodebaseAgentTask[] = []

  /**
   * Asking other codebases' agents and answering theirs (`agents/codebaseAgents.ts`). No reply timeout of its own
   * beyond the one asked for: the other agent may work for many minutes.
   */
  agents(): CodebaseAgentChannel {
    return {
      ask: (codebase, message, options) =>
        new Promise<CodebaseAgentReply>((resolve, reject) => {
          const id = `a${String(++this.next)}`
          const finish = (): void => {
            clearTimeout(timer)
            options.signal?.removeEventListener('abort', onAbort)
          }
          const timer = setTimeout(() => {
            this.asking.delete(id)
            finish()
            reject(new Error(`no answer within ${String(Math.round(options.timeoutMs / 60_000))} minute(s). The other agent may still be working in its tab.`))
          }, options.timeoutMs)
          const onAbort = (): void => {
            this.asking.delete(id)
            finish()
            reject(new Error('stopped waiting. The other agent may still be working in its tab.'))
          }
          options.signal?.addEventListener('abort', onAbort, { once: true })
          this.asking.set(id, { resolve, finish })
          this.send({ type: 'agentAsk', id, codebase, message, depth: options.depth })
        }),
      onTask: (handler) => {
        this.taskHandler = handler
        for (const task of this.queuedTasks.splice(0)) handler(task)
      },
      done: (id, reply) => this.send({ type: 'agentDone', id, ok: reply.ok, text: reply.text, ...(reply.waiting === true ? { waiting: true } : {}) }),
    }
  }

  private agenticHandler: ((op: AgenticRequestOp, args: Record<string, unknown>) => Promise<unknown>) | undefined
  /** Requests that arrived before the session registered its handler. */
  private readonly agenticQueued: ((handler: (op: AgenticRequestOp, args: Record<string, unknown>) => Promise<unknown>) => void)[] = []

  /** The agentic workspace (`agentic/tools.ts`): Fire Code's requests in, this chat's news out. */
  agentic(): AgenticChannel {
    return {
      onRequest: (handler) => {
        this.agenticHandler = handler
        for (const run of this.agenticQueued.splice(0)) run(handler)
      },
      ask: (op, args) =>
        new Promise((resolve, reject) => {
          const id = `g${String(++this.next)}`
          const timer = setTimeout(() => {
            this.waiting.delete(id)
            reject(new Error('Fire Code did not answer.'))
          }, REPLY_TIMEOUT_MS * 4)
          this.waiting.set(id, { resolve: (value) => resolve((value ?? {}) as Record<string, unknown>), reject, timer })
          this.send({ type: 'agenticAsk', id, op, args })
        }),
    }
  }

  /** The executor's side: answer fetches, and say so once ready. */
  executor(): MonitorExecutorChannel {
    return {
      serve: (handler) => {
        this.requestHandler = handler
        this.send({ type: 'ready' })
      },
    }
  }
}
