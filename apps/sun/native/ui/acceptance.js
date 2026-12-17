// Fire Code - a chat's acceptance tests, in a window of its own.
//
// Plain DOM like the shell. Talks to Rust through `window.ipc.postMessage` ({cmd, ...}); Rust answers through
// `window.__sun.receive`. Everything shown comes from the engine (acceptance.rs): which features exist, which result
// holds in this chat's folder and why, and what a run is doing. Nothing here decides a status.
'use strict'

const $ = (selector) => document.querySelector(selector)
const el = (tag, props = {}, ...children) => {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue
    if (key === 'class') node.className = value
    else if (key === 'text') node.textContent = value
    // Only ever this file's own icon markup, never text from a feature or a run.
    else if (key === 'html') node.innerHTML = value
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else if (key === 'style') node.style.cssText = value
    else node.setAttribute(key, value === true ? '' : value)
  }
  for (const child of children.flat()) if (child !== undefined && child !== null && child !== false) node.append(child)
  return node
}
const send = (cmd, args = {}) => window.ipc.postMessage(JSON.stringify({ cmd, ...args }))
/** `replaceChildren` without the absent ones: given `null` it would write the word "null". */
const put = (node, ...kids) => node.replaceChildren(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false))

const ICON = {
  run: '<path d="M5 3.25v9.5L12.75 8z"/>',
  stop: '<rect x="4" y="4" width="8" height="8" rx="1.5"/>',
  check: '<path d="m3.75 8.25 2.75 2.75 5.75-6"/>',
  cross: '<path d="M4.75 4.75l6.5 6.5M11.25 4.75l-6.5 6.5"/>',
  question: '<path d="M6 6a2 2 0 1 1 2.75 1.85C8.3 8.05 8 8.4 8 9v.5"/><circle cx="8" cy="11.9" r=".35"/>',
  dash: '<path d="M4.75 8h6.5"/>',
  stale: '<path d="M12.5 7.25A4.5 4.5 0 0 0 4.6 5"/><path d="M4.5 2.75V5.1h2.35"/><path d="M3.5 8.75A4.5 4.5 0 0 0 11.4 11"/><path d="M11.5 13.25V10.9H9.15"/>',
  clock: '<circle cx="8" cy="8" r="4.75"/><path d="M8 5.5V8l1.75 1"/>',
  chevron: '<path d="m6 4 4 4-4 4"/>',
  refresh: '<path d="M13 7.5A5 5 0 1 0 12 11"/><path d="M13 3.5v4h-4"/>',
  gear: '<circle cx="8" cy="8" r="2"/><path d="M8 1.75v1.5M8 12.75v1.5M14.25 8h-1.5M3.25 8h-1.5M12.4 3.6l-1.06 1.06M4.66 11.34 3.6 12.4M12.4 12.4l-1.06-1.06M4.66 4.66 3.6 3.6"/>',
  code: '<path d="m5.5 4.5-3.25 3.5 3.25 3.5M10.5 4.5l3.25 3.5-3.25 3.5"/>',
  copy: '<rect x="5.25" y="5.25" width="8" height="8.5" rx="1.25"/><path d="M10.75 5.25V3.5c0-.7-.55-1.25-1.25-1.25H3.5c-.7 0-1.25.55-1.25 1.25v6.25c0 .7.55 1.25 1.25 1.25h1.75"/>',
  flask: '<path d="M6.25 1.75h3.5M6.75 1.75v4L3 12.6c-.5.9.15 1.65 1.1 1.65h7.8c.95 0 1.6-.75 1.1-1.65L9.25 5.75v-4"/><path d="M4.6 9.75h6.8"/>',
  expand: '<path d="m4.5 6 3.5 3.5L11.5 6"/>',
  spark: '<path d="M8 2.25v2.5M8 11.25v2.5M2.25 8h2.5M11.25 8h2.5M4 4l1.6 1.6M10.4 10.4 12 12M4 12l1.6-1.6M10.4 5.6 12 4"/>',
  collapse: '<path d="m4.5 10 3.5-3.5 3.5 3.5"/>',
}
const svg = (name) => {
  const span = document.createElement('span')
  span.innerHTML = `<svg viewBox="0 0 16 16">${ICON[name]}</svg>`
  return span.firstChild
}

const STATUS_TEXT = {
  passed: 'Passed',
  failed: 'Failed',
  error: 'Could not run',
  undefined: 'Step not defined',
  stale: 'Needs a run',
  notRun: 'Not run yet',
  untested: 'Did not run',
  skipped: 'Skipped',
  queued: 'Queued',
  running: 'Running',
}
const ST_ICON = { passed: 'check', failed: 'cross', error: 'cross', undefined: 'question', stale: 'stale', skipped: 'dash', queued: 'clock' }
function stIcon(status, small = false, title) {
  const s = status ?? 'notRun'
  const node = el('span', { class: `st st-${s}${small ? ' small' : ''}`, title: title ?? STATUS_TEXT[s] ?? s, role: 'img', 'aria-label': title ?? STATUS_TEXT[s] ?? s })
  if (ST_ICON[s]) node.append(svg(ST_ICON[s]))
  return node
}

const state = {
  view: undefined,
  running: undefined,
  selected: undefined,
  filter: 'all',
  search: '',
  tab: 'scenarios',
  /** Scenario cards the user opened or closed, by `path:line` -> true/false. Unset: failed ones open. */
  open: {},
  /** An outline's chosen example row, by `path:line`. */
  picked: {},
  sources: {},
  logs: {},
  target: undefined,
  sheet: undefined,
  unavailable: undefined,
  dismissed: {},
  /** How the list is grouped, outermost first (asked for: group by category, by hand, and on several levels). */
  groupBy: readStored('acc-group-by', ['folder']),
  /** Group headings the user folded, by their full path. */
  folded: new Set(readStored('acc-folded', [])),
  /** A Clear button waiting for its second press: 'all' or a feature path. */
  confirmClear: undefined,
  /** The chat's agent fixing tests that could not run: which, which attempt, and what it is doing. */
  fixing: undefined,
  /** What the last fix came to, until dismissed. */
  fixResult: undefined,
}

function readStored(name, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(name) ?? 'null')
    return Array.isArray(value) ? value : fallback
  } catch {
    return fallback
  }
}
function store(name, value) {
  try {
    localStorage.setItem(name, JSON.stringify(value))
  } catch {
    // A window without storage keeps the choice until it closes.
  }
}

/** Two presses clear: the first arms the button for four seconds and says what will go. */
function clearButton(target, label, small) {
  const armed = state.confirmClear === target
  return el(
    'button',
    {
      class: `btn${small ? ' small' : ''}${armed ? ' danger' : ''}`,
      disabled: state.running ? true : undefined,
      title: state.running
        ? 'Stop the run first'
        : target === 'all'
          ? 'Forget every result of every feature in this codebase - every chat of it sees them go. The feature files are not touched.'
          : 'Forget this feature’s results - in every chat of this codebase. The feature file is not touched.',
      onclick: () => {
        if (!armed) {
          state.confirmClear = target
          setTimeout(() => state.confirmClear === target && ((state.confirmClear = undefined), render(), state.sheet && renderSheet()), 4000)
          render()
          if (state.sheet) renderSheet()
          return
        }
        state.confirmClear = undefined
        send(target === 'all' ? 'forgetAll' : 'forget', target === 'all' ? {} : { path: target })
      },
    },
    armed ? 'Press again to clear' : label,
  )
}

// ─── Appearance ─────────────────────────────────────────────────────────────

const darkQuery = matchMedia('(prefers-color-scheme: dark)')
const validHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const mix = (hex, target, amount) => {
  const t = target === 'white' ? 255 : 0
  return '#' + rgb(hex).map((c) => Math.round(c + (t - c) * amount).toString(16).padStart(2, '0')).join('')
}
let appearance = { theme: 'system', accent: '#f26b1d' }
function applyAppearance(next) {
  if (next !== undefined) appearance = { ...appearance, ...next }
  const accent = validHex(appearance.accent) ? appearance.accent : '#f26b1d'
  const dark = appearance.theme === 'dark' || (appearance.theme !== 'light' && darkQuery.matches)
  const root = document.documentElement
  root.classList.toggle('dark', dark)
  const base = dark ? mix(accent, 'white', 0.18) : accent
  const [r, g, b] = rgb(base)
  root.style.setProperty('--accent', base)
  root.style.setProperty('--accent-strong', dark ? mix(accent, 'white', 0.3) : mix(accent, 'black', 0.1))
  root.style.setProperty('--accent-soft', `rgba(${r}, ${g}, ${b}, ${dark ? 0.16 : 0.13})`)
}
darkQuery.addEventListener('change', () => applyAppearance())

// ─── Helpers ────────────────────────────────────────────────────────────────

