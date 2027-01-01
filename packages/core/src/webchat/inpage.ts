import { backendOf, fillBody, type WebChatSetup } from './setup.js'

/**
 * The JavaScript `ask_web_chat` runs inside the chat page, through the Chrome DevTools MCP server's `evaluate_script`.
 * Each is a complete function as text, with every value written in as a JSON literal - nothing a model wrote is ever
 * pasted into code.
 *
 * In the page, as the page: the request carries the user's session from the browser, and no credential reaches Light
 * Code. Every function first checks it is on the expected site, and the request is made to that site only, with
 * redirects refused (rule 5 in guard.ts).
 */

/**
 * Watches the page's own requests: records any whose body holds the capture phrase (with its reply), and remembers the
 * latest value of each credential-like header the page sends, so a replay can take it from the page instead of storing
 * it. Installed once per page; installing again changes only the phrase looked for.
 */
export function watchScript(origin: string, marker: string | undefined, backendUrl?: string, useModel?: string, useModelAt?: (string | number)[]): string {
  return `async () => {
  const ORIGIN = ${JSON.stringify(origin)}
  if (location.origin !== ORIGIN) return { ok: false, error: 'The selected page is ' + location.origin + ', not the web chat.' }
  const w = window
  w.__lcWebChat = w.__lcWebChat || { found: [], headers: {}, ws: false, marker: undefined, replies: [] }
  const state = w.__lcWebChat
  state.replies = state.replies || []
  ${backendUrl !== undefined ? `state.watchUrl = ${JSON.stringify(backendUrl)}; state.replies = []; state.ws = false; state.useModel = ${JSON.stringify(useModel ?? null)}; state.useModelAt = ${JSON.stringify(useModelAt ?? null)}; state.useModelUntil = Date.now() + 60000; state.modelSet = false` : ''}
  ${marker !== undefined ? `state.marker = ${JSON.stringify(marker)}; state.found = []; state.ws = false` : ''}
  if (state.installed) return { ok: true }
  state.installed = true
  const secret = /^(authorization|proxy-authorization|x-csrf-token|x-xsrf-token|csrf-token|x-auth-token|x-api-key|api-key|x-access-token|x-id-token)$|token|secret|session|auth/i
  // A tab opened beside this one has not seen the page's sign-in headers yet: given to it from this page's memory, over a
  // channel only this site's own tabs can hear.
  try {
    const channel = new BroadcastChannel('__lcWebChat')
    channel.onmessage = (e) => { if (e.data === 'headers?' && Object.keys(state.headers).length) channel.postMessage({ headers: state.headers }) }
  } catch {}
  // The chat window method: the page's own requests to the approved backend, with their replies, wherever it is.
  const toBackend = (u) => {
    if (!state.watchUrl) return false
    // Same site, same path segment by segment - except a segment that is plainly an id (a long number, long hex, a UUID),
    // which a chat app changes per conversation.
    const id = (x) => /^\\d{3,}$/.test(x) || /^[0-9a-f]{12,}$/i.test(x) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x)
    try {
      const a = new URL(u, location.href), b = new URL(state.watchUrl)
      if (a.origin !== b.origin) return false
      const p = a.pathname.split('/'), q = b.pathname.split('/')
      return p.length === q.length && p.every((part, i) => part === q[i] || (id(part) && id(q[i])))
    } catch { return false }
  }
  // The page's sign-in headers, from its requests to its own site or to the approved backend (which may be another site).
  const keep = (headers) => { for (const [k, v] of Object.entries(headers)) if (secret.test(k)) state.headers[k.toLowerCase()] = v }
  const note = (url, headers) => {
    try { if (new URL(url, location.href).origin !== ORIGIN && !toBackend(url)) return } catch { return }
    keep(headers)
  }
  const plain = (h) => {
    const out = {}
    if (!h) return out
    if (h instanceof Headers) { h.forEach((v, k) => { out[k] = v }); return out }
    if (Array.isArray(h)) { for (const [k, v] of h) out[k] = v; return out }
    for (const [k, v] of Object.entries(h)) out[k] = String(v)
    return out
  }
  const origFetch = w.fetch
  w.fetch = async function (input, init) {
    let url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    let method = (init && init.method) || (input instanceof Request ? input.method : 'GET')
    let headers = plain((init && init.headers) || (input instanceof Request ? input.headers : undefined))
    let body = init && typeof init.body === 'string' ? init.body : undefined
    const credentials = (init && init.credentials) || (input instanceof Request ? input.credentials : 'same-origin')
    if (body === undefined && input instanceof Request) { try { body = await input.clone().text() } catch {} }
    note(url, headers)
    notePageModel(url, body)
    const sent = init && typeof init.body === 'string' ? withModel(url, init.body) : undefined
    const response = sent !== undefined && sent !== init.body ? await origFetch.call(this, input, { ...init, body: sent }) : await origFetch.apply(this, arguments)
    if (state.marker && body && body.includes(state.marker)) {
      const entry = { url: new URL(url, location.href).href, method: method.toUpperCase(), headers, body, credentials, status: response.status, contentType: response.headers.get('content-type') || '' }
      state.found.push(entry)
      keep(headers)
      response.clone().text().then((t) => { entry.response = t.slice(0, 2000000) }).catch(() => {})
    }
    if (toBackend(url)) {
      const reply = { url: new URL(url, location.href).href, status: response.status, contentType: response.headers.get('content-type') || '', at: Date.now() }
      state.replies.push(reply)
      reply.partial = ''
      ;(async () => {
        const copy = response.clone()
        if (!copy.body || !copy.body.getReader) return (await copy.text()).slice(0, 2000000)
        const reader = copy.body.getReader()
        const decoder = new TextDecoder()
        for (;;) {
          const part = await reader.read()
          if (part.done) return reply.partial
          if (reply.partial.length < 2000000) reply.partial += decoder.decode(part.value, { stream: true })
        }
      })().then((t) => { reply.response = t }).catch(() => { reply.response = '' })
    }
    return response
  }
  // Where a body names its model, the one that decides first: the same rule as modelPlaces in setup.ts.
  const modelsIn = (value) => {
    const key = /^(llm|chat|selected)?_?(model|llm|engine|deployment)_?(id|name|slug|key)?$/i
    const places = []
    const walk = (node, depth) => {
      if (!node || typeof node !== 'object' || depth > 8) return
      for (const k of Object.keys(node)) {
        if (!Array.isArray(node) && key.test(k.replace(/([a-z])([A-Z])/g, '$1_$2')) && typeof node[k] === 'string' && node[k]) places.push({ node, k, depth })
        else walk(node[k], depth + 1)
      }
    }
    walk(value, 0)
    places.sort((a, b) => a.depth - b.depth || (a.k === 'model' ? 0 : 1) - (b.k === 'model' ? 0 : 1))
    return places
  }
  // The model asked for, in place of the one the page was about to use - in the one message Light Code just typed, never
  // in the user's own: it is dropped once used, and after a minute.
  const withModel = (url, body) => {
    const use = state.useModel
    if (!use || Date.now() > state.useModelUntil || typeof body !== 'string' || !toBackend(url)) return body
    try {
      const value = JSON.parse(body)
      if (state.useModelAt) {
        const at = state.useModelAt
        let node = value
        for (const k of at.slice(0, -1)) node = node && node[k]
        if (!node || typeof node !== 'object') return body
        node[at[at.length - 1]] = use
        state.useModel = null
        state.modelSet = true
        return JSON.stringify(value)
      }
      const places = modelsIn(value)
      if (!places.length) return body
      const now = places[0].node[places[0].k]
      for (const p of places) if (p.node[p.k] === now) p.node[p.k] = use
      state.useModel = null
      state.modelSet = true
      return JSON.stringify(value)
    } catch { return body }
  }
  // The model the page names in the user's own messages: the first request after they did something there, since a page
  // may use another model for a title straight after. Never one Light Code makes itself (state.own).
  const used = (e) => { if (e.isTrusted) state.usedAt = Date.now() }
  try { for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, used, true) } catch {}
  const notePageModel = (url, body) => {
    if (state.own || !state.usedAt || state.usedAt <= (state.pageModel ? state.pageModel.at : 0)) return
    try {
      let model
      if (state.modelUrl) {
        const { origin, before, after } = state.modelUrl
        const u = new URL(url, location.href), middle = u.pathname.slice(before.length, u.pathname.length - after.length)
        if (u.origin === origin && u.pathname.length > before.length + after.length && u.pathname.startsWith(before) && u.pathname.endsWith(after) && !middle.includes('/')) model = decodeURIComponent(middle)
      } else {
        if (typeof body !== 'string' || !toBackend(url)) return
        const value = JSON.parse(body)
        if (state.modelAt) model = state.modelAt.reduce((node, k) => node && node[k], value)
        else { const first = modelsIn(value)[0]; model = first && first.node[first.k] }
      }
      if (typeof model === 'string' && model && model.length <= 200) state.pageModel = { model, at: Date.now(), shown: state.pickerNow ? state.pickerNow() : [] }
    } catch {}
  }
  const X = XMLHttpRequest.prototype
  const open = X.open, setHeader = X.setRequestHeader, send = X.send
  X.open = function (method, url) { this.__lc = { method: String(method).toUpperCase(), url: new URL(url, location.href).href, headers: {} }; return open.apply(this, arguments) }
  X.setRequestHeader = function (k, v) { if (this.__lc) this.__lc.headers[k] = v; return setHeader.apply(this, arguments) }
  X.send = function (body) {
    const info = this.__lc
    if (info) {
      note(info.url, info.headers)
      notePageModel(info.url, body)
      if (state.marker && typeof body === 'string' && body.includes(state.marker)) {
        const entry = { url: info.url, method: info.method, headers: info.headers, body, credentials: this.withCredentials ? 'include' : 'same-origin' }
        state.found.push(entry)
        keep(info.headers)
        this.addEventListener('loadend', () => { entry.status = this.status; entry.contentType = this.getResponseHeader('content-type') || ''; entry.response = String(this.responseText || '').slice(0, 2000000) })
      }
      if (toBackend(info.url)) {
        const reply = { url: info.url, at: Date.now() }
        state.replies.push(reply)
        this.addEventListener('loadend', () => { reply.status = this.status; reply.contentType = this.getResponseHeader('content-type') || ''; reply.response = String(this.responseText || '').slice(0, 2000000) })
      }
    }
    const sent = info ? withModel(info.url, body) : body
    return sent !== body ? send.call(this, sent) : send.apply(this, arguments)
  }
  const wsSend = WebSocket.prototype.send
  WebSocket.prototype.send = function (data) { if (state.marker && typeof data === 'string' && data.includes(state.marker)) state.ws = true; if (state.watchUrl) state.wsSent = true; return wsSend.apply(this, arguments) }
  return { ok: true }
}`
}

