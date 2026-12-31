// Fire Code — the sidebar, the panes and the dialogs.
//
// Plain DOM, no framework: this page has to be on screen in the first frame, and the heavy UI is
// the chat inside each pane, which is the Light Code UI served by that codebase's own host.
//
// Talks to the Rust side through `window.ipc.postMessage` (commands) and `window.__sun.receive`
// (state). Every chat pane talks to it through `postMessage`, saying only a state word or a
// shortcut — see apps/host/src/client/main.tsx.
'use strict'

const $ = (selector, root = document) => root.querySelector(selector)
/*
 * `append`, `prepend` and `replaceChildren` write a null child as the text "null". Helpers here return null for
 * "nothing to show", and one passed straight through put "null" and "nullnull" beside the + button (reported), so
 * the three skip absent children everywhere on this page rather than at each call.
 */
for (const proto of [Element.prototype, DocumentFragment.prototype]) {
  for (const name of ['append', 'prepend', 'replaceChildren']) {
    const original = proto[name]
    proto[name] = function (...kids) {
      return original.apply(this, kids.filter((k) => k !== null && k !== undefined && k !== false))
    }
  }
}
const el = (tag, props = {}, ...children) => {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue
    if (key === 'class') node.className = value
    else if (key === 'text') node.textContent = value
    else if (key === 'html') node.innerHTML = value
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else if (key === 'style') node.style.cssText = value
    else node.setAttribute(key, value === true ? '' : value)
  }
  for (const child of children.flat()) if (child !== undefined && child !== null && child !== false) node.append(child)
  return node
}
/**
 * Disables a control and says why when hovered; `reason` undefined enables it again with its own title.
 * Asked for: a greyed control should tell you why. Its own title is remembered on first use.
 */
function why(node, reason) {
  if (node.dataset.enabledTitle === undefined) node.dataset.enabledTitle = node.getAttribute('title') ?? ''
  node.disabled = reason !== undefined
  if (reason !== undefined) node.title = reason
  else if (node.dataset.enabledTitle !== '') node.title = node.dataset.enabledTitle
  else node.removeAttribute('title')
  return node
}
const COG = '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>'
const svg = (paths, extra = '') =>
  paths === 'cog' ? `<svg viewBox="0 0 24 24" class="cog" ${extra}>${COG}</svg>` :
  paths === 'key24' ? `<svg viewBox="0 0 24 24" class="cog" ${extra}><circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></svg>` : `<svg viewBox="0 0 16 16" ${extra}>${paths}</svg>`
const ICONS = {
  soundOn: '<path d="M2.25 6.25v3.5h2.25L7.75 12.5v-9L4.5 6.25z"/><path d="M10.25 6a2.75 2.75 0 0 1 0 4M12 4.25a5.25 5.25 0 0 1 0 7.5"/>',
  soundOff: '<path d="M2.25 6.25v3.5h2.25L7.75 12.5v-9L4.5 6.25z"/><path d="m10.5 6.25 3.5 3.5M14 6.25l-3.5 3.5"/>',
  clock: '<circle cx="8" cy="8" r="5.75"/><path d="M8 4.75V8l2.25 1.5"/>',
  folder: '<path d="M1.75 4.25c0-.83.67-1.5 1.5-1.5h3l1.5 1.75h5c.83 0 1.5.67 1.5 1.5v5.75c0 .83-.67 1.5-1.5 1.5h-9.5c-.83 0-1.5-.67-1.5-1.5z"/>',
  moon: '<path d="M13.25 9.6A5.5 5.5 0 0 1 6.4 2.75a5.5 5.5 0 1 0 6.85 6.85z"/>',
  pin: '<path d="M9.75 1.75 14.25 6.25 11.5 7.5 8.5 10.5 8.75 13 3 7.25 5.5 7.5 8.5 4.5z"/><path d="m5.75 10.25-4 4"/>',
  vscode: '<path d="m11.5 1.75 2.75 1.3v9.9l-2.75 1.3L4.6 9.6 2.25 11.4 1.75 11V5l.5-.4L4.6 6.4zM11.5 5.1 7.6 8l3.9 2.9z"/>',
  // A JetBrains IDE (IntelliJ IDEA, PyCharm): a square with an underscore, as their logos are.
  jetbrains: '<path fill-rule="evenodd" d="M2 2h12v12H2zm1.25 1.25v9.5h9.5v-9.5zM4.5 10.25h4.25v1.25H4.5z"/>',
  explorer: '<path d="M1.75 4.25c0-.83.67-1.5 1.5-1.5h3l1.5 1.75h5c.83 0 1.5.67 1.5 1.5v5.75c0 .83-.67 1.5-1.5 1.5h-9.5c-.83 0-1.5-.67-1.5-1.5z"/>',
  restart: '<path d="M13.25 8a5.25 5.25 0 1 1-1.54-3.71"/><path d="M13.25 2.25v3h-3"/>',
  sleep: '<path d="M13.25 9.6A5.5 5.5 0 0 1 6.4 2.75a5.5 5.5 0 1 0 6.85 6.85z"/>',
  play: '<path d="M5 3.25v9.5L12.75 8z"/>',
  settings: 'cog',
  rename: '<path d="M10.5 2.75 13.25 5.5 5.5 13.25H2.75V10.5z"/>',
  log: '<path d="M3.75 1.75h6l2.5 2.5v10H3.75z"/><path d="M6 7h4M6 9.5h4M6 12h2.5"/>',
  remove: '<path d="M2.75 4.25h10.5M6.25 4.25V2.75h3.5v1.5M4.25 4.25l.6 9h6.3l.6-9"/>',
  check: '<path d="m3.5 8.25 3 3 6-6.5"/>',
  info: '<circle cx="8" cy="8" r="6.25"/><path d="M8 7.25v4M8 5v.01"/>',
  key: 'key24',
  sun: '<circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.06 1.06M11.54 11.54l1.06 1.06M3.4 12.6l1.06-1.06M11.54 4.46l1.06-1.06"/>',
  link: '<path d="M6.75 9.25a3 3 0 0 0 4.24 0l2-2a3 3 0 0 0-4.24-4.24l-.75.75"/><path d="M9.25 6.75a3 3 0 0 0-4.24 0l-2 2a3 3 0 0 0 4.24 4.24l.75-.75"/>',
  copy: '<rect x="5.25" y="5.25" width="8.5" height="8.5" rx="1.5"/><path d="M10.75 5.25v-1.5c0-.83-.67-1.5-1.5-1.5h-5.5c-.83 0-1.5.67-1.5 1.5v5.5c0 .83.67 1.5 1.5 1.5h1.5"/>',
  plus: '<path d="M8 3.5v9M3.5 8h9"/>',
  close: '<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>',
  bolt: '<path d="M9 1.75 3.25 9h4.25L7 14.25 12.75 7H8.5z"/>',
  flask: '<path d="M6.25 1.75h3.5M6.75 1.75v4L3 12.6c-.5.9.15 1.65 1.1 1.65h7.8c.95 0 1.6-.75 1.1-1.65L9.25 5.75v-4"/><path d="M4.6 9.75h6.8"/>',
  up: '<path d="M8 12.5v-9M4.5 7 8 3.5 11.5 7"/>',
  team: '<circle cx="5.5" cy="5.5" r="2"/><circle cx="11" cy="6" r="1.75"/><path d="M1.75 13c0-2.25 1.75-3.75 3.75-3.75S9.25 10.75 9.25 13M9.5 9.5c.5-.25 1-.35 1.5-.35 1.75 0 3.25 1.3 3.25 3.35"/>',
  push: '<circle cx="8" cy="11" r="2.25"/><path d="M8 8.75V2.5M5.5 5 8 2.5 10.5 5"/>',
  pull: '<path d="M8 2.5v7M5 6.5l3 3 3-3M3 12.5h10"/>',
  alert: '<path d="M8 1.75 14.5 13.5h-13z"/><path d="M8 6.25v3.5M8 11.6v.01"/>',
  archive: '<rect x="1.75" y="2.75" width="12.5" height="3" rx=".75"/><path d="M2.75 5.75v6.75c0 .41.34.75.75.75h9c.41 0 .75-.34.75-.75V5.75M6.5 8.5h3"/>',
}

// ─── Bridge to Rust ──────────────────────────────────────────────────────────

const send = (cmd, args = {}) => window.ipc.postMessage(JSON.stringify({ cmd, ...args }))

/** Fire Open Code's scripts: xterm.js, its fit addon, then opencode.js, in order. Served only in that edition. */
function loadOpenCode() {
  if (document.querySelector('script[data-oc]') !== null) return
  document.head.append(el('link', { rel: 'stylesheet', href: 'vendor/xterm.css' }))
  const chain = ['vendor/xterm.js', 'vendor/addon-fit.js', 'opencode.js']
  const next = () => {
    const src = chain.shift()
    if (src === undefined) return renderPanes()
    const script = el('script', { src })
    script.dataset.oc = ''
    script.onload = next
    document.head.append(script)
  }
  next()
}

const model = {
  projects: [],
  statuses: {},
  urls: {},
  settings: {},
  /** The chat on screen: a codebase id for its first chat, `<id>~<n>` for the others. */
  active: undefined,
  /** The chat last open in each codebase, so clicking the codebase returns to it. */
  lastChat: {},
  version: '',
  hasSource: false,
  dataFolder: '',
  totalMemory: 0,
  /** Git counts for JupyterHub codebases, reported by their own host: the repository is on the hub. */
  hubGit: {},
}

window.__sun = {
  receive(message) {
    const handler = HANDLERS[message.type]
    if (handler !== undefined) handler(message)
  },
  // For shell.test.ts: the branch label rule, held to the same cases as Light Code's.
  branchLabel: (name) => branchLabel(name),
}

const HANDLERS = {
  /** Each chat's acceptance tests, as its last look found them: for the pill in the tab bar. */
  acceptance(m) {
    model.acceptance = m.summaries ?? {}
    renderTabs()
  },
  init(m) {
    Object.assign(model, {
      projects: m.projects,
      settings: m.settings,
      version: m.version,
      hasSource: m.hasSource,
      dataFolder: m.dataFolder,
      openCode: m.openCode === true,
      fireCodeOffer: Array.isArray(m.fireCode?.available) ? m.fireCode.available : [],
      appName: m.appName ?? 'Fire Code',
    })
    // Fire Open Code: OpenCode's terminal tabs (opencode.js), loaded only in that edition.
    if (model.openCode) loadOpenCode()
    // Its dark theme takes OpenCode's own greys (shell.css `.open-code.dark`), so the shell and the terminal read as one.
    document.documentElement.classList.toggle('open-code', model.openCode)
    if (model.openCode) send('openCodeProgram')
    // One shell, two names: the sidebar and the page title say which app this is.
    document.title = model.appName
    for (const node of document.querySelectorAll('.brand-name')) node.textContent = model.appName
    applySidebar()
    applyAppearance()
    renderList()
    renderEmpty()
  },
  projects(m) {
    model.projects = m.projects
    renderTabs()
    renderList()
    renderEmpty()
    renderPanes()
    // A codebase's own accent may have changed; each pane is told what it now is.
    for (const frame of document.querySelectorAll('.pane iframe')) sendAppearance(frame)
  },
  status(m) {
    // Memory changes every few seconds; only a change of state redraws the list, so a rename or a
    // drag in progress is never interrupted by the meter.
    const shape = (all) => JSON.stringify(Object.entries(all).map(([id, s]) => [id, s.phase, s.agent, s.unread, s.error, s.preparing === true]))
    const changed = shape(m.statuses) !== shape(model.statuses)
    model.statuses = m.statuses
    model.totalMemory = m.totalMemory
    if (changed && !busyEditing()) renderList()
    if (changed) renderPanes()
    if (changed) renderTabs()
    renderMemory()
  },
  branches(m) {
    if (openModal?.kind === 'branch' && openModal.project === m.id) openModal.fill?.(m)
  },
  branchFailed(m) {
    if (openModal?.kind === 'branch' && openModal.project === m.id) openModal.fail?.(m.error)
    else notice(m.error, 'error')
  },
  branchCheck(m) {
    confirmCloseBranch(m)
  },
  url(m) {
    model.urls[m.id] = m.url
    renderPanes()
  },
  /** The chat Fire Code keeps ready (spare.rs): its page is loaded out of sight, so + only has to show it. */
  spare(m) {
    model.spare = typeof m.id === 'string' ? m.id : undefined
    renderPanes()
  },
  unload(m) {
    delete model.urls[m.id]
    parked.delete(m.id)
    const frame = $(`.pane[data-id="${m.id}"] iframe:not([data-oc-web])`)
    if (frame !== null) frame.remove()
    renderPanes()
  },
  removed(m) {
    // A codebase takes all its chats with it; a chat key takes only itself.
    const gone = (key) => key === m.id || (!m.id.includes('~') && projectOf(key) === m.id)
    for (const key of Object.keys(model.urls)) if (gone(key)) delete model.urls[key]
    for (const pane of panes.querySelectorAll('.pane')) if (gone(pane.dataset.id)) pane.remove()
    if (model.lastChat[projectOf(m.id)] === m.id) delete model.lastChat[projectOf(m.id)]
    if (model.active !== undefined && gone(model.active)) {
      model.active = undefined
      const next = model.projects.find((p) => p.id !== m.id)
      if (next !== undefined) openProject(next.id)
    }
    renderEmpty()
    renderTabs()
  },
  select(m) {
    // A branch chat being opened: its dialog closes once the chat is there.
    if (openModal?.kind === 'branch' && openModal.waiting === true && projectOf(m.id) === openModal.project) closeModal()
    // The tab + opened, if a strategy is being carried to it.
    if (carry !== undefined && projectOf(m.id) === carry.project && !carry.known.has(m.id) && carry.to === undefined) {
      carry.to = m.id
      deliverCarry()
    }
    model.active = m.id
    model.lastChat[projectOf(m.id)] = m.id
    renderTabs()
    renderList()
    renderPanes()
    renderEmpty()
  },
  settings(m) {
    model.settings = m.settings
    applySidebar()
    applyAppearance()
    // The codebase tiles are drawn in the accent's family.
    if (!busyEditing()) renderList()
    if (openModal?.kind === 'settings') openModal.refresh()
  },
  folderPicked(m) {
    if (openModal?.onFolder !== undefined) openModal.onFolder(m)
  },
  configPicked(m) {
    if (openModal?.onConfigFile !== undefined) openModal.onConfigFile(m.path)
  },
  sources(m) {
    if (openModal?.onSources !== undefined) openModal.onSources(m)
  },
  addResult(m) {
    if (!m.ok) return notice(m.text, 'error')
    closeModal()
    model.active = m.id
    renderTabs()
    renderList()
    renderPanes()
  },
  notice(m) {
    notice(m.text, m.level)
  },
  credentials(m) {
    model.credentials = m.credentials
    model.pipe = m.pipe
    if (['credentials', 'environment', 'add', 'hub', 'setupImport'].includes(openModal?.kind)) openModal.refresh?.()
  },
  report(m) {
    if (openModal?.kind === 'report') openModal.show(m)
    else openReport(m)
  },
  reports(m) {
    if (openModal?.kind === 'reportList') openModal.list(m.reports)
  },
  fileSaved(m) {
    if (String(m.requestId).startsWith('agentic-report-')) {
      if (openModal?.kind === 'agenticReport') openModal.onSaved?.(m)
      return
    }
    if (m.requestId === 'opencode-web') {
      window.__oc?.pictureSaved(m.id, m.path, m.error)
      return
    }
    const frame = $(`.pane[data-id="${m.id}"] iframe:not([data-oc-web])`)
    const url = model.urls[m.id]
    if (frame?.contentWindow == null || url === undefined) return
    frame.contentWindow.postMessage({ source: 'sun', saved: { requestId: m.requestId, path: m.path, error: m.error } }, new URL(url).origin)
  },
  pathPicked(m) {
    const frame = $(`.pane[data-id="${m.id}"] iframe:not([data-oc-web])`)
    const url = model.urls[m.id]
    if (frame?.contentWindow == null || url === undefined) return
    frame.contentWindow.postMessage({ source: 'sun', picked: { purpose: m.purpose, path: m.path } }, new URL(url).origin)
  },
  instructions(m) {
    if (openModal?.kind === 'instructions' && openModal.projectId === m.id) openModal.onInstructions(typeof m.text === 'string' ? m.text : '')
  },
  instructionsSaved(m) {
    if (openModal?.kind === 'instructions' && openModal.projectId === m.id) openModal.onInstructionsSaved(m.ok === true, m.error)
    else if (m.ok !== true) notice(m.error || 'The instructions could not be saved.', 'error')
  },
  gitDone(m) {
    notice(m.text, m.ok ? 'info' : 'error')
    if (openModal?.kind === 'commit' && openModal.projectId === m.id) openModal.onGitDone(m.ok)
  },
  git(m) {
    const before = JSON.stringify(model.git ?? {})
    model.git = m.git ?? {}
    if (JSON.stringify(model.git) !== before && !busyEditing()) renderList()
  },
  prepareStatus(m) {
    model.prepare = m
    if (openModal?.kind === 'settings') openModal.refresh()
  },
  scriptStatus(m) {
    model.scriptStatus = m
    if (openModal?.kind === 'environment') openModal.refresh()
    if (openModal?.kind === 'settings') openModal.refresh()
  },
  scriptPicked(m) {
    if (openModal?.kind === 'environment') openModal.scriptPicked(m.path)
  },
  scriptRanWithAgents(m) {
    if (openModal?.kind === 'environment') openModal.saved({ ok: true, running: m.running, folders: undefined })
    else notice(`The startup script finished. ${m.running} agent${m.running === 1 ? ' is' : 's are'} still running with the environment from before — restart them from Settings → Environment.`)
  },
  environmentSaved(m) {
    if (openModal?.kind === 'environment') openModal.saved(m)
  },
  folderStatus(m) {
    if (openModal?.kind === 'environment') openModal.folders(m.folders)
  },
  envFolderPicked(m) {
    if (openModal?.kind === 'environment') openModal.picked(m.index, m.path)
  },
  opencodeProgram(m) {
    model.opencodeProgram = m
    // OpenCode 1 and 2 draw different colours; dark mode follows the one installed (shell.css `.oc-v1`).
    const v1 = typeof m.version === 'string' && /(^|v|\s)1\.\d/.test(m.version)
    if (document.documentElement.classList.contains('oc-v1') !== v1) {
      document.documentElement.classList.toggle('oc-v1', v1)
      applyAppearance()
    }
    if (openModal?.kind === 'settings') openModal.refresh()
  },
  credentialSaved() {
    if (openModal?.kind === 'credentials') openModal.saved()
  },
  importNeedsPassphrase(m) {
    if (openModal?.kind === 'credentials') openModal.askPassphrase(m.file)
  },
  jetbrainsPreview(m) {
    if (openModal?.kind === 'credentials') openModal.preview(m.items, 'importJetBrains', 'Keys found for Light Code in IntelliJ / PyCharm')
  },
  importPreview(m) {
    if (openModal?.kind === 'credentials') openModal.preview(m.items)
  },
  credentialError(m) {
    if (openModal?.kind === 'credentials') openModal.failed(m.text)
    else notice(m.text, 'error')
  },
  setupPreview(m) {
    openSetupImport(m.file, m.items)
  },
  setupFolderPicked(m) {
    if (openModal?.kind === 'setupImport') openModal.picked(m.index, m.path, m.added)
  },
  setupImported(m) {
    if (openModal?.kind === 'setupImport') closeModal()
    const added = [`Imported ${m.added} codebase${m.added === 1 ? '' : 's'}.`, ...(m.notes ?? [])].join(' ')
    if ((m.problems ?? []).length === 0) notice(added)
    else notice(`${added} Not imported: ${m.problems.join(' · ')}`, m.added === 0 ? 'error' : 'info')
  },
}

// ─── Appearance ──────────────────────────────────────────────────────────────
//
// Fire Code's theme and accent, applied here and handed to every chat pane, which follows them (see
// apps/host/src/client/main.tsx). Role colours stay each pane's own.

const ACCENTS = ['#f26b1d', '#f59e0b', '#e11d48', '#db2777', '#9333ea', '#4f46e5', '#2563eb', '#0891b2', '#0d9488', '#16a34a', '#64748b']
const DEFAULT_ACCENT = '#f26b1d'
const darkQuery = matchMedia('(prefers-color-scheme: dark)')
/**
 * Fire Open Code's accent until one is chosen: OpenCode's own (blue for OpenCode 2, peach for 1.x), so the window, the
 * Light Code panel and OpenCode's web page start as one. A chosen accent then applies to all of them, in light and dark.
 */
const defaultAccent = () => (model.openCode ? (document.documentElement.classList.contains('oc-v1') ? '#fab283' : '#3b5cf6') : DEFAULT_ACCENT)

const validHex = (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const mix = (hex, target, amount) => {
  const t = target === 'white' ? 255 : 0
  const to = (c) => Math.round(c + (t - c) * amount).toString(16).padStart(2, '0')
  return '#' + rgb(hex).map(to).join('')
}
const appearance = () => ({
  theme: ['system', 'light', 'dark'].includes(model.settings.theme) ? model.settings.theme : 'system',
  accent: validHex(model.settings.accent) ? model.settings.accent.toLowerCase() : defaultAccent(),
  // Fonts chosen in any chat's Appearance tab, for every chat.
  font: model.settings.font !== null && typeof model.settings.font === 'object' ? model.settings.font : {},
})

function applyAppearance() {
  const { theme, accent } = appearance()
  const dark = theme === 'dark' || (theme === 'system' && darkQuery.matches)
  const root = document.documentElement
  root.classList.toggle('dark', dark)
  // A touch lighter on dark, where the same colour reads as heavier.
  const base = dark ? mix(accent, 'white', 0.18) : accent
  const [r, g, b] = rgb(base)
  root.style.setProperty('--accent', base)
  root.style.setProperty('--accent-strong', dark ? mix(accent, 'white', 0.3) : mix(accent, 'black', 0.1))
  root.style.setProperty('--accent-soft', `rgba(${r}, ${g}, ${b}, ${dark ? 0.16 : 0.13})`)
  root.style.setProperty('--accent-ring', `rgba(${r}, ${g}, ${b}, 0.45)`)
  root.style.setProperty(
    '--sun-gradient',
    `linear-gradient(135deg, ${mix(accent, 'black', 0.08)} 0%, ${accent} 55%, ${mix(accent, 'white', 0.32)} 100%)`,
  )
  for (const frame of document.querySelectorAll('.pane iframe')) sendAppearance(frame)
  renderIcon(accent)
}

/**
 * To one pane, addressed to its own origin only: Fire Code's theme, and the codebase's own accent when
 * it was given one in its Appearance tab, Fire Code's otherwise.
 */
function sendAppearance(frame) {
  // Fire Open Code: OpenCode's own web page in a tab takes the mode and accent its own way (opencode.js).
  if (frame?.dataset.ocWeb !== undefined) {
    if (typeof sendOpenCodeWebTheme === 'function') sendOpenCodeWebTheme(frame) // eslint-disable-line no-undef -- opencode.js, when loaded
    return
  }
  const url = frame?.dataset.url
  if (url === undefined || frame.contentWindow === null) return
  const project = model.projects.find((p) => p.id === projectOf(frame.closest('.pane')?.dataset.id ?? ''))
  const own = validHex(project?.accent)
  const message = { ...appearance(), ...(own ? { accent: project.accent } : {}), own }
  if (model.openCode) {
    // Fire Open Code: the panel takes OpenCode's greys too; the accent is the same one the window and the web page use.
    message.palette = document.documentElement.classList.contains('oc-v1') ? 'opencode1' : 'opencode'
  }
  frame.contentWindow.postMessage({ source: 'sun', appearance: message }, new URL(url).origin)
}

/** The accent a codebase is drawn in: its own, or Fire Code's. */
const accentOf = (project) => (validHex(project?.accent) ? project.accent : appearance().accent)

darkQuery.addEventListener('change', applyAppearance)

/*
 * The icon in the accent colour: the same mark as assets/sun.svg, with the accent's gradient.
 * Shown in the sidebar and the welcome screen, and drawn to pixels for the title bar, the taskbar
 * and notifications. The exe's own icon is fixed when it is built and stays orange.
 */
/*
 * Fire Open Code's mark (assets/open-code.svg): black, with orange brackets and a flame. Fixed - it does not follow
 * the accent - so it matches the exe's own icon, which is built in.
 */
const OPEN_CODE_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
<defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#262626"/><stop offset="1" stop-color="#0A0A0A"/></linearGradient>
<linearGradient id="f" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#EA580C"/><stop offset="0.6" stop-color="#F97316"/><stop offset="1" stop-color="#FBBF24"/></linearGradient>
<linearGradient id="s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FB923C"/><stop offset="1" stop-color="#EA580C"/></linearGradient>
<filter id="g" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6"/></filter></defs>
<rect width="128" height="128" rx="28" fill="url(#b)"/>
<rect x="2.5" y="2.5" width="123" height="123" rx="25.5" fill="none" stroke="#F97316" stroke-opacity="0.55" stroke-width="3"/>
<ellipse cx="64" cy="70" rx="13" ry="15" fill="#F97316" opacity="0.45" filter="url(#g)"/>
<g fill="none" stroke="url(#s)" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"><path d="M45 44 L31 64 L45 84"/><path d="M83 44 L97 64 L83 84"/></g>
<path d="M64 40 C 66 50, 76 56, 76 69 C 76 78, 70.5 85, 64 85 C 57.5 85, 52 78, 52 69.5 C 52 62, 56 58, 58.5 53 C 60 58, 62 60.5, 64.5 61 C 66 55, 65.5 48, 64 40 Z" fill="url(#f)"/>
<path d="M64.5 66 C 68 70, 69.5 73.5, 69.5 76.5 C 69.5 80.5, 67 83, 64 83 C 61 83, 58.5 80.5, 58.5 77 C 58.5 73.5, 61 70, 64.5 66 Z" fill="#FDE68A"/></svg>`

const iconSvg = (accent) => model.openCode ? OPEN_CODE_ICON : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
<stop offset="0" stop-color="${mix(accent, 'black', 0.08)}"/><stop offset="0.55" stop-color="${accent}"/><stop offset="1" stop-color="${mix(accent, 'white', 0.35)}"/>
</linearGradient><filter id="f" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5.8"/></filter></defs>
<rect width="128" height="128" rx="28" fill="url(#g)"/>
<circle cx="64" cy="64" r="17.3" fill="${mix(accent, 'white', 0.82)}" opacity="0.7" filter="url(#f)"/>
<g fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"><path d="M48 44 L36 64 L48 84"/><path d="M80 44 L92 64 L80 84"/></g>
<path d="M64 53.5 L74.5 64 L64 74.5 L53.5 64 Z" fill="#fff"/></svg>`

let iconAccent
function renderIcon(accent) {
  // Fire Open Code's mark is fixed: one drawing, whatever the accent.
  if (model.openCode) accent = 'open-code'
  if (iconAccent === accent) return
  iconAccent = accent
  const url = 'data:image/svg+xml;base64,' + btoa(iconSvg(accent))
  for (const mark of document.querySelectorAll('.brand-mark, .empty-mark')) mark.src = url
  const image = new Image()
  image.onload = () => {
    if (iconAccent !== accent) return
    const draw = (size) => {
      const canvas = document.createElement('canvas')
      canvas.width = size
      canvas.height = size
      const g = canvas.getContext('2d')
      g.imageSmoothingQuality = 'high'
      g.drawImage(image, 0, 0, size, size)
      return canvas
    }
    // 64px covers the taskbar at 200% scaling; Windows scales down for the title bar.
    const small = draw(64)
    const pixels = small.getContext('2d').getImageData(0, 0, 64, 64).data
    let binary = ''
    for (let i = 0; i < pixels.length; i += 0x8000) binary += String.fromCharCode(...pixels.subarray(i, i + 0x8000))
    send('setIcon', { size: 64, rgba: btoa(binary), png: draw(256).toDataURL('image/png').split(',')[1] })
  }
  image.src = url
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const hueFor = (text) => {
  let h = 0
  for (const ch of text) h = (h * 31 + ch.codePointAt(0)) % 360
  return h
}
const initials = (name) => {
  const words = name.replace(/[-_.]+/g, ' ').trim().split(/\s+|(?=[A-Z][a-z])/).filter(Boolean)
  const letters = words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2)
  return letters.toUpperCase()
}
/** The accent as hue, saturation and lightness, so avatars can vary around it. */
const hslOf = (hex) => {
  const [r, g, b] = rgb(hex).map((c) => c / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l * 100]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, s * 100, l * 100]
}

/*
 * A codebase's tile, in the accent's family: the name nudges the hue and depth a little either
 * way, so a sidebar of them reads as one set and each is still told apart at a glance.
 */
const avatar = (name, extraClass = '', accent = appearance().accent) => {
  const [h, s] = hslOf(accent)
  const seed = hueFor(name)
  const hue = (h + ((seed % 7) - 3) * 9 + 360) % 360
  const sat = s < 12 ? 12 : Math.max(28, Math.min(85, s - 4 + (seed % 3) * 4))
  const light = 40 + ((seed >> 2) % 4) * 4
  return el('span', {
    class: `avatar ${extraClass}`,
    style: `background: linear-gradient(135deg, hsl(${hue} ${sat}% ${light + 8}%), hsl(${(hue + 14) % 360} ${sat}% ${light - 4}%))`,
    text: initials(name),
  })
}
const megabytes = (bytes) =>
  bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`
const shortPath = (p) => {
  const parts = p.split(/[\\/]/).filter(Boolean)
  return parts.length <= 3 ? p : `${parts[0]}\\…\\${parts.slice(-2).join('\\')}`
}
const busyEditing = () => dragId !== undefined || document.querySelector(".item-rename") !== null
const statusOf = (id) => model.statuses[id] ?? { phase: 'stopped', agent: 'idle', memory: 0 }

// ─── Chats ───────────────────────────────────────────────────────────────────
//
// Each codebase can hold several chats, each its own agent on the same folder, settings and keys.
// The first chat is the codebase id itself; the others are `<id>~<n>`.

const projectOf = (key) => key.split('~')[0]
const chatKeys = (p) => [p.id, ...(p.chats ?? []).map((c) => `${p.id}~${c.id}`)]
const chatName = (key) => {
  const p = model.projects.find((x) => x.id === projectOf(key))
  if (!key.includes('~')) return p?.firstChatName ?? 'Chat 1'
  return p?.chats?.find((c) => `${p.id}~${c.id}` === key)?.name ?? 'Chat'
}
/**
 * The branch a chat works on: a branch chat's own, or - for the first chat - the codebase's current one.
 * Shown under the chat's name; renaming the chat never changes it.
 */
const chatBranch = (key) => {
  const p = model.projects.find((x) => x.id === projectOf(key))
  if (p === undefined) return undefined
  const chat = key.includes('~') ? p.chats?.find((c) => `${p.id}~${c.id}` === key) : undefined
  // A chat without a folder of its own works in the codebase's folder, so it is on the codebase's branch.
  return chat?.branch ?? gitOf(p)?.branch ?? undefined
}
/** A chat working in its own branch folder (a git worktree), which "Close branch" may remove. */
const isBranchChat = (key) => {
  const p = model.projects.find((x) => x.id === projectOf(key))
  return key.includes('~') && p?.chats?.find((c) => `${p.id}~${c.id}` === key)?.folder !== undefined
}
/** The tab's tooltip: the branch's full name, and the folder it is in (short: a Jira key or a few words). */
const branchTitle = (key) => {
  const p = model.projects.find((x) => x.id === projectOf(key))
  const folder = key.includes('~') ? p?.chats?.find((c) => `${p.id}~${c.id}` === key)?.folder : undefined
  return `Branch ${chatBranch(key)}${folder !== undefined ? `\nIn its own folder: ${folder}` : ''}`
}
/**
 * A long branch name, trimmed - never through a leading Jira key, the part people look for. The same rule
 * as Light Code's packages/core/src/git/branchLabel.ts; shell.test.ts holds the two to the same cases.
 */
function branchLabel(branch, max = 28) {
  if (branch.length <= max) return branch
  const jira = /^([A-Za-z][A-Za-z0-9]+-\d+)([-_/].*)?$/.exec(branch)
  if (jira !== null) {
    const key = jira[1]
    const rest = (jira[2] ?? '').replace(/^[-_/]/, '')
    const room = Math.max(max - key.length - 2, 4)
    return rest.length === 0 ? key : `${key} ${rest.length > room ? `${rest.slice(0, room - 1)}…` : rest}`
  }
  return `${branch.slice(0, max - 1)}…`
}
const PHASE_RANK = ['stopped', 'sleeping', 'failed', 'starting', 'running']
const AGENT_RANK = ['idle', 'busy', 'attention']

/** A codebase's state across its chats: the liveliest phase, the most urgent agent state. */
const projectStatus = (p) => {
  const all = chatKeys(p).map(statusOf)
  const first = statusOf(p.id)
  const running = all.filter((s) => s.phase === 'running')
  return {
    phase: all.reduce((best, s) => (PHASE_RANK.indexOf(s.phase) > PHASE_RANK.indexOf(best) ? s.phase : best), first.phase),
    agent: running.reduce((best, s) => (AGENT_RANK.indexOf(s.agent) > AGENT_RANK.indexOf(best) ? s.agent : best), 'idle'),
    memory: all.reduce((sum, s) => sum + (s.memory ?? 0), 0),
    unread: all.some((s) => s.unread),
    preparing: all.some((s) => s.phase === 'starting' && s.preparing === true),
    schedule: statusOf(p.id).schedule === true,
    error: first.error,
    chats: all.length,
    // Chats waiting for you, and what the first one waits for.
    waitingChats: all.filter((s) => s.phase === 'running' && s.agent === 'attention').length,
    waitingFor: all.find((s) => s.phase === 'running' && s.agent === 'attention')?.waiting,
    working: running.filter((s) => s.agent !== 'idle').length,
  }
}

/** The sidebar dot for a codebase: its chats taken together. */
const projectDot = (p) => {
  const s = projectStatus(p)
  return s.phase === 'running' ? (s.agent === 'idle' ? 'running' : s.agent) : s.phase
}

/** Opens a codebase at the chat last open in it. */
function openProject(id) {
  const p = model.projects.find((x) => x.id === id)
  if (p === undefined) return
  const last = model.lastChat[id]
  select(last !== undefined && chatKeys(p).includes(last) ? last : id)
}

const tabs = $('#tabs')

/** The chat whose tab is being renamed: the tabs are not redrawn under the box while it is open. */
let renamingChat

function renderTabs() {
  if (renamingChat !== undefined) return
  const key = model.active
  const p = key === undefined ? undefined : model.projects.find((x) => x.id === projectOf(key))
  tabs.hidden = p === undefined
  $('#main').classList.toggle('with-tabs', p !== undefined)
  // The board belongs to one codebase: moving to another puts it away.
  if (agBoard.open && (p === undefined || agBoard.project !== p.id)) closeAgenticBoard()
  if (p === undefined) return tabs.replaceChildren()
  tabs.replaceChildren(
    ...chatKeys(p).map((k) => {
      const s = statusOf(k)
      const tab = el(
        'button',
        {
          class: `tab${k === key ? ' active' : ''}${s.phase === 'running' && s.agent === 'attention' ? ' waiting' : ''}${!k.includes('~') && agenticOn(p.id) ? ' master' : ''}${agenticHelper(p.id, k) ? ' master helper' : ''}${itemChat(k) ? ` ag-item k-${itemChat(k).kind}` : ''}`,
          role: 'tab',
          'aria-selected': String(k === key),
          title: agenticHelper(p.id, k)
            ? 'Another master chat: when a new Jira issue comes while the master chat is busy, it is assessed here and you are asked here · double-click or right-click to rename'
            : k.includes('~')
            ? `${itemChat(k) ? `Works on ${itemChat(k).key} on its own branch · ` : ''}Double-click or right-click to rename · middle-click to close`
            : agenticOn(p.id)
              ? `The master chat: it watches Jira ${boardOf(p.id).config.jiraProject}, assesses each new issue and asks you before work starts · double-click or right-click to rename`
              : "The first chat, which runs this codebase's schedules · double-click or right-click to rename",
          'data-key': k,
          /*
           * Clicking the tab already open does nothing. It used to select it again, and selecting moves
           * focus into the chat on the next frame - so the second click of a double-click took focus
           * away from the rename box it had just opened, and the rename ended before anything was typed.
           */
          onclick: () => k !== model.active && select(k),
          onauxclick: (e) => {
            if (e.button === 1 && k.includes('~')) closeChat(k)
          },
          ondblclick: () => renameChat(k, tab),
          oncontextmenu: (e) => {
            e.preventDefault()
            showChatMenu(p, k, tab, e.clientX, e.clientY)
          },
        },
        el('span', { class: `dot ${dotClass(k)}` }),
        (!k.includes('~') && agenticOn(p.id)) || agenticHelper(p.id, k) ? el('span', { class: 'tab-badge', html: svg(ICONS.bolt), title: agenticHelper(p.id, k) ? 'Another master chat' : 'Master chat' }) : null,
        el(
          'span',
          { class: 'tab-text' },
          el('span', { class: 'tab-name', text: !k.includes('~') && agenticOn(p.id) && chatName(k) === 'Chat 1' ? 'Master' : chatName(k) }),
          chatBranch(k) !== undefined
            ? el('span', { class: 'tab-branch', text: branchLabel(chatBranch(k)), title: branchTitle(k) })
            : null,
        ),
        s.unread && k !== key ? el('span', { class: 'unread' }) : null,
        k.includes('~')
          ? el('span', {
              class: 'tab-close',
              title: 'Close this chat',
              html: svg(ICONS.close),
              onclick: (e) => {
                e.stopPropagation()
                closeChat(k)
              },
            })
          : null,
      )
      return tab
    }),
    el('button', {
      class: 'tab-new',
      title: (p.archived ?? []).length > 0
        ? 'New chat - blank, on a branch, or an archived one (Ctrl+T: blank)'
        : 'New chat - blank, or on a branch in its own folder (Ctrl+T: blank)',
      'aria-label': 'New chat',
      html: svg(ICONS.plus),
      onclick: (e) => newChat(p, e.currentTarget),
    }),
    // replaceChildren writes a null child as the text "null" (seen as "nullnull" beside +).
    ...[acceptancePill(key), agenticPill(p)].filter((x) => x != null),
  )
  askAcceptance(key)
}

/**
 * Closing a chat asks what to do with it (asked for: "user should be able to select close the chat or
 * archive the chat"). Archive keeps its conversation and offers it again from New chat; Close deletes
 * its folder. Either stops its agent. Archive is the default button, because it loses nothing.
 */
function closeChat(key) {
  const s = statusOf(key)
  const working = s.phase === 'running' && s.agent !== 'idle'
  const name = chatName(key)
  showModal('closeChat', (scrim) => {
    const done = (archive) => {
      closeModal()
      send('closeChat', { id: key, archive })
    }
    const archive = el('button', { class: 'primary', text: 'Archive', title: 'Keep its conversation; open it again from New chat', onclick: () => done(true) })
    scrim.append(
      el(
        'div',
        { class: 'modal', style: 'width: min(480px, calc(100vw - 48px))' },
        el('header', {}, el('h2', { text: `Close ${name}?` })),
        el(
          'div',
          { class: 'body' },
          working ? el('p', { class: 'sub form-error', text: `${name} is still working - either choice stops it.` }) : null,
          el('p', { class: 'sub', text: 'Archive takes the tab away and keeps the conversation: New chat offers it again, exactly where it was left.' }),
          el('p', { class: 'sub', text: "Close deletes this chat's conversations, reports and log for good. Files it changed in the codebase stay as they are." }),
        ),
        el(
          'footer',
          {},
          el('button', { class: 'secondary', text: 'Cancel', onclick: closeModal }),
          el('button', { class: 'secondary danger', text: 'Close and delete', onclick: () => done(false) }),
          archive,
        ),
      ),
    )
    setTimeout(() => archive.focus())
  })
}

/**
 * New chat: blank, or one brought back from the archive. With nothing archived it simply opens a
 * blank chat, as before; Ctrl+T is always blank.
 */
function newChat(project, anchor) {
  const archived = project.archived ?? []
  // Ctrl+T, with no button to anchor a menu to, is a quick blank chat; the + button always offers the choice.
  if (anchor === undefined) return newBlankChat(project.id)
  closeMenu()
  const box = anchor.getBoundingClientRect()
  const when = (ms) => (ms > 0 ? new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '')
  const menu = el(
    'div',
    { class: 'menu', role: 'menu' },
    el('button', { onclick: () => { closeMenu(); newBlankChat(project.id) } }, el('span', { html: svg(ICONS.plus) }), 'New blank chat'),
    el('button', { onclick: () => { closeMenu(); openBranchDialog(project) } }, el('span', { html: svg(ICONS.plus) }), 'New chat on a branch…'),
    archived.length > 0 ? el('hr') : null,
    archived.length > 0 ? el('div', { class: 'menu-label', text: 'Open an archived chat' }) : null,
    ...archived.map((chat) =>
      el(
        'div',
        { class: 'menu-row' },
        el(
          'button',
          { title: `Archived ${when(chat.archivedAt)}`, onclick: () => { closeMenu(); send('newChat', { id: project.id, archived: chat.id }) } },
          el('span', { html: svg(ICONS.archive) }),
          el('span', { class: 'menu-row-name', text: chat.name }),
          el('span', { class: 'menu-row-when', text: when(chat.archivedAt) }),
        ),
        el('button', {
          class: 'danger menu-row-delete',
          title: `Delete ${chat.name} and its conversation for good`,
          'aria-label': `Delete ${chat.name}`,
          html: svg(ICONS.remove),
          onclick: () => {
            if (!confirm(`Delete the archived chat "${chat.name}" and its conversation for good?`)) return
            closeMenu()
            send('deleteArchivedChat', { id: project.id, chat: chat.id })
          },
        }),
      ),
    ),
  )
  document.body.append(menu)
  const size = menu.getBoundingClientRect()
  menu.style.left = `${Math.max(8, Math.min(box.left, innerWidth - size.width - 8))}px`
  menu.style.top = `${Math.min(box.bottom + 4, innerHeight - size.height - 8)}px`
  dismissOnOutside(menu)
}

/**
 * "Open in ..." for the editors this codebase is opened in (asked for: detect VS Code, IntelliJ or PyCharm and offer
 * that; when none is detected, offer both). Rust reads the folder (`editors.rs`); an older model without the list
 * offers VS Code, as before.
 */
function editorItems(project, key, item, branch = false) {
  const editors = Array.isArray(project.editors) && project.editors.length > 0 ? project.editors : [{ id: 'vscode', name: 'VS Code' }]
  return editors.map((editor) =>
    item(editor.id === 'vscode' ? 'vscode' : 'jetbrains', branch ? `Open this branch in ${editor.name}` : `Open in ${editor.name}`, () =>
      editor.id === 'vscode' ? send('openVsCode', { id: key }) : send('openInEditor', { id: key, editor: editor.id }),
    ),
  )
}

/** Right-click on a chat tab: what can be done to that one chat. */
function showChatMenu(project, key, tab, x, y) {
  closeMenu()
  const item = (icon, label, action, danger = false) =>
    el(
      'button',
      {
        class: danger ? 'danger' : '',
        onclick: () => {
          closeMenu()
          action()
        },
      },
      el('span', { html: svg(ICONS[icon]) }),
      label,
    )
  const menu = el(
    'div',
    { class: 'menu', role: 'menu' },
    item('rename', 'Rename chat', () => renameChat(key, tab)),
    item('plus', 'New chat', () => newChat(project, tabs.querySelector('.tab-new') ?? undefined)),
    item('plus', 'New chat on a branch…', () => openBranchDialog(project)),
    item('flask', 'Acceptance tests…', () => send('acceptance', { id: key })),
    item('log', 'View agent log', () => send('openLog', { id: key })),
    // This chat's own folder - a branch chat's branch folder - to run and debug it in the codebase's editor.
    ...editorItems(project, key, item, isBranchChat(key)),
    item('explorer', 'Open in File Explorer', () => send('openExplorer', { id: key })),
    key.includes('~') ? el('hr') : null,
    key.includes('~') ? item('remove', 'Close chat', () => closeChat(key), true) : null,
    isBranchChat(key) ? item('remove', 'Close branch… (remove its folder)', () => send('checkBranch', { id: key }), true) : null,
  )
  document.body.append(menu)
  const box = menu.getBoundingClientRect()
  menu.style.left = `${Math.min(x, innerWidth - box.width - 8)}px`
  menu.style.top = `${Math.min(y, innerHeight - box.height - 8)}px`
  dismissOnOutside(menu)
}

/**
 * New chat on a branch (asked for: "work in different branches under same repo ... run and test the changes
 * in different branches too"). Each branch chat works in its own folder beside the repository - a git
 * worktree - so it can be edited, run and tested while other chats work on other branches.
 */
function openBranchDialog(project) {
  showModal('branch', (scrim, modal) => {
    modal.project = project.id
    const body = el('div', { class: 'body' }, el('p', { class: 'sub', text: 'Reading branches…' }))
    const error = el('p', { class: 'sub form-error', hidden: true })
    const open = (branch, from) => {
      error.hidden = true
      body.replaceChildren(el('p', { class: 'sub', text: from === undefined ? `Opening ${branch}…` : `Making ${branch} from ${from}…` }))
      send('newBranchChat', { id: project.id, branch, ...(from !== undefined ? { from } : {}) })
      // Git works off the window's thread now, so this stays open until the chat is there (select) or git says no.
      modal.waiting = true
      body.append(el('p', { class: 'sub', text: 'On a large repository git can take a minute. Fire Code keeps answering meanwhile.' }))
    }
    modal.fail = (text) => {
      modal.waiting = false
      error.textContent = text
      error.hidden = false
    }
    modal.fill = (m) => {
      if (m.error !== undefined) return modal.fail(m.error)
      const b = m.branches
      // Git makes a branch with the first commit: an empty repository has nothing to open or start from.
      if (b.noCommits === true) {
        body.replaceChildren(
          el('p', { class: 'sub', text: `${project.name} has no commits yet, so there is no branch to open or to start a new one from - git makes a branch with the first commit.` }),
          el('p', { class: 'sub', text: 'Make a first commit (Commit and push in the sidebar, or ask the agent to commit), then open branches here.' }),
        )
        return
      }
      const openIn = new Map(b.open.map((o) => [o.branch, o]))
      const row = (branch, note, onclick) =>
        el('button', { class: 'branch-row', title: branch, onclick }, el('span', { class: 'branch-name', text: branch }), note ? el('span', { class: 'branch-note', text: note }) : null)
      const name = el('input', { type: 'text', placeholder: 'e.g. PAY-1234-add-retry', 'aria-label': 'New branch name' })
      // Starts from the main branch by default (the remote's default, else main or master) - not from what is checked out.
      const bases = [...new Set([b.defaultBranch, b.current, ...b.local, ...b.remote].filter(Boolean))]
      const base = el(
        'select',
        { 'aria-label': 'Start the new branch from', title: 'The branch the new one starts from' },
        ...bases.map((x) => el('option', { value: x, text: x === b.defaultBranch ? `${x} (main branch)` : x === b.current ? `${x} (the codebase is on it)` : x })),
      )
      const make = el('button', { class: 'primary', text: 'Make branch', onclick: () => name.value.trim() !== '' && base.value !== '' && open(name.value.trim(), base.value) })
      if (bases.length === 0) why(make, 'There is no branch to start from.')
      body.replaceChildren(
        el('p', { class: 'sub', text: 'Each branch chat works in its own folder beside the repository, so it can run and test that branch while other chats work on others. The codebase itself stays on its branch.' }),
        el('div', { class: 'field-label', text: 'New branch' }),
        el('div', { class: 'branch-new' }, name, el('span', { class: 'sub', text: 'starting from' }), base, make),
        el('div', { class: 'field-label', text: 'Branches' }),
        el(
          'div',
          { class: 'branch-list' },
          ...b.local.map((branch) => {
            const where = openIn.get(branch)
            return row(branch, where === undefined ? '' : where.main ? 'the codebase is on it' : 'open in a folder - opens its chat', () => open(branch))
          }),
          ...b.remote.map((branch) => row(branch, 'remote - opened as a local branch tracking it', () => open(branch))),
        ),
      )
      setTimeout(() => name.focus())
    }
    scrim.append(
      el(
        'div',
        { class: 'modal', style: 'width: min(560px, calc(100vw - 48px))' },
        el('header', {}, el('h2', { text: `New chat on a branch — ${project.name}` })),
        body,
        error,
        el('footer', {}, el('button', { class: 'secondary', text: 'Cancel', onclick: closeModal })),
      ),
    )
    send('listBranches', { id: project.id })
  })
}

/** "Close branch": says what would be lost, then removes the folder - never the branch - and the chat. */
function confirmCloseBranch(m) {
  const name = chatName(m.id)
  const branch = chatBranch(m.id) ?? ''
  const st = m.status ?? { uncommitted: 0 }
  const losing = [
    st.uncommitted > 0 ? `${st.uncommitted} uncommitted change${st.uncommitted === 1 ? '' : 's'} will be lost.` : '',
    st.unpushed > 0 ? `${st.unpushed} commit${st.unpushed === 1 ? ' is' : 's are'} not pushed - they stay on the branch.` : '',
    st.noUpstream ? 'This branch has never been pushed - its commits stay in the repository on this computer.' : '',
  ].filter(Boolean)
  showModal('closeBranch', (scrim) => {
    const go = el('button', {
      class: losing.length > 0 && st.uncommitted > 0 ? 'secondary danger' : 'primary',
      text: st.uncommitted > 0 ? 'Remove anyway' : 'Remove folder',
      onclick: () => {
        closeModal()
        send('closeBranch', { id: m.id, force: st.uncommitted > 0 })
      },
    })
    scrim.append(
      el(
        'div',
        { class: 'modal', style: 'width: min(500px, calc(100vw - 48px))' },
        el('header', {}, el('h2', { text: `Close branch ${branch}?` })),
        el(
          'div',
          { class: 'body' },
          el('p', { class: 'sub', text: `Removes the folder ${m.folder} and deletes ${name}'s conversation. The branch ${branch} and its commits stay in the repository - open it again any time.` }),
          m.error !== undefined ? el('p', { class: 'sub form-error', text: `Could not check the folder: ${m.error}` }) : null,
          ...losing.map((text) => el('p', { class: 'sub form-error', text })),
        ),
        el('footer', {}, el('button', { class: 'secondary', text: 'Cancel', onclick: closeModal }), go),
      ),
    )
  })
}

function renameChat(key, tab) {
  // By key, not by the node passed in: a redraw between the two clicks replaces every tab.
  const current = tabs.querySelector(`.tab[data-key="${CSS.escape(key)}"]`) ?? tab
  const name = $('.tab-name', current)
  if (name === null || renamingChat !== undefined) return
  renamingChat = key
  const input = el('input', { class: 'tab-rename', value: chatName(key), maxlength: '60', 'aria-label': 'Chat name' })
  name.replaceWith(input)
  input.focus()
  input.select()
  // Enter, then the blur that redrawing the tabs causes, would otherwise save twice.
  let finished = false
  const done = (save) => {
    if (finished) return
    finished = true
    renamingChat = undefined
    if (save && input.value.trim() !== '' && input.value.trim() !== chatName(key)) send('renameChat', { id: key, name: input.value.trim() })
    renderTabs()
  }
  // The box sits inside the tab's button: its clicks and keys must not reach the button.
  input.addEventListener('click', (e) => e.stopPropagation())
  input.addEventListener('dblclick', (e) => e.stopPropagation())
  input.addEventListener('keydown', (e) => {
    e.stopPropagation()
    if (e.key === 'Enter') done(true)
    if (e.key === 'Escape') done(false)
  })
  input.addEventListener('keyup', (e) => e.stopPropagation())
  // Focus taken in the first moments (a chat pane claiming it as it is selected) is taken back, not
  // read as "finished" - that is how the rename used to close before anything was typed.
  const opened = Date.now()
  input.addEventListener('blur', () => {
    if (!finished && Date.now() - opened < 300) requestAnimationFrame(() => input.focus())
    else done(true)
  })
}

const WAITING_WORDS = {
  approval: 'Waiting for your approval',
  question: 'Asked you a question',
  form: 'Waiting for you to fill in a form',
}

/** A badge on top of a codebase's tile while its agent is waiting for you to do something. */
const waitingBadge = (count) =>
  el('span', { class: 'waiting-badge', title: 'Waiting for you', text: count > 1 ? String(count) : '!' })

const hostOf = (url) => {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}
/** Where a codebase lives: a folder on this computer, or folders on JupyterHub. */
const whereIs = (project) => (project.hub ? `JupyterHub · ${project.hub.user}@${hostOf(project.hub.url)}` : shortPath(project.path))

/** What the row says under the name: the agent's state when it has one, otherwise where it lives. */
const describe = (project) => {
  const s = projectStatus(project)
  if (project.missing) return ['Folder not found', 'failed']
  if (s.phase === 'failed') return ['Agent stopped — open to see why', 'failed']
  if (s.phase === 'starting') return [s.preparing ? 'Waiting for Fire Code to prepare…' : 'Starting…', 'busy']
  if (s.phase === 'sleeping') return ['Sleeping to save memory', '']
  if (s.phase === 'running' && s.agent === 'attention') {
    if (s.waitingChats > 1) return [`${s.waitingChats} chats are waiting for you`, 'attention']
    return [WAITING_WORDS[s.waitingFor] ?? 'Waiting for you', 'attention']
  }
  if (s.schedule && s.phase === 'running') return ['Woken to run a schedule — sleeps again after', 'busy']
  if (s.phase === 'running' && s.agent === 'busy') return [s.working > 1 ? `${s.working} chats working…` : 'Working…', 'busy']
  return [s.chats > 1 ? `${s.chats} chats · ${whereIs(project)}` : whereIs(project), '']
}

const dotClass = (id) => {
  const s = statusOf(id)
  if (s.phase === 'running') return s.agent === 'idle' ? 'running' : s.agent
  return s.phase
}

// ─── Sidebar ─────────────────────────────────────────────────────────────────

const list = $('#list')
let dragId

function renderList() {
  list.replaceChildren(
    ...model.projects.map((p, index) => {
      const [sub, tone] = describe(p)
      const s = projectStatus(p)
      const here = model.active !== undefined && projectOf(model.active) === p.id
      const face = avatar(p.name, '', accentOf(p))
      face.append(el('span', { class: `dot ${projectDot(p)}` }))
      if (s.waitingChats > 0) face.append(waitingBadge(s.waitingChats))
      const row = el(
        'button',
        {
          class: `item${here ? ' active' : ''}${s.waitingChats > 0 ? ' waiting' : ''}`,
          role: 'option',
          'aria-selected': String(here),
          'data-id': p.id,
          title: `${p.name}\n${p.path}${s.memory > 0 ? `\n${megabytes(s.memory)}` : ''}${index < 9 ? `\nCtrl+${index + 1}` : ''}`,
          draggable: 'true',
          onclick: () => openProject(p.id),
          oncontextmenu: (e) => {
            e.preventDefault()
            showMenu(p, e.clientX, e.clientY)
          },
          ondragstart: (e) => {
            dragId = p.id
            e.dataTransfer.effectAllowed = 'move'
            row.classList.add('dragging')
          },
          ondragend: () => {
            dragId = undefined
            renderList()
          },
          ondragover: (e) => {
            if (dragId === undefined || dragId === p.id) return
            e.preventDefault()
            for (const r of list.querySelectorAll('.drop-before')) r.classList.remove('drop-before')
            row.classList.add('drop-before')
          },
          ondrop: (e) => {
            e.preventDefault()
            if (dragId === undefined || dragId === p.id) return
            const ids = model.projects.map((x) => x.id).filter((x) => x !== dragId)
            ids.splice(ids.indexOf(p.id), 0, dragId)
            model.projects = ids.map((id) => model.projects.find((x) => x.id === id))
            send('reorder', { ids })
            renderList()
          },
        },
        face,
        el('span', { class: 'item-text' }, el('span', { class: 'item-name', text: p.name }), el('span', { class: `item-sub ${tone}`, text: sub })),
        s.unread && !here ? el('span', { class: 'unread', title: 'Something happened here' }) : null,
        gitBadge(p),
        gitButtons(p),
        s.phase === 'sleeping' ? el('span', { class: 'moon', html: svg(ICONS.moon), title: 'Sleeping' }) : null,
        p.keepAwake ? el('span', { class: 'pin', html: svg(ICONS.pin), title: 'Kept awake' }) : null,
        agenticOn(p.id)
          ? el('span', {
              class: `ag-side${agCounts(boardOf(p.id)).you > 0 ? ' attention' : ''}`,
              html: svg(ICONS.bolt),
              title: `Agentic workspace: Jira ${boardOf(p.id).config.jiraProject}${agCounts(boardOf(p.id)).you > 0 ? ` - ${agCounts(boardOf(p.id)).you} waiting for you` : ''}`,
            })
          : null,
      )
      return row
    }),
  )
  renderRail()
}

/**
 * A hub codebase's repository is on the hub, so its counts and actions come from its own host, which
 * runs git there; everything else is Fire Code's own git, run here.
 */
const gitOf = (project) => (project.hub ? model.hubGit[project.id] : model.git?.[project.id])

/**
 * Sends a request to whichever chat of a codebase can answer it. Every chat is a host on the same folder,
 * settings and hub, so any of them will do: a loaded page first, then a running chat whose page was unloaded
 * while idle (loaded again, the request queued until it says ready), then - only when `wake` - the first chat
 * started. Returns false only when nothing can answer.
 *
 * It used to ask the first chat's page alone. That page is unloaded after a few idle minutes when another chat
 * is on screen, and then Pull said "open the codebase first" while the chat beside it plainly worked - reported,
 * and cured only by restarting Fire Code, which loads every page again.
 */
function askCodebase(project, ask, wake = true) {
  // An idle chat first: a host refuses hub git while its own turn runs (the kernel is that turn's too).
  const keys = chatKeys(project).sort((a, b) => (statusOf(a).agent === 'idle' ? 0 : 1) - (statusOf(b).agent === 'idle' ? 0 : 1))
  const frameOf = (key) => $(`.pane[data-id="${key}"] iframe:not([data-oc-web])`)
  const loaded = keys.find((key) => {
    const frame = frameOf(key)
    return model.urls[key] !== undefined && statusOf(key).phase === 'running' && frame?.contentWindow != null && frame.dataset.ready === 'true'
  })
  if (loaded !== undefined) {
    const message = typeof ask === 'object' && ask !== null ? { source: 'sun', ...ask } : { source: 'sun', ask }
    frameOf(loaded).contentWindow.postMessage(message, new URL(model.urls[loaded]).origin)
    return true
  }
  if (!wake) return false
  const running = keys.find((key) => model.urls[key] !== undefined && statusOf(key).phase === 'running')
  const target = running ?? project.id
  pendingAsks[target] = ask
  if (running !== undefined) {
    parked.delete(running)
    // Counted as hidden from now, or the next unloading pass could take it again before it answers.
    hiddenSince[running] = Date.now()
    renderPanes()
    deliverPendingAsk(running)
    return true
  }
  if (project.missing) {
    delete pendingAsks[target]
    return false
  }
  // Asleep or stopped: started, and asked once its page is up.
  if (statusOf(target).phase !== 'starting') send('start', { id: target })
  return true
}

/**
 * A new blank chat on a codebase, keeping the strategy of the chat it was opened from (asked for: "clicking + didnt
 * carry the selected strategy"). Each tab is its own agent, so the tab being left is asked for its strategy and the new
 * tab is handed it once its page is up - the way an alert's text reaches "Start a chat". A tab with no strategy gives a
 * new tab with none; the new tab's loops start afresh.
 */
let carry
function newBlankChat(projectId) {
  const from = model.active
  const frame = from === undefined ? null : $(`.pane[data-id="${from}"] iframe:not([data-oc-web])`)
  const url = from === undefined ? undefined : model.urls[from]
  if (from !== undefined && projectOf(from) === projectId && frame?.contentWindow != null && url !== undefined && frame.dataset.ready === 'true') {
    const project = model.projects.find((p) => p.id === projectId)
    carry = { project: projectId, from, known: new Set(project === undefined ? [] : chatKeys(project)), at: Date.now() }
    frame.contentWindow.postMessage({ source: 'sun', ask: 'shareStrategy' }, new URL(url).origin)
  }
  send('newChat', { id: projectId })
}
/** Hands the carried strategy to the new tab once both are known: the strategy, and which tab is new. */
function deliverCarry() {
  if (carry === undefined) return
  if (Date.now() - carry.at > 60_000 || (carry.strategy === null && typeof carry.picks !== 'string')) {
    carry = undefined
    return
  }
  if (carry.strategy === undefined || carry.to === undefined) return
  const to = carry.to
  pendingAsks[to] = { ask: 'useStrategy', strategy: carry.strategy, picks: typeof carry.picks === 'string' ? carry.picks : null }
  carry = undefined
  deliverPendingAsk(to)
}

/** Asks a codebase's agent to run git on its hub. False when nothing can answer. */
function askHubGit(project, op, message, wake = true) {
  return askCodebase(project, { ask: 'hubGit', op, ...(message !== undefined ? { message } : {}) }, wake)
}

/**
 * Hub counts go stale like any others; asked again now and then, of a page already loaded - never waking a
 * sleeping codebase or reloading an unloaded page just to refresh a badge.
 */
function refreshHubGit() {
  for (const project of model.projects) if (project.hub) askHubGit(project, 'status', undefined, false)
}
setInterval(refreshHubGit, 60_000)

/**
 * What git says has changed: +new ~modified −deleted, only the kinds that are non-zero. Nothing
 * at all for a clean repository or a folder git does not manage - a badge with nothing to say is
 * noise on every row.
 */
function gitBadge(project) {
  const g = gitOf(project)
  if (g === undefined) return null
  const parts = [
    [g.added, 'add', '+', 'new'],
    [g.modified, 'mod', '~', 'modified'],
    [g.deleted, 'del', '−', 'deleted'],
  ].filter(([n]) => n > 0)
  if (parts.length === 0) return null
  const words = parts.map(([n, , , word]) => `${n} ${word}`).join(', ')
  const total = g.added + g.modified + g.deleted
  const listed = (g.files ?? []).join('\n')
  const more = total > (g.files ?? []).length ? `\n… and ${total - g.files.length} more` : ''
  return el(
    'span',
    { class: 'git', title: `${words}${g.branch ? ` — on ${g.branch}` : ''}, not yet committed\n\n${listed}${more}` },
    ...parts.map(([n, cls, sign]) => el('span', { class: cls, text: `${sign}${n}` })),
  )
}

/**
 * Commit and push, and pull - on the row of a codebase git manages. Small and quiet: shown on hover
 * and on the selected row, so a list of codebases does not become a list of buttons.
 */
function gitButtons(project) {
  const g = gitOf(project)
  if (g === undefined) return null
  const changed = g.added + g.modified + g.deleted > 0
  const stop = (fn) => (e) => {
    e.stopPropagation()
    fn()
  }
  return el(
    'span',
    { class: 'git-actions' },
    changed || g.ahead > 0
      ? el('button', {
          class: 'icon-btn tiny',
          title: changed ? 'Commit and push…' : `Push ${g.ahead} waiting commit${g.ahead === 1 ? '' : 's'}`,
          'aria-label': 'Commit and push',
          html: svg(ICONS.push),
          onclick: stop(() => openCommit(project)),
        })
      : null,
    g.upstream
      ? el('button', {
          class: 'icon-btn tiny',
          title: `Pull the latest changes${g.behind > 0 ? ` (${g.behind} waiting)` : ''} — fast-forward only, never a merge`,
          'aria-label': 'Pull latest changes',
          html: svg(ICONS.pull),
          onclick: stop(() => {
            if (project.hub) {
              if (!askHubGit(project, 'pull')) return notice(`${project.name} cannot start here - git runs on the hub through its agent.`, 'error')
              notice(`Pulling ${project.name} on the hub…`)
              return
            }
            notice(`Pulling ${project.name}…`)
            send('gitPull', { id: project.id })
          }),
        })
      : null,
  )
}

/**
 * The commit dialog: what will be committed, a message, and an agent to write one. The message the
 * agent suggests is only filled in - nothing is committed until Commit and push is pressed.
 */
function openCommit(project) {
  showModal('commit', (scrim, modal) => {
    const g = gitOf(project) ?? { files: [], added: 0, modified: 0, deleted: 0, ahead: 0 }
    const state = { message: '', busy: false, writing: false }
    const card = el('div', { class: 'modal', style: 'width: min(620px, calc(100vw - 48px))' })
    scrim.append(card)
    const box = el('textarea', { rows: '6', placeholder: 'What changed, and why', spellcheck: 'true', 'aria-label': 'Commit message' })
    box.addEventListener('input', () => {
      state.message = box.value
      why(button, state.busy ? 'Committing and pushing - wait for it to finish.' : state.message.trim().length === 0 ? 'Write a commit message first.' : undefined)
    })
    const write = el('button', {
      class: 'secondary',
      text: 'Write with agent',
      title: "Ask this codebase's agent to write a message from the changes. You can edit it before committing.",
      onclick: () => {
        if (!askCodebase(project, 'commitMessage')) return notice(`${project.name} cannot start here - its agent writes the message.`, 'error')
        state.writing = true
        why(write, 'The agent is writing a message.')
        write.textContent = 'Writing…'
      },
    })
    const button = el('button', {
      class: 'primary',
      text: 'Commit and push',
      onclick: () => {
        state.busy = true
        why(button, 'Committing and pushing - wait for it to finish.')
        button.textContent = 'Pushing…'
        if (!project.hub) return send('gitCommitPush', { id: project.id, message: state.message })
        if (!askHubGit(project, 'commit', state.message)) {
          notice(`${project.name} cannot start here - git runs on the hub through its agent.`, 'error')
          modal.onGitDone(false)
        }
      },
    })
    why(button, 'Write a commit message first.')
    const total = g.added + g.modified + g.deleted
    card.append(
      el('header', {}, el('h2', { text: `Commit and push — ${project.name}` }), el('p', { class: 'sub', text: `${total} changed file${total === 1 ? '' : 's'}${g.branch ? ` on ${g.branch}` : ''}${g.ahead > 0 ? `, ${g.ahead} commit${g.ahead === 1 ? '' : 's'} waiting to push` : ''}. Everything changed is committed.` })),
      el(
        'div',
        { class: 'body' },
        el('pre', { class: 'commit-files', text: (g.files ?? []).join('\n') + (total > (g.files ?? []).length ? `\n… and ${total - g.files.length} more` : '') }),
        el('label', { class: 'field-label', text: 'Message' }),
        box,
        el('div', { class: 'commit-tools' }, write),
      ),
      el('footer', {}, el('span', { class: 'spacer' }), el('button', { class: 'secondary', text: 'Cancel', onclick: closeModal }), button),
    )
    modal.projectId = project.id
    modal.onCommitMessage = (text, error) => {
      why(write, undefined)
      write.textContent = 'Write with agent'
      if (typeof text === 'string' && text.trim().length > 0) {
        box.value = text.trim()
        state.message = box.value
        why(button, state.busy ? 'Committing and pushing - wait for it to finish.' : undefined)
        box.focus()
      } else notice(error || 'The agent could not write a message.', 'error')
    }
    modal.onGitDone = (ok) => {
      if (ok) closeModal()
      else {
        state.busy = false
        button.textContent = 'Commit and push'
        why(button, state.message.trim().length === 0 ? 'Write a commit message first.' : undefined)
      }
    }
    requestAnimationFrame(() => box.focus())
  })
}

/**
 * "2 waiting" beside the Codebases heading, while any agent is waiting for you. Each click opens the
 * next one, so working through them is one button.
 */
function renderWaitingChip() {
  const chip = $('#waiting-chip')
  if (chip === null) return
  const waiting = model.projects.filter((p) => projectStatus(p).waitingChats > 0)
  chip.hidden = waiting.length === 0
  chip.textContent = waiting.length === 0 ? '' : `${waiting.length} waiting`
  chip.title = waiting.map((p) => `${p.name}: ${describe(p)[0]}`).join('\n')
  chip.onclick = () => {
    if (waiting.length === 0) return
    const current = model.active === undefined ? -1 : waiting.findIndex((p) => p.id === projectOf(model.active))
    const next = waiting[(current + 1) % waiting.length]
    // The chat that is waiting, not just the codebase.
    const key = chatKeys(next).find((k) => statusOf(k).agent === 'attention') ?? next.id
    select(key)
  }
}

function renderRail() {
  renderWaitingChip()
  $('#rail-list').replaceChildren(
    ...model.projects.map((p) => {
      const face = avatar(p.name, model.active !== undefined && projectOf(model.active) === p.id ? 'active' : '', accentOf(p))
      face.append(el('span', { class: `dot ${projectDot(p)}` }))
      const waitingHere = projectStatus(p).waitingChats
      if (waitingHere > 0) face.append(waitingBadge(waitingHere))
      face.title = `${p.name} — ${describe(p)[0]}`
      face.addEventListener('click', () => openProject(p.id))
      face.addEventListener('contextmenu', (e) => {
        e.preventDefault()
        showMenu(p, e.clientX, e.clientY)
      })
      return face
    }),
  )
}

function renderMemory() {
  const running = Object.values(model.statuses).filter((s) => s.phase === 'running' || s.phase === 'starting').length
  $('#memory').textContent =
    running === 0 ? 'No agents running' : `${running} running · ${megabytes(model.totalMemory)}`
}

function renderEmpty() {
  $('#empty').hidden = model.projects.length > 0
}

function select(id) {
  const project = model.projects.find((p) => p.id === projectOf(id))
  if (project === undefined || !chatKeys(project).includes(id)) return
  model.active = id
  model.lastChat[project.id] = id
  send('select', { id })
  renderTabs()
  renderList()
  renderPanes()
  // Focus follows: typing goes straight into that codebase's composer.
  requestAnimationFrame(() => $(`.pane[data-id="${id}"] iframe`)?.focus())
}

function selectRelative(step) {
  if (model.projects.length === 0) return
  const at = model.projects.findIndex((p) => model.active !== undefined && p.id === projectOf(model.active))
  const next = model.projects[(at + step + model.projects.length) % model.projects.length]
  openProject(next.id)
}

// ─── Sidebar: hide, show, resize ─────────────────────────────────────────────

function applySidebar() {
  const width = Math.min(440, Math.max(200, model.settings.sidebarWidth ?? 264))
  document.documentElement.style.setProperty('--side-width', `${width}px`)
  $('#app').classList.toggle('collapsed', model.settings.sidebarHidden === true)
}

function toggleSidebar() {
  model.settings.sidebarHidden = !model.settings.sidebarHidden
  applySidebar()
  send('settings', { patch: { sidebarHidden: model.settings.sidebarHidden } })
}

$('#collapse').addEventListener('click', toggleSidebar)
$('#expand').addEventListener('click', toggleSidebar)

$('#resizer').addEventListener('pointerdown', (event) => {
  const resizer = event.currentTarget
  resizer.setPointerCapture(event.pointerId)
  // The frames would swallow the pointer as it crosses them.
  document.body.style.pointerEvents = 'none'
  resizer.style.pointerEvents = 'auto'
  const move = (e) => {
    model.settings.sidebarWidth = Math.round(Math.min(440, Math.max(200, e.clientX)))
    applySidebar()
  }
  const up = () => {
    resizer.removeEventListener('pointermove', move)
    resizer.removeEventListener('pointerup', up)
    document.body.style.pointerEvents = ''
    send('settings', { patch: { sidebarWidth: model.settings.sidebarWidth } })
  }
  resizer.addEventListener('pointermove', move)
  resizer.addEventListener('pointerup', up)
})

// ─── Panes ───────────────────────────────────────────────────────────────────

const panes = $('#panes')

/*
 * Chat pages that are hidden and idle are unloaded; the agent behind them keeps running.
 *
 * Every chat page is a whole copy of the chat UI - React, the transcript, highlighted code - and all
 * of them stayed loaded for as long as their agents ran, so ten chats meant ten pages in memory
 * while one was on screen. The agent is a separate process and its session outlives the page (the
 * Node host buffers what happens while nothing is attached and replays the transcript when a page
 * attaches again), so the page can go and come back. Only an idle one: a page reports when its agent
 * is working or waiting for you, and that report is what drives the badges and notifications.
 * Opening it again reloads it; the spent launch link is answered with a fresh one, as on a reload.
 */
const parked = new Set()
const hiddenSince = {}
/** A request for a chat page that may not be loaded yet, sent once it reports ready. */
const pendingAsks = {}

function deliverPendingAsk(key) {
  const ask = pendingAsks[key]
  const frame = $(`.pane[data-id="${key}"] iframe:not([data-oc-web])`)
  const url = model.urls[key]
  if (ask === undefined || frame?.contentWindow == null || url === undefined || frame.dataset.ready !== 'true') return
  delete pendingAsks[key]
  deliveredAsks[key] = { ask, at: Date.now() }
  /*
   * A request with content (the alert's text for "Start a chat") is spread out, so the page reads `ask` and `text`
   * where it looks for them. Sent as `{ ask: { ask, text } }` it matched nothing on the page, and the chat opened with
   * an empty box - reported: "it started the new chat, but it didnt carry any info about the alert".
   */
  const message = typeof ask === 'object' && ask !== null ? { source: 'sun', ...ask } : { source: 'sun', ask }
  frame.contentWindow.postMessage(message, new URL(url).origin)
}
/*
 * An unloaded page comes back with its spent launch link, says it is ready, and is then replaced by
 * the page the fresh link opens - taking anything just asked of it along. An ask delivered moments
 * before the link changed is asked again of the new page.
 */
const deliveredAsks = {}

function parkIdlePages() {
  const minutes = model.settings.unloadMinutes ?? 5
  if (!(minutes > 0)) return
  const now = Date.now()
  for (const pane of panes.querySelectorAll('.pane')) {
    const key = pane.dataset.id
    const frame = $('iframe:not([data-oc-web])', pane)
    if (frame === null || key === model.active || parked.has(key)) continue
    const s = statusOf(key)
    if (s.phase !== 'running' || s.agent !== 'idle') continue
    if (hiddenSince[key] === undefined || now - hiddenSince[key] < minutes * 60_000) continue
    // A dialog waiting on this codebase's page (a commit message, hub git) keeps it.
    if (openModal?.projectId === projectOf(key)) continue
    // So does a request waiting to be delivered to it.
    if (pendingAsks[key] !== undefined) continue
    parked.add(key)
    frame.remove()
  }
}
setInterval(parkIdlePages, 30_000)

function renderPanes() {
  const keys = []
  const ready = model.spare
  for (const project of model.projects) for (const key of ready !== undefined && projectOf(ready) === project.id ? new Set([...chatKeys(project), ready]) : chatKeys(project)) {
    keys.push(key)
    let pane = $(`.pane[data-id="${key}"]`, panes)
    if (pane === null) {
      pane = el('div', { class: 'pane', 'data-id': key })
      panes.append(pane)
    }
    pane.classList.toggle('active', key === model.active)
    if (key === model.active) {
      parked.delete(key)
      delete hiddenSince[key]
    } else if (hiddenSince[key] === undefined) hiddenSince[key] = Date.now()

    const url = model.urls[key]
    // Nobody's chat yet, so it has no status: up once its link is known.
    const s = key === ready && model.statuses[key] === undefined ? { ...statusOf(key), phase: url === undefined ? 'starting' : 'running' } : statusOf(key)
    let frame = $('iframe:not([data-oc-web])', pane)
    if (url !== undefined && s.phase === 'running' && !parked.has(key)) {
      if (frame === null) {
        frame = el('iframe', {
          title: `Light Code — ${project.name}${key.includes('~') || project.firstChatName ? ` — ${chatName(key)}` : ''}`,
          // The microphone, for a chat's speech-to-text button; granted by the window's permission handler.
          allow: 'clipboard-read; clipboard-write; microphone',
          src: url,
        })
        frame.dataset.url = url
        // In Fire Open Code the Light Code page sits in the side panel beside OpenCode's terminal.
        ;(window.__oc?.frameParent(pane, key) ?? pane).prepend(frame)
      } else if (frame.dataset.url !== url) {
        // A fresh launch link: the old one was spent (a reload) or the host restarted.
        if (frame.dataset.connected === 'true' && sameOrigin(frame.dataset.url, url)) {
          // This page already has its session: keep it, and keep the link for the next load.
          frame.dataset.url = url
        } else {
          /*
           * A new frame, not a new address. The fresh link differs from the spent one only after the
           * `#`, and assigning such an address does not reload the page - so a page showing "that link
           * has already been used" stayed on it for good. A new frame always loads.
           */
          const recent = deliveredAsks[key]
          if (recent !== undefined && Date.now() - recent.at < 15_000 && pendingAsks[key] === undefined) pendingAsks[key] = recent.ask
          delete deliveredAsks[key]
          const fresh = el('iframe', { title: frame.title, allow: frame.getAttribute('allow') ?? '', src: url })
          fresh.dataset.url = url
          frame.replaceWith(fresh)
          frame = fresh
        }
      }
    }
    renderPaneState(pane, project, s, frame !== null && s.phase === 'running', key)
    window.__oc?.pane(pane, key, s)
  }
  for (const pane of panes.querySelectorAll('.pane')) {
    if (!keys.includes(pane.dataset.id)) pane.remove()
  }
}

function sameOrigin(a, b) {
  try {
    return new URL(a).origin === new URL(b).origin
  } catch {
    return false
  }
}

function renderPaneState(pane, project, s, live, key) {
  const want = project.missing
    ? 'missing'
    : live
      ? 'live'
      : s.phase === 'failed'
        ? 'failed'
        : s.phase === 'sleeping'
          ? 'sleeping'
          : s.phase === 'stopped'
            ? 'stopped'
            : s.preparing
              ? 'preparing'
              : 'starting'
  const current = pane.dataset.state
  if (current === want && want !== 'failed') return
  pane.dataset.state = want
  $('.pane-state', pane)?.remove()
  $('.skeleton', pane)?.remove()
  if (want === 'live') return

  if (want === 'starting' || want === 'preparing') {
    pane.append(
      el(
        'div',
        { class: 'skeleton' },
        el('div', { class: 'bar' }),
        el('div', { class: 'bubble right' }),
        el('div', { class: 'bubble' }),
        el('div', { class: 'spacer' }),
        el('div', { class: 'composer' }),
        el(
          'div',
          { class: 'caption' },
          el('span', { class: 'spinner' }),
          want === 'preparing'
            ? 'Fire Code is checking uv, Python and the MCP servers once for every chat - this chat starts from that in a moment…'
            : `Starting ${model.openCode ? 'OpenCode' : 'Light Code'} for ${project.name}…`,
        ),
      ),
    )
    return
  }
  const state = el('div', { class: 'pane-state' })
  if (want === 'sleeping' || want === 'stopped') {
    state.append(
      el('span', { html: svg(want === 'sleeping' ? ICONS.moon : ICONS.play, 'class="state-icon"') }),
      el('h2', { text: want === 'sleeping' ? `${project.name} is sleeping` : `${project.name} is not running` }),
      el('p', {
        text:
          want === 'sleeping'
            ? 'It was idle, so its agent was stopped to save memory. Your chats are saved; waking it takes a moment.'
            : 'Start its agent to continue. Your chats are saved.',
      }),
      el('div', { class: 'actions' }, el('button', { class: 'primary', text: want === 'sleeping' ? 'Wake up' : 'Start', onclick: () => send('start', { id: key }) })),
    )
  } else if (want === 'missing') {
    state.append(
      el('span', { html: svg(ICONS.folder, 'class="state-icon"') }),
      el('h2', { text: 'Folder not found' }),
      el('p', { text: `${project.path} no longer exists. Restore it, or remove this codebase from Fire Code.` }),
      el('div', { class: 'actions' }, el('button', { class: 'secondary', text: 'Remove from Fire Code', onclick: () => confirmRemove(project) })),
    )
  } else {
    state.append(
      el('span', { html: svg(ICONS.alert, 'class="state-icon"') }),
      el('h2', { text: 'The agent stopped' }),
      el('pre', { text: s.error ?? 'No details were reported.' }),
      el(
        'div',
        { class: 'actions' },
        el('button', { class: 'primary', text: 'Restart', onclick: () => send('restart', { id: key }) }),
        el('button', { class: 'secondary', text: 'Open log', onclick: () => send('openLog', { id: key }) }),
      ),
    )
  }
  pane.append(state)
}

// Messages from the chat panes: a state word or a shortcut, nothing else.
window.addEventListener('message', (event) => {
  const data = event.data
  if (data === null || typeof data !== 'object' || data.source !== 'light-code') return
  const frame = [...panes.querySelectorAll('.pane iframe')].find((f) => f.contentWindow === event.source)
  const key = frame?.closest('.pane')?.dataset.id
  const project = key === undefined ? undefined : model.projects.find((p) => p.id === projectOf(key))
  if (project === undefined) return
  const url = model.urls[key]
  if (url === undefined || new URL(url).origin !== event.origin) return
  if (typeof data.state === 'string' && ['idle', 'busy', 'attention'].includes(data.state)) {
    const reason = ['approval', 'form', 'question'].includes(data.reason) ? data.reason : undefined
    send('agentState', { id: key, state: data.state, finished: data.finished === true, ...(reason ? { reason } : {}) })
  }
  if (typeof data.shortcut === 'string') shortcut(data.shortcut)
  // An accent picked in that codebase's own Appearance tab, or null to follow Fire Code's again.
  if (data.accent === null || validHex(data.accent)) send('projectAccent', { id: project.id, accent: data.accent })
  // Fonts chosen in a chat's Appearance tab: Fire Code's, so every chat follows (Rust cleans the names).
  if (data.font !== null && typeof data.font === 'object') {
    const next = { ...(model.settings.font ?? {}) }
    for (const [field, valid] of [['family', (v) => typeof v === 'string'], ['codeFamily', (v) => typeof v === 'string'], ['size', (v) => typeof v === 'number']]) {
      if (!(field in data.font)) continue
      const value = data.font[field]
      if (value === null || value === '') delete next[field]
      else if (valid(value)) next[field] = typeof value === 'string' ? value.slice(0, 100) : value
    }
    model.settings.font = next
    send('settings', { patch: { font: next } })
  }
  if (data.connected === true) frame.dataset.connected = 'true'
  // The Strategy window is a flow chart: while it is open, the chat gets the whole Fire Code window.
  // Fire Open Code: the Anti Hallucinator spoke in this chat; the panel button gets a dot (opencode.js).
  if (data.observerNote === true) window.__oc?.note?.(key)
  if (data.handoff !== null && typeof data.handoff === 'object') window.__oc?.handoff?.(key, data.handoff)
  // Fire Open Code: a file mentioned from the Files list - `@path` into that chat's OpenCode box.
  if (typeof data.opencodeMention === 'string' && data.opencodeMention.length > 0 && data.opencodeMention.length < 4000) {
    const path = /\s/.test(data.opencodeMention) ? `"${data.opencodeMention}"` : data.opencodeMention
    window.__oc?.prefill?.(key, `@${path} `)
  }
  // Fire Open Code opens the Strategy window as a window of its own, so the chat never takes the whole window here.
  if (typeof data.strategyWindow === 'boolean' && key === model.active && window.__oc === undefined) {
    document.body.classList.toggle('strategy-focus', data.strategyWindow)
    // Closed after "New strategy…" in the agentic settings: they come back, with the new strategy to choose.
    if (!data.strategyWindow && agenticReturn === project.id) {
      agenticReturn = undefined
      setTimeout(() => openAgenticSettings(project), 150)
    }
  }
  // A Browse button: the page's agent has no dialog of its own, so Fire Code opens one.
  if (data.pick !== null && typeof data.pick === 'object' && typeof data.pick.purpose === 'string') {
    const kind = data.pick.kind === 'folder' ? 'folder' : 'file'
    const extensions = Array.isArray(data.pick.extensions) ? data.pick.extensions.filter((e) => typeof e === 'string').slice(0, 20) : []
    send('pickPath', { id: key, purpose: data.pick.purpose.slice(0, 200), kind, extensions })
  }
  // A Save button in the page (a diagram): Fire Code opens a Windows Save dialog and writes the file.
  if (data.save !== null && typeof data.save === 'object' && typeof data.save.requestId === 'string' && typeof data.save.base64 === 'string') {
    const name = typeof data.save.name === 'string' ? data.save.name.slice(0, 120) : 'file'
    send('saveFile', { id: key, requestId: data.save.requestId.slice(0, 80), name, data: data.save.base64 })
  }
  if (data.ready === true) {
    frame.dataset.ready = 'true'
    sendAppearance(frame)
    deliverPendingAsk(key)
    // The counts for a hub codebase arrive only from its host, so ask as soon as it is up.
    if (project.hub) askHubGit(project, 'status', undefined, false)
  }
  // Git run on the hub: counts for the sidebar, or how a commit or pull went.
  if (data.hubGit !== null && typeof data.hubGit === 'object' && project.hub) {
    const result = data.hubGit
    if (result.op === 'status') {
      const before = JSON.stringify(model.hubGit[project.id] ?? null)
      if (result.ok === true && result.counts !== null && typeof result.counts === 'object') model.hubGit[project.id] = result.counts
      else delete model.hubGit[project.id]
      if (JSON.stringify(model.hubGit[project.id] ?? null) !== before && !busyEditing()) renderList()
    } else {
      HANDLERS.gitDone({ id: project.id, ok: result.ok === true, text: typeof result.text === 'string' ? result.text.slice(0, 2000) : '' })
      askHubGit(project, 'status', undefined, false)
    }
  }
  // The strategy of the tab + was pressed in, for the tab it opened.
  if ('carryStrategy' in data && carry !== undefined && key === carry.from) {
    carry.strategy = data.carryStrategy !== null && typeof data.carryStrategy === 'object' ? data.carryStrategy : null
    carry.picks = data.carryPicks === 'skills' || data.carryPicks === 'tools' || data.carryPicks === 'both' ? data.carryPicks : null
    deliverCarry()
  }
  if ('opencodeSuggestions' in data && window.__oc !== undefined) window.__oc.suggestions(key, data.opencodeSuggestions)
  // Fire Open Code: what to paste into this chat's OpenCode for a pasted picture (opencode.js, `pasteImage`).
  if (typeof data.opencodePasteFor === 'string' && window.__oc !== undefined) {
    window.__oc.webPicture(key, data)
  } else if ('opencodePaste' in data && window.__oc !== undefined) {
    window.__oc.paste(key, typeof data.opencodePaste === 'string' ? data.opencodePaste.slice(0, 2000) : '', typeof data.opencodePasteError === 'string' ? data.opencodePasteError.slice(0, 300) : undefined)
  }
  // A commit message the codebase's agent wrote, for the commit dialog to fill in.
  if ('commitMessage' in data && openModal?.kind === 'commit' && openModal.projectId === project.id) {
    openModal.onCommitMessage(typeof data.commitMessage === 'string' ? data.commitMessage.slice(0, 5000) : undefined, typeof data.error === 'string' ? data.error : undefined)
  }
})

// ─── Reports: Fire Code's Markdown viewer ──────────────────────────────────────────
//
// Agent reports (scheduled runs, notify) are Markdown files in the codebase's data folder. Shown
// here rather than handed to whatever Windows associates with .md. The renderer builds DOM nodes
// and never assigns report text as HTML: a report is model-written, and this page can talk to Rust.

const MD_KEYWORDS = new Set(
  ('and as assert async await break case catch class const continue def default del do elif else enum except export ' +
    'extends false final finally fn for from func function go if impl import in interface is lambda let loop match mod ' +
    'module mut new nil none not null or package pass private protected pub public raise return self select static ' +
    'struct super switch then this throw true try type typeof use var void where while with yield True False None')
    .split(' '),
)

/** A code block, lightly coloured: comments, strings, numbers, keywords. Text nodes only. */
function mdCode(code, lang) {
  const pre = el('pre', { class: 'md-pre' })
  const block = el('code', {})
  const hashComments = /^(py|python|sh|bash|shell|yaml|yml|toml|ps1|powershell|r|rb|ruby|perl|make|dockerfile|ini|conf)$/i.test(lang)
  const pattern = new RegExp(
    [
      '(\\/\\*[\\s\\S]*?\\*\\/|\\/\\/[^\\n]*' + (hashComments ? '|#[^\\n]*' : '') + (/^sql$/i.test(lang) ? '|--[^\\n]*' : '') + ')',
      '("(?:[^"\\\\\\n]|\\\\.)*"|\'(?:[^\'\\\\\\n]|\\\\.)*\'|`(?:[^`\\\\]|\\\\.)*`)',
      '(\\b\\d+(?:\\.\\d+)?\\b)',
      '([A-Za-z_][A-Za-z0-9_]*)',
    ].join('|'),
    'g',
  )
  let last = 0
  for (const m of code.matchAll(pattern)) {
    if (m.index > last) block.append(document.createTextNode(code.slice(last, m.index)))
    const kind = m[1] !== undefined ? 'c' : m[2] !== undefined ? 's' : m[3] !== undefined ? 'n' : MD_KEYWORDS.has(m[4]) ? 'k' : undefined
    block.append(kind === undefined ? document.createTextNode(m[0]) : el('span', { class: `tk-${kind}`, text: m[0] }))
    last = m.index + m[0].length
  }
  if (last < code.length) block.append(document.createTextNode(code.slice(last)))
  pre.append(block)
  const wrap = el('div', { class: 'md-code' }, lang ? el('span', { class: 'md-lang', text: lang }) : null, pre)
  wrap.append(
    el('button', {
      class: 'md-copy',
      text: 'Copy',
      onclick: (e) => {
        navigator.clipboard?.writeText(code)
        e.currentTarget.textContent = 'Copied'
      },
    }),
  )
  return wrap
}

/** Where a link inside a report goes: the web in the browser, another report in this viewer. */
function mdLink(href, label, base) {
  const a = el('a', { href: '#', title: href })
  a.append(...label)
  a.addEventListener('click', (e) => {
    e.preventDefault()
    if (/^https?:\/\//i.test(href)) return send('openExternal', { url: href })
    if (/^[a-z]+:/i.test(href) && !/^[a-z]:[\\/]/i.test(href)) return
    const path = /^[a-z]:[\\/]|^\\\\/i.test(href) ? href : mdJoin(base, decodeURIComponent(href.split('#')[0]))
    if (path) send('openReport', { path })
  })
  return a
}

function mdJoin(base, relative) {
  if (!base || !relative) return undefined
  const parts = base.split(/[\\/]/)
  parts.pop()
  for (const part of relative.split(/[\\/]/)) {
    if (part === '..') parts.pop()
    else if (part !== '.' && part !== '') parts.push(part)
  }
  return parts.join('\\')
}

/** Inline Markdown: code, links, emphasis. Returns nodes; never HTML. */
function mdInline(text, base) {
  const out = []
  const pattern =
    /(`+)([\s\S]*?[^`])\1(?!`)|!?\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)|<(https?:\/\/[^>\s]+)>|(https?:\/\/[^\s<)\]]+[^\s<)\].,;:!?'"])|\*\*([\s\S]+?)\*\*|(?<![\w])__([\s\S]+?)__(?![\w])|~~([\s\S]+?)~~|\*([^\s*][\s\S]*?)\*|(?<![\w])_([^\s_][\s\S]*?)_(?![\w])/g
  let last = 0
  for (const m of text.matchAll(pattern)) {
    if (m.index > last) out.push(document.createTextNode(text.slice(last, m.index)))
    if (m[1] !== undefined) out.push(el('code', { class: 'md-inline', text: m[2].replace(/^ (.*) $/, '$1') }))
    else if (m[4] !== undefined) {
      const image = m[0].startsWith('!')
      // Images are not fetched: a report may name any URL, and Fire Code loads nothing remote.
      out.push(mdLink(m[4], image ? [`[image: ${m[3] || m[4]}]`] : mdInline(m[3] || m[4], base), base))
    } else if (m[5] !== undefined || m[6] !== undefined) out.push(mdLink(m[5] ?? m[6], [m[5] ?? m[6]], base))
    else if (m[7] !== undefined || m[8] !== undefined) out.push(el('strong', {}, ...mdInline(m[7] ?? m[8], base)))
    else if (m[9] !== undefined) out.push(el('del', {}, ...mdInline(m[9], base)))
    else out.push(el('em', {}, ...mdInline(m[10] ?? m[11], base)))
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(document.createTextNode(text.slice(last)))
  return out
}

const MD_LIST = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/
const MD_TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/
const mdCells = (line) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replace(/\\\|/g, '|'))
const mdStartsBlock = (line, next) =>
  /^\s*(```|~~~)/.test(line) || /^#{1,6}\s/.test(line) || /^\s*>/.test(line) || MD_LIST.test(line) ||
  /^\s*([-*_])(\s*\1){2,}\s*$/.test(line) || (line.includes('|') && next !== undefined && MD_TABLE_RULE.test(next))

/** Block Markdown into a fragment. */
function renderMarkdown(text, base) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const out = document.createDocumentFragment()
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (line.trim() === '') {
      i++
      continue
    }
    const fence = /^(\s*)(```+|~~~+)\s*([\w+#.-]*)/.exec(line)
    if (fence) {
      const body = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith(fence[2])) body.push(lines[i++].slice(fence[1].length))
      i++
      out.append(mdCode(body.join('\n'), fence[3]))
      continue
    }
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (heading) {
      out.append(el(`h${heading[1].length}`, { class: 'md-h' }, ...mdInline(heading[2], base)))
      i++
      continue
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.append(el('hr'))
      i++
      continue
    }
    if (/^\s*>/.test(line)) {
      const quoted = []
      while (i < lines.length && /^\s*>/.test(lines[i])) quoted.push(lines[i++].replace(/^\s*> ?/, ''))
      const quote = el('blockquote')
      quote.append(renderMarkdown(quoted.join('\n'), base))
      out.append(quote)
      continue
    }
    if (line.includes('|') && i + 1 < lines.length && MD_TABLE_RULE.test(lines[i + 1])) {
      const head = mdCells(line)
      const align = mdCells(lines[i + 1]).map((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : 'left'))
      i += 2
      const table = el('table', { class: 'md-table' })
      table.append(el('thead', {}, el('tr', {}, ...head.map((c, k) => el('th', { style: `text-align: ${align[k] ?? 'left'}` }, ...mdInline(c, base))))))
      const body = el('tbody')
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        const cells = mdCells(lines[i++])
        body.append(el('tr', {}, ...head.map((_, k) => el('td', { style: `text-align: ${align[k] ?? 'left'}` }, ...mdInline(cells[k] ?? '', base)))))
      }
      table.append(body)
      out.append(el('div', { class: 'md-table-wrap' }, table))
      continue
    }
    const item = MD_LIST.exec(line)
    if (item) {
      const indent = item[1].length
      const ordered = /\d/.test(item[2])
      const list = el(ordered ? 'ol' : 'ul', ordered && parseInt(item[2], 10) !== 1 ? { start: String(parseInt(item[2], 10)) } : {})
      while (i < lines.length) {
        const m = MD_LIST.exec(lines[i])
        if (!m || m[1].length !== indent || /\d/.test(m[2]) !== ordered) break
        const content = [m[3]]
        i++
        // Continuation and nested lines: indented past the marker, or blank lines followed by such.
        while (i < lines.length) {
          const next = lines[i]
          if (next.trim() === '') {
            if (i + 1 < lines.length && /^\s+/.test(lines[i + 1]) && lines[i + 1].search(/\S/) > indent) {
              content.push('')
              i++
              continue
            }
            break
          }
          const nested = MD_LIST.exec(next)
          if (nested && nested[1].length <= indent) break
          if (!nested && next.search(/\S/) <= indent && mdStartsBlock(next, lines[i + 1])) break
          content.push(next.replace(new RegExp(`^\\s{0,${indent + 4}}`), ''))
          i++
        }
        const li = el('li')
        const task = /^\[([ xX])\]\s+/.exec(content[0])
        if (task) {
          content[0] = content[0].slice(task[0].length)
          li.classList.add('md-task')
          li.append(el('input', { type: 'checkbox', disabled: true, title: 'A checklist in the report - shown as written, not something to tick here.', checked: task[1] !== ' ' }))
        }
        const inner = renderMarkdown(content.join('\n'), base)
        // A one-paragraph item reads as text, not as a paragraph with margins.
        if (inner.childNodes.length === 1 && inner.firstChild.tagName === 'P') li.append(...inner.firstChild.childNodes)
        else li.append(inner)
        list.append(li)
      }
      out.append(list)
      continue
    }
    const para = []
    while (i < lines.length && lines[i].trim() !== '' && (para.length === 0 || !mdStartsBlock(lines[i], lines[i + 1]))) para.push(lines[i++])
    const p = el('p')
    para.forEach((l, k) => {
      p.append(...mdInline(l.trim(), base))
      if (k < para.length - 1) p.append(/ {2,}$|\\$/.test(l) ? el('br') : document.createTextNode(' '))
    })
    out.append(p)
  }
  return out
}

function openReport(report) {
  showModal('report', (scrim, modal) => {
    let source = false
    const card = el('div', { class: 'modal report-modal' })
    scrim.append(card)
    const render = () => {
      const body = el('div', { class: 'report-body' })
      if (source || report.kind === 'text') body.append(el('pre', { class: 'md-source', text: report.text }))
      else if (report.kind === 'html') {
        // Served by Fire Code under its own policy: the report's styles, and no script or request.
        body.classList.add('html')
        body.append(el('iframe', { class: 'report-frame', sandbox: '', title: report.name, src: `report?p=${encodeURIComponent(report.path)}` }))
      } else {
        const doc = el('article', { class: 'md' })
        doc.append(renderMarkdown(report.text, report.path))
        body.append(doc)
      }
      card.replaceChildren(
        el(
          'header',
          { class: 'report-head' },
          el('span', { class: 'meta' }, el('h2', { text: report.name }), el('span', { class: 'sub', text: report.path })),
          el(
            'div',
            { class: 'report-actions' },
            report.kind === 'text' ? null : el('div', { class: 'segmented small' },
              el('button', { class: source ? '' : 'on', text: 'Rendered', onclick: () => { source = false; render() } }),
              el('button', { class: source ? 'on' : '', text: 'Source', onclick: () => { source = true; render() } }),
            ),
            el('button', { class: 'secondary', text: 'Copy', onclick: (e) => { navigator.clipboard?.writeText(report.text); e.currentTarget.textContent = 'Copied' } }),
            el('button', { class: 'secondary', text: 'Show in folder', onclick: () => send('revealReport', { path: report.path }) }),
            el('button', { class: 'secondary', text: 'Open with…', onclick: () => send('openReportExternally', { path: report.path }) }),
            el('button', { class: 'icon-btn small', title: 'Close', 'aria-label': 'Close', html: svg(ICONS.close), onclick: closeModal }),
          ),
        ),
        body,
      )
    }
    modal.show = (next) => {
      report = next
      source = false
      render()
    }
    render()
  })
}

/** A codebase's reports, newest first; each opens in the viewer. */
function openReportList(project) {
  showModal('reportList', (scrim, modal) => {
    const card = el('div', { class: 'modal', style: 'width: min(560px, calc(100vw - 48px))' })
    scrim.append(card)
    const render = (items) => {
      card.replaceChildren(
        el('header', {}, el('h2', { text: `Reports — ${project.name}` }), el('p', { class: 'sub', text: 'Markdown and HTML reports written by scheduled runs and the notify tool, in every chat on this codebase.' })),
        el(
          'div',
          { class: 'body' },
          items === undefined
            ? el('div', { class: 'note', html: '<span class="spinner"></span><span>Looking…</span>' })
            : items.length === 0
              ? el('div', { class: 'note', text: 'No reports yet.' })
              : el('div', { class: 'report-list' },
                  ...items.map((r) =>
                    el('button', { class: 'report-item', onclick: () => send('openReport', { path: r.path }) },
                      el('span', { html: svg(ICONS.log) }),
                      el('span', { class: 'meta' }, el('b', { text: r.name }), el('span', { text: new Date(r.modified).toLocaleString() })),
                    ),
                  ),
                ),
        ),
        el('footer', {}, el('span', { class: 'spacer' }), el('button', { class: 'secondary', text: 'Close', onclick: closeModal })),
      )
    }
    modal.list = render
    render(undefined)
    send('reports', { id: project.id })
  })
}

// ─── Shortcuts ───────────────────────────────────────────────────────────────

function shortcut(name) {
  if (name === 'b') return toggleSidebar()
  if (name === 'k') return openSwitcher()
  if (name === 'n') return openAdd()
  if (name === ',') return openSettings()
  if (name === 'm') return dash.open ? closeDashboard() : openDashboard()
  if (name === 't' && model.active !== undefined) return newBlankChat(projectOf(model.active))
  if (name === 'w' && model.active?.includes('~')) return closeChat(model.active)
  if (name === 'tab') return selectRelative(1)
  if (name === 'shift+tab') return selectRelative(-1)
  if (/^[1-9]$/.test(name)) {
    const project = model.projects[Number(name) - 1]
    if (project !== undefined) openProject(project.id)
  }
}

window.addEventListener(
  'keydown',
  (event) => {
    if (event.key === 'Escape') {
      if ($('.menu') !== null) return closeMenu()
      if (openModal !== undefined) return closeModal()
      if (dash.open && dash.openGroup !== undefined && dash.arrange === 'groups') return ((dash.openGroup = groupUp(dash.openGroup)), renderDashboard())
      if (dash.open) return closeDashboard()
    }
    if (event.key === 'Backspace' && dash.open && dash.openGroup !== undefined && openModal === undefined && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '')) {
      event.preventDefault()
      dash.openGroup = groupUp(dash.openGroup)
      return renderDashboard()
    }
    if (!event.ctrlKey || event.altKey) return
    const key = event.key.toLowerCase()
    if (['b', 'k', 'n', ',', 'tab', 't', 'w', 'm'].includes(key) || /^[1-9]$/.test(key)) {
      event.preventDefault()
      shortcut(`${event.shiftKey && key === 'tab' ? 'shift+' : ''}${key}`)
    }
  },
  true,
)

// ─── Context menu ────────────────────────────────────────────────────────────

/*
 * A menu closes on any press outside it, for as long as it is open. It used to listen for one press only
 * ({ once: true }), so a press inside the menu - a disabled item, a separator - used the listener up and the
 * menu then stayed until Esc (reported). Capturing, so nothing below can stop it; and on the window losing
 * focus, because a press in a chat's frame never reaches this document.
 */
let menuDismiss
function dismissOnOutside(menu) {
  setTimeout(() => {
    if (!menu.isConnected) return
    menuDismiss = (e) => {
      if (e.type === 'blur' || !menu.contains(e.target)) closeMenu()
    }
    document.addEventListener('pointerdown', menuDismiss, true)
    window.addEventListener('blur', menuDismiss)
  })
}
function closeMenu() {
  $('.menu')?.remove()
  if (menuDismiss !== undefined) {
    document.removeEventListener('pointerdown', menuDismiss, true)
    window.removeEventListener('blur', menuDismiss)
    menuDismiss = undefined
  }
}

function showMenu(project, x, y) {
  closeMenu()
  const s = projectStatus(project)
  const running = s.phase === 'running' || s.phase === 'starting'
  const each = (cmd) => () => chatKeys(project).forEach((id) => send(cmd, { id }))
  const current = model.lastChat[project.id] ?? project.id
  const item = (icon, label, action, extra = {}) =>
    el(
      'button',
      {
        class: extra.danger ? 'danger' : '',
        onclick: () => {
          closeMenu()
          action()
        },
      },
      el('span', { html: svg(ICONS[icon]) }),
      label,
      extra.checked ? el('span', { class: 'check', html: svg(ICONS.check) }) : null,
    )
  // How other codebases' chats refer to this one - shown so it can be typed after @.
  const mention = project.mention ? `@${project.mention}` : undefined
  const menu = el(
    'div',
    { class: 'menu', role: 'menu' },
    mention
      ? el('div', { class: 'menu-label', title: 'Type this in a chat on another codebase to refer to this one' }, 'In other chats: ', el('code', { text: mention }))
      : null,
    mention ? item('copy', `Copy ${mention}`, () => navigator.clipboard?.writeText(mention)) : null,
    mention ? el('hr') : null,
    ...editorItems(project, project.id, item),
    item('explorer', 'Open in File Explorer', () => send('openExplorer', { id: project.id })),
    el('hr'),
    item('plus', 'New chat', () => newBlankChat(project.id)),
    item('plus', 'New chat on a branch…', () => openBranchDialog(project)),
    (project.archived ?? []).length > 0
      ? item('archive', `Open an archived chat (${String(project.archived.length)})…`, () => {
          select(project.id)
          setTimeout(() => newChat(project, tabs.querySelector('.tab-new') ?? undefined))
        })
      : null,
    running
      ? item('sleep', s.chats > 1 ? 'Sleep all chats' : 'Sleep now', each('sleep'))
      : item('play', 'Start agent', () => send('start', { id: current })),
    item('restart', s.chats > 1 ? 'Restart all chats' : 'Restart agent', each('restart')),
    item('pin', 'Keep awake', () => send('keepAwake', { id: project.id, on: !project.keepAwake }), { checked: project.keepAwake }),
    el('hr'),
    item('settings', 'Settings source…', () => openConfigChooser(project)),
    item('rename', 'Codebase instructions…', () => openInstructions(project)),
    item('bolt', agenticOn(project.id) ? 'Agentic workspace settings…' : 'Enable agentic workspace…', () => openAgenticSettings(project), { checked: agenticOn(project.id) }),
    boardOf(project.id)?.config ? item('log', 'Agentic board', () => (openProject(project.id), openAgenticBoard(project.id))) : null,
    project.hub ? item('link', 'JupyterHub settings…', () => openHubSettings(project)) : null,
    // Fire Open Code: a codebase taken from Fire Code - chats made there since get a tab here too, by name.
    project.fireCode ? item('plus', 'Add Fire Code’s chats', () => send('takeFireCodeChats', { id: project.id })) : null,
    item('rename', 'Rename', () => startRename(project)),
    item('log', 'Reports…', () => openReportList(project)),
    item('log', 'View agent log', () => send('openLog', { id: current })),
    el('hr'),
    item('remove', 'Remove from Fire Code…', () => confirmRemove(project), { danger: true }),
  )
  document.body.append(menu)
  const box = menu.getBoundingClientRect()
  menu.style.left = `${Math.min(x, innerWidth - box.width - 8)}px`
  menu.style.top = `${Math.min(y, innerHeight - box.height - 8)}px`
  dismissOnOutside(menu)
}

function startRename(project) {
  if (model.settings.sidebarHidden) toggleSidebar()
  const row = $(`.item[data-id="${project.id}"] .item-name`, list)
  if (row === null) return
  const input = el('input', { type: 'text', class: 'item-rename', value: project.name })
  row.replaceWith(input)
  input.focus()
  input.select()
  let done = false
  const finish = (save) => {
    if (done) return
    done = true
    if (save && input.value.trim() !== '' && input.value.trim() !== project.name) send('rename', { id: project.id, name: input.value.trim() })
    else renderList()
  }
  input.addEventListener('keydown', (e) => {
    e.stopPropagation()
    if (e.key === 'Enter') finish(true)
    if (e.key === 'Escape') finish(false)
  })
  input.addEventListener('blur', () => finish(true))
  input.addEventListener('click', (e) => e.stopPropagation())
}

// ─── Modals ──────────────────────────────────────────────────────────────────

let openModal

/**
 * Codebase instructions: what every chat on this codebase is told, ahead of the standing
 * instructions (a skill marked `always: true`, which may come from a team bucket and apply
 * everywhere). Kept in Fire Code's data folder, not the repository, and read by each chat's host at
 * its next message - so a save here reaches every chat without restarting anything.
 */
const INSTRUCTIONS_SENT_IN_FULL = 20000

function openInstructions(project) {
  showModal('instructions', (scrim, modal) => {
    const state = { loaded: false, saved: '', saving: false }
    const card = el('div', { class: 'modal', style: 'width: min(720px, calc(100vw - 48px))' })
    scrim.append(card)
    const box = el('textarea', {
      class: 'instructions-box',
      rows: '16',
      spellcheck: 'true',
      'aria-label': 'Codebase instructions',
      placeholder:
        'How this codebase works, for every chat on it. For example:\n- Run the tests with: pnpm test\n- Never edit generated files under src/generated\n- Use our logging helper, not print',
    })
    const count = el('span', { class: 'sub' })
    const dirty = () => state.loaded && box.value !== state.saved
    const refresh = () => {
      const n = box.value.length
      count.textContent = `${n.toLocaleString()} characters${n > INSTRUCTIONS_SENT_IN_FULL ? ` - only the first ${INSTRUCTIONS_SENT_IN_FULL.toLocaleString()} are sent` : ''}`
      count.classList.toggle('form-error', n > INSTRUCTIONS_SENT_IN_FULL)
      why(save, !state.loaded ? 'Still reading the saved instructions.' : state.saving ? 'Saving.' : !dirty() ? 'Nothing has changed since the last save.' : undefined)
    }
    box.disabled = true
    box.addEventListener('input', refresh)
    box.addEventListener('keydown', (e) => {
      if (e.key === 's' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        if (dirty() && !state.saving) save.click()
      }
    })
    const save = el('button', {
      class: 'primary',
      text: 'Save',
      onclick: () => {
        state.saving = true
        save.textContent = 'Saving…'
        refresh()
        send('saveInstructions', { id: project.id, text: box.value })
      },
    })
    // The standing instructions are a skill, and only the codebase's own agent knows which folder
    // holds it - so its chat opens it, in the same editor as any other skill.
    const current = model.lastChat[project.id] ?? project.id
    const running = model.urls[current] !== undefined && statusOf(current).phase === 'running'
    const standing = el('button', {
      class: 'secondary',
      text: 'Edit standing instructions',
      title: 'Opens the standing instructions in this codebase\'s chat.',
      onclick: () => {
        if (model.urls[current] === undefined) return notice('Start the codebase first - its agent finds the standing instructions.', 'error')
        if (dirty()) return notice('Save or cancel the codebase instructions first.', 'error')
        closeModal()
        // Delivered when the page says it is ready: it may have been unloaded while hidden.
        pendingAsks[current] = 'openStandingSkill'
        if (model.active !== current) select(current)
        deliverPendingAsk(current)
      },
    })
    why(standing, running ? undefined : 'Start this codebase first - its agent finds the standing instructions.')
    card.append(
      el(
        'header',
        {},
        el('h2', { text: `Codebase instructions — ${project.name}` }),
        el('p', {
          class: 'sub',
          text:
            'Every chat on this codebase gets these with every message, before the standing instructions. Where the two disagree these win, and what you say in a chat wins over both. Kept on this machine, not in the repository. Keep them short - they are paid for on every request.',
        }),
      ),
      el('div', { class: 'body' }, box, el('div', { class: 'instructions-meta' }, count)),
      el('footer', {}, standing, el('span', { class: 'spacer' }), el('button', { class: 'secondary', text: 'Cancel', onclick: closeModal }), save),
    )
    modal.projectId = project.id
    modal.keepOpen = dirty
    modal.onInstructions = (text) => {
      state.loaded = true
      state.saved = text
      box.value = text
      box.disabled = false
      refresh()
      box.focus()
    }
    modal.onInstructionsSaved = (ok, error) => {
      state.saving = false
      save.textContent = 'Save'
      if (ok) {
        state.saved = box.value
        closeModal()
        notice(`Saved. Every chat on ${project.name} uses them from its next message.`)
      } else {
        notice(error || 'The instructions could not be saved.', 'error')
        refresh()
      }
    }
    refresh()
    send('instructions', { id: project.id })
  })
}

function closeModal() {
  openModal?.node.remove()
  openModal = undefined
  $(`.pane[data-id="${model.active}"] iframe`)?.focus()
}

function showModal(kind, build) {
  closeModal()
  const scrim = el('div', { class: 'scrim' })
  // A modal holding unsaved typing says so through keepOpen, so a stray click beside it loses nothing.
  scrim.addEventListener('pointerdown', (e) => e.target === scrim && openModal?.keepOpen?.() !== true && closeModal())
  openModal = { kind, node: scrim }
  build(scrim, openModal)
  $('#layer').append(scrim)
}

function confirmRemove(project) {
  showModal('remove', (scrim) => {
    scrim.append(
      el(
        'div',
        { class: 'modal', style: 'width: min(460px, calc(100vw - 48px))' },
        el('header', {}, el('h2', { text: `Remove ${project.name}?` })),
        el(
          'div',
          { class: 'body' },
          el('p', {
            class: 'sub',
            text: 'Its agent is stopped and it leaves the sidebar. Nothing is deleted: the folder, its chats and its settings stay on disk, and adding it again brings them back.',
          }),
        ),
        el(
          'footer',
          {},
          el('button', { class: 'secondary', text: 'Cancel', onclick: closeModal }),
          el('button', {
            class: 'primary',
            text: 'Remove',
            onclick: () => {
              closeModal()
              send('remove', { id: project.id })
            },
          }),
        ),
      ),
    )
  })
}

/**
 * The settings-source chooser, shared by the Add dialog and "Settings source…".
 *
 * Link uses an existing file in place; Copy takes a copy; New starts empty. Link is the default
 * when a Light Code config exists, because that is the case the user described: "use all the
 * connections that were added in that codebase".
 */
function configChooser(state, rerender) {
  const choice = (mode, icon, title, text) =>
    el(
      'button',
      {
        class: `choice${state.mode === mode ? ' selected' : ''}`,
        onclick: () => {
          state.mode = mode
          if (mode !== 'new' && state.source === undefined && state.sources.length > 0) state.source = state.sources[0].path
          rerender()
        },
      },
      el('b', { html: `${svg(ICONS[icon])}${title}` }),
      el('span', { text }),
    )
  const parts = [
    el(
      'div',
      { class: 'choices' },
      choice('link', 'link', 'Link', 'Use an existing config in place. Changes reach both.'),
      choice('copy', 'copy', 'Copy', 'Start from a copy. Independent afterwards.'),
      choice('new', 'plus', 'New', 'Empty settings, set up in this window.'),
    ),
  ]
  if (state.mode !== 'new') {
    const options = [...state.sources]
    if (state.source !== undefined && options.every((s) => s.path !== state.source)) {
      options.push({ label: 'Chosen file', detail: '', path: state.source })
    }
    parts.push(
      el(
        'div',
        { class: 'sources' },
        state.loading ? el('div', { class: 'note', html: `<span class="spinner"></span> Looking for Light Code settings on this machine…` }) : null,
        ...options.map((s) =>
          el(
            'button',
            {
              class: `source${state.source === s.path ? ' selected' : ''}`,
              title: s.path,
              onclick: () => {
                state.source = s.path
                rerender()
              },
            },
            el('span', { class: 'radio' }),
            el('span', { class: 'meta' }, el('b', { text: s.label }), el('span', { text: [s.detail, s.path].filter(Boolean).join(' · ') })),
          ),
        ),
        !state.loading && options.length === 0
          ? el('div', { class: 'note', html: `${svg(ICONS.info)}<span>No Light Code settings were found on this machine. Choose a file, or start with New.</span>` })
          : null,
        el('div', {}, el('button', { class: 'link', text: 'Choose a config.json…', onclick: () => send('pickConfig') })),
      ),
    )
    parts.push(
      el('div', {
        class: 'note',
        html: `${svg(ICONS.key)}<span>API keys and passwords are not inside a config file. Ones kept by VS Code cannot be read by another app, so enter each once in this window's Settings — Fire Code then shares it with every codebase.</span>`,
      }),
    )
  }
  return parts
}

/** A draft of JupyterHub settings, from a codebase's or empty. */
function hubDraft(hub) {
  return {
    url: hub?.url ?? '',
    user: hub?.user ?? '',
    server: hub?.server ?? '',
    folders: (hub?.folders ?? []).map((f) => (f === '' ? '/' : f)).join('\n'),
    kernel: hub?.kernel ?? '',
    token: '',
    credential: hub?.credential ?? '',
    tokenMode: hub?.credential ? 'keep' : 'paste',
    credentialLabel: hub?.credentialLabel,
  }
}

/** What is sent for a draft; the token only when one was typed, and only to Fire Code itself. */
function hubPayload(draft) {
  return {
    url: draft.url.trim(),
    user: draft.user.trim(),
    server: draft.server.trim() || null,
    folders: draft.folders.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0),
    kernel: draft.kernel.trim() || null,
    token: draft.tokenMode === 'paste' ? draft.token.trim() || null : null,
    credential: draft.tokenMode === 'saved' ? draft.credential || null : null,
  }
}

/** What the hub form still needs, in words for the button's tooltip; undefined when it is complete. */
const hubMissing = (draft) =>
  !/^https?:\/\/\S+/.test(draft.url.trim())
    ? 'Enter the hub address, starting with https://.'
    : draft.user.trim().length === 0
      ? 'Enter your hub user name.'
      : draft.folders.trim().length === 0
        ? 'Enter at least one folder.'
        : draft.tokenMode === 'keep' || (draft.tokenMode === 'paste' ? draft.token.trim().length > 0 : draft.credential.length > 0)
          ? undefined
          : draft.tokenMode === 'paste'
            ? 'Paste the hub token.'
            : 'Choose the saved credential holding the hub token.'

function hubFields(draft, render) {
  const field = (key, label, placeholder, hint, type = 'text') => {
    const input = el(type === 'area' ? 'textarea' : 'input', {
      ...(type === 'area' ? { rows: '4' } : { type }),
      placeholder,
      spellcheck: 'false',
      autocomplete: 'off',
      'aria-label': label,
    })
    input.value = draft[key]
    input.addEventListener('input', () => {
      draft[key] = input.value
      render.soft?.()
    })
    return [el('label', { class: 'field-label', text: label }), input, hint ? el('div', { class: 'field-hint', text: hint }) : null]
  }
  const secrets = (model.credentials ?? []).filter((c) => c.kind !== 'login')
  const tokenModes = [
    ...(draft.credentialLabel || draft.tokenMode === 'keep' ? [['keep', 'Keep current']] : []),
    ['paste', 'Paste a token'],
    ['saved', 'Saved credential'],
  ]
  let tokenField
  if (draft.tokenMode === 'paste') {
    const input = el('input', { type: 'password', placeholder: 'From the hub: Token page (…/hub/token)', autocomplete: 'off', 'aria-label': 'JupyterHub token' })
    input.value = draft.token
    input.addEventListener('input', () => {
      draft.token = input.value
      render.soft?.()
    })
    tokenField = input
  } else if (draft.tokenMode === 'saved') {
    if (secrets.length === 0) {
      tokenField = el('div', { class: 'field-hint', text: 'No saved credentials yet — paste the token instead, and it is saved as one.' })
    } else {
      const select = el('select', { 'aria-label': 'Credential holding the token', class: 'env-select' },
        el('option', { value: '', text: 'Choose…', selected: draft.credential === '' }),
        ...secrets.map((c) => el('option', { value: c.id, text: c.label, title: c.label, selected: c.id === draft.credential })),
      )
      select.addEventListener('change', () => {
        draft.credential = select.value
        render.soft?.()
      })
      tokenField = select
    }
  } else {
    tokenField = el('div', { class: 'field-hint', text: `Using ${draft.credentialLabel ?? 'the saved token'}. Replace it in Credentials, or paste a new one here.` })
  }
  return [
    el('div', { class: 'note', html: `${svg(ICONS.info)}<span>Fire Code keeps a copy of these folders on this computer so search is fast. Your agent's edits are saved back to the hub, never over a newer change made there, and code runs <b>on the hub</b>, where its libraries are.</span>` }),
    ...field('url', 'Hub address', 'https://jupyter.example.com', null),
    ...field('user', 'Your JupyterHub user name', 'e.g. ann', null),
    ...field('folders', 'Folders on your hub server', 'projects/risk\nshared/reports', 'One per line, from your home folder on the hub. Write / for all of it.', 'area'),
    el('label', { class: 'field-label', text: 'API token' }),
    el('div', { class: 'segmented small' },
      ...tokenModes.map(([mode, label]) =>
        el('button', { class: draft.tokenMode === mode ? 'on' : '', text: label, onclick: () => { draft.tokenMode = mode; render() } }),
      ),
    ),
    tokenField,
    el('div', { class: 'field-hint', text: 'Kept encrypted in Credentials and only ever sent to this hub. Never shown again.' }),
    ...field('server', 'Named server (optional)', 'Leave empty for your default server', null),
    ...field('kernel', 'Kernel (optional)', 'e.g. python3 — empty uses the hub\'s default', null),
  ]
}

function openHubSettings(project) {
  showModal('hub', (scrim, modal) => {
    const draft = hubDraft(project.hub)
    const card = el('div', { class: 'modal' })
    scrim.append(card)
    let save
    const render = () => {
      // A redraw (choosing settings, switching the token field) keeps the place being read.
      const scrolled = card.querySelector('.body')?.scrollTop ?? 0
      save = why(el('button', {
        class: 'primary',
        text: 'Save and restart agent',
        onclick: () => {
          send('updateHub', { id: project.id, hub: hubPayload(draft) })
          closeModal()
        },
      }), hubMissing(draft))
      card.replaceChildren(
        el('header', {}, el('h2', { text: `JupyterHub — ${project.name}` }), el('p', { class: 'sub', text: 'Where these folders are, and how to reach them.' })),
        el('div', { class: 'body' }, ...hubFields(draft, render)),
        el('footer', {}, el('span', { class: 'spacer' }), el('button', { class: 'secondary', text: 'Cancel', onclick: closeModal }), save),
      )
      const body = card.querySelector('.body')
      if (body) body.scrollTop = scrolled
    }
    render.soft = () => {
      if (save) why(save, hubMissing(draft))
    }
    modal.refresh = render
    render()
    send('credentials')
  })
}

function openAdd() {
  showModal('add', (scrim, modal) => {
    const state = { folder: undefined, name: '', mode: 'new', source: undefined, sources: [], recent: [], loading: true, busy: false, where: 'local', hub: hubDraft() }
    const card = el('div', { class: 'modal' })
    scrim.append(card)
    const render = () => {
      const folderPart =
        state.folder === undefined
          ? [
              el(
                'button',
                { class: 'folder-drop', onclick: () => send('pickFolder') },
                el('span', { html: svg(ICONS.folder) }),
                el('b', { text: 'Choose a folder…' }),
                el('span', { text: 'Any codebase on this machine — nothing is copied or moved.' }),
              ),
              state.recent.length > 0 ? el('label', { class: 'field-label', text: 'Recent projects' }) : null,
              state.recent.length > 0
                ? el(
                    'div',
                    { class: 'recent' },
                    ...state.recent.map((r) =>
                      el(
                        'button',
                        { class: 'recent-row', title: r.path, onclick: () => modal.onFolder({ path: r.path, name: r.name, hasWorkspaceConfig: false }) },
                        avatar(r.name),
                        el('span', { class: 'meta' }, el('b', { text: r.name }), el('span', { text: r.path })),
                        el('span', { class: 'tag', text: r.from }),
                      ),
                    ),
                  )
                : null,
            ]
          : [
              el(
                'div',
                { class: 'folder-card' },
                avatar(state.name || '?'),
                el('span', { class: 'path' }, el('b', { text: state.name }), el('span', { text: state.folder })),
                el('button', { class: 'secondary', text: 'Change', onclick: () => send('pickFolder') }),
              ),
              el('label', { class: 'field-label', text: 'Name' }),
              (() => {
                const input = el('input', { type: 'text', value: state.name, placeholder: 'Shown in the sidebar' })
                input.addEventListener('input', () => {
                  state.name = input.value
                })
                return input
              })(),
              state.hasWorkspaceConfig
                ? el('div', { class: 'note ok', html: `${svg(ICONS.check)}<span>This folder has its own <b>.lightcode/config.json</b>; its project settings are used automatically.</span>` })
                : null,
              el('label', { class: 'field-label', text: 'Light Code settings' }),
              ...configChooser(state, render),
            ]

      // A redraw (choosing settings, switching the token field) keeps the place being read.
      const scrolled = card.querySelector('.body')?.scrollTop ?? 0
      const onHub = state.where === 'hub'
      const settingsReady = state.mode === 'new' || state.source !== undefined
      const addBlocked = () =>
        state.busy
          ? 'Adding - wait a moment.'
          : onHub
            ? hubMissing(state.hub) ?? (settingsReady ? undefined : 'Choose which settings file to link or copy.')
            : state.folder === undefined
              ? 'Choose the folder first.'
              : settingsReady
                ? undefined
                : 'Choose which settings file to link or copy.'
      const nameInput = el('input', { type: 'text', value: state.name, placeholder: 'Shown in the sidebar (optional)' })
      nameInput.addEventListener('input', () => (state.name = nameInput.value))
      const hubPart = [
        ...hubFields(state.hub, render),
        el('label', { class: 'field-label', text: 'Name' }),
        nameInput,
        el('label', { class: 'field-label', text: 'Light Code settings' }),
        ...configChooser(state, render),
      ]
      card.replaceChildren(
        el('header', {}, el('h2', { text: 'Add a codebase' }), el('p', { class: 'sub', text: 'It gets its own Light Code agent, running beside the others.' })),
        el(
          'div',
          { class: 'body' },
          el('div', { class: 'segmented' },
            el('button', { class: onHub ? '' : 'on', text: 'On this computer', onclick: () => { state.where = 'local'; render() } }),
            el('button', { class: onHub ? 'on' : '', text: 'On JupyterHub', onclick: () => { state.where = 'hub'; render() } }),
          ),
          ...(onHub ? hubPart : folderPart),
        ),
        el(
          'footer',
          {},
          el('span', { class: 'spacer' }),
          el('button', { class: 'secondary', text: 'Cancel', onclick: closeModal }),
          why(el('button', {
            class: 'primary',
            text: state.busy ? 'Adding…' : 'Add codebase',
            onclick: () => {
              state.busy = true
              render()
              if (state.where === 'hub') send('addHub', { name: state.name, hub: hubPayload(state.hub), mode: state.mode, source: state.mode === 'new' ? null : state.source })
              else send('add', { path: state.folder, name: state.name, mode: state.mode, source: state.mode === 'new' ? null : state.source })
              setTimeout(() => {
                state.busy = false
                if (openModal === modal) render()
              }, 4000)
            },
          }), addBlocked()),
        ),
      )
      const body = card.querySelector('.body')
      if (body) body.scrollTop = scrolled
    }
    // Typing in the hub form only re-checks the button, so the box being typed in keeps its focus.
    render.soft = () => {
      const button = card.querySelector('footer .primary')
      if (button)
        why(button, state.busy
          ? 'Adding - wait a moment.'
          : hubMissing(state.hub) ?? (state.mode === 'new' || state.source !== undefined ? undefined : 'Choose which settings file to link or copy.'))
    }
    modal.refresh = render
    modal.onFolder = (m) => {
      if (m.existingId) {
        closeModal()
        select(m.existingId)
        notice(`${m.name} is already in Fire Code.`)
        return
      }
      state.folder = m.path
      state.name = m.name
      state.hasWorkspaceConfig = m.hasWorkspaceConfig
      render()
    }
    modal.onConfigFile = (path) => {
      state.source = path
      if (state.mode === 'new') state.mode = 'link'
      render()
    }
    modal.onSources = (m) => {
      state.sources = m.sources
      state.recent = m.recent
      state.loading = false
      if (state.sources.length > 0 && state.mode === 'new' && state.source === undefined) {
        state.mode = 'link'
        state.source = state.sources[0].path
      }
      render()
    }
    render()
    send('sources')
    send('credentials')
  })
}

function openConfigChooser(project) {
  showModal('config', (scrim, modal) => {
    const state = {
      mode: project.configMode,
      source: project.configSource ?? undefined,
      sources: [],
      loading: true,
    }
    const card = el('div', { class: 'modal' })
    scrim.append(card)
    const render = () => {
      card.replaceChildren(
        el('header', {}, el('h2', { text: `Settings source — ${project.name}` }), el('p', { class: 'sub', text: `Now: ${project.configMode === 'new' ? 'its own settings' : `${project.configMode === 'link' ? 'linked to' : 'copied from'} ${project.configSource}`}` }), project.configInUse && project.configFile && project.configInUse.toLowerCase() !== project.configFile.toLowerCase() ? el('p', { class: 'sub', text: `Its chats run on ${project.configInUse}, the settings file for every codebase (Settings). What you choose here applies when that is switched off.` }) : null),
        el('div', { class: 'body' }, ...configChooser(state, render), state.mode === 'copy' ? el('div', { class: 'note', html: `${svg(ICONS.info)}<span>Copying replaces this codebase's own settings file. The current one is kept beside it as a backup.</span>` }) : null),
        el(
          'footer',
          {},
          el('span', { class: 'spacer' }),
          el('button', { class: 'secondary', text: 'Cancel', onclick: closeModal }),
          why(el('button', {
            class: 'primary',
            text: 'Apply and restart agent',
            onclick: () => {
              send('changeConfig', { id: project.id, mode: state.mode, source: state.mode === 'new' ? null : state.source })
              closeModal()
            },
          }), state.mode !== 'new' && state.source === undefined ? 'Choose which settings file to link or copy.' : undefined),
        ),
      )
    }
    modal.onConfigFile = (path) => {
      state.source = path
      render()
    }
    modal.onSources = (m) => {
      // Not offered its own file as a source.
      state.sources = m.sources.filter((s) => s.path.toLowerCase() !== project.configFile.toLowerCase())
      state.loading = false
      render()
    }
    render()
    send('sources')
  })
}

/**
 * Fire Open Code: which OpenCode runs (Settings > OpenCode). Chosen with Browse - opencode.exe, npm's opencode.cmd,
 * or its folder - or found by itself (the environment variable, then PATH, either OpenCode 1 or 2).
 */
function openCodeProgramRow() {
  const p = model.opencodeProgram
  const status =
    p === undefined
      ? 'Looking for OpenCode…'
      : p.program == null
        ? 'OpenCode was not found. Install it (npm i -g @opencode/cli), or choose its program with Browse.'
        : `${p.checking ? 'Checking the version of' : p.version ?? 'Did not answer --version:'} ${p.checking || p.version == null ? p.program : `— ${p.program}`}${p.chosen ? '' : ' (found by itself)'}`
  return el(
    'div',
    { class: 'row' },
    el('span', { class: 'meta' }, el('b', { text: 'OpenCode' }), el('span', { text: status })),
    el(
      'div',
      { class: 'inline' },
      el('button', { class: 'secondary', text: 'Browse…', title: 'Choose opencode.exe, or the opencode.cmd npm installed', onclick: () => send('pickOpenCodeProgram') }),
      p?.chosen ? el('button', { class: 'secondary', text: 'Find by itself', title: 'Forget the chosen program and find OpenCode on PATH again', onclick: () => send('saveOpenCodeProgram', { path: null }) }) : null,
    ),
  )
}

function openSettings() {
  if (model.openCode) send('openCodeProgram')
  showModal('settings', (scrim, modal) => {
    const card = el('div', { class: 'modal', style: 'width: min(560px, calc(100vw - 48px))' })
    scrim.append(card)
    const patch = (changes) => {
      Object.assign(model.settings, changes)
      send('settings', { patch: changes })
      modal.refresh()
    }
    const toggle = (on, change) => el('button', { class: `toggle${on ? ' on' : ''}`, role: 'switch', 'aria-checked': String(on), onclick: () => change(!on) })
    modal.refresh = () => {
      const s = model.settings
      const sleepOptions = [
        [0, 'Never'],
        [15, '15 min'],
        [30, '30 min'],
        [60, '1 hour'],
        [120, '2 hours'],
      ]
      const current = appearance()
      const hexInput = el('input', { type: 'text', value: current.accent, 'aria-label': 'Accent colour', spellcheck: 'false' })
      hexInput.addEventListener('change', () => {
        const typed = hexInput.value.trim()
        const value = typed.startsWith('#') ? typed : '#' + typed
        if (validHex(value)) patch({ accent: value.toLowerCase() })
        else {
          hexInput.value = current.accent
          notice('An accent colour is six hex digits, like #f26b1d.', 'error')
        }
      })
      card.replaceChildren(
        el('header', {}, el('h2', { text: 'Settings' }), el('p', { class: 'sub', text: `Fire Code ${model.version}` })),
        el(
          'div',
          { class: 'body' },
          el(
            'div',
            { class: 'row' },
            el('span', { class: 'meta' }, el('b', { text: 'Theme' }), el('span', { text: "Fire Code and every codebase's chat follow it." })),
            el(
              'div',
              { class: 'segmented' },
              ...[
                ['system', 'System'],
                ['light', 'Light'],
                ['dark', 'Dark'],
              ].map(([value, label]) => el('button', { class: current.theme === value ? 'on' : '', text: label, onclick: () => patch({ theme: value }) })),
            ),
          ),
          el(
            'div',
            { class: 'row stacked' },
            el('span', { class: 'meta' }, el('b', { text: 'Accent colour' }), el('span', { text: "Buttons, selection and your messages, in Fire Code and every chat. Role colours stay each chat's own." })),
            el(
              'div',
              { class: 'swatches' },
              ...ACCENTS.map((hex) =>
                el('button', { class: 'swatch' + (current.accent === hex ? ' on' : ''), style: 'background: ' + hex, title: hex, 'aria-label': hex, onclick: () => patch({ accent: hex }) }),
              ),
              hexInput,
            ),
          ),
          el(
            'div',
            { class: 'row' },
            el('span', { class: 'meta' }, el('b', { text: 'Sleep idle codebases after' }), el('span', { text: 'Frees memory. Never while an agent is working or waiting for you. A sleeping codebase is woken in time for its schedules.' })),
            el(
              'div',
              { class: 'segmented' },
              ...sleepOptions.map(([value, label]) =>
                el('button', { class: s.sleepMinutes === value ? 'on' : '', text: label, onclick: () => patch({ sleepMinutes: value }) }),
              ),
            ),
          ),
          el(
            'div',
            { class: 'row' },
            el('span', { class: 'meta' }, el('b', { text: 'Unload hidden chat pages after' }), el('span', { text: 'Frees the memory of a chat page you are not looking at, while its agent keeps running. Never while it is working or waiting for you. Opening it again takes a moment.' })),
            el(
              'div',
              { class: 'segmented' },
              ...[[0, 'Never'], [2, '2 min'], [5, '5 min'], [15, '15 min']].map(([value, label]) =>
                el('button', { class: (s.unloadMinutes ?? 5) === value ? 'on' : '', text: label, onclick: () => patch({ unloadMinutes: value }) }),
              ),
            ),
          ),
          globalConfigRow(),
          el(
            'div',
            { class: 'row' },
            el('span', { class: 'meta' }, el('b', { text: 'Start recent codebases at launch' }), el('span', { text: 'They are ready before you click them.' })),
            toggle(s.startAtLaunch === true, (on) => patch({ startAtLaunch: on })),
          ),
          el(
            'div',
            { class: 'row' },
            el('span', { class: 'meta' }, el('b', { text: 'Keep a new chat ready' }), el('span', { text: `The next chat of the codebase on screen is started ahead of time, so + opens it at once. Uses some memory (about ${model.openCode ? '500' : '300'} MB, and the MCP servers again); skipped when memory is short.` })),
            toggle(s.keepChatReady === true, (on) => patch({ keepChatReady: on })),
          ),
          el(
            'div',
            { class: 'row' },
            el('span', { class: 'meta' }, el('b', { text: 'Restart agents automatically' }), el('span', { text: model.openCode
              ? 'When an agent, or its OpenCode, stops unexpectedly, it is started again and its conversation reopened. A reply that was cut off is not continued by itself: ask for it again. At most three times in ten minutes. Never one you stopped or put to sleep.'
              : 'When an agent stops unexpectedly, it is started again and carries on with what it was doing. At most three times in ten minutes. Never one you stopped or put to sleep.' })),
            toggle(s.restartStoppedAgents !== false, (on) => patch({ restartStoppedAgents: on })),
          ),
          el(
            'div',
            { class: 'row' },
            el(
              'span',
              { class: 'meta' },
              el('b', { text: 'Reach beyond the codebase' }),
              el('span', { text: 'Agents may read any drive or shared folder, and write anywhere — asking you every time they write outside the codebase. Keys, passwords and Windows folders stay off-limits. Applies when a codebase next starts.' }),
            ),
            toggle(s.reachAnywhere !== false, (on) => patch({ reachAnywhere: on })),
          ),
          el(
            'div',
            { class: 'row' },
            el('span', { class: 'meta' }, el('b', { text: 'Windows notifications' }), el('span', { text: 'When a background agent finishes, needs approval, or sends one with notify.' })),
            toggle(s.notifications, (on) => patch({ notifications: on })),
          ),
          el(
            'div',
            { class: 'row' },
            el(
              'span',
              { class: 'meta' },
              el('b', { text: 'Monitoring' }),
              el('span', {
                text:
                  model.monitoring?.enabled === true
                    ? `On — ${(model.monitoring.monitors ?? []).length} monitor(s). Agents can create and control monitors; idle chats were restarted to get the tools.`
                    : 'A dashboard of checks that run on a schedule, coloured by alert rules, with Windows notifications at the levels you choose. Agents create them.',
              }),
            ),
            el(
              'div',
              { class: 'inline' },
              model.monitoring?.enabled === true ? el('button', { class: 'secondary', text: 'Open', onclick: () => (closeModal(), openDashboard()) }) : null,
              el('button', { class: 'secondary', text: 'Settings…', onclick: openMonitorSettings }),
              toggle(model.monitoring?.enabled === true, (on) => monitorOp('settings', { patch: { enabled: on } })),
            ),
          ),
          el(
            'div',
            { class: 'row' },
            el(
              'span',
              { class: 'meta' },
              el('b', { text: 'Environment' }),
              el('span', { text: environmentSummary(s) }),
            ),
            el('button', { class: 'secondary', text: 'Edit…', onclick: openEnvironment }),
          ),
          model.openCode ? openCodeProgramRow() : null,
          el(
            'div',
            { class: 'row' },
            el(
              'span',
              { class: 'meta' },
              el('b', { text: 'Setup' }),
              el('span', { text: 'Your codebases and their open chats, to set up another computer the same way.' }),
            ),
            el('button', { class: 'secondary', text: 'Export…', title: 'Save every codebase and its open chats to a file', onclick: openSetupExport }),
            el('button', { class: 'secondary', text: 'Import…', title: 'Add the codebases from a setup file, choosing their folders here', onclick: () => send('chooseSetupImport') }),
          ),
          el(
            'div',
            { class: 'row' },
            el('span', { class: 'meta' }, el('b', { text: 'Data folder' }), el('span', { text: model.dataFolder })),
            el('button', { class: 'secondary', text: 'Open', onclick: () => send('openDataFolder') }),
          ),
          model.hasSource
            ? el(
                'div',
                { class: 'row' },
                el('span', { class: 'meta' }, el('b', { text: 'Export source code' }), el('span', { text: 'The whole Light Code repository this build was made from, as a zip that builds offline.' })),
                el('button', { class: 'secondary', text: 'Export…', onclick: () => send('exportSource') }),
              )
            : null,
          el(
            'div',
            { class: 'row' },
            el('span', { class: 'meta' }, el('b', { text: 'Keyboard' }), el('span', { html: '<kbd>Ctrl K</kbd> switch · <kbd>Ctrl N</kbd> add · <kbd>Ctrl B</kbd> sidebar · <kbd>Ctrl 1–9</kbd> jump · <kbd>Ctrl Tab</kbd> next · <kbd>Ctrl ,</kbd> settings' })),
          ),
        ),
        el('footer', {}, el('button', { class: 'primary', text: 'Done', onclick: closeModal })),
      )
    }
    modal.refresh()
  })
}

// ─── Setup: moving to another computer ───────────────────────────────────────
//
// Export writes every codebase with its open chats (by name) and, if ticked, its Light Code settings;
// Import shows each one with its folder - changeable, since folders differ between computers - and
// adds the ticked ones. Rust does the reading and writing (setup.rs); no secret is ever in the file.

function openSetupExport() {
  showModal('setupExport', (scrim) => {
    let settings = true
    const box = el('input', { type: 'checkbox', checked: true, 'aria-label': 'Include each codebase’s Light Code settings' })
    box.addEventListener('change', () => (settings = box.checked))
    scrim.append(
      el(
        'div',
        { class: 'modal', style: 'width: min(500px, calc(100vw - 48px))' },
        el('header', {}, el('h2', { text: 'Export setup' })),
        el(
          'div',
          { class: 'body' },
          el('p', {
            class: 'sub',
            text: `${model.projects.length} codebase${model.projects.length === 1 ? '' : 's'}, each with its open chats by name. JupyterHub codebases keep their hub, user and folders. Conversations are not included, and no password or token is: export credentials separately (Settings → Credentials) if the other computer needs them.`,
          }),
          el('label', { class: 'check-row' }, box, el('span', { text: ' Include each codebase’s Light Code settings (providers, MCP servers, skills folders…). They hold no secrets, only the names of them.' })),
        ),
        el(
          'footer',
          {},
          el('button', { class: 'secondary', text: 'Cancel', onclick: closeModal }),
          el('button', {
            class: 'primary',
            text: 'Export…',
            onclick: () => {
              closeModal()
              send('exportSetup', { settings })
            },
          }),
        ),
      ),
    )
  })
}

function openSetupImport(file, items) {
  showModal('setupImport', (scrim, modal) => {
    const rows = items.map((item) => ({
      item,
      chosen: !item.added && (item.hub !== null || item.exists),
      path: item.path,
      added: item.added,
      settings: item.hasSettings,
      credential: item.hub?.credential ?? '',
      token: '',
    }))
    modal.keepOpen = () => true
    const card = el('div', { class: 'modal', style: 'width: min(680px, calc(100vw - 48px))' })
    scrim.append(card)
    const render = () => {
      const secrets = (model.credentials ?? []).filter((c) => c.kind !== 'login')
      const list = rows.map((row, index) => {
        const { item } = row
        const tick = el('input', { type: 'checkbox', checked: row.chosen, 'aria-label': `Import ${item.name}` })
        tick.addEventListener('change', () => {
          row.chosen = tick.checked
          render()
        })
        const chats = `${item.chats.length} chat${item.chats.length === 1 ? '' : 's'}: ${item.chats.join(', ')}`
        let where
        if (item.hub !== null) {
          const select = el(
            'select',
            { class: 'env-select', 'aria-label': `Credential holding ${item.name}'s JupyterHub token` },
            el('option', { value: '', text: secrets.length === 0 ? 'No saved credentials - paste the token' : 'Paste a token instead…', selected: row.credential === '' }),
            ...secrets.map((c) => el('option', { value: c.id, text: c.label, selected: c.id === row.credential })),
          )
          select.addEventListener('change', () => {
            row.credential = select.value
            render()
          })
          const token = el('input', { type: 'password', placeholder: 'JupyterHub token (…/hub/token)', autocomplete: 'off', 'aria-label': `${item.name} JupyterHub token` })
          token.value = row.token
          token.addEventListener('input', () => (row.token = token.value))
          where = el(
            'div',
            {},
            el('div', { class: 'field-hint', text: `JupyterHub ${item.hub.user} at ${item.hub.url} · ${item.hub.folders.join(', ')}` }),
            select,
            row.credential === '' ? token : null,
            item.hub.credentialLabel && row.credential === '' && item.hub.credential === null
              ? el('div', { class: 'field-hint', text: `The token was in a credential called “${item.hub.credentialLabel}”, which is not saved here - import it from Settings → Credentials, or paste the token.` })
              : null,
          )
        } else {
          const input = el('input', { type: 'text', value: row.path, spellcheck: 'false', 'aria-label': `Folder for ${item.name}` })
          input.addEventListener('change', () => {
            row.path = input.value.trim()
            row.added = false
          })
          where = el(
            'div',
            {},
            el('div', { style: 'display: flex; gap: 6px' }, input, el('button', { class: 'secondary', text: 'Browse…', onclick: () => send('pickSetupFolder', { index }) })),
            row.added
              ? el('div', { class: 'field-hint', text: 'This folder is already in Fire Code - choose another, or leave this one unticked.' })
              : !item.exists && row.path === item.path
                ? el('div', { class: 'field-hint', text: 'Not found on this computer - choose where this codebase is.' })
                : null,
          )
        }
        const settingsBox = el('input', { type: 'checkbox', checked: row.settings, 'aria-label': `Use ${item.name}'s settings from the file` })
        settingsBox.addEventListener('change', () => (row.settings = settingsBox.checked))
        return el(
          'div',
          { class: 'row', style: 'align-items: flex-start; gap: 10px' },
          tick,
          el(
            'div',
            { style: `flex: 1; min-width: 0; ${row.chosen ? '' : 'opacity: .55'}` },
            el('b', { text: item.name }),
            el('div', { class: 'field-hint', text: chats }),
            where,
            item.hasSettings ? el('label', { class: 'check-row' }, settingsBox, el('span', { text: ' Use its Light Code settings from the file' })) : null,
          ),
        )
      })
      const count = rows.filter((r) => r.chosen).length
      card.replaceChildren(
        el('header', {}, el('h2', { text: 'Import setup' })),
        el(
          'div',
          { class: 'body', style: 'max-height: 60vh; overflow: auto' },
          el('p', { class: 'sub', text: `From ${file}. Point each codebase at its folder on this computer; JupyterHub codebases keep their hub and need their token here. Each arrives with its chats, empty.` }),
          ...list,
        ),
        el(
          'footer',
          {},
          el('button', { class: 'secondary', text: 'Cancel', onclick: closeModal }),
          el('button', {
            class: 'primary',
            text: count === 0 ? 'Import' : `Import ${count}`,
            ...(count === 0 ? { disabled: true, title: 'Tick at least one codebase to import.' } : {}),
            onclick: () =>
              send('importSetup', {
                items: rows
                  .map((row, index) => ({ row, index }))
                  .filter(({ row }) => row.chosen)
                  .map(({ row, index }) => ({
                    index,
                    ...(row.item.hub === null ? { path: row.path } : {}),
                    ...(row.credential !== '' ? { credential: row.credential } : {}),
                    ...(row.token.trim() !== '' ? { token: row.token.trim() } : {}),
                    settings: row.settings,
                  })),
              }),
          }),
        ),
      )
    }
    modal.picked = (index, path, added) => {
      const row = rows[index]
      if (row === undefined) return
      row.path = path
      row.added = added
      row.chosen = !added
      render()
    }
    modal.refresh = render
    render()
    send('credentials')
  })
}

/** One line for the Settings row: what Fire Code adds to every agent's environment. */
/**
 * One settings file for every codebase (prepare.rs). Offered from the files codebases already use: every chat then runs
 * on it, and Fire Code works out uv, the Python environment and every MCP server's tools once at launch, so chats start
 * without waiting for them.
 */
function globalConfigRow() {
  const p = model.prepare ?? {}
  const files = []
  for (const project of model.projects ?? []) {
    const file = project.configFile
    if (!file) continue
    const known = files.find((f) => f.file.toLowerCase() === file.toLowerCase())
    if (known) known.names.push(project.name)
    else files.push({ file, names: [project.name] })
  }
  const chosen = p.globalConfig ?? model.settings.globalConfig ?? ''
  if (chosen && !files.some((f) => f.file.toLowerCase() === chosen.toLowerCase())) files.push({ file: chosen, names: [] })
  const select = el(
    'select',
    { 'aria-label': 'One settings file for every codebase', onchange: () => send('globalConfig', { file: select.value || null }) },
    el('option', { value: '', text: 'Off - each codebase uses its own' }),
    ...files.map((f) => el('option', { value: f.file, text: `${f.names.length > 0 ? f.names.join(', ') : 'Chosen file'} - ${f.file}` })),
  )
  select.value = files.find((f) => f.file.toLowerCase() === chosen.toLowerCase())?.file ?? ''
  const report = p.report
  const status = !chosen
    ? 'Each codebase runs on its own settings file, and each chat checks uv, Python and the MCP servers when it starts.'
    : p.missing
      ? 'That file no longer exists: each codebase uses its own until you choose another.'
      : p.running
        ? 'Preparing - working out uv, the Python environment and every MCP server’s tools once, for every chat…'
        : p.error
          ? p.error
          : report
            ? `Prepared ${monAgo(Math.round(report.at / 1000))} in ${report.seconds} s: ${report.python} ${report.mcpReady.length} MCP server(s) ready${report.mcpFailed.length ? `, ${report.mcpFailed.length} not (${report.mcpFailed.map((f) => `${f.name}: ${f.reason}`).join('; ')})` : ''}${report.unfinished?.length ? `. Not finished in time, so each chat finishes it itself: ${report.unfinished.join(', ')}` : ''}. New and woken chats use this instead of checking again.`
            : 'Chosen. It is prepared when Fire Code starts.'
  return el(
    'div',
    { class: 'row stacked' },
    el(
      'span',
      { class: 'meta' },
      el('b', { text: 'One settings file for every codebase' }),
      el('span', { text: 'Every chat in every codebase runs on the file chosen here. Fire Code then checks uv, the Python environment and every MCP server once when it starts, so chats start at once instead of each checking again. Per-project values in that file still apply to their own codebase.' }),
    ),
    el(
      'div',
      { class: 'inline' },
      select,
      chosen && !p.missing
        ? why(el('button', { class: 'secondary', text: p.running ? 'Preparing…' : 'Prepare again', onclick: () => send('globalConfig', { again: true }) }), p.running ? 'Preparing now.' : undefined)
        : null,
    ),
    el('span', { class: `hint${p.error || p.missing ? ' error' : ''}`, text: status }),
  )
}

function environmentSummary(s) {
  const folders = (s.pathPrefix ?? []).length
  const vars = (s.env ?? []).length
  const script = s.startupScript ? 1 : 0
  if (folders === 0 && vars === 0 && script === 0) return 'A startup script, folders to put on PATH and variables for every agent. None set.'
  const parts = []
  if (script) parts.push('startup script')
  if (folders > 0) parts.push(`${folders} folder${folders === 1 ? '' : 's'} on PATH`)
  if (vars > 0) parts.push(`${vars} variable${vars === 1 ? '' : 's'}`)
  return `${parts.join(' · ')} — given to every agent Fire Code starts.`
}

/**
 * Settings → Environment. Edited as a draft and saved as a whole, because Rust validates it as a
 * whole (a name listed twice is a property of the list). Values typed here are stored in Fire Code's
 * state file; a secret should come from a saved credential instead, which is resolved each time an
 * agent starts and never written here.
 */
function openEnvironment() {
  showModal('environment', (scrim, modal) => {
    const card = el('div', { class: 'modal', style: 'width: min(640px, calc(100vw - 48px))' })
    scrim.append(card)
    const draft = {
      script: model.settings.startupScript ?? '',
      folders: [...(model.settings.pathPrefix ?? [])],
      env: (model.settings.env ?? []).map((v) => ({ ...v })),
    }
    let status = {}
    let error
    let result
    send('credentials')
    if (draft.folders.length > 0) send('checkFolders', { pathPrefix: draft.folders })

    // Every credential field a variable can take: one for a secret, two for a login.
    const choices = () =>
      (model.credentials ?? []).flatMap((c) =>
        c.kind === 'login'
          ? [
              { value: `${c.id}#username`, label: `${c.label} — username` },
              { value: `${c.id}#password`, label: `${c.label} — password` },
            ]
          : [{ value: `${c.id}#value`, label: c.label }],
      )

    const iconButton = (title, icon, onclick, disabledBecause) =>
      why(el('button', { class: 'icon-btn small', title, 'aria-label': title, html: svg(ICONS[icon]), onclick }), disabledBecause)

    const folderRows = () =>
      draft.folders.map((folder, index) => {
        const input = el('input', { type: 'text', value: folder, placeholder: 'C:\\tools\\bin  or  %USERPROFILE%\\bin', 'aria-label': `PATH folder ${index + 1}`, spellcheck: 'false' })
        input.addEventListener('input', () => (draft.folders[index] = input.value))
        input.addEventListener('change', () => send('checkFolders', { pathPrefix: draft.folders }))
        const known = status[folder.trim()]
        return el(
          'div',
          { class: 'env-row' },
          el('span', { class: 'env-order', text: String(index + 1) }),
          input,
          el('button', { class: 'secondary', text: 'Browse…', onclick: () => send('pickEnvFolder', { index }) }),
          iconButton('Move up', 'up', () => {
            ;[draft.folders[index - 1], draft.folders[index]] = [draft.folders[index], draft.folders[index - 1]]
            render()
          }, index === 0 ? 'Already first on the PATH.' : undefined),
          iconButton('Remove', 'close', () => {
            draft.folders.splice(index, 1)
            render()
          }),
          known !== undefined && !known.exists
            ? el('div', { class: 'env-warning', text: `Not found${known.expanded !== folder.trim() ? ` (${known.expanded})` : ''} — kept, in case it is a share that is offline.` })
            : null,
        )
      })

    const varRows = () =>
      draft.env.map((v, index) => {
        const name = el('input', { type: 'text', value: v.name, placeholder: 'NAME', 'aria-label': `Variable ${index + 1} name`, spellcheck: 'false', class: 'env-name' })
        name.addEventListener('input', () => (v.name = name.value))
        const fromCredential = v.credential !== undefined
        const mode = el('div', { class: 'segmented small' },
          el('button', { class: fromCredential ? '' : 'on', text: 'Value', onclick: () => { v.value = v.value ?? ''; delete v.credential; render() } }),
          el('button', { class: fromCredential ? 'on' : '', text: 'Saved credential', onclick: () => { v.credential = v.credential ?? choices()[0]?.value ?? ''; delete v.value; render() } }),
        )
        let field
        if (fromCredential) {
          const options = choices()
          field =
            options.length === 0
              ? el('span', { class: 'env-hint', text: 'No saved credentials yet — add one on the Credentials page.' })
              : el('select', { 'aria-label': `Variable ${index + 1} credential`, class: 'env-select' },
                  ...options.map((o) => el('option', { value: o.value, text: o.label, selected: o.value === v.credential })),
                )
          if (field.tagName === 'SELECT') {
            if (!options.some((o) => o.value === v.credential)) v.credential = options[0].value
            field.addEventListener('change', () => (v.credential = field.value))
          }
        } else {
          field = el('input', { type: 'text', value: v.value ?? '', placeholder: 'value', 'aria-label': `Variable ${index + 1} value`, spellcheck: 'false' })
          field.addEventListener('input', () => (v.value = field.value))
        }
        return el('div', { class: 'env-row var' }, name, mode, field, iconButton('Remove', 'close', () => { draft.env.splice(index, 1); render() }))
      })

    // What the script left last time it ran: names only - a script may set a token.
    const scriptLine = () => {
      const st = model.scriptStatus
      if (st === undefined || st.state === 'none') return null
      if (st.state === 'running') return el('div', { class: 'note', html: '<span class="spinner"></span><span>Running the startup script… agents wait for it.</span>' })
      if (st.state === 'failed') return el('div', { class: 'form-error', style: 'white-space: pre-wrap', text: st.detail })
      const names = st.names ?? []
      const what = [names.length > 0 ? `set ${names.join(', ')}` : '', st.pathChanged ? 'changed PATH' : ''].filter(Boolean).join(' and ') || 'changed nothing'
      return el('div', { class: st.exitCode === 0 ? 'note ok' : 'form-error' },
        el('span', { text: `Last run ${st.exitCode === 0 ? '' : `(exit code ${st.exitCode}) `}${what}.` }),
      )
    }
    const scriptInput = () => {
      const input = el('input', { type: 'text', value: draft.script, placeholder: 'C:\\team\\setenv.cmd  or  %USERPROFILE%\\setup.ps1', 'aria-label': 'Startup script', spellcheck: 'false' })
      input.addEventListener('input', () => (draft.script = input.value))
      return el('div', { class: 'env-row' }, input,
        el('button', { class: 'secondary', text: 'Browse…', onclick: () => send('pickScript') }),
        why(el('button', { class: 'secondary', text: 'Run now', title: 'Runs the saved script again', onclick: () => send('runScript') }),
          (model.settings.startupScript ?? '') === '' ? 'Save a startup script first.' : model.scriptStatus?.state === 'running' ? 'The script is running now.' : undefined),
      )
    }

    const render = () => {
      card.replaceChildren(
        el('header', {}, el('h2', { text: 'Environment' }), el('p', { class: 'sub', text: 'Given to every agent Fire Code starts, in every codebase and chat.' })),
        el(
          'div',
          { class: 'body' },
          el('label', { class: 'field-label', text: 'Startup script' }),
          el('p', { class: 'env-hint', text: 'A .cmd, .bat or .ps1 run when Fire Code starts. The variables it sets and the folders it adds to PATH are given to every codebase\'s agents; it cannot change Fire Code itself. It must finish on its own — nothing can answer a pause or a prompt. The variables below are applied after it, so they win.' }),
          scriptInput(),
          scriptLine(),
          el('label', { class: 'field-label', text: 'Folders put in front of PATH' }),
          el('p', { class: 'env-hint', text: 'Searched first, in this order, before the PATH Fire Code was started with — so a tool here wins over another copy. Python tools and MCP servers see these too. %NAME% expands.' }),
          ...folderRows(),
          el('button', { class: 'secondary', text: 'Add folder', onclick: () => { draft.folders.push(''); render() } }),
          el('label', { class: 'field-label', text: 'Variables' }),
          el('p', { class: 'env-hint', text: 'Every command an agent runs sees these — so can the model, if a command prints them. Python tools and MCP servers do not, unless their own settings name them. Use a saved credential for anything secret: a typed value is stored in Fire Code\'s settings file.' }),
          ...varRows(),
          el('button', { class: 'secondary', text: 'Add variable', onclick: () => { draft.env.push({ name: '', value: '' }); render() } }),
          error !== undefined ? el('div', { class: 'form-error', text: error }) : null,
          result !== undefined && result.running > 0
            ? el('div', { class: 'note ok', html: `${svg(ICONS.check)}<span>Saved. ${result.running} agent${result.running === 1 ? ' is' : 's are'} running with the old environment.</span>` },
                el('button', { class: 'secondary', text: 'Restart them', onclick: () => { send('restartAll'); result = undefined; render() } }))
            : result !== undefined
              ? el('div', { class: 'note ok', html: `${svg(ICONS.check)}<span>Saved. Agents get it the next time they start.</span>` })
              : null,
        ),
        el(
          'footer',
          {},
          el('span', { class: 'spacer' }),
          el('button', { class: 'secondary', text: 'Close', onclick: closeModal }),
          el('button', {
            class: 'primary',
            text: 'Save',
            onclick: () => {
              error = undefined
              result = undefined
              const env = draft.env.map((v) => (v.credential !== undefined ? { name: v.name, credential: v.credential } : { name: v.name, value: v.value ?? '' }))
              send('saveEnvironment', { pathPrefix: draft.folders, env, startupScript: draft.script.trim() === '' ? null : draft.script.trim() })
            },
          }),
        ),
      )
    }
    modal.saved = (m) => {
      if (m.ok) {
        result = m
        error = undefined
        if (m.folders !== undefined) status = Object.fromEntries(m.folders.map((f) => [f.path.trim(), f]))
      } else error = m.error
      render()
    }
    modal.scriptPicked = (path) => {
      draft.script = path
      render()
    }
    modal.folders = (folders) => {
      status = Object.fromEntries(folders.map((f) => [f.path.trim(), f]))
      render()
    }
    modal.picked = (index, path) => {
      draft.folders[index] = path
      send('checkFolders', { pathPrefix: draft.folders })
      render()
    }
    // A credential list arriving while open fills the pickers.
    modal.refresh = render
    render()
  })
}

function openSwitcher() {
  if (model.projects.length === 0) return openAdd()
  showModal('switcher', (scrim) => {
    let cursor = 0
    let matches = model.projects
    const input = el('input', { type: 'text', placeholder: 'Go to a codebase…', 'aria-label': 'Codebase' })
    const results = el('div', { class: 'results', role: 'listbox' })
    const render = () => {
      const q = input.value.trim().toLowerCase()
      matches = model.projects.filter((p) => p.name.toLowerCase().includes(q) || p.path.toLowerCase().includes(q))
      cursor = Math.min(cursor, Math.max(0, matches.length - 1))
      results.replaceChildren(
        ...(matches.length === 0
          ? [el('div', { class: 'empty-result', text: 'No codebase matches.' })]
          : matches.map((p, i) => {
              const face = avatar(p.name, "", accentOf(p))
              face.append(el('span', { class: `dot ${dotClass(p.id)}` }))
              return el(
                'button',
                {
                  class: `item${i === cursor ? ' cursor' : ''}`,
                  onclick: () => {
                    closeModal()
                    select(p.id)
                  },
                },
                face,
                el('span', { class: 'item-text' }, el('span', { class: 'item-name', text: p.name }), el('span', { class: 'item-sub', text: describe(p)[0] })),
              )
            })),
      )
    }
    input.addEventListener('input', () => {
      cursor = 0
      render()
    })
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') cursor = Math.min(cursor + 1, matches.length - 1)
      else if (e.key === 'ArrowUp') cursor = Math.max(cursor - 1, 0)
      else if (e.key === 'Enter' && matches[cursor] !== undefined) {
        const id = matches[cursor].id
        closeModal()
        select(id)
        return
      } else return
      e.preventDefault()
      render()
    })
    scrim.append(el('div', { class: 'modal switcher' }, input, results))
    render()
    input.focus()
  })
}

// ─── Credentials ─────────────────────────────────────────────────────────────
//
// Saved once, used by any codebase: every secret field in a codebase's Light Code settings offers
// "Use a saved credential". Write-only: values go to Fire Code and are never shown again - replacing is
// typing a new one. Where each is used comes from the vault, so deleting one says what will stop.

function openCredentials() {
  showModal('credentials', (scrim, modal) => {
    const card = el('div', { class: 'modal', style: 'width: min(640px, calc(100vw - 48px))' })
    scrim.append(card)
    let editing // undefined = list; {} = new; credential = change that one
    let error
    const kinds = [
      ['secret', 'Key or token'],
      ['login', 'Username and password'],
    ]

    const form = () => {
      const isNew = editing.id === undefined
      const draft = { label: editing.label ?? '', kind: editing.kind ?? 'secret', note: editing.note ?? '', values: {} }
      const fieldsFor = (kind) => (kind === 'login' ? [['username', 'Username'], ['password', 'Password']] : [['value', 'Value']])
      const body = el('div', { class: 'body' })
      const renderBody = () => {
        const label = el('input', { type: 'text', value: draft.label, placeholder: 'Corp LDAP, DeepSeek key…', 'aria-label': 'Name' })
        label.addEventListener('input', () => (draft.label = label.value))
        const note = el('input', { type: 'text', value: draft.note, placeholder: 'Optional — what it is for', 'aria-label': 'Note' })
        note.addEventListener('input', () => (draft.note = note.value))
        body.replaceChildren(
          el('label', { class: 'field-label', text: 'Name' }),
          label,
          el('label', { class: 'field-label', text: 'Kind' }),
          el(
            'div',
            { class: 'segmented' },
            ...kinds.map(([value, text]) =>
              why(el('button', {
                class: draft.kind === value ? 'on' : '',
                text,
                onclick: () => {
                  draft.kind = value
                  renderBody()
                },
              }), !isNew && draft.kind !== value ? 'The kind of a saved credential cannot change. Add a new one instead.' : undefined),
            ),
          ),
          ...fieldsFor(draft.kind).flatMap(([field, text]) => {
            const input = el('input', {
              type: field === 'username' ? 'text' : 'password',
              placeholder: isNew ? '' : 'Saved — leave blank to keep it',
              autocomplete: 'off',
              spellcheck: 'false',
              'aria-label': text,
            })
            input.value = draft.values[field] ?? ''
            input.addEventListener('input', () => (draft.values[field] = input.value))
            return [el('label', { class: 'field-label', text }), input]
          }),
          el('label', { class: 'field-label', text: 'Note' }),
          note,
          error !== undefined ? el('div', { class: 'form-error', text: error }) : null,
        )
        requestAnimationFrame(() => label.focus())
      }
      renderBody()
      card.replaceChildren(
        el('header', {}, el('h2', { text: isNew ? 'New credential' : `Change ${editing.label}` }), el('p', { class: 'sub', text: 'Stored encrypted for your Windows account. It cannot be shown again once saved.' })),
        body,
        el(
          'footer',
          {},
          el('span', { class: 'spacer' }),
          el('button', {
            class: 'secondary',
            text: 'Back',
            onclick: () => {
              editing = undefined
              error = undefined
              modal.refresh()
            },
          }),
          el('button', {
            class: 'primary',
            text: 'Save',
            onclick: () => {
              error = undefined
              send('saveCredential', { id: editing.id ?? null, label: draft.label, kind: draft.kind, note: draft.note, values: draft.values })
            },
          }),
        ),
      )
    }

    const list = () => {
      const credentials = model.credentials ?? []
      const rows = credentials.map((c) =>
        el(
          'div',
          { class: 'credential' },
          el('span', { class: 'glyph', html: svg(ICONS.key) }),
          el(
            'span',
            { class: 'meta' },
            el('b', { text: c.label }),
            el('span', { class: 'tag', style: 'margin-left: 8px', text: c.kind === 'login' ? 'Username and password' : 'Key or token' }),
            c.note ? el('span', { class: 'detail', text: c.note }) : null,
            el('span', {
              class: 'detail',
              text: c.usedBy.length > 0 ? `Used by: ${c.usedBy.join(' · ')}` : 'Not used yet — pick it in any codebase\'s settings.',
            }),
            c.complete ? null : el('span', { class: 'detail warn', text: 'Has no value stored — change it to add one.' }),
          ),
          el(
            'span',
            { class: 'actions' },
            el('button', {
              class: 'secondary',
              text: 'Change',
              onclick: () => {
                editing = c
                form()
              },
            }),
            el('button', {
              class: 'icon-btn',
              title: 'Delete',
              'aria-label': `Delete ${c.label}`,
              html: svg(ICONS.remove),
              onclick: () => confirmDelete(c),
            }),
          ),
        ),
      )
      card.replaceChildren(
        el('header', {}, el('h2', { text: 'Credentials' }), el('p', { class: 'sub', text: 'Saved once, used by every codebase: each key or password field in a codebase\'s settings can pick one by name. Encrypted for your Windows account; values are never shown again.' })),
        el(
          'div',
          { class: 'body' },
          rows.length > 0
            ? el('div', {}, ...rows)
            : el('div', { class: 'note', html: `${svg(ICONS.key)}<span>No saved credentials yet. Add one here, press <b>From IntelliJ / PyCharm</b> below, or in VS Code run <b>Light Code: Share credentials with Fire Code</b> to bring them all over at once.</span>` }),
          rows.length > 0
            ? el('div', { class: 'note', html: `${svg(ICONS.info)}<span>Credentials from VS Code: run <b>Light Code: Share credentials with Fire Code</b> in VS Code while Fire Code is open.</span>` })
            : null,
        ),
        el(
          'footer',
          {},
          el('button', {
            class: 'secondary',
            text: 'New credential',
            onclick: () => {
              editing = {}
              form()
            },
          }),
          el('button', { class: 'secondary', text: 'Import…', onclick: () => send('chooseCredentialImport') }),
          el('button', { class: 'secondary', text: 'From IntelliJ / PyCharm', title: 'Bring in the keys Light Code keeps for IntelliJ and PyCharm on this computer', onclick: () => send('scanJetBrains') }),
          rows.length > 0 ? el('button', { class: 'secondary', text: 'Export…', onclick: () => { error = undefined; exportForm() } }) : null,
          el('span', { class: 'spacer' }),
          el('button', { class: 'primary', text: 'Done', onclick: closeModal }),
        ),
      )
    }

    const confirmDelete = (c) => {
      card.replaceChildren(
        el('header', {}, el('h2', { text: `Delete ${c.label}?` })),
        el(
          'div',
          { class: 'body' },
          el('p', {
            class: 'sub',
            text:
              c.usedBy.length > 0
                ? `These stop working until they are given another credential or a typed value: ${c.usedBy.join(' · ')}.`
                : 'Nothing uses it. Its value is removed from the vault.',
          }),
        ),
        el(
          'footer',
          {},
          el('span', { class: 'spacer' }),
          el('button', { class: 'secondary', text: 'Cancel', onclick: () => modal.refresh() }),
          el('button', { class: 'primary', text: 'Delete', onclick: () => send('deleteCredential', { id: c.id }) }),
        ),
      )
    }

    // Export: pick credentials and a passphrase. The file opens only with that passphrase.
    // Nothing is ticked to begin with: what leaves this machine is chosen, one label at a time.
    const exportForm = (preselect = []) => {
      const credentials = model.credentials ?? []
      // Kept across a re-render (a failed passphrase check redraws the form).
      const chosen = editing?.export && editing.chosen !== undefined ? editing.chosen : new Set(preselect)
      const pass = el('input', { type: 'password', autocomplete: 'new-password', 'aria-label': 'Passphrase' })
      const again = el('input', { type: 'password', autocomplete: 'new-password', 'aria-label': 'Passphrase again' })
      const filter = el('input', { type: 'text', placeholder: 'Filter by label', 'aria-label': 'Filter credentials', spellcheck: 'false' })
      const count = el('span', { class: 'export-count' })
      const go = el('button', { class: 'primary', text: 'Export…' })
      const rows = credentials.map((c) => {
        const box = el('input', { type: 'checkbox', checked: chosen.has(c.id) })
        box.addEventListener('change', () => {
          if (box.checked) chosen.add(c.id)
          else chosen.delete(c.id)
          update()
        })
        const row = el('label', { class: 'row export-row' }, box,
          el('span', { class: 'meta' }, el('b', { text: c.label }), el('span', { text: c.kind === 'login' ? 'Username and password' : 'Secret' })))
        return { id: c.id, label: c.label.toLowerCase(), row, box }
      })
      const update = () => {
        count.textContent = `${chosen.size} of ${credentials.length} chosen`
        why(go, chosen.size === 0 ? 'Tick at least one credential to export.' : undefined)
        go.textContent = chosen.size === 0 ? 'Export…' : `Export ${chosen.size}…`
      }
      filter.addEventListener('input', () => {
        const q = filter.value.trim().toLowerCase()
        for (const r of rows) r.row.hidden = q !== '' && !r.label.includes(q)
      })
      go.addEventListener('click', () => {
        if (chosen.size === 0) return modal.failed('Choose at least one credential.')
        if (pass.value !== again.value) return modal.failed('The two passphrases differ.')
        if ([...pass.value].length < 12) return modal.failed('Use a passphrase of at least 12 characters.')
        error = undefined
        send('exportCredentials', { ids: [...chosen], passphrase: pass.value })
      })
      update()
      editing = { export: true, chosen }
      card.replaceChildren(
        el('header', {}, el('h2', { text: 'Export credentials' }), el('p', { class: 'sub', text: 'For another computer or a colleague. The file is encrypted with the passphrase you choose — it is only as safe as that passphrase, so send the two separately.' })),
        el(
          'div',
          { class: 'body' },
          el('label', { class: 'field-label', text: 'Credentials to export' }),
          filter,
          el('div', { class: 'export-tools' }, count, el('span', { class: 'spacer' }),
            el('button', { class: 'link', text: 'Select shown', onclick: () => { for (const r of rows) if (!r.row.hidden) { r.box.checked = true; chosen.add(r.id) } update() } }),
            el('button', { class: 'link', text: 'Clear', onclick: () => { chosen.clear(); for (const r of rows) r.box.checked = false; update() } }),
          ),
          el('div', { class: 'export-list' }, ...rows.map((r) => r.row)),
          el('label', { class: 'field-label', text: 'Passphrase (at least 12 characters)' }),
          pass,
          el('label', { class: 'field-label', text: 'Passphrase again' }),
          again,
          error !== undefined ? el('div', { class: 'form-error', text: error }) : null,
        ),
        el(
          'footer',
          {},
          el('span', { class: 'spacer' }),
          el('button', { class: 'secondary', text: 'Back', onclick: () => modal.saved() }),
          go,
        ),
      )
    }
    const importPassphrase = (file) => {
      editing = { importing: true, file }
      const pass = el('input', { type: 'password', 'aria-label': 'Passphrase' })
      card.replaceChildren(
        el('header', {}, el('h2', { text: 'Import credentials' }), el('p', { class: 'sub', text: file })),
        el('div', { class: 'body' }, el('label', { class: 'field-label', text: 'Passphrase the file was exported with' }), pass, error !== undefined ? el('div', { class: 'form-error', text: error }) : null),
        el(
          'footer',
          {},
          el('span', { class: 'spacer' }),
          el('button', { class: 'secondary', text: 'Cancel', onclick: () => modal.saved() }),
          el('button', { class: 'primary', text: 'Open', onclick: () => send('openCredentialImport', { passphrase: pass.value }) }),
        ),
      )
      requestAnimationFrame(() => pass.focus())
    }
    const importPreview = (items, command = 'importCredentials', title = 'Import credentials') => {
      editing = { importing: true }
      error = undefined
      const chosen = new Set(items.map((_, i) => i))
      card.replaceChildren(
        el('header', {}, el('h2', { text: title }), el('p', { class: 'sub', text: 'Choose which to bring in. One with the same name as a credential here replaces its value. Values are never shown.' })),
        el(
          'div',
          { class: 'body' },
          ...items.map((item, i) => {
            const box = el('input', { type: 'checkbox', checked: true })
            box.addEventListener('change', () => (box.checked ? chosen.add(i) : chosen.delete(i)))
            return el(
              'label',
              { class: 'row', style: 'padding: 6px 0' },
              box,
              el('span', { class: 'meta' }, el('b', { text: item.label }), el('span', { text: item.exists ? 'Replaces the value of the one here' : 'New' })),
            )
          }),
        ),
        el(
          'footer',
          {},
          el('span', { class: 'spacer' }),
          el('button', { class: 'secondary', text: 'Cancel', onclick: () => modal.saved() }),
          el('button', { class: 'primary', text: 'Import', onclick: () => send(command, { indexes: [...chosen] }) }),
        ),
      )
    }
    modal.askPassphrase = (file) => importPassphrase(file)
    modal.preview = (items, command, title) => importPreview(items, command, title)

    modal.refresh = () => (editing === undefined ? list() : editing.export ? exportForm() : editing.importing ? undefined : form())
    modal.saved = () => {
      editing = undefined
      error = undefined
      list()
    }
    modal.failed = (text) => {
      error = text
      if (editing?.export) exportForm()
      else if (editing?.importing) importPassphrase(editing.file ?? '')
      else if (editing !== undefined) form()
      else notice(text, 'error')
    }
    list()
    send('credentials')
  })
}

// ─── Monitoring ──────────────────────────────────────────────────────────────
//
// The dashboard: one glowing tile per monitor, Team and Personal, over the whole window. The monitors,
// their colours and every number come from Rust (monitor.rs, monitoring.rs); this only draws them and
// sends the user's clicks back as monitoring operations. A tile opens the monitor's grid in its own window.

const MON_LEVELS = ['red', 'amber', 'purple', 'blue', 'green', 'grey']
const MON_LABEL = { red: 'Failure', amber: 'Warning', purple: 'No data', blue: 'Information', green: 'All clear', grey: 'Off or to review' }
const MON_MODES = [
  ['off', 'Off', 'Never'],
  ['dashboard', 'Count', 'Only counted on the dashboard button and title bar'],
  ['silent', 'Silent', 'A notification without sound'],
  ['toast', 'Sound', 'A notification with its sound; the taskbar flashes'],
  ['urgent', 'Stays', 'Stays on screen until dismissed, with the reminder sound'],
  ['alarm', 'Alarm', 'Stays on screen with a looping alarm until dismissed'],
]
const dash = { open: false, search: '', tab: 'all', level: undefined, arrange: localStorage.getItem('dash-arrange') ?? 'kind' }
const monitorOp = (op, args = {}) => send('monitor', { op, args })

function monAgo(seconds) {
  if (seconds === undefined || seconds === null) return 'not checked yet'
  const d = Math.round(Date.now() / 1000 - seconds)
  if (d < 0) return -d < 90 ? 'in a moment' : -d < 3600 ? `in ${Math.round(-d / 60)} min` : `in ${Math.round(-d / 3600)} h`
  return d < 45 ? 'just now' : d < 3600 ? `${Math.round(d / 60)} min ago` : d < 86400 ? `${Math.round(d / 3600)} h ago` : `${Math.round(d / 86400)} d ago`
}
const monEvery = (s) => (s == null ? '' : s % 86400 === 0 ? `every ${s / 86400} d` : s % 3600 === 0 ? `every ${s / 3600} h` : `every ${Math.round(s / 60)} min`)

/** The worst colour among monitors that are running, and how many are red or amber. */
function monitorSummary() {
  const list = model.monitoring?.monitors ?? []
  // Snoozed and paused monitors keep their own tile's colour, but do not colour the whole dashboard: a
  // snoozed red is somebody having said "I know".
  const feeds = model.monitoring?.feeds ?? []
  const live = [...list.filter((m) => m.approved && !m.paused && !m.snoozeUntil), ...feeds.filter((f) => !f.paused && !f.snoozeUntil)]
  const worst = MON_LEVELS.find((l) => live.some((m) => m.level === l)) ?? (list.length + feeds.length > 0 ? 'green' : 'grey')
  const alerting = [...list, ...feeds].filter((m) => (m.level === 'red' || m.level === 'amber') && !m.snoozeUntil && !m.paused).length
  const review = list.filter((m) => m.status === 'review').length
  return { worst, alerting, review }
}

function renderMonitorButton() {
  const on = model.monitoring?.enabled === true
  const { worst, alerting, review } = monitorSummary()
  for (const [btn, orb] of [['#monitoring-btn', '#monitoring-orb'], ['#rail-monitoring', '#rail-monitoring-orb']]) {
    $(btn).hidden = !on
    $(orb).className = `orb lv-${worst}`
  }
  const count = $('#monitoring-count')
  count.hidden = alerting === 0 && review === 0
  count.textContent = alerting > 0 ? String(alerting) : review > 0 ? `${review} to review` : ''
  count.className = `monitor-count${alerting > 0 ? ` lv-${worst}` : ' review'}`
  $('#monitoring-btn').title = alerting > 0 ? `Monitoring — ${alerting} alerting (Ctrl+M)` : 'Monitoring dashboard (Ctrl+M)'
  if (!on && dash.open) closeDashboard()
}

function openDashboard() {
  if (model.monitoring?.enabled !== true) {
    notice('Monitoring is off. Switch it on in Settings → Monitoring.')
    return
  }
  dash.open = true
  $('#monitoring').hidden = false
  document.body.classList.add('dashboard-open')
  renderDashboard()
  monitorOp('rescan')
  setTimeout(() => $('#dash-search')?.focus(), 0)
}

function closeDashboard() {
  dash.open = false
  $('#monitoring').hidden = true
  $('#dash-tip').hidden = true
  document.body.classList.remove('dashboard-open')
  $(`.pane[data-id="${model.active}"] iframe`)?.focus()
}

/** A row of small bars, one per recent check, in that check's colour - how it has been lately. */
/**
 * The run history, as a wide button across the bottom of a tile (asked for): a bar per recent check, oldest on
 * the left. Pressing it opens the monitor's window on History - every check kept, earlier days too (90 days by
 * default); pressing one bar opens it on that check.
 */
function historyStrip(m) {
  const points = (m.history ?? []).slice(-24)
  const open = (at) => {
    $('#dash-tip').hidden = true
    monitorOp('open', { name: m.name, sheet: 'history', ...(at !== undefined ? { at } : {}) })
  }
  const stamp = (at) => new Date(at * 1000).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const strip = el(
    'span',
    {
      class: 'spark-btn',
      role: 'button',
      tabindex: '0',
      'aria-label': `Run history of ${m.title}`,
      title: points.length > 0 ? 'Run history - the last checks, oldest on the left. Click for every check, earlier days too; click a bar for that check.' : 'Run history - no checks yet',
    },
    el('span', { class: 'spark' }, ...points.map(([at, level]) => el('i', { class: `lv-${level}`, 'data-at': String(at), title: `${stamp(at)} - ${MON_LABEL[level] ?? level} - open this check` }))),
  )
  // Inside the tile, which is a button too: the tile's own click (its grid) must not also fire.
  strip.addEventListener('click', (e) => {
    e.stopPropagation()
    const at = e.target instanceof HTMLElement ? e.target.dataset.at : undefined
    open(at !== undefined ? Number(at) : undefined)
  })
  strip.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    e.stopPropagation()
    open()
  })
  return strip
}

function monitorMatches(m) {
  if (dash.tab === 'feeds') return false
  if (dash.tab === 'team' && !m.team) return false
  if (dash.tab === 'personal' && m.team) return false
  if (dash.level !== undefined && m.level !== dash.level) return false
  const needle = dash.search.trim().toLowerCase()
  if (!needle) return true
  return [m.title, m.name, m.summary, m.headline, m.origin, m.source, MON_LABEL[m.level]].some((t) => (t ?? '').toLowerCase().includes(needle))
}

function tile(m) {
  const node = el(
    'button',
    {
      class: `tile lv-${m.level}${m.status === 'review' ? ' review' : ''}${m.paused ? ' paused' : ''}${m.running ? ' running' : ''}`,
      'data-name': m.name,
      'aria-label': `${m.title}: ${MON_LABEL[m.level]}. ${m.headline}`,
      onclick: () => clickTile(m),
    },
    el('span', { class: 'tile-glow', 'aria-hidden': 'true' }),
    el(
      'span',
      { class: 'tile-top' },
      el('span', { class: `orb lv-${m.level}` }),
      m.status === 'review'
        ? el('span', { class: 'tile-flag', text: 'Review' })
        : m.status === 'noTeam'
          ? el('span', { class: 'tile-flag', text: 'Needs team history' })
        : m.snoozeUntil
          ? el('span', { class: 'tile-flag', text: 'Snoozed' })
          : m.paused
            ? el('span', { class: 'tile-flag', text: 'Paused' })
            : m.notHere
              // A team monitor this computer cannot run: colleagues' Fire Code does - the reason on hover.
              ? el('span', { class: 'tile-flag', text: 'Runs elsewhere', title: m.notHere })
            : m.offline > 0
              ? el('span', { class: 'tile-flag', text: `Offline · ${m.offline} not shared`, title: 'Checked on this computer while the team history could not be reached. Offered to the team when it can be - unless a colleague already has that check.' })
            : m.openAlerts
              ? el('span', { class: 'tile-count', text: String(m.openAlerts) })
              : null,
    ),
    el('span', { class: 'tile-title', text: m.title }),
    el('span', { class: 'tile-headline', text: m.headline }),
    el('span', { class: 'tile-foot' }, el('span', { class: `tile-when${m.waitingFor || monLate(m) ? ' late' : ''}`, text: m.waitingFor ? 'waiting…' : m.running ? 'checking…' : monLate(m) ? `due ${monAgo(m.overdueSince)}` : monAgo(m.lastRun), title: m.waitingFor || '' })),
    historyStrip(m),
  )
  node.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    tileMenu(m, e.clientX, e.clientY)
  })
  node.addEventListener('mouseenter', () => showTileTip(m, node))
  node.addEventListener('mouseleave', () => ($('#dash-tip').hidden = true))
  return node
}

/** A check more than a minute and a half past when it should have started, and not running: said on the tile. */
function monLate(m) {
  return !m.running && !m.paused && m.approved && m.overdueSince && m.overdueSince < Date.now() / 1000 - 90
}

function showTileTip(m, node) {
  const tip = $('#dash-tip')
  tip.className = `dash-tip lv-${m.level}`
  tip.replaceChildren(
    el('div', { class: 'tip-head' }, el('span', { class: `orb lv-${m.level}` }), el('b', { text: m.title }), el('span', { class: 'tip-level', text: MON_LABEL[m.level] })),
    el('p', { class: 'tip-summary', text: m.summary || m.description || '' }),
    el('p', { class: 'tip-headline', text: m.headline }),
    el(
      'dl',
      {},
      el('dt', { text: 'For' }),
      el('dd', { text: `${m.team ? 'The team' : 'You only'} · ${m.origin}` }),
      m.source ? [el('dt', { text: 'Reads' }), el('dd', { text: m.source })] : null,
      m.schedule ? [el('dt', { text: 'Checks' }), el('dd', { text: `${m.schedule} · last ${monAgo(m.lastRun)}${m.lastBy ? ` by ${m.lastBy}` : ''}${monLate(m) ? ` · due since ${monAgo(m.overdueSince)}` : m.nextRun ? ` · next ${m.nextRun <= Date.now() / 1000 + 30 ? 'now' : monAgo(m.nextRun)}` : ''}` })] : null,
      m.waitingFor ? [el('dt', { text: 'Waiting' }), el('dd', { text: m.waitingFor })] : null,
      m.author || m.updatedBy ? [el('dt', { text: 'Written by' }), el('dd', { text: `${m.author ?? 'not named'}${m.updatedAt || m.updatedBy ? ` · updated ${m.updatedAt ? monAgo(m.updatedAt) : ''}${m.updatedBy ? ` by ${m.updatedBy}` : ''}${m.updatedFrom ? ` (${m.updatedFrom})` : ''}` : ''}${m.version ? ` · v${m.version}` : ''}` })] : null,
      m.snoozeUntil ? [el('dt', { text: 'Snoozed' }), el('dd', { text: `until ${new Date(m.snoozeUntil * 1000).toLocaleTimeString()}` })] : null,
      m.mode ? [el('dt', { text: 'Notifies' }), el('dd', { text: MON_MODES.find(([id]) => id === m.mode)?.[2] ?? m.mode })] : null,
    ),
    el('p', { class: 'tip-hint', text: m.status === 'review' ? 'Click to review what it runs, and approve it.' : 'Click to open its grid · right-click for more' }),
  )
  tip.hidden = false
  const r = node.getBoundingClientRect()
  const w = tip.offsetWidth
  const h = tip.offsetHeight
  const left = r.right + 12 + w < innerWidth ? r.right + 12 : Math.max(8, r.left - w - 12)
  tip.style.left = `${left}px`
  tip.style.top = `${Math.max(8, Math.min(r.top, innerHeight - h - 8))}px`
}

function clickTile(m) {
  $('#dash-tip').hidden = true
  if (m.status === 'review') return reviewMonitor(m)
  if (m.status === 'broken') return brokenMonitor(m)
  monitorOp('open', { name: m.name })
}

function tileMenu(m, x, y) {
  closeMenu()
  $('#dash-tip').hidden = true
  const item = (icon, label, action, extra = {}) =>
    why(
      el('button', { class: extra.danger ? 'danger' : '', onclick: () => (closeMenu(), action()) }, el('span', { html: svg(ICONS[icon]) }), label, extra.checked ? el('span', { class: 'check', html: svg(ICONS.check) }) : null),
      extra.disabled,
    )
  const menu = el(
    'div',
    { class: 'menu', role: 'menu' },
    m.status === 'review'
      ? item('check', 'Review and approve…', () => reviewMonitor(m))
      : [item('play', 'Open grid', () => monitorOp('open', { name: m.name })), item('restart', 'Check now', () => monitorOp('run', { name: m.name }))],
    el('hr'),
    m.paused ? item('play', 'Resume checks', () => monitorOp('resume', { name: m.name })) : item('sleep', 'Pause checks', () => monitorOp('pause', { name: m.name })),
    item('moon', 'Snooze 1 hour', () => monitorOp('snooze', { name: m.name, minutes: 60 })),
    item('moon', 'Snooze until tomorrow', () => monitorOp('snooze', { name: m.name, minutes: 1440 })),
    item('moon', 'Snooze until…', () => snoozeUntil(m)),
    m.snoozeUntil ? item('sun', 'End the snooze', () => monitorOp('snooze', { name: m.name, minutes: 0 })) : null,
    el('hr'),
    el('div', { class: 'menu-label', text: 'How this one notifies' }),
    item('info', 'As Settings say', () => monitorOp('notify', { name: m.name, mode: 'default' }), { checked: !m.mode }),
    ...MON_MODES.map(([id, label, about]) => item('info', `${label} — ${about.toLowerCase()}`, () => monitorOp('notify', { name: m.name, mode: id }), { checked: m.mode === id })),
    el('hr'),
    ...groupItems(`m:${m.name}`),
    el('hr'),
    // In the monitor's own window, where the schedule it changes is in view.
    item('clock', 'Edit schedule…', () => monitorOp('open', { name: m.name, sheet: 'schedule' })),
    item('explorer', 'Show the skill file', () => monitorOp('openFile', { name: m.name })),
    item('remove', 'Delete its history…', () => confirmDeleteHistory(m), { danger: true }),
    item('remove', 'Delete this monitor…', () => confirmDeleteMonitor(m), { danger: true }),
    m.approved ? item('remove', 'Take back the approval', () => monitorOp('revoke', { name: m.name }), { danger: true }) : null,
  )
  document.body.append(menu)
  const box = menu.getBoundingClientRect()
  menu.style.left = `${Math.min(x, innerWidth - box.width - 8)}px`
  menu.style.top = `${Math.min(y, innerHeight - box.height - 8)}px`
  dismissOnOutside(menu)
}

/** What approving a monitor lets run, shown whole (invariant 8: the spec itself, not a description). */
function reviewMonitor(m) {
  showModal('monitorReview', (scrim) => {
    scrim.append(
      el(
        'div',
        { class: 'modal', style: 'width: min(720px, calc(100vw - 48px))' },
        el('header', {}, el('h2', { text: `Review “${m.title}”` }), el('p', { class: 'sub', text: `${m.team ? 'A team monitor' : 'A personal monitor'} from ${m.origin}. It runs on this computer, unattended, once you approve it.` })),
        el(
          'div',
          { class: 'body' },
          el('p', { text: m.summary || m.description || '' }),
          m.source ? el('p', {}, 'It reads ', el('b', { text: m.source }), ` ${monEvery(m.every)}.`) : null,
          el('pre', { class: 'mon-spec', text: m.block ?? '(the definition could not be read)' }),
          el('p', { class: 'hint', text: 'A tool it names is still subject to its own approval: a Python tool must already be approved here, and monitors may never run tools that change things.' }),
        ),
        el(
          'footer',
          {},
          el('button', { class: 'secondary', text: 'Show the file', onclick: () => monitorOp('openFile', { name: m.name }) }),
          el('span', { class: 'spacer' }),
          el('button', { class: 'secondary', text: 'Not now', onclick: closeModal }),
          el('button', { class: 'primary', text: 'Approve and run', onclick: () => (monitorOp('approve', { name: m.name }), closeModal()) }),
        ),
      ),
    )
  })
}

function brokenMonitor(m) {
  showModal('monitorBroken', (scrim) => {
    scrim.append(
      el(
        'div',
        { class: 'modal', style: 'width: min(600px, calc(100vw - 48px))' },
        el('header', {}, el('h2', { text: `“${m.title}” cannot run` })),
        el('div', { class: 'body' }, el('p', { text: m.specError ?? m.headline }), el('p', { class: 'hint', text: 'Ask the agent to fix it with monitor_create under the same name, or edit its skill file.' })),
        el('footer', {}, el('button', { class: 'secondary', text: 'Show the file', onclick: () => monitorOp('openFile', { name: m.name }) }), el('span', { class: 'spacer' }), el('button', { class: 'primary', text: 'Close', onclick: closeModal })),
      ),
    )
  })
}

function renderDashboard() {
  const root = $('#monitoring')
  const data = model.monitoring ?? { monitors: [] }
  const all = data.monitors ?? []
  const feeds = data.feeds ?? []
  const sorted = [...all].sort((a, b) => MON_LEVELS.indexOf(a.level) - MON_LEVELS.indexOf(b.level) || a.title.localeCompare(b.title))
  const shown = sorted.filter(monitorMatches)
  const feedsShown = [...feeds].sort((a, b) => MON_LEVELS.indexOf(a.level) - MON_LEVELS.indexOf(b.level) || a.title.localeCompare(b.title)).filter(feedMatches)
  const count = (pred) => all.filter(pred).length
  const focused = document.activeElement?.id === 'dash-search'
  const search = el('input', { id: 'dash-search', type: 'search', placeholder: 'Search alerts', value: dash.search, spellcheck: 'false', 'aria-label': 'Search alerts' })
  search.addEventListener('input', () => {
    dash.search = search.value
    renderDashboard()
  })
  const tab = (id, label, n) => el('button', { class: dash.tab === id ? 'on' : '', onclick: () => ((dash.tab = id), renderDashboard()) }, label, el('span', { class: 'tab-n', text: String(n) }))
  const levelChip = (level) => {
    const n = all.filter((m) => m.level === level && dash.tab !== 'feeds' && (dash.tab === 'all' || (dash.tab === 'team') === m.team)).length + ((dash.tab === 'all' || dash.tab === 'feeds') ? feeds.filter((f) => f.level === level).length : 0)
    if (n === 0 && dash.level !== level) return null
    return el('button', { class: `level-chip lv-${level}${dash.level === level ? ' on' : ''}`, title: MON_LABEL[level], onclick: () => ((dash.level = dash.level === level ? undefined : level), renderDashboard()) }, el('i', { class: 'mon-dot' }), `${MON_LABEL[level]} ${n}`)
  }
  const grid = (list) => el('div', { class: 'tiles' }, ...list.map(tile))
  const section = (title, list, hint) =>
    list.length === 0 ? null : el('section', { class: 'dash-section' }, el('h3', {}, title, el('span', { class: 'dash-section-n', text: String(list.length) }), hint ? el('span', { class: 'dash-section-hint', text: hint }) : null), grid(list))
  const executor = data.executor ?? {}
  const body =
    all.length === 0 && feeds.length === 0
      ? el(
          'div',
          { class: 'dash-empty' },
          el('div', { class: 'dash-empty-orbs', 'aria-hidden': 'true' }, ...['green', 'blue', 'amber', 'red', 'purple'].map((l) => el('span', { class: `orb lv-${l}` }))),
          el('h2', { text: 'No monitors yet' }),
          el('p', { text: 'A monitor checks something on a schedule — a job, a table, a log, an API — colours what needs attention, and tells you the way you choose. Ask an agent in any codebase to make one:' }),
          el(
            'ul',
            {},
            el('li', { text: '“Monitor the PAY_* AutoSys jobs every 15 minutes: red when one fails, amber when one runs over an hour.”' }),
            el('li', { text: '“Watch C:\\data\\positions.db: amber when yesterday’s count drops by more than 10%, just for me.”' }),
            el('li', { text: '“Make a team monitor of the disk space on our build servers, red under 10% free.”' }),
          ),
          el('p', { class: 'hint', text: 'It reuses a tool you already have, or writes one; you approve the monitor before it runs.' }),
          el('p', {}, 'Alerts another process records in an OpenSearch index can be shown here too: ', el('button', { class: 'secondary small', text: 'Add an alert feed…', onclick: () => feedDialog() })),
        )
      : shown.length === 0 && feedsShown.length === 0 && dash.arrange !== 'groups'
        ? el('div', { class: 'dash-empty small' }, el('p', { text: 'Nothing matches.' }))
        : dash.arrange === 'groups'
          ? groupedSections(shown, feedsShown, data.groups ?? [], all, feeds)
          : dash.arrange === 'sources'
            ? sourceSections(feedsShown, shown)
            : dash.tab === 'all'
              ? el('div', {}, section('Team alerts', shown.filter((m) => m.team), 'shared with the team · each person’s Fire Code runs them'), section('Personal', shown.filter((m) => !m.team), 'only on this computer'), feedSection('Alert feeds', feedsShown, 'read from OpenSearch indexes another process records alerts in'))
              : dash.tab === 'feeds'
                ? el('div', { class: 'tiles' }, ...feedsShown.map(feedTile))
                : grid(shown)
  // Through el(), which leaves out what is absent: replaceChildren given null writes the word "null".
  const parts = el(
    'div',
    {},
    el(
      'header',
      { class: 'dash-head' },
      el('div', { class: 'dash-brand' }, el('span', { class: `orb big lv-${monitorSummary().worst}` }), el('div', {}, el('h1', { text: 'Monitoring' }), el('p', { class: 'sub', text: dashSubtitle(all) }))),
      el('label', { class: 'dash-search' }, el('span', { html: svg('<circle cx="7" cy="7" r="4.25" /><path d="m10.25 10.25 3 3" />') }), search),
      el('div', { class: 'segmented dash-tabs' }, tab('all', 'All', all.length + feeds.length), tab('team', 'Team', count((m) => m.team)), tab('personal', 'Personal', count((m) => !m.team)), tab('feeds', 'Alert feeds', feeds.length)),
      arrangeSelect(),
      el('div', { class: 'dash-tools' }, el('button', { class: 'icon-btn', title: 'Add an alert feed - alerts another process records in an OpenSearch index', 'aria-label': 'Add an alert feed', onclick: () => feedDialog(), html: svg(ICONS.plus) }), el('button', { class: 'icon-btn', title: 'Groups - bundle monitors and alert feeds, kept here or shared with the team', 'aria-label': 'Groups', onclick: groupsDialog, html: svg(ICONS.folder) }), teamFeedsButton(data), el('button', { class: `icon-btn${dash.refreshing ? ' spinning' : ''}`, title: dash.refreshing ? 'Refreshing…' : 'Refresh - sync the team\u2019s skills and show monitors added or deleted since', 'aria-label': 'Refresh', disabled: dash.refreshing, onclick: refreshMonitors, html: svg(ICONS.restart) }), el('button', { class: 'icon-btn', title: 'Monitoring settings', 'aria-label': 'Monitoring settings', onclick: openMonitorSettings, html: svg('cog') }), el('button', { class: 'icon-btn', title: 'Close (Esc)', 'aria-label': 'Close', onclick: closeDashboard, html: svg(ICONS.close) })),
    ),
    el('div', { class: 'dash-levels' }, ...MON_LEVELS.map(levelChip)),
    reviewBanner(all),
    teamFeedsBanner(data),
    schedulerBar(data.scheduler),
    executor.error ? executorBanner(executor.error, feeds.length > 0) : null,
    el('div', { class: 'dash-body' }, body),
    el('footer', { class: 'dash-legend' }, ...MON_LEVELS.map((l) => el('span', {}, el('span', { class: `orb small lv-${l}` }), (data.levels ?? []).find((x) => x.level === l)?.meaning ?? MON_LABEL[l]))),
  )
  root.replaceChildren(...parts.childNodes)
  if (focused) {
    search.focus()
    search.setSelectionRange(search.value.length, search.value.length)
  }
}

/**
 * Whether checks are being started on time (asked for: "a way to check if scheduler is working or running, if not
 * user can start it", and to stop it). Rust looks every 3 seconds and the dashboard hears it at least every 30;
 * not heard from for 90 seconds is not working.
 */
/**
 * The monitoring executor stopped (asked for: "monitor tool stopped error on alert feed, how to start it back?"). It is
 * tried again by itself a minute after it stops; **Start again** does it now, and its log says why it stopped.
 */
function executorBanner(error, hasFeeds) {
  return el(
    'div',
    { class: 'dash-banner lv-purple', role: 'alert' },
    el('span', { class: 'orb lv-purple' }),
    el('span', { text: `${hasFeeds ? 'Alert feeds and monitors that use a tool' : 'Monitors that use a tool'} cannot run: ${error} It is tried again by itself within a minute.` }),
    el('span', { class: 'spacer' }),
    el('button', { class: 'primary small', text: 'Start again', title: 'Start the monitoring executor now, letting go of anything that was waiting for it', onclick: () => monitorOp('executorRestart') }),
    el('button', { class: 'secondary small', text: 'Open its log', title: 'monitoring\\executor.log in Fire Code\u2019s data folder - why it stopped', onclick: () => monitorOp('executorLog') }),
  )
}

function schedulerBar(s) {
  if (!s) return null
  const stale = !s.stopped && (s.lastTick == null || Date.now() / 1000 - s.lastTick > 90)
  const state = s.stopped ? 'stopped' : stale ? 'stale' : 'ok'
  const text = {
    ok: `Scheduler running \u00b7 looked ${monAgo(s.lastTick)}${s.running ? ` \u00b7 ${s.running} checking now` : ''}${s.waiting ? ` \u00b7 ${s.waiting} waiting` : ''}`,
    stopped: 'Scheduler stopped \u2014 no check starts by itself. Run now still works.',
    stale: `Scheduler not responding \u2014 it last looked ${monAgo(s.lastTick)}. Start it again.`,
  }[state]
  const act = (op, label, cls, tip) => el('button', { class: cls, text: label, title: tip, onclick: () => monitorOp(op) })
  return el(
    'div',
    { class: `dash-scheduler ${state}`, role: 'status' },
    el('span', { class: `orb small lv-${state === 'ok' ? 'green' : state === 'stopped' ? 'grey' : 'amber'}` }),
    el('span', { text }),
    el('span', { class: 'spacer' }),
    state === 'ok'
      ? act('schedulerStop', 'Stop', 'secondary small', 'Stop starting checks by themselves - until you start it again, also after a restart')
      : act('schedulerStart', state === 'stale' ? 'Start again' : 'Start', 'primary small', 'Start checks when they are due again, letting go of anything stuck'),
  )
}

/**
 * Colleagues' shared alert feeds not set up here (reported: "sharing the feed setup with the team, it was not really
 * visible for the team"). They were listed only inside the team dialog behind an icon; now the dashboard says so, and
 * Add… opens that dialog with them ticked. Not now hides the ones shown until another is shared.
 */
const TEAM_FEEDS_SEEN = 'monitoring-team-feeds-not-now'
function teamFeedsNew(data) {
  const notNow = new Set(JSON.parse(localStorage.getItem(TEAM_FEEDS_SEEN) ?? '[]'))
  return (data.teamFeeds ?? []).filter((f) => !f.here && !notNow.has(f.name))
}
function teamFeedsButton(data) {
  const waiting = (data.teamFeeds ?? []).filter((f) => !f.here).length
  return el(
    'button',
    {
      class: 'icon-btn has-count',
      title: waiting ? `Alert feeds and the team - ${waiting} shared by colleagues not added here` : 'Alert feeds and the team - share the ones you choose, add the ones colleagues shared',
      'aria-label': waiting ? `Alert feeds and the team, ${waiting} not added here` : 'Alert feeds and the team',
      onclick: () => teamFeedsDialog(),
    },
    el('span', { html: svg(ICONS.team) }),
    waiting ? el('span', { class: 'icon-count', text: String(waiting) }) : null,
  )
}
function teamFeedsBanner(data) {
  const fresh = teamFeedsNew(data)
  if (fresh.length === 0) return null
  const names = fresh.slice(0, 3).map((f) => f.title || f.name).join(', ') + (fresh.length > 3 ? ` and ${fresh.length - 3} more` : '')
  const by = [...new Set(fresh.map((f) => f.by).filter(Boolean))]
  return el(
    'div',
    { class: 'dash-banner lv-blue team-feeds-banner' },
    el('span', { class: 'orb lv-blue' }),
    el('span', { text: `${fresh.length === 1 ? 'An alert feed was' : `${fresh.length} alert feeds were`} shared by ${by.length ? by.join(', ') : 'the team'}: ${names}. Add ${fresh.length === 1 ? 'it' : 'them'} to see ${fresh.length === 1 ? 'its' : 'their'} alerts here.` }),
    el('span', { class: 'spacer' }),
    el('button', { class: 'primary small', text: 'Add…', onclick: () => teamFeedsDialog(fresh.map((f) => f.name)) }),
    el('button', {
      class: 'secondary small',
      text: 'Not now',
      title: 'Hide this until a colleague shares another feed - they stay in Alert feeds and the team',
      onclick: () => {
        const notNow = new Set(JSON.parse(localStorage.getItem(TEAM_FEEDS_SEEN) ?? '[]'))
        fresh.forEach((f) => notNow.add(f.name))
        localStorage.setItem(TEAM_FEEDS_SEEN, JSON.stringify([...notNow]))
        renderDashboard()
      },
    }),
  )
}

/** Monitors waiting for approval on this computer - colleagues' new ones, and any whose definition changed. */
function reviewBanner(all) {
  const waiting = all.filter((m) => m.status === 'review')
  if (waiting.length === 0) return null
  return el(
    'div',
    { class: 'dash-banner lv-blue' },
    el('span', { class: 'orb lv-blue' }),
    el('span', { text: `${waiting.length} monitor${waiting.length === 1 ? '' : 's'} waiting for your review before ${waiting.length === 1 ? 'it runs' : 'they run'} on this computer.` }),
    el('span', { class: 'spacer' }),
    el('button', { class: 'primary small', text: waiting.length === 1 ? 'Review…' : 'Review all…', onclick: () => reviewMonitors(waiting) }),
  )
}

/**
 * Several monitors at once (asked for: accept all, or choose which). Each definition is on screen - what
 * approving runs, unattended (invariant 8) - with a tick per monitor; only the ticked ones are approved.
 * Nothing is ticked at first, so approving is something done, not a default accepted.
 */
function reviewMonitors(list) {
  const chosen = new Set()
  showModal('monitorReviewMany', (scrim) => {
    const count = el('span', { class: 'muted' })
    const approve = el('button', { class: 'primary' })
    const all = el('input', { type: 'checkbox', 'aria-label': 'Select all' })
    const boxes = []
    const refresh = () => {
      approve.textContent = chosen.size === 0 ? 'Approve selected' : `Approve ${chosen.size} selected`
      why(approve, chosen.size === 0 ? 'Tick the monitors to approve first' : undefined)
      all.checked = chosen.size === list.length
      all.indeterminate = chosen.size > 0 && chosen.size < list.length
      count.textContent = `${chosen.size} of ${list.length} selected`
      for (const [name, box] of boxes) box.checked = chosen.has(name)
    }
    all.addEventListener('change', () => {
      if (all.checked) list.forEach((m) => chosen.add(m.name))
      else chosen.clear()
      refresh()
    })
    approve.addEventListener('click', () => {
      for (const name of chosen) monitorOp('approve', { name })
      closeModal()
      notice(`Approved ${chosen.size} monitor${chosen.size === 1 ? '' : 's'}; ${chosen.size === 1 ? 'it starts' : 'they start'} at the next check.`)
    })
    const rows = list.map((m) => {
      const box = el('input', { type: 'checkbox', 'aria-label': `Approve ${m.title}` })
      box.addEventListener('change', () => {
        if (box.checked) chosen.add(m.name)
        else chosen.delete(m.name)
        refresh()
      })
      boxes.push([m.name, box])
      return el(
        'div',
        { class: 'review-item' },
        el('label', { class: 'review-pick' }, box, el('b', { text: m.title }), el('span', { class: 'muted', text: ` ${m.team ? 'team' : 'personal'} · from ${m.origin}${m.schedule ? ` · ${m.schedule}` : ''}` })),
        m.summary ? el('p', { class: 'review-summary', text: m.summary }) : null,
        el('pre', { class: 'mon-spec', text: m.block ?? '(the definition could not be read)' }),
      )
    })
    refresh()
    scrim.append(
      el(
        'div',
        { class: 'modal', style: 'width: min(760px, calc(100vw - 48px))' },
        el('header', {}, el('h2', { text: 'Review monitors' }), el('p', { class: 'sub', text: 'Each runs on this computer, unattended, once approved. Read what each one runs, then tick the ones to approve.' })),
        el('div', { class: 'body review-list' }, el('label', { class: 'review-all' }, all, 'Select all'), ...rows),
        el(
          'footer',
          {},
          count,
          el('span', { class: 'spacer' }),
          el('button', { class: 'secondary', text: 'Not now', onclick: closeModal }),
          approve,
        ),
      ),
    )
  })
}

/** "Snooze until…": a date and time, tomorrow 09:00 to start from, at most 30 days ahead (Rust checks it too). */
function snoozeUntil(m) {
  const pad = (n) => String(n).padStart(2, '0')
  const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
  const start = new Date()
  start.setDate(start.getDate() + 1)
  start.setHours(9, 0, 0, 0)
  showModal('monitorSnooze', (scrim) => {
    const input = el('input', { type: 'datetime-local', value: local(start), min: local(new Date()), max: local(new Date(Date.now() + 30 * 86_400_000)), 'aria-label': 'Until' })
    const problem = el('p', { class: 'form-error', hidden: true })
    const go = () => {
      const chosen = new Date(input.value)
      const fail = Number.isNaN(chosen.getTime())
        ? 'Choose a date and a time.'
        : chosen.getTime() <= Date.now()
          ? 'That time has already passed.'
          : chosen.getTime() > Date.now() + 30 * 86_400_000
            ? 'At most 30 days ahead - to stop it for longer, pause it.'
            : undefined
      if (fail) {
        problem.textContent = fail
        problem.hidden = false
        return
      }
      monitorOp('snooze', { name: m.name, until: Math.floor(chosen.getTime() / 1000) })
      closeModal()
    }
    scrim.append(
      el(
        'div',
        { class: 'modal', style: 'width: min(420px, calc(100vw - 48px))' },
        el('header', {}, el('h2', { text: `Snooze \u201c${m.title}\u201d until` })),
        el('div', { class: 'body' }, el('p', { class: 'sub', text: 'No notifications from it, and it does not colour the Monitoring button, until then.' }), input, problem),
        el('footer', {}, el('span', { class: 'spacer' }), el('button', { class: 'secondary', text: 'Cancel', onclick: closeModal }), el('button', { class: 'primary', text: 'Snooze', onclick: go })),
      ),
    )
  })
}

function dashSubtitle(all) {
  if (all.length === 0) return 'Nothing is being watched yet'
  const { alerting, review } = monitorSummary()
  const parts = [`${all.length} monitor${all.length === 1 ? '' : 's'}`]
  if (alerting > 0) parts.push(`${alerting} alerting`)
  else parts.push('nothing alerting')
  if (review > 0) parts.push(`${review} to review`)
  return parts.join(' · ')
}

function openMonitorSettings() {
  showModal('monitorSettings', (scrim, modal) => {
    const card = el('div', { class: 'modal', style: 'width: min(640px, calc(100vw - 48px))' })
    scrim.append(card)
    let newFolder = ''
    const patch = (changes) => monitorOp('settings', { patch: changes })
    modal.refresh = () => {
      const data = model.monitoring ?? {}
      const s = data.settings ?? {}
      const levelRow = (level) =>
        el(
          'div',
          { class: 'row' },
          el('span', { class: 'meta' }, el('b', {}, el('span', { class: `orb small lv-${level}` }), ` ${MON_LABEL[level]}`), el('span', { text: MON_MODES.find(([id]) => id === s[level])?.[2] ?? '' })),
          el('div', { class: 'segmented small' }, ...MON_MODES.map(([id, label, about]) => el('button', { class: s[level] === id ? 'on' : '', text: label, title: about, onclick: () => patch({ [level]: id }) }))),
        )
      const folderInput = el('input', { type: 'text', placeholder: 'C:\\team\\monitors', value: newFolder, spellcheck: 'false' })
      folderInput.addEventListener('input', () => (newFolder = folderInput.value))
      const quiet = el('input', { type: 'text', placeholder: '22:00-07:00', value: s.quietHours ?? '', spellcheck: 'false', style: 'width: 130px' })
      const teamIndex = el('input', { type: 'text', value: s.teamIndex ?? 'fire-code-monitoring', spellcheck: 'false', style: 'width: 220px' })
      teamIndex.addEventListener('change', () => patch({ teamIndex: teamIndex.value.trim().toLowerCase() }))
      quiet.addEventListener('change', () => patch({ quietHours: quiet.value.trim() === '' ? null : quiet.value.trim() }))
      card.replaceChildren(
        el('header', {}, el('h2', { text: 'Monitoring' }), el('p', { class: 'sub', text: 'How monitors tell you, and what their tools run with.' })),
        el(
          'div',
          { class: 'body' },
          el('h3', { class: 'group', text: 'Windows notifications, by level' }),
          ...['red', 'amber', 'purple', 'blue', 'green'].map(levelRow),
          el(
            'div',
            { class: 'row' },
            el('span', { class: 'meta' }, el('b', { text: 'Remind me while it stays red or amber' }), el('span', { text: 'A reminder is a plain notification, never an alarm again.' })),
            el('div', { class: 'segmented small' }, ...[[0, 'Never'], [15, '15 min'], [30, '30 min'], [60, '1 h'], [240, '4 h']].map(([v, label]) => el('button', { class: s.repeatMinutes === v ? 'on' : '', text: label, onclick: () => patch({ repeatMinutes: v }) }))),
          ),
          el('div', { class: 'row' }, el('span', { class: 'meta' }, el('b', { text: 'Tell me when it clears' }), el('span', { text: 'A quiet notification when a red or amber monitor is clear again.' })), monToggle(s.recovery !== false, (on) => patch({ recovery: on }))),
          el(
            'div',
            { class: 'row' },
            el('span', { class: 'meta' }, el('b', { text: 'Quiet hours' }), el('span', { text: 'Only counted then — failures still get through if you say so.' })),
            el('div', { class: 'inline' }, quiet, el('label', { class: 'check-label' }, monToggle(s.quietLetsRedThrough !== false, (on) => patch({ quietLetsRedThrough: on })), ' Failures get through')),
          ),
          el('div', { class: 'row' }, el('span', { class: 'meta' }, el('b', { text: 'Notify about every alert' }), el('span', { text: 'Every alert feed and monitor, information and all clear included - not only warnings and failures. One whose own notifications are Off or Count stays quiet.' })), monToggle(s.notifyAllAlerts === true, (on) => patch({ notifyAllAlerts: on }))),
          el('div', { class: 'row' }, el('span', { class: 'meta' }, el('b', { text: 'Check that notifications appear' }), el('span', { text: 'Sends one now, or says what in Windows stops it.' })), el('button', { class: 'secondary', text: 'Send a test', onclick: () => monitorOp('testNotification') })),
          el('h3', { class: 'group', text: 'Team history (OpenSearch)' }),
          el(
            'div',
            { class: 'row stacked' },
            el(
              'span',
              { class: 'meta' },
              el('b', { text: 'Where the team keeps its checks' }),
              el('span', {
                text:
                  'Team monitors run only with this: every member\u2019s Fire Code writes its checks to one shared index, a check runs once across the team, and everyone sees the newest. Choose an OpenSearch connection from the search connections of the codebase below.',
              }),
            ),
            (data.teamStores ?? []).length === 0
              ? el('p', { class: 'hint', text: 'That codebase has no OpenSearch connection. Add one in its chat: Settings → Search.' })
              : el(
                  'div',
                  { class: 'choice-list' },
                  el('button', { class: !s.teamStore ? 'on' : '', onclick: () => patch({ teamStore: null }) }, 'None - no team monitors'),
                  ...data.teamStores.map((store) =>
                    why(
                      el('button', { class: s.teamStore === store.id ? 'on' : '', disabled: store.readOnly === true, onclick: () => patch({ teamStore: store.id }) }, store.readOnly === true ? `${store.label} (read-only)` : store.label),
                      store.readOnly === true ? 'This connection is read-only, and team history is written to. Choose another.' : undefined,
                    ),
                  ),
                ),
            el('div', { class: 'inline' }, el('span', { class: 'hint', text: 'Index (the same for the whole team):' }), teamIndex),
            data.teamReady ? el('p', { class: 'hint', text: data.teamError ? `Last problem: ${data.teamError}` : 'Ready.' }) : el('p', { class: 'hint', text: data.teamProblem ?? '' }),
          ),
          el('h3', { class: 'group', text: 'History' }),
          el(
            'div',
            { class: 'row' },
            el('span', { class: 'meta' }, el('b', { text: 'Keep check history for' }), el('span', { text: 'Older checks are removed here and - only your own - from the team\u2019s index, every few hours.' })),
            el('div', { class: 'segmented small' }, ...[[30, '30 d'], [90, '90 d'], [180, '180 d'], [365, '1 year']].map(([v, label]) => el('button', { class: (s.retentionDays ?? 90) === v ? 'on' : '', text: label, onclick: () => patch({ retentionDays: v }) }))),
          ),
          el('div', { class: 'row' }, el('span', { class: 'meta' }, el('b', { text: 'Clean up now' }), el('span', { text: 'Remove what is older than that - or older than a number of days you choose - without waiting.' })), el('button', { class: 'secondary', text: 'Clean up…', onclick: () => confirmCleanup(s.retentionDays ?? 90) })),
          el('h3', { class: 'group', text: 'Running checks' }),
          el(
            'div',
            { class: 'row stacked' },
            el('span', { class: 'meta' }, el('b', { text: 'Run tools with the settings of' }), el('span', { text: 'A monitor that uses a tool runs it in the background with this codebase’s MCP servers, Python and connections. SQLite and file monitors are read by Fire Code itself.' })),
            el(
              'div',
              { class: 'choice-list' },
              ...(data.codebases ?? []).map((c, i) =>
                el('button', { class: (s.executor ?? (data.codebases[0]?.id)) === c.id ? 'on' : '', onclick: () => patch({ executor: c.id }) }, c.name, i === 0 && !s.executor ? el('span', { class: 'muted', text: ' (default)' }) : null),
              ),
            ),
          ),
          el(
            'div',
            { class: 'row stacked' },
            el('span', { class: 'meta' }, el('b', { text: 'More folders to find monitors in' }), el('span', { text: 'Besides your personal skills, each codebase’s skills and the team’s bucket and repository copies. A monitor found here counts as a team one.' })),
            ...(s.extraFolders ?? []).map((f) => el('div', { class: 'inline' }, el('code', { text: f }), el('button', { class: 'secondary', text: 'Remove', onclick: () => patch({ extraFolders: s.extraFolders.filter((x) => x !== f) }) }))),
            el('div', { class: 'inline' }, folderInput, el('button', { class: 'secondary', text: 'Add', onclick: () => newFolder.trim() && (patch({ extraFolders: [...(s.extraFolders ?? []), newFolder.trim()] }), (newFolder = '')) })),
          ),
          el('h3', { class: 'group', text: 'Alert feeds' }),
          (data.feeds ?? []).length === 0
            ? el('p', { class: 'hint', text: 'No alert feeds yet - add one with + on the dashboard.' })
            : el('div', { class: 'row stacked' }, ...(data.feeds ?? []).map((f) => el('div', { class: 'inline' }, el('b', { text: f.feed?.title || f.name }), el('span', { class: 'muted', text: ` ${f.feed?.index ?? ''}` }), el('span', { class: 'spacer' }), el('button', { class: 'secondary', text: 'Edit…', 'aria-label': `Edit the feed ${f.name}`, onclick: () => feedDialog(f.feed) })))),
          el('h3', { class: 'group', text: 'Export and import' }),
          el(
            'div',
            { class: 'row' },
            el('span', { class: 'meta' }, el('b', { text: 'Give the team the same monitoring' }), el('span', { text: 'Export the settings, alert feeds, groups and monitors you tick to a file; a colleague imports it and ticks what to take. No passwords, providers or tool grants are in it.' })),
            el('div', { class: 'inline' }, el('button', { class: 'secondary', text: 'Export…', onclick: exportMonitoringDialog }), el('button', { class: 'secondary', text: 'Import…', onclick: () => send('chooseMonitoringImport') })),
          ),
        ),
        el('footer', {}, el('span', { class: 'spacer' }), el('button', { class: 'primary', text: 'Done', onclick: closeModal })),
      )
    }
    modal.refresh()
  })
}

// ─── Alert feeds and groups (alerts.rs, alerts_app.rs) ───────────────────────

const GROUP_COLOURS = ['#3b82f6', '#2fa66b', '#8e4ec6', '#f0a020', '#e5484d', '#0ea5a4', '#db2777', '#64748b']
const feedOp = (op, args = {}) => monitorOp(op, args)

function feedMatches(f) {
  if (dash.tab === 'team' || dash.tab === 'personal') return false
  if (dash.level !== undefined && f.level !== dash.level) return false
  const needle = dash.search.trim().toLowerCase()
  if (!needle) return true
  return [f.title, f.name, f.feed?.index, f.newest?.title, f.newest?.source, f.worst?.title, f.worst?.source, ...(f.sources ?? []).map((s) => s.source), MON_LABEL[f.level]].some((t) => (t ?? '').toLowerCase().includes(needle))
}

function arrangeSelect() {
  const select = el(
    'select',
    {
      class: 'dash-arrange',
      'aria-label': 'Arrange the dashboard',
      title: 'Arrange the dashboard',
      onchange: () => {
        dash.arrange = select.value
        localStorage.setItem('dash-arrange', dash.arrange)
        renderDashboard()
      },
    },
    el('option', { value: 'kind', text: 'Team and personal' }),
    el('option', { value: 'groups', text: 'By group' }),
    el('option', { value: 'sources', text: 'Alerts by source' }),
  )
  select.value = dash.arrange
  return select
}

function feedSection(title, list, hint) {
  if (list.length === 0) return null
  return el('section', { class: 'dash-section' }, el('h3', {}, title, el('span', { class: 'dash-section-n', text: String(list.length) }), hint ? el('span', { class: 'dash-section-hint', text: hint }) : null), el('div', { class: 'tiles' }, ...list.map(feedTile)))
}

/**
 * An alert feed's tile: its worst open alert's colour and title, the open count, and its sources. The newest alert is
 * a line of its own, in its own colour, when it is another one (reported: a success newer than the warnings still open
 * was written on the amber tile as if it were a warning).
 */
function feedTile(f) {
  const sources = (f.sources ?? []).filter((s) => s.total > 0)
  const shown = f.worst ?? f.newest
  const latest = f.worst && f.newest && f.newest.key !== f.worst.key ? f.newest : undefined
  const node = el(
    'button',
    {
      class: `tile feed-tile lv-${f.level}${f.paused ? ' paused' : ''}${f.polling ? ' running' : ''}`,
      'data-feed': f.name,
      'aria-label': `${f.title}: ${MON_LABEL[f.level]}. ${f.openAlerts} open alerts.`,
      onclick: () => feedOp('feedOpen', { name: f.name }),
    },
    el('span', { class: 'tile-glow', 'aria-hidden': 'true' }),
    el(
      'span',
      { class: 'tile-top' },
      el('span', { class: `orb lv-${f.level}` }),
      el('span', { class: 'tile-kind', text: 'Alert feed' }),
      f.error
        ? el('span', { class: 'tile-flag', text: 'Cannot read', title: f.error })
        : f.snoozeUntil
          ? el('span', { class: 'tile-flag', text: 'Snoozed' })
          : f.paused
            ? el('span', { class: 'tile-flag', text: 'Paused' })
            : f.openAlerts
              ? el('span', { class: 'tile-count', text: String(f.openAlerts) })
              : null,
    ),
    el('span', { class: 'tile-title', text: f.title }),
    el('span', { class: 'tile-headline', text: f.error ? f.error : shown ? shown.title : f.lastPoll ? 'No alerts recorded yet.' : 'Reading the index…' }),
    latest && !f.error
      ? el('span', { class: `feed-latest lv-${latest.level}`, title: `The newest alert (${MON_LABEL[latest.level]}): ${latest.title}` }, el('i', { class: 'mon-dot' }), el('span', { text: `Latest: ${latest.title}` }))
      : null,
    sources.length
      ? el(
          'span',
          { class: 'feed-sources' },
          ...sources.slice(0, 6).map((s) =>
            el('span', {
              class: `feed-source lv-${s.open ? s.level : 'grey'}`,
              text: `${s.source || 'no source'}${s.open ? ` ${s.open}` : ''}`,
              title: `${s.source || 'No source'}: ${s.open} open of ${s.total} - click for only these`,
              onclick: (e) => (e.stopPropagation(), feedOp('feedOpen', { name: f.name, source: s.source })),
            }),
          ),
          sources.length > 6 ? el('span', { class: 'feed-source more', text: `+${sources.length - 6}` }) : null,
        )
      : null,
    el('span', { class: 'tile-foot' }, el('span', { class: 'tile-when', text: f.polling ? 'reading…' : f.lastPoll ? `read ${monAgo(f.lastPoll)}` : 'not read yet', title: f.feed?.index ?? '' })),
  )
  node.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    feedMenu(f, e.clientX, e.clientY)
  })
  return node
}

function menuItem(icon, label, action, extra = {}) {
  return why(el('button', { class: extra.danger ? 'danger' : '', onclick: () => (closeMenu(), action()) }, el('span', { html: svg(ICONS[icon] ?? ICONS.info) }), label, extra.checked ? el('span', { class: 'check', html: svg(ICONS.check) }) : null), extra.disabled)
}

function placeMenu(menu, x, y) {
  document.body.append(menu)
  const box = menu.getBoundingClientRect()
  menu.style.left = `${Math.min(x, innerWidth - box.width - 8)}px`
  menu.style.top = `${Math.min(y, innerHeight - box.height - 8)}px`
  dismissOnOutside(menu)
}

/** Groups a monitor (`m:`) or feed (`f:`) can be put in, as menu items - with "New group…". */
function groupItems(member) {
  const groups = model.monitoring?.groups ?? []
  const inAny = groups.some((g) => g.members.includes(member))
  return [
    el('div', { class: 'menu-label', text: 'Group' }),
    ...groups
      .map((g) => ({ g, path: groupPath(groups, g.id).join(' / ') }))
      .sort((a, b) => a.path.localeCompare(b.path))
      .map(({ g, path }) => menuItem('folder', `${path}${g.shared ? ' (team)' : ''}`, () => feedOp('groupAssign', { member, group: g.id }), { checked: g.members.includes(member) })),
    menuItem('plus', 'New group…', () => groupDialog(undefined, [member])),
    inAny ? menuItem('remove', 'Take it out of its group', () => feedOp('groupAssign', { member, group: null })) : null,
  ]
}

function feedMenu(f, x, y) {
  closeMenu()
  $('#dash-tip').hidden = true
  const menu = el(
    'div',
    { class: 'menu', role: 'menu' },
    menuItem('play', 'Open its alerts', () => feedOp('feedOpen', { name: f.name })),
    menuItem('restart', 'Read the index now', () => feedOp('feedPoll', { name: f.name })),
    el('hr'),
    f.paused ? menuItem('play', 'Resume reading', () => feedOp('feedResume', { name: f.name })) : menuItem('sleep', 'Pause reading', () => feedOp('feedPause', { name: f.name })),
    menuItem('moon', 'Snooze notifications 1 hour', () => feedOp('feedSnooze', { name: f.name, minutes: 60 })),
    menuItem('moon', 'Snooze until tomorrow', () => feedOp('feedSnooze', { name: f.name, minutes: 1440 })),
    f.snoozeUntil ? menuItem('sun', 'End the snooze', () => feedOp('feedSnooze', { name: f.name, minutes: 0 })) : null,
    el('hr'),
    ...groupItems(`f:${f.name}`),
    el('hr'),
    menuItem('rename', 'Edit the feed…', () => feedDialog(f.feed)),
    menuItem('remove', 'Delete the feed…', () => confirmDeleteFeed(f), { danger: true }),
  )
  placeMenu(menu, x, y)
}

function confirmDeleteFeed(f) {
  showModal('feedDelete', (scrim) => {
    scrim.append(
      el(
        'div',
        { class: 'modal', style: 'width: min(460px, calc(100vw - 48px))' },
        el('header', {}, el('h2', { text: `Delete the feed “${f.title}”?` })),
        el('div', { class: 'body' }, el('p', { class: 'sub', text: 'Fire Code stops reading its index and forgets the alerts it kept and what you did with them. The index itself is not touched.' })),
        el('footer', {}, el('span', { class: 'spacer' }), el('button', { class: 'secondary', text: 'Cancel', onclick: closeModal }), el('button', { class: 'danger', text: 'Delete', onclick: () => (feedOp('feedDelete', { name: f.name }), closeModal()) })),
      ),
    )
  })
}

/** The group shown when "By group" opens one (asked for: groups "treated like folders", opened with a click). */
const LOOSE_GROUP = '~loose'

/**
 * Groups inside groups (asked for: "group groups ... like folder inside a folder, it can go more levels"). The group a
 * group sits in, as Fire Code decides it (`alerts.rs` `group_parent`): its parent when that group is here and following
 * parents up never comes back to it - otherwise the top level.
 */
function groupParentOf(groups, id) {
  const parent = groups.find((g) => g.id === id)?.parent
  if (!parent) return undefined
  const seen = new Set([id])
  let at = parent
  while (at) {
    if (seen.has(at)) return undefined
    const g = groups.find((x) => x.id === at)
    if (!g) return undefined
    seen.add(at)
    at = g.parent
  }
  return parent
}
/** Its names from the top: ["Payments", "Nightly"]. */
function groupPath(groups, id) {
  const names = []
  for (let at = id, guard = 0; at && guard <= groups.length; at = groupParentOf(groups, at), guard += 1) {
    const g = groups.find((x) => x.id === at)
    if (!g) break
    names.unshift(g.name)
  }
  return names
}
/** The groups inside it, at every level below. */
function groupDescendants(groups, id) {
  const found = new Set()
  const walk = (parent) => {
    for (const g of groups) {
      if (found.has(g.id) || groupParentOf(groups, g.id) !== parent) continue
      found.add(g.id)
      walk(g.id)
    }
  }
  walk(id)
  return found
}
/** Everything in it and in the groups inside it, once each - what its folder's colour and counts stand for. */
function groupAllMembers(groups, g) {
  if (g.id === LOOSE_GROUP) return g.members
  const ids = [g.id, ...groupDescendants(groups, g.id)]
  return [...new Set(ids.flatMap((id) => groups.find((x) => x.id === id)?.members ?? []))]
}
/** Where Esc, Backspace and the back button go from an opened group: the group it sits in, or the top. */
function groupUp(id) {
  return id === LOOSE_GROUP ? undefined : groupParentOf(model.monitoring?.groups ?? [], id)
}

/**
 * How a group stands, for its folder: the worst colour, how many of its monitors and feeds are at each colour, and
 * how many alerts its feeds have open.
 */
function groupStatus(members, byMember) {
  const items = members.map((member) => byMember.get(member)).filter(Boolean)
  const counts = {}
  for (const x of items) counts[x.level] = (counts[x.level] ?? 0) + 1
  const worst = MON_LEVELS.find((l) => counts[l]) ?? 'grey'
  const openAlerts = items.reduce((n, x) => n + (x.openAlerts ?? 0), 0)
  return { items, counts, worst, openAlerts }
}

/** A group as a folder tile: its colour, its name, a bar and chips of its members' states. A click or Enter opens it. */
function folderTile(g, status, inside = 0) {
  const { items, counts, worst, openAlerts } = status
  const open = () => ((dash.openGroup = g.id), renderDashboard())
  const levels = MON_LEVELS.filter((l) => counts[l])
  const node = el(
    'button',
    {
      class: `tile folder-tile lv-${worst}`,
      'data-group': g.id,
      style: g.color ? `--group: ${g.color}` : '',
      title: `${g.name} - click to open`,
      'aria-label': `${g.name}: ${inside ? `${inside} ${inside === 1 ? 'group' : 'groups'} and ` : ''}${items.length} items, ${levels.map((l) => `${counts[l]} ${MON_LABEL[l]}`).join(', ') || 'empty'}. Click to open.`,
      // One click opens it (asked for: "single click instead of double click").
      onclick: open,
      onkeydown: (e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          open()
        }
      },
    },
    el('span', { class: 'tile-glow', 'aria-hidden': 'true' }),
    el(
      'span',
      { class: 'tile-top' },
      el('span', { class: 'folder-icon', html: svg(ICONS.folder) }),
      g.shared ? el('span', { class: 'tile-flag', text: 'Team' }) : null,
      openAlerts ? el('span', { class: 'tile-count', title: `${openAlerts} open alerts`, text: String(openAlerts) }) : el('span', { class: `orb lv-${worst}` }),
    ),
    el('span', { class: 'tile-title', text: g.name }),
    el('span', { class: 'tile-headline', text: items.length === 0 && inside === 0 ? 'Empty' : `${inside ? `${inside} ${inside === 1 ? 'group' : 'groups'} · ` : ''}${items.length} ${items.length === 1 ? 'item' : 'items'}${openAlerts ? ` · ${openAlerts} open ${openAlerts === 1 ? 'alert' : 'alerts'}` : ''}` }),
    items.length
      ? el('span', { class: 'folder-bar', 'aria-hidden': 'true' }, ...levels.map((l) => el('i', { class: `lv-${l}`, style: `flex: ${counts[l]}` })))
      : null,
    levels.length ? el('span', { class: 'folder-chips' }, ...levels.map((l) => el('span', { class: `folder-chip lv-${l}`, title: MON_LABEL[l] }, el('i', { class: 'mon-dot' }), String(counts[l])))) : null,
  )
  node.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    closeMenu()
    const menu = el(
      'div',
      { class: 'menu', role: 'menu' },
      menuItem('folder', 'Open', open),
      g.id !== LOOSE_GROUP ? menuItem('plus', 'New group inside…', () => groupDialog(undefined, [], g.id)) : null,
      g.id !== LOOSE_GROUP ? menuItem('rename', 'Edit the group…', () => groupDialog(g)) : null,
    )
    placeMenu(menu, e.clientX, e.clientY)
  })
  return node
}

/**
 * "By group": every group as a folder (and one for what is in no group); a folder opened shows its monitors and feeds,
 * with the way back above them.
 */
function groupedSections(monitors, feeds, groups, allMonitors = monitors, allFeeds = feeds) {
  const byMember = new Map([...monitors.map((m) => [`m:${m.name}`, m]), ...feeds.map((f) => [`f:${f.name}`, f])])
  // A folder counts everything inside it, at every level below, whatever the search, tab or colour filter shows:
  // its number is how many alerts are open in that group, not how many the current filter happens to leave.
  const everything = new Map([...allMonitors.map((m) => [`m:${m.name}`, m]), ...allFeeds.map((f) => [`f:${f.name}`, f])])
  const placed = new Set(groups.flatMap((g) => g.members))
  const looseMembers = [...allMonitors.filter((m) => !placed.has(`m:${m.name}`)).map((m) => `m:${m.name}`), ...allFeeds.filter((f) => !placed.has(`f:${f.name}`)).map((f) => `f:${f.name}`)]
  const loose = looseMembers.length ? { id: LOOSE_GROUP, name: 'Not in a group', members: looseMembers } : undefined
  const childrenOf = (parent) => groups.filter((g) => groupParentOf(groups, g.id) === parent).sort((a, b) => a.name.localeCompare(b.name))
  const folder = (g) => folderTile(g, groupStatus(groupAllMembers(groups, g), everything), g.id === LOOSE_GROUP ? 0 : childrenOf(g.id).length)
  const opened = dash.openGroup === LOOSE_GROUP ? loose : groups.find((g) => g.id === dash.openGroup)
  if (dash.openGroup !== undefined && opened === undefined) dash.openGroup = undefined
  if (opened) {
    const status = groupStatus(groupAllMembers(groups, opened), everything)
    const own = groupStatus(opened.members, byMember)
    const tiles = own.items.map((x) => (byMember.get(`f:${x.name}`) === x ? feedTile(x) : tile(x)))
    const inside = opened.id === LOOSE_GROUP ? [] : childrenOf(opened.id)
    const go = (id) => ((dash.openGroup = id), renderDashboard())
    // Groups / Payments / Nightly: every level above is a way back.
    const above = []
    for (let up = groupUp(opened.id); up !== undefined && !above.includes(up) && above.length <= groups.length; up = groupParentOf(groups, up)) above.unshift(up)
    const crumbs = above.flatMap((id) => [el('button', { class: 'linkish group-crumb', onclick: () => go(id) }, groups.find((g) => g.id === id)?.name ?? id), el('span', { class: 'group-crumb-sep', text: '/' })])
    return el(
      'section',
      { class: 'dash-section group-section group-open', style: opened.color ? `--group: ${opened.color}` : '' },
      el(
        'div',
        { class: 'group-crumbs' },
        el('button', { class: 'secondary small group-back', title: 'Up one level (Backspace)', onclick: () => go(groupUp(opened.id)) }, '‹'),
        el('button', { class: 'linkish group-crumb', title: 'Every group (top level)', onclick: () => go(undefined) }, 'Groups'),
        el('span', { class: 'group-crumb-sep', text: '/' }),
        ...crumbs,
        el('span', { class: 'folder-icon', html: svg(ICONS.folder) }),
        el('h3', { class: 'group-head' }, opened.name),
        el('span', { class: `orb small lv-${status.worst}` }),
        el('span', { class: 'folder-chips' }, ...MON_LEVELS.filter((l) => status.counts[l]).map((l) => el('span', { class: `folder-chip lv-${l}`, title: MON_LABEL[l] }, el('i', { class: 'mon-dot' }), `${status.counts[l]} ${MON_LABEL[l]}`))),
        el('span', { class: 'dash-section-hint', text: opened.id === LOOSE_GROUP ? '' : opened.shared ? `shared with the team${opened.by ? ` · last saved by ${opened.by}` : ''}` : 'on this computer' }),
        opened.id !== LOOSE_GROUP ? el('button', { class: 'icon-btn small', title: 'New group inside this one', 'aria-label': 'New group inside this one', onclick: () => groupDialog(undefined, [], opened.id), html: svg(ICONS.plus) }) : null,
        opened.id !== LOOSE_GROUP ? el('button', { class: 'icon-btn small', title: 'Edit the group', 'aria-label': 'Edit the group', onclick: () => groupDialog(opened), html: svg(ICONS.rename) }) : null,
      ),
      inside.length ? el('div', { class: 'tiles folders' }, ...inside.map(folder)) : null,
      tiles.length
        ? el('div', { class: 'tiles' }, ...tiles)
        : inside.length
          ? null
          : el('p', { class: 'hint', text: 'Nothing here matches. Right-click a tile elsewhere and choose this group to add it, or add a group inside this one.' }),
    )
  }
  // Folders the search or filters leave empty are still shown when they have members at all, so a group never vanishes.
  const top = [...childrenOf(undefined), ...(loose ? [loose] : [])]
  return el(
    'div',
    {},
    groups.length === 0 ? el('div', { class: 'dash-banner lv-blue' }, el('span', { class: 'orb lv-blue' }), el('span', { text: 'No groups yet. Right-click any tile → New group…, or use the Groups button above.' })) : null,
    el('section', { class: 'dash-section' }, el('h3', {}, 'Groups', el('span', { class: 'dash-section-n', text: String(top.length) }), el('span', { class: 'dash-section-hint', text: 'click a folder to open it' })), el('div', { class: 'tiles folders' }, ...top.map(folder))),
  )
}

/** Alerts by source: a tile per source of each feed, coloured by its worst open alert. */
function sourceSections(feeds, monitors) {
  const rank = (s) => MON_LEVELS.indexOf(s.open ? s.level : 'green')
  const sections = feeds.map((f) => {
    const sources = (f.sources ?? []).filter((s) => s.total > 0).sort((a, b) => rank(a) - rank(b) || b.open - a.open)
    return el(
      'section',
      { class: 'dash-section' },
      el('h3', {}, f.title, el('span', { class: 'dash-section-n', text: String(sources.length) }), el('span', { class: 'dash-section-hint', text: `sources in ${f.feed?.index ?? ''}` })),
      sources.length
        ? el(
            'div',
            { class: 'tiles' },
            ...sources.map((s) =>
              el(
                'button',
                { class: `tile source-tile lv-${s.open ? s.level : 'green'}`, 'data-source': s.source, onclick: () => feedOp('feedOpen', { name: f.name, source: s.source }) },
                el('span', { class: 'tile-glow', 'aria-hidden': 'true' }),
                el('span', { class: 'tile-top' }, el('span', { class: `orb lv-${s.open ? s.level : 'green'}` }), el('span', { class: 'tile-kind', text: 'Source' }), s.open ? el('span', { class: 'tile-count', text: String(s.open) }) : null),
                el('span', { class: 'tile-title', text: s.source || 'No source' }),
                el('span', { class: 'tile-headline', text: s.open ? `${s.open} open of ${s.total}` : `${s.total} handled` }),
              ),
            ),
          )
        : el('p', { class: 'hint', text: 'No alerts yet.' }),
    )
  })
  return el(
    'div',
    {},
    feeds.length === 0 ? el('div', { class: 'dash-banner lv-blue' }, el('span', { class: 'orb lv-blue' }), el('span', { text: 'No alert feeds yet - add one with the Add alert feed button above.' })) : null,
    ...sections,
    monitors.length ? el('section', { class: 'dash-section' }, el('h3', {}, 'Monitors', el('span', { class: 'dash-section-n', text: String(monitors.length) })), el('div', { class: 'tiles' }, ...monitors.map(tile))) : null,
  )
}

/** Every group, to rename, colour, share or delete - and a new one. */
function groupsDialog() {
  showModal('groups', (scrim, modal) => {
    const card = el('div', { class: 'modal', style: 'width: min(620px, calc(100vw - 48px))' })
    scrim.append(card)
    modal.refresh = () => {
      const data = model.monitoring ?? {}
      const groups = data.groups ?? []
      card.replaceChildren(
        el('header', {}, el('h2', { text: 'Groups' }), el('p', { class: 'sub', text: 'Bundle monitors and alert feeds under a name. A group shared with the team is kept in the team’s monitoring history in OpenSearch, so everyone sees the same groups.' })),
        el(
          'div',
          { class: 'body' },
          data.groupsError ? el('p', { class: 'hint error', text: data.groupsError }) : null,
          groups.length === 0 ? el('p', { class: 'hint', text: 'None yet.' }) : null,
          ...[...groups].sort((a, b) => groupPath(groups, a.id).join('\u0000').localeCompare(groupPath(groups, b.id).join('\u0000'))).map((g) =>
            el(
              'div',
              { class: 'row', style: `padding-left: ${Math.min(6, groupPath(groups, g.id).length - 1) * 18}px` },
              el('span', { class: 'meta' }, el('b', { style: g.color ? `color: ${g.color}` : '', text: g.name }), groupParentOf(groups, g.id) ? el('span', { class: 'muted', text: `inside ${groupPath(groups, groupParentOf(groups, g.id)).join(' / ')}` }) : null, el('span', { text: `${g.members.length} in it · ${g.shared ? `shared with the team${g.by ? `, last saved by ${g.by}` : ''}` : 'on this computer'}` })),
              el('div', { class: 'inline' }, el('button', { class: 'secondary', text: 'Edit…', onclick: () => groupDialog(g) }), el('button', { class: 'secondary', text: 'Delete', onclick: () => feedOp('groupDelete', { id: g.id }) })),
            ),
          ),
        ),
        el('footer', {}, el('button', { class: 'secondary', text: 'New group…', onclick: () => groupDialog() }), el('span', { class: 'spacer' }), el('button', { class: 'primary', text: 'Done', onclick: closeModal })),
      )
    }
    modal.refresh()
  })
}

/** One group: its name, colour, members (every monitor and feed, ticked) and whether the team shares it. */
function groupDialog(group, members, parent) {
  const data = model.monitoring ?? {}
  const draft = group
    ? { ...group, members: [...group.members], parent: groupParentOf(data.groups ?? [], group.id) ?? '' }
    : { id: '', name: '', color: GROUP_COLOURS[(data.groups ?? []).length % GROUP_COLOURS.length], members: members ?? [], shared: false, parent: parent ?? '' }
  showModal('group', (scrim, modal) => {
    const card = el('div', { class: 'modal', style: 'width: min(620px, calc(100vw - 48px))' })
    scrim.append(card)
    const name = el('input', { type: 'text', value: draft.name, placeholder: 'Payments, Nightly batch, Infrastructure…', 'aria-label': 'Group name' })
    name.addEventListener('input', () => (draft.name = name.value))
    modal.keepOpen = () => true
    modal.refresh = () => {
      const now = model.monitoring ?? {}
      const candidates = [...(now.monitors ?? []).map((m) => [`m:${m.name}`, m.title, 'Monitor', m.level]), ...(now.feeds ?? []).map((f) => [`f:${f.name}`, f.title, 'Alert feed', f.level])]
      card.replaceChildren(
        el('header', {}, el('h2', { text: group ? `Group “${group.name}”` : 'New group' })),
        el(
          'div',
          { class: 'body' },
          el('div', { class: 'row stacked' }, el('span', { class: 'meta' }, el('b', { text: 'Name' })), name),
          (() => {
            // Where it sits: the top, or inside any group but itself and the groups inside it.
            const all = now.groups ?? []
            const blocked = group ? new Set([group.id, ...groupDescendants(all, group.id)]) : new Set()
            const options = all.filter((g) => !blocked.has(g.id)).map((g) => ({ id: g.id, label: groupPath(all, g.id).join(' / ') })).sort((a, b) => a.label.localeCompare(b.label))
            const select = el(
              'select',
              { 'aria-label': 'Inside', class: 'env-select', onchange: () => ((draft.parent = select.value), modal.refresh()) },
              el('option', { value: '', text: 'Top level - not inside another group', selected: !draft.parent }),
              ...options.map((o) => el('option', { value: o.id, text: o.label, selected: draft.parent === o.id })),
            )
            const parentGroup = all.find((g) => g.id === draft.parent)
            return el(
              'div',
              { class: 'row stacked' },
              el('span', { class: 'meta' }, el('b', { text: 'Inside' }), el('span', { text: draft.shared && parentGroup && !parentGroup.shared ? 'That group is kept only on this computer, so colleagues see this one at the top level.' : 'Groups can sit inside groups, as many levels as you need.' })),
              select,
            )
          })(),
          el('div', { class: 'row stacked' }, el('span', { class: 'meta' }, el('b', { text: 'Colour' })), el('div', { class: 'swatches' }, ...GROUP_COLOURS.map((hex) => el('button', { class: 'swatch' + (draft.color === hex ? ' on' : ''), style: `background: ${hex}`, 'aria-label': hex, onclick: () => ((draft.color = hex), modal.refresh()) })))),
          el(
            'div',
            { class: 'row' },
            el('span', { class: 'meta' }, el('b', { text: 'Share with the team' }), el('span', { text: now.teamReady ? 'Everyone on the team’s monitoring history sees this group and can change it; the last save wins and says who made it.' : `Needs the team’s monitoring history (Settings → Monitoring). ${now.teamProblem ?? ''}` })),
            why(el('button', { class: `toggle${draft.shared ? ' on' : ''}`, role: 'switch', 'aria-checked': String(draft.shared), 'aria-label': 'Share with the team', disabled: !now.teamReady && !draft.shared, onclick: () => ((draft.shared = !draft.shared), modal.refresh()) }), now.teamReady || draft.shared ? undefined : 'Set up the team’s monitoring history first.'),
          ),
          el(
            'div',
            { class: 'row stacked' },
            el('span', { class: 'meta' }, el('b', { text: 'In this group' }), el('span', { text: `${draft.members.length} chosen` })),
            candidates.length === 0 ? el('p', { class: 'hint', text: 'No monitors or alert feeds yet.' }) : null,
            el(
              'div',
              { class: 'group-members' },
              ...candidates.map(([id, title, kind, level]) =>
                el(
                  'label',
                  { class: 'group-member' },
                  el('input', { type: 'checkbox', checked: draft.members.includes(id), onchange: (e) => ((draft.members = e.target.checked ? [...draft.members, id] : draft.members.filter((x) => x !== id)), modal.refresh()) }),
                  el('span', { class: `orb small lv-${level}` }),
                  el('span', { text: title }),
                  el('span', { class: 'muted', text: kind }),
                ),
              ),
            ),
          ),
        ),
        el(
          'footer',
          {},
          group ? el('button', { class: 'danger', text: 'Delete the group', onclick: () => (feedOp('groupDelete', { id: group.id }), closeModal()) }) : null,
          el('span', { class: 'spacer' }),
          el('button', { class: 'secondary', text: 'Cancel', onclick: closeModal }),
          el('button', {
            class: 'primary',
            text: 'Save',
            onclick: () => {
              if (!draft.name.trim()) return notice('Name the group.', 'error')
              feedOp('groupSave', { group: { ...draft, name: draft.name.trim(), parent: draft.parent || null } })
              closeModal()
            },
          }),
        ),
      )
    }
    modal.refresh()
    setTimeout(() => name.focus(), 0)
  })
}

/** The colour a severity word gets, as alerts.rs decides - for the test's preview only. */
function severityGuess(word, map) {
  const w = String(word ?? '').trim().toLowerCase()
  if (map && map[w]) return map[w]
  if (/^(critical|crit|fatal|emergency|emerg|high|sev-?1|p1|major|error|err|severe|down|red|failure|fail|alert)$/.test(w)) return 'red'
  if (/^(warning|warn|medium|minor|sev-?[23]|p[23]|degraded|amber|yellow|orange)$/.test(w)) return 'amber'
  if (/^(low|notice|info|informational|information|sev-?4|p[45]|debug|trace|blue)$/.test(w)) return 'blue'
  if (/^(resolved|clear|cleared|recovered|up|normal|ok|green|success|good)$/.test(w)) return 'green'
  return 'purple'
}

/**
 * An alert feed's settings: where the alerts are (connection, index, which field is which), how often to read, how a
 * severity word maps to a colour, who is told, and the skill that explains its alerts - per source as well. "Test"
 * reads the index once and shows the newest three as alerts, and the index's field names to choose from.
 */
function feedDialog(existing) {
  const data = model.monitoring ?? {}
  const stores = data.teamStores ?? []
  const draft = existing
    ? JSON.parse(JSON.stringify(existing))
    : { name: '', title: '', storeId: stores[0]?.id ?? '', index: '', timeField: '@timestamp', htmlField: 'html', severityField: 'severity', titleField: '', sourceField: 'source', skillField: '', query: '', everySecs: 60, skill: null, sourceSkills: {}, severityMap: {}, openHours: 24, notifyFrom: 'amber', mode: null, firstHours: 24, enabled: true, messageFormat: 'auto', codebase: '' }
  delete draft.history
  draft.codebase = draft.codebase ?? ''
  draft.agent = { enabled: false, profileId: '', model: '', prompt: data.defaultAgentPrompt ?? '', levels: ['blue', 'green', 'grey'], resolveProblems: true, snoozeUsual: true, checkJobs: true, ...(draft.agent ?? {}) }
  if (!draft.agent.prompt) draft.agent.prompt = data.defaultAgentPrompt ?? ''
  const test = { pending: false, result: undefined, error: undefined }
  const pairs = (obj) =>
    Object.entries(obj ?? {})
      .map(([k, v]) => `${k} = ${v}`)
      .join('\n')
  const parsePairs = (text) =>
    Object.fromEntries(
      text
        .split('\n')
        .map((l) => l.split('=').map((p) => p.trim()))
        .filter((p) => p.length === 2 && p[0] && p[1]),
    )
  showModal('feed', (scrim, modal) => {
    const card = el('div', { class: 'modal feed-modal', style: 'width: min(780px, calc(100vw - 48px))' })
    scrim.append(card)
    modal.keepOpen = () => true
    // The tools the monitoring agent could be given, asked of the executor once the agent is switched on.
    const agentTools = { state: 'idle', list: [], error: undefined, filter: '' }
    const loadAgentTools = () => {
      if (agentTools.state !== 'idle') return
      agentTools.state = 'loading'
      feedOp('feedAgentTools')
    }
    modal.onAgentTools = (m) => {
      agentTools.state = m.ok ? 'ready' : 'failed'
      agentTools.list = m.ok ? (m.data?.tools ?? []) : []
      agentTools.error = m.ok ? undefined : m.error
      const g = draft.agent
      // Never chosen before: start from what this person's scheduled jobs may already use.
      if (m.ok && !g.toolsChosen && (g.tools ?? []).length === 0) g.tools = agentTools.list.filter((t) => t.scheduled && !t.always).map((t) => t.name)
      modal.refresh()
    }
    modal.onTest = (m) => {
      test.pending = false
      test.result = m.ok ? m.data : undefined
      test.error = m.ok ? undefined : m.error
      modal.refresh()
    }
    const input = (key, placeholder, extra = {}) => {
      const node = el('input', { type: extra.type ?? 'text', value: draft[key] ?? '', placeholder, spellcheck: 'false', list: extra.list, disabled: extra.disabled, 'aria-label': extra.label ?? placeholder })
      node.addEventListener('input', () => (draft[key] = extra.type === 'number' ? Number(node.value) : node.value))
      return node
    }
    const field = (label, hint, control) => el('label', { class: 'feed-field' }, el('span', { class: 'feed-label' }, el('b', { text: label }), hint ? el('span', { class: 'muted', text: hint }) : null), control)
    const levelOf = (word) => severityGuess(word, draft.severityMap)
    /** One row of the mapping: a choice of the index's fields once read (with each one's type), else a name typed. */
    const mapRow = (key, label, hint, required) => {
      const fields = test.result?.fields ?? []
      const types = test.result?.fieldTypes ?? {}
      const example = test.result?.example ?? {}
      let control
      if (fields.length) {
        const known = fields.includes(draft[key])
        control = el(
          'select',
          { 'aria-label': `${label} field`, onchange: () => ((draft[key] = control.value), modal.refresh()) },
          el('option', { value: '', text: required ? 'Choose a field…' : 'None' }),
          !known && draft[key] ? el('option', { value: draft[key], text: `${draft[key]} (not in the index)` }) : null,
          ...fields.map((f) => el('option', { value: f, text: types[f] ? `${f} · ${types[f]}` : f })),
        )
        control.value = draft[key] ?? ''
      } else {
        control = el('input', { type: 'text', value: draft[key] ?? '', placeholder: required ? 'field name' : 'optional', spellcheck: 'false', 'aria-label': `${label} field` })
        control.addEventListener('input', () => (draft[key] = control.value))
      }
      const value = draft[key] ? example[draft[key]] : undefined
      return el(
        'tr',
        { class: required && !draft[key] ? 'missing' : '' },
        el('td', {}, el('b', { text: label }), required ? el('span', { class: 'req', text: ' *' }) : null, el('div', { class: 'muted', text: hint })),
        el('td', {}, control),
        el('td', { class: 'feed-example', text: value ?? (fields.length && draft[key] ? '(empty in the newest document)' : ''), title: value ?? '' }),
      )
    }
    /**
     * The codebase "Ask the agent" and "Create a skill" open their chat in (asked for: "while setting up alert provide a
     * way for user to setup a default codebase to start this conversation with agent"). Each person's own.
     */
    // Whether one person's dismissal, acknowledgement or snooze applies to everyone - the team's decision, shared with the feed.
    const teamActionsField = () => {
      const tick = (key, label, hint, disabled) => {
        const box = el('input', { type: 'checkbox', disabled, 'aria-label': label })
        box.checked = !!draft[key]
        box.addEventListener('change', () => ((draft[key] = box.checked), key === 'sharedActions' && !box.checked && (draft.sharedAgentActions = false), modal.refresh()))
        return el('label', { class: 'agent-level agent-option' }, box, el('span', {}, el('span', { text: label }), el('span', { class: 'muted', text: ` - ${hint}` })))
      }
      return field(
        'What colleagues do',
        'shown on each alert either way; with team history only',
        el('div', { class: 'agent-levels' },
          tick('sharedActions', 'A dismissal, acknowledgement or snooze by anyone applies to everyone', 'otherwise each person handles alerts for themselves', false),
          tick('sharedAgentActions', '…including monitoring agents’ decisions', 'otherwise an agent’s decision applies only to its owner', !draft.sharedActions),
        ),
      )
    }
    /**
     * What makes alerts the same alert, and the meanings cache (asked for: "how it identifies if it is same alert or similar
     * alert" and "local qdrant ... to find these things by meaning"). The key field is the team's (shared with the feed);
     * the cache is each person's own and sends alert titles to the embedding endpoint, so it says so.
     */
    const identityField = () => {
      const key = el('input', { type: 'text', value: draft.keyField ?? '', placeholder: 'rule.id, check_name, fingerprint…', 'aria-label': 'Same-alert field', oninput: () => (draft.keyField = key.value.trim()) })
      const vectors = data.vectorStores ?? []
      const on = el('input', { type: 'checkbox', 'aria-label': 'Keep a meanings cache', disabled: vectors.length === 0 })
      on.checked = !!draft.meanings && vectors.length > 0
      on.addEventListener('change', () => {
        draft.meanings = on.checked
        if (on.checked && !draft.meaningsStore) draft.meaningsStore = vectors[0]?.id ?? ''
        modal.refresh()
      })
      const where = el('select', { 'aria-label': 'Meanings cache connection', disabled: !draft.meanings, onchange: () => (draft.meaningsStore = where.value) }, ...vectors.map((v) => el('option', { value: v.id, text: v.label })))
      where.value = draft.meaningsStore || vectors[0]?.id || ''
      return el(
        'div',
        {},
        field('Same alert when', 'blank: the same source and the same title once times, numbers and ids are taken out', key),
        field(
          'Alike by meaning',
          vectors.length === 0 ? 'add a search connection first (Settings → Search; a local Qdrant keeps it on this computer)' : 'each person’s own',
          el(
            'div',
            { class: 'agent-levels' },
            el('label', { class: 'agent-level agent-option' }, on, el('span', {}, el('span', { text: 'Keep a meanings cache of these alerts' }), el('span', { class: 'muted', text: ' - finds alerts worded differently; sends each distinct alert title to your embedding endpoint' }))),
            draft.meanings ? where : null,
          ),
        ),
      )
    }
    const codebaseField = () => {
      const codebases = data.codebases ?? []
      const node = el('select', { 'aria-label': 'Codebase for the agent', onchange: () => (draft.codebase = node.value) }, el('option', { value: '', text: codebases.length ? 'The first codebase' : 'No codebase yet - add one first' }), ...codebases.map((c) => el('option', { value: c.id, text: c.name })))
      node.value = draft.codebase ?? ''
      return field('Codebase for the agent', '“Ask the agent” and “Create a skill” open their chat here', node)
    }
    /**
     * The feed's monitoring agent (asked for: "an option to enable agentic monitoring, where user can assign an agent (with
     * related system prompt), add default system prompt which can be changed by user, default can be dismiss information
     * and success messages with agentic comment on why it took that decision").
     */
    const agentSection = () => {
      const g = draft.agent
      const profiles = data.profiles ?? []
      const profile = el('select', { 'aria-label': 'Provider for the monitoring agent', disabled: !g.enabled, onchange: () => ((g.profileId = profile.value), modal.refresh()) }, el('option', { value: '', text: 'The active provider' }), ...profiles.map((p) => el('option', { value: p.id, text: p.model ? `${p.label} · ${p.model}` : p.label })))
      profile.value = g.profileId ?? ''
      const chosen = profiles.find((p) => p.id === g.profileId)
      const model = el('input', { type: 'text', value: g.model ?? '', placeholder: chosen?.model ? `the provider’s own (${chosen.model})` : 'the provider’s own model', spellcheck: 'false', disabled: !g.enabled, 'aria-label': 'Model for the monitoring agent' })
      model.addEventListener('input', () => (g.model = model.value))
      const prompt = el('textarea', { rows: '6', spellcheck: 'false', disabled: !g.enabled, 'aria-label': 'Instructions for the monitoring agent' })
      prompt.value = g.prompt ?? ''
      prompt.addEventListener('input', () => (g.prompt = prompt.value))
      if (g.enabled) loadAgentTools()
      const toolsField = (() => {
        if (agentTools.state === 'loading' || agentTools.state === 'idle') return el('p', { class: 'hint', text: g.enabled ? 'Reading the tools of the settings monitoring runs with…' : 'Switch the agent on to choose its tools.' })
        if (agentTools.state === 'failed') return el('p', { class: 'hint error', text: `The tools could not be read: ${agentTools.error}` })
        const chosen = new Set(g.tools ?? [])
        const q = agentTools.filter.toLowerCase()
        const shown = agentTools.list.filter((t) => !q || t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q))
        const filter = el('input', { type: 'search', value: agentTools.filter, placeholder: 'Filter tools', 'aria-label': 'Filter the agent’s tools', disabled: !g.enabled })
        filter.addEventListener('input', () => {
          agentTools.filter = filter.value
          modal.refresh()
          const again = document.querySelector('.modal input[aria-label="Filter the agent’s tools"]')
          again?.focus()
          again?.setSelectionRange(again.value.length, again.value.length)
        })
        const rows = shown.map((t) => {
          const box = el('input', { type: 'checkbox', disabled: !g.enabled || t.always, 'aria-label': `May use ${t.name}` })
          box.checked = t.always || chosen.has(t.name)
          box.addEventListener('change', () => {
            g.toolsChosen = true
            g.tools = box.checked ? [...new Set([...(g.tools ?? []), t.name])] : (g.tools ?? []).filter((x) => x !== t.name)
            modal.refresh()
          })
          const note = t.always ? 'every unattended run has it' : t.scheduled ? 'your scheduled jobs may use it' : t.group
          return el('label', { class: 'agent-tool', title: t.description }, box, el('code', { text: t.name }), el('span', { class: 'muted', text: ` - ${note}` }))
        })
        const count = (g.tools ?? []).length
        return el('div', { class: 'agent-tools' },
          el('div', { class: 'agent-tools-head' }, filter, el('span', { class: 'muted', text: `${count} chosen` }),
            el('button', { class: 'secondary small', text: 'Tick my scheduled jobs’ tools', disabled: !g.enabled, onclick: () => ((g.toolsChosen = true), (g.tools = [...new Set([...(g.tools ?? []), ...agentTools.list.filter((t) => t.scheduled && !t.always).map((t) => t.name)])]), modal.refresh()) }),
            el('button', { class: 'secondary small', text: 'None', disabled: !g.enabled || count === 0, onclick: () => ((g.toolsChosen = true), (g.tools = []), modal.refresh()) })),
          el('div', { class: 'agent-tool-list' }, ...(rows.length ? rows : [el('p', { class: 'hint', text: 'No tool matches.' })])),
        )
      })()
      const agentSkill = el('input', { type: 'text', value: g.skill ?? '', placeholder: 'A skill name, e.g. alert-basics (optional)', spellcheck: 'false', disabled: !g.enabled, 'aria-label': 'Skill for the monitoring agent' })
      agentSkill.addEventListener('input', () => (g.skill = agentSkill.value.trim()))
      const levels = el(
        'div',
        { class: 'agent-levels' },
        ...['grey', 'green', 'blue', 'purple', 'amber', 'red'].map((lv) => {
          const box = el('input', { type: 'checkbox', disabled: !g.enabled, 'aria-label': `May decide for ${lv}` })
          box.checked = (g.levels ?? []).includes(lv)
          box.addEventListener('change', () => ((g.levels = box.checked ? [...new Set([...(g.levels ?? []), lv])] : (g.levels ?? []).filter((x) => x !== lv)), modal.refresh()))
          return el('label', { class: 'agent-level' }, box, el('span', { class: `orb small lv-${lv}` }), el('span', { text: (data.levels ?? []).find((l) => l.level === lv)?.meaning ?? lv }))
        }),
      )
      const risky = (g.levels ?? []).some((lv) => ['purple', 'amber', 'red'].includes(lv))
      const option = (key, label, hint) => {
        const box = el('input', { type: 'checkbox', disabled: !g.enabled, 'aria-label': label })
        box.checked = g[key] !== false
        box.addEventListener('change', () => ((g[key] = box.checked), modal.refresh()))
        return el('label', { class: 'agent-level agent-option' }, box, el('span', {}, el('span', { text: label }), el('span', { class: 'muted', text: ` - ${hint}` })))
      }
      const options = el(
        'div',
        { class: 'agent-levels' },
        option('resolveProblems', 'Dismiss a problem a later alert says is over', 'it names the earlier alert; the decision model confirms it when one is set up'),
        option('checkJobs', 'Look failed AutoSys jobs up again, and dismiss the alert once the job has run successfully', 'while AutoSys is connected in Settings → DevOps; every 5 to 30 minutes, for three days'),
        option('snoozeUsual', 'Snooze problems that are usual at this time', 'judged from the last two weeks in the index; the decision model confirms it when one is set up'),
      )
      return el(
        'div',
        { class: 'feed-history' },
        el(
          'div',
          { class: 'feed-history-head' },
          el('span', { class: 'meta' }, el('b', { text: 'Monitoring agent' }), el('span', { class: 'muted', text: 'An agent reads each new alert at the levels ticked below and dismisses, acknowledges or keeps it, saying why. Its decisions and comments are shown beside each alert and recorded for the team as the agent’s. It decides only about alerts that arrive after it is switched on, and never about one somebody has already handled.' })),
          el('button', { class: `toggle${g.enabled ? ' on' : ''}`, role: 'switch', 'aria-checked': String(g.enabled), 'aria-label': 'Monitoring agent', onclick: () => ((g.enabled = !g.enabled), modal.refresh()) }),
        ),
        el('div', { class: 'feed-grid' }, field('Provider', 'from the settings monitoring runs with', profile), field('Model', 'blank: the provider’s own', model)),
        field('May decide for', 'only these levels are ever sent to it', levels),
        field('Also', 'problems outside those levels are only ever snoozed or kept', options),
        risky ? el('p', { class: 'hint error', text: 'It may now dismiss problems too. Make sure its instructions say exactly when.' }) : null,
        field('Instructions', 'what it is told; how to answer is added after them', prompt),
        field('Skill', 'a team skill it follows for the basics - its text is given with every batch', agentSkill),
        field('Tools it may use', 'as for a scheduled run: ticking is the approval, nobody is asked while it runs; tools that install code or ask a question are never offered', toolsField),
        el('div', { class: 'row-end' }, el('button', { class: 'secondary small', text: 'Use the default instructions', disabled: !g.enabled || g.prompt === data.defaultAgentPrompt, onclick: () => ((g.prompt = data.defaultAgentPrompt ?? ''), modal.refresh()) })),
      )
    }
    modal.refresh = () => {
      const fields = test.result?.fields ?? []
      const suggested = test.result?.suggested
      const format = el(
        'select',
        { 'aria-label': 'The message is', onchange: () => ((draft.messageFormat = format.value), modal.refresh()) },
        el('option', { value: 'auto', text: 'Detected for each alert - HTML when it has tags, else plain text' }),
        el('option', { value: 'html', text: 'HTML - shown as written, styles kept (no scripts)' }),
        el('option', { value: 'text', text: 'Plain text - shown as text, line breaks kept' }),
      )
      format.value = draft.messageFormat ?? 'auto'
      const severity = el('textarea', { rows: '3', placeholder: 'sev1 = red\nP3 = amber', spellcheck: 'false', 'aria-label': 'Severity words' })
      severity.value = pairs(draft.severityMap)
      severity.addEventListener('input', () => (draft.severityMap = parsePairs(severity.value)))
      const sourceSkills = el('textarea', { rows: '3', placeholder: 'payments-api = alert-payments\ndb1 = alert-databases', spellcheck: 'false', 'aria-label': 'Skill per source' })
      sourceSkills.value = pairs(draft.sourceSkills)
      sourceSkills.addEventListener('input', () => (draft.sourceSkills = parsePairs(sourceSkills.value)))
      const skill = el('input', { type: 'text', value: draft.skill ?? '', placeholder: 'A skill name, e.g. alert-ops (optional)', spellcheck: 'false', 'aria-label': 'Skill that explains its alerts' })
      skill.addEventListener('input', () => (draft.skill = skill.value.trim() || null))
      const store = el('select', { 'aria-label': 'OpenSearch connection', onchange: () => (draft.storeId = store.value) }, ...(stores.length ? stores : [{ id: '', label: 'No OpenSearch connection in the monitoring settings' }]).map((s) => el('option', { value: s.id, text: s.label })))
      store.value = draft.storeId
      const every = el(
        'select',
        { 'aria-label': 'Read every', onchange: () => (draft.everySecs = Number(every.value)) },
        ...[
          [15, '15 seconds'],
          [30, '30 seconds'],
          [60, 'minute'],
          [120, '2 minutes'],
          [300, '5 minutes'],
          [900, '15 minutes'],
          [3600, 'hour'],
        ].map(([v, t]) => el('option', { value: String(v), text: `Every ${t}` })),
      )
      every.value = String(draft.everySecs)
      const from = el('select', { 'aria-label': 'Notify from', onchange: () => (draft.notifyFrom = from.value) }, ...['red', 'amber', 'purple', 'blue', 'green'].map((l) => el('option', { value: l, text: `${MON_LABEL[l]} and worse` })))
      from.value = draft.notifyFrom
      const mode = el('select', { 'aria-label': 'Notifications', onchange: () => (draft.mode = mode.value || null) }, el('option', { value: '', text: 'As Settings → Monitoring says for each level' }), ...MON_MODES.map(([id, label, about]) => el('option', { value: id, text: `${label} - ${about.toLowerCase()}` })))
      mode.value = draft.mode ?? ''
      card.replaceChildren(
        el('header', {}, el('h2', { text: existing ? `Alert feed “${existing.title || existing.name}”` : 'Add an alert feed' }), el('p', { class: 'sub', text: 'Alerts another process records in an OpenSearch index - each with its HTML, a severity and a source. Fire Code reads the index on a schedule (read only, through the monitoring executor) and shows new alerts here.' })),
        el(
          'div',
          { class: 'body feed-body' },
          el(
            'div',
            { class: 'feed-grid' },
            field('Name', 'its id - letters, digits, dashes', input('name', 'payments-alerts', { disabled: Boolean(existing), label: 'Name' })),
            field('Title', 'shown on the tile', input('title', 'Payments alerts', { label: 'Title' })),
            field('OpenSearch connection', 'from the settings monitoring runs with', store),
            field('Index', 'wildcards allowed', input('index', 'alerts-*', { label: 'Index' })),
          ),
          field('Only documents matching', 'optional - an OpenSearch query string', input('query', 'env:prod AND NOT team:test', { label: 'Only documents matching' })),
          el(
            'div',
            { class: 'feed-mapping' },
            el(
              'div',
              { class: 'feed-mapping-head' },
              el('b', { text: 'Field mapping' }),
              el('span', { class: 'muted', text: fields.length ? 'Which field of the index holds each part of an alert. Examples are from the newest document.' : 'Read the index to choose from its fields - or type the field names (dotted for nested: alert.severity).' }),
              suggested && Object.keys(suggested).some((k) => suggested[k] !== draft[k])
                ? el('button', { class: 'a-link link', text: 'Use the suggested fields', onclick: () => (Object.assign(draft, suggested), modal.refresh()) })
                : null,
            ),
            el(
              'table',
              { class: 'feed-map' },
              el('thead', {}, el('tr', {}, el('th', { text: 'Alert' }), el('th', { text: 'Index field' }), el('th', { text: 'Example' }))),
              el(
                'tbody',
                {},
                mapRow('timeField', 'Time', 'when it happened', true),
                mapRow('severityField', 'Severity', 'its colour comes from this', true),
                mapRow('htmlField', 'Message', 'the alert itself', true),
                mapRow('sourceField', 'Source', 'to group and filter by', false),
                mapRow('titleField', 'Title', 'else taken from the message', false),
                mapRow('skillField', 'Skill', 'a field naming the skill that explains it', false),
              ),
            ),
            field('The message is', '', format),
          ),
          el(
            'div',
            { class: 'feed-test' },
            el('button', {
              class: 'secondary',
              text: test.pending ? 'Reading…' : fields.length ? 'Read the index again' : 'Read the index',
              disabled: test.pending,
              onclick: () => {
                test.pending = true
                test.error = undefined
                modal.refresh()
                feedOp('feedTest', { feed: draft })
              },
            }),
            test.error ? el('span', { class: 'hint error', text: test.error }) : null,
            test.result
              ? el(
                  'div',
                  { class: 'feed-sample' },
                  el('p', { text: `${test.result.total} document(s) match. The newest, as alerts:` }),
                  ...(test.result.sample ?? []).map((a) =>
                    el('div', { class: `feed-sample-row lv-${levelOf(a.severity)}` }, el('span', { class: `orb small lv-${levelOf(a.severity)}` }), el('b', { text: a.title }), el('span', { class: 'muted', text: ` ${a.severity}${a.source ? ` · ${a.source}` : ' · no source'} · ${a.format === 'text' ? 'plain text' : 'HTML'} · ${new Date(a.at).toLocaleString()}` })),
                  ),
                  test.result.skipped?.length ? el('p', { class: 'hint error', text: `Left out: ${test.result.skipped.join('; ')}` }) : null,
                )
              : null,
          ),
          el(
            'div',
            { class: 'feed-grid' },
            field('Read', '', every),
            field('Open for', 'hours an unhandled alert colours the tile (0: until handled)', input('openHours', '24', { type: 'number', label: 'Open for' })),
            field('Notify', 'least severe that notifies - Information and All clear too, if chosen', from),
            field('First read', 'hours back - shown, not notified', input('firstHours', '24', { type: 'number', label: 'First read' })),
          ),
          field('Notifications', '', mode),
          field('Severity words', 'beside the usual ones (critical, warning, info…): word = red, amber, blue, green or purple', severity),
          field('Skill that explains its alerts', 'the agent reads it to explain an alert - with none, it says no skill is associated', skill),
          field('Skill per source', 'source = skill name; checked before the feed’s skill', sourceSkills),
          codebaseField(),
          identityField(),
          teamActionsField(),
          agentSection(),
        ),
        el(
          'footer',
          {},
          el('span', { class: 'spacer' }),
          el('button', { class: 'secondary', text: 'Cancel', onclick: closeModal }),
          el('button', {
            class: 'primary',
            text: existing ? 'Save' : 'Add the feed',
            onclick: () => {
              modal.saving = true
              feedOp('feedSave', { feed: draft, create: !existing })
            },
          }),
        ),
      )
    }
    modal.refresh()
  })
}

/**
 * Alert feeds and the team (asked for: "a way to share this settings with team", "sharing should be on selection basis,
 * not everything under monitoring"). Each feed is ticked to share it - the settings go to the team's monitoring history
 * in OpenSearch without the connections, which are each person's own - and a colleague's shared feed is ticked to add
 * it here with this computer's connection.
 */
function teamFeedsDialog(adding = []) {
  const pick = { share: new Set((model.monitoring?.feeds ?? []).filter((f) => f.feed?.shared).map((f) => f.name)), add: new Set(adding), storeId: '' }
  showModal('teamFeeds', (scrim, modal) => {
    const card = el('div', { class: 'modal', style: 'width: min(640px, calc(100vw - 48px))' })
    scrim.append(card)
    modal.refresh = () => {
      const data = model.monitoring ?? {}
      const mine = (data.feeds ?? []).filter((f) => f.feed)
      const theirs = (data.teamFeeds ?? []).filter((f) => !f.here)
      const stores = data.teamStores ?? []
      if (!pick.storeId && stores[0]) pick.storeId = stores[0].id
      const box = (set, name) => {
        const node = el('input', { type: 'checkbox', 'aria-label': name })
        node.checked = set.has(name)
        node.addEventListener('change', () => ((node.checked ? set.add(name) : set.delete(name)), modal.refresh()))
        return node
      }
      const store = el('select', { 'aria-label': 'Their alerts are in', onchange: () => (pick.storeId = store.value) }, ...(stores.length ? stores : [{ id: '', label: 'No OpenSearch connection in the monitoring settings' }]).map((s) => el('option', { value: s.id, text: s.label })))
      store.value = pick.storeId
      const changed = mine.some((f) => Boolean(f.feed.shared) !== pick.share.has(f.name))
      card.replaceChildren(
        el('header', {}, el('h2', { text: 'Alert feeds and the team' }), el('p', { class: 'sub', text: 'Share the feeds you choose, so colleagues set them up with a tick. What is shared: the index, the field mapping, severity words, skills and notification choices - never your connections, which each person picks.' })),
        el(
          'div',
          { class: 'body' },
          data.teamReady ? null : el('p', { class: 'hint error', text: `Sharing needs the team’s monitoring history (Settings → Monitoring). ${data.teamProblem ?? ''}` }),
          data.groupsError ? el('p', { class: 'hint error', text: data.groupsError }) : null,
          el('h3', { class: 'group', text: 'Yours' }),
          mine.length
            ? el('div', { class: 'team-feed-list' }, ...mine.map((f) => el('label', { class: 'team-feed' }, box(pick.share, f.name), el('b', { text: f.feed.title || f.name }), el('span', { class: 'muted', text: ` ${f.feed.index}${f.feed.shared ? ' · shared' : ''}` }))))
            : el('p', { class: 'muted', text: 'No alert feeds here yet.' }),
          el('h3', { class: 'group', text: 'Shared by the team' }),
          theirs.length
            ? el(
                'div',
                { class: 'team-feed-list' },
                ...theirs.map((f) => el('label', { class: 'team-feed' }, box(pick.add, f.name), el('b', { text: f.title || f.name }), el('span', { class: 'muted', text: ` ${f.index ?? ''}${f.by ? ` · shared by ${f.by}` : ''}${f.agent ? ' · with a monitoring agent’s instructions' : ''}` }))),
              )
            : el('p', { class: 'muted', text: data.teamReady ? 'Nothing shared by colleagues that is not here already.' : 'Shown once the team’s monitoring history is set up.' }),
          theirs.length ? el('div', { class: 'feed-grid' }, el('label', { class: 'feed-field' }, el('span', { class: 'feed-label' }, el('b', { text: 'Their alerts are in' })), store)) : null,
        ),
        el(
          'footer',
          {},
          el('span', { class: 'spacer' }),
          el('button', { class: 'secondary', text: 'Close', onclick: closeModal }),
          why(el('button', { class: 'secondary', text: `Add ${pick.add.size || ''} from the team`.replace('  ', ' '), disabled: pick.add.size === 0 || !pick.storeId, onclick: () => feedOp('feedsAddTeam', { names: [...pick.add], storeId: pick.storeId }) }), pick.add.size === 0 ? 'Tick the colleagues’ feeds to add.' : !pick.storeId ? 'Choose the OpenSearch connection their alerts are in.' : undefined),
          why(el('button', { class: 'primary', text: 'Share the ticked', disabled: !data.teamReady || !changed, onclick: () => feedOp('feedsShare', { names: [...pick.share] }) }), !data.teamReady ? 'Set up the team’s monitoring history first (Settings → Monitoring).' : !changed ? 'Tick or untick a feed of yours first.' : undefined),
        ),
      )
    }
    modal.refresh()
  })
}

HANDLERS.editFeed = (m) => {
  openDashboard()
  const f = (model.monitoring?.feeds ?? []).find((x) => x.name === m.name)
  if (f) feedDialog(f.feed)
}

const monToggle = (on, change) => el('button', { class: `toggle${on ? ' on' : ''}`, role: 'switch', 'aria-checked': String(on), onclick: () => change(!on) })

/** A list of ticks: `items` are { id, label, note?, disabled? }; `chosen` a Set, changed in place. */
function tickList(title, items, chosen, refresh) {
  if (!items.length) return null
  const all = items.filter((i) => !i.disabled)
  return el(
    'div',
    { class: 'row stacked' },
    el('div', { class: 'inline' }, el('b', { text: title }), el('span', { class: 'spacer' }), el('button', { class: 'secondary small', text: all.every((i) => chosen.has(i.id)) ? 'None' : 'All', onclick: () => (all.every((i) => chosen.has(i.id)) ? all.forEach((i) => chosen.delete(i.id)) : all.forEach((i) => chosen.add(i.id)), refresh()) })),
    ...items.map((i) => {
      const box = el('input', { type: 'checkbox', disabled: !!i.disabled, 'aria-label': `${title}: ${i.label}` })
      box.checked = chosen.has(i.id)
      box.addEventListener('change', () => (box.checked ? chosen.add(i.id) : chosen.delete(i.id), refresh()))
      return el('label', { class: 'agent-tool' }, box, el('span', { text: i.label }), i.note ? el('span', { class: 'muted', text: ` - ${i.note}` }) : null)
    }),
  )
}

/** Monitoring settings → Export: tick what goes in the file. */
function exportMonitoringDialog() {
  const data = model.monitoring ?? {}
  const feeds = (data.feeds ?? []).map((f) => ({ id: f.name, label: f.feed?.title || f.name, note: f.feed?.index }))
  const groups = (data.groups ?? []).filter((g) => !g.shared).map((g) => ({ id: g.id, label: g.name }))
  const monitors = (data.monitors ?? []).map((m) => ({ id: m.name, label: m.title || m.name, note: m.team ? `team · ${m.origin ?? ''}` : 'personal' }))
  const chosen = { settings: true, feeds: new Set(feeds.map((f) => f.id)), groups: new Set(groups.map((g) => g.id)), monitors: new Set() }
  showModal('monitoringExport', (scrim, modal) => {
    const card = el('div', { class: 'modal', style: 'width: min(620px, calc(100vw - 48px))' })
    scrim.append(card)
    modal.refresh = () => {
      const settingsBox = el('input', { type: 'checkbox', 'aria-label': 'Export the monitoring settings' })
      settingsBox.checked = chosen.settings
      settingsBox.addEventListener('change', () => ((chosen.settings = settingsBox.checked), modal.refresh()))
      const count = (chosen.settings ? 1 : 0) + chosen.feeds.size + chosen.groups.size + chosen.monitors.size
      card.replaceChildren(
        el('header', {}, el('h2', { text: 'Export monitoring' }), el('p', { class: 'sub', text: 'Tick what to put in the file. Feeds go without your codebase, the agent’s provider, whether it runs and its tools; monitors go as their skill files and need approving on the other computer.' })),
        el('div', { class: 'body' },
          el('label', { class: 'agent-tool' }, settingsBox, el('b', { text: 'Monitoring settings' }), el('span', { class: 'muted', text: ' - notifications by level, quiet hours, history kept, the team index' })),
          tickList('Alert feeds', feeds, chosen.feeds, modal.refresh),
          tickList('Groups', groups, chosen.groups, modal.refresh),
          tickList('Monitors', monitors, chosen.monitors, modal.refresh),
        ),
        el('footer', {}, el('span', { class: 'spacer' }), el('button', { class: 'secondary', text: 'Cancel', onclick: closeModal }),
          el('button', { class: 'primary', text: 'Export…', disabled: count === 0, onclick: () => (send('exportMonitoring', { settings: chosen.settings, feeds: [...chosen.feeds], groups: [...chosen.groups], monitors: [...chosen.monitors] }), closeModal()) })),
      )
    }
    modal.refresh()
  })
}

/** Monitoring settings → Import, once a file is chosen: tick what to take. */
HANDLERS.monitoringImport = (m) => {
  const feeds = (m.feeds ?? []).map((f) => ({ id: f.name, label: f.title || f.name, note: [f.exists ? 'replaces yours of that name (your codebase and agent choices kept)' : 'new', f.storeHere ? '' : `reads “${f.storeId}”, not here - choose below`].filter(Boolean).join(' · ') }))
  const groups = (m.groups ?? []).map((g) => ({ id: g.id, label: g.name, note: g.exists ? 'replaces yours' : 'new' }))
  const monitors = (m.monitors ?? []).map((x) => ({ id: x.name, label: x.title || x.name, note: !x.valid ? 'its name cannot be a folder name' : x.exists ? 'a monitor of that name is here already' : 'added to your personal skills; runs once you approve it', disabled: !x.valid || x.exists }))
  const chosen = { settings: !!m.settings, feeds: new Set(feeds.map((f) => f.id)), groups: new Set(groups.map((g) => g.id)), monitors: new Set(monitors.filter((x) => !x.disabled).map((x) => x.id)) }
  let storeId = (m.teamStores ?? [])[0]?.id ?? ''
  showModal('monitoringImport', (scrim, modal) => {
    const card = el('div', { class: 'modal', style: 'width: min(620px, calc(100vw - 48px))' })
    scrim.append(card)
    modal.error = undefined
    modal.refresh = () => {
      const needsStore = (m.feeds ?? []).some((f) => chosen.feeds.has(f.name) && !f.storeHere)
      const store = el('select', { 'aria-label': 'Connection the alerts are in' }, ...(m.teamStores ?? []).map((t) => el('option', { value: t.id, text: t.label })))
      store.value = storeId
      store.addEventListener('change', () => (storeId = store.value))
      const settingsBox = m.settings ? el('input', { type: 'checkbox', 'aria-label': 'Import the monitoring settings' }) : null
      if (settingsBox) {
        settingsBox.checked = chosen.settings
        settingsBox.addEventListener('change', () => ((chosen.settings = settingsBox.checked), modal.refresh()))
      }
      const count = (chosen.settings ? 1 : 0) + chosen.feeds.size + chosen.groups.size + chosen.monitors.size
      card.replaceChildren(
        el('header', {}, el('h2', { text: 'Import monitoring' }), el('p', { class: 'sub', text: 'Nothing has changed yet. Tick what to take.' })),
        el('div', { class: 'body' },
          settingsBox ? el('label', { class: 'agent-tool' }, settingsBox, el('b', { text: 'Monitoring settings' }), el('span', { class: 'muted', text: ' - replace yours for notifications, quiet hours, history and the team index' })) : null,
          tickList('Alert feeds', feeds, chosen.feeds, modal.refresh),
          needsStore ? el('div', { class: 'inline' }, el('span', { class: 'hint', text: 'Their alerts are in:' }), (m.teamStores ?? []).length ? store : el('span', { class: 'hint error', text: 'No OpenSearch connection in the settings monitoring runs with.' })) : null,
          tickList('Groups', groups, chosen.groups, modal.refresh),
          tickList('Monitors', monitors, chosen.monitors, modal.refresh),
          modal.error ? el('p', { class: 'hint error', text: modal.error }) : null,
        ),
        el('footer', {}, el('span', { class: 'spacer' }), el('button', { class: 'secondary', text: 'Cancel', onclick: closeModal }),
          el('button', { class: 'primary', text: 'Import', disabled: count === 0 || (needsStore && !storeId), onclick: () => send('importMonitoring', { settings: chosen.settings, feeds: [...chosen.feeds], groups: [...chosen.groups], monitors: [...chosen.monitors], storeId: storeId || null }) })),
      )
    }
    modal.refresh()
  })
}
HANDLERS.monitoringImported = (m) => {
  if (m.ok) {
    if (openModal?.kind === 'monitoringImport') closeModal()
    notice(m.text)
  } else if (openModal?.kind === 'monitoringImport') {
    openModal.error = m.text
    openModal.refresh()
  } else notice(m.text, 'error')
}

HANDLERS.monitors = (m) => {
  model.monitoring = m
  renderMonitorButton()
  if (dash.open) renderDashboard()
  if (openModal?.kind === 'monitorSettings' || openModal?.kind === 'settings' || openModal?.kind === 'teamFeeds') openModal.refresh()
}
/** The dashboard's refresh: Rust reads the folders, the host syncs the bucket and repository, and Rust reads again. */
function refreshMonitors() {
  dash.refreshing = true
  renderDashboard()
  monitorOp('refresh')
  // An answer that never comes must not leave the button spinning.
  setTimeout(() => {
    if (!dash.refreshing) return
    dash.refreshing = false
    renderDashboard()
  }, 200_000)
}

HANDLERS.monitorReply = (m) => {
  // feedTest answers twice: at once (pending), then with what the index said.
  if (m.op === 'feedTest' && openModal?.kind === 'feed') return m.data?.pending ? undefined : openModal.onTest(m)
  if (m.op === 'feedAgentTools' && openModal?.kind === 'feed') return m.data?.pending ? undefined : openModal.onAgentTools?.(m)
  // A feed saved from its dialog closes it; refused, the dialog stays and the reason is shown.
  if (m.op === 'feedSave' && openModal?.kind === 'feed' && openModal.saving) {
    openModal.saving = false
    if (m.ok) {
      closeModal()
      notice('Saved. Fire Code reads the index now.')
      return
    }
  }
  if ((m.op === 'feedsShare' || m.op === 'feedsAddTeam') && m.ok) {
    if (m.op === 'feedsShare') notice(`${m.data?.shared ?? 0} feed(s) shared with the team${m.data?.takenBack ? `, ${m.data.takenBack} taken back` : ''}.`)
    else notice(`${m.data?.added?.length ?? 0} feed(s) added${m.data?.skipped?.length ? ` (${m.data.skipped.join(', ')} already here)` : ''}.`)
    closeModal()
    return
  }
  if (m.data?.refreshed || (m.op === 'refresh' && !m.ok)) {
    dash.refreshing = false
    renderDashboard()
  }
  if (!m.ok) notice(m.error, 'error')
  // A team copy is changed or deleted by the host: said when it starts and when it is done.
  else if (typeof m.data?.message === 'string' && m.data.message.length > 0) notice(m.data.message)
}
HANDLERS.showMonitoring = () => openDashboard()
/*
 * "Start a chat" from an alert: Rust opened the chat; its page may still be loading, so the text waits with
 * the other requests for a page (deliverPendingAsk) and the dashboard steps aside to show the chat.
 */
HANDLERS.prefillChat = (m) => {
  if (dash.open) closeDashboard()
  // An existing chat (the acceptance tests window's "Ask the agent") is brought on screen first.
  if (m.select && m.id !== model.active) select(m.id)
  pendingAsks[m.id] = { ask: 'prefill', text: m.text }
  deliverPendingAsk(m.id)
  notice(m.notice ?? 'The chat is open with what is known about the alert - press Enter to send it.')
}

/**
 * "Older than": a choice of 7, 30 or 90 days, or a number typed - for one monitor's history (`m`) or, without one,
 * every monitor's (Clean up). Asked for: "delete history older than a month or N days".
 */
function olderThanPicker(initial) {
  const state = { mode: initial === undefined ? 'all' : 'older', days: initial ?? 30 }
  const custom = el('input', { type: 'number', min: '1', max: '3650', value: String(state.days), 'aria-label': 'Days', class: 'days-box' })
  const node = el('div', { class: 'older-picker' })
  const draw = () => {
    node.replaceChildren(
      el(
        'div',
        { class: 'segmented small' },
        ...(initial === undefined ? [el('button', { class: state.mode === 'all' ? 'on' : '', text: 'Everything', onclick: () => ((state.mode = 'all'), draw()) })] : []),
        ...[7, 30, 90].map((d) => el('button', { class: state.mode === 'older' && state.days === d ? 'on' : '', text: `Older than ${d} days`, onclick: () => ((state.mode = 'older'), (state.days = d), (custom.value = String(d)), draw()) })),
      ),
      el('label', { class: `older-custom${state.mode === 'older' && ![7, 30, 90].includes(state.days) ? ' on' : ''}` }, 'or older than ', custom, ' days'),
    )
  }
  custom.addEventListener('input', () => {
    state.mode = 'older'
    state.days = Number(custom.value)
    draw()
    custom.focus()
  })
  draw()
  return {
    node,
    /** Days, or undefined for everything; a problem in words when the number is not one. */
    read: () => (state.mode === 'all' ? { days: undefined } : Number.isInteger(state.days) && state.days >= 1 && state.days <= 3650 ? { days: state.days } : { problem: 'Older than how many days? A whole number, 1 or more.' }),
  }
}

function confirmDeleteHistory(m) {
  showModal('monitorDelete', (scrim) => {
    const picker = olderThanPicker(undefined)
    const problem = el('p', { class: 'form-error', hidden: true })
    const go = () => {
      const chosen = picker.read()
      if (chosen.problem) {
        problem.textContent = chosen.problem
        problem.hidden = false
        return
      }
      monitorOp('deleteHistory', { name: m.name, ...(chosen.days !== undefined ? { olderThanDays: chosen.days } : {}) })
      closeModal()
      notice(chosen.days !== undefined ? `Deleting checks of \u201c${m.title}\u201d older than ${chosen.days} days.` : `Deleting the history of \u201c${m.title}\u201d.`)
    }
    scrim.append(
      el(
        'div',
        { class: 'modal', style: 'width: min(560px, calc(100vw - 48px))' },
        el('header', {}, el('h2', { text: `Delete the history of \u201c${m.title}\u201d` })),
        el(
          'div',
          { class: 'body' },
          picker.node,
          el('p', { class: 'muted', text: m.team ? 'Its checks on this computer, and your own checks in the team\u2019s index (with the grids they kept). Colleagues\u2019 checks are theirs and stay.' : 'Its checks on this computer, with the grids they kept. The monitor itself stays.' }),
          problem,
        ),
        el('footer', {}, el('span', { class: 'spacer' }), el('button', { class: 'secondary', text: 'Cancel', onclick: closeModal }), el('button', { class: 'primary danger', text: 'Delete', onclick: go })),
      ),
    )
  })
}

/** "Clean up now" with a choice: the retention, or older than N days - every monitor, here and your own team records. */
function confirmCleanup(retention) {
  showModal('monitorCleanup', (scrim) => {
    const picker = olderThanPicker(retention)
    const problem = el('p', { class: 'form-error', hidden: true })
    const go = () => {
      const chosen = picker.read()
      if (chosen.problem || chosen.days === undefined) {
        problem.textContent = chosen.problem ?? 'Choose how old.'
        problem.hidden = false
        return
      }
      monitorOp('cleanup', { olderThanDays: chosen.days })
      closeModal()
    }
    scrim.append(
      el(
        'div',
        { class: 'modal', style: 'width: min(560px, calc(100vw - 48px))' },
        el('header', {}, el('h2', { text: 'Clean up every monitor\u2019s history' })),
        el('div', { class: 'body' }, picker.node, el('p', { class: 'muted', text: 'On this computer, and your own checks in the team\u2019s index. Colleagues\u2019 checks are theirs and stay.' }), problem),
        el('footer', {}, el('span', { class: 'spacer' }), el('button', { class: 'secondary', text: 'Cancel', onclick: closeModal }), el('button', { class: 'primary danger', text: 'Clean up', onclick: go })),
      ),
    )
  })
}

/** Deleting a monitor for good: its file, results and history (pausing is the way to stop it for a while). */
function confirmDeleteMonitor(m) {
  showModal('monitorDelete', (scrim) => {
    scrim.append(
      el(
        'div',
        { class: 'modal', style: 'width: min(520px, calc(100vw - 48px))' },
        el('header', {}, el('h2', { text: `Delete “${m.title}” for good?` })),
        el(
          'div',
          { class: 'body' },
          el('p', { text: 'This removes:' }),
          el(
            'ul',
            {},
            m.teamCopy
              ? el('li', { text: `the monitor from ${m.teamCopy}, for everyone - colleagues lose it at their next sync` })
              : el('li', {}, 'its skill file ', el('code', { text: m.file })),
            el('li', { text: 'its results and history on this computer' }),
            m.team ? el('li', { text: 'your own checks in the team’s index - colleagues’ checks are theirs and stay' }) : null,
          ),
          m.team && !m.teamCopy ? el('p', { class: 'muted', text: 'If the file is shared through a codebase in git, colleagues keep it until the deletion is committed.' }) : null,
          el('p', { class: 'muted', text: 'To stop it for a while instead, pause it.' }),
        ),
        el(
          'footer',
          {},
          el('span', { class: 'spacer' }),
          el('button', { class: 'secondary', text: 'Cancel', onclick: closeModal }),
          el('button', { class: 'primary danger', text: 'Delete for good', onclick: () => (monitorOp('delete', { name: m.name }), closeModal()) }),
        ),
      ),
    )
  })
}

// Relative times on the tiles stay true while the dashboard is open.
setInterval(() => dash.open && !$('.menu') && renderDashboard(), 30_000)

// ─── Notices ─────────────────────────────────────────────────────────────────

// ─── Agentic workspace ─────────────────────────────────────────────────────────────
//
// A codebase whose agent takes its work from Jira (`agentic.rs`, core's `agentic/workspace.ts`). The first chat is
// the master chat: it assesses each new issue and asks you, on a form, before anything starts. Here: the settings
// (right-click a codebase → Agentic workspace…), the master tab, the pill in the tab bar and the board it opens.

const agenticOp = (id, op, args = {}) => send('agentic', { id, op, args })
const AG_KINDS = [
  ['new', 'New', 'New Feature, Feature, Story, Epic'],
  ['enhancement', 'Enhancement', 'Improvement, Enhancement, Change, Task'],
  ['bug', 'Bug fix', 'Bug, Defect, Incident'],
  ['support', 'Support', 'Support, Question, Service Request'],
]
const AG_KIND_LABEL = { new: 'New', enhancement: 'Enhancement', bug: 'Bug fix', support: 'Support', unknown: 'Not classified' }
/** Each phase's words on the board, and its tone. */
const AG_PHASES = {
  new: ['Queued', 'queued'],
  assessing: ['Assessing', 'busy'],
  asking: ['Waiting for you', 'you'],
  undecided: ['No decision', 'muted'],
  later: ['Not now', 'muted'],
  working: ['Working', 'busy'],
  needsInfo: ['Needs information', 'others'],
  review: ['In review', 'others'],
  blocked: ['Blocked', 'bad'],
  done: ['Done', 'ok'],
  cannot: ['Cannot do here', 'muted'],
  declined: ['Declined', 'muted'],
  waiting: ['Waiting for a merge', 'queued'],
  taken: ['Taken elsewhere', 'muted'],
}
const AG_GROUPS = [
  ['Waiting for you', ['asking'], true],
  ['In progress', ['assessing', 'working'], true],
  ['Queued', ['new'], true],
  ['Waiting on others', ['needsInfo', 'review', 'blocked', 'waiting'], true],
  ['Closed', ['done', 'cannot', 'declined', 'later', 'undecided', 'taken'], false],
]
const AG_WHO = [
  ['me', 'Assigned to me'],
  ['unassigned', 'Unassigned'],
  ['meOrUnassigned', 'Mine or unassigned'],
  ['anyone', 'Anyone'],
]
model.agentic = {}
/** A settings draft per codebase, kept while you go and draw a strategy or write a skill, until it is saved. */
const agenticDrafts = {}
/** The codebase whose settings come back when the Strategy window closes. */
let agenticReturn
const agBoard = { open: false, project: undefined, node: undefined, showClosed: false }

const boardOf = (projectId) => model.agentic?.[projectId]
const agenticOn = (projectId) => boardOf(projectId)?.config?.enabled === true
/** An extra master chat: opened when a new issue came while the master chat was busy (agentic.rs `Board::helpers`). */
const agenticHelper = (projectId, key) => agenticOn(projectId) && (boardOf(projectId)?.helpers ?? []).includes(key)
const itemChat = (key) => {
  const board = boardOf(projectOf(key))
  return board?.config?.enabled ? (board.items ?? []).find((i) => i.chat === key && key.includes('~')) : undefined
}

function agAgo(ms) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000))
  return s < 10 ? 'just now' : s < 60 ? `${s} s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`
}
function agIn(ms) {
  const s = Math.max(0, Math.round((ms - Date.now()) / 1000))
  return s <= 0 ? 'now' : s < 60 ? `in ${s} s` : `in ${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`
}
const agEvery = (s) => (s < 60 ? `${s} s` : s % 60 === 0 ? `${s / 60} min` : `${Math.round(s / 60)} min`)

/** The JQL the workspace runs, shown as you choose - core's `buildJql`, the same rules. */
function agJql(cfg) {
  const q = (v) => `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
  const parts = [`project = ${q(cfg.jiraProject || '…')}`]
  const statuses = (cfg.statuses ?? []).filter((s) => s.trim())
  if (statuses.length > 0) parts.push(`status in (${statuses.map(q).join(', ')})`)
  if (cfg.who === 'me') parts.push('assignee = currentUser()')
  else if (cfg.who === 'unassigned') parts.push('assignee is EMPTY')
  else if (cfg.who === 'meOrUnassigned') parts.push('(assignee = currentUser() OR assignee is EMPTY)')
  if ((cfg.extraJql ?? '').trim()) parts.push(`(${cfg.extraJql.trim()})`)
  return `${parts.join(' AND ')} ORDER BY priority DESC, created ASC`
}

function agCounts(board) {
  const items = board?.items ?? []
  const count = (...phases) => items.filter((i) => phases.includes(i.phase)).length
  // A pair of chats that could not agree on shared files waits for you too.
  const stuck = (board?.talks ?? []).filter((t) => t.status === 'stuck').length
  return { you: count('asking') + stuck, busy: count('assessing', 'working'), queued: count('new'), others: count('needsInfo', 'review', 'blocked', 'waiting') }
}

HANDLERS.agentic = (m) => {
  model.agentic = m.boards ?? {}
  renderTabs()
  // Not while a codebase is being renamed or dragged: the board changes every few seconds.
  if (!busyEditing()) renderList()
  if (agBoard.open) renderAgenticBoard()
}
HANDLERS.agenticCheck = (m) => openModal?.kind === 'agentic' && openModal.projectId === m.id && openModal.onCheck?.(m)
HANDLERS.agenticSetup = (m) => openModal?.kind === 'agentic' && openModal.projectId === m.id && openModal.onSetup?.(m)
HANDLERS.agenticVerify = (m) => openModal?.kind === 'agentic' && openModal.projectId === m.id && openModal.onVerify?.(m)
HANDLERS.agenticBranches = (m) => openModal?.kind === 'agentic' && openModal.projectId === m.id && openModal.onBranches?.(m)
HANDLERS.agenticShared = (m) => openModal?.kind === 'agentic' && openModal.projectId === m.id && openModal.onShared?.(m)
HANDLERS.agenticReport = (m) => openModal?.kind === 'agenticReport' && openModal.projectId === m.id && openModal.onReport?.(m)
HANDLERS.agenticSkills = (m) => openModal?.kind === 'agentic' && openModal.projectId === m.id && openModal.onSkills?.(m)
HANDLERS.agenticSkill = (m) => {
  if (openModal?.kind === 'agentic' && openModal.projectId === m.id) openModal.onSkillCreated?.(m)
}
HANDLERS.agenticSaved = (m) => {
  if (openModal?.kind === 'agentic' && openModal.projectId === m.id) openModal.onSaved?.(m)
}

/** The pill at the right of the tab bar: what the workspace is doing, and the way to its board. */
/**
 * The chat's acceptance tests at a glance (asked for: "which features are broken after a change"). Shown once the
 * chat has feature files; a click opens its window. Fire Code looks when a chat is first shown, then the window keeps it current.
 */
const acceptanceAsked = new Map()
function askAcceptance(key) {
  if (key === undefined) return
  const last = acceptanceAsked.get(key) ?? 0
  if (Date.now() - last < 60_000) return
  acceptanceAsked.set(key, Date.now())
  send('acceptanceSummary', { id: key })
}
function acceptancePill(key) {
  const s = key === undefined ? undefined : model.acceptance?.[key]
  if (!s) return null
  const t = s.totals ?? {}
  const running = s.running
  if (!running && !(s.features > 0)) return null
  const failing = (t.failed ?? 0) + (t.error ?? 0)
  const toRun = (t.stale ?? 0) + (t.notRun ?? 0)
  const passing = t.passed ?? 0
  const kind = running ? 'running' : failing > 0 ? 'failing' : toRun > 0 ? 'stale' : 'passing'
  const text = running
    ? `Testing ${Math.min(running.done + 1, running.total)}/${running.total}`
    : failing > 0
      ? `${failing} failing`
      : toRun > 0
        ? `${toRun} to run`
        : `${passing} passing`
  return el(
    'button',
    {
      class: `acc-pill ${kind}`,
      title: `Acceptance tests in this chat: ${passing} passing, ${failing} failing, ${toRun} needing a run.
Click to see features, scenarios and steps.`,
      onclick: () => send('acceptance', { id: key }),
    },
    el('span', { class: 'acc-dot' }),
    el('span', { html: svg(ICONS.flask) }),
    el('span', { text }),
  )
}

function agenticPill(p) {
  const board = boardOf(p.id)
  if (!board?.config) return null
  const on = board.config.enabled === true
  const c = agCounts(board)
  const bits = []
  if (c.you > 0) bits.push(el('span', { class: 'ag-count you', text: `${c.you} waiting for you` }))
  if (c.busy > 0) bits.push(el('span', { class: 'ag-count', text: `${c.busy} working` }))
  if (c.queued > 0) bits.push(el('span', { class: 'ag-count', text: `${c.queued} queued` }))
  return el(
    'button',
    {
      class: `agentic-pill${on ? '' : ' off'}${c.you > 0 ? ' attention' : ''}${board.lastError || (on && board.masterDown) ? ' failing' : ''}`,
      title: on
        ? `Agentic workspace: watching Jira ${board.config.jiraProject} every ${agEvery(board.config.pollSeconds)}.${board.lastError ? `\nLast check failed: ${board.lastError}` : ''}\nClick for the board.`
        : 'Agentic workspace is paused. Click for the board.',
      onclick: () => (agBoard.open && agBoard.project === p.id ? closeAgenticBoard() : openAgenticBoard(p.id)),
    },
    el('span', { class: `ag-pulse${on && !board.lastError ? ' live' : ''}` }),
    el('span', { class: 'ag-pill-key', text: board.config.jiraProject }),
    ...(on ? (bits.length > 0 ? bits : [el('span', { class: 'ag-count muted', text: 'watching' })]) : [el('span', { class: 'ag-count muted', text: 'paused' })]),
  )
}

// ─── The board ─────────────────────────────────────────────────────────────────────

function openAgenticBoard(projectId) {
  agBoard.open = true
  agBoard.project = projectId
  if (agBoard.node === undefined) {
    agBoard.node = el('aside', { class: 'ag-board', 'aria-label': 'Agentic workspace board' })
    $('#main').append(agBoard.node)
  }
  agBoard.node.hidden = false
  renderAgenticBoard()
}
function closeAgenticBoard() {
  agBoard.open = false
  if (agBoard.node) agBoard.node.hidden = true
}

function agCard(p, item) {
  const [phaseBase, tone] = AG_PHASES[item.phase] ?? [item.phase, 'muted']
  const phaseWord = item.phase === 'waiting' && item.waitsFor ? `Waiting for ${item.waitsFor}` : phaseBase
  const pr = item.pr
  const prChip = pr
    ? el(
        'button',
        {
          class: `ag-link ag-pr${pr.state === 'OPEN' && pr.conflicted ? ' conflict' : ''}`,
          title: pr.url ? `Open pull request #${pr.id}` : '',
          onclick: () => pr.url && send('openExternal', { url: pr.url }),
        },
        `PR #${pr.id} · ${pr.state === 'OPEN' ? (pr.conflicted ? `conflicts with ${pr.to || 'the base'}` : 'open') : pr.state.toLowerCase()} ↗`,
      )
    : null
  const talks = (boardOf(p.id)?.talks ?? []).filter((t) => (t.a === item.key || t.b === item.key) && ['working', 'review', 'blocked', 'needsInfo'].includes(item.phase))
  const talkLine =
    talks.length > 0
      ? el(
          'div',
          { class: 'ag-facts' },
          ...talks.map((t) => {
            const other = t.a === item.key ? t.b : t.a
            const word = t.status === 'agreed' ? 'agreed' : t.status === 'proposed' ? 'proposed' : t.status === 'stuck' ? 'needs you' : 'talking'
            return el('span', { class: t.status === 'stuck' ? 'form-error-soft' : 'muted', title: (t.files ?? []).join(', '), text: `Shares ${t.files?.length ?? 0} file(s) with ${other} · ${word}` })
          }),
        )
      : null
  const action = (label, run, extra = {}) => el('button', { class: `ag-act${extra.primary ? ' primary-lite' : ''}`, text: label, title: extra.title ?? '', onclick: (e) => (e.stopPropagation(), run()) })
  const itemOp = (act) => agenticOp(p.id, 'item', { key: item.key, action: act })
  const actions = []
  if (item.chat && (item.chat === p.id || p.chats?.some((c) => `${p.id}~${c.id}` === item.chat))) {
    actions.push(
      action(item.phase === 'asking' ? 'Decide now' : 'Open chat', () => {
        closeAgenticBoard()
        select(item.chat)
      }, { primary: item.phase === 'asking', title: item.chat === p.id ? 'In the master chat' : agenticHelper(p.id, item.chat) ? 'In another master chat - the master chat was busy' : 'Its own chat, on its branch' }),
    )
  }
  if (['new', 'undecided', 'later', 'cannot', 'declined', 'needsInfo', 'blocked'].includes(item.phase)) {
    actions.push(action(item.phase === 'new' ? 'Assess next' : 'Assess again', () => itemOp('assess'), { title: 'The master chat assesses it next and asks you before anything starts.' }))
  }
  if (['new', 'undecided', 'later'].includes(item.phase)) actions.push(action('Skip', () => itemOp('skip'), { title: 'Not assessed unless you queue it again.' }))
  if (item.pr?.state === 'OPEN' && item.pr.conflicted) {
    actions.unshift(action('Ask its chat to resolve', () => itemOp('resolve'), { primary: true, title: `Its chat merges ${item.pr.to || 'the base branch'} in, resolves the conflict, runs the tests and pushes - asking you as it goes.` }))
  }
  if (item.phase === 'waiting') actions.push(action('Start now', () => itemOp('release'), { title: `Assess it now instead of waiting for ${item.waitsFor ?? 'the other issue'} to be merged.` }))
  if (['working', 'review', 'needsInfo', 'blocked'].includes(item.phase)) actions.push(action('Mark done', () => itemOp('done')))
  if (['done', 'cannot', 'declined'].includes(item.phase)) actions.push(action('Remove', () => itemOp('forget'), { title: 'Off the board. It comes back only if Jira shows it as ready again.' }))
  return el(
    'div',
    { class: `ag-card tone-${tone}` },
    el(
      'div',
      { class: 'ag-card-top' },
      el('button', { class: 'ag-key', text: item.key, title: `Open ${item.key} in Jira`, onclick: () => item.url && send('openExternal', { url: item.url }) }),
      el('span', { class: `ag-kind k-${item.kind}`, text: AG_KIND_LABEL[item.kind] ?? item.kind }),
      el('span', { class: 'spacer' }),
      el('span', { class: `ag-phase tone-${tone}` }, tone === 'busy' ? el('span', { class: 'ag-spin' }) : null, phaseWord),
    ),
    el('div', { class: 'ag-summary', text: item.summary || '(no summary)' }),
    el(
      'div',
      { class: 'ag-facts' },
      el('span', { text: `${item.type}${item.status ? ` · ${item.status}` : ''}` }),
      item.branch ? el('span', { class: 'ag-branch', text: item.branch, title: `Branch ${item.branch}` }) : null,
      item.strategy ? el('span', { class: 'ag-strategy', text: `Strategy: ${item.strategy}` }) : null,
      el('span', { class: 'muted', text: agAgo(item.updatedAt || item.foundAt) }),
    ),
    item.note ? el('div', { class: 'ag-note', text: item.note }) : null,
    talkLine,
    prChip ?? (item.link ? el('button', { class: 'ag-link', text: 'Pull request ↗', onclick: () => send('openExternal', { url: item.link }) }) : null),
    actions.length > 0 ? el('div', { class: 'ag-actions' }, ...actions) : null,
  )
}

/** The files two issues' branches both change, and what their chats settled - or the decision they need from you. */
function agTalks(p, board) {
  const live = new Set((board.items ?? []).filter((i) => ['working', 'review', 'blocked', 'needsInfo'].includes(i.phase)).map((i) => i.key))
  const talks = (board.talks ?? []).filter((t) => live.has(t.a) && live.has(t.b) && (t.status !== 'open' || (t.messages ?? []).length > 0 || (t.noticed ?? []).length > 0))
  if (talks.length === 0) return null
  talks.sort((x, y) => (x.status === 'stuck' ? 0 : 1) - (y.status === 'stuck' ? 0 : 1) || (y.updatedAt ?? 0) - (x.updatedAt ?? 0))
  const card = (t) => {
    const decide = el('input', { type: 'text', placeholder: 'Or say how they share the files…', spellcheck: 'false' })
    const decideWith = (args) => agenticOp(p.id, 'talk', { a: t.a, b: t.b, ...args })
    const word = { open: 'Talking', proposed: `${t.proposedBy ?? 'One'} proposed - waiting for the other`, agreed: t.decidedBy === 'you' ? 'Decided by you' : `Agreed (${t.decidedBy ?? ''} accepted)`, stuck: 'Could not agree - decide' }[t.status] ?? t.status
    return el(
      'div',
      { class: `ag-talk ${t.status}` },
      el('div', { class: 'ag-talk-head' }, el('b', { text: `${t.a} ↔ ${t.b}` }), el('span', { class: t.status === 'stuck' ? 'form-error-soft' : 'muted', text: word })),
      el('div', { class: 'ag-talk-files', text: (t.files ?? []).join(', ') }),
      t.terms ? el('div', { class: 'ag-talk-terms', text: t.terms }) : null,
      (t.messages ?? []).length > 0
        ? el(
            'details',
            { open: t.status === 'stuck' ? '' : undefined },
            el('summary', { class: 'muted', text: `${t.messages.length} message(s)` }),
            el('div', { class: 'ag-talk-log' }, ...t.messages.map((m) => el('div', { class: 'ag-talk-msg' }, el('b', { text: `${m.from} ${m.kind === 'propose' ? 'proposed' : m.kind === 'accept' ? 'accepted' : m.kind === 'decided' ? 'decided' : 'wrote'}: ` }), m.text))),
          )
        : null,
      t.status !== 'agreed'
        ? el(
            'div',
            { class: 'ag-talk-decide' },
            el('button', { class: 'ag-act', text: `${t.a} first`, title: `${t.a} changes these files as it planned and is merged first; ${t.b} builds on it.`, onclick: () => decideWith({ first: t.a }) }),
            el('button', { class: 'ag-act', text: `${t.b} first`, title: `${t.b} changes these files as it planned and is merged first; ${t.a} builds on it.`, onclick: () => decideWith({ first: t.b }) }),
            decide,
            el('button', { class: 'ag-act', text: 'Decide', onclick: () => decide.value.trim() && decideWith({ terms: decide.value.trim() }) }),
          )
        : null,
    )
  }
  return el('section', { class: 'ag-group' }, el('div', { class: 'ag-group-head' }, el('span', { text: 'Shared files' }), el('span', { class: 'ag-group-count', text: String(talks.length) })), el('div', { class: 'ag-talks' }, ...talks.map(card)))
}

function renderAgenticBoard() {
  const node = agBoard.node
  const p = model.projects.find((x) => x.id === agBoard.project)
  const board = p === undefined ? undefined : boardOf(p.id)
  if (node === undefined || p === undefined) return closeAgenticBoard()
  // Just enabled: the board arrives with Fire Code's next message. Until then it says so, and can still be closed.
  if (!board?.config) {
    return node.replaceChildren(
      el(
        'header',
        { class: 'ag-head' },
        el('div', { class: 'ag-title' }, el('span', { class: 'ag-bolt', html: svg(ICONS.bolt) }), el('div', {}, el('h2', { text: 'Agentic workspace' }), el('p', { class: 'sub', text: p.name }))),
        el('button', { class: 'icon-btn', title: 'Close (Esc)', 'aria-label': 'Close', html: svg(ICONS.close), onclick: closeAgenticBoard }),
      ),
      el('div', { class: 'ag-status' }, el('span', { class: 'ag-spin' }), el('span', { text: ' Loading the board…' })),
    )
  }
  const cfg = board.config
  const on = cfg.enabled === true
  const items = board.items ?? []
  const groups = AG_GROUPS.map(([title, phases, open]) => [title, items.filter((i) => phases.includes(i.phase)), open])
  const status = !on
    ? el('div', { class: 'ag-status paused' }, el('b', { text: 'Paused' }), el('span', { text: ' - Jira is not being read.' }))
    : board.masterDown
      ? el(
          'div',
          { class: 'ag-status failing' },
          el('b', { text: 'The master chat’s agent stopped, ' }),
          el('span', { text: 'so Jira is not being read. ' }),
          el('button', { class: 'ag-act', text: 'Restart it', onclick: () => send('restart', { id: p.id }) }),
        )
      : board.lastError
      ? el('div', { class: 'ag-status failing' }, el('b', { text: 'The last check failed. ' }), el('span', { text: board.lastError }))
      : el(
          'div',
          { class: 'ag-status' },
          el('span', { class: 'ag-pulse live' }),
          el('span', {
            title: board.jql ?? '',
            text: `Watching ${cfg.jiraProject} every ${agEvery(cfg.pollSeconds)}: ${(AG_WHO.find(([v]) => v === cfg.who)?.[1] ?? cfg.who).toLowerCase()}, in ${(cfg.statuses ?? []).join(', ') || 'any status'}`,
          }),
          el('span', { class: 'muted ag-when', 'data-last': String(board.lastPoll ?? 0), 'data-next': String(board.nextPoll ?? 0), text: '' }),
        )
  // Said here, where the issue is missed, rather than only under the settings' checks (reported twice: assigned issues
  // were picked up and unassigned ones were not - the status they wait in was not a watched one).
  const missing = on && !board.lastError ? board.unassigned : undefined
  const unassignedLine = !missing?.text
    ? null
    : el(
        'div',
        { class: 'ag-master behind ag-unassigned' },
        el('span', { class: 'ag-master-dot' }),
        el('span', { text: missing.text }),
        ...(missing.statuses ?? []).map((status) =>
          el('button', {
            class: 'ag-act',
            text: `Watch "${status}" too`,
            title: 'Opens the settings with this status added; check it and save it there',
            onclick: () => openAgenticSettings(p, { ...cfg, statuses: [...(cfg.statuses ?? []), status] }),
          }),
        ),
      )
  // The codebase folder against the remote, kept current by Fire Code (asked for: "make sure master is up to date").
  const m = board.master
  const masterLine =
    !on || m === undefined || m === null
      ? null
      : el(
          'div',
          { class: `ag-master${m.note && (m.behind > 0 || !m.fetched) ? ' behind' : ''}` },
          el('span', { class: 'ag-master-dot' }),
          m.updated > 0
            ? el('span', { text: `Master brought up to date: ${m.updated} new commit${m.updated === 1 ? '' : 's'} from origin/${m.base}, now at ${m.commit}.` })
            : m.behind > 0
              ? el('span', { text: `Master is ${m.behind} commit${m.behind === 1 ? '' : 's'} behind origin/${m.base}. ${m.note ?? ''}` })
              : el('span', { text: m.fetched ? `Master is up to date with origin/${m.base} (${m.commit}).` : (m.note ?? '') }),
          el('span', { class: 'muted', text: ` Checked ${agAgo(m.at)}.` }),
        )
  node.replaceChildren(
    el(
      'header',
      { class: 'ag-head' },
      el('div', { class: 'ag-title' }, el('span', { class: 'ag-bolt', html: svg(ICONS.bolt) }), el('div', {}, el('h2', { text: 'Agentic workspace' }), el('p', { class: 'sub', text: `${p.name} · Jira ${cfg.jiraProject} · ${cfg.repo?.project ?? ''}/${cfg.repo?.repo ?? ''}` }))),
      el('button', { class: 'icon-btn', title: 'Close (Esc)', 'aria-label': 'Close', html: svg(ICONS.close), onclick: closeAgenticBoard }),
    ),
    status,
    unassignedLine,
    masterLine,
    el(
      'div',
      { class: 'ag-toolbar' },
      on ? el('button', { class: 'secondary', text: 'Check Jira now', onclick: () => agenticOp(p.id, 'pollNow') }) : null,
      el('button', { class: 'secondary', text: on ? 'Pause' : 'Resume', onclick: () => agenticOp(p.id, on ? 'disable' : 'enable') }),
      el('span', { class: 'spacer' }),
      el('button', { class: 'secondary', text: 'Report…', title: 'A table of the issues completed in a date range', onclick: () => openAgenticReport(p) }),
      el('button', { class: 'secondary', text: 'Settings…', onclick: () => openAgenticSettings(p) }),
    ),
    items.length === 0
      ? el(
          'div',
          { class: 'ag-empty' },
          el('span', { class: 'ag-bolt big', html: svg(ICONS.bolt) }),
          el('b', { text: on ? 'Nothing waiting in Jira' : 'Nothing on the board yet' }),
          el('p', { text: `Issues in ${cfg.jiraProject} with status ${(cfg.statuses ?? []).map((s) => `"${s}"`).join(' or ')} appear here. The master chat assesses each one and asks you before any work starts.` }),
          el('code', { class: 'ag-jql', text: board.jql ?? agJql(cfg) }),
        )
      : el(
          'div',
          { class: 'ag-groups' },
          agTalks(p, board),
          ...groups
            .filter(([, list]) => list.length > 0)
            .map(([title, list, open]) => {
              const shown = open || agBoard.showClosed
              return el(
                'section',
                { class: 'ag-group' },
                el(
                  'button',
                  { class: 'ag-group-head', onclick: () => !open && ((agBoard.showClosed = !agBoard.showClosed), renderAgenticBoard()) },
                  el('span', { text: title }),
                  el('span', { class: 'ag-group-count', text: String(list.length) }),
                  !open ? el('span', { class: 'muted', text: agBoard.showClosed ? 'Hide' : 'Show' }) : null,
                ),
                shown ? el('div', { class: 'ag-cards' }, ...list.map((item) => agCard(p, item))) : null,
              )
            }),
        ),
  )
  agTickTimes()
}

// ─── The board's report ────────────────────────────────────────────────────────────────

/** A Date as the date box wants it, in local time (`toISOString` would give yesterday's date east of Greenwich). */
const agDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
/** A date box's day as local midnight, `plus` days later. NaN when it is empty. */
function agMidnight(day, plus = 0) {
  const [y, m, d] = String(day).split('-').map(Number)
  return new Date(y, m - 1, d + plus).getTime()
}
const agDaysAgo = (n) => {
  const now = new Date()
  return agDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n))
}
const agWhen = (ms) => new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
/** The columns, with the status too when a JQL brought in issues that may not be finished. */
const agReportColumns = (rows) => ['Jira ID', 'Description', 'Requestor', 'Completed', ...(rows?.some((r) => r.status) ? ['Status'] : [])]
const agCompleted = (r) => (r.completedAt ? agWhen(r.completedAt) : '')
const agLink = (url) => (/^https?:\/\//i.test(url ?? '') ? url : undefined)
const agXml = (text) =>
  // eslint-disable-next-line no-control-regex
  String(text ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, ' ').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The table for the clipboard: HTML for Excel, Word and mail, tab-separated text for the rest. */
function agReportClipboard(rows) {
  const flat = (text) => String(text ?? '').replace(/\s+/g, ' ').trim()
  const columns = agReportColumns(rows)
  const status = columns.length > 4
  const text = [columns, ...rows.map((r) => [r.key, flat(r.description), flat(r.requestor), agCompleted(r), ...(status ? [flat(r.status)] : [])])].map((line) => line.join('\t')).join('\r\n')
  // "\@" is Excel's text format: a description starting with "=" stays words instead of becoming a formula.
  const cell = 'border:1px solid #bbb;padding:4px 8px;vertical-align:top;mso-number-format:\'\\@\''
  const html = `<table style="border-collapse:collapse"><tr>${columns.map((c) => `<th style="${cell};background:#eee;text-align:left">${c}</th>`).join('')}</tr>${rows
    .map((r) => {
      const url = agLink(r.url)
      const key = url === undefined ? agXml(r.key) : `<a href="${agXml(url)}">${agXml(r.key)}</a>`
      return `<tr><td style="${cell}">${key}</td><td style="${cell}">${agXml(flat(r.description))}</td><td style="${cell}">${agXml(flat(r.requestor))}</td><td style="${cell}">${agXml(agCompleted(r))}</td>${status ? `<td style="${cell}">${agXml(flat(r.status))}</td>` : ''}</tr>`
    })
    .join('')}</table>`
  return { text, html }
}
function agCopy({ text, html }) {
  let done = false
  const put = (e) => {
    e.preventDefault()
    e.stopImmediatePropagation()
    e.clipboardData.setData('text/plain', text)
    e.clipboardData.setData('text/html', html)
    done = true
  }
  document.addEventListener('copy', put, true)
  try {
    document.execCommand('copy')
  } finally {
    document.removeEventListener('copy', put, true)
  }
  return done
}

/** The files of an .xlsx workbook, uncompressed in a zip: small enough to write here, so no library is packed. */
function agZip(files) {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (bytes) => {
    let c = 0xffffffff
    for (const b of bytes) c = table[(c ^ b) & 255] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const encoder = new TextEncoder()
  const parts = []
  const central = []
  let at = 0
  const header = (signature, fields) => {
    const view = new DataView(new ArrayBuffer(4 + fields.reduce((n, [size]) => n + size, 0)))
    view.setUint32(0, signature, true)
    let o = 4
    for (const [size, value] of fields) {
      if (size === 2) view.setUint16(o, value, true)
      else view.setUint32(o, value, true)
      o += size
    }
    return new Uint8Array(view.buffer)
  }
  for (const [name, content] of files) {
    const n = encoder.encode(name)
    const data = encoder.encode(content)
    // Version, flags, stored, time, date (1980-01-01), checksum, sizes, name length, no extra field.
    const common = [[2, 20], [2, 0], [2, 0], [2, 0], [2, 33], [4, crc(data)], [4, data.length], [4, data.length], [2, n.length], [2, 0]]
    const local = header(0x04034b50, common)
    central.push(header(0x02014b50, [[2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), n)
    parts.push(local, n, data)
    at += local.length + n.length + data.length
  }
  const size = central.reduce((sum, p) => sum + p.length, 0)
  const end = header(0x06054b50, [[2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0]])
  const all = [...parts, ...central, end]
  const out = new Uint8Array(all.reduce((sum, p) => sum + p.length, 0))
  let o = 0
  for (const p of all) {
    out.set(p, o)
    o += p.length
  }
  return out
}

/** The report as an Excel workbook: the ids are links, the times are real dates, every other cell is plain text. */
function agReportWorkbook(rows) {
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const pkg = 'http://schemas.openxmlformats.org/package/2006'
  const words = (ref, text, style) => `<c r="${ref}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${agXml(text)}</t></is></c>`
  // Excel counts days from 1900 with no time zone: the local clock's reading is what it should show.
  const serial = (ms) => {
    const d = new Date(ms)
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) / 86400000 + 25569
  }
  const links = []
  const columns = agReportColumns(rows)
  const status = columns.length > 4
  const body = rows.map((r, i) => {
    const n = i + 2
    const url = agLink(r.url)
    if (url !== undefined) links.push([`A${n}`, url])
    return `<row r="${n}">${words(`A${n}`, r.key, url === undefined ? 2 : 3)}${words(`B${n}`, r.description, 2)}${words(`C${n}`, r.requestor ?? '', 2)}${r.completedAt ? `<c r="D${n}" s="4"><v>${serial(r.completedAt)}</v></c>` : ''}${status ? words(`E${n}`, r.status ?? '', 2) : ''}</row>`
  })
  const sheet =
    `${head}<worksheet xmlns="${main}" xmlns:r="${rel}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    '<cols><col min="1" max="1" width="14" customWidth="1"/><col min="2" max="2" width="80" customWidth="1"/><col min="3" max="3" width="26" customWidth="1"/><col min="4" max="4" width="19" customWidth="1"/><col min="5" max="5" width="18" customWidth="1"/></cols>' +
    `<sheetData><row r="1">${columns.map((c, i) => words(`${'ABCDE'[i]}1`, c, 1)).join('')}</row>${body.join('')}</sheetData><autoFilter ref="A1:${status ? 'E' : 'D'}${rows.length + 1}"/>` +
    `${links.length > 0 ? `<hyperlinks>${links.map(([ref], i) => `<hyperlink ref="${ref}" r:id="rId${i + 1}"/>`).join('')}</hyperlinks>` : ''}</worksheet>`
  const styles =
    `${head}<styleSheet xmlns="${main}"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd\\ hh:mm"/></numFmts>` +
    '<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><u/><sz val="11"/><color rgb="FF0563C1"/><name val="Calibri"/></font></fonts>' +
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
    '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
    '<xf numFmtId="49" fontId="2" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyAlignment="1"><alignment vertical="top"/></xf>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf></cellXfs></styleSheet>'
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
  return agZip([
    ['[Content_Types].xml', `${head}<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/></Types>`],
    ['_rels/.rels', `${head}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${head}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Completed" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${head}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/worksheets/sheet1.xml', sheet],
    ['xl/styles.xml', styles],
    ...(links.length > 0 ? [['xl/worksheets/_rels/sheet1.xml.rels', `${head}<Relationships xmlns="${pkg}/relationships">${links.map(([, url], i) => `<Relationship Id="rId${i + 1}" Type="${rel}/hyperlink" Target="${agXml(url)}" TargetMode="External"/>`).join('')}</Relationships>`]] : []),
  ])
}
function agBase64(bytes) {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

let agReportRun = 0
/** Each codebase's last report JQL and which sources were ticked, so a report run every week is typed once. */
const agReportKey = (p) => `agentic-report-${p.id}`
function agReportSaved(p) {
  try {
    return JSON.parse(localStorage.getItem(agReportKey(p)) ?? '{}') ?? {}
  } catch {
    return {}
  }
}

/**
 * Finished issues in a date range, the last week at first: id, what it asked for in the agent's words, who asked and when
 * it was completed. The rows show at once from the board; Jira and the model fill in the rest. A JQL of the user's own
 * adds issues the workspace never worked on (asked for), or is the whole report when the board's are unticked.
 */
function openAgenticReport(p) {
  showModal('agenticReport', (scrim, modal) => {
    const state = { run: 0, rows: undefined, working: false, error: undefined, problem: undefined, leftOut: 0, saving: false }
    const from = el('input', { type: 'date', 'aria-label': 'From', value: agDaysAgo(7) })
    const to = el('input', { type: 'date', 'aria-label': 'To', value: agDaysAgo(0) })
    const saved = agReportSaved(p)
    const useBoard = el('input', { type: 'checkbox', checked: saved.board !== false })
    const useJql = el('input', { type: 'checkbox', checked: saved.useJql === true })
    const jql = el('textarea', { class: 'ag-report-jql', rows: '2', spellcheck: 'false', 'aria-label': 'JQL', placeholder: 'project = ABC AND resolved >= -7d ORDER BY resolved DESC' })
    jql.value = saved.jql ?? ''
    const jiraProject = `"${String(boardOf(p.id)?.config?.jiraProject ?? 'ABC').replace(/["\\]/g, '')}"`
    // Jira reads a bare date as its midnight, so the day after the last one is "before".
    const dated = (field, extra) => {
      const [y, m, d] = to.value.split('-').map(Number)
      return `project = ${jiraProject}${extra} AND ${field} >= "${from.value}" AND ${field} < "${agDay(new Date(y, m - 1, d + 1))}" ORDER BY ${field} DESC`
    }
    const starters = [
      ['Resolved in these dates', () => dated('resolved', '')],
      ['Done, by status', () => dated('updated', ' AND statusCategory = Done')],
      ['Anything updated', () => dated('updated', '')],
    ].map(([text, make]) => [make, el('button', { class: 'ag-act', text, onclick: () => ((jql.value = make()), update()) })])
    const jqlBox = el('div', { class: 'ag-report-jql-box' }, jql, el('div', { class: 'ag-report-range' }, el('span', { class: 'sub', text: 'Start from:' }), ...starters.map(([, b]) => b), el('span', { class: 'sub', text: 'Run as written: the dates above change it only when you press one of these.' })))
    const result = el('div', { class: 'ag-report', 'aria-live': 'polite' })
    const runButton = el('button', { class: 'primary', text: 'Run report', onclick: () => run() })
    const copyButton = el('button', { class: 'secondary', text: 'Copy table', title: 'Paste it into Excel, Word, a wiki or a mail' })
    const excelButton = el('button', { class: 'secondary', text: 'Export to Excel…', title: 'Saves an .xlsx workbook' })
    copyButton.onclick = () => notice(agCopy(agReportClipboard(state.rows)) ? 'Table copied.' : 'The table could not be copied.', 'info')
    excelButton.onclick = () => {
      state.saving = true
      update()
      const name = state.board ? `${p.name} completed ${state.from} to ${state.to}.xlsx` : `${p.name} Jira report ${agDaysAgo(0)}.xlsx`
      send('saveFile', { id: p.id, requestId: `agentic-report-${state.run}`, name, data: agBase64(agReportWorkbook(state.rows)) })
    }
    const datesProblem = () => {
      const [a, b] = [agMidnight(from.value), agMidnight(to.value)]
      return Number.isNaN(a) || Number.isNaN(b) ? 'Choose both dates' : a > b ? 'The first date is after the last one' : undefined
    }
    const update = () => {
      jqlBox.hidden = !useJql.checked
      for (const [, b] of starters) why(b, datesProblem())
      const problem = !useBoard.checked && !useJql.checked ? 'Tick where the issues come from' : ((useBoard.checked ? datesProblem() : undefined) ?? (useJql.checked && jql.value.trim() === '' ? 'Write a JQL, or press one to start from' : undefined))
      why(runButton, problem ?? (state.working ? 'The report is being made' : undefined))
      const nothing = state.rows === undefined ? 'Run the report first' : state.rows.length === 0 ? 'The report is empty' : state.working ? 'The descriptions are still being written' : undefined
      why(copyButton, nothing)
      why(excelButton, nothing ?? (state.saving ? 'Choose where to save it' : undefined))
      const columns = agReportColumns(state.rows)
      result.replaceChildren(
        state.searchError ? el('div', { class: 'ag-status failing' }, el('b', { text: 'The JQL could not be run. ' }), el('span', { text: state.searchError })) : null,
        state.error ? el('div', { class: 'ag-status failing' }, el('b', { text: 'Descriptions and requestors could not be read. ' }), el('span', { text: state.error })) : null,
        state.problem ? el('p', { class: 'sub', text: `${state.problem}.` }) : null,
        state.leftOut > 0 ? el('p', { class: 'sub', text: state.jql ? `Showing ${state.rows.length}; ${state.leftOut} more are left out. Narrow the JQL or the dates to see them.` : `Showing the ${state.rows.length} newest; ${state.leftOut} earlier in these dates are left out. Choose fewer days to see them.` }) : null,
        state.rows === undefined
          ? el('p', { class: 'sub', text: state.working ? 'Asking Jira…' : state.error ? '' : 'The dates cover the issues the agentic workspace completed, both days included.' })
          : state.rows.length === 0
            ? el('p', { class: 'sub', text: state.searchError || state.error ? '' : state.jql ? 'No issue was found.' : 'No issue was completed in these dates.' })
            : el(
                'table',
                { class: 'ag-report-table' },
                el('thead', {}, el('tr', {}, ...columns.map((c) => el('th', { text: c })))),
                el(
                  'tbody',
                  {},
                  ...state.rows.map((r) =>
                    el(
                      'tr',
                      {},
                      el('td', {}, agLink(r.url) ? el('button', { class: 'ag-key', text: r.key, title: `Open ${r.key} in Jira`, onclick: () => send('openExternal', { url: r.url }) }) : el('span', { text: r.key })),
                      el('td', {}, r.description, state.working ? el('span', { class: 'ag-spin', title: 'The agent is summarising it' }) : null, r.reopened ? el('span', { class: 'muted', text: ' (open again since)' }) : null, r.problem ? el('div', { class: 'form-error-soft', text: r.problem }) : null),
                      el('td', { text: r.requestor ?? (state.working ? '…' : 'Not known') }),
                      el('td', { class: 'when', text: agCompleted(r) || 'Not resolved' }),
                      columns.length > 4 ? el('td', { class: 'when', text: r.status ?? '' }) : null,
                    ),
                  ),
                ),
              ),
      )
    }
    const run = () => {
      Object.assign(state, { run: ++agReportRun, rows: undefined, working: true, error: undefined, problem: undefined, searchError: undefined, leftOut: 0, from: from.value, to: to.value, board: useBoard.checked, jql: useJql.checked ? jql.value.trim() : '' })
      localStorage.setItem(agReportKey(p), JSON.stringify({ board: useBoard.checked, useJql: useJql.checked, jql: jql.value }))
      update()
      agenticOp(p.id, 'report', { from: agMidnight(from.value) || 0, until: agMidnight(to.value, 1) || 0, run: state.run, ...(state.jql ? { jql: state.jql, board: state.board } : {}) })
    }
    modal.projectId = p.id
    modal.onReport = (m) => {
      if (m.run !== state.run) return
      if (m.rows) {
        state.rows = m.rows.map((r) => ({ ...r, description: r.summary }))
        state.leftOut = m.leftOut ?? 0
        state.searchError = m.searchError ?? undefined
        state.working = m.rows.length > 0
      } else {
        state.working = false
        state.error = m.error
        state.problem = m.data?.problem
        // The status is a column only for a report with a JQL; the board's own are finished.
        const found = new Map((m.data?.rows ?? []).map(({ status, ...r }) => [r.key, state.jql && status ? { ...r, status } : r]))
        state.rows = (state.rows ?? []).map((r) => ({ ...r, ...found.get(r.key) }))
      }
      update()
    }
    modal.onSaved = (m) => {
      if (m.requestId !== `agentic-report-${state.run}`) return
      state.saving = false
      update()
      if (m.error) notice(m.error, 'error')
      else if (m.path) notice(`Saved ${m.path}`)
    }
    for (const box of [from, to, jql, useBoard, useJql]) box.addEventListener('input', update)
    const range = (label, days) => el('button', { class: 'ag-act', text: label, onclick: () => ((from.value = agDaysAgo(days)), (to.value = agDaysAgo(0)), update()) })
    scrim.append(
      el(
        'div',
        { class: 'modal', style: 'width: min(960px, calc(100vw - 48px))' },
        el('header', {}, el('h2', { text: `Report — ${p.name}` })),
        el('div', { class: 'body' }, el('div', { class: 'ag-report-range' }, el('label', {}, 'From ', from), el('label', {}, 'to ', to), range('Last week', 7), range('Last 2 weeks', 14), range('Last 30 days', 30), runButton), el('div', { class: 'ag-report-from' }, el('label', {}, useBoard, ' Issues completed by the agentic workspace in these dates'), el('label', {}, useJql, ' More issues from Jira, by JQL')), jqlBox, result),
        el('footer', {}, copyButton, excelButton, el('span', { class: 'spacer' }), el('button', { class: 'secondary', text: 'Close', onclick: closeModal })),
      ),
    )
    update()
  })
}

/** The "checked … · next …" line keeps counting while the board is open. */
function agTickTimes() {
  for (const node of document.querySelectorAll('.ag-when')) {
    const last = Number(node.dataset.last)
    const next = Number(node.dataset.next)
    node.textContent = `${last > 0 ? ` · checked ${agAgo(last)}` : ''}${next > 0 ? ` · next ${agIn(next)}` : ''}`
  }
}
setInterval(() => agBoard.open && agTickTimes(), 1000)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && agBoard.open && openModal === undefined) closeAgenticBoard()
})

// ─── Settings ─────────────────────────────────────────────────────────────────────

/**
 * A text box with a searchable list under it: what you type filters the options (every word, in any order), the arrow
 * keys and Enter choose, and a value that is not in the list can still be typed. `options()` is read each time the list
 * is drawn, so choices that arrive later - from Jira, or git - are there without rebuilding the box.
 * `multi`: a comma-separated list - the part after the last comma is what is searched, and a choice replaces it.
 */
function searchPick({ value = '', placeholder = '', options, onPick, width, upper = false, multi = false, emptyText, label }) {
  const wrap = el('div', { class: 'spick', style: width ? `width: ${width}` : '' })
  const input = el('input', { type: 'text', value, placeholder, spellcheck: 'false', autocomplete: 'off', role: 'combobox', 'aria-expanded': 'false', 'aria-label': label ?? placeholder })
  const list = el('div', { class: 'spick-list', role: 'listbox' })
  list.hidden = true
  let shown = []
  let at = -1
  const norm = (o) => (typeof o === 'string' ? { value: o, label: o } : o)
  const term = () => (multi ? input.value.split(',').pop() : input.value).trim().toLowerCase()
  const draw = () => {
    const words = term().split(/\s+/).filter(Boolean)
    const all = (options() ?? []).map(norm)
    shown = all.filter((o) => words.every((w) => `${o.value} ${o.label} ${o.hint ?? ''}`.toLowerCase().includes(w))).slice(0, 100)
    list.replaceChildren(
      ...(shown.length === 0
        ? [el('div', { class: 'spick-empty', text: all.length === 0 ? (emptyText ?? 'Nothing to choose from yet - type it.') : 'No match - press Enter to keep what you typed.' })]
        : shown.map((o, i) =>
            el(
              'div',
              { class: `spick-opt${i === at ? ' on' : ''}`, role: 'option', 'aria-selected': String(i === at), onmousedown: (e) => (e.preventDefault(), choose(o)) },
              el('span', { text: o.label }),
              o.hint ? el('span', { class: 'spick-hint', text: o.hint }) : null,
            ),
          )),
    )
    list.querySelector('.spick-opt.on')?.scrollIntoView?.({ block: 'nearest' })
  }
  const open = () => {
    list.hidden = false
    input.setAttribute('aria-expanded', 'true')
    draw()
  }
  const close = () => {
    list.hidden = true
    input.setAttribute('aria-expanded', 'false')
    at = -1
  }
  const choose = (o) => {
    if (multi) {
      const parts = input.value.split(',').map((x) => x.trim())
      parts[parts.length - 1] = o.value
      input.value = `${parts.filter(Boolean).join(', ')}, `
      at = -1
      draw()
      onPick(input.value)
      return
    }
    input.value = o.value
    close()
    onPick(o.value)
  }
  input.addEventListener('focus', open)
  input.addEventListener('input', () => {
    if (upper) input.value = input.value.toUpperCase()
    at = -1
    open()
    if (multi) onPick(input.value)
  })
  input.addEventListener('blur', () => setTimeout(close, 150))
  input.addEventListener('change', () => onPick(input.value.trim()))
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (list.hidden) open()
      at = e.key === 'ArrowDown' ? Math.min(shown.length - 1, at + 1) : Math.max(-1, at - 1)
      draw()
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (at >= 0 && shown[at]) choose(shown[at])
      else {
        close()
        onPick(input.value.trim())
      }
    } else if (e.key === 'Escape' && !list.hidden) {
      e.stopPropagation()
      close()
    }
  })
  wrap.append(input, list)
  wrap.input = input
  wrap.redraw = () => !list.hidden && draw()
  return wrap
}

function openAgenticSettings(project, carried) {
  showModal('agentic', (scrim, modal) => {
    modal.projectId = project.id
    // A JupyterHub codebase: changes are made on the hub itself - no Bitbucket, no branches, no pull requests.
    const onHub = Boolean(project.hub)
    const saved = boardOf(project.id)?.config
    const cfg = JSON.parse(JSON.stringify(carried ?? agenticDrafts[project.id] ?? saved ?? {}))
    cfg.who ??= 'meOrUnassigned'
    cfg.statuses ??= ['Ready for Work']
    cfg.pollSeconds ??= 120
    cfg.maxActive ??= 2
    cfg.strategies ??= {}
    // The kind of work is the agent's call now: a field and values saved by an earlier version are dropped on save.
    delete cfg.workTypeField
    for (const [k] of AG_KINDS) delete cfg[`${k}Values`]
    if (saved === undefined && cfg.statusInProgress === undefined) cfg.statusInProgress = 'In Progress'
    const state = { checks: undefined, setup: undefined, saving: false, queries: {}, timers: {}, verify: undefined }
    /*
     * The readiness check: the master chat's host checks these exact settings - both sign-ins, the project, every status
     * and field, the query, the repository and base branch, the skills, the strategies and its own model. Turn On waits
     * for it to pass, and Fire Code saves nothing that has not.
     */
    const cfgText = () => JSON.stringify(cfg)
    const requestVerify = () => {
      clearTimeout(state.timers.verify)
      if (state.checks?.ok !== true || !cfg.jiraProject || !cfg.projectSkill?.name || cfg.statuses.length === 0) {
        state.verify = undefined
        renderReady()
        return
      }
      state.verify = { for: cfgText(), pending: true }
      renderReady()
      state.timers.verify = setTimeout(() => agenticOp(project.id, 'verify', { config: cfg }), 700)
    }
    const remember = () => {
      agenticDrafts[project.id] = JSON.parse(JSON.stringify(cfg))
      requestVerify()
    }
    modal.keepOpen = () => JSON.stringify(cfg) !== JSON.stringify(saved ?? {})

    const card = el('div', { class: 'modal agentic-modal', style: 'width: min(780px, calc(100vw - 48px))' })
    scrim.append(card)

    // The checks: what must be true before the workspace can be switched on, each said in words.
    const checksBox = el('div', { class: 'ag-checks' })
    const checkRow = (ok, title, detail) =>
      el(
        'div',
        { class: `ag-check ${ok === undefined ? 'pending' : ok ? 'ok' : 'bad'}` },
        ok === undefined ? el('span', { class: 'ag-spin' }) : el('span', { class: 'ag-check-mark', html: svg(ok ? ICONS.check : ICONS.close) }),
        el('span', { class: 'ag-check-text' }, el('b', { text: title }), detail ? el('span', { text: detail }) : null),
      )
    const renderChecks = () => {
      const c = state.checks
      const s = state.setup
      if (c === undefined) return checksBox.replaceChildren(checkRow(undefined, 'Checking this codebase…'))
      const jiraLocal = c.jiraProblem === null || c.jiraProblem === undefined
      const bbLocal = c.bitbucketProblem === null || c.bitbucketProblem === undefined
      const live = (part) => (s === undefined ? undefined : s.error ? false : s.data?.[part]?.ok === true)
      const liveText = (part, ok) => (s === undefined ? 'Signing in…' : s.error ? s.error : ok ? `Signed in as ${s.data[part].user}` : s.data?.[part]?.error ?? '')
      const jiraOk = jiraLocal ? live('jira') : false
      const bbOk = bbLocal ? live('bitbucket') : false
      const repo = c.repo
      if (c.hub === true) {
        checksBox.replaceChildren(
          checkRow(jiraOk, 'Jira', jiraLocal ? `${c.jira} · ${liveText('jira', jiraOk)}` : c.jiraProblem),
          checkRow(true, 'JupyterHub codebase', 'Each issue gets its own chat here, and its edits are saved to the hub as they land - no Bitbucket, branches or pull requests needed.'),
        )
      } else checksBox.replaceChildren(
        checkRow(jiraOk, 'Jira', jiraLocal ? `${c.jira} · ${liveText('jira', jiraOk)}` : c.jiraProblem),
        checkRow(bbOk, 'Bitbucket', bbLocal ? `${c.bitbucket} · ${liveText('bitbucket', bbOk)}${bbOk && s?.data?.bitbucket?.defaultBranch ? ` · default branch ${s.data.bitbucket.defaultBranch}` : ''}` : c.bitbucketProblem),
        checkRow(c.originProblem ? false : repo ? true : undefined, 'Git origin', c.originProblem ?? (repo ? `${repo.project}/${repo.repo} on ${repo.host}` : '')),
      )
      if (c.ok === false) {
        checksBox.append(
          el(
            'div',
            { class: 'ag-fix' },
            el('span', { text: 'Set these up first - in this codebase’s chat, Settings → DevOps - then check again.' }),
            el('button', { class: 'secondary', text: 'Check again', onclick: () => ((state.checks = undefined), (state.setup = undefined), renderChecks(), agenticOp(project.id, 'check', { jiraProject: cfg.jiraProject })) }),
          ),
        )
      }
      refresh()
    }

    // ─ Jira
    const knownProjects = () => (Array.isArray(state.setup?.data?.projects) ? state.setup.data.projects : []).map((x) => ({ value: x.key, label: x.key, hint: x.name }))
    const projectInput = searchPick({
      value: cfg.jiraProject ?? '',
      placeholder: 'Search the projects…',
      label: 'Jira project',
      upper: true,
      width: '260px',
      options: knownProjects,
      emptyText: 'Jira has not answered yet - type the project key.',
      onPick: (v) => {
        const key = v.trim().toUpperCase()
        if (key === (cfg.jiraProject ?? '')) return
        cfg.jiraProject = key
        remember()
        if (key) agenticOp(project.id, 'lookup', { jiraProject: key })
        refresh()
      },
    })
    const projectName = el('span', { class: 'muted' })
    const whoBox = el('div', { class: 'segmented small' })
    const renderWho = () =>
      whoBox.replaceChildren(...AG_WHO.map(([v, label]) => el('button', { class: cfg.who === v ? 'on' : '', text: label, onclick: () => ((cfg.who = v), remember(), renderWho(), refresh()) })))
    const statusChips = el('div', { class: 'ag-chips' })
    const projectStatuses = () => (Array.isArray(state.setup?.data?.statuses) ? state.setup.data.statuses : [])
    const addStatus = (value) => {
      const v = value.trim()
      if (!v) return
      if (!cfg.statuses.some((s) => s.toLowerCase() === v.toLowerCase())) cfg.statuses.push(v)
      statusAdd.input.value = ''
      remember()
      renderStatuses()
      refresh()
      statusAdd.input.focus()
    }
    const statusAdd = searchPick({
      placeholder: 'Add a status - search…',
      label: 'Add a status',
      width: '220px',
      options: () => projectStatuses().filter((s) => !cfg.statuses.some((c) => c.toLowerCase() === s.toLowerCase())),
      emptyText: 'Choose the project first, or type the status.',
      onPick: addStatus,
    })
    const suggestions = el('div', { class: 'ag-suggest' })
    const renderStatuses = () => {
      statusChips.replaceChildren(
        ...cfg.statuses.map((s) =>
          el('span', { class: 'ag-chip' }, s, el('button', { title: `Remove ${s}`, 'aria-label': `Remove ${s}`, html: svg(ICONS.close), onclick: () => ((cfg.statuses = cfg.statuses.filter((x) => x !== s)), remember(), renderStatuses(), refresh()) })),
        ),
        statusAdd,
      )
      const known = Array.isArray(state.setup?.data?.statuses) ? state.setup.data.statuses : []
      const offered = known.filter((s) => !cfg.statuses.some((c) => c.toLowerCase() === s.toLowerCase())).slice(0, 14)
      const fromAll = state.setup?.data?.statusesFrom === 'all'
      const problem = state.setup?.data?.statusesProblem
      suggestions.replaceChildren(
        ...(offered.length > 0 ? [el('span', { class: 'muted', text: fromAll ? 'In Jira:' : 'In this project:' }), ...offered.map((s) => el('button', { class: 'ag-suggestion', text: `+ ${s}`, onclick: () => addStatus(s) }))] : []),
        ...(fromAll && known.length > 0 ? [el('span', { class: 'ag-hint', text: cfg.jiraProject ? `Every Jira status is offered - the project’s own could not be read${problem ? ` (${problem})` : ''}.` : 'Every Jira status is offered until a project is chosen.' })] : []),
        ...(known.length === 0 && problem ? [el('span', { class: 'ag-hint', text: `Jira’s statuses could not be read: ${problem}. Type the status instead.` })] : []),
      )
    }
    const extraJql = el('input', { type: 'text', placeholder: 'labels = agent   (optional)', value: cfg.extraJql ?? '', spellcheck: 'false', style: 'flex: 1' })
    extraJql.addEventListener('input', () => ((cfg.extraJql = extraJql.value), remember(), refresh()))
    const pollBox = el('div', { class: 'segmented small' })
    const renderPoll = () =>
      pollBox.replaceChildren(...[[30, '30 s'], [60, '1 min'], [120, '2 min'], [300, '5 min'], [900, '15 min']].map(([v, label]) => el('button', { class: cfg.pollSeconds === v ? 'on' : '', text: label, onclick: () => ((cfg.pollSeconds = v), remember(), renderPoll()) })))
    // 1 to 20: the common counts as buttons, any other in the box. Each issue being worked is its own chat - an agent
    // process of its own, about 100-150 MB - and its own branch folder, so the note says what more costs.
    const maxBox = el('div', { class: 'ag-max' })
    const renderMax = () => {
      const presets = [1, 2, 3, 5, 8]
      const box = el('input', { type: 'number', min: '1', max: '20', value: String(cfg.maxActive), class: 'ag-max-n', 'aria-label': 'Issues at the same time' })
      box.addEventListener('change', () => {
        const v = Math.min(20, Math.max(1, Math.round(Number(box.value) || 1)))
        cfg.maxActive = v
        remember()
        renderMax()
      })
      const cost = cfg.maxActive > 5 ? el('span', { class: 'ag-hint', text: `${cfg.maxActive} chats can run at once - each is its own agent (about 100-150 MB) and branch folder, and each asks you for approvals.` }) : null
      maxBox.replaceChildren(
        el('div', { class: 'segmented small' }, ...presets.map((v) => el('button', { class: cfg.maxActive === v ? 'on' : '', text: String(v), onclick: () => ((cfg.maxActive = v), remember(), renderMax()) }))),
        box,
        ...(cost ? [cost] : []),
      )
    }
    const jql = el('code', { class: 'ag-jql' })

    // ─ A name, and the team's setups (asked for: shareable through OpenSearch, reusable by name)
    const nameInput = el('input', { type: 'text', placeholder: 'e.g. Payments - bugs and support', value: cfg.name ?? '', maxlength: '80', spellcheck: 'false', 'aria-label': 'Setup name', style: 'flex: 1' })
    nameInput.addEventListener('input', () => {
      cfg.name = nameInput.value.trim() ? nameInput.value : undefined
      remember()
      renderShared()
    })
    const sharedBox = el('div', { class: 'ag-shared' })
    const shareState = { pending: false, data: undefined, error: undefined, note: undefined }
    const askShared = (action, extra = {}) => {
      shareState.pending = true
      renderShared()
      agenticOp(project.id, 'shared', { action, ...extra })
    }
    function renderShared() {
      const d = shareState.data
      const setups = Array.isArray(d?.setups) ? d.setups : []
      const shareBtn = el('button', {
        class: 'secondary',
        text: 'Share with the team',
        title: 'Saves these settings under the name in OpenSearch, so colleagues can choose them here. No sign-in or token is stored.',
        onclick: () => askShared('save', { name: cfg.name ?? '', config: cfg }),
      })
      why(
        shareBtn,
        shareState.pending ? 'Working.' : d?.available === false ? d.reason : !cfg.name?.trim() ? 'Give the setup a name first.' : !cfg.jiraProject ? 'Choose the Jira project first.' : undefined,
      )
      sharedBox.replaceChildren(
        el('div', { class: 'inline' }, nameInput, shareBtn),
        shareState.error ? el('div', { class: 'hint form-error', text: shareState.error }) : null,
        shareState.note ? el('div', { class: 'hint', text: shareState.note }) : null,
        d?.available === false
          ? el('div', { class: 'hint', text: d.reason })
          : d === undefined
            ? el('div', { class: 'ag-skill-searching' }, el('span', { class: 'ag-spin' }), 'Reading the team’s setups…')
            : setups.length === 0
              ? el('div', { class: 'hint', text: `No shared setups yet in ${d.store}. Name this one and share it.` })
              : el(
                  'div',
                  { class: 'ag-shared-list' },
                  el('span', { class: 'muted', text: `The team’s setups (${d.store}) - choose one to fill this window:` }),
                  ...setups.map((x) =>
                    el(
                      'div',
                      { class: 'ag-shared-row' },
                      el(
                        'button',
                        {
                          class: 'ag-skill-hit',
                          title: 'Fill this window with it. Nothing is saved or turned on until you press Turn on.',
                          onclick: () => {
                            const next = { ...JSON.parse(JSON.stringify(x.config ?? {})), name: x.name, repo: cfg.repo, enabled: saved?.enabled }
                            agenticDrafts[project.id] = next
                            openAgenticSettings(project, next)
                            notice(`Loaded "${x.name}". Check it, then press ${saved?.enabled ? 'Save' : 'Turn on'}.`)
                          },
                        },
                        el('span', { class: 'ag-skill-name' }, el('b', { text: x.name }), el('span', { class: 'ag-src team', text: `${x.config?.jiraProject ?? ''}${x.config?.repo?.repo ? ` · ${x.config.repo.repo}` : ''}` })),
                        el('span', { class: 'ag-skill-desc', text: `Saved by ${x.savedBy || 'someone'}${x.savedAt ? `, ${new Date(x.savedAt).toLocaleString()}` : ''}` }),
                      ),
                      el('button', {
                        class: 'icon-btn',
                        title: `Remove "${x.name}" from the team's setups (press twice)`,
                        'aria-label': `Remove ${x.name}`,
                        html: svg(ICONS.close),
                        onclick: (e) => {
                          const b = e.currentTarget
                          if (b.dataset.armed !== '1') {
                            b.dataset.armed = '1'
                            b.title = 'Press again to remove it for everybody'
                            return
                          }
                          askShared('remove', { name: x.name })
                        },
                      }),
                    ),
                  ),
                ),
      )
    }

    // ─ A strategy per kind of work. The kind itself is the agent's call from the issue (asked for: the "kind of work"
    // mapping is not needed - it reads Jira and reasons it), so no field or values are configured here any more.
    const strategySelects = {}
    const kindRows = AG_KINDS.map(([k, label]) => {
      const select = el('select', { class: 'env-select ag-strategy-select' })
      select.addEventListener('change', () => {
        if (select.value) cfg.strategies[k] = select.value
        else delete cfg.strategies[k]
        remember()
      })
      strategySelects[k] = select
      return el('div', { class: 'ag-kind-row two' }, el('span', { class: `ag-kind k-${k}`, text: label }), select)
    })
    const newStrategy = el('button', {
      class: 'secondary',
      text: 'New strategy…',
      title: 'Opens the Strategy window in the master chat. Save it there; these settings come back when you close it.',
      onclick: () => {
        remember()
        agenticReturn = project.id
        closeModal()
        pendingAsks[project.id] = 'openStrategy'
        if (model.active !== project.id) select(project.id)
        deliverPendingAsk(project.id)
        notice('Draw the strategy and save it. These settings come back when you close the Strategy window.')
      },
    })
    const strategyNote = el('p', { class: 'hint' })
    const renderStrategies = () => {
      const list = Array.isArray(state.setup?.data?.strategies) ? state.setup.data.strategies : []
      const usable = state.setup?.data?.specialists === true
      for (const [k] of AG_KINDS) {
        const select = strategySelects[k]
        const current = cfg.strategies[k]
        select.replaceChildren(
          el('option', { value: '', text: 'No strategy - the agent plans it' }),
          ...list.map((s) => el('option', { value: s.id, text: s.name })),
          ...(current && !list.some((s) => s.id === current) ? [el('option', { value: current, text: state.setup ? '(a strategy that no longer exists)' : 'Loading…' })] : []),
        )
        select.value = current ?? ''
        select.disabled = state.setup !== undefined && !usable
      }
      why(newStrategy, state.setup === undefined ? 'Still reading the strategy library.' : !usable ? 'Strategies need at least one specialist: assign one in this codebase’s chat, Settings → Agents.' : undefined)
      strategyNote.textContent =
        state.setup === undefined
          ? ''
          : !usable
            ? 'Strategies need a specialist (Settings → Agents in the chat). Without one, the agent plans each piece of work itself.'
            : 'The start-work form preselects the strategy for the issue’s kind - you can change it there, or create a new one.'
    }

    // ─ Skills: searched by meaning across this codebase's skills and the team's
    const skillPicker = (which, label, about, required) => {
      const key = which === 'final' ? 'finalSkill' : 'projectSkill'
      const input = el('input', { type: 'text', placeholder: which === 'final' ? 'Search: how we deploy, release, reply to requesters…' : 'Search: how this project is built, tested, what we take on…', spellcheck: 'false', style: 'flex: 1' })
      const results = el('div', { class: 'ag-skill-results' })
      const chosen = el('div', { class: 'ag-skill-chosen' })
      const renderChosen = () => {
        const s = cfg[key]
        chosen.replaceChildren(
          s?.name
            ? el(
                'span',
                { class: 'ag-skill-pick' },
                el('span', { html: svg(ICONS.check) }),
                el('b', { text: s.name }),
                el('span', { class: 'muted', text: s.path ? 'this codebase' : `team${s.owner ? ` · ${s.owner}` : ''}` }),
                el('button', { title: 'Choose another', 'aria-label': 'Remove', html: svg(ICONS.close), onclick: () => ((cfg[key] = undefined), remember(), renderChosen(), refresh()) }),
              )
            : el('span', { class: required ? 'form-error-soft' : 'muted', text: required ? 'None chosen yet' : 'None - optional' }),
        )
      }
      const search = () => {
        clearTimeout(state.timers[which])
        const query = input.value.trim()
        state.queries[which] = query
        if (query.length < 2) return results.replaceChildren()
        results.replaceChildren(el('div', { class: 'ag-skill-searching' }, el('span', { class: 'ag-spin' }), 'Searching this codebase’s and the team’s skills…'))
        state.timers[which] = setTimeout(() => agenticOp(project.id, 'skills', { query }), 300)
      }
      input.addEventListener('input', search)
      input.addEventListener('focus', () => input.value.trim().length >= 2 && search())
      const choose = (hit) => {
        cfg[key] = { name: hit.name, ...(hit.path ? { path: hit.path } : {}), ...(hit.owner ? { owner: hit.owner } : {}) }
        remember()
        input.value = ''
        results.replaceChildren()
        renderChosen()
        refresh()
      }
      const showResults = (data, error) => {
        if (error) return results.replaceChildren(el('div', { class: 'hint form-error', text: error }))
        const hits = [...(data.local ?? []).map((h) => ({ ...h, from: 'This codebase' })), ...(data.team ?? []).map((h) => ({ ...h, from: `Team${h.owner ? ` · ${h.owner}` : ''}` }))]
        results.replaceChildren(
          ...(hits.length === 0 ? [el('div', { class: 'hint', text: 'No skill matches. Try other words, or create one from the template.' })] : []),
          ...hits.map((h) => el('button', { class: 'ag-skill-hit', onclick: () => choose(h) }, el('span', { class: 'ag-skill-name' }, el('b', { text: h.name }), el('span', { class: `ag-src ${h.source}`, text: h.from })), h.description ? el('span', { class: 'ag-skill-desc', text: h.description }) : null)),
          ...(data.teamNote ? [el('div', { class: 'hint', text: `Team skills: ${data.teamNote}` })] : []),
        )
      }
      const create = el('button', {
        class: 'secondary',
        text: 'Create from template',
        title: which === 'final' ? 'Writes .lightcode/skills/agentic-final-steps.md in this codebase (never replaces one) and chooses it.' : 'Writes .lightcode/skills/agentic-workspace.md in this codebase (never replaces one) and chooses it.',
        onclick: () => agenticOp(project.id, 'createSkill', { which }),
      })
      const draft = el('button', {
        class: 'secondary',
        text: 'Write it with the agent',
        title: 'Asks the master chat to write this skill with you - these settings are kept and come back when you open them again.',
        onclick: () => {
          remember()
          closeModal()
          const text =
            which === 'final'
              ? 'Help me write the final steps skill for this codebase’s agentic workspace: what happens once work is finished - for code (review, deploying, release notes, the Jira status) and for support questions (how to reply to the requester, when to close the issue). Ask me what you need, then propose it with write_skill.'
              : 'Help me write the project skill for this codebase’s agentic workspace: what the codebase is, which kinds of Jira work you may take on and which not, how to build and run the tests, conventions, and when to ask the requester. Look at the code first, ask me what you cannot find, then propose it with write_skill.'
          pendingAsks[project.id] = { ask: 'prefill', text }
          if (model.active !== project.id) select(project.id)
          deliverPendingAsk(project.id)
        },
      })
      renderChosen()
      // The user's own instructions on top of the chosen skill (asked for: "add more instructions apart from given skills").
      const extraKey = which === 'final' ? 'finalSkillExtra' : 'projectSkillExtra'
      const extra = el('textarea', {
        class: 'ag-extra',
        rows: '3',
        spellcheck: 'true',
        placeholder: which === 'final' ? 'Optional: more final steps, e.g. "Add release notes to CHANGELOG.md" or "Mention the team lead in the Jira comment".' : 'Optional: more instructions, e.g. "Never touch the legacy/ folder" or "Run make lint before committing".',
        'aria-label': `More instructions for the ${label.toLowerCase()}`,
      })
      extra.value = cfg[extraKey] ?? ''
      extra.addEventListener('input', () => {
        cfg[extraKey] = extra.value.trim() ? extra.value : undefined
        remember()
      })
      return {
        node: el(
          'div',
          { class: 'row stacked' },
          el('span', { class: 'meta' }, el('b', { text: label }), el('span', { text: about })),
          chosen,
          el('div', { class: 'inline' }, input),
          results,
          el('div', { class: 'inline' }, create, draft),
          el('span', { class: 'meta' }, el('b', { text: 'Your own additions' }), el('span', { text: 'Given to the agent with the skill; where the two differ, these win.' })),
          extra,
        ),
        onResults: (query, data, error) => query === state.queries[which] && showResults(data ?? {}, error),
        onCreated: (m) => {
          cfg[key] = { name: m.name, path: m.path }
          remember()
          renderChosen()
          refresh()
          notice(`Created ${m.path}. Fill it in - or press "Write it with the agent".`)
        },
      }
    }
    const projectSkill = skillPicker('project', 'Project skill', 'How things are built and tested here, and which kinds of work the agent may take on. Read before every assessment.', true)
    const finalSkill = skillPicker('final', 'Final steps skill', 'What happens once work is finished: deploying a change, or replying to the requester for support. Optional.', false)

    // ─ Statuses to move to, and branches
    const moveBoxes = []
    const moveInput = (field, placeholder) => {
      const box = searchPick({
        value: cfg[field] ?? '',
        placeholder,
        label: placeholder,
        width: '210px',
        options: () => [{ value: '', label: 'Leave it as it is', hint: 'no move' }, ...projectStatuses()],
        emptyText: 'Choose the project first, or type the status.',
        onPick: (v) => {
          const next = v.trim() || undefined
          if (next === cfg[field]) return
          cfg[field] = next
          remember()
        },
      })
      moveBoxes.push(box)
      return box
    }
    // The repository's branches, read here with git (local, and the remote's not checked out).
    const branchState = { list: [], defaultBranch: undefined }
    const baseBranch = searchPick({
      value: cfg.baseBranch ?? '',
      placeholder: 'the default branch',
      label: 'New branches start from',
      width: '240px',
      options: () => [{ value: '', label: branchState.defaultBranch ? `${branchState.defaultBranch}` : 'The default branch', hint: 'the repository’s default' }, ...branchState.list.map((b) => ({ value: b, label: b, hint: b === branchState.defaultBranch ? 'default' : '' }))],
      emptyText: 'Reading the branches…',
      onPick: (v) => {
        const next = v.trim() || undefined
        if (next === cfg.baseBranch) return
        cfg.baseBranch = next
        remember()
      },
    })

    // Jira fields for the tokens a finished issue took: a number field for the total, a text field for the detail.
    const tokenPick = (key, kind, placeholder) =>
      searchPick({
        value: cfg[key] ?? '',
        placeholder,
        label: key === 'tokenField' ? 'Field for the token total' : 'Field for the token detail',
        width: '280px',
        options: () => [{ value: '', label: 'Not recorded', hint: 'no field' }, ...(Array.isArray(state.setup?.data?.[kind]) ? state.setup.data[kind] : [])],
        emptyText: kind === 'numberFields' ? 'No number fields found - type the field’s name.' : 'No text fields found - type the field’s name.',
        onPick: (v) => {
          const next = v.trim() || undefined
          if (next === cfg[key]) return
          cfg[key] = next
          remember()
        },
      })
    const tokenTotal = tokenPick('tokenField', 'numberFields', 'not recorded - search number fields…')
    const tokenDetail = tokenPick('tokenDetailField', 'textFields', 'not recorded - search text fields…')

    const readyBox = el('div', { class: 'ag-ready' })
    function renderReady() {
      const v = state.verify
      if (v === undefined) {
        readyBox.replaceChildren(el('div', { class: 'hint', text: 'Once the project, a status and the project skill are chosen, the master chat checks everything the workspace needs before it can be turned on.' }))
      } else if (v.pending || v.for !== cfgText()) {
        readyBox.replaceChildren(el('div', { class: 'ag-check pending' }, el('span', { class: 'ag-spin' }), el('span', { class: 'ag-check-text' }, el('b', { text: 'The master chat is checking these settings…' }), el('span', { text: 'Jira, Bitbucket, the statuses and fields, the skills, the strategies and its model.' }))))
      } else if (v.error) {
        readyBox.replaceChildren(checkRow(false, 'Could not check', v.error), el('div', { class: 'ag-fix' }, el('button', { class: 'secondary', text: 'Check again', onclick: requestVerify })))
      } else {
        const list = v.data?.checks ?? []
        const failing = list.filter((c) => !c.ok && !c.optional).length
        readyBox.replaceChildren(
          el('div', { class: `ag-ready-head ${failing === 0 ? 'ok' : 'bad'}` }, failing === 0 ? 'Ready - everything the workspace needs is in place.' : `${failing} thing${failing === 1 ? '' : 's'} to fix before it can be turned on:`),
          ...list.map((c) => checkRow(c.ok ? true : c.optional ? undefined : false, c.label, c.detail)),
          el('div', { class: 'ag-fix' }, el('button', { class: 'secondary', text: 'Check again', onclick: requestVerify })),
        )
      }
      refresh()
    }
    const readyNow = () => state.verify !== undefined && !state.verify.pending && state.verify.for === cfgText() && state.verify.data?.ok === true
    const save = el('button', {
      class: 'primary',
      text: saved?.enabled ? 'Save' : 'Turn on',
      onclick: () => {
        state.saving = true
        save.textContent = 'Saving…'
        refresh()
        agenticOp(project.id, 'save', { config: cfg })
      },
    })
    const off = saved?.enabled
      ? el('button', {
          class: 'secondary danger-text',
          text: 'Turn off',
          title: 'Stops reading Jira. The board and chats are kept; turn it on again any time.',
          onclick: () => {
            agenticOp(project.id, 'disable')
            closeModal()
            notice(`Agentic workspace off for ${project.name}. The board and its chats are kept.`)
          },
        })
      : null
    function refresh() {
      jql.textContent = agJql(cfg)
      const known = Array.isArray(state.setup?.data?.projects) ? state.setup.data.projects : []
      const named = known.find((x) => x.key === cfg.jiraProject)
      projectName.textContent = named ? named.name : ''
      why(
        save,
        state.saving
          ? 'Saving.'
          : state.checks?.ok !== true
            ? 'Fix the checks at the top first.'
            : !cfg.jiraProject
              ? 'Choose the Jira project.'
              : cfg.statuses.length === 0
                ? 'Add at least one status that means "ready for the agent".'
                : !cfg.projectSkill?.name
                  ? 'Choose the project skill - search for it, or create one from the template.'
                  : !readyNow()
                    ? state.verify?.data && state.verify.for === cfgText()
                      ? 'Fix what the readiness check names first.'
                      : 'Waiting for the master chat to check these settings.'
                    : undefined,
      )
    }

    card.append(
      el(
        'header',
        {},
        el('div', { class: 'ag-title' }, el('span', { class: 'ag-bolt', html: svg(ICONS.bolt) }), el('h2', { text: `Agentic workspace — ${project.name}` })),
        el('p', {
          class: 'sub',
          text: 'Jira becomes this codebase’s work queue. The first chat - the master chat - assesses each new issue against the project skill and asks you before anything starts. Code work gets its own branch in Bitbucket and its own chat, tests first; support questions are answered in the master chat.',
        }),
      ),
      el(
        'div',
        { class: 'body' },
        checksBox,
        el('h3', { class: 'group', text: 'Name and team setups' }),
        el('p', { class: 'hint', text: 'Name this setup to reuse it. Shared setups live in OpenSearch: a colleague chooses one here and gets the same settings - with their own sign-ins.' }),
        sharedBox,
        el('h3', { class: 'group', text: 'Which issues' }),
        el('div', { class: 'row' }, el('span', { class: 'meta' }, el('b', { text: 'Jira project' }), projectName), projectInput),
        el('div', { class: 'row' }, el('span', { class: 'meta' }, el('b', { text: 'Whose issues' })), whoBox),
        el('div', { class: 'row stacked' }, el('span', { class: 'meta' }, el('b', { text: 'Ready for the agent when the status is' }), el('span', { text: 'Custom statuses work too.' })), statusChips, suggestions),
        el('div', { class: 'row' }, el('span', { class: 'meta' }, el('b', { text: 'More JQL' }), el('span', { text: 'Optional - labels, components.' })), extraJql),
        el('div', { class: 'row' }, el('span', { class: 'meta' }, el('b', { text: 'Check Jira every' })), pollBox),
        el('div', { class: 'row' }, el('span', { class: 'meta' }, el('b', { text: 'Work on at most' }), el('span', { text: 'Issues being assessed or worked on at the same time.' })), maxBox),
        el('div', { class: 'row stacked' }, el('span', { class: 'meta' }, el('span', { text: 'Jira is asked:' })), jql),
        el('h3', { class: 'group', text: 'Strategies' }),
        el('p', { class: 'hint', text: 'The master chat decides the kind of work from the issue itself. Choose the strategy each kind follows.' }),
        el('div', { class: 'ag-kind-head two' }, el('span', { text: 'Kind' }), el('span', { text: 'Strategy to follow' })),
        ...kindRows,
        el('div', { class: 'inline', style: 'margin-top: 8px' }, newStrategy, strategyNote),
        el('h3', { class: 'group', text: 'Skills' }),
        projectSkill.node,
        finalSkill.node,
        el('h3', { class: 'group', text: 'Jira statuses to move to' }),
        el('div', { class: 'ag-moves' }, el('label', {}, 'When work starts', moveInput('statusInProgress', 'In Progress')), el('label', {}, 'Needs information', moveInput('statusNeedsInfo', 'leave as it is')), onHub ? null : el('label', {}, 'Pull request open', moveInput('statusInReview', 'leave as it is')), el('label', {}, 'Done or answered', moveInput('statusDone', 'leave as it is'))),
        el('p', { class: 'hint', text: 'Moves after the start, and every comment, are proposed by the agent and asked of you first.' }),
        onHub ? null : el('h3', { class: 'group', text: 'Branches' }),
        onHub ? null : el('div', { class: 'row' }, el('span', { class: 'meta' }, el('b', { text: 'New branches start from' }), el('span', { text: 'bugfix/KEY-summary for bug fixes, feature/KEY-summary for the rest.' })), baseBranch),
        el('h3', { class: 'group', text: 'Token use' }),
        el('div', { class: 'row' }, el('span', { class: 'meta' }, el('b', { text: 'Total tokens' }), el('span', { text: 'A number field: everything the work took, specialists and sub-agents included.' })), tokenTotal),
        el('div', { class: 'row' }, el('span', { class: 'meta' }, el('b', { text: 'Detail by model and agent' }), el('span', { text: 'A text field: the detail as JSON - or, with OpenSearch in the project, the id of the full record there.' })), tokenDetail),
        el('p', { class: 'hint', text: 'Written with the done report, after you see the values.' }),
        el('h3', { class: 'group', text: 'Ready to turn on?' }),
        readyBox,
      ),
      el('footer', {}, off, el('span', { class: 'spacer' }), el('button', { class: 'secondary', text: 'Cancel', onclick: closeModal }), save),
    )
    renderShared()
    renderWho()
    renderStatuses()
    renderPoll()
    renderMax()
    renderStrategies()
    renderChecks()
    renderReady()

    modal.onCheck = (m) => {
      state.checks = m.checks
      if (m.checks?.ok !== true) state.setup = undefined
      renderChecks()
    }
    modal.onSetup = (m) => {
      state.setup = m
      if (!baseBranch.input.value && m.data?.bitbucket?.defaultBranch) {
        branchState.defaultBranch ??= m.data.bitbucket.defaultBranch
        baseBranch.input.placeholder = `${m.data.bitbucket.defaultBranch} (the default branch)`
      }
      for (const box of [projectInput, statusAdd, baseBranch, tokenTotal, tokenDetail, ...moveBoxes]) box.redraw()
      if (m.data?.jira?.ok && (onHub || m.data?.bitbucket?.ok)) requestVerify()
      renderChecks()
      renderStatuses()
      renderStrategies()
    }
    modal.onVerify = (m) => {
      if (state.verify?.for !== cfgText()) return
      state.verify = { for: state.verify.for, data: m.data, error: m.error }
      renderReady()
    }
    modal.onBranches = (m) => {
      branchState.list = Array.isArray(m.branches) ? m.branches : []
      branchState.defaultBranch = m.defaultBranch ?? branchState.defaultBranch
      baseBranch.redraw()
    }
    modal.onSkills = (m) => {
      projectSkill.onResults(m.query, m.data, m.error)
      finalSkill.onResults(m.query, m.data, m.error)
    }
    modal.onShared = (m) => {
      shareState.pending = false
      shareState.error = m.error
      shareState.note = m.data?.saved ? `Shared as "${m.data.saved}"${m.data.replaced ? ` - it replaced the one ${m.data.replaced} saved` : ''}. Colleagues see it here.` : undefined
      if (m.data?.saved) askShared('list')
      else if (m.data) shareState.data = m.data
      renderShared()
    }
    modal.onSkillCreated = (m) => (m.which === 'final' ? finalSkill : projectSkill).onCreated(m)
    modal.onSaved = (m) => {
      state.saving = false
      save.textContent = saved?.enabled ? 'Save' : 'Turn on'
      if (m.ok) {
        delete agenticDrafts[project.id]
        closeModal()
        notice(`Agentic workspace on for ${project.name}: watching ${cfg.jiraProject} every ${agEvery(cfg.pollSeconds)}. The first chat is the master chat.`)
        openAgenticBoard(project.id)
      } else {
        notice(m.error || 'The settings could not be saved.', 'error')
        refresh()
      }
    }
    refresh()
    agenticOp(project.id, 'check', cfg.jiraProject ? { jiraProject: cfg.jiraProject } : {})
    agenticOp(project.id, 'shared', { action: 'list' })
  })
}

function notice(text, level = 'info') {
  const node = el('div', { class: `notice ${level}`, text })
  $('#notices').append(node)
  setTimeout(() => node.remove(), level === 'error' ? 9000 : 5000)
}

// ─── Wiring ──────────────────────────────────────────────────────────────────

for (const id of ['#add', '#add-small', '#rail-add', '#empty-add']) $(id).addEventListener('click', openAdd)
$('#search').addEventListener('click', openSwitcher)
$('#settings-btn').addEventListener('click', openSettings)
$('#rail-settings').addEventListener('click', openSettings)
$('#credentials-btn').addEventListener('click', openCredentials)
$('#rail-credentials').addEventListener('click', openCredentials)
$('#monitoring-btn').addEventListener('click', openDashboard)
$('#rail-monitoring').addEventListener('click', openDashboard)
document.addEventListener('contextmenu', (e) => {
  // The browser's own menu (Reload, Inspect) has nothing for anyone here.
  if (!(e.target instanceof HTMLInputElement)) e.preventDefault()
})

send('ready')
