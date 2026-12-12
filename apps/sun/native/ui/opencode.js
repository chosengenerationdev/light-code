'use strict'
// Fire Open Code's chats (docs/fire-open-code.md): each tab is the user's own OpenCode, in a Windows pseudoconsole run
// by Fire Open Code (`pty.rs`) and drawn here with xterm.js - so it looks and behaves exactly like OpenCode in a
// terminal. The chat's Fire Code page (approval cards, plan, settings) sits in a side panel beside it.
//
// Loaded after shell.js, only in Fire Open Code (`loadOpenCode`). It uses shell.js's globals: model, send, el, $,
// HANDLERS, panes, select, renderPanes, pendingAsks and deliverPendingAsk.

/** One terminal per chat key. */
const terminals = {}
/** The chat whose terminal is on screen, as last seen by `pane`: focus and fitting follow a change of it. */
let shownKey

/** OpenCode draws its own dark interface; the terminal's palette is a plain dark one that suits it. */
const TERMINAL_THEME = {
  // OpenCode 2's own background (measured); OpenCode paints over it, this is only the margin.
  background: '#080808',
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
    title: 'Fire Code beside OpenCode - one panel for the whole window, showing the chat on screen: approvals for its tools, the model, OpenCode' + String.fromCharCode(8217) + 's plan, MCP servers and settings',
    text: 'Fire Code',
    onclick: () => setSideOpen(!sideOpen),
  })
  const notice = el('div', { class: 'oc-notice', hidden: true })
  // OpenCode 2's own web page for this tab, from the tab's private server on this machine (never opencode.ai).
  const web = el('div', { class: 'oc-web' })
  const viewToggle = el('button', {
    class: 'oc-view-toggle',
    title: 'Switch between OpenCode' + String.fromCharCode(8217) + 's terminal and its web page. The web page is served by this tab' + String.fromCharCode(8217) + 's own OpenCode on this computer (OpenCode 2 only).',
    text: 'Web',
    onclick: () => setView(key, terminals[key]?.view === 'web' ? 'terminal' : 'web'),
  })
  const sound = el('button', { class: 'oc-sound', 'aria-haspopup': 'menu', onclick: (e) => showSoundMenu(key, e.currentTarget) })
  // Over OpenCode, at its top right: a strip of their own above it was a gap. The page moves its own icons left of them
  // (opencode-web-theme.js, `--session-header-inset-end`).
  const buttons = el('div', { class: 'oc-buttons' }, sound, viewToggle, toggle)
  pane.classList.add('oc')
  // After the side panel: the shell finds the chat's own page as the pane's first frame.
  pane.append(host, side, web, buttons, notice)
  const term = new Terminal({
    allowProposedApi: false,
    // OpenCode draws its own caret state; a blinking terminal cursor on top of its redraws reads as flicker.
    cursorBlink: false,
    fontFamily: 'Cascadia Mono, Consolas, monospace',
    fontSize: 14,
    scrollback: 5000,
    theme: TERMINAL_THEME,
  })
  const fit = new FitAddon.FitAddon()
  term.loadAddon(fit)
  term.open(host)
  term.onData((data) => send('ptyInput', { id: key, data }))
  steadyCursor(term)
  /*
   * Paste and copy as in Windows Terminal. xterm.js turns Ctrl+V into the ^V control character and cancels the
   * browser's paste, so OpenCode got a keystroke and tried to read the clipboard itself - nothing arrived. Here the
   * browser pastes: text through xterm (a bracketed paste, which OpenCode reads as one), a picture through
   * `pasteImage`. Ctrl+C copies when text is selected and interrupts otherwise; Ctrl+Shift+C always copies.
   */
  term.attachCustomKeyEventHandler((event) => {
    if (event.type !== 'keydown') return true
    const pressed = event.key.toLowerCase()
    const ctrl = event.ctrlKey && !event.altKey && !event.metaKey
    if ((ctrl && pressed === 'v') || (event.shiftKey && pressed === 'insert')) return false
    if (ctrl && pressed === 'c' && (event.shiftKey || term.hasSelection())) {
      copySelection(term)
      return false
    }
    return true
  })
  host.addEventListener(
    'paste',
    (event) => {
      const items = [...(event.clipboardData?.items ?? [])]
      const image = items.find((item) => item.kind === 'file' && item.type.startsWith('image/'))
      if (image === undefined) return
      // A picture (alone, or with text a screenshot tool adds): ours to handle; xterm would paste only the text.
      event.preventDefault()
      event.stopImmediatePropagation()
      const file = image.getAsFile()
      if (file !== null) pasteImage(key, file)
    },
    true,
  )
  // Right-click pastes, as in Windows Terminal, when nothing is selected; with a selection it copies.
  host.addEventListener('contextmenu', (event) => {
    event.preventDefault()
    if (term.hasSelection()) copySelection(term)
    else if (navigator.clipboard?.readText) navigator.clipboard.readText().then((text) => text && term.paste(text)).catch(() => {})
  })
  let last = ''
  /** Fits the terminal to its box and tells OpenCode the size; `force` tells it even when unchanged. */
  const resize = (force) => {
    if (host.clientWidth === 0 || host.clientHeight === 0) return
    try {
      fit.fit()
    } catch {
      return
    }
    const size = `${term.cols}x${term.rows}`
    if (size === last && force !== true) return
    last = size
    send('ptyResize', { id: key, cols: term.cols, rows: term.rows })
  }
  new ResizeObserver(() => resize()).observe(host)
  /*
   * `running`: OpenCode's screen runs in the terminal. `up`: OpenCode 2's server answers - all the web page needs; the
   * screen is started on it only when the terminal is looked at.
   */
  const entry = { term, fit, host, side, toggle, notice, resize, running: false, up: false, web, viewToggle, view: 'terminal', webUrl: undefined, pane, sound }
  terminals[key] = entry
  drawSound(entry)
  requestAnimationFrame(resize)
  return entry
}

