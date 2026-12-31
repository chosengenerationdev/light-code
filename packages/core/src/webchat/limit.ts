import { isContextOverflow } from '../context/compact.js'
import type { WebChatAnswers } from './answers.js'
import { conversationIds } from './fresh.js'
import type { FreshId, WebChatSetup } from './setup.js'

/**
 * The web chat's own length limit (asked for: "web chat will have context limit too, when it hits it, we should start a
 * new session with it along with automatic handoff").
 *
 * Two different things fill up. Its **conversation**, when every question lands in one: a new one is started and the same
 * question asked there (`newSessionWays`) - it was turned away, so nothing is asked twice. Or **our message**, when the
 * web chat drives a chat and a step holds more than the model takes: that is a `WebChatFull`, worded so the agent loop
 * knows it for a full context, which hands off to a new chat here.
 */

/** Allowances, not lengths: "you have reached your message limit, try again tomorrow" is not a full conversation. */
const ALLOWANCE = /\b(per|every|each) (second|minute|hour|day|week|month)\b|\b(daily|hourly|weekly|monthly)\b|\btry again (in|at|after|later|tomorrow)\b|\bresets?\b|rate.?limit|\bquota\b|too many requests|HTTP 429|\bupgrade\b/i

const PLACE = '(?:conversation|chat|thread|session|context|prompt|message|input|request|question)'
const TOO_LONG = new RegExp(`\\b${PLACE}\\b[^.\\n]{0,40}\\b(?:is|was|are|has become|got)\\s+(?:now\\s+|getting\\s+)?(?:too (?:long|large|big)|full)\\b`, 'i')
const AT_LIMIT = new RegExp(`\\b${PLACE}\\b[^.\\n]{0,60}\\b(?:reached|exceed(?:s|ed)?|hit|over)\\b[^.\\n]{0,60}\\b(?:maximum|limit|length|size)\\b`, 'i')
const LIMIT_OF = new RegExp(`\\b(?:reached|exceed(?:s|ed)?|hit|over)\\b[^.\\n]{0,40}\\b(?:maximum|limit|length|size)\\b[^.\\n]{0,40}\\b(?:${PLACE}|tokens?|characters?)\\b`, 'i')
const START_NEW = /\b(?:start|open|begin|create)\b[^.\n]{0,20}\b(?:new|fresh|another) (?:chat|conversation|thread|session)\b/i

/** Whether an error of the web chat's says the conversation or the message is too long. */
export function limitInError(text: string): boolean {
  // Refused before anything was asked (a file, a rule), or an allowance: neither is about length.
  if (/nothing was sent/i.test(text) || ALLOWANCE.test(text)) return false
  return isContextOverflow(text) || TOO_LONG.test(text) || AT_LIMIT.test(text) || LIMIT_OF.test(text) || START_NEW.test(text) || /HTTP 413\b|too_long|length_exceeded/i.test(text)
}

/**
 * Whether an answer is really the web chat saying so, as many do in place of an error. Strict, since a model may well
 * write about lengths: short, and either sending the person to a new chat or speaking of this conversation's limit.
 */