function ago(ms) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86400)} d ago`
}
function duration(ms) {
  if (ms === undefined || ms === null) return ''
  if (ms < 1000) return `${ms} ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`
  return `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`
}
const fileName = (path) => path.split('/').pop()
const folderOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')

let noticeTimer
function notice(text, level = 'info') {
  const n = $('#a-notice')
  n.onclick = () => (n.hidden = true)
  n.title = 'Click to close'
  n.textContent = text
  n.className = `a-notice${level === 'error' ? ' error' : ''}`
  n.hidden = false
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => (n.hidden = true), level === 'error' ? 9000 : 4000)
}

function copyText(text) {
  const area = el('textarea', { style: 'position:fixed;left:-9999px' })
  area.value = text
  document.body.append(area)
  area.select()
  try {
    document.execCommand('copy')
    notice('Copied.')
  } catch {
    navigator.clipboard?.writeText(text)
  }
  area.remove()
}

/** A step's words, with quoted values, <placeholders> and numbers picked out. */
function stepWords(text) {
  const parts = []
  const re = /("[^"]*"|'[^']*'|<[^>\s]+>|\b\d+(?:\.\d+)?\b)/g
  let last = 0
  for (const m of text.matchAll(re)) {
    if (m.index > last) parts.push(text.slice(last, m.index))
    const t = m[0]
    parts.push(el('span', { class: t.startsWith('<') ? 'hl-param' : /^\d/.test(t) ? 'hl-number' : 'hl-string', text: t }))
    last = m.index + t.length
  }
  if (last < text.length) parts.push(text.slice(last))
  return parts
}

// ─── What the engine said, read for display ─────────────────────────────────

const features = () => state.view?.features ?? []

/** A feature's status as shown: the engine's, or what the run is doing to it now. */
function liveStatus(f) {
  const r = state.running
  if (r) {
    if (r.current.includes(f.path)) return 'running'
    if (r.items.includes(f.path) && !r.done.some((d) => d.path === f.path)) return 'queued'
  }
  if (f.status === 'partial') return f.result?.status === 'failed' ? 'failed' : 'passed'
  return f.status
}
/** Could not run for a technical reason (the engine says why) - the tests, not the behaviour, need fixing. */
const cannotRun = (f) => Boolean(f.result?.technical) && ['failed', 'error'].includes(f.status)
const fixRequest = (list) => list.map((f) => ({ path: f.path, reason: f.result.technical }))
const isFailing = (f) => ['failed', 'error'].includes(f.status) || (f.status === 'partial' && f.result?.status === 'failed')
const needsRun = (f) => f.status === 'stale' || f.status === 'notRun'
const FILTERS = [
  ['all', 'All', () => true],
  ['failing', 'Failing', isFailing],
  ['run', 'Needs a run', needsRun],
  ['passing', 'Passing', (f) => f.status === 'passed'],
]

function matchesSearch(f) {
  const q = state.search.trim().toLowerCase()
  if (!q) return true
  const hay = [f.name, f.path, ...(f.tags ?? []), ...f.scenarios.flatMap((s) => [s.name, ...(s.tags ?? [])])].join('\n').toLowerCase()
  return q.split(/\s+/).every((w) => hay.includes(w))
}
function visible() {
  const test = FILTERS.find(([id]) => id === state.filter)?.[2] ?? (() => true)
  return features().filter((f) => test(f) && matchesSearch(f))
}
const selectedFeature = () => features().find((f) => f.path === state.selected)

/** A scenario's run for display: an outline's chosen row, else the one result. */
function runOf(f, s) {
  if (!s.outline) return s.runs[0]
  const key = `${f.path}:${s.line}`
  const picked = state.picked[key]
  return s.runs.find((r) => r.line === picked) ?? s.runs.find((r) => ['failed', 'undefined'].includes(r.status)) ?? s.runs[0]
}
const isOpen = (f, s) => {
  const v = state.open[`${f.path}:${s.line}`]
  return v ?? ['failed', 'undefined'].includes(s.status)
}

// ─── Header ─────────────────────────────────────────────────────────────────

function renderHeader() {
  const v = state.view
  const chat = v?.chat
  const list = features()
  const failing = list.filter(isFailing)
  const toRun = list.filter(needsRun)
  const running = state.running
  const chatChip = $('#a-chat')
  if (chat) {
    chatChip.textContent = chat.isMain ? `${chat.name} · ${chat.branch} (main)` : `${chat.name} · ${chat.branch || 'no branch'}`
    chatChip.className = `a-chat${chat.isMain ? ' main' : ''}`
  }
  const orb = $('#a-orb')
  orb.className = `orb st-${running ? 'running' : failing.length ? 'failed' : toRun.length ? 'stale' : list.length ? 'passed' : 'notRun'}`
  $('#a-sub').textContent = !v
    ? 'Reading the feature files…'
    : chat.isMain
      ? `The main branch: it runs every feature, and branch chats reuse its results where their code is the same. ${chat.commit ? `At ${chat.commit}.` : ''}`
      : `Reuses results from ${chat.defaultBranch && chat.defaultBranch !== 'main' ? chat.defaultBranch : 'main'} wherever this branch's code is the same; only features whose code changed here need a run.${chat.commit ? ` At ${chat.commit}.` : ''}`

  const counts = { failing: failing.length, run: toRun.length, passing: list.filter((f) => f.status === 'passed').length }
  put(
    $('#a-totals'),
    list.length === 0
      ? null
      : [
          totalPill('failing', 'failed', counts.failing, 'failing'),
          totalPill('run', 'stale', counts.run, 'need a run'),
          totalPill('passing', 'passed', counts.passing, 'passing'),
        ],
  )

  const actions = []
  const broken = list.filter(cannotRun)
  if (running || state.fixing) {
    actions.push(el('button', { class: 'btn danger', title: running ? 'Stop the run' : 'Stop waiting for the agent’s fix', onclick: () => send('stop') }, svg('stop'), 'Stop'))
  } else if (list.length > 0) {
    const all = list.map((f) => ({ path: f.path }))
    const changed = toRun.map((f) => ({ path: f.path }))
    const blocked = v.probe && !v.probe.behave ? (v.probe.error ?? 'behave is not installed.') : undefined
    if (chat.isMain) {
      // Some features already have a result for this code: the rest are what is left to do (asked for).
      const someDone = toRun.length > 0 && toRun.length < list.length
      if (someDone) {
        actions.push(
          el(
            'button',
            { class: 'btn primary', disabled: Boolean(blocked), title: blocked ?? 'Run only the features with no result for this code - never run, or code they run changed. Results already here are kept.', onclick: () => run(changed) },
            svg('run'),
            `Run what's left (${toRun.length})`,
          ),
        )
      }
      actions.push(el('button', { class: `btn${someDone ? '' : ' primary'}`, disabled: Boolean(blocked), title: blocked ?? 'Run every feature here; branch chats reuse these results', onclick: () => run(all) }, someDone ? null : svg('run'), `Run all (${list.length})`))
      if (failing.length) actions.push(el('button', { class: 'btn', disabled: Boolean(blocked), title: blocked, onclick: () => run(failing.map((f) => ({ path: f.path }))) }, `Run failing (${failing.length})`))
    } else {
      actions.push(
        el(
          'button',
          {
            class: 'btn primary',
            disabled: Boolean(blocked) || changed.length === 0,
            title: blocked ?? (changed.length === 0 ? 'Nothing here needs a run: every result holds for this code.' : 'Run only the features whose code changed in this branch, or never ran'),
            onclick: () => run(changed),
          },
          svg('run'),
          `Run what changed (${changed.length})`,
        ),
      )
      if (failing.length) actions.push(el('button', { class: 'btn', disabled: Boolean(blocked), title: blocked, onclick: () => run(failing.map((f) => ({ path: f.path }))) }, `Run failing (${failing.length})`))
      actions.push(el('button', { class: 'btn', disabled: Boolean(blocked), title: blocked ?? 'Run every feature in this branch', onclick: () => run(all) }, 'Run all'))
    }
  }
  if (broken.length && !running && !state.fixing) {
    actions.push(
      el(
        'button',
        {
          class: 'btn',
          title: `${broken.length} feature(s) could not run for a technical reason (a missing step definition, an import or a hook failing). Ask this chat's agent to fix the tests - never the application - then they run again.`,
          onclick: () => send('fix', { features: fixRequest(broken) }),
        },
        svg('spark'),
        `Fix ${broken.length} that can't run`,
      ),
    )
  }
  if (list.length > 1 && v.settings) actions.push(atOnce(v.settings))
  if (list.length > 0 && !chat.isMain) {
    actions.push(
      el(
        'button',
        {
          class: 'btn',
          title: 'Put a question in this chat: which features could this branch’s changes affect beyond what coverage recorded (shared libraries, config, SQL, data)?',
          onclick: () => send('askAgent', { features: list.map((f) => ({ path: f.path, name: f.name, status: f.status })) }),
        },
        svg('spark'),
        'Ask the agent',
      ),
    )
  }
  actions.push(el('button', { class: 'icon-btn', title: 'Look again (Fire Code also looks every 15 seconds)', 'aria-label': 'Refresh', onclick: () => send('refresh') }, svg('refresh')))
  actions.push(el('button', { class: 'icon-btn', title: 'Settings: Python, behave arguments, parallel runs', 'aria-label': 'Settings', onclick: openSettings }, svg('gear')))
  put($('#a-actions'), actions)
}