/** What the watcher has seen of the capture phrase: the requests that carried it, and whether a WebSocket did. */
export function readCaptureScript(origin: string): string {
  return `async () => {
  if (location.origin !== ${JSON.stringify(origin)}) return { ok: false, error: 'The selected page is ' + location.origin + ', not the web chat.' }
  const state = window.__lcWebChat
  if (!state) return { ok: true, found: [], ws: false, installed: false }
  return { ok: true, found: state.found.filter((e) => e.response !== undefined), pending: state.found.filter((e) => e.response === undefined).length, ws: state.ws, installed: true }
}`
}

/**
 * One consultation: the captured request, the question written in, sent from the page to the approved backend address
 * only. A credential header the page sends is taken from its latest request; with none seen yet, it says so rather
 * than sending without.
 *
 * It **starts** the request and returns at once; the reply is gathered in the page under `jobId` as it arrives and read
 * with `readJobScript`. Waiting for the whole answer inside this one script was the reported fault: the MCP call it runs
 * in is cut off after 60 seconds, and a model that thinks first takes longer than that.
 */
export function askScript(setup: WebChatSetup, question: string, jobId: string): string {
  const origin = new URL(setup.pageUrl).origin
  return `async () => {
  const ORIGIN = ${JSON.stringify(origin)}
  if (location.origin !== ORIGIN) return { ok: false, error: 'The selected page is ' + location.origin + ', not the web chat.' }
  // The exact backend address the user approved - on the chat page's site or another (an api. address) - and no other.
  const url = new URL(${JSON.stringify(backendOf(setup))})
  ${setup.backendUrl === undefined ? "if (url.origin !== ORIGIN) return { ok: false, error: 'The saved backend address is not on the web chat site; nothing was sent.' }" : ''}
  const state = window.__lcWebChat || { headers: {} }
  const headers = Object.assign({}, ${JSON.stringify(setup.request.headers)})
  const wanted = ${JSON.stringify(setup.request.fromPage)}
  if (wanted.some((name) => state.headers[name] === undefined) && window.BroadcastChannel) {
    const channel = new BroadcastChannel('__lcWebChat')
    await new Promise((done) => {
      setTimeout(done, 1000)
      channel.onmessage = (e) => { if (e.data && e.data.headers) { state.headers = Object.assign({}, e.data.headers, state.headers); done() } }
      channel.postMessage('headers?')
    })
    channel.close()
  }
  const missing = []
  for (const name of wanted) {
    if (state.headers[name] !== undefined) headers[name] = state.headers[name]
    else missing.push(name)
  }
  if (missing.length > 0) return { ok: false, needsActivity: missing }
  const jobs = (window.__lcJobs = window.__lcJobs || {})
  for (const old of Object.keys(jobs).slice(0, -20)) delete jobs[old]
  const job = (jobs[${JSON.stringify(jobId)}] = { text: '', done: false, startedAt: Date.now() })
  const failed = (message) => { job.error = message; job.failedAfterMs = Date.now() - job.startedAt; job.done = true }
  const run = async () => {
  let response
  try {
    // Cookies or not, as the page's own request did: a cross-site API answers its page's way and no other.
    if (window.__lcWebChat) window.__lcWebChat.own = true
    const going = fetch(url.href, { method: ${JSON.stringify(setup.request.method)}, headers, body: ${JSON.stringify(fillBody(setup, question))}, credentials: ${JSON.stringify(setup.request.credentials ?? 'include')}, redirect: 'error' })
    if (window.__lcWebChat) window.__lcWebChat.own = false
    response = await going
  } catch (e) {
    failed('The request failed in the page: ' + (e && e.message ? e.message : String(e)))
    return
  }
  if (response.url && new URL(response.url).origin !== url.origin) { failed('The reply came from another site than the approved backend; it was not used.'); return }
  job.status = response.status
  job.headersAfterMs = Date.now() - job.startedAt
  try {
    if (response.body && response.body.getReader) {
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      for (;;) {
        const part = await reader.read()
        if (part.done) break
        if (job.text.length < 2000000) job.text += decoder.decode(part.value, { stream: true })
      }
    } else job.text = (await response.text()).slice(0, 2000000)
    job.done = true
  } catch (e) {
    failed('The reply stopped part way: ' + (e && e.message ? e.message : String(e)))
  }
  }
  void run()
  return { ok: true, started: true }
}`
}

