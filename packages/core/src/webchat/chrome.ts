import type { RawToolResult } from '../mcp/client.js'
import { readAnswer } from './answer.js'
import { askScript, pageTextScript, readJobScript, readRepliesScript, scriptResult, typeTextScript, watchScript } from './inpage.js'
import { waitMsOf, type WebChatSetup } from './setup.js'

/**
 * Chrome, through the user's own Chrome DevTools MCP server - called by Light Code itself, never by the agent (the
 * bridge withholds this server's tools from the agent, rule 6 in guard.ts).
 *
 * Written against chrome-devtools-mcp 1.13.0's tool reference and source, and working with older releases too:
 * - `list_pages` (and `new_page`, `select_page`) answer with a "## Pages" list, one line per tab:
 *   `3: Title (https://url) [selected]`, or `3: https://url` when the tab has no title. The number is the tab's id.
 * - `evaluate_script` takes `function` (a function declaration as text) and, from 1.x, a required `pageId` - reported:
 *   "Invalid arguments for tool evaluate_script: pageId: expected number, received undefined". Older releases had no
 *   `pageId` and ran on the selected tab; parameter names are therefore read from each tool's own schema.
 */
export interface ChromeAccess {
  server: string
  call(tool: string, args: Record<string, unknown>): Promise<RawToolResult>
  /** The tool's input schema, as the server declared it. */
  schema(tool: string): Record<string, unknown> | undefined
}

/** A Chrome DevTools MCP server among the connected ones: the first that offers both tools this needs. */
export function isChromeDevToolsServer(toolNames: readonly string[]): boolean {
  return toolNames.includes('evaluate_script') && (toolNames.includes('list_pages') || toolNames.includes('new_page'))
}

function propertyNames(schema: Record<string, unknown> | undefined): string[] {
  const properties = schema?.['properties']
  return properties !== null && typeof properties === 'object' ? Object.keys(properties as object) : []
}

export interface ChromePage {
  id: number
  url: string
  selected: boolean
}

/**
 * The tabs in a "## Pages" list. The address is the last `(…)` holding a URL when the tab has a title (titles can
 * hold brackets of their own), else the first word after the id.
 */
export function pagesIn(text: string): ChromePage[] {
  const pages: ChromePage[] = []
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(\d+)\s*:\s*(.+?)\s*$/.exec(line)
    if (match === null) continue
    const rest = match[2] ?? ''
    const inBrackets = [...rest.matchAll(/\((https?:\/\/[^\s)]+)\)/g)].at(-1)?.[1]
    const url = inBrackets ?? /^(https?:\/\/\S+)/.exec(rest)?.[1]
    if (url === undefined) continue
    pages.push({ id: Number(match[1]), url, selected: /\[selected\]/i.test(rest) })
  }
  return pages
}

function sameOrigin(url: string, origin: string): boolean {
  try {
    return new URL(url).origin === origin
  } catch {
    return false
  }
}

/**
 * Chrome's own error, with what to do when the cause is one Light Code can name. Reported from Fire Code: "The browser is
 * already running for ...chrome-profile. Use --isolated" - a server without --autoConnect starts a Chrome of its own on
 * one fixed profile, so a second copy of the server (VS Code's and Fire Code's at once) cannot. --isolated would start a
 * Chrome that is not signed in to the web chat, so it is not the advice.
 */
