import { pagesIn, propertyNames, runScript, type ChromeAccess } from './chrome.js'
import { reopenScript, pageReadyScript } from './inpage.js'
import { pickerNowScript, rememberPickScript } from './pageModel.js'
import { backendOf, modelIn, pickerNames, type ModelPlace, type WebChatSetup } from './setup.js'
import { inTab } from './tabs.js'

/**
 * Which models a web chat has and how one is asked for - reported: "it is not listing available models, and I am not able
 * to change the model". Found from what the page already loaded for its own picker (Chrome's record of its requests, so
 * nothing more is asked of the site) and from the picker itself, opened and closed again.
 */

export interface ListedModel {
  /** The text fields that may be the name a request uses, by field. */
  fields: Record<string, string>
  tokens?: number
}

export interface ModelList {
  /** Where the page loaded it from. */
  from: string
  models: ListedModel[]
}

export interface PagePicker {
  /** The words on the control: the model chosen now, usually. */
  label: string
  options: string[]
}

export interface PageRequest {
  id: number
  method: string
  url: string
  status: string
}

export interface WebChatStudy {
  lists: ModelList[]
  pickers: PagePicker[]
  requests: PageRequest[]
  /** What could not be looked at, in words. */
  problems: string[]
}

const MODEL_WORDS = /\b(gemini|gemma|gpt|chatgpt|claude|sonnet|opus|haiku|llama|mistral|mixtral|qwen|deepseek|kimi|glm|grok|nova|phi|command-r|o[1345](?:-\w+)?|copilot|granite|jamba)\b|gpt-?\d/i
const NAME_FIELDS = ['id', 'model', 'modelId', 'model_id', 'modelName', 'model_name', 'name', 'slug', 'key', 'value', 'deployment', 'deploymentName', 'deployment_name', 'displayName', 'display_name', 'label', 'title'] as const
/** What a picker shows for a model, where that is not the name its request uses. */
const TITLE_FIELDS = ['displayName', 'display_name', 'label', 'title', 'name'] as const
const SIZE_FIELDS = ['max_model_len', 'context_length', 'contextLength', 'context_window', 'contextWindow', 'max_context_length', 'maxContextLength', 'maxContextTokens', 'max_context_tokens', 'inputTokenLimit', 'input_token_limit', 'max_input_tokens', 'maxInputTokens'] as const

function listed(entry: unknown): ListedModel | undefined {
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return undefined
  const record = entry as Record<string, unknown>
  const fields: Record<string, string> = {}
  for (const field of NAME_FIELDS) {
    const value = record[field]
    if (typeof value === 'string' && value.trim().length > 0 && value.length <= 200) fields[field] = value
  }
  if (Object.keys(fields).length === 0) return undefined
  const tokens = SIZE_FIELDS.map((field) => record[field]).find((value) => typeof value === 'number' && Number.isInteger(value) && value >= 1_024) as number | undefined
  return { fields, ...(tokens !== undefined ? { tokens } : {}) }
}

