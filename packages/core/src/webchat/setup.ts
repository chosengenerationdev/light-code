import { promises as fs } from 'node:fs'
import path from 'node:path'

import type { McpServerConfig } from '../mcp/types.js'
import { writeFileAtomically } from '../usage/events.js'
import { withFreshIds } from './fresh.js'

/**
 * Consulting a model through an internal web chat - asked for: the office offers Gemini only in a web chat, "consult
 * with gemini model using chrome mcp tools", and then, firmly: "it shouldnt go outside [the organisation] at any stage ... i dont
 * want agent to go rougue to get gemini from outside office".
 *
 * Method: the user's own Chrome DevTools MCP server, attached to the user's own signed-in Chrome. Once, the page's own
 * request for a chat message is captured (the user sends a unique phrase; the request carrying it is recorded). After
 * that, `ask_web_chat` replays that request from inside the page with the question in place of the phrase - so the
 * browser sends it, with the user's session, to the internal site and nowhere else. Light Code opens no connection.
 *
 * The capture is kept for the Windows user (`<personal>/web-chat.json`), so every chat, codebase and host on the machine
 * shares one. Never a session token: headers that carry one are kept by *name* only and taken from the page at the time
 * of asking.
 */

/** Where the question goes in the captured body. */
export const QUESTION_PLACEHOLDER = '%%LIGHT_CODE_QUESTION%%'

export interface WebChatResponseSpec {
  /** `json`: one JSON document; `sse`: server-sent events of JSON; `text`: the body is the answer. */
  kind: 'json' | 'sse' | 'text'
  /** Where the answer text is inside each JSON document (keys and array indexes). */
  path?: (string | number)[]
  /** SSE only: each event adds to the answer (`delta`), or repeats it so far (`cumulative`). */
  mode?: 'delta' | 'cumulative'
}

/** A conversation id in the captured body, replaced at every question so none lands in the last one's conversation (`fresh.ts`). */
export interface FreshId {
  path: (string | number)[]
  as: 'uuid' | 'null'
}

/**
 * Where a question says which model answers it, when the request has no field `modelPlaces` knows (reported: "i am not
 * able to change the model"). `body`: another field of the JSON body. `url`: a piece of the approved address, which stays
 * on its own site. `page`: nowhere in the request - the page keeps the choice, so it is made in the page's own picker.
 */
export type ModelPlace = { in: 'body'; path: (string | number)[] } | { in: 'url'; text: string } | { in: 'page'; picker?: string | undefined }

export type CapturedModel = Pick<WebChatSetup, 'request' | 'response' | 'method' | 'backendUrl' | 'freshIds'>

