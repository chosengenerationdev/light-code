import { alertSignature, stableWords } from './alertIdentity.js'
import type { OpenSearchClient } from '../rag/opensearch/client.js'

/**
 * Alerts another process records in an OpenSearch index, read by Fire Code (asked for: "user will configure an
 * opensearch index, which should have the alert info as html, and severity of the alert, so Fire Code should poll that
 * index and whenever new alert comes it should display them"; then "one more field to show source of the alert").
 *
 * Read only, through `OpenSearchClient` - which has no write method - and only from the index the user named. Fire Code
 * has no network of its own (invariant 2), so its monitoring executor host asks this on its behalf, newest-since a
 * cursor, oldest first, a page at a time. Every field is named by the user (dotted paths), because each team's
 * recording process writes its own shape; nothing is guessed except the usual names when a field is left blank.
 */

export interface AlertFeedSpec {
  index: string
  /** Dotted paths in each document. */
  timeField: string
  htmlField: string
  severityField: string
  titleField?: string | undefined
  sourceField?: string | undefined
  /** A field naming the skill that explains the alert, when the recording process writes one. */
  skillField?: string | undefined
  /**
   * A field holding what makes alerts the same alert - a rule name, check id or fingerprint (`alertIdentity.ts`). With
   * one, the same value is the same alert; without, the source and the normalised title decide.
   */
  keyField?: string | undefined
  /** Narrows the documents: OpenSearch's query string syntax (`env:prod AND NOT team:test`). */
  query?: string | undefined
  /**
   * What the message field holds (asked for: "a way to tell what type alert message is, plain text or html"): `html`
   * is shown as written, `text` is shown as text (line breaks kept, nothing read as markup), `auto` decides per alert.
   */
  messageFormat?: MessageFormat | undefined
}

export type MessageFormat = 'auto' | 'html' | 'text'

export interface FeedAlert {
  /** The document's id: what makes an alert "the same one" on the next poll. */
  id: string
  /** Epoch milliseconds, from `timeField`. */
  at: number
  severity: string
  title: string
  source: string
  /** Always HTML to show: a plain-text message arrives escaped, its line breaks kept. */
  html: string
  /** What the message was in the index. */
  format: 'html' | 'text'
  skill?: string
  /** The same-alert key, when the feed maps one. */
  sameKey?: string
  /** The document's other short scalar fields, for the details table and the search box. */
  fields: Record<string, string>
}

/** Largest HTML kept per alert - an alert page, not an archive. */
export const MAX_ALERT_HTML = 256 * 1024
const MAX_PAGE = 500
const MAX_FIELD = 300

/** A value at a dotted path, also when the document stores the dotted name as one key. */
export function valueAt(doc: Record<string, unknown>, path: string): unknown {
  if (path.length === 0) return undefined
  if (path in doc) return doc[path]
  let current: unknown = doc
  for (const part of path.split('.')) {
    if (current === null || typeof current !== 'object') return undefined
    current = (current as Record<string, unknown>)[part]
  }
  return current
}

const text = (value: unknown): string =>
  value === undefined || value === null ? '' : typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : JSON.stringify(value)

/**
 * Epoch milliseconds from a date field: ISO text, epoch seconds or milliseconds (a number or digits).
 * Undefined when it is none of those - such a document cannot be placed in time and is skipped, said in the answer.
 *
 * **A time written without a zone is UTC** (asked for: "time come from opensearch index will be in UTC"). OpenSearch
 * itself keeps dates in UTC and a zone-less date in an index means UTC; JavaScript reads "2026-12-12 22:50:00" and
 * "2026-12-12T22:50:00" as *local* time, which put every such alert hours away from when it came.
 */
