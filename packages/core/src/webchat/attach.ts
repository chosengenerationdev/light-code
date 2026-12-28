/**
 * Files put into the web chat (asked for: "Provide ways to attach files to web chat too"). The page is given them as a
 * person would - its own file picker, its attach button, a drop or a paste - and uploads them its own way, so nothing
 * about that chat's upload address or format has to be known here.
 *
 * The rule that the question goes only to the approved backend holds for files too: while they are being attached and
 * sent, a request of the page's that carries one to a site other than the chat page's or the approved backend's is
 * stopped before it leaves, and named, until the user allows that site (`WebChatSetup.uploadOrigins`). What the page does
 * through a worker or a hidden form is not seen here.
 *
 * Every script is a whole function as text with its values as JSON literals, like those in `inpage.ts`.
 */

export interface WebChatFile {
  name: string
  mediaType: string
  bytes: Uint8Array
}

const HERE = (origin: string): string =>
  `if (location.origin !== ${JSON.stringify(origin)}) return { ok: false, error: 'The selected page is ' + location.origin + ', not the web chat.' }`

/** How much of a file one script call carries: a multiple of three, so the base64 parts join. */
export const PART_BYTES = 750_000

/** From this size on, bytes going to another site are taken to be a file without looking inside. */
const LARGE_BYTES = 64 * 1024

/** Starts an attachment: forgets any earlier one, and watches - and where need be stops - the page's requests. */
export function attachStartScript(origin: string, allowed: readonly string[]): string {
  return `async () => {
  ${HERE(origin)}
  const w = window
  const state = (w.__lcAttach = w.__lcAttach || {})
  state.allowed = ${JSON.stringify([...new Set([origin, ...allowed])])}
  state.until = Date.now() + 15 * 60000
  state.files = []; state.parts = []; state.marks = []; state.byteMarks = []
  state.taken = false; state.pending = 0; state.seen = 0; state.failed = []; state.blocked = []
  const html = document.body ? document.body.innerHTML.toLowerCase() : ''
  state.beforeHtml = html
  state.beforeText = document.body ? String(document.body.innerText || '') : ''
  if (state.installed) return { ok: true }
  state.installed = true
  const on = () => Date.now() < state.until
  const holds = (bytes) => {
    const view = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    if (view.length >= ${String(LARGE_BYTES)}) return true
    return state.byteMarks.some((mark) => {
      for (let i = 0; i + mark.length <= view.length; i += 1) { let j = 0; while (j < mark.length && view[i + j] === mark[j]) j += 1; if (j === mark.length) return true }
      return false
    })
  }
  const textLike = (type) => /json|text|urlencoded/i.test(type || '')
  // Whether a request's body holds one of the files: as a file, as bytes, or written into text.
  const carries = (body) => {
    if (body === undefined || body === null) return false
    if (typeof body === 'string') return state.marks.some((mark) => body.includes(mark))
    if (typeof File !== 'undefined' && body instanceof File) return true
    if (typeof Blob !== 'undefined' && body instanceof Blob) return body.size >= ${String(LARGE_BYTES)} || !textLike(body.type)
    if (typeof FormData !== 'undefined' && body instanceof FormData) { for (const [, value] of body.entries()) if (typeof value === 'string' ? state.marks.some((mark) => value.includes(mark)) : true) return true; return false }
    if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return holds(body)
    if (typeof ReadableStream !== 'undefined' && body instanceof ReadableStream) return true
    return state.marks.some((mark) => String(body).includes(mark))
  }
  const where = (url) => { try { const u = new URL(url, location.href); return u.origin === 'null' ? u.protocol : u.origin.replace(/^ws/, 'http') } catch { return '' } }
  const stopped = (url) => {
    const to = where(url)
    if (state.allowed.includes(to) || /^(blob|data):/.test(String(url))) return false
    if (!state.blocked.includes(to)) state.blocked.push(to)
    return true
  }
  const REFUSED = 'Stopped by Light Code: a file may not go to this site.'
  const origFetch = w.fetch
  w.fetch = async function (input, init) {
    if (!on()) return origFetch.apply(this, arguments)
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    let has = carries(init && init.body)
    if (!has && input instanceof Request && !(init && init.body) && !/^(GET|HEAD)$/i.test(input.method)) {
      try { const copy = input.clone(); has = textLike(input.headers.get('content-type')) ? carries(await copy.text()) : holds(await copy.arrayBuffer()) } catch {}
    }
    if (!has) return origFetch.apply(this, arguments)
    if (stopped(url)) throw new TypeError(REFUSED)
    state.taken = true; state.seen += 1; state.pending += 1
    try {
      const response = await origFetch.apply(this, arguments)
      if (response.status >= 400) state.failed.push(response.status)
      return response
    } catch (error) { state.failed.push(0); throw error } finally { state.pending -= 1 }
  }
  const X = XMLHttpRequest.prototype
  const open = X.open, send = X.send
  X.open = function (method, url) { this.__lcTo = String(url); return open.apply(this, arguments) }
  X.send = function (body) {
    if (on() && carries(body)) {
      if (stopped(this.__lcTo)) { this.abort(); setTimeout(() => { this.dispatchEvent(new Event('error')); this.dispatchEvent(new Event('loadend')) }, 0); return }
      state.taken = true; state.seen += 1; state.pending += 1
      this.addEventListener('loadend', () => { state.pending -= 1; if (this.status === 0 || this.status >= 400) state.failed.push(this.status) })
    }
    return send.apply(this, arguments)
  }
  if (navigator.sendBeacon) {
    const beacon = navigator.sendBeacon.bind(navigator)
    navigator.sendBeacon = (url, body) => (on() && carries(body) && stopped(url) ? false : beacon(url, body))
  }
  const wsSend = WebSocket.prototype.send
  WebSocket.prototype.send = function (data) {
    if (on() && carries(data)) { if (stopped(this.url)) return; state.taken = true; state.seen += 1 }
    return wsSend.apply(this, arguments)
  }
  // The page reading a file it was given is the page having taken it.
  const ours = (value) => on() && state.files.includes(value)
  for (const name of ['readAsArrayBuffer', 'readAsDataURL', 'readAsText', 'readAsBinaryString']) {
    const read = FileReader.prototype[name]
    if (read) FileReader.prototype[name] = function (blob) { if (ours(blob)) state.taken = true; return read.apply(this, arguments) }
  }
  for (const name of ['slice', 'arrayBuffer', 'text', 'stream']) {
    const read = Blob.prototype[name]
    if (read) Blob.prototype[name] = function () { if (ours(this)) state.taken = true; return read.apply(this, arguments) }
  }
  const objectUrl = URL.createObjectURL
  URL.createObjectURL = function (value) { if (ours(value)) state.taken = true; return objectUrl.apply(URL, arguments) }
  return { ok: true }
}`
}

