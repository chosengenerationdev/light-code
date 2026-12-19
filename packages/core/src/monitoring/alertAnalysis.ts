/**
 * Looking into alerts the way a person would before deciding (asked for: "smart tools so that agent can do smart agentic
 * monitoring or investigation"). Read only, from the feed's own index, the team's monitoring history and - when a feed
 * keeps one - its meanings cache; the decision model judges whether an alike alert is the same *problem*.
 *
 * One implementation for both users of it: the feed's monitoring agent (on the executor host, the feeds handed over by
 * Fire Code) and a chat investigating an alert (the feeds asked of Fire Code over the control line). `AlertAccess` is
 * what differs between them.
 *
 * Exact questions - the same alert, counts, times, trends - are answered exactly (`alertIdentity.ts`, aggregations);
 * meaning only finds alike alerts, and the decision model only ever adds "same problem" to one of those.
 */

import type { OpenSearchClient } from '../rag/opensearch/client.js'
import { pastFromFeed, sameAlertTimes, searchAlertFeed, toAlert, type AlertFeedSpec, type FeedAlert, type PastAlerts } from './alertFeed.js'
import { alertSignature } from './alertIdentity.js'
import { alikeByMeaning, type MeaningsStore } from './alertMeanings.js'
import { usualAtThisTime } from './alertAgent.js'
import type { AlertActionRecord, MonitorHistoryStore } from './history.js'

export interface AlertFeedInfo {
  name: string
  title: string
  storeId: string
  spec: AlertFeedSpec
  /** The feed keeps a meanings cache, on this connection. */
  meaningsStore?: string | undefined
}

/** The alert a question is about: from the index by its document, or as described. */
export interface AlertRef {
  feed: string
  doc?: string | undefined
  title?: string | undefined
  source?: string | undefined
  sameKey?: string | undefined
  /** Epoch ms; now when absent. */
  at?: number | undefined
}

export interface AlertAccess {
  feeds(): Promise<AlertFeedInfo[]>
  client(storeId: string): Promise<OpenSearchClient>
  /** The team's monitoring history, when there is one. */
  team(): Promise<MonitorHistoryStore | undefined>
  /** The feed's meanings cache, when it keeps one and it can be reached. */
  meanings?(feed: AlertFeedInfo): Promise<MeaningsStore | undefined>
  /**
   * The decision model's probability that each candidate is the same problem as the alert (undefined: no decision model,
   * or it could not tell). Asked about a few candidates only.
   */
  sameProblem?(alert: ResolvedAlert, candidates: { signature: string; title: string; source: string; severity: string }[]): Promise<Map<string, number>>
}

export interface ResolvedAlert {
  feed: AlertFeedInfo
  id: string
  at: number
  title: string
  source: string
  severity: string
  sameKey?: string | undefined
  text: string
}

const stripHtml = (html: string): string => html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim()

export async function feedNamed(access: AlertAccess, name: string): Promise<AlertFeedInfo> {
  const feeds = await access.feeds()
  const feed = feeds.find((f) => f.name === name) ?? feeds.find((f) => f.title.toLowerCase() === name.toLowerCase())
  if (feed === undefined) throw new Error(`No alert feed called "${name}". Feeds: ${feeds.map((f) => f.name).join(', ') || 'none'}.`)
  return feed
}