export function parseAlertTime(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e11 ? Math.round(value * 1000) : Math.round(value)
  if (typeof value !== 'string' || value.trim().length === 0) return undefined
  const trimmed = value.trim()
  if (/^\d+(\.\d+)?$/.test(trimmed)) return parseAlertTime(Number(trimmed))
  const iso = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?)$/.exec(trimmed)
  if (iso) {
    const parsed = Date.parse(`${iso[1]}T${iso[2]!.replace(',', '.')}Z`)
    if (!Number.isNaN(parsed)) return parsed
  }
  // Other wordings with no zone of their own ("12/12/2026 22:50", "Dec 12, 2026 22:50"): read as UTC too.
  if (!hasZone(trimmed)) {
    const parsed = Date.parse(`${trimmed} UTC`)
    if (!Number.isNaN(parsed)) return parsed
  }
  const parsed = Date.parse(trimmed)
  return Number.isNaN(parsed) ? undefined : parsed
}

/** Whether date text names its zone: Z, an offset after the time, or a zone word (UTC, GMT, HKT, EST...). A date alone counts as zoned - JavaScript reads it as UTC. */
function hasZone(text: string): boolean {
  if (!/\d:\d/.test(text)) return true
  return /(?:\d(?:Z|z)|[+-]\d{2}:?\d{2}|\b(?!AM\b|PM\b)[A-Z]{2,5}\b)\s*\)?$/.test(text) || /\b(?:UTC|GMT)\b/.test(text)
}

/** The first present of the named field, then the usual names. */
function pick(doc: Record<string, unknown>, named: string | undefined, usual: readonly string[]): unknown {
  for (const path of [named, ...usual]) {
    if (path === undefined || path.trim().length === 0) continue
    const value = valueAt(doc, path.trim())
    if (value !== undefined && value !== null && text(value).length > 0) return value
  }
  return undefined
}

/** Markup in a message: a tag such as `<p>`, `</div>` or `<br/>`. A `<` in prose (`a < b`, `<none>`) is not. */
export function looksLikeHtml(message: string): boolean {
  return /<\/?(?:html|body|div|p|br|span|table|tr|td|th|ul|ol|li|h[1-6]|b|i|em|strong|a|img|pre|code|font|style|hr|blockquote)\b[^>]*>/i.test(message)
}

/** A plain-text message as HTML to show: escaped, line breaks and spacing kept, long lines wrapped. */
export function textToHtml(message: string): string {
  const escaped = message.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  return `<div style="white-space: pre-wrap; overflow-wrap: anywhere; font-family: inherit">${escaped}</div>`
}

/** The message as HTML to show, and what it was. */
export function messageHtml(message: string, format: MessageFormat | undefined): { html: string; format: 'html' | 'text' } {
  const kind = format === 'html' ? 'html' : format === 'text' ? 'text' : looksLikeHtml(message) ? 'html' : 'text'
  return { html: kind === 'html' ? message : textToHtml(message), format: kind }
}

/** One document as an alert, or why it cannot be one. */
export function toAlert(id: string, doc: Record<string, unknown>, spec: AlertFeedSpec): FeedAlert | string {
  const at = parseAlertTime(valueAt(doc, spec.timeField))
  if (at === undefined) return `document ${id} has no time in "${spec.timeField}"`
  const message = text(pick(doc, spec.htmlField, ['html', 'body', 'message']))
  const shown = messageHtml(message, spec.messageFormat)
  const html = shown.html
  const title = text(pick(doc, spec.titleField, ['title', 'subject', 'summary', 'name'])) || (shown.format === 'html' ? message.replace(/<[^>]*>/g, ' ') : message).replace(/\s+/g, ' ').trim().slice(0, 120) || '(untitled alert)'
  const skill = text(pick(doc, spec.skillField, []))
  const sameKey = text(pick(doc, spec.keyField, [])).slice(0, 300)
  const named = new Set([spec.timeField, spec.htmlField, spec.titleField, spec.severityField, spec.sourceField, spec.skillField, spec.keyField].filter((f): f is string => f !== undefined))
  const fields: Record<string, string> = {}
  for (const [key, value] of Object.entries(doc)) {
    if (named.has(key) || value === null || typeof value === 'object') continue
    const shown = text(value)
    if (shown.length > 0 && shown.length <= MAX_FIELD) fields[key] = shown
    if (Object.keys(fields).length >= 40) break
  }
  return {
    id,
    at,
    severity: text(pick(doc, spec.severityField, ['severity', 'level', 'priority'])) || 'unknown',
    title: title.slice(0, 300),
    source: text(pick(doc, spec.sourceField, ['source', 'system', 'application', 'host'])).slice(0, 200),
    html: html.length > MAX_ALERT_HTML ? `${html.slice(0, MAX_ALERT_HTML)}<p><em>(cut: the alert's message was larger than 256 KB)</em></p>` : html,
    format: shown.format,
    ...(skill.length > 0 ? { skill: skill.slice(0, 120) } : {}),
    ...(sameKey.length > 0 ? { sameKey } : {}),
    fields,
  }
}

