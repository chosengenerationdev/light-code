/**
 * A feed's history of alerts in a vector store (asked for: "maintain local history of alerts using local qdrant? to find
 * out if the same alert has occurred in the past", configurable per feed). Fire Code's monitoring executor keeps it -
 * Fire Code has no network of its own (invariant 2) - and Fire Code asks two things of it: record the alerts that just
 * arrived and say for each what came before, and list the past alerts like one the user is looking at.
 *
 * **One point per alert and day, not per alert.** A feed of 10,000 alerts a day is mostly the same few hundred alerts
 * again; a point each would be millions a year (gigabytes of vectors) to answer a question about a few hundred. So a
 * point is an alert's *signature* (its source and its title with the numbers left out - Fire Code computes it,
 * `alerts.rs` `signature`) on one day, holding that day's count and first and last time, and is replaced as the day goes
 * on. "Has the same alert happened before" is then exact: the points carrying this signature, filtered in the engine
 * through the `project` label every backend filters on. "Has something like it" is the vector search, above a threshold
 * the user sets.
 */
import type { Embedder } from '../rag/embedder.js'
import type { VectorDocument, VectorIndexWriter, VectorSearcher } from '../rag/vectorStore.js'

/** One signature's alerts on one day, as Fire Code counted them from what it keeps. */
export interface HistoryDay {
  signature: string
  /** `YYYY-MM-DD`, UTC. */
  day: string
  count: number
  /** Epoch ms. */
  first: number
  last: number
  title: string
  source: string
  severity: string
  /** An excerpt of the message, for the similarity search. */
  text: string
}

/** What came before an alert with this signature: the same alert (other days, and earlier today), and alike ones. */
export interface PastAnswer {
  /** Times the same alert came before this batch. */
  same: number
  /** `same` reached the search's limit: at least that many. */
  more: boolean
  first?: number
  last?: number
  /** Other alerts (another signature) at least `threshold` alike, within the days kept. */
  similar: number
}

export interface PastAlert {
  signature: string
  day: string
  count: number
  first: number
  last: number
  title: string
  source: string
  severity: string
  score: number
  /** The same alert (signature) as the one asked about, rather than one like it. */
  same: boolean
}

export interface AlertHistoryOptions {
  writer: VectorIndexWriter
  searcher: VectorSearcher
  embedder: Embedder
  collection: string
  /** 0-1: how alike another alert must be to count. */
  threshold: number
  keepDays: number
  now?: number
  signal?: AbortSignal
}

/** The collection a feed's history lives in: one per feed, so a feed's history never mixes with another's. */
export function historyCollection(feed: string): string {
  return `fire-code-alerts-${feed.toLowerCase().replace(/[^a-z0-9_-]/g, '-')}`.slice(0, 120)
}

/** The text embedded for a signature: what the alert is, its numbers left out so the same alert embeds alike. */
export function historyText(entry: Pick<HistoryDay, 'source' | 'title' | 'text'>): string {
  return `${entry.source}\n${entry.title}\n${entry.text.slice(0, 400)}`.replace(/\d+/g, '#')
}

const MAX_SAME = 400

interface Stored {
  count: number
  first: number
  last: number
  title: string
  source: string
  severity: string
}

function readStored(text: string): Stored | undefined {
  const line = text.split('\n', 1)[0] ?? ''
  try {
    const parsed = JSON.parse(line) as Partial<Stored>
    if (typeof parsed.count !== 'number' || typeof parsed.last !== 'number') return undefined
    return { count: parsed.count, first: parsed.first ?? parsed.last, last: parsed.last, title: parsed.title ?? '', source: parsed.source ?? '', severity: parsed.severity ?? '' }
  } catch {
    return undefined
  }
}

function dayOfPath(path: string): string {
  return path.split('/').at(-1) ?? ''
}

function cutoffDay(now: number, keepDays: number): string {
  return new Date(now - keepDays * 86_400_000).toISOString().slice(0, 10)
}

/**
 * Records the days just counted and answers, per signature, what came before. Asked *before* writing, so an alert is
 * never its own history: today's point then still holds today's earlier alerts only. Fire Code sends each day's whole
 * count, which replaces the point.
 */