/**
 * The view tabs open in: OpenCode's web page unless the terminal was chosen, remembered for the window - whoever
 * prefers one wants it in every tab. OpenCode 1.x has no web page; those tabs show the terminal whatever this says.
 */
function preferredView() {
  try {
    return localStorage.getItem('fire-open-code:view') === 'terminal' ? 'terminal' : 'web'
  } catch {
    return 'web'
  }
}

/** The mode and accent a tab's OpenCode web page is drawn in: the window's mode, the codebase's accent (opencode-web-theme.js). */
function openCodeWebTheme(key) {
  const project = model.projects.find((p) => p.id === projectOf(key))
  return { scheme: document.documentElement.classList.contains('dark') ? 'dark' : 'light', accent: accentOf(project), muted: soundsMuted() }
}

// ---- OpenCode's sounds and its own preferences ----

/** Mutes every sound OpenCode's web pages make (a reply finished, a question, an error), in every chat. Remembered. */
function soundsMuted() {
  try {
    return localStorage.getItem('fire-open-code:muted') === '1'
  } catch {
    return false
  }
}

function setSoundsMuted(muted) {
  try {
    localStorage.setItem('fire-open-code:muted', muted ? '1' : '0')
  } catch {
    /* private mode: not remembered */
  }
  for (const entry of Object.values(terminals)) {
    drawSound(entry)
    const frame = entry.web.querySelector('iframe')
    if (frame !== null) sendOpenCodeWebTheme(frame)
  }
}

function drawSound(entry) {
  const muted = soundsMuted()
  entry.sound.innerHTML = svg(muted ? ICONS.soundOff : ICONS.soundOn)
  entry.sound.title = muted ? 'OpenCode' + String.fromCharCode(8217) + 's sounds are muted' : 'OpenCode' + String.fromCharCode(8217) + 's sounds: mute them, or choose which play'
  entry.sound.setAttribute('aria-label', entry.sound.title)
}

