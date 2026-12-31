/**
 * OpenCode 2.x, read in the shapes the rest of Fire Open Code already understands (docs/fire-open-code.md).
 *
 * OpenCode 2 replaced 1.x's server API outright: everything is under `/api/...`, sessions and messages have new
 * shapes, the event stream reports steps (`session.step.ended`, `session.text.ended`, `session.tool.success`, ...)
 * instead of message parts, and the TUI is no longer controlled over HTTP. Measured against 2.5.1's own
 * `/openapi.json` and a live session. Rather than teach every caller two APIs, `OpenCodeServer` in v2 mode calls
 * these to turn v2's answers into the 1.x shapes (`OpenCodeMessage`, `OpenCodeEvent`, ...) - so the link, the handoff
 * writer, the agentic workspace and the observers are unchanged.
 */
import type { OpenCodeEvent, OpenCodeMessage, OpenCodePart, OpenCodeSessionInfo } from './server.js'

/** The OpenCode a tab runs: its major version decides the API and how it is started. */
export type OpenCodeApi = 1 | 2

/** `opencode --version` prints e.g. "opencode v2.5.1" (2.x) or "1.19.6" (1.x); anything unreadable is taken as 1. */
export function openCodeMajor(versionText: string): OpenCodeApi {
  const match = /(\d+)\.\d+(?:\.\d+)?/.exec(versionText)
  return match !== null && Number(match[1]) >= 2 ? 2 : 1
}

interface V2Model {
  id?: string
  providerID?: string
}

interface V2Session {
  id: string
  title?: string
  parentID?: string
  model?: V2Model
  time?: { created?: number; updated?: number }
  location?: { directory?: string }
}

export function v2SessionToInfo(session: V2Session): OpenCodeSessionInfo {
  return {
    id: session.id,
    ...(session.title !== undefined ? { title: session.title } : {}),
    ...(session.location?.directory !== undefined ? { directory: session.location.directory } : {}),
    ...(typeof session.parentID === 'string' ? { parentID: session.parentID } : {}),
    ...(session.time !== undefined ? { time: session.time } : {}),
  }
}

interface V2ToolState {
  status?: string
  input?: Record<string, unknown>
  content?: { type?: string; text?: string }[]
  error?: unknown
}

type V2Content =
  | { type: 'text'; text?: string }
  | { type: 'reasoning'; text?: string }
  | { type: 'tool'; id?: string; name?: string; state?: V2ToolState }
  | { type: string; [key: string]: unknown }

interface V2Message {
  id: string
  type: string
  text?: string
  payload?: { text?: string }
  model?: V2Model
  content?: V2Content[]
  time?: { created?: number; completed?: number }
}

function textOf(content: readonly { type?: string; text?: string }[] | undefined): string {
  return (content ?? [])
    .filter((part) => part.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text as string)
    .join('\n')
}

export function errorText(error: unknown): string {
  if (typeof error === 'string') return error
  if (error !== null && typeof error === 'object') {
    const message = (error as { message?: unknown; data?: { message?: unknown } }).message ?? (error as { data?: { message?: unknown } }).data?.message
    if (typeof message === 'string') return message
    return JSON.stringify(error)
  }
  return 'failed'
}

/**
 * v2 messages (any order) as 1.x messages, oldest first. A `synthetic` message - added by us or by OpenCode, never
 * typed - becomes a user message whose text part is marked synthetic, which `userTextOf` and the handoff already
 * leave out. Model switches, idle markers and the like carry nothing a reader of the conversation needs.
 */
export function v2MessagesToV1(messages: readonly V2Message[], sessionId: string): OpenCodeMessage[] {
  const sorted = [...messages].sort((a, b) => (a.time?.created ?? 0) - (b.time?.created ?? 0))
  const out: OpenCodeMessage[] = []
  for (const message of sorted) {
    if (message.type === 'user' || message.type === 'synthetic') {
      const text = message.text ?? message.payload?.text ?? ''
      out.push({
        info: { id: message.id, role: 'user', sessionID: sessionId, ...(message.time !== undefined ? { time: message.time } : {}) },
        parts: [{ type: 'text', text, ...(message.type === 'synthetic' ? { synthetic: true } : {}) }],
      })
      continue
    }
    if (message.type !== 'assistant') continue
    const parts: OpenCodePart[] = []
    for (const part of message.content ?? []) {
      if (part.type === 'text' || part.type === 'reasoning') {
        parts.push({ type: part.type, text: String((part as { text?: unknown }).text ?? '') })
      } else if (part.type === 'tool') {
        const tool = part as { id?: string; name?: string; state?: V2ToolState }
        const failed = tool.state?.status === 'error' || tool.state?.status === 'failed'
        parts.push({
          type: 'tool',
          callID: tool.id ?? '',
          tool: tool.name ?? 'tool',
          state: {
            status: failed ? 'error' : (tool.state?.status ?? 'completed'),
            ...(tool.state?.input !== undefined ? { input: tool.state.input } : {}),
            output: textOf(tool.state?.content),
            ...(failed ? { error: errorText(tool.state?.error) } : {}),
          },
        })
      }
    }
    const model = message.model?.providerID !== undefined && message.model.id !== undefined ? { providerID: message.model.providerID, modelID: message.model.id } : undefined
    out.push({
      info: {
        id: message.id,
        role: 'assistant',
        sessionID: sessionId,
        ...(model !== undefined ? { model, providerID: model.providerID, modelID: model.modelID } : {}),
        ...(message.time !== undefined ? { time: message.time } : {}),
      },
      parts,
    })
  }
  return out
}