/** The search: documents at or after `after` (epoch ms), oldest first, narrowed by the user's query string. */
export function feedQuery(spec: AlertFeedSpec, after: number | undefined): Record<string, unknown> {
  const filter: unknown[] = []
  if (after !== undefined) filter.push({ range: { [spec.timeField]: { gte: Math.floor(after), format: 'epoch_millis' } } })
  const query = spec.query?.trim() ?? ''
  if (query.length > 0) filter.push({ query_string: { query } })
  return {
    query: filter.length > 0 ? { bool: { filter } } : { match_all: {} },
    sort: [{ [spec.timeField]: { order: 'asc', unmapped_type: 'date' } }],
  }
}

export interface PollAnswer {
  alerts: FeedAlert[]
  /** True when a whole page came back: there may be more after the newest. */
  more: boolean
  /** Documents that could not be read as alerts, in words (first five). */
  skipped: string[]
}

/** New alerts since `after`, oldest first, at most `size`. */
export async function pollAlertFeed(client: OpenSearchClient, spec: AlertFeedSpec, after: number | undefined, size = 200, signal?: AbortSignal): Promise<PollAnswer> {
  const limit = Math.max(1, Math.min(MAX_PAGE, Math.floor(size)))
  const result = await client.search(spec.index, feedQuery(spec, after), { size: limit, ...(signal !== undefined ? { signal } : {}) })
  const alerts: FeedAlert[] = []
  const skipped: string[] = []
  for (const hit of result.hits) {
    const alert = toAlert(hit.id, hit.source, spec)
    if (typeof alert === 'string') skipped.push(alert)
    else alerts.push(alert)
  }
  return { alerts, more: result.hits.length >= limit, skipped: skipped.slice(0, 5) }
}

/** A document's scalar values by dotted path (`alert.severity`), each cut short - what the mapping shows as an example. */
export function flattenDocument(doc: Record<string, unknown>, prefix = '', into: Record<string, string> = {}): Record<string, string> {
  for (const [key, value] of Object.entries(doc)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) flattenDocument(value as Record<string, unknown>, path, into)
    else if (value !== undefined && value !== null) {
      const shown = text(value).replace(/\s+/g, ' ').trim()
      into[path] = shown.length > 120 ? `${shown.slice(0, 117)}...` : shown
    }
    if (Object.keys(into).length >= 200) break
  }
  return into
}

/** The settings' field names, each a dotted path in the index. */
export type FieldRole = 'timeField' | 'htmlField' | 'severityField' | 'sourceField' | 'titleField' | 'skillField'

const USUAL: Record<FieldRole, readonly string[]> = {
  timeField: ['@timestamp', 'timestamp', 'time', 'date', 'datetime', 'created', 'created_at', 'createdat', 'raised_at', 'event_time', 'alert_time'],
  htmlField: ['html', 'alert_html', 'message_html', 'body_html', 'message', 'body', 'content', 'text', 'description', 'details'],
  severityField: ['severity', 'level', 'priority', 'sev', 'criticality', 'status'],
  sourceField: ['source', 'system', 'application', 'app', 'service', 'host', 'hostname', 'origin', 'component'],
  titleField: ['title', 'subject', 'summary', 'name', 'alert_name', 'alertname', 'headline'],
  skillField: ['skill', 'runbook', 'playbook'],
}

/**
 * A field of the index for each setting, guessed from names (exact, then the last part of a dotted path, case
 * ignored) and, for time, from a field the mapping says is a date. Only offered - the user chooses.
 */