export interface WebChatSetup {
  version: 1
  /** The chat page the user opens in Chrome, e.g. https://ai-chat.example.internal/chat. */
  pageUrl: string
  request: {
    /** Path and query on the page's own site - never another site. */
    path: string
    method: string
    /** Plain headers sent as captured (content type, accept, and the like). */
    headers: Record<string, string>
    /** Headers whose value is a credential: taken from the page's own latest request each time, never stored. */
    fromPage: string[]
    /** The captured body with the question's place marked by `QUESTION_PLACEHOLDER`. */
    body: string
    /** How the question is written into the body. */
    encoding: 'json' | 'form' | 'raw'
    /** Whether the page's own request carried cookies - copied, since a cross-site API accepts only its page's way. */
    credentials?: 'include' | 'same-origin' | 'omit' | undefined
  }
  response: WebChatResponseSpec
  /**
   * The MCP server (by its name in Settings → MCP) dedicated to the web chat - asked for: "setup to choose the chrome mcp
   * that needs to be associated with web chat, i dont want existing chrome mcp to be disturbed". Only this one is used and
   * withheld from the assistant; any other Chrome server is left as it was.
   */
  server?: string | undefined
  /**
   * That server as it is started where the web chat was set up. A program with settings of its own (Fire Open Code) starts
   * this one, whatever it has under the name: its own copy could open another Chrome, blank and not signed in.
   */
  chrome?: McpServerConfig | undefined
  /**
   * How a question gets there. `replay` (the default): Light Code sends the captured request itself, from inside the page,
   * to the approved backend on the page's own site. `window`: Light Code types the question into the chat window and
   * sends it, as a person would, and reads the answer from the page's own reply to the approved backend - for a chat whose
   * backend is on another site (reported: "POST <url> on another site than the web chat ... so it is not used"), where
   * Light Code never calls that backend itself.
   */
  method?: 'replay' | 'window' | undefined
  /** The approved backend address, whole (site and path): the only one a reply is taken from. */
  backendUrl?: string | undefined
  /** The model the captured request named, for showing; `modelOverride` replaces it in a JSON body. */
  model?: string
  modelOverride?: string
  /** Other models this web chat has, by the name its request uses: any chat may pick one. */
  models?: string[] | undefined
  /** The request of each model captured, whole: models may differ by more than a name. Every one was approved. */
  captured?: Record<string, CapturedModel> | undefined
  /** Absent: the field `modelPlaces` finds. */
  modelPlace?: ModelPlace | undefined
  /**
   * Use the model selected on the web chat page, whatever it is when a question goes (`pageModel.ts`); `modelOverride` is
   * then the last one seen there. Absent: yes, until a model is chosen here.
   */
  followPage?: boolean | undefined
  /** What the page's picker calls a model, by the name its request uses. */
  labels?: Record<string, string> | undefined
  capturedAt: string
  /** Tokens each of its models takes, as the web chat's own model list says (`models.ts`). */
  sizes?: Record<string, number> | undefined
  /** The context limit in tokens the user set, for every model of it. */
  contextTokens?: number | undefined
  /** The longest message the coding test saw arrive whole, when a long one did not. */
  maxChars?: number | undefined
  /** The longest message each model is sent, by the name a chat picks it by: learned when it refused a longer one (`limit.ts`). */
  limits?: Record<string, number> | undefined
  /** Found to work by the coding test; absent: sent as captured. */
  freshIds?: FreshId[] | undefined
  /** Minutes to wait for an answer before saying it is still coming; `DEFAULT_WAIT_MINUTES` when absent. */
  waitMinutes?: number | undefined
  /** Sites the user allowed the page to upload files to, beside its own and the approved backend's (`attach.ts`). */
  uploadOrigins?: string[] | undefined
  /** Sites it tried to upload to and was stopped, waiting for the user to allow or not. */
  uploadAsked?: string[] | undefined
}

/**
 * How long an answer is waited for. A model that thinks first can take many minutes, and giving up only means the answer
 * has to be fetched afterwards (`read_web_chat`) - it is never asked again.
 */
export const DEFAULT_WAIT_MINUTES = 30

export function waitMsOf(setup: WebChatSetup): number {
  const minutes = setup.waitMinutes
  return Math.min(240, Math.max(1, minutes !== undefined && Number.isFinite(minutes) ? minutes : DEFAULT_WAIT_MINUTES)) * 60_000
}

export function webChatSetupFile(personalDir: string): string {
  return path.join(personalDir, 'web-chat.json')
}

export async function readWebChatSetup(file: string): Promise<WebChatSetup | undefined> {
  try {
    const value = JSON.parse(await fs.readFile(file, 'utf8')) as Partial<WebChatSetup>
    if (value.version !== 1 || typeof value.pageUrl !== 'string' || value.request === undefined || value.response === undefined) return undefined
    return value as WebChatSetup
  } catch {
    return undefined
  }
}

export async function writeWebChatSetup(file: string, setup: WebChatSetup | undefined): Promise<void> {
  if (setup === undefined) {
    await fs.rm(file, { force: true })
    return
  }
  await fs.mkdir(path.dirname(file), { recursive: true })
  await writeFileAtomically(file, JSON.stringify(setup, null, 2))
}

/** Header names whose values are credentials: never stored, read from the page's own latest request instead. */
const CREDENTIAL_HEADER = /^(authorization|proxy-authorization|cookie|x-csrf-token|x-xsrf-token|csrf-token|x-auth-token|x-api-key|api-key|x-access-token|x-id-token)$|token|secret|session|auth/i
/** Header names the browser sets itself, or that would be wrong when replayed. */
const DROPPED_HEADER = /^(content-length|host|origin|referer|connection|accept-encoding|cookie|sec-.*|user-agent)$/i