/** What one event stream has seen so far, to fill in what later v2 events leave out (a tool's name and input). */
export class V2EventMemo {
  readonly toolNames = new Map<string, string>()
  readonly toolInputs = new Map<string, Record<string, unknown>>()
  readonly stepModels = new Map<string, { providerID: string; modelID: string }>()

  remember<K, V>(map: Map<K, V>, key: K, value: V): void {
    map.set(key, value)
    if (map.size > 2_000) map.delete(map.keys().next().value as K)
  }
}

/**
 * One v2 event as the 1.x events the link already handles (none, one or two). Events the link has no use for are
 * dropped. `lightcode.session.model` is ours: v2 says which model a session switched to, which 1.x only showed on the
 * next reply.
 */
export function v2EventToV1(event: { type?: string; data?: Record<string, unknown>; created?: number }, memo: V2EventMemo): OpenCodeEvent[] {
  const data = event.data ?? {}
  const sessionID = typeof data['sessionID'] === 'string' ? data['sessionID'] : undefined
  const messageID = typeof data['assistantMessageID'] === 'string' ? data['assistantMessageID'] : undefined
  switch (event.type) {
    case 'session.created':
    case 'session.renamed': {
      if (sessionID === undefined) return []
      const info: Record<string, unknown> = { id: sessionID }
      if (typeof data['title'] === 'string') info['title'] = data['title']
      if (typeof data['parentID'] === 'string') info['parentID'] = data['parentID']
      return [{ type: event.type === 'session.created' ? 'session.created' : 'session.updated', properties: { info } }]
    }
    case 'session.execution.started':
      return sessionID === undefined ? [] : [{ type: 'session.status', properties: { sessionID, status: { type: 'busy' } } }]
    case 'session.retry.scheduled':
      return sessionID === undefined ? [] : [{ type: 'session.status', properties: { sessionID, status: { type: 'retry' } } }]
    case 'session.execution.failed':
      if (sessionID === undefined) return []
      return [
        // As 1.x says it: what went wrong, then idle.
        ...(data['error'] !== undefined && data['error'] !== null ? [{ type: 'session.error', properties: { sessionID, error: errorText(data['error']) } }] : []),
        { type: 'session.status', properties: { sessionID, status: { type: 'idle' } } },
      ]
    case 'session.execution.succeeded':
    case 'session.execution.interrupted':
      return sessionID === undefined ? [] : [{ type: 'session.status', properties: { sessionID, status: { type: 'idle' } } }]
    case 'session.model.selected': {
      const model = data['model'] as V2Model | undefined
      if (sessionID === undefined || model?.providerID === undefined || model.id === undefined) return []
      return [{ type: 'lightcode.session.model', properties: { sessionID, providerID: model.providerID, modelID: model.id } }]
    }
    case 'session.step.started': {
      const model = data['model'] as V2Model | undefined
      if (messageID !== undefined && model?.providerID !== undefined && model.id !== undefined) memo.remember(memo.stepModels, messageID, { providerID: model.providerID, modelID: model.id })
      return []
    }
    case 'session.text.ended':
    case 'session.reasoning.ended': {
      if (sessionID === undefined || messageID === undefined) return []
      const kind = event.type === 'session.text.ended' ? 'text' : 'reasoning'
      const ordinal = typeof data['ordinal'] === 'number' ? data['ordinal'] : 0
      return [{ type: 'message.part.updated', properties: { part: { id: `${messageID}:${kind}:${String(ordinal)}`, type: kind, messageID, sessionID, text: String(data['text'] ?? '') } } }]
    }
    case 'session.tool.input.started': {
      const id = data['id']
      if (typeof id === 'string' && typeof data['name'] === 'string') memo.remember(memo.toolNames, id, data['name'])
      return []
    }
    case 'session.tool.called': {
      const id = data['id']
      const input = data['input']
      if (typeof id === 'string' && input !== null && typeof input === 'object') memo.remember(memo.toolInputs, id, input as Record<string, unknown>)
      return []
    }
    case 'session.tool.success':
    case 'session.tool.failed': {
      const id = data['id']
      if (sessionID === undefined || messageID === undefined || typeof id !== 'string') return []
      const failed = event.type === 'session.tool.failed'
      const output = textOf(data['content'] as { type?: string; text?: string }[] | undefined)
      return [
        {
          type: 'message.part.updated',
          properties: {
            part: {
              id,
              type: 'tool',
              callID: id,
              tool: memo.toolNames.get(id) ?? 'tool',
              messageID,
              sessionID,
              state: { status: failed ? 'error' : 'completed', input: memo.toolInputs.get(id) ?? {}, output, ...(failed ? { error: errorText(data['error']) || output } : {}) },
            },
          },
        },
      ]
    }
    case 'session.step.ended': {
      if (sessionID === undefined || messageID === undefined) return []
      const tokens = data['tokens'] as { input?: number; output?: number; reasoning?: number; cache?: { read?: number; write?: number } } | undefined
      const model = memo.stepModels.get(messageID)
      return [
        {
          type: 'message.updated',
          properties: {
            info: {
              id: messageID,
              sessionID,
              role: 'assistant',
              ...(model !== undefined ? { providerID: model.providerID, modelID: model.modelID } : {}),
              time: { completed: event.created ?? Date.now() },
              tokens: {
                input: tokens?.input ?? 0,
                output: tokens?.output ?? 0,
                reasoning: tokens?.reasoning ?? 0,
                cache: { read: tokens?.cache?.read ?? 0, write: tokens?.cache?.write ?? 0 },
              },
            },
          },
        },
      ]
    }
    default:
      return []
  }
}