export function suggestMapping(fields: string[], types: Record<string, string>): Partial<Record<FieldRole, string>> {
  const suggested: Partial<Record<FieldRole, string>> = {}
  const taken = new Set<string>()
  const last = (field: string): string => (field.split('.').pop() ?? field).toLowerCase()
  for (const role of Object.keys(USUAL) as FieldRole[]) {
    const usual = USUAL[role]
    const scored = fields
      .filter((f) => !taken.has(f) && !f.endsWith('.keyword'))
      .map((f) => {
        const exact = usual.indexOf(f.toLowerCase())
        const tail = usual.indexOf(last(f))
        const rank = exact >= 0 ? exact : tail >= 0 ? 100 + tail : role === 'timeField' && types[f] === 'date' ? 500 : -1
        return { f, rank }
      })
      .filter((x) => x.rank >= 0)
      .sort((a, b) => a.rank - b.rank)
    const best = scored[0]?.f
    if (best !== undefined) {
      suggested[role] = best
      taken.add(best)
    }
  }
  return suggested
}

/**
 * For the feed's settings: how many documents match, the newest three as alerts, the index's fields with their types,
 * the newest document's values (examples beside each field) and a suggested field for each setting.
 */
export async function testAlertFeed(
  client: OpenSearchClient,
  spec: AlertFeedSpec,
  signal?: AbortSignal,
): Promise<{ total: number; sample: FeedAlert[]; fields: string[]; fieldTypes: Record<string, string>; example: Record<string, string>; suggested: Partial<Record<FieldRole, string>>; skipped: string[] }> {
  const query = feedQuery(spec, undefined)
  // A time field that is not mapped yet must not stop the fields being read: sorted by it only when it is there.
  const result = await client.search(spec.index, { ...query, sort: [{ [spec.timeField]: { order: 'desc', unmapped_type: 'date' } }] }, { size: 3, ...(signal !== undefined ? { signal } : {}) })
  const example = result.hits[0] !== undefined ? flattenDocument(result.hits[0].source) : {}
  let fieldTypes: Record<string, string>
  try {
    fieldTypes = await client.getMapping(spec.index, signal)
  } catch {
    fieldTypes = {}
  }
  const fields = [...new Set([...Object.keys(fieldTypes), ...Object.keys(example)])].filter((f) => !f.endsWith('.keyword')).sort()
  const sample: FeedAlert[] = []
  const skipped: string[] = []
  for (const hit of result.hits) {
    const alert = toAlert(hit.id, hit.source, spec)
    if (typeof alert === 'string') skipped.push(alert)
    else sample.push({ ...alert, html: alert.html.slice(0, 4000) })
  }
  return { total: result.total, sample, fields, fieldTypes, example, suggested: suggestMapping(fields, fieldTypes), skipped }
}

export function alertFeedSpec(args: Record<string, unknown>): AlertFeedSpec {
  const str = (key: string): string | undefined => (typeof args[key] === 'string' && (args[key] as string).trim().length > 0 ? (args[key] as string).trim() : undefined)
  const index = str('index')
  if (index === undefined) throw new Error('Name the index the alerts are recorded in.')
  return {
    index,
    timeField: str('timeField') ?? '@timestamp',
    htmlField: str('htmlField') ?? 'html',
    severityField: str('severityField') ?? 'severity',
    titleField: str('titleField'),
    sourceField: str('sourceField'),
    skillField: str('skillField'),
    keyField: str('keyField'),
    query: str('query'),
    messageFormat: args['messageFormat'] === 'html' || args['messageFormat'] === 'text' ? args['messageFormat'] : 'auto',
  }
}

// ─── The past, and searching, from the feed's own index ─────────────────────────────────────────────────────────────
//
// Asked for: "we don't need local qdrant for history, as all the alerts are in opensearch already". The index another
// process records alerts in *is* the history: whether an alert came before, and searching alerts, are both read from it
// - still read only, still through `OpenSearchClient`.