/**
 * How a request started by `askScript` is getting on, with the reply's text from `from` onwards (at most 200,000
 * characters a time) - so a long answer is carried once, not again at every look.
 */
export function readJobScript(origin: string, jobId: string, from: number): string {
  return `async () => {
  if (location.origin !== ${JSON.stringify(origin)}) return { ok: false, error: 'The selected page is ' + location.origin + ', not the web chat.' }
  const job = (window.__lcJobs || {})[${JSON.stringify(jobId)}]
  if (!job) return { ok: true, known: false }
  return { ok: true, known: true, done: job.done, error: job.error, failedAfterMs: job.failedAfterMs, headersAfterMs: job.headersAfterMs, status: job.status, length: job.text.length, text: job.text.slice(${String(from)}, ${String(from + 200_000)}) }
}`
}

/** Types the capture phrase into the chat's message box and sends it - the optional "Send it for me". */
export function typePhraseScript(origin: string, marker: string): string {
  return typeTextScript(origin, marker)
}

/**
 * Types text into the chat's message box and sends it, as a person would: Enter, and when the text is still in the box
 * afterwards (an app that sends on its button only), the Send button beside it. The chat window method's way in.
 * `afterFiles`: a page keeps Send off while a file is still being taken in, so it is waited for first.
 */
