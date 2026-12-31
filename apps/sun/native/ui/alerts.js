// Fire Code - one alert feed's alerts, in a window of their own.
//
// The alerts another process records in an OpenSearch index, read by Fire Code (alerts.rs, alerts_app.rs): a list to
// search and filter (text, severity, source, state) and group (source, severity, day), the selected alert's own HTML in
// a sandboxed frame (`/alert-html`: no script runs, nothing is fetched), and what can be done with it - acknowledge,
// snooze, dismiss, have it explained by its skill, ask the agent in a chat, or write a skill for alerts like it with the
// agent. Plain DOM like the shell; talks to Rust through `window.ipc.postMessage`, answered through `window.__sun`.
'use strict'

const $ = (selector) => document.querySelector(selector)
const el = (tag, props = {}, ...children) => {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue
    if (key === 'class') node.className = value
    else if (key === 'text') node.textContent = value
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else if (key === 'style') node.style.cssText = value
    else node.setAttribute(key, value === true ? '' : value)
  }
  for (const child of children.flat()) if (child !== undefined && child !== null && child !== false) node.append(child)
  return node
}
const send = (cmd, args = {}) => window.ipc.postMessage(JSON.stringify({ cmd, ...args }))
const put = (node, ...kids) => node.replaceChildren(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false))
const ICON = {
  clock: '<circle cx="8" cy="8" r="5.75"/><path d="M8 5v3.25l2 1.25"/>',
  check: '<path d="m3.5 8.25 3 3 6-6.5"/>',
  moon: '<path d="M12.75 9.75A5.25 5.25 0 0 1 6.25 3.25a5.25 5.25 0 1 0 6.5 6.5z"/>',
  trash: '<path d="M3 4.25h10M6.25 4.25V2.75h3.5v1.5M4.5 4.25l.6 9h5.8l.6-9"/>',
  undo: '<path d="M4.25 6.5h6a3 3 0 0 1 0 6h-3"/><path d="m6.5 4.25-2.25 2.25 2.25 2.25"/>',
  spark: '<path d="M8 2.25v2.5M8 11.25v2.5M2.25 8h2.5M11.25 8h2.5M4 4l1.75 1.75M10.25 10.25 12 12M4 12l1.75-1.75M10.25 5.75 12 4"/>',
  chat: '<path d="M2.75 3.25h10.5v7.5H7l-3 2.5v-2.5H2.75z"/>',
  book: '<path d="M3 2.75h7.5a1.5 1.5 0 0 1 1.5 1.5v9H4.5A1.5 1.5 0 0 1 3 11.75z"/><path d="M3 11.75a1.5 1.5 0 0 1 1.5-1.5H12"/>',
  refresh: '<path d="M12.75 7.5A4.75 4.75 0 1 0 11.4 11"/><path d="M12.75 3.5v4h-4"/>',
  pause: '<path d="M5.5 3.5v9M10.5 3.5v9"/>',
  play: '<path d="M5 3.25v9.5L12.75 8z"/>',
  cog: '<circle cx="8" cy="8" r="2.25"/><path d="M8 1.75v1.5M8 12.75v1.5M1.75 8h1.5M12.75 8h1.5M3.6 3.6l1.05 1.05M11.35 11.35l1.05 1.05M3.6 12.4l1.05-1.05M11.35 4.65l1.05-1.05"/>',
  more: '<circle cx="3.5" cy="8" r=".6"/><circle cx="8" cy="8" r=".6"/><circle cx="12.5" cy="8" r=".6"/>',
  hide: '<path d="M2.25 8s2.25-4 5.75-4 5.75 4 5.75 4-2.25 4-5.75 4-5.75-4-5.75-4z"/><path d="M3 13 13 3"/>',
  wrench: '<path d="M10.5 2.5a3 3 0 0 0-2.9 3.8L2.75 11.15a1.2 1.2 0 0 0 1.7 1.7L9.3 8a3 3 0 0 0 3.8-2.9l-1.7 1.7-1.65-.45-.45-1.65z"/>',
  eye: '<path d="M2.25 8s2.25-4 5.75-4 5.75 4 5.75 4-2.25 4-5.75 4-5.75-4-5.75-4z"/><circle cx="8" cy="8" r="1.75"/>',
  mail: '<rect x="2.25" y="3.5" width="11.5" height="9" rx="1.5"/><path d="m2.75 4.5 5.25 4 5.25-4"/>',
  alone: '<path d="M3 6V3h3M13 6V3h-3M3 10v3h3M13 10v3h-3"/>',
  list: '<path d="M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.5M2.5 8h.5M2.5 12h.5"/>',
  tiles: '<rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="9" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="1"/><rect x="9" y="9" width="4.5" height="4.5" rx="1"/>',
  close: '<path d="m4 4 8 8M12 4l-8 8"/>',
  find: '<circle cx="7" cy="7" r="4.25"/><path d="m10.25 10.25 3 3"/>',
  person: '<circle cx="8" cy="5.5" r="2.5"/><path d="M3.25 13.5a4.75 4.75 0 0 1 9.5 0"/>',
  bot: '<rect x="3" y="5" width="10" height="7.5" rx="2"/><path d="M8 2.5V5M6 8.5h.01M10 8.5h.01"/>',
}
const svg = (name) => {
  const span = document.createElement('span')
  span.innerHTML = `<svg viewBox="0 0 16 16">${ICON[name]}</svg>`
  return span.firstChild
}
const LEVELS = ['red', 'amber', 'purple', 'blue', 'green', 'grey']
const LEVEL_NAMES = { red: 'Critical', amber: 'Warning', purple: 'Unknown', blue: 'Info', green: 'OK', grey: 'Off' }
const STATES = [
  ['open', 'Open'],
  ['acknowledged', 'Acknowledged'],
  ['snoozed', 'Snoozed'],
  ['older', 'Older'],
  ['info', 'Information'],
  ['dismissed', 'Dismissed'],
  ['all', 'All'],
  ['hidden', 'Hidden'],
]
const NO_SOURCE = '(no source)'
/** What an action is called on screen. */
const ACTION_WORDS = { acknowledge: 'Acknowledged', unacknowledge: 'Took back the acknowledgement', snooze: 'Snoozed', unsnooze: 'Ended the snooze', dismiss: 'Dismissed', restore: 'Restored' }
const AGENT_WORDS = { dismiss: 'dismissed it', acknowledge: 'acknowledged it', snooze: 'snoozed it', keep: 'kept it for a person' }
/** A name as "Name (id)" - shortened to the name for a card. */
const shortName = (by) => (by ?? '').replace(/\s*\([^)]*\)\s*$/, '') || by || 'someone'
// Who acted, as recorded: an agent's action reads "Ann Lee's agent (alee)". Older records named only the owner.
const actorName = (x) => (x.agent && !/'s agent\b/.test(x.by ?? '') ? `${shortName(x.by)}'s agent (${x.byId || x.by})` : x.by)
/** The usual severity words' colours, for past alerts (which carry the word only). */
const LEVEL_OF = { critical: 'red', error: 'red', high: 'red', fatal: 'red', warning: 'amber', warn: 'amber', medium: 'amber', info: 'blue', low: 'blue', information: 'blue', ok: 'green', resolved: 'green' }

const feedName = decodeURIComponent(new URLSearchParams(location.search).get('f') ?? '')
const state = {
  data: undefined,
  search: '',
  status: 'open',
  levels: new Set(),
  /** '' = every source; NO_SOURCE = alerts without one. */
  source: '',
  groupBy: localStorage.getItem(`alerts-group:${feedName}`) ?? 'source',
  /** 'list': a list beside the alert; 'tiles': compact cards in a grid, the alert opening in a panel over it. */
  layout: localStorage.getItem('alerts-layout') === 'tiles' ? 'tiles' : 'list',
  /** Tiles: the chosen alert's panel is open. */
  drawer: false,
  selected: undefined,
  /** Ticked for actions on several at once. */
  picked: new Set(),
  explanation: undefined,
  /** What came before the chosen alert, from the feed's index: { key, pending } or { key, data } or { key, error }. */
  past: undefined,
  /** The search of the feed's index: { open, filters, pending, data, error, expanded }. */
  find: { open: false, filters: {}, pending: false, data: undefined, error: undefined, expanded: undefined },
  /** The agent repairing how an alert displays: { key, pending } or { key, error }; `asked`: the box for what looks wrong is open. */
  repair: undefined,
  /** Alerts repaired by the agent that the user switched back to as recorded. */
  recorded: new Set(),
  /** What the monitoring agent was asked about alerts, by key: { facts, pending: 'check' | 'why', thread, error, done, draft }. */
  asked: new Map(),
  codebase: localStorage.getItem('alerts-codebase') ?? undefined,
  folded: new Set(JSON.parse(localStorage.getItem(`alerts-folded:${feedName}`) ?? '[]')),
}

// ─── Appearance (as monitor.js) ─────────────────────────────────────────────

const darkQuery = matchMedia('(prefers-color-scheme: dark)')
const validHex = (v) => /^#[0-9a-f]{6}$/i.test(v ?? '')
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const mix = (hex, target, amount) => {
  const t = target === 'white' ? 255 : 0
  return '#' + rgb(hex).map((c) => Math.round(c + (t - c) * amount).toString(16).padStart(2, '0')).join('')
}
let appearance = { theme: 'system', accent: '#f26b1d' }
const isDark = () => appearance.theme === 'dark' || (appearance.theme !== 'light' && darkQuery.matches)
function applyAppearance(next) {
  if (next !== undefined) appearance = { ...appearance, ...next }
  const accent = validHex(appearance.accent) ? appearance.accent : '#f26b1d'
  const dark = isDark()
  const root = document.documentElement
  root.classList.toggle('dark', dark)
  const base = dark ? mix(accent, 'white', 0.18) : accent
  const [r, g, b] = rgb(base)
  root.style.setProperty('--accent', base)
  root.style.setProperty('--accent-strong', dark ? mix(accent, 'white', 0.3) : mix(accent, 'black', 0.1))
  root.style.setProperty('--accent-soft', `rgba(${r}, ${g}, ${b}, ${dark ? 0.16 : 0.13})`)
  if (state.data) renderDetail()
}
darkQuery.addEventListener('change', () => applyAppearance())

// ─── Time ───────────────────────────────────────────────────────────────────

function ago(ms) {
  if (ms == null) return 'never'
  const d = Math.round((Date.now() - ms) / 1000)
  if (d < 45) return 'just now'
  if (d < 3600) return `${Math.round(d / 60)} min ago`
  if (d < 86400) return `${Math.round(d / 3600)} h ago`
  return `${Math.round(d / 86400)} d ago`
}
/**
 * This computer's time zone as a short name - "HKT", "IST", "SGT" - for "12-Dec-2026 6:50 AM HKT" (asked for: the
 * index keeps UTC, show local time). The same rule as core's `monitoring/localTime.ts`, for every country: Windows'
 * region (Fire Code sends it with the feed) lists that country's zones, and the one at the offset in use is named - so a
 * Hong Kong machine, whose Windows zone reads as Asia/Shanghai, is HKT. Its name in that country's English ("en-HK"),
 * then the user's language and a few English ones, then ZONE_NAMES (kept the same as core's), then "GMT+8".
 */
const ZONE_NAMES = {'Asia/Hong_Kong': 'HKT', 'Asia/Macau': 'CST', 'Asia/Shanghai': 'CST', 'Asia/Taipei': 'CST', 'Asia/Singapore': 'SGT', 'Asia/Kuala_Lumpur': 'MYT', 'Asia/Manila': 'PHT', 'Asia/Tokyo': 'JST', 'Asia/Seoul': 'KST', 'Asia/Kolkata': 'IST', 'Asia/Calcutta': 'IST', 'Asia/Colombo': 'IST', 'Asia/Jakarta': 'WIB', 'Asia/Bangkok': 'ICT', 'Asia/Ho_Chi_Minh': 'ICT', 'Asia/Saigon': 'ICT', 'Asia/Dubai': 'GST', 'Asia/Karachi': 'PKT', 'Asia/Dhaka': 'BST', 'Asia/Kathmandu': 'NPT', 'Asia/Katmandu': 'NPT', 'Asia/Riyadh': 'AST', 'Asia/Qatar': 'AST', 'Asia/Bahrain': 'AST', 'Asia/Kuwait': 'AST', 'Europe/Moscow': 'MSK', 'Europe/Istanbul': 'TRT', 'America/Sao_Paulo': 'BRT', 'America/Argentina/Buenos_Aires': 'ART', 'America/Buenos_Aires': 'ART', 'America/Bogota': 'COT', 'America/Lima': 'PET', 'America/Caracas': 'VET' }
const zoneNames = new Map()
function zoneName(d) {
  const key = `${d.getTimezoneOffset()}|${state.data?.region ?? ''}`
  if (!zoneNames.has(key)) zoneNames.set(key, findZoneName(d))
  return zoneNames.get(key)
}
/** The country's zones, as the runtime knows them; none for an unknown one. */
function regionZones(region) {
  try {
    const locale = new Intl.Locale(`und-${region}`)
    return (locale.getTimeZones ? locale.getTimeZones() : locale.timeZones) ?? []
  } catch {
    return []
  }
}
/** The zone's offset from UTC in minutes at that moment (480 for UTC+8). */
function offsetIn(d, timeZone) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(d)
    const part = (t) => Number(parts.find((p) => p.type === t)?.value ?? 0)
    return Math.round((Date.UTC(part('year'), part('month') - 1, part('day'), part('hour') % 24, part('minute')) - Math.floor(d.getTime() / 60000) * 60000) / 60000)
  } catch {
    return NaN
  }
}
function findZoneName(d) {
  let here = ''
  try { here = Intl.DateTimeFormat().resolvedOptions().timeZone || '' } catch { /* none */ }
  const raw = state.data?.region ?? ''
  const code = /^[A-Za-z]{2}$/.test(raw) ? raw.toUpperCase() : ''
  let zone = here
  if (code) {
    const theirs = regionZones(code)
    if (!theirs.includes(here)) zone = theirs.find((z) => offsetIn(d, z) === -d.getTimezoneOffset()) ?? here
  }
  const nameIn = (locale) => {
    try {
      return new Intl.DateTimeFormat(locale, { timeZoneName: 'short', ...(zone ? { timeZone: zone } : {}) }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value ?? ''
    } catch {
      return ''
    }
  }
  const numeric = (n) => !n || /^(GMT|UTC)([+-]|$)/.test(n)
  for (const locale of [code ? `en-${code}` : undefined, typeof navigator !== 'undefined' ? navigator.language : undefined, 'en-US', 'en-GB', 'en-HK', 'en-IN', 'en-AU', 'en-NZ', 'en-ZA', 'en-SG', 'en-IE']) {
    if (!locale) continue
    const n = nameIn(locale)
    if (!numeric(n)) return n
  }
  return ZONE_NAMES[zone] ?? (nameIn('en-US') || 'UTC')
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "6:50 AM" in this computer's time (`seconds`: "6:50:12 AM"). */
function timeOf(d, seconds = false) {
  const h = d.getHours() % 12 || 12
  const pad = (n) => String(n).padStart(2, '0')
  return `${h}:${pad(d.getMinutes())}${seconds ? `:${pad(d.getSeconds())}` : ''} ${d.getHours() < 12 ? 'AM' : 'PM'}`
}
/** "12-Dec-2026" in this computer's time. */
const dateOf = (d) => `${String(d.getDate()).padStart(2, '0')}-${MONTHS[d.getMonth()]}-${d.getFullYear()}`
/** "12-Dec-2026 6:50 AM HKT": every time an alert window shows, in local time with the zone named. */
function localStamp(ms, seconds = false) {
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  return `${dateOf(d)} ${timeOf(d, seconds)} ${zoneName(d)}`
}
const stamp = (ms) => localStamp(ms)
/** The full time an alert came (its exact UTC time, to the second, is the hover). */
const fullStamp = (ms) => localStamp(ms)
/** When an alert came, short, in a row: "6:50 AM HKT" today, "Yesterday 6:50 AM HKT", else the whole date. */
function clock(ms) {
  const d = new Date(ms)
  const now = new Date()
  const time = `${timeOf(d)} ${zoneName(d)}`
  if (d.toDateString() === now.toDateString()) return time
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (d.toDateString() === yesterday.toDateString()) return `Yesterday ${time}`
  return localStamp(ms)
}

/** A problem - failure, warning, cannot tell. Only these are acknowledged or snoozed (asked for); information and all clear ask nothing. */
const needsAttention = (level) => level === 'red' || level === 'amber' || level === 'purple'

/** An alert's state now, as Fire Code decides it (`alerts.rs` `alert_state`) - worked out here as time passes, so a snooze ending or an alert growing older shows without the whole list being sent again. */
function stateOf(a, now = Date.now() / 1000) {
  if (a.hidden) return 'hidden'
  if (a.dismissed) return 'dismissed'
  if (!needsAttention(a.level)) return 'info'
  if (a.ackedAt != null && (a.ackedUntil == null || a.ackedUntil > now)) return 'acknowledged'
  if (a.snoozedUntil != null && a.snoozedUntil > now) return 'snoozed'
  const hours = state.data?.feed?.openHours ?? 24
  if (hours > 0 && now - a.at / 1000 > hours * 3600) return 'older'
  return 'open'
}
function refreshStates() {
  const now = Date.now() / 1000
  for (const a of alerts()) a.state = stateOf(a, now)
}
const day = (ms) => new Date(ms).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })

// ─── Filtering ──────────────────────────────────────────────────────────────

const alerts = () => state.data?.alerts ?? []
const sourceOf = (a) => (a.source ? a.source : NO_SOURCE)

/**
 * The search box: every word must appear somewhere in the alert (title, text, source, severity, fields). `name:value`
 * looks in that field only (source:, severity:, title: or any field of the alert); a leading `-` leaves matches out.
 */
function matchesSearch(a, query) {
  const words = query.toLowerCase().match(/-?"[^"]*"|\S+/g) ?? []
  if (words.length === 0) return true
  // Worked out once per alert and kept with it: tens of thousands are searched at each keystroke.
  a._fields ??= Object.fromEntries(Object.entries(a.fields ?? {}).map(([k, v]) => [k.toLowerCase(), String(v).toLowerCase()]))
  a._hay ??= [a.title, a.text, a.source, a.severity, ...Object.keys(a.fields ?? {}), ...Object.values(a.fields ?? {})].join(' \u0001 ').toLowerCase()
  const fields = a._fields
  const hay = a._hay
  return words.every((raw) => {
    const negate = raw.startsWith('-') && raw.length > 1
    let word = negate ? raw.slice(1) : raw
    word = word.replace(/^"|"$/g, '')
    let hit
    const colon = word.indexOf(':')
    if (colon > 0) {
      const name = word.slice(0, colon)
      const value = word.slice(colon + 1)
      const named = { source: a.source, severity: a.severity, title: a.title, level: a.level }[name] ?? fields[name]
      hit = named !== undefined ? String(named).toLowerCase().includes(value) : hay.includes(word)
    } else hit = hay.includes(word)
    return negate ? !hit : hit
  })
}

function matches(a, ignore) {
  // Hidden ones are out of view everywhere but Hidden - "All" means all you have not hidden.
  if (ignore !== 'status' && (state.status === 'all' ? a.state === 'hidden' : a.state !== state.status)) return false
  if (ignore !== 'level' && state.levels.size > 0 && !state.levels.has(a.level)) return false
  if (ignore !== 'source' && state.source && sourceOf(a) !== state.source) return false
  return matchesSearch(a, state.search)
}
const shown = () => alerts().filter((a) => matches(a))

function groupsOf(list) {
  if (state.groupBy === 'none') return [{ key: '', label: '', items: list }]
  const keyOf = { source: sourceOf, severity: (a) => a.level, day: (a) => day(a.at), same: (a) => a.signature ?? a.title }[state.groupBy] ?? sourceOf
  const map = new Map()
  for (const a of list) {
    const k = keyOf(a)
    if (!map.has(k)) map.set(k, [])
    map.get(k).push(a)
  }
  const worst = (items) => Math.min(...items.map((a) => LEVELS.indexOf(a.level)))
  const sameLabel = (items) => {
    const newest = items.reduce((n, a) => (a.at > n.at ? a : n), items[0])
    return `${newest.title}${newest.source ? ` · ${newest.source}` : ''}`
  }
  // "Same alert": the key is the signature (the rule Fire Code and the agent share); the label is the newest one's title.
  const labelOf = (key, items) => (state.groupBy === 'severity' ? LEVEL_NAMES[key] ?? key : state.groupBy === 'same' ? sameLabel(items) : key)
  const groups = [...map.entries()].map(([key, items]) => ({ key, label: labelOf(key, items), items }))
  if (state.groupBy === 'day') return groups.sort((x, y) => y.items[0].at - x.items[0].at)
  if (state.groupBy === 'severity') return groups.sort((x, y) => LEVELS.indexOf(x.key) - LEVELS.indexOf(y.key))
  return groups.sort((x, y) => worst(x.items) - worst(y.items) || y.items.length - x.items.length || x.label.localeCompare(y.label))
}

// ─── Rendering ──────────────────────────────────────────────────────────────

function render() {
  if (!state.data) return
  if (state.data.missing) {
    put($('#a-app'), el('div', { class: 'a-missing' }, el('h1', { text: 'This alert feed no longer exists.' }), el('p', { text: 'It was deleted from the monitoring dashboard.' })))
    return
  }
  renderHeader()
  renderToolbar()
  renderList()
  renderDetail()
}

function hbtn(icon, title, onclick, extra = {}) {
  return el('button', { class: `hbtn${extra.on ? ' on' : ''}${extra.busy ? ' busy' : ''}`, title, 'aria-label': title, onclick, disabled: extra.disabled }, svg(icon))
}

function renderHeader() {
  const d = state.data
  const all = alerts()
  const open = all.filter((a) => a.state === 'open').length
  document.title = `${d.title} - alerts`
  $('#a-orb').className = `orb lv-${d.paused ? 'grey' : d.level}`
  $('#a-name').textContent = d.title
  const bits = [
    `${open} open of ${all.length}`,
    d.feed.index,
    d.paused ? 'paused' : `read ${ago(d.lastPoll == null ? null : d.lastPoll * 1000)}, every ${d.feed.everySecs >= 60 ? `${Math.round(d.feed.everySecs / 60)} min` : `${d.feed.everySecs} s`}`,
    d.snoozeUntil ? `notifications snoozed until ${stamp(d.snoozeUntil * 1000)}` : null,
    d.groups?.length ? `in ${d.groups.join(', ')}` : null,
  ]
  $('#a-sub').textContent = bits.filter(Boolean).join(' · ')
  put(
    $('#a-actions'),
    hbtn('find', 'Search the alerts - every alert in the index, and what was done with each (Ctrl+Shift+F)', () => openFind()),
    hbtn('refresh', 'Read the index now', () => send('feedPoll')),
    hbtn('moon', d.snoozeUntil ? 'Notifications snoozed - change or end it' : 'Snooze this feed’s notifications', (e) => snoozeMenu(e.currentTarget, (args) => send('feedSnooze', args), Boolean(d.snoozeUntil)), { on: Boolean(d.snoozeUntil) }),
    d.paused ? hbtn('play', 'Resume reading the index', () => send('feedResume')) : hbtn('pause', 'Pause reading the index', () => send('feedPause')),
    hbtn('cog', 'Feed settings (in Fire Code’s window)', () => send('settings')),
  )
  put(
    $('#a-banner'),
    d.error ? el('div', { class: 'a-banner lv-purple' }, el('span', { class: 'orb lv-purple' }), el('span', { text: `The index could not be read: ${d.error}` })) : null,
    d.skipped?.length ? el('div', { class: 'a-banner lv-amber' }, el('span', { class: 'orb lv-amber' }), el('span', { text: `Some documents were left out: ${d.skipped.join('; ')}` })) : null,
    d.actionsError ? el('div', { class: 'a-banner lv-purple' }, el('span', { class: 'orb lv-purple' }), el('span', { text: d.actionsError })) : null,
    d.agentError ? el('div', { class: 'a-banner lv-purple' }, el('span', { class: 'orb lv-purple' }), el('span', { text: `The monitoring agent could not decide: ${d.agentError}` })) : null,
  )
}

function renderToolbar() {
  const all = alerts()
  put(
    $('#a-states'),
    ...STATES.map(([id, label]) => {
      const n = id === 'all' ? all.filter((a) => a.state !== 'hidden' && matches(a, 'status')).length : all.filter((a) => a.state === id && matches(a, 'status')).length
      if (id === 'hidden' && n === 0 && state.status !== 'hidden') return null
      return el('button', { class: `${state.status === id ? 'on' : ''}${id === 'hidden' ? ' a-hidden-tab' : ''}`, title: id === 'hidden' ? 'Alerts you hid - make them visible again here' : undefined, onclick: () => ((state.status = id), state.picked.clear(), render()) }, `${label} `, el('span', { class: 'a-n', text: String(n) }))
    }),
  )
  put(
    $('#a-levels'),
    ...LEVELS.map((level) => {
      const n = all.filter((a) => a.level === level && matches(a, 'level')).length
      if (n === 0 && !state.levels.has(level)) return null
      const on = state.levels.has(level)
      return el(
        'button',
        { class: `chip lv-${level}${on ? ' on' : ''}`, title: `Only ${LEVEL_NAMES[level].toLowerCase()} alerts (click again to clear; several can be on)`, onclick: () => (on ? state.levels.delete(level) : state.levels.add(level), render()) },
        el('span', { class: 'dot' }),
        `${LEVEL_NAMES[level]} ${n}`,
      )
    }),
  )
  // Sources, with how many match everything else - so the list says where the noise is.
  const counts = new Map()
  for (const a of all) if (matches(a, 'source')) counts.set(sourceOf(a), (counts.get(sourceOf(a)) ?? 0) + 1)
  if (state.source && !counts.has(state.source)) counts.set(state.source, 0)
  const sourceSelect = el(
    'select',
    { 'aria-label': 'Source', title: 'Only alerts from one source', onchange: () => ((state.source = sourceSelect.value), render()) },
    el('option', { value: '', text: `Every source (${counts.size})` }),
    ...[...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([source, n]) => el('option', { value: source, text: `${source} - ${n}` })),
  )
  sourceSelect.value = state.source
  const groupSelect = el(
    'select',
    {
      'aria-label': 'Group by',
      title: 'Group the list',
      onchange: () => {
        state.groupBy = groupSelect.value
        localStorage.setItem(`alerts-group:${feedName}`, state.groupBy)
        render()
      },
    },
    ...[
      ['source', 'Group by source'],
      ['severity', 'Group by severity'],
      ['same', 'Group the same alert'],
      ['day', 'Group by day'],
      ['none', 'No groups'],
    ].map(([v, t]) => el('option', { value: v, text: t })),
  )
  groupSelect.value = state.groupBy
  const filtering = state.search || state.levels.size > 0 || state.source || state.status !== 'open'
  const layoutBtn = (id, icon, title) =>
    el('button', { class: state.layout === id ? 'on' : '', title, 'aria-label': title, 'aria-pressed': String(state.layout === id), onclick: () => setLayout(id) }, svg(icon))
  put(
    $('#a-selects'),
    el('div', { class: 'a-layout', role: 'group', 'aria-label': 'Layout' }, layoutBtn('list', 'list', 'List beside the alert'), layoutBtn('tiles', 'tiles', 'Compact tiles in a grid')),
    sourceSelect,
    groupSelect,
    filtering ? el('button', { class: 'a-link', text: 'Clear filters', onclick: () => ((state.search = ''), ($('#a-search').value = ''), state.levels.clear(), (state.source = ''), (state.status = 'open'), render()) }) : null,
  )
  $('#a-count').textContent = `${shown().length} shown`
  renderSelectAll()
  renderBulk()
}

function renderBulk() {
  const present = new Set(alerts().map((a) => a.key))
  const keys = [...state.picked].filter((k) => present.has(k))
  state.picked = new Set(keys)
  const bar = $('#a-bulk')
  bar.hidden = keys.length === 0
  if (keys.length === 0) return
  const picked = alerts().filter((a) => state.picked.has(a.key))
  // Acknowledging and snoozing are for problems; information alerts among those picked are left as they are.
  const problems = picked.filter((a) => needsAttention(a.level)).map((a) => a.key)
  const act = (cmd, extra = {}) => {
    send(cmd, { keys: cmd === 'ack' || cmd === 'snooze' ? problems : keys, ...extra })
    state.picked.clear()
    if (cmd === 'hide') notice(`${keys.length} hidden. They are under Hidden, where they can be made visible again.`)
  }
  const anyHidden = picked.some((a) => a.state === 'hidden')
  const allHidden = picked.every((a) => a.state === 'hidden')
  put(
    bar,
    el('b', { text: `${keys.length} selected` }),
    allHidden || problems.length === 0 ? null : el('button', { class: 'a-btn', title: problems.length < keys.length ? `${problems.length} of them are problems; information alerts need no acknowledging` : undefined, onclick: () => act('ack') }, svg('check'), 'Acknowledge'),
    allHidden || problems.length === 0 ? null : el('button', { class: 'a-btn', onclick: (e) => snoozeMenu(e.currentTarget, (args) => act('snooze', args)) }, svg('moon'), 'Snooze…'),
    allHidden ? null : el('button', { class: 'a-btn', onclick: (e) => reasonPicker(e.currentTarget, keys.length, (comment) => act('dismiss', comment ? { comment } : {})) }, svg('trash'), 'Dismiss…'),
    allHidden ? null : el('button', { class: 'a-btn', title: 'Put them out of view - they stay under Hidden', onclick: () => act('hide') }, svg('hide'), 'Hide'),
    anyHidden ? el('button', { class: 'a-btn primary', onclick: () => act('unhide') }, svg('eye'), 'Make visible') : null,
    allHidden ? null : el('button', { class: 'a-btn', onclick: () => act('restore') }, svg('undo'), 'Restore'),
    el('span', { class: 'spacer' }),
    el('button', { class: 'a-link', text: 'Select all', title: 'Every alert shown, with the filters as they are', onclick: selectAllShown }),
    el('button', { class: 'a-link', text: 'Select none', onclick: selectNone }),
  )
  renderSelectAll()
}

/** Asked for: select all and select none for alerts - offered beside the count, before anything is picked. */
function selectAllShown() {
  shown().forEach((a) => state.picked.add(a.key))
  renderList()
  renderBulk()
}
function selectNone() {
  state.picked.clear()
  renderList()
  renderBulk()
}
function renderSelectAll() {
  const box = $('#a-select-all')
  if (!box) return
  const n = shown().length
  const all = n > 0 && shown().every((a) => state.picked.has(a.key))
  put(
    box,
    n === 0 ? null : all ? el('button', { class: 'a-link', text: 'Select none', onclick: selectNone }) : el('button', { class: 'a-link', text: 'Select all', title: 'Every alert shown, with the filters as they are - then act on them together', onclick: selectAllShown }),
  )
}

function badge(a) {
  const words = { acknowledged: 'Acknowledged', snoozed: 'Snoozed', dismissed: 'Dismissed', older: 'Older', hidden: 'Hidden', info: 'Info' }
  return words[a.state] ? el('span', { class: `a-state s-${a.state}`, text: words[a.state] }) : null
}

/** Who last did something with it - a colleague, or a monitoring agent - on the card, so the team sees it was looked at. */
function actionBadge(a) {
  const last = a.actions?.[0]
  if (last) {
    // An agent's decision keeps its owner's user id beside the name, so whose agent acted is never ambiguous.
    const who = last.agent ? actorName(last) : shortName(last.by)
    return el('span', { class: `a-who${last.agent ? ' agent' : ''}`, title: `${ACTION_WORDS[last.action] ?? last.action} by ${actorName(last)} · ${fullStamp(last.at * 1000)}${last.comment ? `\n“${last.comment}”` : ''}` }, svg(last.agent ? 'bot' : 'person'), `${(ACTION_WORDS[last.action] ?? last.action).split(' ')[0]} · ${who}`)
  }
  if (a.agentNote) return el('span', { class: 'a-who agent', title: `Your agent ${AGENT_WORDS[a.agentNote.action] ?? a.agentNote.action}: ${a.agentNote.comment}` }, svg('bot'), `Your agent: ${a.agentNote.action}`)
  return null
}

/** How often the same alert came before, from the feed's index - on the card once looked up, so a familiar alert is told at a glance. */
function pastBadge(a) {
  const p = a.past
  if (!p) return null
  if (p.same === 0) return el('span', { class: 'a-past new', text: 'First time', title: p.similar ? `Never before - ${p.similar} alike alert${p.similar === 1 ? '' : 's'} before` : 'Never before in this feed\u2019s index' })
  return el('span', { class: 'a-past', text: `${p.more ? '' : ''}${p.same}${p.more ? '+' : ''}\u00d7 before`, title: `The same alert came ${p.same}${p.more ? ' or more' : ''} times before${p.last ? ` - last ${fullStamp(p.last)}` : ''}${p.first ? `, first ${fullStamp(p.first)}` : ''}` })
}

function card(a) {
  const node = el(
    'div',
    {
      class: `a-card lv-${a.level}${state.selected === a.key ? ' on' : ''}${a.seen ? '' : ' unseen'} s-${a.state}`,
      role: 'option',
      'aria-selected': String(state.selected === a.key),
      'data-key': a.key,
      onclick: (e) => cardClick(e, a),
      ondblclick: () => state.layout === 'tiles' && openDrawer(a.key),
      oncontextmenu: (e) => {
        e.preventDefault()
        if (!state.picked.has(a.key)) select(a.key, false)
        alertMenu(a, e.clientX, e.clientY)
      },
    },
    el('input', { type: 'checkbox', class: 'a-pick', checked: state.picked.has(a.key), title: 'Select for actions on several', 'aria-label': `Select ${a.title || 'alert'}`, onclick: (e) => (e.stopPropagation(), togglePick(a.key)) }),
    el('span', { class: `orb small lv-${a.level}` }),
    el(
      'div',
      { class: 'a-card-main' },
      el('div', { class: 'a-card-title', text: a.title || '(untitled)' }),
      el(
        'div',
        { class: 'a-card-meta' },
        el('span', { class: `a-sev lv-${a.level}`, text: a.severity }),
        a.source && state.groupBy !== 'source' ? el('span', { class: 'a-src', text: a.source }) : null,
        el('span', { class: 'a-time', text: clock(a.at), title: fullStamp(a.at) }),
        el('span', { class: 'a-when', text: ago(a.at), title: fullStamp(a.at) }),
        pastBadge(a),
        actionBadge(a),
        badge(a),
      ),
    ),
  )
  return node
}

/** A compact card for the tile grid: colour, severity, time, title, source and state - nothing else. */
function tile(a) {
  return el(
    'div',
    {
      class: `a-tile lv-${a.level}${state.selected === a.key ? ' on' : ''}${state.picked.has(a.key) ? ' picked' : ''}${a.seen ? '' : ' unseen'} s-${a.state}`,
      role: 'option',
      tabindex: '-1',
      'aria-selected': String(state.picked.has(a.key) || state.selected === a.key),
      'data-key': a.key,
      title: `${a.title}\n${a.severity}${a.source ? ` · ${a.source}` : ''} · ${fullStamp(a.at)}\nClick to open · Ctrl+click or the box to select several`,
      onclick: (e) => cardClick(e, a),
      oncontextmenu: (e) => {
        e.preventDefault()
        if (!state.picked.has(a.key)) select(a.key, false)
        alertMenu(a, e.clientX, e.clientY)
      },
    },
    el('div', { class: 'a-tile-top' },
      el('input', { type: 'checkbox', class: 'a-pick', checked: state.picked.has(a.key), title: 'Select for actions on several', 'aria-label': `Select ${a.title || 'alert'}`, onclick: (e) => (e.stopPropagation(), togglePick(a.key)) }),
      el('span', { class: `a-sev lv-${a.level}`, text: a.severity }),
      el('span', { class: 'a-time', text: clock(a.at), title: `${fullStamp(a.at)} - ${ago(a.at)}` }),
    ),
    el('div', { class: 'a-tile-title', text: a.title || '(untitled)' }),
    el('div', { class: 'a-tile-foot' }, a.source ? el('span', { class: 'a-src', text: a.source }) : el('span', { class: 'muted', text: 'no source' }), pastBadge(a), actionBadge(a), badge(a)),
  )
}

/** Click on a card or tile: Ctrl toggles, Shift picks a range; with tiles, a plain click picks while picking, else opens. */
function cardClick(e, a) {
  if (e.ctrlKey || e.metaKey) return togglePick(a.key)
  if (e.shiftKey && state.selected) return pickRange(state.selected, a.key)
  if (state.layout === 'tiles' && state.picked.size > 0) return togglePick(a.key)
  if (state.layout === 'tiles') return openDrawer(a.key)
  select(a.key)
}

function openDrawer(key) {
  state.drawer = true
  select(key)
}
function closeDrawer() {
  state.drawer = false
  applyLayout()
}
function setLayout(layout) {
  state.layout = layout
  state.drawer = false
  localStorage.setItem('alerts-layout', layout)
  render()
}
function applyLayout() {
  const tiles = state.layout === 'tiles'
  $('#a-app').classList.toggle('layout-tiles', tiles)
  $('#a-app').classList.toggle('drawer-open', tiles && state.drawer)
}

/**
 * The list is drawn in batches as it is scrolled (asked for: a view that holds up "even when there are 10000 alerts in one
 * day"): what is shown is worked out whole - counts, groups, selection - but only the first few hundred cards are made,
 * and more as the end comes into view. Drawn again (on a new alert, an acknowledgement) it draws as far as it had.
 */
const BATCH = 300
const listDraw = { rows: [], drawn: 0 }

function renderList() {
  applyLayout()
  const list = $('#a-list')
  const items = shown()
  if (items.length === 0) {
    listDraw.rows = []
    listDraw.drawn = 0
    const none = alerts().length === 0
    put(
      list,
      el(
        'div',
        { class: 'a-empty' },
        el('div', { class: 'a-empty-orb' }, el('span', { class: `orb lv-${none ? 'grey' : 'green'}` })),
        el('p', { text: none ? (state.data.lastPoll ? 'No alerts recorded in this index yet.' : 'Reading the index…') : state.status === 'open' ? 'Nothing open. All handled.' : 'Nothing matches.' }),
      ),
    )
    return
  }
  const rows = []
  for (const g of groupsOf(items)) {
    if (g.label !== '') {
      const folded = state.folded.has(`${state.groupBy}:${g.key}`)
      rows.push({ group: g, folded })
      if (folded) continue
    }
    for (const a of g.items) rows.push({ alert: a })
  }
  const keepScroll = list.scrollTop
  listDraw.rows = rows
  const want = Math.min(rows.length, Math.max(BATCH, listDraw.drawn))
  listDraw.drawn = 0
  put(list)
  drawRows(want)
  list.scrollTop = keepScroll
}

function groupHeading(g, folded) {
  const worst = LEVELS.find((l) => g.items.some((a) => a.level === l)) ?? 'grey'
  const open = g.items.filter((a) => a.state === 'open').length
  return el(
    'button',
    {
      class: `a-group${folded ? ' folded' : ''}`,
      title: folded ? 'Show' : 'Fold',
      oncontextmenu: (e) => {
        e.preventDefault()
        groupMenu(g, e.clientX, e.clientY)
      },
      onclick: () => {
        const id = `${state.groupBy}:${g.key}`
        if (folded) state.folded.delete(id)
        else state.folded.add(id)
        localStorage.setItem(`alerts-folded:${feedName}`, JSON.stringify([...state.folded]))
        renderList()
      },
    },
    el('span', { class: 'a-caret', text: folded ? '▸' : '▾' }),
    el('span', { class: `orb small lv-${worst}` }),
    el('span', { class: 'a-group-name', text: g.label }),
    el('span', { class: 'a-n', text: open ? `${open} open · ${g.items.length}` : String(g.items.length) }),
  )
}

/** Draws rows up to `upTo` (of everything shown), and a line saying how many are still below. */
function drawRows(upTo) {
  const list = $('#a-list')
  list.querySelector('.a-more')?.remove()
  const end = Math.min(upTo, listDraw.rows.length)
  const nodes = []
  for (let i = listDraw.drawn; i < end; i += 1) {
    const row = listDraw.rows[i]
    nodes.push(row.group ? groupHeading(row.group, row.folded) : state.layout === 'tiles' ? tile(row.alert) : card(row.alert))
  }
  list.append(...nodes)
  listDraw.drawn = end
  const left = listDraw.rows.length - end
  if (left > 0) list.append(el('button', { class: 'a-more', text: `${left} more - scroll or click to show them`, onclick: () => drawRows(listDraw.drawn + BATCH * 3) }))
}

/** Makes sure an alert's card is drawn (one far down the list, chosen with the keys or from a notification). */
function drawUntil(key) {
  const at = listDraw.rows.findIndex((r) => r.alert?.key === key)
  if (at >= listDraw.drawn) drawRows(at + BATCH)
}

$('#a-list').addEventListener('scroll', (e) => {
  const list = e.currentTarget
  if (listDraw.drawn < listDraw.rows.length && list.scrollTop + list.clientHeight > list.scrollHeight - 800) drawRows(listDraw.drawn + BATCH)
})

function select(key, scroll = true) {
  const before = state.selected
  state.selected = key
  const a = alerts().find((x) => x.key === key)
  if (a && !a.seen) send('seen', { keys: [key] })
  if (state.explanation?.key !== key) state.explanation = undefined
  if (state.repair?.key !== key && !state.repair?.pending) state.repair = undefined
  if (state.past?.key !== key) {
    state.past = undefined
    // What came before, asked of the feed's index once per alert opened (kept with the alert after that).
    if (a && !a.past) {
      state.past = { key, pending: true }
      send('past', { key })
    }
  }
  // Only the two cards change: redrawing a long list on every arrow key would be felt.
  applyLayout()
  drawUntil(key)
  for (const k of [before, key]) {
    const node = k === undefined ? null : $(`#a-list [data-key="${k}"]`)
    if (node) {
      node.classList.toggle('on', k === key)
      node.setAttribute('aria-selected', String(k === key || state.picked.has(k)))
    }
  }
  renderDetail()
  if (scroll) $(`[data-key="${key}"]`)?.scrollIntoView({ block: 'nearest' })
}
function togglePick(key) {
  if (state.picked.has(key)) state.picked.delete(key)
  else state.picked.add(key)
  renderList()
  renderBulk()
}
function pickRange(from, to) {
  const keys = shown().map((a) => a.key)
  const [i, j] = [keys.indexOf(from), keys.indexOf(to)].sort((x, y) => x - y)
  if (i < 0) return select(to)
  for (const k of keys.slice(i, j + 1)) state.picked.add(k)
  renderList()
  renderBulk()
}