const USUAL_TITLE = ['title', 'subject', 'summary', 'name'] as const
const USUAL_SOURCE = ['source', 'system', 'application', 'host'] as const
const USUAL_SEVERITY = ['severity', 'level', 'priority'] as const

function fieldsFor(named: string | undefined, usual: readonly string[]): string[] {
  const own = named?.trim() ?? ''
  return own.length > 0 ? [own] : [...usual]
}

/** One of `fields` holds `phrase` - `match_phrase`, so it works on text and keyword fields alike. */
function phraseIn(fields: string[], phrase: string): Record<string, unknown> {
  return { bool: { should: fields.map((f) => ({ match_phrase: { [f]: phrase } })), minimum_should_match: 1 } }
}

/** The fields an alert's title may be in: the named one, else the usual names - and the message, when the title was cut from it. */
function titleFields(spec: AlertFeedSpec): string[] {
  const named = spec.titleField?.trim() ?? ''
  return named.length > 0 ? [named] : [...USUAL_TITLE, spec.htmlField]
}

export interface PastAlert {
  id: string
  at: number
  severity: string
  title: string
  source: string
  /** The same alert (same key, or same source and normalised title); otherwise only alike. */
  same: boolean
}

/** One kind of alert alike the one asked about: every occurrence of it counted together. */
export interface AlikeKind {
  signature: string
  title: string
  source: string
  severity: string
  count: number
  last: number
  /** How it was found: shared words, or meaning (the feed's meanings cache). */
  by: 'words' | 'meaning'
  /** The meanings cache's score, when found by meaning. */
  score?: number | undefined
  /** The decision model's probability that it is the same problem, when it was asked. */
  sameProblem?: number | undefined
}

export interface PastAlerts {
  /** Earlier occurrences of the same alert. */
  same: number
  /** More than could be read (500 candidates, or the index's exact count): "at least". */
  more: boolean
  first?: number | undefined
  last?: number | undefined
  /** Earlier alerts alike - the title's stable words, same source - but not the same alert. */
  similar: number
  /** The newest of both, newest first. */
  list: PastAlert[]
  /** The alike alerts by kind, most recent first (words; meaning and the decision model are added by the host). */
  kinds: AlikeKind[]
}

/** Most candidates read to decide sameness by normalised title. */
const CANDIDATES = 500

/** The filters every "before this alert" question shares: time before it, the feed's own query, the source. */
function pastFilters(spec: AlertFeedSpec, alert: { source: string; sameKey?: string | undefined }, range: Record<string, number>): unknown[] {
  const filter: unknown[] = [{ range: { [spec.timeField]: { ...range, format: 'epoch_millis' } } }]
  const query = spec.query?.trim() ?? ''
  if (query.length > 0) filter.push({ query_string: { query } })
  // With a key the key alone decides; otherwise the source is part of what makes an alert the same.
  const keyed = spec.keyField !== undefined && (alert.sameKey?.trim() ?? '').length > 0
  if (!keyed && alert.source.trim().length > 0) filter.push(phraseIn(fieldsFor(spec.sourceField, USUAL_SOURCE), alert.source.trim()))
  return filter
}

/** Documents that may be the same alert: the same key, or every stable word of the title. */
function sameCandidates(spec: AlertFeedSpec, alert: { title: string; sameKey?: string | undefined }): unknown {
  const key = alert.sameKey?.trim() ?? ''
  if (spec.keyField !== undefined && key.length > 0) return phraseIn([spec.keyField], key)
  const words = stableWords(alert.title).join(' ')
  if (words.length === 0) return phraseIn(titleFields(spec), alert.title.trim())
  return { bool: { should: titleFields(spec).map((f) => ({ match: { [f]: { query: words, operator: 'and' } } })), minimum_should_match: 1 } }
}

/**
 * What came before an alert, from the feed's index (`alertIdentity.ts`): earlier occurrences of the same alert (how
 * many, first and last) and alike alerts by kind. Never the alert itself, never anything after it.
 */