/** The alert asked about, read from its feed's index when a document is named. */
export async function resolveAlert(access: AlertAccess, ref: AlertRef, signal?: AbortSignal): Promise<ResolvedAlert> {
  const feed = await feedNamed(access, ref.feed)
  if (ref.doc !== undefined && ref.doc.length > 0) {
    const client = await access.client(feed.storeId)
    const found = await client.search(feed.spec.index, { query: { ids: { values: [ref.doc] } } }, { size: 1, ...(signal !== undefined ? { signal } : {}) })
    const hit = found.hits[0]
    const alert = hit !== undefined ? toAlert(hit.id, hit.source, feed.spec) : undefined
    if (alert === undefined || typeof alert === 'string') throw new Error(`The alert ${ref.doc} is not in ${feed.spec.index}${typeof alert === 'string' ? ` (${alert})` : ''}.`)
    return { feed, id: alert.id, at: alert.at, title: alert.title, source: alert.source, severity: alert.severity, ...(alert.sameKey !== undefined ? { sameKey: alert.sameKey } : {}), text: stripHtml(alert.html).slice(0, 3000) }
  }
  if (ref.title === undefined || ref.title.trim().length === 0) throw new Error('Name the alert: its document id ("doc") or its title (and source).')
  return { feed, id: '', at: ref.at ?? Date.now(), title: ref.title.trim(), source: ref.source?.trim() ?? '', severity: '', ...(ref.sameKey !== undefined ? { sameKey: ref.sameKey } : {}), text: '' }
}

/** Before the alert: the same alert (exact), alike kinds by words and - with a meanings cache - by meaning, the decision model's "same problem" on the closest. */
export async function alertPast(access: AlertAccess, alert: ResolvedAlert, signal?: AbortSignal): Promise<PastAlerts> {
  const client = await access.client(alert.feed.storeId)
  const past = await pastFromFeed(client, alert.feed.spec, { id: alert.id, at: alert.at, title: alert.title, source: alert.source, sameKey: alert.sameKey }, signal)
  const meanings = await access.meanings?.(alert.feed).catch(() => undefined)
  if (meanings !== undefined) {
    const near = await alikeByMeaning(meanings, alert.feed.name, alert, 8, signal).catch(() => [])
    for (const m of near) {
      const known = past.kinds.find((k) => k.signature === m.signature)
      if (known !== undefined) known.score = m.score
      else past.kinds.push({ signature: m.signature, title: m.title, source: m.source, severity: m.severity, count: 0, last: 0, by: 'meaning', score: m.score })
    }
  }
  // The closest few are judged: by meaning score when there is one, else most recent.
  const ranked = [...past.kinds].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.last - a.last)
  past.kinds = ranked
  if (access.sameProblem !== undefined && ranked.length > 0) {
    const judged = await access.sameProblem(alert, ranked.slice(0, 5)).catch(() => new Map<string, number>())
    for (const kind of ranked) {
      const p = judged.get(kind.signature)
      if (p !== undefined) kind.sameProblem = p
    }
  }
  return past
}

export interface Precedents {
  total: number
  /** How often each action was taken, by people and by agents. */
  byAction: Record<string, { people: number; agents: number }>
  /** The most recent, newest first. */
  recent: { action: string; by: string; agent: boolean; at: number; comment?: string | undefined; until?: number | undefined }[]
  /** An agent's decision a person reversed - what the team did not agree with. */
  overridden: { agentAction: string; agentComment?: string | undefined; reversedBy: string; reversal: string; at: number }[]
}

const REVERSES: Record<string, string> = { dismiss: 'restore', acknowledge: 'unacknowledge', snooze: 'unsnooze' }

/** What people and agents did before with the same alert, from the team's history. */
export async function alertPrecedents(access: AlertAccess, alert: ResolvedAlert): Promise<Precedents | undefined> {
  const team = await access.team()
  if (team === undefined) return undefined
  const actions = await team.precedentActions(alert.feed.name, alert)
  return summarisePrecedents(actions)
}