export function explainChromeError(text: string): string {
  const clipped = text.slice(0, 300)
  if (/already running for/i.test(text)) {
    return (
      `${clipped}\n\nAnother copy of the Chrome DevTools MCP server (in VS Code, Fire Code or another chat) has already started its own Chrome ` +
      'with that profile, and only one can. In Settings → Agents → Web chat, set "Which Chrome" to "Your own Chrome" (and switch remote ' +
      'debugging on once in your Chrome at chrome://inspect/#remote-debugging): every copy then uses your own Chrome, where you are ' +
      'signed in to the web chat. Or close the other one.'
    )
  }
  /*
   * --autoConnect with remote debugging not switched on in the person's Chrome (reported: "could not find
   * DevToolsActivePort"). It worked before only because the flag had been ignored and a Chrome of its own was started.
   */
  if (/DevToolsActivePort|Could not connect to Chrome/i.test(text)) {
    return (
      `${clipped}\n\nThe server is set to use your own Chrome, and your Chrome is not accepting it. Either: open ` +
      'chrome://inspect/#remote-debugging in your Chrome and switch remote debugging on (Chrome 144 or newer; your organisation ' +
      'may block it), then try again - or, in Settings → Agents → Web chat, set "Which Chrome" to "A Chrome it starts": the ' +
      'server opens a Chrome of its own (sign in to the web chat there once; it remembers) - only one app at a time can use that one.'
    )
  }
  return clipped
}

/**
 * The web chat's tab, made the one scripts run on: an open tab on the same site (the selected one first), else a new
 * tab at the page address. Never any other site. Returns its id for `evaluate_script` - undefined from an older server
 * that has no ids and runs on the selected tab.
 */
export async function selectWebChatPage(chrome: ChromeAccess, pageUrl: string): Promise<number | undefined> {
  const origin = new URL(pageUrl).origin
  const listed = await chrome.call('list_pages', {})
  if (listed.isError && /already running for/i.test(listed.text)) throw new Error(`Chrome could not start: ${explainChromeError(listed.text)}`)
  const existing = listed.isError ? [] : pagesIn(listed.text).filter((page) => sameOrigin(page.url, origin))
  const chosen = existing.find((page) => page.selected) ?? existing[0]
  if (chosen !== undefined) {
    if (!chosen.selected && chrome.schema('select_page') !== undefined) {
      const names = propertyNames(chrome.schema('select_page'))
      const key = names.includes('pageId') ? 'pageId' : (names.find((name) => /idx|index|id/i.test(name)) ?? 'pageId')
      const selected = await chrome.call('select_page', { [key]: chosen.id })
      if (selected.isError) throw new Error(`Chrome could not select the web chat tab: ${explainChromeError(selected.text)}`)
    }
    return chosen.id
  }
  const opened = await chrome.call('new_page', { url: pageUrl })
  if (opened.isError) throw new Error(`Chrome could not open ${pageUrl}: ${explainChromeError(opened.text)}`)
  const now = pagesIn(opened.text).filter((page) => sameOrigin(page.url, origin))
  const fresh = now.find((page) => page.selected) ?? now.at(-1)
  if (fresh !== undefined) return fresh.id
  // A server that does not list pages after opening one: ask again.
  const again = await chrome.call('list_pages', {})
  const found = again.isError ? [] : pagesIn(again.text).filter((page) => sameOrigin(page.url, origin))
  return (found.find((page) => page.selected) ?? found.at(-1))?.id
}

/** Runs one script (`inpage.ts`) on the web chat's tab and returns what it returned. */
export async function runScript(chrome: ChromeAccess, source: string, pageId: number | undefined): Promise<Record<string, unknown>> {
  const names = propertyNames(chrome.schema('evaluate_script'))
  const key = names.includes('function') ? 'function' : names.includes('expression') ? 'expression' : (names[0] ?? 'function')
  const args: Record<string, unknown> = { [key]: source }
  if (names.includes('pageId')) {
    if (pageId === undefined) throw new Error('Chrome needs the web chat tab\'s id, and none was found in its list of tabs.')
    args['pageId'] = pageId
  }
  // These scripts only read and send; waiting for the page to settle first only slows them down.
  if (names.includes('waitForStableDom')) args['waitForStableDom'] = false
  const result = await chrome.call('evaluate_script', args)
  if (result.isError) throw new Error(`Chrome could not run the script: ${explainChromeError(result.text)}`)
  const value = result.structured ?? scriptResult(result.text)
  if (value === null || typeof value !== 'object') throw new Error(`Chrome returned something unexpected: ${result.text.slice(0, 300)}`)
  return value as Record<string, unknown>
}