/** How many features run at once, changed right here: the setting that makes a bulk run finish sooner. */
function atOnce(settings) {
  const current = settings.parallel ?? 1
  const choices = [...new Set([1, 2, 3, 4, 6, 8, 12, 16, current])].sort((a, b) => a - b)
  const select = el(
    'select',
    {
      'aria-label': 'Features run at once',
      disabled: state.running ? true : undefined,
      onchange: (e) => send('saveSettings', { settings: { ...settings, parallel: Number(e.target.value) } }),
    },
    choices.map((n) => el('option', { value: String(n), selected: n === current ? true : undefined }, String(n))),
  )
  return el(
    'label',
    {
      class: 'at-once',
      title: 'Features run at the same time, each in its own process, the longest first. More finishes sooner - if the tests share no database, files or ports. Tag a feature @serial and it runs on its own, after the others.',
    },
    'At once',
    select,
  )
}

function totalPill(filter, status, n, label) {
  return el(
    'button',
    {
      class: `total${state.filter === filter ? ' on' : ''}`,
      title: state.filter === filter ? 'Show all features' : `Show only the features that are ${label}`,
      onclick: () => {
        state.filter = state.filter === filter ? 'all' : filter
        render()
      },
    },
    stIcon(status, true),
    String(n),
    el('span', { class: 'label', text: label }),
  )
}

function run(items) {
  if (items.length === 0) return
  send('run', { items })
}

const FIX_STATE = {
  preparing: 'getting the request ready',
  waiting: 'waiting for the chat to finish what it is doing',
  working: 'working in the chat - approve its changes there',
  checking: 'checking what it changed',
}

function renderProgress() {
  const box = $('#a-progress')
  const r = state.running
  const fix = state.fixing
  if (!r && fix) {
    box.hidden = false
    put(
      box,
      stIcon('running', true),
      el('strong', { text: `The agent is fixing ${fix.features.length} feature${fix.features.length === 1 ? '' : 's'} that could not run` }),
      el('span', { class: 'muted', text: `attempt ${fix.attempt} of ${fix.max}` }),
      el('span', { class: 'now', text: FIX_STATE[fix.state] ?? fix.state }),
    )
    return
  }
  if (!r) {
    box.hidden = true
    return
  }
  box.hidden = false
  const done = r.done.length
  const total = r.items.length
  const failed = r.done.filter((d) => d.status === 'failed' || d.status === 'error').length
  put(
    box,
    stIcon('running', true),
    el('strong', { text: `Running ${Math.min(done + 1, total)} of ${total}` }),
    failed ? el('span', { style: 'color: var(--st-failed); font-weight: 600', text: `${failed} failed so far` }) : null,
    el('span', { class: 'now', text: r.current.map(fileName).join(', ') }),
    el('div', { class: 'bar' }, el('span', { style: `width: ${total ? Math.round((done / total) * 100) : 0}%` })),
  )
}

function renderBanner() {
  const box = $('#a-banner')
  const v = state.view
  const probe = v?.probe
  let content
  let kind = ''
  if (probe && !probe.behave) {
    kind = 'error'
    content = [el('strong', { text: 'behave cannot run here. ' }), probe.error ?? '', ' ', el('button', { class: 'btn small', onclick: openSettings }, 'Choose the Python')]
  } else if (probe && v.settings.coverage && !probe.coverage && !state.dismissed.coverage) {
    content = [
      el('span', {}, el('strong', { text: 'coverage is not installed ' }), `in ${v.python}, so which features a change affects is decided from their step definitions and imports only - less exact. Install it there (`, el('code', { text: 'pip install coverage' }), ') and the next runs record exactly what each feature uses.'),
      el('button', { class: 'icon-btn', title: 'Hide', 'aria-label': 'Hide', onclick: () => ((state.dismissed.coverage = true), renderBanner()) }, svg('cross')),
    ]
  }
  box.hidden = content === undefined
  box.className = `a-banner${kind ? ` ${kind}` : ''}`
  if (content) put(box, content)
  renderNotes()
}

/** Below the banner: what the agent's fix came to, and a run that did not finish (Fire Code closed in the middle). */
function renderNotes() {
  const box = $('#a-notes')
  const notes = []
  const result = state.fixResult
  if (result) {
    const outside = result.outside ?? []
    notes.push(
      el(
        'div',
        { class: `a-banner${result.ok ? '' : ' error'}` },
        el(
          'div',
          { class: 'grow' },
          el('strong', { text: result.ok ? `The agent fixed the tests${result.changed ? ` (${result.changed} file${result.changed === 1 ? '' : 's'})` : ''} - they run again. ` : 'The tests were not fixed. ' }),
          outside.length
            ? el('div', { class: 'fix-outside' }, el('strong', { text: 'It also changed files that are not tests - check them in the chat: ' }), outside.slice(0, 10).map((p) => el('code', { text: p })), outside.length > 10 ? ` and ${outside.length - 10} more` : '')
            : null,
          result.text ? el('details', {}, el('summary', { text: 'What the agent said' }), el('pre', { class: 'fix-text', text: result.text })) : null,
        ),
        el('button', { class: 'icon-btn', title: 'Hide', 'aria-label': 'Hide', onclick: () => ((state.fixResult = undefined), renderNotes()) }, svg('cross')),
      ),
    )
  }
  const left = state.view?.unfinished
  if (left && !state.running && !state.fixing) {
    notes.push(
      el(
        'div',
        { class: 'a-banner' },
        el('div', { class: 'grow' }, el('strong', { text: 'A run did not finish. ' }), `It started ${ago(left.startedAt)} with ${left.total} feature${left.total === 1 ? '' : 's'}; ${left.items.length} have no result from it yet. The rest keep their results.`),
        el('button', { class: 'btn small primary', onclick: () => run(left.items) }, svg('run'), `Finish it (${left.items.length})`),
      ),
    )
  }
  put(box, notes)
}

// ─── The list ───────────────────────────────────────────────────────────────

function renderFilters() {
  put(
    $('#a-filters'),
    FILTERS.map(([id, label, test]) =>
      el(
        'button',
        { class: `chip${state.filter === id ? ' on' : ''}`, role: 'tab', 'aria-selected': String(state.filter === id), onclick: () => ((state.filter = id), render()) },
        label,
        el('span', { class: 'n', text: String(features().filter(test).length) }),
      ),
    ),
  )
}

function sourceChip(f) {
  if (f.status === 'stale') return el('span', { class: 'source stale', title: 'The code this feature runs changed since its last result', text: 'changed' })
  if (!f.result) return null
  if (f.result.main && !state.view.chat.isMain) return el('span', { class: 'source main', title: `Result from main, ${ago(f.result.ranAt)} - this branch's code is the same for it`, text: 'from main' })
  return el('span', { class: 'source', title: `Ran ${ago(f.result.ranAt)}`, text: ago(f.result.ranAt) })
}

function renderList() {
  const list = visible()
  const box = $('#a-features')
  if (list.length === 0) {
    put(box, el('p', { class: 'muted', style: 'padding: 16px 10px; text-align: center', text: features().length ? 'No feature matches.' : '' }))
    return
  }
  const nodes = []
  const levels = state.groupBy.filter((by) => GROUP_BY.some(([id]) => id === by))
  // The features under one heading, grouped by the next level - each heading folds.
  const place = (items, depth, parentKey) => {
    if (depth >= levels.length) {
      for (const f of items) nodes.push(featureRow(f, depth))
      return
    }
    const groups = new Map()
    for (const f of items) {
      for (const path of groupPaths(f, levels[depth])) {
        // A path of several levels ("Payments / Refunds") is a heading inside a heading.
        const key = path.join(' / ')
        if (!groups.has(key)) groups.set(key, { path, items: [] })
        groups.get(key).items.push(f)
      }
    }
    const sorted = [...groups.values()].sort((a, b) => sortKey(a.path).localeCompare(sortKey(b.path)))
    const shownHeads = new Set()
    for (const g of sorted) {
      let hidden = false
      for (let i = 0; i < g.path.length; i++) {
        const key = `${parentKey}${depth}:${g.path.slice(0, i + 1).join(' / ')}`
        if (!shownHeads.has(key) && !hidden) {
          shownHeads.add(key)
          const all = sorted.filter((x) => x.path.slice(0, i + 1).join(' / ') === g.path.slice(0, i + 1).join(' / ')).flatMap((x) => x.items)
          nodes.push(groupHeading(key, g.path[i], depth + i, all))
        }
        if (state.folded.has(key)) hidden = true
      }
      if (!hidden) place(g.items, depth + 1, `${parentKey}${depth}:${g.path.join(' / ')}|`)
    }
  }
  place(list, 0, '')
  put(box, nodes)
}

