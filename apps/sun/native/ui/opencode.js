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
    title: 'Show or hide Light Code (approvals, plan, settings) beside OpenCode',
    text: 'Light Code',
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
    if (status.phase === 'starting' && !entry.running) showNotice(key, 'Starting Light Code’s tools, then OpenCode…')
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

document.title = model.appName