/** Where a consultation is, reported about once a second: the answer so far, once there is any. */
export interface WebChatProgress {
  phase: 'thinking' | 'answering'
  /** The answer so far - all of it each time, so a missed report loses nothing. */
  text?: string
  elapsedMs: number
}

export interface WebChatAskOptions {
  /** How long to wait for the answer; the setup's own limit when absent. */
  waitMs?: number
  signal?: AbortSignal
  sleep?: (ms: number) => Promise<void>
  onReply?: (text: string) => void
  onProgress?: (progress: WebChatProgress) => void
  /** The id the page keeps the direct request under, so the answer can be read later (`readWebChatAnswer`). */
  jobId?: string
}

/**
 * The question went, and the answer had not finished within the wait (or the wait was stopped). Not a failure: the page
 * carries on, and the answer is read later without asking again.
 */
export class WebChatStillAnswering extends Error {
  constructor(waitedMs: number, readonly partial: string | undefined) {
    super(`The web chat is still working on its answer after ${spell(waitedMs)}.`)
    this.name = 'WebChatStillAnswering'
  }
}

/** The direct request never got the question to the model, so putting it through the chat window cannot ask twice. */
export class WebChatNotDelivered extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'WebChatNotDelivered'
  }
}

function spell(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000))
  return seconds < 90 ? `${String(seconds)} seconds` : `${String(Math.round(seconds / 60))} minutes`
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Chrome can miss a look - the tab busy, the server restarting. Only this many in a row end the wait. */
const MISSED_LOOKS = 15

/**
 * A refusal this soon is the request being turned away; later, the model may already have been working on it, and
 * asking again would be a second question (reported: a slow answer was asked for twice).
 */
const REFUSED_WITHIN_MS = 15_000

const CHANGED_SHAPE =
  'The answer was not where the capture found it - the web chat may have changed how it replies. Capture again in Settings → Agents → Web chat.'

/** The answer in a reply that is still arriving, when there is any yet. */
function answerSoFar(raw: string, setup: WebChatSetup): string | undefined {
  if (setup.response.kind === 'json') return undefined
  const answer = readAnswer(raw, setup.response)
  return answer !== undefined && answer.trim().length > 0 ? answer : undefined
}

function refusal(status: number, text: string, afterMs: number): Error | undefined {
  if (status === 401 || status === 403) return new Error(`The web chat answered HTTP ${String(status)}: sign in to it again in Chrome, then ask again.`)
  if (status < 400) return undefined
  const message = `The web chat answered HTTP ${String(status)}: ${text.slice(0, 300)}`
  return afterMs <= REFUSED_WITHIN_MS ? new WebChatNotDelivered(message) : new Error(message)
}

