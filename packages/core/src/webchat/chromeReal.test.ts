import { existsSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { candidatesFrom, capturePhrase, type CapturedRequest } from './capture.js'
import type { WebChatFile } from './attach.js'
import { askThroughWindow, askWebChat, pagesIn, readWebChatAnswer, runScript, selectWebChatPage, WebChatUploadRefused, type ChromeAccess } from './chrome.js'
import { readCaptureScript, typePhraseScript, watchScript } from './inpage.js'
import { findingOf, readStudiedReply, studyWebChat } from './models.js'
import { pageModel } from './pageModel.js'
import { inTab } from './tabs.js'
import { setupFor, type WebChatSetup } from './setup.js'

/**
 * The web chat against the real thing: chrome-devtools-mcp@1.13.0 (the version reported failing - "evaluate_script:
 * pageId: expected number, received undefined"), a real headless Chrome, and a stand-in web chat on loopback whose page
 * signs its requests with a token, as many internal chat apps do.
 *
 * Needs Chrome installed and npm reachable, so it runs only when asked: `LC_CHROME_E2E=1 pnpm vitest run chromeReal`.
 */

const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app'].find((p) => existsSync(p))
const run = process.env['LC_CHROME_E2E'] === '1' && CHROME !== undefined

const PAGE_HTML = `<!doctype html><html><head><title>Internal AI Chat (internal)</title></head><body>
<h1>Chat</h1><textarea id="box" style="width:600px;height:60px"></textarea><div id="out"></div>
<script>
const TOKEN = 'Bearer page-token-123'
async function send(text) {
  const r = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: TOKEN }, body: JSON.stringify({ model: 'gemini-pro', messages: [{ role: 'user', content: text }] }) })
  const j = await r.json()
  document.getElementById('out').textContent = j.reply
}
document.getElementById('box').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send(e.target.value) } })
</script></body></html>`

/**
 * A chat that keeps the choice of model to itself: its request names none, and the page's own menu, opened by the pointer
 * as many menu libraries do, tells the server.
 */
const PICKER_HTML = `<!doctype html><html><head><title>Picker chat</title></head><body>
<button id="who" aria-haspopup="menu">Account</button>
<button id="pick" aria-haspopup="listbox">Gemini Pro</button><div id="menu"></div>
<textarea id="box" style="width:600px;height:60px"></textarea><div id="out"></div>
<script>
let now = 'Gemini Pro'
fetch('/api/bootstrap')
const menu = document.getElementById('menu'), pick = document.getElementById('pick')
const close = () => { menu.innerHTML = '' }
pick.addEventListener('pointerdown', () => {
  if (menu.innerHTML) return close()
  menu.innerHTML = '<div role="listbox">' + ['Gemini Pro', 'Gemini Flash'].map((m) => '<div role="option"><b>' + m + '</b><br><small>fast</small></div>').join('') + '</div>'
  for (const o of menu.querySelectorAll('[role=option]')) o.addEventListener('click', () => { now = o.querySelector('b').textContent; pick.textContent = now; close() })
})
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close() })
document.getElementById('box').addEventListener('keydown', async (e) => {
  if (e.key !== 'Enter') return
  e.preventDefault()
  const r = await fetch('/api/pick', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-now': now }, body: JSON.stringify({ q: e.target.value }) })
  document.getElementById('out').textContent = (await r.json()).reply
})
</script></body></html>`

let site: Server
let siteUrl = ''
const seen: { authorization?: string; body: string }[] = []
let client: Client
let chrome: ChromeAccess

beforeAll(async () => {
  if (!run) return
  site = createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk: Buffer) => (raw += chunk.toString('utf8')))
    request.on('end', () => {
      if (request.method === 'POST' && request.url === '/api/chat') {
        seen.push({ ...(request.headers.authorization !== undefined ? { authorization: request.headers.authorization } : {}), body: raw })
        if (request.headers.authorization !== 'Bearer page-token-123') {
          response.writeHead(401).end('{"error":"sign in"}')
          return
        }
        const body = JSON.parse(raw) as { model: string; messages: { content: string }[] }
        // A model that thinks first: nothing at all for longer than an MCP call may last (60 s).
        if (body.messages.at(-1)?.content === 'think hard') {
          setTimeout(() => response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ id: 'r1', reply: 'Thought it through.' })), 65_000)
          return
        }
        response.writeHead(200, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify({ id: 'r1', reply: `Echo from ${body.model}: ${body.messages.at(-1)?.content ?? ''}` }))
        return
      }
      if (request.url === '/api/pick') {
        response.writeHead(200, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify({ reply: `Answered by ${String(request.headers['x-now'])}` }))
        return
      }
      if (request.url === '/api/bootstrap') {
        response.writeHead(200, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify({ models: [{ id: 'gemini-pro', context_window: 500_000 }, { id: 'gemini-flash', context_window: 90_000 }] }))
        return
      }
      response.writeHead(200, { 'Content-Type': 'text/html' })
      response.end((request.url ?? '').startsWith('/picker') ? PICKER_HTML : PAGE_HTML)
    })
  })
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', () => resolve()))
  siteUrl = `http://127.0.0.1:${String((site.address() as AddressInfo).port)}/chat`
  const windows = process.platform === 'win32'
  const args = ['-y', 'chrome-devtools-mcp@1.13.0', '--headless', '--isolated', '--no-usage-statistics', '--no-performance-crux', `--executablePath=${CHROME ?? ''}`]
  const transport = new StdioClientTransport({ command: windows ? 'cmd' : 'npx', args: windows ? ['/c', 'npx', ...args] : args, stderr: 'ignore' })
  client = new Client({ name: 'light-code-test', version: '0' })
  await client.connect(transport)
  const tools = (await client.listTools()).tools
  chrome = {
    server: 'chrome-webchat',
    call: async (tool, toolArgs) => {
      const result = (await client.callTool({ name: tool, arguments: toolArgs })) as { content?: { type: string; text?: string }[]; isError?: boolean }
      return { text: (result.content ?? []).map((part) => part.text ?? '').join('\n'), isError: result.isError === true }
    },
    schema: (tool) => tools.find((entry) => entry.name === tool)?.inputSchema as Record<string, unknown> | undefined,
  }
}, 180_000)