/** The explanation: Markdown made into DOM (never HTML from the model). */
function markdown(text) {
  const out = []
  let list
  const inline = (line) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
    return parts.filter((p) => p !== '').map((p) => (p.startsWith('**') ? el('b', { text: p.slice(2, -2) }) : p.startsWith('`') ? el('code', { text: p.slice(1, -1) }) : document.createTextNode(p)))
  }
  for (const raw of String(text).split('\n')) {
    const line = raw.trimEnd()
    const item = line.match(/^\s*(?:[-*]|\d+[.)])\s+(.*)$/)
    if (item) {
      if (!list) out.push((list = el('ul')))
      list.append(el('li', {}, ...inline(item[1])))
      continue
    }
    list = undefined
    if (line.trim() === '') continue
    const heading = line.match(/^#+\s+(.*)$/)
    out.push(heading ? el('p', {}, el('b', { text: heading[1] })) : el('p', {}, ...inline(line)))
  }
  return out
}

let shownFrame = ''
function renderDetail() {
  // A new alert draws this again: a question being typed keeps its place.
  const typing = document.activeElement?.classList.contains('a-ask-input') ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : undefined
  drawDetail()
  const ask = typing && $('#a-detail .a-ask-input')
  if (ask) {
    ask.focus()
    ask.setSelectionRange(...typing)
  }
}
function drawDetail() {
  const box = $('#a-detail')
  const a = alerts().find((x) => x.key === state.selected)
  if (!a) {
    shownFrame = ''
    put(box, el('div', { class: 'a-detail-empty' }, el('p', { text: alerts().length ? 'Choose an alert to see it.' : '' }), el('p', { class: 'hint', text: 'Right-click an alert for everything you can do with it · / to search · ↑↓ to move · A acknowledge · D dismiss · E explain' })))
    return
  }
  const codebases = state.data.codebases ?? []
  // The feed's own codebase, when its settings name one (asked for): the agent's chats open there without asking.
  const feedCodebase = codebases.some((c) => c.id === state.data.feed?.codebase) ? state.data.feed.codebase : undefined
  if (feedCodebase) state.codebase = feedCodebase
  else if (!codebases.some((c) => c.id === state.codebase)) state.codebase = codebases[0]?.id
  const codebase = el('select', { 'aria-label': 'Codebase for the chat', title: 'The codebase the chat opens in', onchange: () => ((state.codebase = codebase.value), localStorage.setItem('alerts-codebase', codebase.value)) }, ...codebases.map((c) => el('option', { value: c.id, text: c.name })))
  if (state.codebase) codebase.value = state.codebase
  const skillLine = a.skillName
    ? a.skillKnown === false
      ? el('div', { class: 'a-skill missing' }, svg('book'), el('span', {}, 'Linked to the skill ', el('b', { text: a.skillName }), ', which does not exist yet. '), el('button', { class: 'a-link', text: 'Write it with the agent…', onclick: () => send('createSkill', { key: a.key, codebase: state.codebase }) }))
      : el('div', { class: 'a-skill' }, svg('book'), el('span', {}, 'Explained by the skill ', el('b', { text: a.skillName })))
    : el('div', { class: 'a-skill none' }, svg('book'), el('span', { text: 'No skill is associated with this alert. ' }), el('button', { class: 'a-link', text: 'Create a skill for alerts like this with the agent…', onclick: () => send('createSkill', { key: a.key, codebase: state.codebase }) }))
  const ex = state.explanation?.key === a.key ? state.explanation : undefined
  const explanation = ex
    ? detailSection(
        'explain',
        ex.pending ? 'Explaining…' : ex.noSkill ? 'No skill' : ex.ok === false ? 'Explanation failed' : 'Explanation',
        ex.pending ? '' : ex.ok === false ? ex.error : firstLine(ex.text),
        [
          el(
            'div',
            { class: `a-explain${ex.ok === false ? ' error' : ''}` },
            ex.pending ? el('div', { class: 'a-dots' }, el('i'), el('i'), el('i')) : ex.ok === false ? el('p', { text: ex.error }) : el('div', { class: 'a-md' }, ...markdown(ex.text ?? '')),
            ex.pending ? null : el('div', { class: 'a-explain-foot' }, el('button', { class: 'a-link', text: 'Remove the explanation', onclick: () => ((state.explanation = undefined), renderDetail()) })),
          ),
        ],
        { icon: 'spark', tone: ex.ok === false ? 'error' : 'accent' },
      )
    : null
  const fields = Object.entries(a.fields ?? {})
  // The page takes Fire Code's mode and accent, and is drawn again when either changes (the address changes with them).
  const accent = (validHex(appearance.accent) ? appearance.accent : '#f26b1d').slice(1)
  // Relative: WebView2 serves Fire Code's pages from http://sun.localhost/, so a sun:// address in a frame is refused
  // ("This content is blocked").
  // The agent's repair is shown when there is one, unless the user switched back to the alert as recorded.
  const asRepaired = a.repaired === true && !state.recorded.has(a.key)
  const src = `alert-html?f=${encodeURIComponent(feedName)}&k=${encodeURIComponent(a.key)}&dark=${isDark() ? 1 : 0}&a=${accent}${asRepaired ? '&v=agent' : ''}`
  // The frame is kept while the same alert is on screen in the same theme: rebuilding it would reload the alert.
  const frame = shownFrame === src && box.querySelector('iframe') ? box.querySelector('iframe') : el('iframe', { class: 'a-frame', sandbox: '', src, title: 'The alert as recorded', referrerpolicy: 'no-referrer' })
  shownFrame = src
  const handled = a.state === 'acknowledged' || a.state === 'dismissed' || a.state === 'snoozed'
  put(
    box,
    el(
      'div',
      { class: `a-detail-head lv-${a.level}` },
      el(
        'div',
        { class: 'a-detail-title' },
        el('span', { class: `orb lv-${a.level}` }),
        el('h2', { text: a.title || '(untitled)' }),
        state.layout === 'tiles' ? el('button', { class: 'hbtn a-drawer-close', title: 'Close (Esc)', 'aria-label': 'Close', onclick: closeDrawer }, svg('close')) : null,
      ),
      el(
        'div',
        { class: 'a-detail-meta' },
        el('span', { class: `a-sev big lv-${a.level}`, text: a.severity }),
        a.source ? el('button', { class: 'a-src link', text: a.source, title: 'Only alerts from this source', onclick: () => ((state.source = a.source), render()) }) : null,
        el('span', { class: 'a-detail-time', text: `${fullStamp(a.at)} · ${ago(a.at)}`, title: `Came at ${new Date(a.at).toISOString().replace('T', ' ').replace(/\.\d+Z$/, '')} UTC` }),
        a.format ? el('span', { class: 'muted a-format', text: a.format === 'text' ? 'Plain text' : 'HTML', title: 'What the message was in the index' }) : null,
        badge(a),
        a.ackedUntil ? el('span', { class: 'muted', text: `until ${stamp(a.ackedUntil * 1000)}` }) : null,
        a.snoozedUntil && a.state === 'snoozed' ? el('span', { class: 'muted', text: `until ${stamp(a.snoozedUntil * 1000)}` }) : null,
      ),
      el(
        'div',
        { class: 'a-detail-actions' },
        // Information and all clear need no acknowledging (asked for): only problems get these two.
        !needsAttention(a.level)
          ? el('span', { class: 'a-info-note', text: 'Information - nothing to acknowledge' })
          : a.state === 'acknowledged'
            ? el('button', { class: 'a-btn', onclick: () => send('unack', { keys: [a.key] }) }, svg('undo'), 'Take back')
            : el('button', { class: 'a-btn primary', onclick: () => send('ack', { keys: [a.key] }), oncontextmenu: (e) => (e.preventDefault(), ackMenu(e.currentTarget, a)) }, svg('check'), 'Acknowledge'),
        needsAttention(a.level) ? el('button', { class: 'a-btn', onclick: (e) => snoozeMenu(e.currentTarget, (args) => send('snooze', { keys: [a.key], ...args }), a.state === 'snoozed', () => send('unsnooze', { keys: [a.key] })) }, svg('moon'), 'Snooze') : null,
        a.state === 'dismissed' || handled
          ? el('button', { class: 'a-btn', onclick: () => send('restore', { keys: [a.key] }) }, svg('undo'), 'Restore')
          : el('button', { class: 'a-btn', id: 'a-dismiss', onclick: (e) => reasonPicker(e.currentTarget, 1, (comment) => send('dismiss', { keys: [a.key], ...(comment ? { comment } : {}) })) }, svg('trash'), 'Dismiss…'),
        a.state === 'hidden'
          ? el('button', { class: 'a-btn primary', onclick: () => send('unhide', { keys: [a.key] }) }, svg('eye'), 'Make visible')
          : el('button', { class: 'a-btn', title: 'Put it out of view - it stays under Hidden', onclick: () => hideAlerts([a.key]) }, svg('hide'), 'Hide'),
        el('span', { class: 'spacer' }),
        el('button', { class: 'a-btn', title: a.skillName ? `Explain it with the skill ${a.skillName}` : 'No skill is associated - it says so', onclick: () => explain(a) }, svg('spark'), 'Explain'),
        el('button', { class: 'a-btn', title: 'Open a chat about this alert, filled in for you to send', onclick: () => send('chat', { key: a.key, codebase: state.codebase }) }, svg('chat'), 'Ask the agent'),
        codebases.length > 1 && !feedCodebase ? codebase : null,
      ),
      skillLine,
      agentLine(a),
      jobLine(a),
    ),
    // Every part below the header folds (asked for: "make all the sections collapsible so that opened section can take
    // full height"): what is open shares the height, and the message takes all that is left.
    el(
      'div',
      { class: 'a-secs' },
      explanation,
      agentSection(a),
      fields.length
        ? detailSection('fields', 'Fields', `${fields.length} field${fields.length === 1 ? '' : 's'} · ${fields.slice(0, 3).map(([k, v]) => `${k}: ${v}`).join(' · ')}`, [el('table', { class: 'a-fields' }, ...fields.map(([k, v]) => el('tr', {}, el('th', { text: k }), el('td', { text: v }))))], { icon: 'list' })
        : null,
      actionsSection(a),
      historySection(a),
      detailSection(
        'message',
        'Message',
        `${a.format === 'text' ? 'Plain text' : 'HTML'}${asRepaired ? ' · shown as repaired by the agent' : ''}`,
        [repairBar(a, asRepaired), el('div', { class: 'a-frame-wrap' }, frame)],
        { icon: 'mail' },
      ),
    ),
  )
}