export function summarisePrecedents(actions: readonly AlertActionRecord[]): Precedents {
  const byAction: Precedents['byAction'] = {}
  for (const a of actions) {
    const entry = (byAction[a.action] ??= { people: 0, agents: 0 })
    if (a.agent === true) entry.agents += 1
    else entry.people += 1
  }
  const overridden: Precedents['overridden'] = []
  const oldestFirst = [...actions].sort((a, b) => a.at - b.at)
  for (const [i, a] of oldestFirst.entries()) {
    if (a.agent !== true || REVERSES[a.action] === undefined) continue
    const reversal = oldestFirst.slice(i + 1).find((b) => b.doc === a.doc && b.agent !== true && b.action === REVERSES[a.action] && b.at - a.at <= 7 * 86_400)
    if (reversal !== undefined) overridden.push({ agentAction: a.action, agentComment: a.comment, reversedBy: reversal.by, reversal: reversal.action, at: reversal.at })
  }
  return {
    total: actions.length,
    byAction,
    recent: [...actions].sort((a, b) => b.at - a.at).slice(0, 8).map((a) => ({ action: a.action, by: a.by, agent: a.agent === true, at: a.at, ...(a.comment !== undefined ? { comment: a.comment } : {}), ...(a.until !== undefined ? { until: a.until } : {}) })),
    overridden: overridden.slice(-5).reverse(),
  }
}

export interface StatsQuery {
  feed: string
  from?: number | undefined
  until?: number | undefined
  interval?: 'hour' | 'day' | undefined
  /** Also counted by this: source or severity. */
  by?: 'source' | 'severity' | undefined
  words?: string | undefined
  sources?: string[] | undefined
  severities?: string[] | undefined
  /** Only occurrences of this alert (exact identity: counted from the candidates read). */
  sameAs?: AlertRef | undefined
}

export interface AlertStats {
  total: number
  from: number
  until: number
  interval: 'hour' | 'day'
  buckets: { at: number; count: number }[]
  /** Counts by source or severity, largest first. */
  by?: { value: string; count: number }[] | undefined
  /** The last 24 hours against the daily average of the 7 days before. */
  trend: { last24h: number; dailyAverageBefore: number }
}

const hourMs = 3_600_000
const dayMs = 86_400_000

/** Counts over time, from the index's own aggregations - thousands of alerts read as a few numbers. */
export async function alertStats(access: AlertAccess, query: StatsQuery, signal?: AbortSignal): Promise<AlertStats> {
  const feed = await feedNamed(access, query.feed)
  const client = await access.client(feed.storeId)
  const until = query.until ?? Date.now()
  const from = query.from ?? until - 7 * dayMs
  const interval = query.interval ?? (until - from > 3 * dayMs ? 'day' : 'hour')
  if (query.sameAs !== undefined) {
    // The same alert is decided exactly - candidates read and normalised - so it is counted here, not by the engine.
    const alert = await resolveAlert(access, { ...query.sameAs, feed: feed.name, at: until }, signal)
    const days = Math.max(1, Math.ceil((until - from) / dayMs))
    const times = await sameAlertTimes(client, feed.spec, { title: alert.title, source: alert.source, sameKey: alert.sameKey, at: until + 1 }, days, signal)
    const size = interval === 'hour' ? hourMs : dayMs
    const counts = new Map<number, number>()
    for (const t of times.filter((t) => t >= from)) counts.set(Math.floor(t / size) * size, (counts.get(Math.floor(t / size) * size) ?? 0) + 1)
    const last24h = times.filter((t) => t > until - dayMs).length
    const before = times.filter((t) => t <= until - dayMs && t > until - 8 * dayMs).length
    return { total: times.filter((t) => t >= from).length, from, until, interval, buckets: [...counts.entries()].sort((a, b) => a[0] - b[0]).map(([at, count]) => ({ at, count })), trend: { last24h, dailyAverageBefore: Math.round((before / 7) * 10) / 10 } }
  }
  const base = await searchFilters(feed.spec, query)
  const timeField = feed.spec.timeField
  const byField = query.by === 'source' ? feed.spec.sourceField || 'source' : query.by === 'severity' ? feed.spec.severityField || 'severity' : undefined
  const aggs = (field: string | undefined): Record<string, unknown> => ({
    over: { date_histogram: { field: timeField, [interval === 'hour' ? 'fixed_interval' : 'calendar_interval']: interval === 'hour' ? '1h' : '1d', min_doc_count: 1 } },
    ...(field !== undefined ? { by: { terms: { field, size: 15 } } } : {}),
  })
  const run = async (field: string | undefined) => client.aggregate(feed.spec.index, { query: { bool: { filter: [...base, { range: { [timeField]: { gte: Math.floor(from), lte: Math.floor(until), format: 'epoch_millis' } } }] } }, aggs: aggs(field) }, signal !== undefined ? { signal } : {})
  // A text field cannot be bucketed; its keyword sub-field usually can.
  const answer = await run(byField).catch(async (error: unknown) => {
    if (byField === undefined) throw error
    return run(`${byField}.keyword`)
  })
  const bucketsOf = (agg: unknown): { key: unknown; doc_count: number }[] => ((agg as { buckets?: { key: unknown; doc_count: number }[] } | undefined)?.buckets ?? [])
  const trendAnswer = await client.aggregate(
    feed.spec.index,
    {
      query: { bool: { filter: [...base, { range: { [timeField]: { gte: Math.floor(until - 8 * dayMs), lte: Math.floor(until), format: 'epoch_millis' } } }] } },
      aggs: { recent: { filter: { range: { [timeField]: { gt: Math.floor(until - dayMs), format: 'epoch_millis' } } } } },
    },
    signal !== undefined ? { signal } : {},
  )
  const last24h = ((trendAnswer.aggregations['recent'] as { doc_count?: number } | undefined)?.doc_count) ?? 0
  return {
    total: answer.total,
    from,
    until,
    interval,
    buckets: bucketsOf(answer.aggregations['over']).map((b) => ({ at: Number(b.key), count: b.doc_count })),
    ...(byField !== undefined ? { by: bucketsOf(answer.aggregations['by']).map((b) => ({ value: String(b.key), count: b.doc_count })) } : {}),
    trend: { last24h, dailyAverageBefore: Math.round(((trendAnswer.total - last24h) / 7) * 10) / 10 },
  }
}