afterAll(async () => {
  if (!run) return
  await client?.close().catch(() => undefined)
  await new Promise<void>((resolve) => site.close(() => resolve()))
})

describe.skipIf(!run)('the web chat through the real chrome-devtools-mcp 1.13.0 and Chrome', () => {
  it('finds the models from what the page loaded or its own menu, and changes to one', async () => {
    const origin = new URL(siteUrl).origin
    const base: WebChatSetup = {
      version: 1,
      pageUrl: `${origin}/picker`,
      request: { path: '/api/pick', method: 'POST', headers: { 'content-type': 'application/json' }, fromPage: [], body: '{"q":"%%LIGHT_CODE_QUESTION%%"}', encoding: 'json' },
      response: { kind: 'json', path: ['reply'] },
      capturedAt: '2026-12-31',
    }
    await chrome.call('new_page', { url: base.pageUrl })
    const study = await studyWebChat(chrome, base)
    expect(study.problems).toEqual([])
    expect(study.lists[0]?.models).toEqual([{ fields: { id: 'gemini-pro' }, tokens: 500_000 }, { fields: { id: 'gemini-flash' }, tokens: 90_000 }])
    expect(study.pickers).toContainEqual({ label: 'Gemini Pro', options: ['Gemini Pro', 'Gemini Flash'] })
    expect(await readStudiedReply(chrome, base, study.requests.find((entry) => entry.url.endsWith('/api/bootstrap'))!.id)).toContain('gemini-flash')
    // The request names no model, so the page's menu it is.
    const { change } = findingOf(base, study)
    expect(change?.modelPlace).toEqual({ in: 'page' })
    const setup = { ...base, ...change }
    expect(await askThroughWindow(chrome, setupFor(setup, 'Gemini Flash'), 'Who?')).toMatchObject({ answer: 'Answered by Gemini Flash', from: 'reply' })
    expect(await askThroughWindow(chrome, setupFor(setup, 'gemini-pro'), 'And now?')).toMatchObject({ answer: 'Answered by Gemini Pro' })
    await expect(askThroughWindow(chrome, setupFor(setup, 'Nonesuch 9'), 'Who?')).rejects.toThrow(/Nothing was sent.*Gemini Flash/s)
    // One that names it in its request is matched to the list instead.
    expect(findingOf({ ...base, model: 'gemini-pro' }, study).change).toMatchObject({ models: ['gemini-pro', 'gemini-flash'], sizes: { 'gemini-pro': 500_000, 'gemini-flash': 90_000 } })
    // The next test looks for a tab of this site, and must not find this page.
    for (const page of pagesIn((await chrome.call('list_pages', {})).text)) if (page.url.includes('/picker')) await chrome.call('close_page', { pageId: page.id })
  }, 120_000)

  // Asked for: "possible to make it respect the model selected in web chat too?" Real clicks and keys, as the user's are.
  it('follows the model the user picks on the page, not one picked for a chat', async () => {
    const origin = new URL(siteUrl).origin
    const setup: WebChatSetup = {
      version: 1,
      pageUrl: `${origin}/picker`,
      request: { path: '/api/pick', method: 'POST', headers: { 'content-type': 'application/json' }, fromPage: [], body: '{"q":"%%LIGHT_CODE_QUESTION%%"}', encoding: 'json' },
      response: { kind: 'json', path: ['reply'] },
      models: ['Gemini Pro', 'Gemini Flash'],
      modelPlace: { in: 'page' },
      followPage: true,
      capturedAt: '2026-12-31',
    }
    expect((await pageModel(chrome, setup)).problem).toContain('not open')
    await chrome.call('new_page', { url: setup.pageUrl })
    const tabOf = async (path: string): Promise<number> => pagesIn((await chrome.call('list_pages', {})).text).find((page) => page.url.endsWith(path))!.id
    const pageId = await tabOf('/picker')
    const press = async (role: string, name: string): Promise<void> => {
      const snapshot = (await chrome.call('take_snapshot', { pageId, verbose: true })).text
      const uid = new RegExp(`uid=(\\S+) ${role} "${name}`).exec(snapshot)?.[1]
      expect(uid, snapshot).toBeDefined()
      const done = await chrome.call('click', { pageId, uid })
      expect(done.isError, done.text).toBe(false)
    }
    expect(await pageModel(chrome, setup)).toEqual({ model: 'Gemini Pro' })
    await press('button', 'Gemini Pro')
    await press('option', 'Gemini Flash')
    expect(await pageModel(chrome, setup)).toEqual({ model: 'Gemini Flash' })
    // A question with no model of its own goes to that one.
    expect(await askThroughWindow(chrome, setupFor({ ...setup, modelOverride: 'Gemini Flash' }), 'Who?')).toMatchObject({ answer: 'Answered by Gemini Flash' })
    // A chat with its own model changes the page, and the user's choice is still known.
    expect(await askThroughWindow(chrome, setupFor(setup, 'Gemini Pro'), 'Who?')).toMatchObject({ answer: 'Answered by Gemini Pro' })
    expect(await pageModel(chrome, setup)).toEqual({ model: 'Gemini Flash' })
    // Until they pick that very model themselves.
    await press('button', 'Gemini Pro')
    await press('option', 'Gemini Pro')
    expect(await pageModel(chrome, setup)).toEqual({ model: 'Gemini Pro' })
    await chrome.call('close_page', { pageId })

    // A page with no picker: the model its own message names, whatever Light Code sent there itself.
    const named: WebChatSetup = { ...setup, pageUrl: siteUrl, request: { path: '/api/chat', method: 'POST', headers: { 'content-type': 'application/json' }, fromPage: [], body: '{"model":"other","messages":[{"content":"%%LIGHT_CODE_QUESTION%%"}]}', encoding: 'json' }, model: 'other', models: [], modelPlace: undefined }
    await chrome.call('new_page', { url: siteUrl })
    const chat = await tabOf('/chat')
    await askWebChat(chrome, setupFor(named), 'Mine').catch(() => undefined)
    expect((await pageModel(chrome, named)).problem).toContain('no model picker')
    await runScript(chrome, 'async () => { document.getElementById("box").focus(); return { ok: true } }', chat)
    for (const key of ['h', 'Enter']) expect((await chrome.call('press_key', { pageId: chat, key })).isError).toBe(false)
    expect(await pageModel(chrome, named)).toEqual({ model: 'gemini-pro' })
    await chrome.call('close_page', { pageId: chat })
  }, 120_000)

  it('requires pageId on evaluate_script, as reported', () => {
    const schema = chrome.schema('evaluate_script') as { properties: Record<string, unknown>; required?: string[] }
    expect(Object.keys(schema.properties)).toContain('pageId')
  })

  it('opens the page, captures with "Send it for me", and answers through the approved backend only', async () => {
    const origin = new URL(siteUrl).origin
    const pageId = await selectWebChatPage(chrome, siteUrl)
    expect(typeof pageId).toBe('number')

    // The capture, as the bridge runs it.
    const phrase = capturePhrase()
    expect(await runScript(chrome, watchScript(origin, phrase), pageId)).toMatchObject({ ok: true })
    expect(await runScript(chrome, typePhraseScript(origin, phrase), pageId)).toMatchObject({ ok: true })
    let found: CapturedRequest[] = []
    for (let i = 0; i < 40 && found.length === 0; i += 1) {
      const read = await runScript(chrome, readCaptureScript(origin), pageId)
      found = (read['found'] as CapturedRequest[] | undefined) ?? []
      if (found.length === 0) await new Promise((resolve) => setTimeout(resolve, 250))
    }
    const { candidates } = candidatesFrom(found, siteUrl, phrase)
    expect(candidates).toHaveLength(1)
    const candidate = candidates[0]!
    expect(candidate.backend).toBe(`${origin}/api/chat`)
    expect(candidate.model).toBe('gemini-pro')
    expect(candidate.fromPage).toEqual(['authorization'])
    expect(JSON.stringify(candidate.setup)).not.toContain('page-token-123')

    // A consultation: the token comes from the page, the question is written in, the answer read back.
    const answer = await askWebChat(chrome, candidate.setup, 'Is "this" fine?\n```js\nconst a = { b: "}" }\n```\nTwo lines.')
    expect(answer).toBe('Echo from gemini-pro: Is "this" fine?\n```js\nconst a = { b: "}" }\n```\nTwo lines.')
    expect(seen.at(-1)?.authorization).toBe('Bearer page-token-123')

    // Asked again: the open tab is found and reused, not a new one opened.
    const before = (await chrome.call('list_pages', {})).text.split('\n').filter((line) => line.includes(origin)).length
    expect(await askWebChat(chrome, candidate.setup, 'again')).toBe('Echo from gemini-pro: again')
    const after = (await chrome.call('list_pages', {})).text.split('\n').filter((line) => line.includes(origin)).length
    expect(after).toBe(before)

    // A tab opened beside it has not seen the sign-in header: it is given it by the first, never by Light Code.
    const token = await inTab(chrome, siteUrl, 'window', () => askWebChat(chrome, candidate.setup, 'from a second tab'))
    expect(token).toBe('Echo from gemini-pro: from a second tab')

    // Reported: a slow model was given up on after a minute and asked a second time. Waited for, and asked once.
    const asked = seen.length
    let tab = -1
    const stopped = askWebChat(chrome, candidate.setup, 'think hard', { waitMs: 3000, jobId: 'slow', onTab: (id) => (tab = id) })
    await expect(stopped).rejects.toThrow('still working')
    expect(await readWebChatAnswer(chrome, candidate.setup, { question: 'think hard', jobId: 'slow', pageId: tab }, { waitMs: 90_000 })).toEqual({ answer: 'Thought it through.', from: 'reply' })
    // Never another chat's answer, when that tab is gone.
    await expect(readWebChatAnswer(chrome, candidate.setup, { jobId: 'slow', pageId: 999 })).rejects.toThrow('has been closed')
    expect(seen.length).toBe(asked + 1)
  }, 240_000)
})