/** One part of one file, into the page; `last` makes the file of them. */
export function attachPartScript(origin: string, file: { name: string; mediaType: string }, base64: string, last: boolean): string {
  return `async () => {
  ${HERE(origin)}
  const state = window.__lcAttach
  if (!state) return { ok: false, error: 'The web chat page was reloaded while the file was being handed over.' }
  state.parts.push(Uint8Array.from(atob(${JSON.stringify(base64)}), (c) => c.charCodeAt(0)))
  if (!${String(last)}) return { ok: true }
  const file = new File(state.parts, ${JSON.stringify(file.name)}, { type: ${JSON.stringify(file.mediaType)}, lastModified: Date.now() })
  const first = state.parts[0].slice(0, 36)
  state.parts = []
  if (first.length >= 8) {
    state.byteMarks.push(first)
    // As base64, and as text written into JSON or not.
    state.marks.push(btoa(String.fromCharCode(...first.slice(0, first.length - (first.length % 3)))))
    if (/^(text\\/|application\\/(json|xml))/.test(file.type)) {
      const text = new TextDecoder().decode(first).replace(/\\uFFFD+$/, '')
      if (text.trim().length >= 8) state.marks.push(text, JSON.stringify(text).slice(1, -1))
    }
  }
  state.files.push(file)
  return { ok: true }
}`
}

/** The ways a page can be given a file, in the order tried. */
export const ATTACH_WAYS = ['picker', 'button', 'drop', 'paste'] as const
export type AttachWay = (typeof ATTACH_WAYS)[number]