/** Follows a request started in the page until its answer is whole. Undefined: the page no longer knows it. */
async function followJob(chrome: ChromeAccess, setup: WebChatSetup, pageId: number | undefined, jobId: string, waitMs: number, options: WebChatAskOptions): Promise<string | undefined> {
  const sleep = options.sleep ?? pause
  const origin = new URL(setup.pageUrl).origin
  const started = Date.now()
  let raw = ''
  let missed = 0
  for (;;) {
    let read: Record<string, unknown>
    try {
      read = await runScript(chrome, readJobScript(origin, jobId, raw.length), pageId)
      if (read['ok'] !== true) throw new Error(String(read['error'] ?? 'The web chat page could not be read.'))
      missed = 0
    } catch (error) {
      missed += 1
      if (missed >= MISSED_LOOKS) throw error
      if (options.signal?.aborted === true) throw new WebChatStillAnswering(Date.now() - started, answerSoFar(raw, setup))
      await sleep(1000)
      continue
    }
    if (read['known'] !== true) return undefined
    raw += String(read['text'] ?? '')
    if (read['error'] !== undefined) {
      const message = String(read['error'])
      // Turned away before anything came back, and quickly: it never reached the model.
      const delivered = read['status'] !== undefined || Number(read['failedAfterMs'] ?? 0) > REFUSED_WITHIN_MS
      throw delivered ? new Error(message) : new WebChatNotDelivered(message)
    }
    if (read['done'] === true && raw.length >= Number(read['length'] ?? 0)) {
      const refused = refusal(Number(read['status']), raw, Number(read['headersAfterMs'] ?? 0))
      if (refused !== undefined) throw refused
      options.onReply?.(raw)
      const answer = readAnswer(raw, setup.response)
      if (answer === undefined || answer.trim().length === 0) throw new Error(CHANGED_SHAPE)
      return answer
    }
    // More of it is already there: fetched at once, not a second later.
    if (raw.length < Number(read['length'] ?? 0)) continue
    const elapsed = Date.now() - started
    const soFar = Number(read['status'] ?? 0) < 400 ? answerSoFar(raw, setup) : undefined
    options.onProgress?.({ phase: soFar === undefined ? 'thinking' : 'answering', ...(soFar !== undefined ? { text: soFar } : {}), elapsedMs: elapsed })
    if (elapsed >= waitMs || options.signal?.aborted === true) throw new WebChatStillAnswering(elapsed, soFar)
    await sleep(1000)
  }
}

/** One consultation, start to finish. Throws with a sentence saying what to do when it cannot be answered. */
export async function askWebChat(chrome: ChromeAccess, setup: WebChatSetup, question: string, options: WebChatAskOptions = {}): Promise<string> {
  const origin = new URL(setup.pageUrl).origin
  const jobId = options.jobId ?? `q${String(Date.now())}-${Math.random().toString(36).slice(2, 10)}`
  const pageId = await selectWebChatPage(chrome, setup.pageUrl)
  // Watching the page's own requests is what lets a credential header be taken from it rather than stored.
  // Watching the approved backend too, so the page's sign-in header is kept from its requests there (another site or not).
  const watched = await runScript(chrome, watchScript(origin, undefined, setup.backendUrl ?? new URL(setup.request.path, origin).href), pageId)
  if (watched['ok'] !== true) throw new WebChatNotDelivered(String(watched['error'] ?? 'The web chat page could not be prepared.'))
  const sent = await runScript(chrome, askScript(setup, question, jobId), pageId)
  if (Array.isArray(sent['needsActivity'])) {
    throw new WebChatNotDelivered(
      `The web chat signs its requests with ${(sent['needsActivity'] as string[]).join(', ')}, which Light Code takes from the page and never stores. Send any message in the web chat tab once (or reload it), then ask again.`,
    )
  }
  if (sent['ok'] !== true) throw new WebChatNotDelivered(String(sent['error'] ?? 'The request could not be made.'))
  const answer = await followJob(chrome, setup, pageId, jobId, options.waitMs ?? waitMsOf(setup), options)
  if (answer === undefined) throw new Error('The web chat tab was reloaded or closed before the answer finished. If the answer shows on the page, read it with read_web_chat.')
  return answer
}

/** Text that is a page saying it is working, not an answer: "Thinking…", "Analysing your request". */
function looksLikeWaiting(text: string): boolean {
  return text.length < 200 && /^\W*(thinking|reasoning|generating|working|analy[sz]ing|searching|loading|processing|please wait|just a (moment|sec))/i.test(text)
}

/**
 * The chat window method (`setup.method === 'window'`): the question is typed into the chat window and sent, as a person
 * would, and the answer is read from the page's own reply to the approved backend (found by the watcher, `inpage.ts`).
 * Light Code makes no request itself. When the page makes none the watcher can see (a WebSocket chat), or its reply is
 * not the answer, the answer is read off the screen instead: the text the page shows afterwards that it did not show
 * before, once it stops changing and the page no longer says it is working.
 */