/*
 * Reported: "POST <url> on another site than the web chat ... so it is not used" - the chat's backend is on another site.
 * Such a chat is used through its window: typed in, the answer read from the page's own reply. A stand-in page on one
 * origin whose backend is on another, with the conversation id in the path.
 */
let api: Server
let apiOrigin = ''
let windowPage: Server
let windowPageUrl = ''

const WINDOW_HTML = (apiBase: string): string => `<!doctype html><html><head><title>Internal AI Chat</title></head><body>
<textarea id="box"></textarea><div id="out"></div>
<script>
const CONVERSATION = '8f3a9c2e41d7b6a0'
async function send(text) {
  document.getElementById('box').value = ''
  const line = document.createElement('div'); line.textContent = 'You: ' + text; document.getElementById('out').appendChild(line)
  const r = await fetch('${apiBase}/v2/conversations/' + CONVERSATION + '/messages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'gemini-pro', content: text }) })
  const j = await r.json()
  const reply = document.createElement('div'); reply.textContent = 'Bot: ' + j.message.text; document.getElementById('out').appendChild(reply)
}
document.getElementById('box').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send(e.target.value) } })
</script></body></html>`

describe.skipIf(!run)('a web chat whose backend is on another site, through its window', () => {
  beforeAll(async () => {
    api = createServer((request, response) => {
      let raw = ''
      request.on('data', (chunk: Buffer) => (raw += chunk.toString('utf8')))
      request.on('end', () => {
        const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'POST', Connection: 'close' }
        if (request.method === 'OPTIONS') {
          response.writeHead(204, cors).end()
          return
        }
        const body = JSON.parse(raw) as { model: string; content: string }
        response.writeHead(200, { ...cors, 'Content-Type': 'application/json' })
        response.end(JSON.stringify({ id: 'm-42', message: { role: 'assistant', text: `${body.model} says: ${body.content}` } }))
      })
    })
    await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', () => resolve()))
    apiOrigin = `http://127.0.0.1:${String((api.address() as AddressInfo).port)}`
    windowPage = createServer((_request, response) => {
      response.writeHead(200, { 'Content-Type': 'text/html', Connection: 'close' })
      response.end(WINDOW_HTML(apiOrigin))
    })
    await new Promise<void>((resolve) => windowPage.listen(0, '127.0.0.1', () => resolve()))
    windowPageUrl = `http://127.0.0.1:${String((windowPage.address() as AddressInfo).port)}/`
  })

  afterAll(() => {
    api.closeAllConnections()
    api.close()
    windowPage.closeAllConnections()
    windowPage.close()
  })

  it('captures it, asks the other site directly, and through the chat window by typing', async () => {
    const origin = new URL(windowPageUrl).origin
    const pageId = await selectWebChatPage(chrome, windowPageUrl)
    const phrase = capturePhrase()
    expect(await runScript(chrome, watchScript(origin, phrase), pageId)).toMatchObject({ ok: true })
    expect(await runScript(chrome, typePhraseScript(origin, phrase), pageId)).toMatchObject({ ok: true })
    let found: CapturedRequest[] = []
    for (let i = 0; i < 40 && found.length === 0; i += 1) {
      found = ((await runScript(chrome, readCaptureScript(origin), pageId))['found'] as CapturedRequest[] | undefined) ?? []
      if (found.length === 0) await new Promise((resolve) => setTimeout(resolve, 250))
    }
    const { candidates } = candidatesFrom(found, windowPageUrl, phrase)
    expect(candidates).toHaveLength(1)
    expect(candidates[0]).toMatchObject({ window: true, backend: `${apiOrigin}/v2/conversations/8f3a9c2e41d7b6a0/messages` })
    const setup = candidates[0]!.setup
    expect(setup.method).toBe('replay')

    // Primary way: straight to the approved address on the other site, from inside the page, as the page sends it.
    expect(await askWebChat(chrome, setup, 'What is 1 + 1?')).toBe('gemini-pro says: What is 1 + 1?')

    const read = await askThroughWindow(chrome, setup, 'What is 2 + 2?', { waitMs: 60_000 })
    expect(read).toEqual({ answer: 'gemini-pro says: What is 2 + 2?', from: 'reply' })

    // Another model than the one the page has selected: for the message Light Code types, and not for the user's own next one.
    expect(await askWebChat(chrome, setupFor(setup, 'other-model'), 'Who?')).toBe('other-model says: Who?')
    expect(await askThroughWindow(chrome, setupFor(setup, 'other-model'), 'And you?', { waitMs: 60_000 })).toEqual({ answer: 'other-model says: And you?', from: 'reply' })
    expect(await askThroughWindow(chrome, setup, 'And now?', { waitMs: 60_000 })).toEqual({ answer: 'gemini-pro says: And now?', from: 'reply' })

    // Several chats at once: each question typed gets a tab of its own, and none lands in another's.
    const many = ['one', 'two', 'three']
    const answers = await Promise.all([
      ...many.map((name) => askThroughWindow(chrome, setup, `Step ${name}`, { waitMs: 60_000, fresh: true }).then((entry) => entry.answer)),
      ...many.map((name) => askWebChat(chrome, setup, `Direct ${name}`)),
    ])
    expect(answers).toEqual([...many.map((name) => `gemini-pro says: Step ${name}`), ...many.map((name) => `gemini-pro says: Direct ${name}`)])
    const tabs = async (): Promise<number> => (await chrome.call('list_pages', {})).text.split('\n').filter((line) => line.includes(origin)).length
    const open = await tabs()
    expect(open).toBeGreaterThanOrEqual(3)
    // And those tabs are used again, not added to.
    await Promise.all(many.map((name) => askThroughWindow(chrome, setup, `Again ${name}`, { waitMs: 60_000, fresh: true })))
    expect(await tabs()).toBeLessThanOrEqual(open + 1)

    // A reply from a path that is not the approved one is never taken: the screen is read instead.
    const elsewhere = { ...setup, backendUrl: `${apiOrigin}/v2/other/8f3a9c2e41d7b6a0/messages` }
    const fromScreen = await askThroughWindow(chrome, elsewhere, 'And 3 + 3?', { waitMs: 60_000, quietMs: 1500 })
    expect(fromScreen.from).toBe('screen')
    expect(fromScreen.answer).toContain('gemini-pro says: And 3 + 3?')

    // Driving a chat (driver.ts): each step in a conversation of its own, and as long as real work makes it.
    const step = `Step one.\n${'A line of a file, <b>as it is</b> & "quoted".\n'.repeat(2700)}The end.`
    expect(await askThroughWindow(chrome, setup, step, { waitMs: 60_000, fresh: true })).toEqual({ answer: `gemini-pro says: ${step}`, from: 'reply' })
    expect(await askThroughWindow(chrome, setup, 'Step two.', { waitMs: 60_000, fresh: true })).toEqual({ answer: 'gemini-pro says: Step two.', from: 'reply' })
    expect(await askWebChat(chrome, setup, step)).toBe(`gemini-pro says: ${step}`)
  }, 180_000)
})