/** The ways the list can be grouped. Folder was the only one; the rest were asked for. */
const GROUP_BY = [
  ['folder', 'Folder'],
  ['category', 'Category'],
  ['group', 'My groups'],
  ['tag', 'Tag'],
  ['status', 'Status'],
]
const NONE = '\u0000'
const sortKey = (path) => path.map((p) => (p === NONE ? '￿' : p.toLowerCase())).join('/')
const levelsOf = (text) => text.split('/').map((p) => p.trim()).filter(Boolean)

/** Where a feature sits for one grouping: one path (or several, for tags), each a list of levels. */
function groupPaths(f, by) {
  if (by === 'folder') return [[folderOf(f.path) || '(top)']]
  if (by === 'category') return [f.category ? levelsOf(f.category) : [NONE]]
  if (by === 'group') return [f.group ? levelsOf(f.group) : [NONE]]
  if (by === 'status') return [[STATUS_TEXT[liveStatus(f)] ?? liveStatus(f)]]
  const tags = (f.tags ?? []).filter((t) => !/^@category[:=]/i.test(t))
  return tags.length ? tags.map((t) => [t]) : [[NONE]]
}
const NONE_TEXT = { category: 'No category', group: 'Not in a group', tag: 'No tags' }

function groupHeading(key, label, depth, items) {
  const folded = state.folded.has(key)
  const by = state.groupBy[Number(key.split('|').pop().split(':')[0])] ?? 'folder'
  const failing = items.filter(isFailing).length
  return el(
    'button',
    {
      class: `group-title${folded ? ' folded' : ''}`,
      style: `padding-left: ${8 + depth * 14}px`,
      title: `${folded ? 'Show' : 'Hide'} these ${items.length} feature${items.length === 1 ? '' : 's'}`,
      'aria-expanded': String(!folded),
      onclick: () => {
        if (folded) state.folded.delete(key)
        else state.folded.add(key)
        store('acc-folded', [...state.folded])
        renderList()
      },
    },
    el('span', { class: 'chev' }, svg('chevron')),
    el('span', { class: 'g-name', text: label === NONE ? (NONE_TEXT[by] ?? '(none)') : label }),
    el('span', { class: 'g-count', text: failing ? `${failing} failing · ${items.length}` : String(items.length) }),
  )
}

/** The "Group by" levels above the list: each a choice, and a level can be added or removed. */
function renderGrouping() {
  const box = $('#a-grouping')
  if (!box) return
  const save = () => {
    store('acc-group-by', state.groupBy)
    renderGrouping()
    renderList()
  }
  const select = (value, i) => {
    const s = el(
      'select',
      { 'aria-label': i === 0 ? 'Group by' : `Then by (level ${i + 1})` },
      ...GROUP_BY.filter(([id]) => id === value || !state.groupBy.includes(id)).map(([id, label]) => el('option', { value: id, text: label, selected: id === value ? true : undefined })),
    )
    s.addEventListener('change', () => {
      state.groupBy[i] = s.value
      save()
    })
    return s
  }
  put(
    box,
    el('span', { class: 'g-label', text: 'Group by' }),
    state.groupBy.length === 0 ? el('span', { class: 'muted', text: 'nothing' }) : null,
    ...state.groupBy.flatMap((value, i) => [
      i > 0 ? el('span', { class: 'g-label', text: 'then' }) : null,
      select(value, i),
      el('button', { class: 'icon-btn tiny', title: 'Remove this level', 'aria-label': 'Remove this level', onclick: () => (state.groupBy.splice(i, 1), save()) }, svg('cross')),
    ]),
    state.groupBy.length < 3
      ? el('button', { class: 'btn small', title: 'Group the groups again, by something else', onclick: () => (state.groupBy.push(GROUP_BY.find(([id]) => !state.groupBy.includes(id))[0]), save()) }, state.groupBy.length === 0 ? 'Group' : '+ level')
      : null,
  )
}

function featureRow(f, depth) {
  const status = liveStatus(f)
  const scenarioStatuses = f.scenarios.flatMap((s) => (s.outline && s.runs.length ? s.runs.map((r) => r.status) : [s.status ?? 'notRun']))
  return el(
    'button',
    {
      class: `feature-row${f.path === state.selected ? ' selected' : ''}`,
      style: depth > 1 ? `margin-left: ${(depth - 1) * 14}px` : undefined,
      role: 'option',
      'aria-selected': String(f.path === state.selected),
      'data-path': f.path,
      title: 'Right-click to put it in a group',
      onclick: () => select(f.path),
      oncontextmenu: (e) => {
        e.preventDefault()
        select(f.path)
        openGroupSheet([f.path])
      },
    },
    stIcon(status),
    el(
      'div',
      { style: 'min-width: 0' },
      el('div', { class: 'name', title: f.name, text: f.name }),
      el(
        'div',
        { class: 'meta' },
        el('span', { class: 'file', text: fileName(f.path) }),
        el('span', { text: `· ${f.scenarios.length} scenario${f.scenarios.length === 1 ? '' : 's'}` }),
        f.category && !state.groupBy.includes('category') ? el('span', { class: 'cat-chip', title: `Category: ${f.category}`, text: f.category }) : null,
        f.group && !state.groupBy.includes('group') ? el('span', { class: 'cat-chip mine', title: `My group: ${f.group}`, text: f.group }) : null,
        sourceChip(f),
        cannotRun(f) ? el('span', { class: 'source technical', title: `Could not run: ${f.result.technical}`, text: 'can’t run' }) : null,
      ),
      el(
        'div',
        { class: `segments${f.status === 'stale' ? ' dim' : ''}`, title: scenarioSummary(scenarioStatuses) },
        scenarioStatuses.slice(0, 40).map((s) => el('span', { class: `st-${s}` })),
      ),
    ),
    el('span', {
      class: 'icon-btn run',
      role: 'button',
      title: state.running ? 'Wait for the current run to finish' : `Run ${fileName(f.path)}`,
      'aria-label': `Run ${f.name}`,
      html: `<svg viewBox="0 0 16 16">${ICON.run}</svg>`,
      onclick: (e) => {
        e.stopPropagation()
        if (!state.running) run([{ path: f.path }])
      },
    }),
  )
}

function scenarioSummary(statuses) {
  const n = (s) => statuses.filter((x) => x === s).length
  const parts = [['passed', 'passed'], ['failed', 'failed'], ['undefined', 'undefined'], ['skipped', 'skipped']].filter(([s]) => n(s)).map(([s, w]) => `${n(s)} ${w}`)
  return parts.length ? parts.join(', ') : 'No results'
}

function select(path) {
  if (state.selected !== path) {
    state.selected = path
    state.target = undefined
  }
  render()
  const row = $(`.feature-row[data-path="${CSS.escape(path)}"]`)
  row?.scrollIntoView({ block: 'nearest' })
  // A failed feature opens at its first failure.
  const first = document.querySelector('.scenario.st-failed, .scenario.st-undefined')
  if (first && state.tab === 'scenarios') first.scrollIntoView({ block: 'nearest' })
}

// ─── The chosen feature ─────────────────────────────────────────────────────