export function limitInAnswer(text: string): boolean {
  const said = text.trim()
  if (said.length === 0 || said.length > 400 || said.includes('<tool_call') || said.includes('```') || ALLOWANCE.test(said)) return false
  const long = TOO_LONG.test(said) || AT_LIMIT.test(said) || LIMIT_OF.test(said)
  if (long && START_NEW.test(said)) return true
  return /^\W*(?:error\W+)?(?:sorry\W+)?(?:this|the|your|you(?:'ve| have)|maximum|context)\b/i.test(said) && (/\b(?:conversation|chat|thread|context|prompt|tokens?)\b/i.test(said) || /\b(?:shorten|shorter|characters)\b/i.test(said)) && (long || /\bmaximum (?:context|conversation|chat|message|prompt) (?:length|size|window)\b/i.test(said))
}

const FULL = "The web chat's context limit was reached"

/** Too long even for a conversation of its own. The agent loop reads the wording as a full context (`isContextOverflow`). */
export class WebChatFull extends Error {
  constructor(said: string) {
    const words = said.replace(/\s+/g, ' ').trim()
    super(words.startsWith(FULL) ? words : `${FULL}. It said: ${words.length > 300 ? `${words.slice(0, 300)}…` : words}`)
    this.name = 'WebChatFull'
  }
}

export interface AskingWay {
  /** Typed into the chat window rather than sent directly. */
  window: boolean
  /** The page opened afresh first, where a new conversation starts. */
  fresh: boolean
  /** Conversation ids to renew in the direct request, instead of the setup's. */
  freshIds?: FreshId[]
}

/** Whether the direct request says which conversation it belongs to, so that every question would land in that one. */
export function namesConversation(setup: WebChatSetup): boolean {
  return setup.request.encoding === 'json' && conversationIds(setup.request.body).length > 0
}

/**
 * How to ask the same question in a new conversation, once the one it went to was full - the cheapest first. None when
 * it already had one of its own: then the question itself is too long.
 */
export function newSessionWays(setup: WebChatSetup, was: AskingWay): AskingWay[] {
  if (was.freshIds !== undefined) return []
  if (was.window) return was.fresh ? [] : [{ window: true, fresh: true }]
  if (setup.freshIds !== undefined && setup.freshIds.length > 0) return []
  const paths = setup.request.encoding === 'json' ? conversationIds(setup.request.body) : []
  const renewed = paths.length === 0 ? [] : (['uuid', 'null'] as const).map((as) => ({ window: false, fresh: false, freshIds: paths.map((path) => ({ path, as })) }))
  return [...renewed, { window: true, fresh: true }]
}

/** The setup with `ids` renewed at every question from now on, for the request `model` is asked with. */
export function withSavedFreshIds(setup: WebChatSetup, model: string | undefined, ids: FreshId[]): WebChatSetup {
  const wanted = model?.trim() || setup.modelOverride?.trim()
  const own = wanted === undefined || wanted === setup.model ? undefined : setup.captured?.[wanted]
  return own === undefined || wanted === undefined ? { ...setup, freshIds: ids } : { ...setup, captured: { ...setup.captured, [wanted]: { ...own, freshIds: ids } } }
}

/** Never learned to be less: one odd refusal must not leave a chat with no room at all. */
const LEAST_CHARS = 30_000

/** The setup knowing that a message of `chars` was too long for `model`, so the next chat hands off before it gets there. */
export function withLearnedLimit(setup: WebChatSetup, model: string, chars: number): WebChatSetup | undefined {
  if (chars < LEAST_CHARS) return undefined
  const limit = Math.max(LEAST_CHARS, Math.floor(chars * 0.85))
  const before = setup.limits?.[model]
  return before !== undefined && before <= limit ? undefined : { ...setup, limits: { ...setup.limits, [model]: limit } }
}

const MAX_CARRIED = 12_000
const clip = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most)}\n[… shortened]` : text)

/** What this chat asked the web chat before and was told, for a conversation that starts again; undefined when nothing. */
export function earlierExchanges(answers: WebChatAnswers | undefined): string | undefined {
  const kept: string[] = []
  let total = 0
  for (let back = 1; back <= (answers?.count ?? 0); back += 1) {
    const exchange = answers?.recent(back)
    if (exchange === undefined) break
    const part = `Asked:\n${clip(exchange.question.trim(), 1500)}\n\nAnswered:\n${clip(exchange.text.trim(), 3000)}`
    if (total + part.length > MAX_CARRIED) break
    kept.unshift(part)
    total += part.length
  }
  return kept.length === 0 ? undefined : `This continues an earlier conversation, which became too long. What was asked and answered there:\n\n${kept.join('\n\n')}\n\nThe question now:`
}