export async function recordAlertHistory(options: AlertHistoryOptions, entries: readonly HistoryDay[]): Promise<Record<string, PastAnswer>> {
  const now = options.now ?? Date.now()
  const oldest = cutoffDay(now, options.keepDays)
  // One embedding per signature: a batch is usually the same few alerts many times.
  const bySignature = new Map<string, HistoryDay[]>()
  for (const entry of entries) bySignature.set(entry.signature, [...(bySignature.get(entry.signature) ?? []), entry])
  const signatures = [...bySignature.keys()]
  if (signatures.length === 0) return {}
  await options.writer.ensureCollection(options.collection, options.embedder.dimensions, options.signal)
  const vectors = await options.embedder.embedBatch(
    signatures.map((s) => historyText(bySignature.get(s)![0]!)),
    options.signal,
  )
  const answers: Record<string, PastAnswer> = {}
  const documents: VectorDocument[] = []
  for (const [index, signature] of signatures.entries()) {
    const vector = vectors[index]!
    const days = bySignature.get(signature)!
    const same = await options.searcher.searchByVector(options.collection, vector, {
      size: MAX_SAME,
      project: { names: [signature], includeUnlabelled: false },
      ...(options.signal !== undefined ? { signal: options.signal } : {}),
    })
    // Searched before this batch is written: today's point still holds only today's earlier alerts.
    let count = 0
    let first: number | undefined
    let last: number | undefined
    for (const match of same) {
      const stored = readStored(match.text)
      if (stored === undefined || dayOfPath(match.path) < oldest) continue
      count += stored.count
      first = first === undefined ? stored.first : Math.min(first, stored.first)
      last = last === undefined ? stored.last : Math.max(last, stored.last)
    }
    const alike = await options.searcher.searchByVector(options.collection, vector, { size: 40, ...(options.signal !== undefined ? { signal: options.signal } : {}) })
    const similar = new Set(
      alike
        .filter((m) => m.project !== signature && m.score >= options.threshold && dayOfPath(m.path) >= oldest)
        .map((m) => m.project ?? m.id),
    ).size
    answers[signature] = { same: count, more: same.length >= MAX_SAME, ...(first !== undefined ? { first } : {}), ...(last !== undefined ? { last } : {}), similar }
    for (const day of days) {
      documents.push({
        id: `alert-${signature}-${day.day}`,
        path: `alerts/${signature}/${day.day}`,
        project: signature,
        startLine: 0,
        endLine: 0,
        vector,
        text: `${JSON.stringify({ count: day.count, first: day.first, last: day.last, title: day.title.slice(0, 300), source: day.source.slice(0, 120), severity: day.severity.slice(0, 40) })}\n${day.text.slice(0, 600)}`,
      })
    }
  }
  await options.writer.upsert(options.collection, documents, options.signal)
  return answers
}

/** The past alerts most like this one - the same alert's days first - for the alert window's History. */
export async function pastAlerts(options: Omit<AlertHistoryOptions, 'writer'>, alert: Pick<HistoryDay, 'signature' | 'source' | 'title' | 'text'>, limit = 15): Promise<PastAlert[]> {
  const now = options.now ?? Date.now()
  const oldest = cutoffDay(now, options.keepDays)
  const vector = await options.embedder.embed(historyText(alert), options.signal)
  const signal = options.signal !== undefined ? { signal: options.signal } : {}
  const [same, alike] = await Promise.all([
    options.searcher.searchByVector(options.collection, vector, { size: 60, project: { names: [alert.signature], includeUnlabelled: false }, ...signal }),
    options.searcher.searchByVector(options.collection, vector, { size: 40, ...signal }),
  ])
  const seen = new Set<string>()
  const out: PastAlert[] = []
  for (const match of [...same, ...alike]) {
    const stored = readStored(match.text)
    const day = dayOfPath(match.path)
    const isSame = match.project === alert.signature
    if (stored === undefined || day < oldest || seen.has(match.path)) continue
    if (!isSame && match.score < options.threshold) continue
    seen.add(match.path)
    out.push({ signature: match.project ?? '', day, count: stored.count, first: stored.first, last: stored.last, title: stored.title, source: stored.source, severity: stored.severity, score: match.score, same: isSame })
  }
  out.sort((a, b) => Number(b.same) - Number(a.same) || b.last - a.last)
  return out.slice(0, limit)
}

/** History older than the days kept, removed (asked once a day). Returns how many day points went. */
export async function pruneAlertHistory(writer: VectorIndexWriter, collection: string, keepDays: number, now = Date.now(), signal?: AbortSignal): Promise<number> {
  const oldest = cutoffDay(now, keepDays)
  const paths = await writer.listPaths(collection, { limit: 500_000, ...(signal !== undefined ? { signal } : {}) })
  const old = paths.filter((p) => p.startsWith('alerts/') && dayOfPath(p) < oldest)
  for (let i = 0; i < old.length; i += 500) await writer.deleteByPaths(collection, old.slice(i, i + 500), signal)
  return old.length
}