function renderDetail() {
  const box = $('#a-detail')
  const f = selectedFeature()
  if (!f) {
    put(box, el('p', { class: 'muted', style: 'padding: 30px; text-align: center', text: features().length ? 'Choose a feature.' : '' }))
    return
  }
  const status = liveStatus(f)
  const r = f.result
  const head = el(
    'div',
    { class: 'd-head' },
    stIcon(status),
    el(
      'div',
      { class: 'grow' },
      el('h2', { text: f.name }),
      el('div', { class: 'd-path', text: f.path }),
      f.tags.length ? el('div', { class: 'tags' }, f.tags.map((t) => el('span', { class: 'tag', text: t }))) : null,
      f.category || f.group
        ? el(
            'div',
            { class: 'tags' },
            f.category ? el('span', { class: 'cat-chip', title: 'From the feature file: a "# category:" comment or an @category: tag', text: `Category: ${f.category}` }) : null,
            f.group ? el('span', { class: 'cat-chip mine', title: 'Your group, set in this window', text: `My group: ${f.group}` }) : null,
          )
        : null,
    ),
    el(
      'div',
      { class: 'buttons' },
      el('button', { class: 'btn primary small', disabled: Boolean(state.running), title: state.running ? 'Wait for the current run to finish' : 'Run every scenario of this feature', onclick: () => run([{ path: f.path }]) }, svg('run'), 'Run feature'),
      el('button', { class: 'btn small', title: 'Open the feature file in VS Code', onclick: () => send('openFile', { path: f.path, line: f.line || 1 }) }, svg('code'), 'Open'),
      el('button', { class: 'btn small', title: 'Put this feature in a group of your own - groups can have levels, like Team A / Sprint 3', onclick: () => openGroupSheet([f.path]) }, 'Group…'),
      r ? clearButton(f.path, 'Clear results', true) : null,
    ),
  )

  const sourceLine = r
    ? el(
        'div',
        { class: 'd-source' },
        el('strong', { text: STATUS_TEXT[status] ?? status }),
        el('span', { class: 'sep', text: '·' }),
        el('span', { text: r.main ? (state.view.chat.isMain ? `Ran here on main ${ago(r.ranAt)}` : `From main, ${ago(r.ranAt)}`) : r.here ? `Ran in this branch ${ago(r.ranAt)}` : `From ${r.branch || r.chat}, ${ago(r.ranAt)}` }),
        r.commit ? el('span', { class: 'sep', text: '·' }) : null,
        r.commit ? el('code', { text: r.commit }) : null,
        el('span', { class: 'sep', text: '·' }),
        el('span', { text: duration(r.durationMs) }),
        el('span', { class: 'sep', text: '·' }),
        el('span', { title: r.mapping === 'coverage' ? 'What it depends on was recorded with coverage while it ran' : 'What it depends on was worked out from its step definitions and their imports', text: r.mapping === 'coverage' ? 'mapped by coverage' : 'mapped by steps' }),
        r.partial ? el('span', { class: 'source', text: 'only some scenarios ran on this code' }) : null,
      )
    : null

  const callouts = []
  if (cannotRun(f)) {
    callouts.push(
      el(
        'div',
        { class: 'callout failed' },
        el('div', { class: 'title' }, stIcon('error', true), 'The test could not run - a problem with the test, not the behaviour it checks'),
        el('div', { class: 'hint', text: f.result.technical }),
        el(
          'div',
          { style: 'margin-top: 8px' },
          el(
            'button',
            { class: 'btn small', disabled: Boolean(state.running || state.fixing), title: 'Ask this chat’s agent to fix the test (never the application), then run it again', onclick: () => send('fix', { features: fixRequest([f]) }) },
            svg('spark'),
            'Ask the agent to fix it',
          ),
        ),
      ),
    )
  }
  if (f.status === 'stale') {
    callouts.push(
      el(
        'div',
        { class: 'callout stale' },
        el('div', { class: 'title' }, stIcon('stale', true), 'Needs a run: code this feature runs has changed since the result below'),
        el(
          'ul',
          {},
          f.changes.slice(0, 12).map((c) => el('li', {}, el('code', { text: c.path }), el('span', { class: 'why', text: c.why === 'new' ? 'newly used' : c.why }))),
          f.changes.length > 12 ? el('li', { class: 'muted', text: `and ${f.changes.length - 12} more` }) : null,
        ),
        el('div', { style: 'margin-top: 8px' }, el('button', { class: 'btn small primary', disabled: Boolean(state.running), onclick: () => run([{ path: f.path }]) }, svg('run'), 'Run it now')),
      ),
    )
  } else if (f.status === 'notRun') {
    callouts.push(el('div', { class: 'callout info' }, el('div', { class: 'title' }, stIcon('notRun', true), state.view.chat.isMain ? 'Not run yet.' : 'Not run yet - main has no result for it either.'), el('div', { class: 'hint', text: 'Run it, and its scenarios, steps and failures show here.' })))
  }
  if (r?.error) {
    callouts.push(
      el(
        'div',
        { class: 'callout failed' },
        el('div', { class: 'title' }, stIcon('failed', true), r.status === 'error' ? 'behave gave no results' : 'The run had a problem'),
        el('pre', { class: 'error', style: 'margin-top: 8px', text: r.error }),
        // Reported: this stayed with no way to get rid of it. Clearing forgets the result it belongs to.
        el('div', { style: 'margin-top: 8px' }, clearButton(f.path, 'Clear this result', true)),
      ),
    )
  }
  if (f.undefined.length) {
    callouts.push(
      el(
        'div',
        { class: 'callout info' },
        el('div', { class: 'title' }, stIcon('undefined', true), `${f.undefined.length} step${f.undefined.length === 1 ? ' has' : 's have'} no step definition that matches`),
        el('ul', {}, f.undefined.slice(0, 8).map((u) => el('li', {}, el('a', { href: '#', onclick: (e) => (e.preventDefault(), showLine(u.line)) }, `line ${u.line}`), ': ', el('code', { text: u.text })))),
        el('div', { class: 'hint', text: 'Read from the steps folder before running - behave has the last word.' }),
      ),
    )
  }
  for (const p of f.problems) callouts.push(el('div', { class: 'callout info', text: p }))

  const tabs = [
    ['scenarios', 'Scenarios', f.scenarios.length],
    ['file', 'Feature file'],
    ['depends', 'Depends on', f.depends.length],
    ['output', 'Output'],
  ]
  const tabBar = el(
    'div',
    { class: 'tabs', role: 'tablist' },
    tabs.map(([id, label, count]) =>
      el('button', { class: state.tab === id ? 'on' : '', role: 'tab', 'aria-selected': String(state.tab === id), onclick: () => ((state.tab = id), renderDetail()) }, label, count !== undefined ? el('span', { class: 'count', text: String(count) }) : null),
    ),
  )

  let body
  if (state.tab === 'file') body = fileTab(f)
  else if (state.tab === 'depends') body = dependsTab(f)
  else if (state.tab === 'output') body = outputTab(f)
  else body = scenariosTab(f)

  put(box, head, f.description ? el('p', { class: 'd-desc', text: f.description }) : null, sourceLine, callouts, tabBar, body)
  if (state.tab === 'file' && state.target) {
    const line = box.querySelector(`.src-line[data-line="${state.target}"]`)
    line?.scrollIntoView({ block: 'center' })
  }
}

function showLine(line) {
  state.tab = 'file'
  state.target = line
  renderDetail()
}

function stepRow(step, result, opts = {}) {
  const status = result?.status ?? (opts.stale ? undefined : 'notRun')
  const failed = ['failed', 'undefined'].includes(result?.status)
  return el(
    'li',
    { class: `step${result ? ` st-${result.status}` : ''}${opts.background ? ' bg' : ''}` },
    stIcon(result ? status : 'notRun', true, result ? STATUS_TEXT[status] : 'No result'),
    el('div', { class: 'words' }, el('span', { class: 'kw', text: `${step.keyword} ` }), stepWords(opts.text ?? step.text), opts.background ? el('span', { class: 'bg-label', text: 'background' }) : null),
    el('span', { class: 'dur', text: result && result.durationMs > 0 ? duration(result.durationMs) : '' }),
    failed && result.error
      ? el('div', { class: 'error' }, el('button', { class: 'icon-btn copy', title: 'Copy the error', 'aria-label': 'Copy the error', onclick: () => copyText(result.error) }, svg('copy')), result.error)
      : null,
    failed && !result.error && result.status === 'undefined' ? el('div', { class: 'error', text: 'No step definition matches this step.' }) : null,
  )
}

function scenariosTab(f) {
  const stale = f.status === 'stale'
  const nodes = []
  nodes.push(
    el(
      'div',
      { class: 'expand-all' },
      stale ? el('span', { class: 'muted', style: 'margin-right: auto; font-size: 12px', text: 'Results from before the change.' }) : null,
      el('button', { class: 'btn small', onclick: () => setAllOpen(f, true) }, svg('expand'), 'Expand all'),
      el('button', { class: 'btn small', onclick: () => setAllOpen(f, false) }, svg('collapse'), 'Collapse all'),
    ),
  )
  if (f.background.length) {
    const first = f.scenarios.flatMap((s) => s.runs).find((r) => r.steps.some((st) => st.background))
    const bgResults = first ? first.steps.filter((st) => st.background) : []
    const bgStatus = bgResults.length ? (bgResults.some((s) => s.status === 'failed') ? 'failed' : bgResults.every((s) => s.status === 'passed') ? 'passed' : 'skipped') : undefined
    const key = `${f.path}:bg`
    const open = state.open[key] ?? bgStatus === 'failed'
    nodes.push(
      el(
        'div',
        { class: `scenario${open ? ' open' : ''}${bgStatus ? ` st-${bgStatus}` : ''}` },
        el(
          'button',
          { class: 's-head', 'aria-expanded': String(open), onclick: () => ((state.open[key] = !open), renderDetail()) },
          el('span', { class: 'chev' }, svg('chevron')),
          stIcon(bgStatus ?? 'notRun'),
          el('div', { class: 's-name' }, el('span', { class: 'kw', text: 'Background:' }), el('span', { class: 'text muted', text: 'runs before each scenario' })),
          el('span'),
          el('span'),
        ),
        el('div', { class: 's-body' }, el('ul', { class: 'steps' }, f.background.map((step) => stepRow(step, bgResults.find((r) => r.line === step.line), { stale })))),
      ),
    )
  }
  for (const s of f.scenarios) nodes.push(scenarioCard(f, s, stale))
  if (f.scenarios.length === 0) nodes.push(el('p', { class: 'muted', text: 'No scenarios in this file.' }))
  return el('div', {}, nodes)
}