function showSoundMenu(key, anchor) {
  closeMenu()
  const muted = soundsMuted()
  const item = (icon, label, title, action) =>
    el(
      'button',
      {
        title,
        onclick: () => {
          closeMenu()
          action()
        },
      },
      el('span', { html: svg(icon) }),
      label,
    )
  const web = terminals[key]?.webUrl !== undefined
  const menu = el(
    'div',
    { class: 'menu', role: 'menu' },
    muted
      ? item(ICONS.soundOn, 'Unmute OpenCode' + String.fromCharCode(8217) + 's sounds', 'In every chat', () => setSoundsMuted(false))
      : item(ICONS.soundOff, 'Mute OpenCode' + String.fromCharCode(8217) + 's sounds', 'In every chat', () => setSoundsMuted(true)),
    web
      ? item(ICONS.settings, 'Choose sounds and notifications' + String.fromCharCode(8230), 'OpenCode' + String.fromCharCode(8217) + 's own settings: which events make a sound, and which one. Kept for every chat.', () => openWebSettings(key))
      : null,
  )
  document.body.append(menu)
  const at = anchor.getBoundingClientRect()
  const box = menu.getBoundingClientRect()
  menu.style.left = `${Math.max(8, Math.min(at.left, innerWidth - box.width - 8))}px`
  menu.style.top = `${at.bottom + 4}px`
  dismissOnOutside(menu)
}

function openWebSettings(key) {
  setView(key, 'web', false)
  const frame = terminals[key]?.web.querySelector('iframe')
  if (!frame?.contentWindow) return
  frame.focus()
  frame.contentWindow.postMessage({ fireOpenCodeSettings: true }, new URL(frame.src).origin)
}

/** OpenCode's own preferences, by its storage key: every tab's page starts with them (opencode-web-theme.js `KEPT`). */
const KEPT_PREFERENCES = ['settings.v3', 'opencode.global.dat:language']

function keptPreferences() {
  const kept = {}
  for (const key of KEPT_PREFERENCES) {
    try {
      const value = localStorage.getItem('fire-open-code:web:' + key)
      if (value !== null) kept[key] = value
    } catch {
      /* private mode: OpenCode's defaults */
    }
  }
  return kept
}

/**
 * A picture given to a tab's OpenCode web page: the chat's page asks its host whether the model shown there can see it
 * (`opencodePasteImage`, handleOpenCodePasteImage in core), and `__oc.webPicture` gives the page the answer.
 */
window.addEventListener('message', (event) => {
  const asked = event.data?.fireOpenCodePicture
  if (asked === undefined || asked === null || typeof asked !== 'object') return
  const frame = [...document.querySelectorAll('.oc-web iframe')].find((f) => f.contentWindow === event.source)
  if (frame === undefined || !sameOrigin(frame.src, event.origin)) return
  const key = frame.closest('.pane')?.dataset.id
  if (key === undefined || typeof asked.id !== 'string' || typeof asked.image !== 'string' || typeof asked.mediaType !== 'string') return
  const ask = { source: 'sun', ask: 'opencodePasteImage', image: asked.image, mediaType: asked.mediaType, web: { id: asked.id, model: String(asked.model ?? '') } }
  const page = document.querySelector(`.pane[data-id="${key}"] .oc-side iframe`)
  if (page?.contentWindow && page.dataset.ready === 'true') page.contentWindow.postMessage(ask, new URL(model.urls[key]).origin)
  else {
    // The chat's page was put away while idle: it is loaded again and asked. OpenCode's page waits for the answer.
    pendingAsks[key] = ask
    deliverPendingAsk(key)
  }
})

