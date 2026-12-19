/**
 * Alike alerts by meaning (asked for: "can we make use of decision model to decide on this, if needed local qdrant can be
 * used to maintain this info with embeddings").
 *
 * A **cache**, never a history: one embedding per distinct alert (`alertSignature` - not per document), in a collection
 * of the feed's own on a search connection the user chose (the local Qdrant Fire Code carries is offered first). It is
 * filled from the feed's index as alerts are read, and backfilled once from the last weeks; deleting it loses nothing.
 * Opt-in per feed - switching it on sends alert titles to the embedding endpoint, and the feed dialog says so.
 *
 * It only ever finds *alike* alerts - worded differently, from another source. It never decides that two alerts are the
 * same alert, and never feeds a count or a time (`alertIdentity.ts`); the decision model may then judge whether an
 * alike one is the same *problem*.
 */

import { createHash } from 'node:crypto'

import type { Embedder } from '../rag/embedder.js'
import type { VectorIndexWriter, VectorSearcher } from '../rag/vectorStore.js'
import { alertSignature } from './alertIdentity.js'

export interface MeaningsStore {
  embedder: Embedder
  writer: VectorIndexWriter
  searcher: VectorSearcher
}

export interface MeaningAlert {
  title: string
  source: string
  severity?: string | undefined
  sameKey?: string | undefined
}

export interface AlikeByMeaning {
  signature: string
  title: string
  source: string
  severity: string
  score: number
}

/** The feed's collection: lower case, letters, digits and dashes - a valid name on every backend. */
export function meaningsCollection(feed: string): string {
  const slug = feed.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'feed'
  return `light-code-alert-meanings-${slug}`
}

/** What is embedded: the source and the title, as a person reads them. */
export function meaningText(alert: MeaningAlert): string {
  return `${alert.source.trim().length > 0 ? `${alert.source.trim()}: ` : ''}${alert.title.trim()}`
}

const idOf = (signature: string): string => createHash('sha256').update(signature).digest('hex').slice(0, 32)

/**
 * Embeds the alerts whose kind is not in the cache yet (`known`, filled from the collection's stored signatures and kept
 * up to date here). Returns how many kinds were added.
 */
export async function rememberMeanings(store: MeaningsStore, feed: string, alerts: readonly MeaningAlert[], known: Set<string>, signal?: AbortSignal): Promise<number> {
  const fresh = new Map<string, MeaningAlert>()
  for (const alert of alerts) {
    const signature = alertSignature(alert)
    if (!known.has(signature) && !fresh.has(signature) && alert.title.trim().length > 0) fresh.set(signature, alert)
  }
  if (fresh.size === 0) return 0
  const entries = [...fresh.entries()].slice(0, 500)
  const vectors = await store.embedder.embedBatch(entries.map(([, a]) => meaningText(a)), signal)
  const collection = meaningsCollection(feed)
  await store.writer.ensureCollection(collection, vectors[0]?.length ?? 0, signal)
  await store.writer.upsert(
    collection,
    entries.map(([signature, alert], i) => ({
      id: idOf(signature),
      // The alert as shown, kept whole so a hit can be described without reading the index again.
      text: JSON.stringify({ title: alert.title.slice(0, 300), source: alert.source.slice(0, 200), severity: (alert.severity ?? '').slice(0, 40) }),
      path: signature,
      startLine: 0,
      endLine: 0,
      vector: vectors[i] ?? [],
    })),
    signal,
  )
  for (const [signature] of entries) known.add(signature)
  return entries.length
}

/** The kinds stored already: their signatures, so nothing is embedded twice across restarts. */
export async function knownMeanings(store: MeaningsStore, feed: string, signal?: AbortSignal): Promise<Set<string>> {
  return new Set(await store.writer.listPaths(meaningsCollection(feed), { limit: 50_000, ...(signal !== undefined ? { signal } : {}) }))
}

/** The nearest kinds by meaning - never the alert's own kind. */
export async function alikeByMeaning(store: MeaningsStore, feed: string, alert: MeaningAlert, size = 8, signal?: AbortSignal): Promise<AlikeByMeaning[]> {
  const own = alertSignature(alert)
  const vector = await store.embedder.embed(meaningText(alert), signal)
  const matches = await store.searcher.searchByVector(meaningsCollection(feed), vector, { size: size + 1, ...(signal !== undefined ? { signal } : {}) })
  const out: AlikeByMeaning[] = []
  for (const match of matches) {
    if (match.path === own) continue
    let shown: { title?: unknown; source?: unknown; severity?: unknown } = {}
    try {
      shown = JSON.parse(match.text) as typeof shown
    } catch {
      shown = { title: match.text }
    }
    out.push({ signature: match.path, title: String(shown.title ?? ''), source: String(shown.source ?? ''), severity: String(shown.severity ?? ''), score: match.score })
  }
  return out.slice(0, size)
}