/**
 * Gives the page the files one way. `given: false`: the page has no such way. Whether it then took them is for
 * `attachStatusScript` to say.
 */
export function attachGiveScript(origin: string, way: AttachWay): string {
  return `async () => {
  ${HERE(origin)}
  const state = window.__lcAttach
  if (!state || state.files.length === 0) return { ok: false, error: 'The web chat page was reloaded while the file was being handed over.' }
  const files = state.files
  const way = ${JSON.stringify(way)}
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const visible = (el) => el.offsetParent !== null
  const bundle = (list) => { const data = new DataTransfer(); for (const file of list) data.items.add(file); return data }
  const all = (selector, root = document) => {
    const found = [...root.querySelectorAll(selector)]
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) found.push(...all(selector, el.shadowRoot))
    return found
  }
  const box = [...document.querySelectorAll('textarea, [contenteditable="true"], input[type="text"]')].filter(visible).sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0]
  // How far up from the message box the two meet: the chat's own picker is beside it, a profile picture's is not.
  const distance = (el) => { let up = 0; for (let at = box; at; at = at.parentElement, up += 1) if (at.contains(el)) return up; return 99 }
  const accepts = (input, file) => {
    const rules = String(input.accept || '').split(',').map((rule) => rule.trim().toLowerCase()).filter(Boolean)
    const name = file.name.toLowerCase(), type = file.type.toLowerCase()
    return rules.length === 0 || rules.some((rule) => rule === '*' || rule === '*/*' || (rule.startsWith('.') ? name.endsWith(rule) : rule.endsWith('/*') ? type.startsWith(rule.slice(0, -1)) : rule === type))
  }
  const pickers = () => all('input[type="file"]').filter((input) => !input.disabled && !input.webkitdirectory)
  const refusedTypes = new Set()
  const best = () => {
    const open = pickers()
    const fit = open.filter((input) => files.every((file) => accepts(input, file)))
    if (fit.length === 0) for (const input of open) if (input.accept) refusedTypes.add(input.accept)
    return fit.sort((a, b) => distance(a) - distance(b) || Number(b.multiple) - Number(a.multiple))[0]
  }
  const put = (input, list) => {
    input.files = bundle(list).files
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    input.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
  }
  const fill = async (input) => {
    if (input.multiple || files.length === 1) return put(input, files)
    for (const file of files) { put(input.isConnected ? input : best() || input, [file]); await wait(800) }
  }
  const answer = (given) => ({ ok: true, given, accept: [...refusedTypes].join(', ').slice(0, 300) })
  if (way === 'picker') {
    const input = best()
    if (!input) return answer(false)
    await fill(input)
    return answer(true)
  }
  if (way === 'button') {
    if (!box) return answer(false)
    let caught
    const proto = HTMLInputElement.prototype
    const click = proto.click, show = proto.showPicker, open = window.showOpenFilePicker
    // The page's own button opens a picker: it is handed the files instead of a dialog nobody would answer.
    proto.click = function () { if (this.type === 'file') { caught = this; return } return click.apply(this, arguments) }
    if (show) proto.showPicker = function () { if (this.type === 'file') { caught = this; return } return show.apply(this, arguments) }
    let handled = false
    if (open) window.showOpenFilePicker = async () => { handled = true; return files.map((file) => ({ kind: 'file', name: file.name, getFile: async () => file })) }
    const onClick = (event) => { const at = event.composedPath()[0]; if (at instanceof HTMLInputElement && at.type === 'file') { event.preventDefault(); caught = at } }
    document.addEventListener('click', onClick, true)
    try {
      const says = (el) => [el.getAttribute('aria-label'), el.title, el.getAttribute('data-testid'), (el.textContent || '').trim().slice(0, 60)].filter(Boolean).join(' ')
      const known = new Set(pickers())
      const ready = async () => { for (let i = 0; i < 8; i += 1) { await wait(120); if (caught || handled) return true; const fresh = pickers().find((input) => !known.has(input)); if (fresh) { caught = fresh; return true } } return false }
      const seen = new Set(all('[role="menuitem"], [role="option"], li, button, label, a').filter(visible))
      const wanted = /attach|upload|paper ?clip|add (a |an )?(file|photo|image|document|content)|\\bfiles?\\b|^\\+$/i
      const never = /send|submit|remove|delete|clear|download|screen ?shot|microphone|voice/i
      let button
      for (let scope = box.parentElement, up = 0; scope && up < 8 && !button; scope = scope.parentElement, up += 1) {
        button = [...scope.querySelectorAll('button, [role="button"], label')].find((el) => visible(el) && !el.disabled && wanted.test(says(el)) && !never.test(says(el)))
      }
      if (!button) return answer(false)
      button.click()
      if (!(await ready())) {
        // It opened a menu: the entry that takes a file from this computer.
        const item = all('[role="menuitem"], [role="option"], li, button, label, a').find((el) => visible(el) && !seen.has(el) && /upload|computer|device|attach|\\bfiles?\\b/i.test(says(el)) && !/drive|sharepoint|cloud|link|url|library|recent/i.test(says(el)) && !never.test(says(el)))
        if (item) { item.click(); await ready() }
      }
      if (handled) return answer(true)
      if (!caught) { document.activeElement && document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })); return answer(false) }
      if (!files.every((file) => accepts(caught, file))) { refusedTypes.add(caught.accept); return answer(false) }
      await fill(caught)
      return answer(true)
    } finally {
      proto.click = click
      if (show) proto.showPicker = show
      if (open) window.showOpenFilePicker = open
      document.removeEventListener('click', onClick, true)
    }
  }
  if (!box) return answer(false)
  if (way === 'drop') {
    const fire = (type) => { const event = new DragEvent(type, { bubbles: true, cancelable: true, composed: true, dataTransfer: bundle(files) }); box.dispatchEvent(event); return event.defaultPrevented }
    fire('dragenter')
    if (!fire('dragover')) { fire('dragleave'); return answer(false) }
    return answer(fire('drop'))
  }
  box.focus()
  const paste = new ClipboardEvent('paste', { bubbles: true, cancelable: true, composed: true, clipboardData: bundle(files) })
  box.dispatchEvent(paste)
  return answer(paste.defaultPrevented)
}`
}