export async function askThroughWindow(
  chrome: ChromeAccess,
  setup: WebChatSetup,
  question: string,
  options: WebChatAskOptions & { quietMs?: number } = {},
): Promise<{ answer: string; from: 'reply' | 'screen' }> {
  const sleep = options.sleep ?? pause
  const waitMs = options.waitMs ?? waitMsOf(setup)
  const quietMs = options.quietMs ?? 8000
  const origin = new URL(setup.pageUrl).origin
  const backend = setup.backendUrl ?? new URL(setup.request.path, origin).href
  const pageId = await selectWebChatPage(chrome, setup.pageUrl)
  const first = await runScript(chrome, pageTextScript(origin), pageId)
  const before = String(first['text'] ?? '')
  // A page that always shows a Stop button (or something busy) says nothing by it.
  const alwaysBusy = first['busy'] === true
  const watched = await runScript(chrome, watchScript(origin, undefined, backend), pageId)
  if (watched['ok'] !== true) throw new Error(String(watched['error'] ?? 'The web chat page could not be prepared.'))
  const typed = await runScript(chrome, typeTextScript(origin, question), pageId)
  if (typed['ok'] !== true) throw new Error(String(typed['error'] ?? 'The question could not be typed into the web chat.'))

  const started = Date.now()
  let lastText = ''
  let stableSince = Date.now()
  let missed = 0
  let unreadable = false
  for (;;) {
    await sleep(1000)
    const elapsed = Date.now() - started
    let soFar: string | undefined
    try {
      const read = await runScript(chrome, readRepliesScript(origin), pageId)
      const replies = Array.isArray(read['replies']) ? (read['replies'] as { status?: number; response?: string }[]) : []
      const reply = replies.at(-1)
      if (reply !== undefined && !unreadable) {
        const refused = refusal(Number(reply.status ?? 0), String(reply.response ?? ''), elapsed)
        if (refused !== undefined) throw new Refused(refused.message)
        options.onReply?.(String(reply.response ?? ''))
        const answer = readAnswer(String(reply.response ?? ''), setup.response)
        if (answer !== undefined && answer.trim().length > 0) return { answer, from: 'reply' }
        // Accepted, with the answer coming some other way (a job the page then follows): the screen will show it.
        unreadable = true
        lastText = ''
      }
      const waitingForReply = Number(read['pending'] ?? 0) > 0
      if (waitingForReply) soFar = answerSoFar(String(read['partial'] ?? ''), setup)
      else if (elapsed > 5000 || unreadable) {
        const page = await runScript(chrome, pageTextScript(origin), pageId)
        const now = String(page['text'] ?? '')
        const added = newText(before, now, question)
        const working = (page['busy'] === true && !alwaysBusy) || added.length === 0 || looksLikeWaiting(added)
        if (!working) soFar = added
        if (now !== lastText || working) {
          lastText = now
          stableSince = Date.now()
        } else if (Date.now() - stableSince >= quietMs) return { answer: added, from: 'screen' }
      }
      missed = 0
    } catch (error) {
      if (error instanceof Refused) throw new Error(error.message, { cause: error })
      missed += 1
      if (missed >= MISSED_LOOKS) throw error
    }
    options.onProgress?.({ phase: soFar === undefined ? 'thinking' : 'answering', ...(soFar !== undefined ? { text: soFar } : {}), elapsedMs: elapsed })
    if (elapsed >= waitMs || options.signal?.aborted === true) throw new WebChatStillAnswering(elapsed, soFar)
  }
}

/** The web chat's own refusal, told apart from Chrome missing a look. */
class Refused extends Error {}

/**
 * The answer to a question already asked, read without sending anything - for when the wait ran out, or the user says
 * the web chat has answered. In order: the request Light Code started (`jobId`), the page's own latest reply from the
 * approved backend, then what the page shows after the question. Waits up to `waitMs` when it is still being written.
 */
