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
 */
export function parseAlertTime(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e11 ? Math.round(value * 1000) : Math.round(value)
  if (typeof value !== 'string' || value.trim().length === 0) return undefined
  const trimmed = value.trim()
  if (/^\d+(\.\d+)?$/.test(trimmed)) return parseAlertTime(Number(trimmed))
  const parsed = Date.parse(trimmed)
  return Number.isNaN(parsed) ? undefined : parsed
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
  const named = new Set([spec.timeField, spec.htmlField, spec.titleField, spec.severityField, spec.sourceField, spec.skillField].filter((f): f is string => f !== undefined))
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
    query: str('query'),
    messageFormat: args['messageFormat'] === 'html' || args['messageFormat'] === 'text' ? args['messageFormat'] : 'auto',
  }
}