/** Which parts of an alert are open, kept for every alert of every feed (the choice is about the window, not one alert). */
const SECTION_IDS = ['explain', 'agent', 'fields', 'actions', 'before', 'message']
// Folded at first: the fields (their first few are in the folded line) and what came before - they took the message's height.
const SECTION_DEFAULT = { explain: true, agent: true, fields: false, actions: true, before: false, message: true }
function sectionOpen(id, fallback) {
  const saved = localStorage.getItem(`alerts-section-${id}`)
  return saved === null ? (fallback ?? SECTION_DEFAULT[id] ?? true) : saved === '1'
}
function setSectionOpen(id, open) {
  localStorage.setItem(`alerts-section-${id}`, open ? '1' : '0')
}
/** Open this part alone, the rest folded, so it takes the whole height. */
function sectionAlone(id) {
  for (const other of SECTION_IDS) setSectionOpen(other, other === id)
  renderDetail()
}
const firstLine = (text) => (text ?? '').replace(/[#*_`>]/g, '').split('\n').map((l) => l.trim()).find(Boolean) ?? ''

/**
 * A part of the alert that folds: a header line - its name and, folded, what it holds in one line - and its body. The
 * body stays in the page when folded (hidden), so the message's frame is not loaded again when it is opened.
 */
function detailSection(id, title, summary, body, { icon, open, tone } = {}) {
  const isOpen = sectionOpen(id, open)
  const toggle = () => (setSectionOpen(id, !isOpen), renderDetail())
  return el(
    'section',
    { class: `a-sec a-sec-${id}${isOpen ? ' open' : ''}${tone ? ` tone-${tone}` : ''}`, 'data-section': id },
    el(
      'div',
      { class: 'a-sec-head' },
      el(
        'button',
        { class: 'a-sec-toggle', 'aria-expanded': isOpen ? 'true' : 'false', title: isOpen ? `Fold ${title.toLowerCase()} (double-click: only this)` : `Open ${title.toLowerCase()} (double-click: only this)`, onclick: toggle, ondblclick: (e) => (e.preventDefault(), sectionAlone(id)) },
        el('span', { class: 'a-caret', text: isOpen ? '▾' : '▸' }),
        icon ? svg(icon) : null,
        el('b', { text: title }),
        summary ? el('span', { class: 'a-sec-summary', text: summary }) : null,
      ),
      el('button', { class: 'a-sec-alone', title: `Only ${title.toLowerCase()} - fold the rest so it takes the whole height`, 'aria-label': `Only ${title.toLowerCase()}`, onclick: () => sectionAlone(id) }, svg('alone')),
    ),
    el('div', { class: 'a-sec-body', hidden: !isOpen }, ...body),
  )
}

/**
 * Over the alert's message: when it does not display properly, the agent can repair it (asked for: "possible for local
 * agent fix and display it properly? may be we can have a button for it"). The repair is the model's text, so it is
 * labelled as such, words of the recorded alert it lacks are named, and the recorded one is a click away.
 */
function repairBar(a, asRepaired) {
  const r = state.repair?.key === a.key ? state.repair : undefined
  if (r?.pending) return el('div', { class: 'a-repair busy' }, svg('wrench'), el('span', { text: 'The agent is repairing how this alert displays…' }), el('span', { class: 'a-dots' }, el('i'), el('i'), el('i')))
  const error = r?.error ? el('span', { class: 'a-repair-error', text: r.error }) : null
  if (r?.asked) {
    const problem = el('input', { type: 'text', class: 'a-repair-input', placeholder: 'What looks wrong? (optional) e.g. the table is shown as text', 'aria-label': 'What looks wrong' })
    const go = () => repair(a, problem.value)
    problem.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') go()
      if (e.key === 'Escape') {
        e.stopPropagation()
        state.repair = undefined
        renderDetail()
      }
    })
    setTimeout(() => problem.focus(), 0)
    return el(
      'div',
      { class: 'a-repair asking' },
      svg('wrench'),
      problem,
      el('button', { class: 'a-btn primary', onclick: go }, 'Repair'),
      el('button', { class: 'a-btn', onclick: () => ((state.repair = undefined), renderDetail()) }, 'Cancel'),
    )
  }
  if (a.repaired && asRepaired) {
    const missing = a.repairMissing ?? []
    return el(
      'div',
      { class: `a-repair done${missing.length ? ' warn' : ''}` },
      svg('wrench'),
      el(
        'span',
        {},
        el('b', { text: 'Shown as repaired by the agent. ' }),
        missing.length ? `Not in the repair: ${missing.join(', ')} - compare it with the recorded alert.` : 'Every word of the recorded alert is in it.',
      ),
      el('span', { class: 'spacer' }),
      el('button', { class: 'a-link', text: 'Show as recorded', onclick: () => (state.recorded.add(a.key), renderDetail()) }),
      el('button', { class: 'a-link', text: 'Repair again', onclick: () => askRepair(a) }),
      el('button', { class: 'a-link', text: 'Forget the repair', onclick: () => send('unrepair', { key: a.key }) }),
      error,
    )
  }
  return el(
    'div',
    { class: 'a-repair' },
    a.repaired ? el('span', { class: 'muted', text: 'Shown as recorded.' }) : el('span', { class: 'muted', text: 'Not displaying properly?' }),
    el('span', { class: 'spacer' }),
    a.repaired
      ? el('button', { class: 'a-link', text: 'Show the agent\u2019s repair', onclick: () => (state.recorded.delete(a.key), renderDetail()) })
      : el('button', { class: 'a-btn small', title: 'The agent rewrites the alert\u2019s HTML so it displays - the words stay as recorded, and the recorded alert is kept', onclick: () => askRepair(a) }, svg('wrench'), 'Fix display with the agent'),
    error,
  )
}