/*
 * Files into the web chat ("Provide ways to attach files to web chat too"): stand-in pages that take a file each in their
 * own way, whose server answers with what it was really sent.
 */
const FILES_HTML = (way: string, uploads: string): string => `<!doctype html><html><head><title>Internal AI Chat</title></head><body>
<input type="file" id="avatar" accept="image/*" style="display:none">
<div id="out"></div>
<div id="composer"><div id="chips"></div><textarea id="box" style="width:500px"></textarea><span id="tools"></span><button id="send" aria-label="Send">&gt;</button></div>
<script>
const ids = []
let busy = 0
const box = document.getElementById('box'), sendButton = document.getElementById('send'), tools = document.getElementById('tools')
async function take(files) {
  for (const file of files) {
    if (/\\.exe$/.test(file.name)) { const t = document.createElement('div'); t.textContent = 'File type not supported: ' + file.name; document.body.appendChild(t); continue }
    busy += 1; sendButton.disabled = true
    const form = new FormData(); form.append('file', file)
    const r = await fetch('${uploads}/upload', { method: 'POST', body: form })
    ids.push((await r.json()).id)
    const chip = document.createElement('span'); chip.textContent = file.name; document.getElementById('chips').appendChild(chip)
    busy -= 1; sendButton.disabled = busy > 0
  }
}
const picker = () => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.onchange = () => take(i.files); return i }
const WAY = '${way}'
if (WAY === 'picker') { const i = picker(); i.style.display = 'none'; tools.appendChild(i) }
if (WAY === 'button') { const b = document.createElement('button'); b.setAttribute('aria-label', 'Attach files'); b.textContent = '+'; b.onclick = () => picker().click(); tools.appendChild(b) }
if (WAY === 'menu') {
  const b = document.createElement('button'); b.setAttribute('aria-label', 'Add content'); b.textContent = '+'
  b.onclick = () => { const m = document.createElement('ul'); for (const label of ['Add from Drive', 'Upload from computer']) { const li = document.createElement('li'); li.setAttribute('role', 'menuitem'); li.textContent = label; li.onclick = () => { m.remove(); if (label.startsWith('Upload')) picker().click() }; m.appendChild(li) } document.getElementById('composer').appendChild(m) }
  tools.appendChild(b)
}
if (WAY === 'drop') { document.addEventListener('dragover', (e) => e.preventDefault()); document.addEventListener('drop', (e) => { e.preventDefault(); take([...e.dataTransfer.files]) }) }
if (WAY === 'paste') box.addEventListener('paste', (e) => { if (e.clipboardData.files.length) { e.preventDefault(); take([...e.clipboardData.files]) } })
document.getElementById('avatar').onchange = () => { document.title = 'WRONG PICKER' }
async function send() {
  const text = box.value
  if (busy || !text) return
  box.value = ''
  const line = document.createElement('div'); line.textContent = 'You: ' + text; document.getElementById('out').appendChild(line)
  const r = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, files: ids.splice(0) }) })
  const j = await r.json(); document.getElementById('chips').textContent = ''
  const reply = document.createElement('div'); reply.textContent = j.reply; document.getElementById('out').appendChild(reply)
}
box.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send() } })
sendButton.onclick = send
</script></body></html>`