function setAllOpen(f, open) {
  for (const s of f.scenarios) state.open[`${f.path}:${s.line}`] = open
  state.open[`${f.path}:bg`] = open
  renderDetail()
}

function scenarioCard(f, s, stale) {
  const key = `${f.path}:${s.line}`
  const open = isOpen(f, s)
  const result = runOf(f, s)
  const status = s.status ?? 'notRun'
  const dur = s.runs.reduce((t, r) => t + (r.durationMs ?? 0), 0)
  const results = result?.steps ?? []
  const bgFailed = results.filter((r) => r.background && ['failed', 'undefined'].includes(r.status))
  const textFor = (step) => {
    // An outline's step as that example row ran it.
    const ran = results.find((r) => r.line === step.line && !r.background)
    return s.outline && ran ? ran.name : step.text
  }
  const body = el(
    'div',
    { class: 's-body' },
    s.description ? el('p', { class: 'd-desc', style: 'margin: 6px 0', text: s.description }) : null,
    s.outline && result?.row ? el('div', { class: 'hint', style: 'margin: 4px 0 2px', text: `Showing the example row: ${result.row.join(' | ')}` }) : null,
    el(
      'ul',
      { class: 'steps' },
      bgFailed.map((r) => stepRow({ keyword: r.keyword, text: r.name }, r, { background: true })),
      s.steps.map((step) => stepRow(step, results.find((r) => r.line === step.line && !r.background), { text: textFor(step), stale })),
    ),
    !result && !stale ? el('div', { class: 'hint', text: 'Not run yet.' }) : null,
    result?.error && !results.some((r) => r.error) ? el('div', { class: 'error', text: result.error }) : null,
    s.outline ? examplesTable(f, s) : null,
  )
  return el(
    'div',
    { class: `scenario${open ? ' open' : ''} st-${status}`, 'data-line': String(s.line) },
    el(
      'button',
      {
        class: 's-head',
        'aria-expanded': String(open),
        onclick: () => {
          state.open[key] = !open
          renderDetail()
        },
      },
      el('span', { class: 'chev' }, svg('chevron')),
      stIcon(status),
      el(
        'div',
        { class: 's-name' },
        el('span', { class: 'kw', text: `${s.keyword}:` }),
        el('span', { class: 'text' }, stepWords(s.name)),
        el(
          'div',
          { class: 'sub' },
          s.tags.map((t) => el('span', { class: 'tag', text: t })),
          s.rule ? el('span', { text: `Rule: ${s.rule}` }) : null,
          s.outline ? el('span', { text: `${s.examples.reduce((n, e) => n + e.rows.length, 0)} examples · ${s.runs.filter((r) => r.status === 'passed').length} passed` }) : null,
          el('span', { text: `line ${s.line}` }),
        ),
      ),
      el('span', { class: 'dur', text: dur ? duration(dur) : '' }),
      el('span', {
        class: 'icon-btn run',
        role: 'button',
        title: state.running ? 'Wait for the current run to finish' : s.outline ? 'Run every example of this outline' : 'Run this scenario',
        'aria-label': `Run ${s.name}`,
        html: `<svg viewBox="0 0 16 16">${ICON.run}</svg>`,
        onclick: (e) => {
          e.stopPropagation()
          if (!state.running) run([{ path: f.path, line: s.line }])
        },
      }),
    ),
    body,
  )
}

function examplesTable(f, s) {
  const key = `${f.path}:${s.line}`
  const chosen = runOf(f, s)?.line
  return s.examples.map((ex) =>
    el(
      'div',
      { class: 'examples' },
      el('div', { class: 'ex-title' }, `Examples${ex.name ? `: ${ex.name}` : ''}`, ' ', ex.tags.map((t) => el('span', { class: 'tag', text: t }))),
      el(
        'table',
        { class: 'ex' },
        el('tr', {}, el('th', {}), ex.header.map((h) => el('th', { text: h })), el('th', {})),
        ex.rows.map((row) => {
          const ran = s.runs.find((r) => r.line === row.line)
          return el(
            'tr',
            {
              class: `row${row.line === chosen ? ' picked' : ''}`,
              title: 'Show this example row’s steps',
              onclick: () => {
                state.picked[key] = row.line
                state.open[key] = true
                renderDetail()
              },
            },
            el('td', { class: 'status' }, stIcon(ran?.status ?? 'notRun', true)),
            row.cells.map((c) => el('td', { text: c })),
            el(
              'td',
              {},
              el('span', {
                class: 'icon-btn run',
                role: 'button',
                title: 'Run this example row',
                html: `<svg viewBox="0 0 16 16">${ICON.run}</svg>`,
                onclick: (e) => {
                  e.stopPropagation()
                  if (!state.running) run([{ path: f.path, line: row.line }])
                },
              }),
            ),
          )
        }),
      ),
    ),
  )
}

// ─── Gherkin, highlighted ───────────────────────────────────────────────────

const BLOCK_WORDS = /^(\s*)(Feature|Rule|Background|Scenario Outline|Scenario Template|Scenario|Example|Examples|Scenarios)(:)(.*)$/
const STEP_WORDS = /^(\s*)(Given|When|Then|And|But|\*)(\s)(.*)$/