/** A chart or diagram to save from a tab's OpenCode web page: Windows' Save dialog, as for a picture in the panel. */
window.addEventListener('message', (event) => {
  const asked = event.data?.fireOpenCodeSave
  if (asked === undefined || asked === null || typeof asked !== 'object') return
  const frame = [...document.querySelectorAll('.oc-web iframe')].find((f) => f.contentWindow === event.source)
  if (frame === undefined || !sameOrigin(frame.src, event.origin)) return
  const key = frame.closest('.pane')?.dataset.id
  if (key === undefined || typeof asked.name !== 'string' || typeof asked.base64 !== 'string' || !/\.(png|svg)$/.test(asked.name)) return
  send('saveFile', { id: key, requestId: 'opencode-web', name: asked.name.slice(0, 120), data: asked.base64 })
})

/**
 * `#` or `@` typed in a tab's OpenCode web page: the chat's page answers with its specialists, or the other codebases and
 * their files (`opencodeSuggest`), and `__oc.suggestions` gives the page the list.
 */
window.addEventListener('message', (event) => {
  const asked = event.data?.fireOpenCodeSuggest
  if (asked === undefined || asked === null || typeof asked !== 'object') return
  const frame = [...document.querySelectorAll('.oc-web iframe')].find((f) => f.contentWindow === event.source)
  if (frame === undefined || !sameOrigin(frame.src, event.origin)) return
  const key = frame.closest('.pane')?.dataset.id
  if (key === undefined || typeof asked.id !== 'string' || typeof asked.query !== 'string' || (asked.kind !== '#' && asked.kind !== '@')) return
  const ask = { source: 'sun', ask: 'opencodeSuggest', id: asked.id, kind: asked.kind, query: asked.query.slice(0, 300) }
  const page = document.querySelector(`.pane[data-id="${key}"] .oc-side iframe`)
  if (page?.contentWindow && page.dataset.ready === 'true') page.contentWindow.postMessage(ask, new URL(model.urls[key]).origin)
  else if (pendingAsks[key] === undefined || pendingAsks[key].ask === 'opencodeSuggest') {
    // Put away while idle: loaded again, and asked the latest. Anything else already waiting for it comes first.
    pendingAsks[key] = ask
    deliverPendingAsk(key)
  }
})

window.addEventListener('message', (event) => {
  const kept = event.data?.fireOpenCodeKept
  if (kept === undefined || kept === null || typeof kept !== 'object') return
  const frame = [...document.querySelectorAll('.oc-web iframe')].find((f) => f.contentWindow === event.source)
  if (frame === undefined || !sameOrigin(frame.src, event.origin)) return
  if (!KEPT_PREFERENCES.includes(kept.key) || typeof kept.value !== 'string' || kept.value.length > 200_000) return
  try {
    localStorage.setItem('fire-open-code:web:' + kept.key, kept.value)
  } catch {
    /* full or private: this tab only */
  }
})

/** A frame for a tab's OpenCode web page, named with the theme opencode-web-theme.js reads inside it before it draws. */
function webFrame(key, url) {
  const frame = el('iframe', { title: 'OpenCode', allow: 'clipboard-read; clipboard-write', referrerpolicy: 'no-referrer' })
  frame.name = 'fire-open-code-theme:' + JSON.stringify({ ...openCodeWebTheme(key), kept: keptPreferences() })
  frame.dataset.theme = JSON.stringify(openCodeWebTheme(key))
  frame.dataset.ocWeb = ''
  frame.src = url
  return frame
}

/** Tells an open OpenCode web page the window's mode or accent changed (shell.js applyAppearance). */
function sendOpenCodeWebTheme(frame) {
  const key = frame.closest('.pane')?.dataset.id
  if (key === undefined || frame.contentWindow === null) return
  const theme = openCodeWebTheme(key)
  const text = JSON.stringify(theme)
  if (frame.dataset.theme === text) return
  frame.dataset.theme = text
  // For a page not started yet; one already running follows the message below, its mode included.
  frame.name = 'fire-open-code-theme:' + JSON.stringify({ ...theme, kept: keptPreferences() })
  try {
    frame.contentWindow.postMessage({ fireOpenCodeTheme: theme }, new URL(frame.src).origin)
  } catch {
    /* not loaded yet: it reads its name when it starts */
  }
}