export async function readWebChatAnswer(
  chrome: ChromeAccess,
  setup: WebChatSetup,
  asked: { question?: string; jobId?: string },
  options: WebChatAskOptions = {},
): Promise<{ answer: string; from: 'reply' | 'screen'; unfinished?: boolean }> {
  const sleep = options.sleep ?? pause
  const waitMs = options.waitMs ?? 60_000
  const origin = new URL(setup.pageUrl).origin
  const pageId = await selectWebChatPage(chrome, setup.pageUrl)
  if (asked.jobId !== undefined) {
    try {
      const answer = await followJob(chrome, setup, pageId, asked.jobId, waitMs, options)
      if (answer !== undefined) return { answer, from: 'reply' }
    } catch (error) {
      if (error instanceof WebChatStillAnswering) throw error
      // It failed or changed shape: what the page itself shows may still have it.
    }
  }
  const started = Date.now()
  let lastText: string | undefined
  for (;;) {
    const read = await runScript(chrome, readRepliesScript(origin), pageId)
    const reply = (Array.isArray(read['replies']) ? (read['replies'] as { status?: number; response?: string }[]) : []).at(-1)
    const elapsed = Date.now() - started
    const pending = Number(read['pending'] ?? 0) > 0
    if (!pending && reply !== undefined && Number(reply.status ?? 0) < 400) {
      const answer = readAnswer(String(reply.response ?? ''), setup.response)
      if (answer !== undefined && answer.trim().length > 0) return { answer, from: 'reply' }
    }
    const page = await runScript(chrome, pageTextScript(origin), pageId)
    const shown = String(page['text'] ?? '')
    const text = afterQuestion(shown, asked.question)
    const working = pending || page['busy'] === true || looksLikeWaiting(text)
    // Settled once it reads the same twice running; when the wait is over, what is there is given and said to be unfinished.
    if (!working && text.length > 0 && shown === lastText) return { answer: text, from: 'screen' }
    lastText = shown
    if (elapsed >= waitMs || options.signal?.aborted === true) {
      if (text.length === 0 || looksLikeWaiting(text)) throw new WebChatStillAnswering(elapsed, undefined)
      return { answer: text, from: 'screen', unfinished: true }
    }
    options.onProgress?.({ phase: text.length > 0 && !looksLikeWaiting(text) ? 'answering' : 'thinking', ...(text.length > 0 && !looksLikeWaiting(text) ? { text } : {}), elapsedMs: elapsed })
    await sleep(1000)
  }
}

/** What the page shows after the question's last appearance; without one, the end of the page. */
export function afterQuestion(shown: string, question: string | undefined): string {
  const asked = (question ?? '').trim()
  const whole = asked.length > 0 ? shown.lastIndexOf(asked) : -1
  if (whole >= 0) return shown.slice(whole + asked.length).trim()
  // The page laid the question out differently (blank lines, code blocks): from its first line to its last.
  const lines = asked.split('\n').map((line) => line.trim()).filter((line) => line.length >= 8)
  const first = lines[0]
  const last = lines.at(-1)
  const start = first === undefined ? -1 : shown.lastIndexOf(first)
  if (first !== undefined && last !== undefined && start >= 0) {
    const end = shown.indexOf(last, start)
    return shown.slice(end >= 0 ? end + last.length : start + first.length).trim()
  }
  return shown.slice(-20_000).trim()
}

/** What a page shows now that it did not before, after the question itself. */
export function newText(before: string, after: string, question: string): string {
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1
  let added = after.slice(start)
  const q = question.trim()
  // The first time the question appears is the user's own message; an answer may repeat it, so never the last.
  const at = q.length > 0 ? added.indexOf(q) : -1
  if (at >= 0) added = added.slice(at + q.length)
  return added.trim()
}