/** What this computer's monitoring agent decided about it, and why. */
/** Its AutoSys job, as last looked up. */
function jobLine(a) {
  const w = a.jobWatch
  if (!w?.jobs?.length) return null
  return el('div', { class: 'a-agent a-job' }, svg('bot'), el('span', {}, el('b', { text: 'AutoSys' }), ` · looked up ${stamp(w.at * 1000)} - `, el('i', { text: w.state })))
}

function agentLine(a) {
  const n = a.agentNote
  if (!n) return null
  return el('div', { class: `a-agent a-agent-${n.action}` }, svg('bot'), el('span', {}, el('b', { text: `Your agent ${AGENT_WORDS[n.action] ?? n.action}` }), ` · ${stamp(n.at * 1000)} - `, el('i', { text: n.comment })))
}

/** `{{ms}}` in a recorded fact, as local time. */
const localFact = (text) => String(text).replace(/\{\{(-?\d+)\}\}/g, (_, ms) => fullStamp(Number(ms)))

/** The agent asked to look at these alerts again from the start, and act if it finds them over. */
function checkAgain(keys) {
  for (const key of keys) state.asked.set(key, { ...state.asked.get(key), pending: 'check', error: undefined, done: undefined })
  setSectionOpen('agent', true)
  renderDetail()
  send('agentReview', { keys, mode: 'check' })
}
function askWhy(a, question) {
  const before = state.asked.get(a.key) ?? {}
  const thread = before.thread ?? []
  state.asked.set(a.key, { ...before, pending: 'why', error: undefined, done: undefined, draft: '', thread: [...thread, { who: 'you', text: question }] })
  setSectionOpen('agent', true)
  renderDetail()
  send('agentReview', { keys: [a.key], mode: 'why', question, thread })
}