describe.skipIf(!run)('files into the web chat window', () => {
  const kept: { name: string; bytes: Buffer }[] = []
  let chat: Server
  let store: Server
  let storeOrigin = ''
  let base = ''
  let storeHits = 0

  /** The one file of a multipart body, whole. */
  const partOf = (raw: Buffer): { name: string; bytes: Buffer } => {
    const head = raw.indexOf('\r\n\r\n')
    const boundary = raw.subarray(0, raw.indexOf('\r\n'))
    const name = /filename="([^"]+)"/.exec(raw.subarray(0, head).toString('utf8'))?.[1] ?? ''
    return { name, bytes: raw.subarray(head + 4, raw.indexOf(boundary, head) - 2) }
  }

  beforeAll(async () => {
    const serve = (other: boolean): Server =>
      createServer((request, response) => {
        const parts: Buffer[] = []
        request.on('data', (chunk: Buffer) => parts.push(chunk))
        request.on('end', () => {
          const raw = Buffer.concat(parts)
          const headers = { 'Content-Type': 'application/json', Connection: 'close', 'Access-Control-Allow-Origin': '*' }
          if (request.url === '/upload') {
            if (other) storeHits += 1
            // Slow enough that sending before it finished would go without the file.
            setTimeout(() => { kept.push(partOf(raw)); response.writeHead(200, headers).end(JSON.stringify({ id: kept.length - 1 })) }, 1200)
            return
          }
          if (request.url === '/api/chat') {
            const body = JSON.parse(raw.toString('utf8')) as { text: string; files: number[] }
            response.writeHead(200, headers).end(JSON.stringify({ reply: `Got "${body.text}" with ${body.files.map((id) => `${kept[id]?.name ?? '?'} of ${String(kept[id]?.bytes.length)}`).join(' and ') || 'nothing'}` }))
            return
          }
          const way = new URL(request.url ?? '/', 'http://x').pathname.slice(1)
          response.writeHead(200, { 'Content-Type': 'text/html', Connection: 'close' }).end(FILES_HTML(way === 'elsewhere' ? 'picker' : way, way === 'elsewhere' ? storeOrigin : ''))
        })
      })
    chat = serve(false)
    store = serve(true)
    await new Promise<void>((resolve) => chat.listen(0, '127.0.0.1', () => resolve()))
    await new Promise<void>((resolve) => store.listen(0, '127.0.0.1', () => resolve()))
    base = `http://127.0.0.1:${String((chat.address() as AddressInfo).port)}`
    storeOrigin = `http://127.0.0.1:${String((store.address() as AddressInfo).port)}`
  })

  afterAll(() => {
    for (const server of [chat, store]) { server.closeAllConnections(); server.close() }
  })

  const setupFor = (): WebChatSetup => ({
    version: 1,
    pageUrl: `${base}/`,
    request: { path: '/api/chat', method: 'POST', headers: {}, fromPage: [], body: '', encoding: 'json' },
    response: { kind: 'json', path: ['reply'] },
    capturedAt: '2026-12-25T00:00:00Z',
  })
  /** The same tab, on the page that takes files this way. */
  const onPage = async (way: string): Promise<void> => {
    const pageId = await selectWebChatPage(chrome, `${base}/`)
    await runScript(chrome, `async () => { setTimeout(() => { location.href = ${JSON.stringify(`${base}/${way}`)} }, 0); return { ok: true } }`, pageId)
    await new Promise((resolve) => setTimeout(resolve, 700))
  }
  const text: WebChatFile = { name: 'trades.csv', mediaType: 'text/csv', bytes: new TextEncoder().encode('id,amount\n1,20\n') }
  // Every byte value, over more than one part: a byte lost or changed on the way shows.
  const big: WebChatFile = { name: 'chart.png', mediaType: 'image/png', bytes: Uint8Array.from({ length: 1_600_001 }, (_, i) => (i * 31) % 256) }

  it.each(['picker', 'button', 'menu', 'drop', 'paste'])('puts files in by %s, whole, and sends only once they are up', async (way) => {
    await onPage(way)
    const from = kept.length
    const read = await askThroughWindow(chrome, setupFor(), 'Summarise these.', { waitMs: 60_000, files: [text, big] })
    expect(read).toEqual({ answer: 'Got "Summarise these." with trades.csv of 15 and chart.png of 1600001', from: 'reply' })
    expect(kept.slice(from)).toHaveLength(2)
    expect(kept.at(-1)?.bytes.equals(Buffer.from(big.bytes))).toBe(true)
    // The next question goes without them.
    expect((await askThroughWindow(chrome, setupFor(), 'And now?', { waitMs: 60_000 })).answer).toBe('Got "And now?" with nothing')
  }, 90_000)

  it('attaches to a conversation of its own, with a message as long as a step is, when it drives a chat', async () => {
    await onPage('picker')
    const setup = { ...setupFor(), pageUrl: `${base}/picker` }
    const step = `Step.\n${'A line of the conversation.\n'.repeat(3000)}End.`
    for (const files of [[text, big], [text, big], []]) {
      const read = await askThroughWindow(chrome, setup, step, { waitMs: 60_000, fresh: true, files })
      expect(read).toEqual({ answer: `Got "${step}" with ${files.length > 0 ? 'trades.csv of 15 and chart.png of 1600001' : 'nothing'}`, from: 'reply' })
    }
  }, 90_000)

  it('sends nothing when the page takes no files, or turns one down, and says so', async () => {
    await onPage('none')
    await expect(askThroughWindow(chrome, setupFor(), 'Never sent', { waitMs: 60_000, files: [text] })).rejects.toThrow(/Nothing was sent\. No way was found to attach trades\.csv/)
    await onPage('picker')
    await expect(askThroughWindow(chrome, setupFor(), 'Never sent', { waitMs: 60_000, files: [{ ...text, name: 'run.exe' }] })).rejects.toThrow('File type not supported: run.exe')
    const page = await runScript(chrome, `async () => ({ ok: true, text: document.body.innerText })`, await selectWebChatPage(chrome, `${base}/`))
    expect(page['text']).not.toContain('Never sent')
  }, 90_000)

  it('stops an upload to a site nobody allowed before it leaves, and lets it through once allowed', async () => {
    await onPage('elsewhere')
    const refused = await askThroughWindow(chrome, setupFor(), 'Read it.', { waitMs: 60_000, files: [text] }).catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(WebChatUploadRefused)
    expect((refused as WebChatUploadRefused).origins).toEqual([storeOrigin])
    expect(storeHits).toBe(0)
    await onPage('elsewhere')
    expect((await askThroughWindow(chrome, { ...setupFor(), uploadOrigins: [storeOrigin] }, 'Read it.', { waitMs: 60_000, files: [text] })).answer).toBe('Got "Read it." with trades.csv of 15')
    expect(storeHits).toBe(1)
  }, 90_000)
})