/** The headers to keep as captured, and the names to take from the page each time. */
export function splitHeaders(headers: Record<string, string>): { plain: Record<string, string>; fromPage: string[] } {
  const plain: Record<string, string> = {}
  const fromPage: string[] = []
  for (const [name, value] of Object.entries(headers)) {
    const lower = name.toLowerCase()
    if (DROPPED_HEADER.test(lower)) continue
    if (CREDENTIAL_HEADER.test(lower)) fromPage.push(lower)
    else plain[lower] = value
  }
  return { plain, fromPage }
}

/** The body as a template: the marker replaced by the placeholder, and how the question must be written into it. */
export function bodyTemplate(body: string, marker: string, contentType: string | undefined): { body: string; encoding: 'json' | 'form' | 'raw' } | undefined {
  if (!body.includes(marker)) return undefined
  const type = (contentType ?? '').toLowerCase()
  let encoding: 'json' | 'form' | 'raw' = 'raw'
  if (type.includes('json')) encoding = 'json'
  else if (type.includes('x-www-form-urlencoded')) encoding = 'form'
  else {
    try {
      JSON.parse(body)
      encoding = 'json'
    } catch {
      // Not JSON: written in as it is.
    }
  }
  return { body: body.split(marker).join(QUESTION_PLACEHOLDER), encoding }
}

const MODEL_KEY = /^(llm|chat|selected)?_?(model|llm|engine|deployment)_?(id|name|slug|key)?$/i

/** Every place a JSON body names its model, nearest the top first; only those naming the same one as the first. */
export function modelPlaces(body: string): { model: string; path: (string | number)[] }[] {
  let value: unknown
  try {
    value = JSON.parse(body)
  } catch {
    return []
  }
  const found: { model: string; path: (string | number)[] }[] = []
  const walk = (node: unknown, at: (string | number)[]): void => {
    if (node === null || typeof node !== 'object' || at.length > 8) return
    for (const [key, entry] of Array.isArray(node) ? node.map((item, index) => [index, item] as const) : Object.entries(node as Record<string, unknown>)) {
      if (typeof key === 'string' && MODEL_KEY.test(key.replace(/([a-z])([A-Z])/g, '$1_$2')) && typeof entry === 'string' && entry.length > 0 && !entry.includes(QUESTION_PLACEHOLDER)) found.push({ model: entry, path: [...at, key] })
      else walk(entry, [...at, key])
    }
  }
  walk(value, [])
  // Of two at one depth, the one called just "model" is the one that decides.
  const plain = (path: (string | number)[]): number => (path.at(-1) === 'model' ? 0 : 1)
  found.sort((a, b) => a.path.length - b.path.length || plain(a.path) - plain(b.path))
  return found.filter((entry) => entry.model === found[0]?.model)
}

/** The model a JSON body names, if any. */
export function modelIn(body: string): string | undefined {
  return modelPlaces(body)[0]?.model
}

/** The body naming `model` instead, wherever it named one - or at `at`, where that is known. */
export function withModel(body: string, model: string, at?: (string | number)[]): string {
  const places = at === undefined ? modelPlaces(body).map((place) => place.path) : [at]
  if (places.length === 0) return body
  const value = JSON.parse(body) as unknown
  for (const place of places) {
    let node: unknown = value
    for (const key of place.slice(0, -1)) node = (node as Record<string | number, unknown> | null | undefined)?.[key]
    if (node === null || typeof node !== 'object') return body
    ;(node as Record<string | number, unknown>)[place.at(-1) as string | number] = model
  }
  return JSON.stringify(value)
}

/** The approved backend address, whole - with the model asked for in it, where the address is what names the model. */
export function backendOf(setup: WebChatSetup): string {
  const address = setup.backendUrl ?? new URL(setup.request.path, new URL(setup.pageUrl).origin).href
  const model = setup.modelOverride?.trim()
  if (setup.modelPlace?.in !== 'url' || model === undefined || model.length === 0) return address
  const url = new URL(address)
  // Only inside the path and query: the site is what was approved.
  const rest = `${url.pathname}${url.search}`.split(setup.modelPlace.text).join(encodeURIComponent(model))
  return `${url.origin}${rest}`
}