/**
 * The monitoring agent on this alert (asked for: "a way to question it on why it didn't take certain action ... I need a
 * button to ask agent to redo the full check again"): Check again decides afresh and may act; a question is only
 * answered. What Fire Code recorded is shown by itself, so the reason is there even when the model gives none.
 */
function agentSection(a) {
  const asked = state.asked.get(a.key)
  if (!state.data.feed?.agent?.enabled && !a.agentNote && !asked) return null
  const busy = asked?.pending
  const box = el('textarea', { class: 'a-ask-input', rows: '1', 'aria-label': 'Question for the monitoring agent', placeholder: 'Ask it why, e.g. "The job ran fine later - why is this still open?"' })
  box.value = asked?.draft ?? ''
  box.disabled = Boolean(busy)
  const ask = () => box.value.trim() && !busy && askWhy(a, box.value.trim())
  box.addEventListener('input', () => state.asked.set(a.key, { ...state.asked.get(a.key), draft: box.value }))
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      ask()
    }
  })
  const wait = busy ? 'The agent is looking at it' : undefined
  const summary = busy === 'check' ? 'Checking again…' : busy ? 'Answering…' : asked?.done ?? (a.agentNote ? `${AGENT_WORDS[a.agentNote.action] ?? a.agentNote.action} · ${stamp(a.agentNote.at * 1000)}` : 'No decision yet')
  return detailSection('agent', 'Monitoring agent', summary, [
    el(
      'div',
      { class: 'a-ask' },
      asked?.facts?.length ? el('div', { class: 'a-ask-facts' }, el('b', { text: 'What Fire Code recorded' }), el('ul', {}, ...asked.facts.map((f) => el('li', { text: localFact(f) })))) : null,
      ...(asked?.thread ?? []).map((t) => el('div', { class: `a-ask-turn ${t.who}` }, el('b', { text: t.who === 'you' ? 'You' : 'Agent' }), el('div', { class: 'a-md' }, ...(t.who === 'you' ? [el('p', { text: t.text })] : markdown(t.text))))),
      busy ? el('div', { class: 'a-dots' }, el('i'), el('i'), el('i')) : null,
      asked?.error ? el('p', { class: 'a-ask-error', text: asked.error }) : null,
      asked?.done && !busy ? el('p', { class: 'a-ask-done', text: asked.done }) : null,
      el(
        'div',
        { class: 'a-ask-row' },
        el('button', { class: 'a-btn primary', disabled: Boolean(busy), title: wait ?? 'The agent looks at this alert, what came after it and what its tools show, and may dismiss, snooze or acknowledge it', onclick: () => checkAgain([a.key]) }, svg('refresh'), 'Check again'),
        box,
        el('button', { class: 'a-btn', disabled: Boolean(busy), title: wait ?? 'It answers and changes nothing', onclick: ask }, 'Ask'),
      ),
    ),
  ], { icon: 'bot' })
}