export function typeTextScript(origin: string, text: string, options: { afterFiles?: boolean } = {}): string {
  return `async () => {
  if (location.origin !== ${JSON.stringify(origin)}) return { ok: false, error: 'The selected page is ' + location.origin + ', not the web chat.' }
  const visible = (el) => el.offsetParent !== null
  const boxes = [...document.querySelectorAll('textarea, [contenteditable="true"], input[type="text"]')].filter(visible)
  const box = boxes.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0]
  if (!box) return { ok: false, error: 'No message box found on the page - paste the phrase by hand.' }
  box.focus()
  const text = ${JSON.stringify(text)}
  if (box.isContentEditable) { document.execCommand('selectAll', false); document.execCommand('insertText', false, text) }
  else {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), 'value')?.set
    if (setter) setter.call(box, text); else box.value = text
    box.dispatchEvent(new Event('input', { bubbles: true }))
  }
  const says = (b) => (b.getAttribute('aria-label') || '') + ' ' + (b.title || '') + ' ' + (b.textContent || '') + ' ' + (b.type || '')
  if (${String(options.afterFiles === true)}) {
    const off = () => {
      for (let scope = box.parentElement, i = 0; i < 6 && scope; i += 1, scope = scope.parentElement) {
        const send = [...scope.querySelectorAll('button, [role="button"], input[type="submit"]')].find((b) => visible(b) && /send|submit/i.test(says(b)))
        if (send) return send.disabled === true || send.getAttribute('aria-disabled') === 'true'
      }
      return false
    }
    await new Promise((r) => setTimeout(r, 300))
    for (let i = 0; i < 80 && off(); i += 1) await new Promise((r) => setTimeout(r, 500))
    if (off()) return { ok: false, error: 'The web chat keeps its Send button off with the file attached, so nothing was sent.' }
  }
  box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }))
  await new Promise((r) => setTimeout(r, 400))
  const still = box.isContentEditable ? (box.innerText || '').trim().length > 0 : String(box.value || '').trim().length > 0
  if (still) {
    let scope = box.parentElement
    let button
    for (let i = 0; i < 6 && scope && !button; i += 1, scope = scope.parentElement) {
      const buttons = [...scope.querySelectorAll('button, [role="button"], input[type="submit"]')].filter((b) => b.offsetParent !== null && !b.disabled)
      button = buttons.find((b) => /send|submit|ask/i.test(says(b))) || (buttons.length === 1 ? buttons[0] : undefined)
    }
    // An app that keeps the text after sending looks the same as one that did not send: without a button to press, carry
    // on - the wait for the reply (or for the capture) says whether it went.
    if (button) button.click()
  }
  return { ok: true }
}`
}