function inlineTokens(text) {
  const out = []
  const re = /("[^"]*"|<[^>\s]+>|\b\d+(?:\.\d+)?\b)/g
  let last = 0
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push(text.slice(last, m.index))
    out.push(el('span', { class: m[0].startsWith('<') ? 'g-param' : /^\d/.test(m[0]) ? 'g-num' : 'g-string', text: m[0] }))
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/** One line of a feature file as highlighted nodes; `doc` is the open doc string fence, carried between lines. */
function highlightLine(line, doc) {
  const trimmed = line.trim()
  if (doc.fence) {
    if (trimmed.startsWith(doc.fence)) doc.fence = undefined
    return [el('span', { class: 'g-doc', text: line })]
  }
  if (trimmed.startsWith('"""') || trimmed.startsWith('```')) {
    doc.fence = trimmed.slice(0, 3)
    return [el('span', { class: 'g-doc', text: line })]
  }
  if (trimmed.startsWith('#')) return [el('span', { class: 'g-comment', text: line })]
  if (trimmed.startsWith('@')) {
    const indent = line.slice(0, line.length - line.trimStart().length)
    return [indent, ...trimmed.split(/(\s+)/).map((t) => (t.startsWith('@') ? el('span', { class: 'g-tag', text: t }) : t))]
  }
  if (trimmed.startsWith('|')) {
    const indent = line.slice(0, line.length - line.trimStart().length)
    return [indent, ...trimmed.split(/(\|)/).map((t) => (t === '|' ? el('span', { class: 'g-table', text: t }) : t ? inlineTokens(t) : null)).flat()]
  }
  let m = BLOCK_WORDS.exec(line)
  if (m) return [m[1], el('span', { class: 'g-kw', text: m[2] + m[3] }), ...inlineTokens(m[4])]
  m = STEP_WORDS.exec(line)
  if (m) return [m[1], el('span', { class: 'g-step', text: m[2] }), m[3], ...inlineTokens(m[4])]
  return [line]
}

/** Status marks for the gutter: scenarios, steps (worst across an outline's rows), example rows, background. */
function lineMarks(f) {
  const marks = new Map()
  const rank = { failed: 4, undefined: 4, untested: 2, skipped: 1, passed: 0 }
  const note = (line, status) => {
    const was = marks.get(line)
    if (!was || (rank[status] ?? 0) > (rank[was] ?? 0)) marks.set(line, status)
  }
  for (const s of f.scenarios) {
    if (s.status) note(s.line, s.status)
    for (const r of s.runs) {
      if (s.outline) note(r.line, r.status)
      for (const st of r.steps) note(st.line, st.status)
    }
  }
  return marks
}

function fileTab(f) {
  const text = state.sources[f.path]
  if (text === undefined) {
    send('source', { path: f.path })
    return el('p', { class: 'muted', text: 'Reading the file…' })
  }
  const marks = f.status === 'stale' ? new Map() : lineMarks(f)
  const doc = {}
  const scenarioLines = new Set(f.scenarios.map((s) => s.line))
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  return el(
    'div',
    {},
    el(
      'div',
      { class: 'src-tools' },
      f.status === 'stale' ? el('span', { class: 'muted', style: 'margin-right: auto; font-size: 12px', text: 'Marks are hidden: the results are from before the change.' }) : null,
      el('button', { class: 'btn small', onclick: () => copyText(text) }, svg('copy'), 'Copy'),
      el('button', { class: 'btn small', onclick: () => send('openFile', { path: f.path, line: state.target ?? 1 }) }, svg('code'), 'Open in VS Code'),
    ),
    el(
      'div',
      { class: 'source-view', role: 'region', 'aria-label': `${f.path}, highlighted` },
      lines.map((line, i) => {
        const n = i + 1
        const mark = marks.get(n)
        return el(
          'div',
          {
            class: `src-line${state.target === n ? ' target' : ''}${mark === 'failed' || mark === 'undefined' ? ' failed-line' : ''}`,
            'data-line': String(n),
            title: scenarioLines.has(n) ? 'Show this scenario' : undefined,
            style: scenarioLines.has(n) ? 'cursor: pointer' : undefined,
            onclick: scenarioLines.has(n)
              ? () => {
                  state.tab = 'scenarios'
                  state.open[`${f.path}:${n}`] = true
                  renderDetail()
                  const card = document.querySelector(`.scenario[data-line="${n}"]`)
                  card?.scrollIntoView({ block: 'nearest' })
                  card?.classList.add('flash')
                }
              : undefined,
          },
          el('span', { class: 'mark' }, mark ? stIcon(mark, true) : null),
          el('span', { class: 'ln', text: String(n) }),
          el('span', {}, highlightLine(line, doc)),
        )
      }),
    ),
  )
}

function dependsTab(f) {
  const list = [...f.depends].sort((a, b) => (b.change ? 1 : 0) - (a.change ? 1 : 0) || a.path.localeCompare(b.path))
  return el(
    'div',
    {},
    el('p', { class: 'hint', style: 'margin: 0 0 10px', text: 'The files this feature’s result depends on. A change to any of them in a branch means the feature runs again there; a change anywhere else does not.' }),
    // No Python at all: say why rather than leave a list that looks complete (reported: only pyproject.toml and the feature).
    !list.some((d) => d.path.endsWith('.py'))
      ? el(
          'div',
          { class: 'callout info', style: 'margin-bottom: 10px' },
          el('div', { class: 'title' }, stIcon('undefined', true), 'No Python code is linked to this feature yet'),
          el('div', {
            class: 'hint',
            text: f.undefined.length
              ? `${f.undefined.length} of its steps match no step definition found in the steps folder (or the modules it imports), so no step code - and nothing that code imports - can be named. Write the step definitions, or check behave’s steps_dir setting.`
              : 'Its step code is found when a step definition matches. With coverage installed, a run also records every file the feature executes.',
          }),
        )
      : null,
    el(
      'ul',
      { class: 'file-list' },
      list.map((d) =>
        el(
          'li',
          { class: d.change ? 'changed' : '' },
          d.change ? stIcon('stale', true, d.change === 'new' ? 'Newly used' : `This file ${d.change}`) : stIcon('passed', true, 'Unchanged'),
          el('code', { text: d.path }),
          d.change ? el('span', { class: 'why', text: d.change === 'new' ? 'newly used' : d.change }) : null,
          el('span', { class: 'from', text: d.from === 'ran' ? 'ran (coverage)' : 'steps & imports' }),
        ),
      ),
    ),
  )
}

function outputTab(f) {
  const name = f.result?.log
  if (!name) return el('p', { class: 'muted', text: f.result ? 'No output was kept for this result.' : 'Not run yet.' })
  const text = state.logs[name]
  if (text === undefined) {
    send('log', { name })
    return el('p', { class: 'muted', text: 'Reading the output…' })
  }
  return el(
    'div',
    {},
    el('div', { class: 'src-tools' }, el('span', { class: 'muted', style: 'margin-right: auto; font-size: 12px', text: `behave's output, ${ago(f.result.ranAt)}` }), el('button', { class: 'btn small', onclick: () => copyText(text) }, svg('copy'), 'Copy')),
    el('pre', { class: 'log', text: text || '(no output)' }),
  )
}

// ─── Settings ───────────────────────────────────────────────────────────────

/** The Pythons found for this chat, each with whether behave and coverage are installed; a click chooses one. */
function pythonChoices(d) {
  const found = state.sheet.pythons
  if (!found) return el('div', { class: 'pythons hint' }, stIcon('running', true), ' Looking for Python environments…')
  const same = (a, b) => (a ?? '').toLowerCase() === (b ?? '').toLowerCase()
  const choose = (value) => {
    d.python = value
    renderSheet()
  }
  const row = (value, title, detail, checks, chosen) =>
    el(
      'button',
      { type: 'button', class: `py-choice${chosen ? ' chosen' : ''}`, 'aria-pressed': chosen ? 'true' : 'false', onclick: () => choose(value) },
      el('span', { class: 'py-dot' }),
      el('span', { class: 'py-text' }, el('strong', { text: title }), el('code', { text: detail })),
      el('span', { class: 'py-checks' }, ...checks),
    )
  const checks = (probe) =>
    probe?.ok
      ? [
          el('span', { class: `py-tag ${probe.behave ? 'ok' : 'bad'}`, text: probe.behave ? 'behave' : 'no behave' }),
          el('span', { class: `py-tag ${probe.coverage ? 'ok' : 'warn'}`, text: probe.coverage ? 'coverage' : 'no coverage' }),
          probe.version ? el('span', { class: 'py-tag', text: probe.version }) : null,
        ]
      : [el('span', { class: 'py-tag bad', text: 'does not run' })]
  return el(
    'div',
    { class: 'pythons', role: 'group', 'aria-label': 'Python environments found' },
    el('div', { class: 'pythons-head', text: 'Environments found' }),
    row('', 'Automatic', state.view.python, [], !d.python),
    ...found.map((p) => row(p.path, p.source, p.path === 'python' && p.probe?.executable ? p.probe.executable : p.path, checks(p.probe), !!d.python && same(d.python, p.path))),
  )
}

function openSettings() {
  const v = state.view
  if (!v) return
  state.sheet = { draft: { ...v.settings, shared: [...(v.settings.shared ?? [])] } }
  renderSheet()
  send('pythons')
}

function renderSheet() {
  const sheet = $('#a-sheet')
  if (!state.sheet) {
    sheet.hidden = true
    return
  }
  if (state.sheet.kind === 'group') return renderGroupSheet(sheet)
  const d = state.sheet.draft
  const probe = state.view?.probe
  const field = (label, input, help) => el('label', { class: 'field' }, el('span', { text: label }), input, help ? el('small', { text: help }) : null)
  const text = (key, placeholder) => el('input', { type: 'text', value: d[key] ?? '', placeholder, oninput: (e) => (d[key] = e.target.value), spellcheck: 'false' })
  const number = (key, min, max) => el('input', { type: 'number', min: String(min), max: String(max), value: String(d[key]), oninput: (e) => (d[key] = Number(e.target.value)) })
  const shared = el('textarea', { placeholder: 'data/*.csv\nconfig/settings.yaml', spellcheck: 'false', oninput: (e) => (d.shared = e.target.value.split('\n')) })
  shared.value = (d.shared ?? []).join('\n')
  sheet.hidden = false
  put(
    sheet,
    el(
      'div',
      { class: 'panel', role: 'dialog', 'aria-label': 'Acceptance test settings' },
      el('h3', { text: 'Acceptance tests' }),
      el('p', { class: 'hint', style: 'margin: 0', text: 'For every chat of this codebase. Features run with behave, in the chat’s own folder, with Fire Code’s environment.' }),
      el(
        'label',
        { class: 'field' },
        el('span', { text: 'Python' }),
        el('div', { class: 'with-btn' }, text('python', `Automatic - ${state.view.python}`), el('button', { class: 'btn', type: 'button', onclick: () => send('browsePython') }, 'Browse…')),
        el('small', { text: 'Blank chooses automatically: a .venv in this chat’s folder, Light Code’s Python setting, then the main checkout’s .venv - so a branch folder uses master’s - else python on PATH.' }),
      ),
      pythonChoices(d),
      probe
        ? el(
            'div',
            { class: 'probe' },
            el('div', {}, el('strong', { text: 'Using ' }), el('code', { text: state.view.python }), probe.version ? ` · Python ${probe.version}` : ''),
            el('div', {}, stIcon(probe.behave ? 'passed' : 'failed', true), ` behave ${probe.behave ? 'installed' : 'not installed'}`),
            el('div', {}, stIcon(probe.coverage ? 'passed' : 'skipped', true), ` coverage ${probe.coverage ? 'installed' : 'not installed - mapping uses step definitions only'}`),
          )
        : null,
      field('More behave arguments', text('args', '--tags=~@wip -D env=test'), 'Added to every run, e.g. tags to leave out or user data.'),
      el(
        'div',
        { class: 'row-2' },
        field('Features at once', number('parallel', 1, 16), 'More than 1 only if the tests share no database, files or ports. The longest run first; a feature tagged @serial runs alone.'),
        field('Time limit (minutes)', number('timeoutMinutes', 1, 240), 'Per feature; the whole process tree is stopped.'),
      ),
      el(
        'label',
        { class: 'field inline' },
        el('input', { type: 'checkbox', checked: d.coverage ? true : undefined, onchange: (e) => (d.coverage = e.target.checked) }),
        el('span', { text: 'Record what code each feature runs (coverage) - exact re-runs in branches; runs are slower' }),
      ),
      el(
        'label',
        { class: 'field inline' },
        el('input', { type: 'checkbox', checked: d.askAgentToFix ? true : undefined, onchange: (e) => (d.askAgentToFix = e.target.checked) }),
        el('span', { text: 'When a feature cannot run for a technical reason (a missing step definition, an import or a hook failing), ask this chat’s agent to fix the tests - never the application - and run it again' }),
      ),
      field('Fixes per run', number('fixAttempts', 0, 5), 'How many times the agent is asked about the same features before Fire Code stops asking. Its changes still need your approval in the chat.'),
      field('Files every feature depends on', shared, 'One per line, relative to the codebase; * allowed. A change to one re-runs every feature.'),
      el(
        'div',
        { class: 'field' },
        el('span', { text: 'Results' }),
        el('div', { class: 'with-btn' }, clearButton('all', 'Clear all results')),
        el('small', { text: 'Forgets every stored result and its output, for every chat of this codebase. Nothing in the codebase is touched; the next run records them again.' }),
      ),
      state.sheet.error ? el('p', { class: 'callout failed', text: state.sheet.error }) : null,
      el(
        'div',
        { class: 'sheet-actions' },
        el('button', { class: 'btn', onclick: closeSheet }, 'Cancel'),
        el('button', { class: 'btn primary', onclick: () => send('saveSettings', { settings: { ...d, shared: (d.shared ?? []).map((s) => s.trim()).filter(Boolean) } }) }, 'Save'),
      ),
    ),
  )
  sheet.onclick = (e) => {
    if (e.target === sheet) closeSheet()
  }
}

/** Putting features in a group of the user's own, levels split by "/" (asked for: manual, multi-level grouping). */
function openGroupSheet(paths) {
  const current = features().find((f) => f.path === paths[0])?.group ?? ''
  state.sheet = { kind: 'group', paths, value: current }
  renderSheet()
}

function renderGroupSheet(sheet) {
  const g = state.sheet
  const existing = [...new Set(features().map((f) => f.group).filter(Boolean))].sort((a, b) => a.localeCompare(b))
  const input = el('input', { type: 'text', value: g.value, placeholder: 'e.g. Payments / Refunds', spellcheck: 'false', list: 'a-group-list', oninput: (e) => (g.value = e.target.value) })
  const save = (value) => {
    for (const path of g.paths) send('setGroup', { path, group: value })
    closeSheet()
  }
  input.addEventListener('keydown', (e) => e.key === 'Enter' && save(g.value))
  const names = g.paths.map((p) => features().find((f) => f.path === p)?.name ?? p)
  sheet.hidden = false
  put(
    sheet,
    el(
      'div',
      { class: 'panel', role: 'dialog', 'aria-label': 'Put in a group' },
      el('h3', { text: 'Put in a group' }),
      el('p', { class: 'hint', style: 'margin: 0', text: names.join(', ') }),
      el(
        'label',
        { class: 'field' },
        el('span', { text: 'Group' }),
        input,
        el('datalist', { id: 'a-group-list' }, ...existing.map((x) => el('option', { value: x }))),
        el('small', { text: 'Use "/" for levels: Team A / Sprint 3 shows Sprint 3 under Team A. Kept for every chat of this codebase. Choose "My groups" under Group by to see them.' }),
      ),
      existing.length
        ? el('div', { class: 'tags' }, ...existing.slice(0, 20).map((x) => el('button', { class: 'cat-chip mine', type: 'button', onclick: () => save(x) }, x)))
        : null,
      el(
        'div',
        { class: 'sheet-actions' },
        g.value ? el('button', { class: 'btn', onclick: () => save('') }, 'Take out of its group') : null,
        el('span', { style: 'flex: 1' }),
        el('button', { class: 'btn', onclick: closeSheet }, 'Cancel'),
        el('button', { class: 'btn primary', onclick: () => save(g.value) }, 'Save'),
      ),
    ),
  )
  sheet.onclick = (e) => {
    if (e.target === sheet) closeSheet()
  }
  setTimeout(() => input.focus(), 0)
}

function closeSheet() {
  state.sheet = undefined
  renderSheet()
}

// ─── Empty ──────────────────────────────────────────────────────────────────

function renderEmpty() {
  const app = $('#app')
  const box = $('#a-empty')
  const none = state.unavailable !== undefined || (state.view && features().length === 0)
  app.classList.toggle('empty', Boolean(none))
  box.hidden = !none
  if (!none) return
  put(
    box,
    el(
      'div',
      { class: 'card' },
      el('div', { class: 'big' }, svg('flask')),
      state.unavailable
        ? [el('h2', { text: 'Acceptance tests are not available here' }), el('p', { text: state.unavailable })]
        : [
            el('h2', { text: 'No acceptance tests' }),
            el('p', { text: 'No feature files are set up in this codebase, so there are no acceptance tests.' }),
            el('p', { class: 'muted', text: 'Add Gherkin .feature files with behave step definitions, and they show here:' }),
            el('pre', { text: 'features/\n  refunds.feature\n  steps/\n    refund_steps.py\n  environment.py   (optional)' }),
          ],
    ),
  )
}

// ─── Render ─────────────────────────────────────────────────────────────────

function render() {
  renderHeader()
  renderProgress()
  renderBanner()
  renderEmpty()
  if (!state.view || features().length === 0) return
  if (!selectedFeature()) {
    const first = visible().find(isFailing) ?? visible()[0] ?? features()[0]
    state.selected = first?.path
  }
  renderFilters()
  renderGrouping()
  renderList()
  renderDetail()
}

// ─── Keys ───────────────────────────────────────────────────────────────────

document.addEventListener('keydown', (e) => {
  const typing = ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)
  if (e.key === 'Escape' && state.sheet) return closeSheet()
  if (typing) return
  if (e.key === '/') {
    e.preventDefault()
    $('#a-search').focus()
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'j' || e.key === 'k') {
    const list = visible()
    const at = list.findIndex((f) => f.path === state.selected)
    const next = list[Math.max(0, Math.min(list.length - 1, at + (e.key === 'ArrowDown' || e.key === 'j' ? 1 : -1)))]
    if (next) {
      e.preventDefault()
      select(next.path)
    }
  } else if (e.key === 'r' && !state.running && state.selected) {
    run([{ path: state.selected }])
  }
})