/**
 * What people did with it (asked for: "so that team can know it was looked by someone else ... who did that action, also
 * action time and also related comment"): every acknowledgement, snooze, dismissal and undoing, from the team's index.
 */
function actionsSection(a) {
  const list = a.actions ?? []
  const shared = state.data.teamShared !== false
  if (list.length === 0 && shared) return null
  const latest = list[0]
  return detailSection('actions', 'Who acted', latest ? `${list.length} · last: ${ACTION_WORDS[latest.action] ?? latest.action} by ${actorName(latest)}` : 'kept on this computer only', [el(
    'div',
    { class: 'a-actions' },
    list.length
      ? el(
          'ul',
          { class: 'a-actions-list' },
          ...list.map((x) =>
            el(
              'li',
              { class: x.agent ? 'agent' : '' },
              svg(x.agent ? 'bot' : 'person'),
              el('span', {}, el('b', { text: ACTION_WORDS[x.action] ?? x.action }), x.until ? ` until ${stamp(x.until * 1000)}` : '', ' by ', el('b', { text: actorName(x) }), el('span', { class: 'muted', text: ` · ${fullStamp(x.at * 1000)}` }), x.comment ? el('div', { class: 'a-comment', text: `“${x.comment}”` }) : null),
            ),
          ),
        )
      : null,
    shared ? null : el('p', { class: 'muted', text: 'What you do with alerts is kept on this computer only: the team sees who looked once the team history is set up (Settings → Monitoring → Team history).' }),
  )], { icon: 'person' })
}

/**
 * What came before it, from the feed's own index (asked for: "all the alerts are in opensearch already, can be searched
 * anytime to see similar alerts in past"): the same alert - how often, first and last - and the ones alike.
 */
function historySection(a) {
  const p = a.past
  const past = state.past?.key === a.key ? state.past : undefined
  const summary = !p
    ? past?.pending
      ? 'Looking in the feed’s index…'
      : past?.error
        ? `The index could not be asked: ${past.error}`
        : 'Not looked up yet.'
    : p.same === 0
      ? `First time this alert has come${p.similar ? `; ${p.similar}${p.more ? '+' : ''} alike alert${p.similar === 1 ? '' : 's'} came before` : ''}.`
      : `The same alert came ${p.same}${p.more ? ' or more' : ''} time${p.same === 1 ? '' : 's'} before${p.last ? ` - last ${fullStamp(p.last)} (${ago(p.last)})` : ''}${p.first && p.first !== p.last ? `, first ${fullStamp(p.first)}` : ''}${p.similar ? `; ${p.similar} alike alert${p.similar === 1 ? '' : 's'} too` : ''}.`
  const list = past?.data?.list
  return detailSection('before', 'Before', summary, [el(
    'div',
    { class: `a-history${p && p.same > 0 ? ' seen' : ''}${past?.error ? ' error' : ''}` },
    el(
      'div',
      { class: 'a-history-head' },
      el('span', { text: summary }),
      el('span', { class: 'spacer' }),
      list || past?.pending ? null : el('button', { class: 'a-link', text: p ? 'Show them' : 'Look it up', onclick: () => ((state.past = { key: a.key, pending: true }), renderDetail(), send('past', { key: a.key })) }),
      el('button', { class: 'a-link', text: 'Search alerts like it…', onclick: () => openFind({ words: a.title, sources: a.source ? [a.source] : [] }) }),
    ),
    past?.pending ? el('div', { class: 'a-dots' }, el('i'), el('i'), el('i')) : null,
    list
      ? list.length === 0
        ? el('p', { class: 'muted', text: 'Nothing like it came before.' })
        : el(
            'table',
            { class: 'a-past-table' },
            el('tr', {}, el('th', { text: 'When' }), el('th', { text: 'Alert' }), el('th', { text: '' })),
            ...list.map((x) =>
              el(
                'tr',
                { class: x.same ? 'same' : '' },
                el('td', { text: fullStamp(x.at), title: ago(x.at) }),
                el('td', {}, el('span', { class: `a-sev lv-${levelGuess(x.severity)}`, text: x.severity }), ' ', x.title, x.source ? el('span', { class: 'muted', text: ` · ${x.source}` }) : null),
                el('td', { class: 'muted', text: x.same ? 'same alert' : 'alike' }),
              ),
            ),
          )
      : null,
    kindsTable(past?.data?.kinds ?? p?.kinds),
  )], { icon: 'clock', tone: past?.error ? 'error' : p && p.same > 0 ? 'accent' : undefined })
}

/**
 * The alike alerts by kind - by words or by meaning (the meanings cache) - with the decision model's verdict where it
 * judged whether each is the same problem worded differently.
 */
function kindsTable(kinds) {
  if (!Array.isArray(kinds) || kinds.length === 0) return null
  const verdict = (k) =>
    typeof k.sameProblem === 'number'
      ? k.sameProblem >= 0.5
        ? el('span', { class: 'a-same-problem yes', text: `same problem ${k.sameProblem.toFixed(2)}`, title: 'The decision model judged this the same problem, worded differently' })
        : el('span', { class: 'a-same-problem no', text: `different ${k.sameProblem.toFixed(2)}`, title: 'The decision model judged this a different problem' })
      : null
  return el(
    'div',
    { class: 'a-kinds' },
    el('div', { class: 'muted', text: 'Alike alerts, by kind' }),
    el(
      'table',
      { class: 'a-past-table' },
      el('tr', {}, el('th', { text: 'Alert' }), el('th', { text: 'Times' }), el('th', { text: 'Last' }), el('th', { text: '' })),
      ...kinds.slice(0, 12).map((k) =>
        el(
          'tr',
          {},
          el('td', {}, el('span', { class: `a-sev lv-${levelGuess(k.severity)}`, text: k.severity ?? '' }), ' ', k.title ?? '', k.source ? el('span', { class: 'muted', text: ` · ${k.source}` }) : null),
          el('td', { text: String(k.count ?? '') }),
          el('td', { text: k.last ? fullStamp(k.last) : '', title: k.last ? ago(k.last) : '' }),
          el('td', {}, el('span', { class: 'muted', text: k.by === 'meaning' ? `by meaning${typeof k.score === 'number' ? ` ${k.score.toFixed(2)}` : ''}` : 'by words' }), ' ', verdict(k)),
        ),
      ),
    ),
  )
}

const levelGuess = (severity) => LEVEL_OF[(severity ?? '').toLowerCase()] ?? state.data?.feed?.severityMap?.[(severity ?? '').toLowerCase()] ?? 'grey'