/** The first whole JSON object or list in some text, its strings respected - so what they hold (braces, code fences) ends nothing. */
function firstJson(text: string): unknown {
  const start = text.search(/[{[]/)
  if (start < 0) return undefined
  let depth = 0
  let inString = false
  for (let i = start; i < text.length; i += 1) {
    const char = text[i]
    if (inString) {
      if (char === '\\') i += 1
      else if (char === '"') inString = false
    } else if (char === '"') inString = true
    else if (char === '{' || char === '[') depth += 1
    else if ((char === '}' || char === ']') && --depth === 0) {
      try {
        return JSON.parse(text.slice(start, i + 1))
      } catch {
        return undefined
      }
    }
  }
  return undefined
}

/**
 * The value a successful `evaluate_script` returned, from its text output (a fenced JSON block, or the bare JSON). The block
 * is never taken to end at the next fence: the web chat's answer is inside it, and an answer with code has fences of its own.
 */
export function scriptResult(text: string): unknown {
  // Only a fence before the value wraps it; one after its start is part of an answer that came bare.
  const open = /^[^{[]*?```(?:json)?\s*/.exec(text)
  const body = (open ? text.slice(open[0].length) : text).trim()
  try {
    return JSON.parse(body.replace(/\s*```$/, ''))
  } catch {
    return firstJson(body)
  }
}

/** The page's own replies to the approved backend since the watch began (chat window method). */
export function readRepliesScript(origin: string): string {
  return `async () => {
  if (location.origin !== ${JSON.stringify(origin)}) return { ok: false, error: 'The selected page is ' + location.origin + ', not the web chat.' }
  const state = window.__lcWebChat
  if (!state) return { ok: true, replies: [], pending: 0, ws: false }
  const replies = state.replies || []
  const last = replies[replies.length - 1]
  const finished = replies.filter((r) => r.response !== undefined).slice(-1).map((r) => ({ status: r.status, response: r.response }))
  return { ok: true, replies: finished, pending: replies.filter((r) => r.response === undefined).length, partial: last && last.response === undefined ? last.partial : undefined, ws: state.wsSent === true, modelSet: state.modelSet === true }
}`
}

/**
 * The page's visible text, for reading a reply off the screen when no request to the backend was seen. `busy`: the page
 * shows it is still answering - a Stop button, or something marked busy - so a "Thinking…" that sits still is not taken
 * for the answer.
 */
export function pageTextScript(origin: string): string {
  return `async () => {
  if (location.origin !== ${JSON.stringify(origin)}) return { ok: false, error: 'The selected page is ' + location.origin + ', not the web chat.' }
  const shown = (el) => el.offsetParent !== null
  const stop = [...document.querySelectorAll('button, [role="button"]')].some((b) => shown(b) && /\\bstop\\b|cancel (generat|respon|answer)/i.test((b.getAttribute('aria-label') || '') + ' ' + (b.title || '') + ' ' + (b.textContent || '').slice(0, 40)))
  const busy = stop || [...document.querySelectorAll('[aria-busy="true"]')].some(shown)
  return { ok: true, text: String(document.body ? document.body.innerText : '').slice(0, 400000), busy }
}`
}

/** Opens the chat page again. It answers first and leaves a moment later, or the answer would be lost with the page. */
export function reopenScript(pageUrl: string): string {
  return `async () => {
  const url = ${JSON.stringify(pageUrl)}
  if (location.origin !== new URL(url).origin) return { ok: false, error: 'The selected page is ' + location.origin + ', not the web chat.' }
  window.__lcLeaving = true
  setTimeout(() => { if (location.href === url) location.reload(); else location.href = url }, 50)
  return { ok: true }
}`
}

/** Whether the page opened by `reopenScript` is there with somewhere to type. */
export function pageReadyScript(origin: string): string {
  return `async () => {
  if (location.origin !== ${JSON.stringify(origin)} || window.__lcLeaving === true || document.readyState !== 'complete') return { ready: false }
  const box = [...document.querySelectorAll('textarea, [contenteditable="true"], [contenteditable=""], [role="textbox"]')].some((el) => el.offsetParent !== null)
  return { ready: box }
}`
}