export async function pastFromFeed(
  client: OpenSearchClient,
  spec: AlertFeedSpec,
  alert: { id: string; at: number; title: string; source: string; sameKey?: string | undefined },
  signal?: AbortSignal,
): Promise<PastAlerts> {
  const signature = alertSignature(alert)
  const keyed = spec.keyField !== undefined && (alert.sameKey?.trim() ?? '').length > 0
  const base = pastFilters(spec, alert, { lt: Math.floor(alert.at) })
  const notThis = alert.id.length > 0 ? [{ ids: { values: [alert.id] } }] : []
  const sorted = (order: 'asc' | 'desc') => [{ [spec.timeField]: { order, unmapped_type: 'date' } }]
  const options = (size: number) => ({ size, ...(signal !== undefined ? { signal } : {}) })
  const sameQuery = { bool: { filter: [...base, sameCandidates(spec, alert)], must_not: notThis } }
  const words = stableWords(alert.title)
  const alikeQuery = {
    bool: {
      filter: pastFilters(spec, { source: alert.source }, { lt: Math.floor(alert.at) }),
      must: [{ multi_match: { query: words.join(' ') || alert.title, fields: titleFields(spec), minimum_should_match: '75%' } }],
      must_not: notThis,
    },
  }
  const [newest, oldest, alike] = await Promise.all([
    client.search(spec.index, { query: sameQuery, sort: sorted('desc'), track_total_hits: true }, options(keyed ? 20 : CANDIDATES)),
    client.search(spec.index, { query: sameQuery, sort: sorted('asc') }, options(keyed ? 1 : CANDIDATES)),
    words.length > 0 || alert.title.trim().length > 0 ? client.search(spec.index, { query: alikeQuery, sort: sorted('desc') }, options(200)) : Promise.resolve({ hits: [], total: 0, tookMs: 0 }),
  ])
  const read = (hits: { id: string; source: Record<string, unknown> }[]): FeedAlert[] => hits.map((h) => toAlert(h.id, h.source, spec)).filter((a): a is FeedAlert => typeof a !== 'string')
  // A key was matched by the engine; a title only gave candidates, which are kept when their normalised title is this one.
  const sameNewest = keyed ? read(newest.hits) : read(newest.hits).filter((a) => alertSignature(a) === signature)
  const sameOldest = keyed ? read(oldest.hits) : read(oldest.hits).filter((a) => alertSignature(a) === signature)
  const sameCount = keyed ? newest.total : sameNewest.length
  const more = keyed ? newest.total >= 10_000 : newest.hits.length >= CANDIDATES
  const kinds = new Map<string, AlikeKind>()
  for (const other of read(alike.hits)) {
    const sig = alertSignature(other)
    if (sig === signature) continue
    const kind = kinds.get(sig)
    if (kind === undefined) kinds.set(sig, { signature: sig, title: other.title, source: other.source, severity: other.severity, count: 1, last: other.at, by: 'words' })
    else {
      kind.count += 1
      kind.last = Math.max(kind.last, other.at)
    }
  }
  const alikeList = [...kinds.values()].sort((a, b) => b.last - a.last)
  const list = [
    ...sameNewest.slice(0, 20).map((a) => ({ id: a.id, at: a.at, severity: a.severity, title: a.title, source: a.source, same: true })),
    ...read(alike.hits).filter((a) => alertSignature(a) !== signature).slice(0, 10).map((a) => ({ id: a.id, at: a.at, severity: a.severity, title: a.title, source: a.source, same: false })),
  ]
    .sort((a, b) => b.at - a.at)
    .slice(0, 25)
  return {
    same: sameCount,
    more,
    first: sameOldest[0]?.at,
    last: sameNewest[0]?.at,
    similar: alikeList.reduce((n, k) => n + k.count, 0),
    list,
    kinds: alikeList.slice(0, 20),
  }
}

/** What the alert search filters on - the alert's own fields; what people did is filtered in the team's index. */
export interface AlertSearchFilters {
  /** Words anywhere in the alert (OpenSearch's simple query syntax: `disk -test "out of space"`). */
  words?: string | undefined
  severities?: string[] | undefined
  sources?: string[] | undefined
  /** Epoch ms, inclusive. */
  from?: number | undefined
  until?: number | undefined
  /** Only these documents (from what people did). */
  ids?: string[] | undefined
  size?: number | undefined
}