/** An optional reason before dismissing (asked for: "while dismissing user can give an optional message why"). */
function reasonPicker(anchor, count, apply) {
  const r = anchor.getBoundingClientRect()
  closeMenu()
  const input = el('textarea', { rows: '3', class: 'a-reason-input', placeholder: 'Why? (optional - the team sees it with your name)', 'aria-label': 'Why dismiss' })
  const go = () => {
    const text = input.value.trim()
    closeMenu()
    apply(text)
  }
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      go()
    }
    if (e.key === 'Escape') {
      e.stopPropagation()
      closeMenu()
    }
  })
  const menu = el(
    'div',
    { class: 'menu a-reason', role: 'dialog', 'aria-label': 'Dismiss' },
    el('div', { class: 'a-menu-label', text: count > 1 ? `Dismiss ${count} alerts` : 'Dismiss this alert' }),
    input,
    el('div', { class: 'a-reason-foot' }, el('button', { class: 'a-btn', onclick: closeMenu }, 'Cancel'), el('button', { class: 'a-btn primary', onclick: go }, 'Dismiss')),
  )
  document.body.append(menu)
  menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 320))}px`
  menu.style.top = `${Math.max(8, Math.min(r.bottom + 4, innerHeight - 180))}px`
  openMenu = menu
  input.focus()
}

// ─── Searching the feed's index ─────────────────────────────────────────────

/** The alert search (asked for: "provide way to search alerts with necessary filters"): opens with these filters filled in. */
function openFind(filters) {
  state.find = { ...state.find, open: true, filters: { ...(filters ?? state.find.filters) }, expanded: undefined }
  if (filters) state.find.data = undefined
  renderFind()
}
function closeFind() {
  state.find.open = false
  renderFind()
}

const toLocalInput = (ms) => (ms == null ? '' : new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16))
const fromLocalInput = (value) => {
  const t = new Date(value).getTime()
  return Number.isFinite(t) ? t : undefined
}

function runFind() {
  const f = state.find.filters
  const list = (text) => (text ?? []).map((x) => x.trim()).filter(Boolean)
  const action = {
    actions: f.actions ?? [],
    who: f.who ?? '',
    comment: f.comment ?? '',
    ...(f.by === 'agent' ? { agent: true } : f.by === 'people' ? { agent: false } : {}),
    ...(f.actFrom != null ? { from: Math.floor(f.actFrom / 1000) } : {}),
    ...(f.actUntil != null ? { until: Math.floor(f.actUntil / 1000) } : {}),
  }
  const filters = { words: f.words ?? '', severities: list(f.severities), sources: list(f.sources), ...(f.from != null ? { from: f.from } : {}), ...(f.until != null ? { until: f.until } : {}), size: 200, action }
  state.find.pending = true
  state.find.error = undefined
  renderFind()
  send('search', { filters })
}

function renderFind() {
  let box = $('#a-find')
  if (!state.find.open) {
    box?.remove()
    return
  }
  const fresh = !box
  if (!box) {
    box = el('div', { id: 'a-find', class: 'a-find-scrim', onclick: (e) => e.target === box && closeFind() })
    document.body.append(box)
  }
  const f = state.find.filters
  const text = (key, placeholder, label) => {
    const node = el('input', { type: 'text', value: Array.isArray(f[key]) ? f[key].join(', ') : f[key] ?? '', placeholder, spellcheck: 'false', 'aria-label': label })
    node.addEventListener('input', () => (f[key] = ['severities', 'sources'].includes(key) ? node.value.split(',') : node.value))
    node.addEventListener('keydown', (e) => e.key === 'Enter' && runFind())
    return node
  }
  const when = (key, label) => {
    const node = el('input', { type: 'datetime-local', value: toLocalInput(f[key]), 'aria-label': label })
    node.addEventListener('change', () => (f[key] = fromLocalInput(node.value)))
    return node
  }
  const row = (label, ...controls) => el('label', { class: 'a-find-row' }, el('span', { text: label }), ...controls)
  const actionBoxes = el(
    'div',
    { class: 'a-find-actions' },
    ...Object.entries(ACTION_WORDS).map(([id, word]) => {
      const node = el('input', { type: 'checkbox', 'aria-label': word })
      node.checked = (f.actions ?? []).includes(id)
      node.addEventListener('change', () => (f.actions = node.checked ? [...new Set([...(f.actions ?? []), id])] : (f.actions ?? []).filter((x) => x !== id)))
      return el('label', { class: 'a-find-check' }, node, word)
    }),
  )
  const by = el('select', { 'aria-label': 'Done by', onchange: () => (f.by = by.value) }, el('option', { value: '', text: 'Anyone' }), el('option', { value: 'people', text: 'People' }), el('option', { value: 'agent', text: 'Monitoring agents' }))
  by.value = f.by ?? ''
  const shared = state.data?.teamShared !== false
  const d = state.find.data
  const results = state.find.pending
    ? el('div', { class: 'a-dots' }, el('i'), el('i'), el('i'))
    : state.find.error
      ? el('p', { class: 'a-repair-error', text: state.find.error })
      : d
        ? el(
            'div',
            { class: 'a-find-results' },
            el('p', { class: 'muted', text: d.alerts.length === 0 ? 'Nothing matches.' : `${d.total > d.alerts.length ? `The newest ${d.alerts.length} of ${d.total}` : `${d.total}`} matching alert${d.total === 1 ? '' : 's'}.` }),
            ...d.alerts.map((x) => findRow(x)),
          )
        : null
  put(
    box,
    el(
      'div',
      { class: 'a-find', role: 'dialog', 'aria-label': 'Search the alerts' },
      el('header', {}, el('h2', { text: 'Search the alerts' }), el('span', { class: 'muted', text: `Every alert in ${state.data?.feed?.index ?? 'the index'}, not only those kept here` }), el('span', { class: 'spacer' }), el('button', { class: 'hbtn', title: 'Close (Esc)', 'aria-label': 'Close', onclick: closeFind }, svg('close'))),
      el(
        'div',
        { class: 'a-find-form' },
        el('h3', { text: 'The alert' }),
        row('Words', text('words', 'disk full -test "out of space"', 'Words')),
        row('Severity', text('severities', 'critical, warning', 'Severity')),
        row('Source', text('sources', 'db1, payments', 'Source')),
        row('Came', when('from', 'Came from'), el('span', { text: 'to' }), when('until', 'Came until')),
        el('h3', { text: 'What was done with it' }),
        shared ? null : el('p', { class: 'muted', text: 'Needs the team history (Settings → Monitoring → Team history).' }),
        row('Action', actionBoxes),
        row('Who', text('who', 'a name or user id', 'Who'), by),
        row('Comment', text('comment', 'words in the comment', 'Comment')),
        row('Done', when('actFrom', 'Done from'), el('span', { text: 'to' }), when('actUntil', 'Done until')),
        el('div', { class: 'a-find-go' }, el('button', { class: 'a-link', text: 'Clear', onclick: () => ((state.find.filters = {}), (state.find.data = undefined), renderFind()) }), el('button', { class: 'a-btn primary', onclick: runFind }, svg('find'), 'Search')),
      ),
      results,
    ),
  )
  if (fresh) box.querySelector('input')?.focus()
}

/** One alert found: open it when it is kept here, else show its message here. */
function findRow(x) {
  const open = state.find.expanded === x.key
  const lv = levelGuess(x.severity)
  const actions = x.actions ?? []
  return el(
    'div',
    { class: `a-find-result lv-${lv}${open ? ' open' : ''}` },
    el(
      'button',
      {
        class: 'a-find-hit',
        onclick: () => {
          if (x.local) {
            closeFind()
            if (!shown().some((a) => a.key === x.key)) {
              state.status = 'all'
              state.levels.clear()
              state.source = ''
              state.search = ''
              $('#a-search').value = ''
              render()
            }
            if (state.layout === 'tiles') openDrawer(x.key)
            else select(x.key)
          } else {
            state.find.expanded = open ? undefined : x.key
            renderFind()
          }
        },
      },
      el('span', { class: `orb small lv-${lv}` }),
      el('span', { class: 'a-find-title', text: x.title || '(untitled)' }),
      el('span', { class: `a-sev lv-${lv}`, text: x.severity }),
      x.source ? el('span', { class: 'a-src', text: x.source }) : null,
      el('span', { class: 'a-time', text: clock(x.at), title: fullStamp(x.at) }),
      actions[0] ? el('span', { class: `a-who${actions[0].agent ? ' agent' : ''}` }, svg(actions[0].agent ? 'bot' : 'person'), `${(ACTION_WORDS[actions[0].action] ?? actions[0].action).split(' ')[0]} · ${actions[0].agent ? actorName(actions[0]) : shortName(actions[0].by)}`) : null,
      el('span', { class: 'muted', text: x.local ? 'open' : open ? 'hide' : 'show' }),
    ),
    open
      ? el(
          'div',
          { class: 'a-find-body' },
          el('p', { class: 'a-find-text', text: plainText(x.html) }),
          actions.length ? el('ul', { class: 'a-actions-list' }, ...actions.map((y) => el('li', {}, svg(y.agent ? 'bot' : 'person'), el('span', {}, el('b', { text: ACTION_WORDS[y.action] ?? y.action }), ` by ${actorName(y)} · ${fullStamp(y.at * 1000)}`, y.comment ? el('div', { class: 'a-comment', text: `“${y.comment}”` }) : null)))) : null,
          el('p', { class: 'muted', text: 'Older than what is kept here, so it opens only here.' }),
        )
      : null,
  )
}

/** An alert's message as text - parsed, never run or shown as HTML. */
function plainText(html) {
  const doc = new DOMParser().parseFromString(String(html ?? ''), 'text/html')
  return (doc.body?.textContent ?? '').replace(/\s+\n/g, '\n').replace(/[ \t]+/g, ' ').trim().slice(0, 4000)
}

function askRepair(a) {
  state.repair = { key: a.key, asked: true }
  renderDetail()
}

function repair(a, problem) {
  state.repair = { key: a.key, pending: true }
  state.recorded.delete(a.key)
  renderDetail()
  send('repair', { key: a.key, problem: problem.trim() })
}

function hideAlerts(keys) {
  send('hide', { keys })
  keys.forEach((k) => state.picked.delete(k))
  if (keys.includes(state.selected)) state.drawer = false
  notice(`${keys.length === 1 ? 'Hidden' : `${keys.length} hidden`}. Find ${keys.length === 1 ? 'it' : 'them'} under Hidden to make ${keys.length === 1 ? 'it' : 'them'} visible again.`)
}

function explain(a) {
  state.explanation = { key: a.key, pending: true }
  setSectionOpen('explain', true)
  renderDetail()
  send('explain', { key: a.key })
}

// ─── Menus ──────────────────────────────────────────────────────────────────

let openMenu
function closeMenu() {
  openMenu?.remove()
  openMenu = undefined
}
function showMenu(items, x, y) {
  closeMenu()
  const menu = el('div', { class: 'menu', role: 'menu' }, ...items.map((item) => (item === '-' ? el('hr') : item === null ? null : item.label ? el('div', { class: 'a-menu-label', text: item.label }) : el('button', { onclick: () => (closeMenu(), item.run()), class: item.danger ? 'danger' : '' }, item.text))))
  document.body.append(menu)
  const box = menu.getBoundingClientRect()
  menu.style.left = `${Math.max(8, Math.min(x, innerWidth - box.width - 8))}px`
  menu.style.top = `${Math.max(8, Math.min(y, innerHeight - box.height - 8))}px`
  openMenu = menu
}
document.addEventListener('pointerdown', (e) => openMenu && !openMenu.contains(e.target) && closeMenu(), true)
addEventListener('blur', closeMenu)

const at = (node) => {
  const r = node.getBoundingClientRect()
  return [r.left, r.bottom + 4]
}

function tomorrowAt(hour) {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  d.setHours(hour, 0, 0, 0)
  return Math.floor(d.getTime() / 1000)
}

function snoozeMenu(anchor, apply, active, end) {
  const [x, y] = at(anchor)
  showMenu(
    [
      { text: 'For 1 hour', run: () => apply({ minutes: 60 }) },
      { text: 'For 4 hours', run: () => apply({ minutes: 240 }) },
      { text: 'Until tomorrow 9:00', run: () => apply({ until: tomorrowAt(9) }) },
      { text: 'For a week', run: () => apply({ minutes: 7 * 1440 }) },
      { text: 'Until…', run: () => untilPicker(anchor, apply) },
      active ? '-' : null,
      active ? { text: 'End the snooze', run: () => (end ? end() : apply({ minutes: 0 })) } : null,
    ],
    x,
    y,
  )
}

function untilPicker(anchor, apply) {
  const [x, y] = at(anchor)
  closeMenu()
  const input = el('input', { type: 'datetime-local', 'aria-label': 'Snooze until' })
  const d = new Date(Date.now() + 3600_000)
  input.value = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
  const menu = el(
    'div',
    { class: 'menu a-until' },
    el('div', { class: 'a-menu-label', text: 'Snooze until' }),
    input,
    el('button', { class: 'a-btn primary', text: 'Snooze', onclick: () => {
      const until = Math.floor(new Date(input.value).getTime() / 1000)
      closeMenu()
      if (Number.isFinite(until)) apply({ until })
    } }),
  )
  document.body.append(menu)
  menu.style.left = `${Math.min(x, innerWidth - 260)}px`
  menu.style.top = `${Math.min(y, innerHeight - 140)}px`
  openMenu = menu
  input.focus()
}

function ackMenu(anchor, a) {
  const [x, y] = at(anchor)
  showMenu(
    [
      { text: 'Acknowledge', run: () => send('ack', { keys: [a.key] }) },
      { text: 'Acknowledge for 1 hour', run: () => send('ack', { keys: [a.key], minutes: 60 }) },
      { text: 'Acknowledge for a day', run: () => send('ack', { keys: [a.key], minutes: 1440 }) },
    ],
    x,
    y,
  )
}

function alertMenu(a, x, y) {
  const keys = state.picked.size > 1 && state.picked.has(a.key) ? [...state.picked] : [a.key]
  const many = keys.length > 1
  const sameSource = alerts().filter((x2) => sourceOf(x2) === sourceOf(a) && x2.state === 'open').map((x2) => x2.key)
  showMenu(
    [
      many ? { label: `${keys.length} alerts` } : null,
      a.state === 'acknowledged' && !many ? { text: 'Take back the acknowledgement', run: () => send('unack', { keys }) } : { text: 'Acknowledge', run: () => send('ack', { keys }) },
      { text: 'Acknowledge for 1 hour', run: () => send('ack', { keys, minutes: 60 }) },
      { text: 'Snooze 1 hour', run: () => send('snooze', { keys, minutes: 60 }) },
      { text: 'Snooze until tomorrow 9:00', run: () => send('snooze', { keys, until: tomorrowAt(9) }) },
      a.state === 'dismissed' || a.state === 'acknowledged' || a.state === 'snoozed' ? { text: 'Restore', run: () => send('restore', { keys }) } : { text: 'Dismiss', run: () => send('dismiss', { keys }) },
      a.state === 'dismissed' ? null : { text: 'Dismiss with a reason…', run: () => reasonPicker(document.querySelector(`[data-key="${a.key}"]`) ?? document.body, keys.length, (comment) => send('dismiss', { keys, ...(comment ? { comment } : {}) })) },
      a.state === 'hidden' ? { text: many ? `Make ${keys.length} visible` : 'Make visible', run: () => send('unhide', { keys }) } : { text: many ? `Hide ${keys.length}` : 'Hide', run: () => hideAlerts(keys) },
      many ? null : { text: state.picked.has(a.key) ? 'Unselect' : 'Select (for actions on several)', run: () => togglePick(a.key) },
      '-',
      many ? null : { text: a.skillName ? `Explain with the skill ${a.skillName}` : 'Explain', run: () => (select(a.key), explain(a)) },
      state.data.feed?.agent?.enabled ? { text: many ? `Have the monitoring agent check ${Math.min(keys.length, 20)} again` : 'Have the monitoring agent check it again', run: () => checkAgain(keys.slice(0, 20)) } : null,
      many ? null : { text: 'Ask the agent about it…', run: () => send('chat', { key: a.key, codebase: state.codebase }) },
      // Where no skill explains it (or the one named is not written yet), the agent writes one - asked for.
      many || (a.skillName && a.skillKnown !== false)
        ? null
        : { text: a.skillName ? `Write the skill ${a.skillName} with the agent…` : 'Create a skill for alerts like this with the agent…', run: () => send('createSkill', { key: a.key, codebase: state.codebase }) },
      { text: a.repaired ? 'Repair how it displays again…' : 'Fix how it displays with the agent…', run: () => (state.layout === 'tiles' ? openDrawer(a.key) : select(a.key), askRepair(a)) },
      '-',
      { text: a.source ? `Only alerts from ${a.source}` : 'Only alerts without a source', run: () => ((state.source = sourceOf(a)), render()) },
      sameSource.length > 1 ? { text: `Acknowledge all ${sameSource.length} open from ${a.source || 'no source'}`, run: () => send('ack', { keys: sameSource }) } : null,
      many ? null : { text: 'Search alerts like it…', run: () => openFind({ words: a.title, sources: a.source ? [a.source] : [] }) },
      { text: 'Copy the title', run: () => navigator.clipboard?.writeText(a.title) },
    ],
    x,
    y,
  )
}

function groupMenu(g, x, y) {
  const open = g.items.filter((a) => a.state === 'open').map((a) => a.key)
  const all = g.items.map((a) => a.key)
  showMenu(
    [
      { label: g.label },
      open.length ? { text: `Acknowledge ${open.length} open`, run: () => send('ack', { keys: open }) } : null,
      open.length && state.data.feed?.agent?.enabled ? { text: `Have the monitoring agent check ${Math.min(open.length, 20)} open again`, run: () => checkAgain(open.slice(0, 20)) } : null,
      open.length ? { text: `Snooze ${open.length} open for 1 hour`, run: () => send('snooze', { keys: open, minutes: 60 }) } : null,
      { text: `Dismiss all ${all.length}`, run: () => send('dismiss', { keys: all }) },
      state.status === 'hidden' ? { text: `Make all ${all.length} visible`, run: () => send('unhide', { keys: all }) } : { text: `Hide all ${all.length}`, run: () => hideAlerts(all) },
      state.groupBy === 'source' ? { text: 'Show only this source', run: () => ((state.source = g.key), render()) } : null,
      { text: 'Select them', run: () => (all.forEach((k) => state.picked.add(k)), renderList(), renderBulk()) },
    ],
    x,
    y,
  )
}

// ─── Keys ───────────────────────────────────────────────────────────────────

// Searching waits for a pause in the typing: every keystroke over tens of thousands of alerts would be felt.
let searchTimer
$('#a-search').addEventListener('input', (e) => {
  state.search = e.target.value
  clearTimeout(searchTimer)
  const run = () => {
    renderToolbar()
    renderList()
  }
  if (alerts().length > 2000) searchTimer = setTimeout(run, 200)
  else run()
})
document.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) {
    if (e.key === 'Escape' && state.find.open && e.target.closest('#a-find')) {
      closeFind()
      return
    }
    if (e.key === 'Escape' && e.target.id === 'a-search') {
      e.target.value = ''
      state.search = ''
      render()
    }
    return
  }
  if (e.key === '/') {
    e.preventDefault()
    $('#a-search').focus()
    return
  }
  if (e.key.toLowerCase() === 'f' && (e.ctrlKey || e.metaKey) && e.shiftKey) {
    e.preventDefault()
    openFind()
    return
  }
  if (e.key === 'Escape' && state.find.open) {
    closeFind()
    return
  }
  if (e.key === 'Escape') {
    closeMenu()
    if (state.drawer && state.picked.size === 0) return closeDrawer()
    state.picked.clear()
    renderList()
    renderBulk()
    return
  }
  const list = shown()
  const index = list.findIndex((a) => a.key === state.selected)
  const a = list[index]
  if (e.key === 'ArrowDown' || e.key === 'j') {
    e.preventDefault()
    const next = list[Math.min(list.length - 1, index + 1)]
    if (next) select(next.key)
  } else if (e.key === 'ArrowUp' || e.key === 'k') {
    e.preventDefault()
    const prev = list[Math.max(0, index - 1)]
    if (prev) select(prev.key)
  } else if (a && e.key === 'a' && !e.ctrlKey && !e.metaKey) send('ack', { keys: [a.key] })
  else if (a && e.key === 'd') {
    const button = $('#a-dismiss')
    if (button) reasonPicker(button, 1, (comment) => send('dismiss', { keys: [a.key], ...(comment ? { comment } : {}) }))
    else send('dismiss', { keys: [a.key] })
  }
  else if (a && e.key === 'e') explain(a)
  else if (a && e.key === 'h') {
    if (a.state === 'hidden') send('unhide', { keys: [a.key] })
    else hideAlerts([a.key])
  }
  else if (a && e.key === 'Enter' && state.layout === 'tiles') openDrawer(a.key)
  else if (e.key === 'a' && e.ctrlKey) {
    e.preventDefault()
    shown().forEach((x) => state.picked.add(x.key))
    renderList()
    renderBulk()
  }
})

/**
 * What changed, from Fire Code (`alerts_app.rs` `feed_patch`): these alerts as they are now - new ones and changed ones -
 * and the keys of those no longer kept. The rest of the list stays as it is.
 */
function applyPatch(patch) {
  const list = state.data.alerts
  const at = new Map(list.map((a, i) => [a.key, i]))
  let added = false
  for (const a of patch.alerts ?? []) {
    const i = at.get(a.key)
    if (i === undefined) {
      list.push(a)
      added = true
    } else list[i] = a
  }
  if (patch.removed?.length) {
    const gone = new Set(patch.removed)
    state.data.alerts = list.filter((a) => !gone.has(a.key))
    for (const k of gone) state.picked.delete(k)
  }
  if (added) state.data.alerts.sort((x, y) => y.at - x.at)
  for (const k of ['level', 'lastPoll', 'error', 'skipped', 'paused', 'snoozeUntil', 'now', 'actionsError', 'agentError', 'teamShared']) if (k in patch) state.data[k] = patch[k]
  refreshStates()
  if (state.selected !== undefined && !state.data.alerts.some((a) => a.key === state.selected)) state.selected = shown()[0]?.key
}

let noticeTimer
function notice(text) {
  const n = $('#g-notice')
  n.textContent = text
  n.hidden = false
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => (n.hidden = true), 6000)
}

window.__sun = {
  receive(message) {
    switch (message.type) {
      case 'feedPatch':
        if (!state.data || state.data.missing) break
        applyPatch(message)
        render()
        break
      case 'pastAlerts':
        state.past = message.ok ? { key: message.key, data: message.data } : { key: message.key, error: message.error }
        if (state.selected === message.key) renderDetail()
        break
      case 'searchResults':
        state.find.pending = false
        state.find.data = message.ok ? message.data : undefined
        state.find.error = message.ok ? undefined : message.error
        state.find.expanded = undefined
        renderFind()
        break
      case 'feedData':
        if (message.appearance) applyAppearance(message.appearance)
        state.data = message
        refreshStates()
        if (message.sheet?.source !== undefined) state.source = message.sheet.source
        if (state.selected === undefined) state.selected = shown()[0]?.key
        render()
        break
      case 'filterSource':
        state.source = message.source
        render()
        break
      case 'appearance':
        applyAppearance(message)
        break
      case 'explanation':
        state.explanation = message.pending ? { key: message.key, pending: true } : message
        if (state.selected === message.key) renderDetail()
        break
      case 'agentReview': {
        for (const key of message.keys ?? []) {
          const next = { ...state.asked.get(key) }
          if (message.pending) {
            // The facts are about one alert: a check of several shows none.
            if (message.keys.length === 1) next.facts = message.facts
          } else {
            next.pending = undefined
            next.error = message.ok ? undefined : message.error
            if (message.ok && message.mode === 'why') next.thread = [...(next.thread ?? []), { who: 'agent', text: message.text }]
            if (message.ok && message.mode === 'check') {
              const n = state.data?.alerts?.find((x) => x.key === key)?.agentNote
              next.done = n ? `Checked again: ${AGENT_WORDS[n.action] ?? n.action}. ${n.comment}` : 'Checked again: no change.'
            }
          }
          state.asked.set(key, next)
        }
        if (!message.pending && message.keys?.length > 1) notice(message.ok ? `The agent checked ${message.keys.length} alerts again and acted on ${message.changed ?? 0}.` : message.error)
        if (message.keys?.includes(state.selected)) renderDetail()
        break
      }
      case 'repaired':
        state.repair = message.ok ? undefined : { key: message.key, error: message.error }
        if (message.ok) state.recorded.delete(message.key)
        if (state.selected === message.key) renderDetail()
        break
      case 'chatStarted':
        notice(message.skill ? `The agent is ready to write the skill in ${message.codebase} - send the message in Fire Code's window.` : `The chat is open in ${message.codebase} - send the message in Fire Code's window.`)
        break
      case 'notice':
        notice(message.text)
        break
    }
  },
}

// Snoozes end and alerts grow older with time alone: states are worked out again here, not sent again.
setInterval(() => {
  if (!state.data || state.data.missing) return
  refreshStates()
  renderHeader()
  renderToolbar()
  renderList()
}, 30_000)
/**
 * The divider between the list and the alert (asked for: "the vertical separator should be adjustable"). Dragged, or
 * moved with the arrow keys; the width is kept for every feed's window; a double-click goes back to the usual width.
 */
const LIST_WIDTH_KEY = 'alerts-list-width'
const LIST_MIN = 220
const DETAIL_MIN = 320
function listWidthLimit(width) {
  const body = $('.a-body')
  const max = Math.max(LIST_MIN, (body?.clientWidth ?? 0) - DETAIL_MIN)
  return Math.round(Math.min(Math.max(width, LIST_MIN), max))
}
function setListWidth(width, keep = true) {
  const body = $('.a-body')
  if (!body) return
  if (width === undefined) {
    body.style.removeProperty('--a-list-w')
    if (keep) localStorage.removeItem(LIST_WIDTH_KEY)
    return
  }
  const w = listWidthLimit(width)
  body.style.setProperty('--a-list-w', `${w}px`)
  if (keep) localStorage.setItem(LIST_WIDTH_KEY, String(w))
}
function wireListSplit() {
  const split = $('#a-split')
  const body = $('.a-body')
  if (!split || !body) return
  const saved = Number(localStorage.getItem(LIST_WIDTH_KEY))
  if (saved > 0) setListWidth(saved, false)
  split.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return
    event.preventDefault()
    split.setPointerCapture?.(event.pointerId)
    split.classList.add('dragging')
    document.body.classList.add('a-resizing')
    const left = body.getBoundingClientRect().left
    const move = (e) => setListWidth(e.clientX - left, false)
    const up = (e) => {
      split.removeEventListener('pointermove', move)
      split.removeEventListener('pointerup', up)
      split.removeEventListener('pointercancel', up)
      split.classList.remove('dragging')
      document.body.classList.remove('a-resizing')
      setListWidth(e.clientX - left)
    }
    split.addEventListener('pointermove', move)
    split.addEventListener('pointerup', up)
    split.addEventListener('pointercancel', up)
  })
  split.addEventListener('dblclick', () => setListWidth(undefined))
  split.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const now = $('#a-list')?.getBoundingClientRect().width ?? 300
    setListWidth(now + (event.key === 'ArrowRight' ? 24 : -24))
  })
  // A narrower window keeps room for the alert.
  window.addEventListener('resize', () => {
    const w = Number(localStorage.getItem(LIST_WIDTH_KEY))
    if (w > 0) setListWidth(w, false)
  })
}
wireListSplit()
applyAppearance()
send('ready')