$('#a-search').addEventListener('input', (e) => {
  state.search = e.target.value
  renderList()
  renderFilters()
})

window.addEventListener('focus', () => send('focus', { focused: true }))
window.addEventListener('blur', () => send('focus', { focused: false }))

window.__sun = {
  receive(message) {
    switch (message.type) {
      case 'view': {
        const before = state.view
        state.view = message
        state.unavailable = undefined
        if (message.running !== undefined) state.running = message.running ?? undefined
        if (message.fixing !== undefined) state.fixing = message.fixing ?? undefined
        // A feature whose result changed shows its new text (source and output are fetched again).
        if (before) {
          for (const f of message.features) {
            const old = before.features.find((x) => x.path === f.path)
            if (!old || old.result?.ranAt !== f.result?.ranAt) delete state.sources[f.path]
          }
        }
        render()
        break
      }
      case 'running':
        state.running = message.running ?? undefined
        renderHeader()
        renderProgress()
        if (state.view && features().length) {
          renderList()
          if (selectedFeature()) renderDetail()
        }
        break
      case 'fixing':
        state.fixing = message.fixing ?? undefined
        renderHeader()
        renderProgress()
        renderBanner()
        break
      case 'fixResult':
        state.fixResult = message
        renderBanner()
        break
      case 'source':
        state.sources[message.path] = message.text
        if (state.selected === message.path) renderDetail()
        break
      case 'log':
        state.logs[message.name] = message.text
        renderDetail()
        break
      case 'pythons':
        if (state.sheet) {
          state.sheet.pythons = message.pythons ?? []
          renderSheet()
        }
        break
      case 'pythonPicked':
        if (state.sheet) {
          state.sheet.draft.python = message.path
          renderSheet()
        }
        break
      case 'saved':
        closeSheet()
        notice('Saved.')
        break
      case 'unavailable':
        state.unavailable = message.text
        render()
        break
      case 'appearance':
        applyAppearance(message)
        break
      case 'notice':
        if (state.sheet && message.level === 'error') {
          state.sheet.error = message.text
          renderSheet()
        } else notice(message.text, message.level)
        break
    }
  },
}

// Times stay true while the window is open.
setInterval(() => state.view && features().length && (renderHeader(), renderList()), 30_000)
applyAppearance()
send('ready')