/** The search: newest first, narrowed by the feed's own query string as always. */
export function searchQuery(spec: AlertFeedSpec, filters: AlertSearchFilters): Record<string, unknown> {
  const filter: unknown[] = []
  const query = spec.query?.trim() ?? ''
  if (query.length > 0) filter.push({ query_string: { query } })
  const range: Record<string, unknown> = {}
  if (typeof filters.from === 'number') range['gte'] = Math.floor(filters.from)
  if (typeof filters.until === 'number') range['lte'] = Math.floor(filters.until)
  if (Object.keys(range).length > 0) filter.push({ range: { [spec.timeField]: { ...range, format: 'epoch_millis' } } })
  const severities = (filters.severities ?? []).map((s) => s.trim()).filter((s) => s.length > 0)
  if (severities.length > 0) filter.push({ bool: { should: severities.map((s) => phraseIn(fieldsFor(spec.severityField, USUAL_SEVERITY), s)), minimum_should_match: 1 } })
  const sources = (filters.sources ?? []).map((s) => s.trim()).filter((s) => s.length > 0)
  if (sources.length > 0) filter.push({ bool: { should: sources.map((s) => phraseIn(fieldsFor(spec.sourceField, USUAL_SOURCE), s)), minimum_should_match: 1 } })
  if (filters.ids !== undefined) filter.push({ ids: { values: filters.ids.slice(0, 1000) } })
  const words = filters.words?.trim() ?? ''
  const must = words.length > 0 ? [{ simple_query_string: { query: words, default_operator: 'and', lenient: true } }] : []
  return {
    query: { bool: { filter, must } },
    sort: [{ [spec.timeField]: { order: 'desc', unmapped_type: 'date' } }],
    track_total_hits: true,
  }
}

export interface AlertSearchAnswer {
  total: number
  /** Newest first; each message cut to 4,000 characters (the whole one is shown when the alert is opened). */
  alerts: FeedAlert[]
}

export async function searchAlertFeed(client: OpenSearchClient, spec: AlertFeedSpec, filters: AlertSearchFilters, signal?: AbortSignal): Promise<AlertSearchAnswer> {
  if (filters.ids !== undefined && filters.ids.length === 0) return { total: 0, alerts: [] }
  const size = Math.max(1, Math.min(MAX_PAGE, Math.floor(filters.size ?? 100)))
  const result = await client.search(spec.index, searchQuery(spec, filters), { size, ...(signal !== undefined ? { signal } : {}) })
  const alerts: FeedAlert[] = []
  for (const hit of result.hits) {
    const alert = toAlert(hit.id, hit.source, spec)
    if (typeof alert !== 'string') alerts.push({ ...alert, html: alert.html.slice(0, 4000) })
  }
  return { total: result.total, alerts }
}

/** When the same alert (`alertIdentity.ts`) came in the `days` before `at`, epoch ms, newest first, at most 500. */
export async function sameAlertTimes(client: OpenSearchClient, spec: AlertFeedSpec, alert: { title: string; source: string; at: number; sameKey?: string | undefined }, days = 14, signal?: AbortSignal): Promise<number[]> {
  const filter = [...pastFilters(spec, alert, { gte: Math.floor(alert.at - days * 86_400_000), lt: Math.floor(alert.at) }), sameCandidates(spec, alert)]
  const result = await client.search(spec.index, { query: { bool: { filter } }, sort: [{ [spec.timeField]: { order: 'desc', unmapped_type: 'date' } }] }, { size: CANDIDATES, ...(signal !== undefined ? { signal } : {}) })
  const signature = alertSignature(alert)
  const keyed = spec.keyField !== undefined && (alert.sameKey?.trim() ?? '').length > 0
  return result.hits
    .map((h) => toAlert(h.id, h.source, spec))
    .filter((a): a is FeedAlert => typeof a !== 'string' && (keyed || alertSignature(a) === signature))
    .map((a) => a.at)
}