/** Whether the page took the files, is still uploading, or turned them down. */
export function attachStatusScript(origin: string): string {
  return `async () => {
  ${HERE(origin)}
  const state = window.__lcAttach
  if (!state) return { ok: false, error: 'The web chat page was reloaded while the file was being attached.' }
  const visible = (el) => el.offsetParent !== null
  const count = (text, part) => (part.length < 3 ? 0 : text.split(part).length - 1)
  const html = document.body ? document.body.innerHTML.toLowerCase() : ''
  // A long name is shown shortened, so its start is enough.
  const named = state.files.some((file) => { const part = file.name.toLowerCase().replace(/\\.[^.]*$/, '').slice(0, 12); return count(html, part) > count(state.beforeHtml, part) })
  const before = new Set(state.beforeText.split('\\n').map((line) => line.trim()))
  const said = String(document.body ? document.body.innerText : '').split('\\n').map((line) => line.trim()).filter((line) => line && line.length < 300 && !before.has(line))
  const problem = said.find((line) => /not supported|unsupported|too (large|big)|exceed|upload failed|fail(ed)? to (upload|attach|process)|(couldn|can|could no)['’]?t (upload|attach)|(can|could)not (upload|attach)|invalid file|file type/i.test(line))
  const busy = [...document.querySelectorAll('[role="progressbar"], progress, [aria-busy="true"]')].some(visible)
  return { ok: true, taken: state.taken || named, pending: state.pending, uploads: state.seen, failed: state.failed, blocked: state.blocked, problem, busy }
}`
}

/** Lets go of the files; the requests stay watched a little longer, for the message that names or holds them. */
export function attachEndScript(origin: string, watchMs: number): string {
  return `async () => {
  ${HERE(origin)}
  const state = window.__lcAttach
  if (state) { state.until = Date.now() + ${String(watchMs)}; state.files = []; state.parts = []; state.beforeHtml = ''; state.beforeText = '' }
  return { ok: true, blocked: state ? state.blocked : [] }
}`
}