/** Terminal or web page in one tab. A terminal once opened keeps running underneath, so switching back loses nothing. */
function setView(key, view, remember = true) {
  const entry = terminals[key]
  if (entry === undefined) return
  entry.view = view
  if (remember) {
    try {
      localStorage.setItem('fire-open-code:view', view)
    } catch {
      /* private mode: this tab only */
    }
  }
  entry.pane.classList.toggle('oc-web-on', view === 'web')
  entry.viewToggle.textContent = view === 'web' ? 'Terminal' : 'Web'
  if (view === 'terminal') {
    if (entry.up && !entry.running) {
      // OpenCode 2: its screen is started the first time the terminal is looked at.
      showNotice(key, 'Opening OpenCode' + String.fromCharCode(8217) + 's terminal' + String.fromCharCode(8230))
      send('ptyOpen', { id: key })
    }
    requestAnimationFrame(() => {
      entry.resize(true)
      if (key === model.active) entry.term.focus()
    })
    return
  }
  showNotice(key, '')
  if (entry.webUrl !== undefined) {
    entry.web.querySelector('iframe')?.focus()
    return
  }
  // Fire Code asks the tab's host which conversation to open; the answer comes back as opencodeWeb.
  entry.web.replaceChildren(el('div', { class: 'oc-web-wait', text: 'Opening OpenCode' + String.fromCharCode(8217) + 's web page' + String.fromCharCode(8230) }))
  if (entry.up || entry.running) send('openCodeWeb', { id: key })
}

/**
 * OpenCode redraws its screen many times a second and hides the cursor around each redraw (CSI ?25l ... ?25h). xterm.js
 * paints every hide, so the cursor flickered all the time, typing included. A hide is held back until the output burst
 * that carries it has been drawn: shown again by then, nothing changes; still hidden, it is applied. Windows Terminal
 * looks steady for the same reason - it draws once per frame, not once per sequence.
 */
function steadyCursor(term) {
  let held = false
  let applying = false
  let timer
  term.parser.registerCsiHandler({ prefix: '?', final: 'l' }, (params) => {
    if (applying || params.length !== 1 || params[0] !== 25) return false
    held = true
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (!held) return
      held = false
      applying = true
      term.write('\x1b[?25l', () => {
        applying = false
      })
    }, 60)
    return true
  })
  term.parser.registerCsiHandler({ prefix: '?', final: 'h' }, (params) => {
    if (params.length === 1 && params[0] === 25) held = false
    return false
  })
}

/** Copies the terminal's selection: the clipboard API where the page has it, else the copy command on a scratch box. */
function copySelection(term) {
  const text = term.getSelection()
  if (text.length === 0) return
  const fallback = () => {
    const box = el('textarea', { style: 'position:fixed;left:-9999px;top:0' })
    box.value = text
    document.body.append(box)
    box.select()
    try {
      document.execCommand('copy')
    } finally {
      box.remove()
      term.focus()
    }
  }
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).catch(fallback)
  else fallback()
  term.clearSelection()
}

/** Pictures larger than this are not pasted: OpenCode would send it to the model whole. */
const PASTE_IMAGE_LIMIT = 20 * 1024 * 1024

/**
 * A picture pasted into OpenCode: the chat's page hands it to its host, which saves it and answers with what to paste
 * - the file's path (OpenCode attaches it) or, when OpenCode's model cannot see pictures, a line for `look_at_image`
 * (the vision model reads it). The answer arrives as `opencodePaste` (shell.js) and goes in as a paste.
 */
function pasteImage(key, file) {
  if (file.size > PASTE_IMAGE_LIMIT) {
    showNotice(key, 'That picture is too large to paste (over 20 MB).')
    setTimeout(() => showNotice(key, ''), 5000)
    return
  }
  const reader = new FileReader()
  reader.onload = () => {
    const url = String(reader.result)
    const comma = url.indexOf(',')
    if (comma < 0) return
    showNotice(key, 'Pasting the picture…')
    pendingAsks[key] = { ask: 'opencodePasteImage', image: url.slice(comma + 1), mediaType: file.type || 'image/png' }
    deliverPendingAsk(key)
  }
  reader.readAsDataURL(file)
}