/** Whether another model can be asked for at all. */
export function canChooseModel(setup: WebChatSetup): boolean {
  return setup.modelPlace !== undefined || (setup.model !== undefined && setup.request.encoding === 'json')
}

/** Whether the model selected on the web chat page is the one to use. */
export function followsPage(setup: WebChatSetup): boolean {
  return canChooseModel(setup) && (setup.followPage ?? setup.modelOverride === undefined)
}

/** The model has to be chosen on the page before the question is typed. */
export function chosenOnPage(setup: WebChatSetup): boolean {
  return setup.modelPlace?.in === 'page' && setup.modelOverride !== undefined
}

/** Every model this web chat is known to have, the one it uses unless a chat says otherwise first. */
export function webChatModels(setup: WebChatSetup): string[] {
  const all = [setup.modelOverride, setup.model, ...Object.keys(setup.captured ?? {}), ...(setup.models ?? [])]
  return [...new Set(all.flatMap((model) => (model === undefined || model.trim().length === 0 ? [] : [model.trim()])))]
}

/** What the page's picker may show for one of the known models. */
export function pickerNames(setup: WebChatSetup): string[] {
  return [...webChatModels(setup), ...Object.values(setup.labels ?? {})]
}

/** The setup to ask one model with: its own captured request when there is one, else the captured one naming it. */
export function setupFor(setup: WebChatSetup, model?: string): WebChatSetup {
  const wanted = model?.trim() || setup.modelOverride?.trim()
  if (wanted === undefined || wanted.length === 0) return setup
  const own = wanted === setup.model ? {} : setup.captured?.[wanted]
  // A request captured with that very model already asks for it: nothing to choose on the page.
  const { modelPlace, followPage, ...rest } = setup
  return { ...rest, ...(model?.trim() || followPage === undefined ? {} : { followPage }), ...(modelPlace !== undefined && (own === undefined || modelPlace.in !== 'page') ? { modelPlace } : {}), ...own, modelOverride: wanted }
}

/** A new capture of the same web chat: the models known before stay, each with the request it was captured with. */
export function keepModels(next: WebChatSetup, before: WebChatSetup | undefined): WebChatSetup {
  if (before === undefined || new URL(before.pageUrl).origin !== new URL(next.pageUrl).origin) return next
  const { request, response, method, backendUrl, freshIds } = before
  const captured = { ...(before.captured ?? {}), ...(before.model !== undefined ? { [before.model]: { request, response, method, backendUrl, freshIds } } : {}) }
  if (next.model !== undefined) delete captured[next.model]
  const models = webChatModels(before).filter((model) => model !== next.model && captured[model] === undefined)
  return { ...next, ...(before.followPage !== undefined ? { followPage: before.followPage } : {}), ...(before.labels !== undefined ? { labels: before.labels } : {}), ...(before.contextTokens !== undefined ? { contextTokens: before.contextTokens } : {}), ...(before.sizes !== undefined ? { sizes: before.sizes } : {}), ...(before.modelPlace?.in === 'page' && next.model === undefined ? { modelPlace: before.modelPlace } : {}), ...(Object.keys(captured).length > 0 ? { captured } : {}), ...(models.length > 0 ? { models } : {}) }
}

/** The body for one question: the question written in the way the body expects, and the model replaced if asked. */
export function fillBody(setup: WebChatSetup, question: string): string {
  const written =
    setup.request.encoding === 'json' ? JSON.stringify(question).slice(1, -1) : setup.request.encoding === 'form' ? encodeURIComponent(question) : question
  const template = setup.request.encoding === 'json' ? withFreshIds(setup.request.body, setup.freshIds) : setup.request.body
  let body = template.split(QUESTION_PLACEHOLDER).join(written)
  const override = setup.modelOverride?.trim()
  if (override !== undefined && override.length > 0 && setup.request.encoding === 'json' && (setup.modelPlace === undefined || setup.modelPlace.in === 'body')) {
    body = withModel(body, override, setup.modelPlace?.path)
  }
  return body
}