async function searchFilters(spec: AlertFeedSpec, query: StatsQuery): Promise<unknown[]> {
  const filter: unknown[] = []
  const own = spec.query?.trim() ?? ''
  if (own.length > 0) filter.push({ query_string: { query: own } })
  const words = query.words?.trim() ?? ''
  if (words.length > 0) filter.push({ simple_query_string: { query: words, default_operator: 'and', lenient: true } })
  const phrase = (fields: string[], values: string[]) => ({ bool: { should: values.flatMap((v) => fields.map((f) => ({ match_phrase: { [f]: v } }))), minimum_should_match: 1 } })
  const sources = (query.sources ?? []).filter((s) => s.trim().length > 0)
  if (sources.length > 0) filter.push(phrase([spec.sourceField || 'source'], sources))
  const severities = (query.severities ?? []).filter((s) => s.trim().length > 0)
  if (severities.length > 0) filter.push(phrase([spec.severityField || 'severity'], severities))
  return filter
}

export interface ContextKind {
  feed: string
  signature: string
  title: string
  source: string
  severity: string
  count: number
  first: number
  last: number
}

/** What else was alerting around a time, across every feed: by kind, earliest first - one root cause behind several alerts shows here. */
export async function alertContext(access: AlertAccess, at: number, minutes = 30, signal?: AbortSignal): Promise<ContextKind[]> {
  const feeds = await access.feeds()
  const window = Math.max(1, Math.min(minutes, 24 * 60)) * 60_000
  const kinds = new Map<string, ContextKind>()
  await Promise.all(
    feeds.map(async (feed) => {
      const client = await access.client(feed.storeId).catch(() => undefined)
      if (client === undefined) return
      const found = await searchAlertFeed(client, feed.spec, { from: at - window, until: at + window, size: 300 }, signal).catch(() => undefined)
      for (const a of found?.alerts ?? []) {
        const signature = `${feed.name}|${alertSignature(a)}`
        const kind = kinds.get(signature)
        if (kind === undefined) kinds.set(signature, { feed: feed.name, signature: alertSignature(a), title: a.title, source: a.source, severity: a.severity, count: 1, first: a.at, last: a.at })
        else {
          kind.count += 1
          kind.first = Math.min(kind.first, a.at)
          kind.last = Math.max(kind.last, a.at)
        }
      }
    }),
  )
  return [...kinds.values()].sort((a, b) => a.first - b.first).slice(0, 60)
}