/**
 * One Light Code panel for the whole window, not one per chat: open or closed everywhere at once, always showing the
 * chat on screen (each chat's page stays loaded in its own tab, so nothing reloads when switching). Remembered.
 */
let sideOpen = (() => {
  try {
    return localStorage.getItem('fire-open-code:side-open') === '1'
  } catch {
    return false
  }
})()

function setSideOpen(open) {
  sideOpen = open
  try {
    localStorage.setItem('fire-open-code:side-open', open ? '1' : '0')
  } catch {
    // Not remembered; it still applies now.
  }
  for (const [key, entry] of Object.entries(terminals)) {
    const pane = $(`.pane[data-id="${key}"]`)
    if (pane === null) continue
    pane.classList.toggle('oc-side-open', open)
    requestAnimationFrame(() => entry.resize())
  }
}

function showNotice(key, text, action) {
  const entry = terminals[key]
  if (entry === undefined) return
  entry.notice.replaceChildren(el('span', { text }), action ?? null)
  entry.notice.hidden = text.length === 0
}

window.__oc = {
  /** Where the chat's Fire Code page goes: the side panel. */
  frameParent(pane, key) {
    return terminalFor(pane, key).side
  },
  /** What `opencodePaste` from a chat's page puts into its OpenCode: a paste, as if typed in one go. */
  paste(key, text, error) {
    const entry = terminals[key]
    if (entry === undefined) return
    if (typeof error === 'string' && error.length > 0) {
      showNotice(key, error)
      setTimeout(() => showNotice(key, ''), 6000)
      return
    }
    showNotice(key, '')
    if (text.length > 0) entry.term.paste(text)
    entry.term.focus()
  },
  /** The host's answer about a picture given to OpenCode's web page: attach it there, or the line to put in the box. */
  webPicture(key, data) {
    const frame = terminals[key]?.web.querySelector('iframe')
    if (typeof data.opencodePasteError === 'string') {
      showNotice(key, data.opencodePasteError)
      setTimeout(() => showNotice(key, ''), 8000)
    }
    if (!frame?.contentWindow) return
    const text = typeof data.opencodePaste === 'string' ? data.opencodePaste.slice(0, 2000) : ''
    frame.contentWindow.postMessage({ fireOpenCodePicture: { id: data.opencodePasteFor, text, native: data.native === true } }, new URL(frame.src).origin)
  },
  /** How a save from OpenCode's web page went; nothing to say when the dialog was closed. */
  pictureSaved(key, path, error) {
    if (typeof path !== 'string' && typeof error !== 'string') return
    showNotice(key, typeof error === 'string' ? error : 'Saved to ' + path)
    setTimeout(() => showNotice(key, ''), 6000)
  },
  /** Specialists or codebases for the list in OpenCode's web page. */
  suggestions(key, answer) {
    const frame = terminals[key]?.web.querySelector('iframe')
    if (!frame?.contentWindow || answer === null || typeof answer !== 'object' || typeof answer.id !== 'string' || !Array.isArray(answer.items)) return
    const items = answer.items
      .filter((item) => typeof item?.value === 'string')
      .slice(0, 50)
      .map((item) => ({ value: item.value.slice(0, 500), note: typeof item.note === 'string' ? item.note.slice(0, 200) : '' }))
    frame.contentWindow.postMessage({ fireOpenCodeSuggestions: { id: answer.id, items } }, new URL(frame.src).origin)
  },
  /** Called for every pane on each render: keep its terminal, and say when the agent is not running. */
  pane(pane, key, status) {
    const entry = terminalFor(pane, key)
    if (pane.classList.contains('oc-side-open') !== sideOpen) {
      pane.classList.toggle('oc-side-open', sideOpen)
      requestAnimationFrame(() => entry.resize())
    }
    if (status.phase === 'sleeping' || status.phase === 'stopped' || status.phase === 'failed') {
      // Its OpenCode ended with it: the next start says when it is up again.
      entry.up = false
      entry.running = false
    }
    if (key === model.active && key !== shownKey) {
      /*
       * A tab just came on screen: typing goes to its OpenCode, and the terminal is fitted to the window again and
       * OpenCode told the size even if unchanged - it may have been started, or restarted, at another size while out of
       * sight, which left it drawing in part of the window. Only on a change of tab: taking the focus on every render
       * pulled it out of the box being typed in elsewhere.
       */
      shownKey = key
      requestAnimationFrame(() => {
        entry.resize(true)
        if (!pane.classList.contains('oc-side-open') && document.activeElement?.tagName !== 'INPUT') (entry.view === 'web' ? entry.web.querySelector('iframe') : entry.term)?.focus()
      })
    }
    if (status.phase === 'starting' && !entry.running && !entry.up) showNotice(key, 'Starting OpenCode…')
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
    if (entry.up) {
      // OpenCode 2's screen, started because the terminal is looked at: the web page is unchanged.
      entry.resize(true)
      if (m.id === model.active && entry.view === 'terminal') entry.term.focus()
      return
    }
    // A new OpenCode has a new server and port: the old web page points at nothing now.
    entry.webUrl = undefined
    entry.web.replaceChildren()
    if (entry.view === 'web' || preferredView() === 'web') setView(m.id, 'web', false)
    // A new OpenCode starts at the console's default size: tell it this window's, even if the terminal has not changed.
    entry.resize(true)
    if (m.id === model.active) entry.term.focus()
  },
  /** OpenCode 2's server for this tab answers: show its web page, or start its screen when the terminal is preferred. */
  opencodeUp(m) {
    const entry = terminals[m.id]
    if (entry === undefined) return
    entry.up = true
    entry.running = false
    showNotice(m.id, '')
    // A new server has a new address: the old web page points at nothing now.
    entry.webUrl = undefined
    entry.web.replaceChildren()
    setView(m.id, preferredView(), false)
  },
  ptyExited(m) {
    const entry = terminals[m.id]
    if (entry === undefined) return
    entry.running = false
    if (entry.up && entry.view === 'web') return
    showNotice(m.id, `OpenCode ended (exit code ${m.code}).`, el('button', { text: 'Start OpenCode again', onclick: () => send('ptyRestart', { id: m.id }) }))
  },
  opencodeWeb(m) {
    const entry = terminals[m.id]
    if (entry === undefined) return
    if (typeof m.url !== 'string' && m.unsupported === true) {
      // OpenCode 1.x: no web page to show. The terminal, without changing what other tabs open in.
      entry.web.replaceChildren()
      entry.viewToggle.hidden = true
      setView(m.id, 'terminal', false)
      return
    }
    if (typeof m.url !== 'string') {
      entry.web.replaceChildren(
        el('div', { class: 'oc-web-wait' }, el('span', { text: String(m.error ?? 'OpenCode' + String.fromCharCode(8217) + 's web page is not available.') }), el('button', { text: 'Back to the terminal', onclick: () => setView(m.id, 'terminal') })),
      )
      return
    }
    entry.webUrl = m.url
    const frame = webFrame(m.id, m.url)
    entry.web.replaceChildren(frame)
    if (m.id === model.active && entry.view === 'web') requestAnimationFrame(() => frame.focus())
  },
  opencodeApproval(m) {
    // One of Fire Code's tools waits for a yes: open the panel holding the card, on this chat.
    if (m.id !== model.active) select(m.id)
    setSideOpen(true)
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
    intro.textContent = 'Add the folders you work in. Each opens your own OpenCode, with Fire Code' + String.fromCharCode(8217) + 's tools, skills and settings behind it, and keeps working while you look at another.'
  }
}
renderFireCodeOffer()
document.title = model.appName
