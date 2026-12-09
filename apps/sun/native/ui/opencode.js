'use strict'
// Fire Open Code's chats (docs/fire-open-code.md): each tab is the user's own OpenCode, in a Windows pseudoconsole run
// by Fire Open Code (`pty.rs`) and drawn here with xterm.js - so it looks and behaves exactly like OpenCode in a
// terminal. The chat's Light Code page (approval cards, plan, settings) sits in a side panel beside it.
//
// Loaded after shell.js, only in Fire Open Code (`loadOpenCode`). It uses shell.js's globals: model, send, el, $,
// HANDLERS, panes, select, renderPanes.

/** One terminal per chat key. */
const terminals = {}

/** OpenCode draws its own dark interface; the terminal's palette is a plain dark one that suits it. */
const TERMINAL_THEME = {
  background: '#0a0a0a',
  foreground: '#eeeeee',
  cursor: '#eeeeee',
  selectionBackground: 'rgba(255, 138, 61, 0.35)',
}

function decodeBase64(text) {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function terminalFor(pane, key) {
  const existing = terminals[key]
  if (existing !== undefined) return existing
  const host = el('div', { class: 'oc-term' })
  const side = el('div', { class: 'oc-side' })
  const toggle = el('button', {
    class: 'oc-side-toggle',
    title: 'Light Code beside OpenCode: approvals for its tools, the model, OpenCode' + String.fromCharCode(8217) + 's plan, MCP servers and settings',
    text: 'Approvals & settings',
    onclick: () => setSide(key, !pane.classList.contains('oc-side-open')),
  })
  const notice = el('div', { class: 'oc-notice', hidden: true })
  pane.classList.add('oc')
  pane.append(host, side, toggle, notice)
  const term = new Terminal({
    allowProposedApi: false,
    cursorBlink: true,
    fontFamily: 'Cascadia Mono, Consolas, monospace',
    fontSize: 14,
    scrollback: 5000,
    theme: TERMINAL_THEME,
  })
  const fit = new FitAddon.FitAddon()
  term.loadAddon(fit)
  term.open(host)
  term.onData((data) => send('ptyInput', { id: key, data }))
  let last = ''
  const resize = () => {
    if (host.clientWidth === 0 || host.clientHeight === 0) return
    try {
      fit.fit()
    } catch {
      return
    }
    const size = `${term.cols}x${term.rows}`
    if (size === last) return
    last = size
    send('ptyResize', { id: key, cols: term.cols, rows: term.rows })
  }
  new ResizeObserver(resize).observe(host)
  const entry = { term, fit, host, side, toggle, notice, resize, running: false }
  terminals[key] = entry
  requestAnimationFrame(resize)
  return entry
}

function setSide(key, open) {
  const pane = $(`.pane[data-id="${key}"]`)
  if (pane === null) return
  pane.classList.toggle('oc-side-open', open)
  requestAnimationFrame(() => terminals[key]?.resize())
}

function showNotice(key, text, action) {
  const entry = terminals[key]
  if (entry === undefined) return
  entry.notice.replaceChildren(el('span', { text }), action ?? null)
  entry.notice.hidden = text.length === 0
}

window.__oc = {
  /** Where the chat's Light Code page goes: the side panel. */
  frameParent(pane, key) {
    return terminalFor(pane, key).side
  },
  /** Called for every pane on each render: keep its terminal, and say when the agent is not running. */
  pane(pane, key, status) {
    const entry = terminalFor(pane, key)
    if (key === model.active && document.activeElement?.tagName !== 'INPUT' && !pane.classList.contains('oc-side-open')) {
      // Typing goes to OpenCode when its tab is on screen.
      if (!entry.host.contains(document.activeElement)) requestAnimationFrame(() => entry.term.focus())
    }
    if (status.phase === 'starting' && !entry.running) showNotice(key, 'Starting OpenCode…')
    else if (status.phase !== 'running' && !entry.running && status.phase !== 'starting') showNotice(key, '')
  },
}

Object.assign(HANDLERS, {
  pty(m) {
    const entry = terminals[m.id]
    if (entry === undefined) return
    entry.term.write(decodeBase64(m.data))
  },
  ptyStarted(m) {
    const entry = terminals[m.id]
    if (entry === undefined) return
    entry.running = true
    showNotice(m.id, '')
    entry.term.reset()
    entry.resize()
    if (m.id === model.active) entry.term.focus()
  },
  ptyExited(m) {
    const entry = terminals[m.id]
    if (entry === undefined) return
    entry.running = false
    showNotice(m.id, `OpenCode ended (exit code ${m.code}).`, el('button', { text: 'Start OpenCode again', onclick: () => send('ptyRestart', { id: m.id }) }))
  },
  opencodeApproval(m) {
    // One of Light Code's tools waits for a yes: open the panel holding the card, on this chat.
    if (m.id !== model.active) select(m.id)
    setSide(m.id, true)
  },
})

// ---- Fire Code's codebases, offered once (edition::fire_code_root): same settings, skills, tools and keys. ----

model.fireCodeOffer = model.fireCodeOffer ?? []

function renderFireCodeOffer() {
  const offer = model.fireCodeOffer
  document.querySelector('#fc-offer')?.remove()
  document.querySelector('#fc-offer-small')?.remove()
  if (offer.length === 0) return
  const picked = new Set(offer.map((c) => c.id))
  const list = el(
    'div',
    { class: 'fc-offer-list' },
    ...offer.map((c) =>
      el(
        'label',
        { class: 'fc-offer-row', title: c.path },
        el('input', { type: 'checkbox', checked: true, onchange: (e) => (e.target.checked ? picked.add(c.id) : picked.delete(c.id)) }),
        el('span', { text: c.hub ? `${c.name} (JupyterHub)` : c.name }),
      ),
    ),
  )
  const box = el(
    'div',
    { id: 'fc-offer', class: 'fc-offer' },
    el('strong', { text: `Your Fire Code codebases (${offer.length})` }),
    el('p', { text: 'Use them here as they are: the same settings, providers, skills, Python tools and their approvals, instructions and saved keys. Changes in either app reach the other; each keeps its own chats.' }),
    list,
    el('button', { class: 'primary', text: 'Use these codebases', onclick: () => send('importFireCode', { ids: [...picked] }) }),
  )
  const empty = $('#empty')
  if (empty !== null && !empty.hidden) empty.insertBefore(box, $('#empty-add'))
  const small = el('button', {
    id: 'fc-offer-small',
    class: 'link-btn',
    text: `Use my Fire Code codebases (${offer.length})`,
    title: 'Add your Fire Code codebases here with their settings, skills and tools',
    onclick: () => send('importFireCode', { ids: offer.map((c) => c.id) }),
  })
  $('#add')?.after(small)
}

const baseProjects = HANDLERS.projects
HANDLERS.projects = function (m) {
  model.fireCodeOffer = Array.isArray(m.fireCode?.available) ? m.fireCode.available : []
  baseProjects(m)
  renderFireCodeOffer()
}

{
  const intro = document.querySelector('#empty p')
  if (intro !== null) {
    intro.textContent = 'Add the folders you work in. Each opens your own OpenCode, with Light Code' + String.fromCharCode(8217) + 's tools, skills and settings behind it, and keeps working while you look at another.'
  }
}
renderFireCodeOffer()
document.title = model.appName