/** The lists of models in one JSON reply. `named`: its address speaks of models, so plain names are believed too. */
export function modelListsIn(body: string, named: boolean): ListedModel[][] {
  let value: unknown
  try {
    value = JSON.parse(body)
  } catch {
    // Cut short by Chrome's record (10,000 characters): the whole objects before the cut.
    const whole = [...body.matchAll(/\{[^{}]{1,3000}\}/g)].flatMap((match) => {
      try {
        return [JSON.parse(match[0]) as unknown]
      } catch {
        return []
      }
    })
    value = whole
  }
  const lists: ListedModel[][] = []
  const consider = (models: ListedModel[], under: string): void => {
    if (models.length === 0 || models.length > 500) return
    const known = models.filter((model) => Object.values(model.fields).some((text) => MODEL_WORDS.test(text))).length
    if (known * 2 >= models.length || ((named || /model|llm|engine|deployment/i.test(under)) && (known > 0 || /model|llm|engine|deployment/i.test(under)))) lists.push(models)
  }
  const walk = (node: unknown, under: string, depth: number): void => {
    if (node === null || typeof node !== 'object' || depth > 7) return
    if (Array.isArray(node)) {
      const strings = node.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0 && entry.length <= 200)
      if (strings.length === node.length) consider(strings.map((text) => ({ fields: { value: text } })), under)
      else consider(node.flatMap((entry) => listed(entry) ?? []), under)
    } else if (/^(models|llms|engines|deployments)$/i.test(under)) {
      // Keyed by name: { "models": { "gemini-pro": {...} } }.
      const entries = Object.entries(node as Record<string, unknown>).filter(([, entry]) => entry !== null && typeof entry === 'object' && !Array.isArray(entry))
      consider(entries.map(([key, entry]) => ({ ...listed(entry), fields: { id: key } })), under)
    }
    for (const [key, entry] of Object.entries(node as Record<string, unknown>)) walk(entry, Array.isArray(node) ? under : key, depth + 1)
  }
  walk(value, '', 0)
  return lists
}

/** Chrome's own record of the page's requests: `reqid=2 GET https://… [200]`. */
export function requestsIn(text: string): PageRequest[] {
  return [...text.matchAll(/^reqid=(\d+)\s+([A-Z]+)\s+(\S+)\s+\[([^\]]*)\]/gm)].map((match) => ({ id: Number(match[1]), method: match[2] ?? '', url: match[3] ?? '', status: match[4] ?? '' }))
}