export interface Incident {
  sources: string[]
  kinds: { signature: string; title: string; severity: string; count: number }[]
  count: number
  first: number
  last: number
  /** The alerts' document ids (at most 50). */
  docs: string[]
}

/**
 * Alerts grouped into incidents: occurrences of the same alert together, then kinds from the same source within `gapMin`
 * of each other. Exact and deterministic; meaning is not used here.
 */
export function groupIncidents(alerts: readonly Pick<FeedAlert, 'id' | 'at' | 'title' | 'source' | 'severity' | 'sameKey'>[], gapMin = 15): Incident[] {
  const gap = gapMin * 60_000
  const bySource = new Map<string, Pick<FeedAlert, 'id' | 'at' | 'title' | 'source' | 'severity' | 'sameKey'>[]>()
  for (const a of alerts) bySource.set(a.source.toLowerCase(), [...(bySource.get(a.source.toLowerCase()) ?? []), a])
  const incidents: Incident[] = []
  for (const list of bySource.values()) {
    const sorted = [...list].sort((a, b) => a.at - b.at)
    let current: Incident | undefined
    for (const a of sorted) {
      if (current === undefined || a.at - current.last > gap) {
        current = { sources: [a.source], kinds: [], count: 0, first: a.at, last: a.at, docs: [] }
        incidents.push(current)
      }
      const signature = alertSignature(a)
      const kind = current.kinds.find((k) => k.signature === signature)
      if (kind === undefined) current.kinds.push({ signature, title: a.title, severity: a.severity, count: 1 })
      else kind.count += 1
      current.count += 1
      current.last = a.at
      if (current.docs.length < 50) current.docs.push(a.id)
    }
  }
  return incidents.sort((a, b) => b.last - a.last)
}

/** A feed's recent alerts as incidents. */
export async function feedIncidents(access: AlertAccess, feed: string, hours = 6, gapMin = 15, signal?: AbortSignal): Promise<Incident[]> {
  const info = await feedNamed(access, feed)
  const client = await access.client(info.storeId)
  const until = Date.now()
  const found = await searchAlertFeed(client, info.spec, { from: until - Math.max(1, Math.min(hours, 168)) * hourMs, until, size: 500 }, signal)
  return groupIncidents(found.alerts, gapMin)
}

export interface Investigation {
  alert: Omit<ResolvedAlert, 'feed'> & { feed: string }
  past: PastAlerts
  precedents?: Precedents | undefined
  usual: ReturnType<typeof usualAtThisTime>
  around: ContextKind[]
}

/** Everything a person would look at first, in one call. */
export async function investigateAlert(access: AlertAccess, ref: AlertRef, signal?: AbortSignal): Promise<Investigation> {
  const alert = await resolveAlert(access, ref, signal)
  const client = await access.client(alert.feed.storeId)
  const [past, precedents, times, around] = await Promise.all([
    alertPast(access, alert, signal),
    alertPrecedents(access, alert).catch(() => undefined),
    sameAlertTimes(client, alert.feed.spec, { title: alert.title, source: alert.source, sameKey: alert.sameKey, at: alert.at }, 14, signal).catch(() => []),
    alertContext(access, alert.at, 30, signal).catch(() => []),
  ])
  const own = alertSignature(alert)
  const { feed, ...rest } = alert
  return { alert: { ...rest, feed: feed.name }, past, precedents, usual: usualAtThisTime(times, alert.at, 14), around: around.filter((k) => !(k.feed === feed.name && k.signature === own)) }
}