/** The body of a reply in Chrome's record of one request. Its headers, which hold the sign-in, are never returned. */
export function responseBodyIn(text: string): string {
  const at = text.search(/^### Response Body\s*$/m)
  return at < 0 ? '' : text.slice(text.indexOf('\n', at) + 1).trim()
}

/** Only the chat page's site and the approved backend's: nothing else the page talks to is the web chat. */
function sitesOf(setup: WebChatSetup): string[] {
  return [new URL(setup.pageUrl).origin, new URL(backendOf(setup)).origin]
}

export async function readPageReply(chrome: ChromeAccess, pageId: number | undefined, id: number): Promise<string> {
  const result = await chrome.call('get_network_request', { reqid: id, ...(pageId !== undefined && propertyNames(chrome.schema('get_network_request')).includes('pageId') ? { pageId } : {}) })
  if (result.isError) throw new Error(result.text.slice(0, 300))
  return responseBodyIn(result.text)
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Looks at the web chat page. Sends it nothing; in a tab in which no question is running. */
export async function studyWebChat(chrome: ChromeAccess, setup: WebChatSetup, options: { picker?: string; sleep?: (ms: number) => Promise<void> } = {}): Promise<WebChatStudy> {
  const sleep = options.sleep ?? pause
  const origin = new URL(setup.pageUrl).origin
  const sites = sitesOf(setup)
  return inTab(chrome, setup.pageUrl, 'window', async (pageId, isNew) => {
    const problems: string[] = []
    const ready = async (): Promise<void> => {
      for (let looks = 0; looks < 40; looks += 1) {
        if ((await runScript(chrome, pageReadyScript(origin), pageId).catch(() => ({}) as Record<string, unknown>))['ready'] === true) return
        await sleep(750)
      }
      problems.push('The page did not finish opening - it may be asking to sign in.')
    }
    const recorded = chrome.schema('list_network_requests') !== undefined && chrome.schema('get_network_request') !== undefined
    const requests = async (): Promise<PageRequest[]> => {
      const names = propertyNames(chrome.schema('list_network_requests'))
      const result = await chrome.call('list_network_requests', {
        ...(pageId !== undefined && names.includes('pageId') ? { pageId } : {}),
        ...(names.includes('includePreservedRequests') ? { includePreservedRequests: true } : {}),
        ...(names.includes('resourceTypes') ? { resourceTypes: ['xhr', 'fetch'] } : {}),
      })
      if (result.isError) throw new Error(result.text.slice(0, 300))
      return requestsIn(result.text).filter((request) => sites.some((site) => request.url.startsWith(`${site}/`)))
    }
    if (isNew) await ready()
    let seen: PageRequest[] = []
    let lists: ModelList[] = []
    if (recorded) {
      try {
        const look = async (): Promise<void> => {
          seen = await requests()
          lists = []
          const readable = seen.filter((request) => /^2|success/i.test(request.status) && request.method !== 'OPTIONS')
          const speaking = (request: PageRequest): number => (/model|llm|engine|deployment/i.test(request.url) ? 0 : /config|setting|assistant|agent|bootstrap|init/i.test(request.url) ? 1 : 2)
          const done = new Set<string>()
          for (const request of [...readable].sort((a, b) => speaking(a) - speaking(b))) {
            if (done.has(request.url) || done.size >= 25) continue
            done.add(request.url)
            const body = await readPageReply(chrome, pageId, request.id).catch(() => '')
            for (const models of modelListsIn(body, speaking(request) === 0)) lists.push({ from: request.url, models })
          }
        }
        await look()
        // A page opened before Chrome was watched has nothing on record: opened again, it loads its list again.
        if (lists.length === 0 && !isNew) {
          await runScript(chrome, reopenScript(setup.pageUrl), pageId)
          await sleep(1000)
          await ready()
          await sleep(1500)
          await look()
        }
      } catch (error) {
        problems.push(`What the page loaded could not be read: ${error instanceof Error ? error.message : String(error)}`)
      }
    } else problems.push('This Chrome DevTools MCP server does not offer list_network_requests, so what the page loaded could not be read.')
    let pickers: PagePicker[] = []
    try {
      const found = await runScript(chrome, pickerScript(origin, { ...(options.picker !== undefined ? { label: options.picker } : {}), names: pickerNames(setup) }), pageId)
      if (found['ok'] === true) pickers = (found['controls'] as PagePicker[] | undefined) ?? []
      else problems.push(String(found['error'] ?? 'The page could not be searched for a model picker.'))
    } catch (error) {
      problems.push(`The page could not be searched for a model picker: ${error instanceof Error ? error.message : String(error)}`)
    }
    return { lists, pickers, requests: seen, problems }
  })
}

/** One reply of those the page loaded, for the assistant to read; the chat page's site and the backend's only. */
export async function readStudiedReply(chrome: ChromeAccess, setup: WebChatSetup, id: number): Promise<string> {
  const pages = pagesIn((await chrome.call('list_pages', {})).text).filter((page) => page.url.startsWith(new URL(setup.pageUrl).origin))
  for (const page of pages) {
    const known = await chrome.call('list_network_requests', { ...(propertyNames(chrome.schema('list_network_requests')).includes('pageId') ? { pageId: page.id } : {}), includePreservedRequests: true })
    const request = requestsIn(known.text).find((entry) => entry.id === id && sitesOf(setup).some((site) => entry.url.startsWith(`${site}/`)))
    if (request !== undefined) return readPageReply(chrome, page.id, id)
  }
  throw new Error(`No request ${String(id)} of the web chat's is on record any more. Study it again.`)
}

/** Every place in a JSON body holding exactly `value`. */
function placesOf(body: string, value: string): (string | number)[][] {
  const found: (string | number)[][] = []
  const walk = (node: unknown, at: (string | number)[]): void => {
    if (node === value && at.length > 0) found.push(at)
    if (node === null || typeof node !== 'object' || at.length > 8) return
    for (const [key, entry] of Array.isArray(node) ? node.map((item, index) => [index, item] as const) : Object.entries(node as Record<string, unknown>)) walk(entry, [...at, key])
  }
  try {
    walk(JSON.parse(body), [])
  } catch {
    // Not JSON.
  }
  return found
}

export interface ModelFinding {
  /** What to save, when it is certain enough to be saved without anybody checking. */
  change?: Pick<WebChatSetup, 'models'> & Partial<Pick<WebChatSetup, 'model' | 'modelPlace' | 'sizes' | 'labels'>>
  said: string
}

/** What a study says about choosing a model. A place in the address is never chosen here: that changes what was approved. */
export function findingOf(setup: WebChatSetup, study: WebChatStudy): ModelFinding {
  const named = setup.model ?? modelIn(setup.request.body)
  for (const { models, from } of study.lists) {
    for (const field of NAME_FIELDS) {
      const all = models.flatMap((model) => (model.fields[field] === undefined ? [] : [{ id: model.fields[field], tokens: model.tokens }]))
      if (all.length === 0) continue
      const place = named === undefined ? all.flatMap(({ id }) => placesOf(setup.request.body, id).map((path) => ({ id, path })))[0] : undefined
      if (!all.some(({ id }) => id === named) && place === undefined) continue
      const sizes = Object.fromEntries(all.flatMap(({ id, tokens }) => (tokens === undefined ? [] : [[id, tokens]])))
      const labels = Object.fromEntries(
        models.flatMap(({ fields }) => {
          const id = fields[field]
          const title = TITLE_FIELDS.map((key) => fields[key]).find((text) => text !== undefined)
          return id === undefined || title === undefined || title === id ? [] : [[id, title]]
        }),
      )
      return {
        change: { ...(Object.keys(labels).length > 0 ? { labels } : {}), models: [...new Set(all.map(({ id }) => id))], ...(Object.keys(sizes).length > 0 ? { sizes } : {}), ...(place !== undefined ? { model: place.id, modelPlace: { in: 'body', path: place.path } } : {}) },
        said: `${String(all.length)} models found in the list the page loads (${new URL(from).pathname}). Its request names one of them, so each can be asked for by name.`,
      }
    }
  }
  const picker = study.pickers.filter((entry) => entry.options.length > 1).sort((a, b) => score(b) - score(a))[0]
  if (picker !== undefined && score(picker) > 0) {
    return {
      change: { models: picker.options, modelPlace: { in: 'page' } },
      said: `${String(picker.options.length)} models found in the page's own picker. The model is chosen there before each question, which is then typed into the chat window.`,
    }
  }
  return { said: study.lists.length > 0 ? 'The page loads a list of models, but its request holds none of their names, and no model picker was recognised on the page.' : 'No list of models and no model picker was recognised on the page.' }
}

function score(picker: PagePicker): number {
  return picker.options.filter((option) => MODEL_WORDS.test(option)).length + (MODEL_WORDS.test(picker.label) || /\bmodel\b/i.test(picker.label) ? 1 : 0)
}

/** Chooses the model the setup asks for in the page's picker. Throws before anything is typed when it cannot be done. */
export async function chooseOnPage(chrome: ChromeAccess, setup: WebChatSetup, pageId: number | undefined, sleep: (ms: number) => Promise<void> = pause): Promise<void> {
  const model = setup.modelOverride ?? ''
  const label = setup.modelPlace?.in === 'page' ? setup.modelPlace.picker : undefined
  const origin = new URL(setup.pageUrl).origin
  const names = pickerNames(setup)
  const now = async (): Promise<string | undefined> => ((await runScript(chrome, pickerNowScript(origin, label, names), pageId).catch(() => ({}) as Record<string, unknown>))['shown'] as string[] | undefined)?.[0]
  const was = await now()
  let said = 'its picker was not found on the page'
  // A page just opened draws its picker a moment after its message box.
  for (let tries = 0; tries < 3; tries += 1) {
    const done = await runScript(chrome, pickerScript(new URL(setup.pageUrl).origin, { ...(label !== undefined ? { label } : {}), choose: model, names }), pageId)
    if (done['ok'] !== true) throw new Error(`Nothing was sent. ${String(done['error'] ?? 'The web chat page could not be used.')}`)
    if (done['chosen'] === true) {
      const is = await now()
      // Picked for one chat only: the user's own choice is what following the page goes by (`pageModel.ts`).
      if (setup.followPage === true) await runScript(chrome, rememberPickScript(origin, label), pageId).catch(() => undefined)
      else if (was !== undefined && is !== undefined && was !== is) await runScript(chrome, rememberPickScript(origin, label, { was, now: is }), pageId).catch(() => undefined)
      return
    }
    const offered = ((done['controls'] as PagePicker[] | undefined) ?? []).flatMap((control) => control.options)
    if (offered.length > 0) said = `the page offers ${[...new Set(offered)].slice(0, 20).join(', ')}`
    await sleep(1500)
  }
  throw new Error(`Nothing was sent. The model "${model}" could not be chosen in the web chat: ${said}. Press Find models in Settings → Agents → Web chat.`)
}

/**
 * How the page's model picker is recognised, for every script that looks for it. `names`: the models known, since an
 * organisation's own names say nothing of a model by themselves.
 */
export function pickerParts(label?: string, names: readonly string[] = []): string {
  return `const label = ${JSON.stringify(label ?? null)}
  const known = ${JSON.stringify(names.map((name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '')).filter((name) => name.length > 1))}
  const words = new RegExp(${JSON.stringify(MODEL_WORDS.source)}, 'i')
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const visible = (el) => { const box = el.getBoundingClientRect(); return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== 'hidden' }
  const first = (el) => ((el.innerText || el.textContent || '').split('\\n').map((x) => x.trim()).filter(Boolean)[0] || '').slice(0, 100)
  const says = (el) => [el.getAttribute('aria-label'), el.title, first(el)].filter(Boolean).join(' ')
  const plain = (x) => String(x).toLowerCase().replace(/[^a-z0-9]+/g, '')
  const looks = (el) => {
    const text = says(el)
    if (label !== null) return text.toLowerCase().includes(label.toLowerCase())
    if (text.length > 80) return false
    if (/new (chat|conversation)|send|attach|upload|history|sign (in|out)|log ?out|delete|share|copy/i.test(text)) return false
    const opens = el.tagName === 'SELECT' || el.getAttribute('role') === 'combobox' || el.hasAttribute('aria-haspopup') || el.hasAttribute('aria-expanded')
    return words.test(text) || known.includes(plain(first(el))) || (el.tagName === 'SELECT' && [...el.options].some((o) => known.includes(plain(o.text)))) || (/\\bmodel\\b/i.test(text) && opens) || (el.tagName === 'SELECT' && [...el.options].some((o) => words.test(o.text)))
  }
  const pickers = () => {
  const controls = [...document.querySelectorAll('select, [role="combobox"], [aria-haspopup], button, [role="button"]')].filter((el) => visible(el) && looks(el))
  // Outermost of nested matches, and those that say they open something first.
  return controls.filter((el) => !controls.some((other) => other !== el && other.contains(el))).sort((a, b) => Number(b.tagName === 'SELECT' || b.hasAttribute('aria-haspopup')) - Number(a.tagName === 'SELECT' || a.hasAttribute('aria-haspopup'))).slice(0, 4)
  }
  const chosenIn = (el) => (el.tagName === 'SELECT' ? el.options[el.selectedIndex]?.text?.trim() || '' : first(el) || (el.getAttribute('aria-label') || '').slice(0, 100))
  // One button per model: the pressed one.
  const chosenNow = () => {
    const all = pickers(), on = all.filter((el) => ['aria-pressed', 'aria-checked', 'aria-selected'].some((name) => el.getAttribute(name) === 'true'))
    return (on.length > 0 ? on : all).map(chosenIn).filter(Boolean)
  }`
}

export function looksLikeModel(text: string): boolean {
  return MODEL_WORDS.test(text)
}

/**
 * The page's model picker: a `<select>`, or a button that opens a list. Opened, read (or one option pressed), closed.
 * `label`: words on the control, when the page has several or its own does not look like one.
 */
export function pickerScript(origin: string, options: { label?: string; choose?: string; names?: readonly string[] }): string {
  return `async () => {
  if (location.origin !== ${JSON.stringify(origin)}) return { ok: false, error: 'The selected page is ' + location.origin + ', not the web chat.' }
  ${pickerParts(options.label, options.names)}
  const choose = ${JSON.stringify(options.choose ?? null)}
  const wanted = choose === null ? '' : plain(choose)
  const best = (list, text) => list.find((x) => plain(text(x)) === wanted) || (() => { const near = list.filter((x) => plain(text(x)).startsWith(wanted) || (plain(text(x)).length > 3 && wanted.startsWith(plain(text(x))))); return near.length === 1 ? near[0] : undefined })()
  const optionQuery = '[role="option"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="radio"], [role="listbox"] li, [role="menu"] li, [role="menu"] button, [role="dialog"] li, [role="dialog"] button, ul li, [data-value]'
  const shown = () => [...document.querySelectorAll(optionQuery)].filter(visible)
  const press = (el, click) => {
    const at = { bubbles: true, cancelable: true, composed: true, button: 0, view: window }
    if (!click && window.PointerEvent) { el.dispatchEvent(new PointerEvent('pointerdown', { ...at, pointerType: 'mouse' })); el.dispatchEvent(new MouseEvent('mousedown', at)); el.dispatchEvent(new PointerEvent('pointerup', { ...at, pointerType: 'mouse' })); el.dispatchEvent(new MouseEvent('mouseup', at)) }
    else el.click()
  }
  const kept = pickers()
  const read = []
  for (const el of kept) {
    if (el.tagName === 'SELECT') {
      const names = [...el.options].map((o) => o.text.trim()).filter(Boolean)
      if (choose !== null) {
        const option = best([...el.options], (o) => o.text) || best([...el.options], (o) => o.value)
        if (option) {
          const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set
          if (set) set.call(el, option.value); else el.value = option.value
          el.dispatchEvent(new Event('input', { bubbles: true }))
          el.dispatchEvent(new Event('change', { bubbles: true }))
          await wait(300)
          return { ok: true, chosen: true, controls: [{ label: option.text, options: names }] }
        }
      }
      read.push({ label: el.options[el.selectedIndex]?.text?.trim() || says(el), options: names })
      continue
    }
    if (choose !== null && plain(first(el)) === wanted) return { ok: true, chosen: true, controls: [{ label: first(el), options: [] }] }
    const before = new Set(shown())
    let found = []
    for (const click of [true, false]) {
      press(el, click)
      for (let i = 0; i < 6 && found.length === 0; i += 1) { await wait(200); found = shown().filter((o) => !before.has(o)) }
      if (found.length > 0) break
    }
    // One entry per line of the list: an option inside another is the same one.
    found = found.filter((o) => !found.some((other) => other !== o && other.contains(o)) && first(o).length > 0)
    if (choose !== null && found.length > 0) {
      const option = best(found, first)
      if (option) {
        press(option, true)
        await wait(400)
        if (option.isConnected && visible(option)) { press(option, false); await wait(300) }
        return { ok: true, chosen: true, controls: [{ label: first(el), options: [...new Set(found.map(first))] }] }
      }
    }
    read.push({ label: first(el) || says(el), options: [...new Set(found.map(first))].slice(0, 100) })
    if (found.length > 0) {
      for (const target of [document.activeElement || document.body, document.body]) target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true }))
      await wait(250)
      if (found.some((o) => o.isConnected && visible(o))) { press(el, true); await wait(250) }
    }
  }
  return { ok: true, chosen: false, controls: read }
}`
}

/** Where the model goes, in words. */
export function describePlace(place: ModelPlace | undefined, setup: Pick<WebChatSetup, 'model'>): string {
  if (place === undefined) return setup.model !== undefined ? 'named in its request' : 'not named in its request'
  if (place.in === 'body') return `the field ${place.path.join('.')} of its request`
  if (place.in === 'url') return `"${place.text}" in the backend address`
  return `chosen in the page's own picker${place.picker !== undefined ? ` ("${place.picker}")` : ''} before each question`
}
