import type { VectorStoreKind } from '../../config/schema.js'
import type { HttpClient, HttpRequestOptions } from '../../platform/http.js'
import { describeTlsError } from '../../providers/auth/apigeeMtls.js'
import {
  VectorStoreError,
  type VectorMatch,
  type VectorSearchOptions,
  type VectorSearcher,
  type VectorStoreConnection,
} from '../vectorStore.js'

/**
 * A thin OpenSearch REST client.
 *
 * `@opensearch-project/opensearch` carries its own HTTP stack, which invariant 2 forbids —
 * all egress goes through core's `HttpClient` so it stays auditable in one place. The API
 * is plain REST, so this is a small amount of code rather than a workaround.
 *
 * ## This class cannot write. That is structural, not a convention.
 *
 * The model must never create, modify or delete anything in a cluster the organisation
 * runs. Relying on "the tool happens not to call bulk" would put one careless future edit
 * between a chat message and a deleted index, so:
 *
 * 1. `OpenSearchClient` has **no write methods at all**. The object a tool receives cannot
 *    express a write; there is nothing to call.
 * 2. `request` **refuses any HTTP method other than GET, and POST to `_search`**, so a bug
 *    or a crafted index name cannot smuggle one through the one method that does exist.
 * 3. Writing lives in `OpenSearchIndexWriter`, a separate class in a separate file, used
 *    only by the indexer — which a user starts from Settings and no tool can invoke.
 */

/** Kept as a name because it reads well at OpenSearch call sites; the shape is shared. */
export type OpenSearchConnection = VectorStoreConnection

export interface IndexInfo {
  name: string
  /** Document count, when the cluster reports it. Useful for spotting an empty index. */
  docsCount?: number
  /** Human-readable size, e.g. "1.2gb". */
  storeSize?: string
}

export interface SearchHit {
  index: string
  id: string
  score: number
  source: Record<string, unknown>
}

export interface SearchResult {
  hits: SearchHit[]
  /** Total matches, which may exceed the number returned. */
  total: number
  tookMs: number
}

/**
 * Extends `VectorStoreError` so a caller that does not care which backend failed — the
 * indexer, `search_codebase`, the bridge — catches one type rather than a growing list.
 */
/** An error's first sentence - the storage panel lists one per request, and the rest repeats the address. */
function firstSentence(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  const end = text.search(/\.\s/)
  return (end > 0 ? text.slice(0, end) : text).replace(/ by https?:\/\/\S+/, '')
}

/** A cluster's room: the nodes' disks summed, and what its indexes take. Absent parts could not be read. */
export interface ClusterStorage {
  disk?: { total: number; available: number; used: number }
  nodes?: number
  indexBytes?: number
  indexCount?: number
  biggest?: { name: string; bytes: number }[]
  problems: string[]
}

export class OpenSearchError extends VectorStoreError {
  constructor(message: string, status?: number) {
    super(message, status)
    this.name = 'OpenSearchError'
  }
}

/** Index names reach here from model output; anything odd never becomes a path segment. */
export function isSafeIndexName(name: string): boolean {
  // OpenSearch forbids uppercase and these characters anyway; rejecting them here also
  // stops `../` and query-string injection into the request path.
  return /^[a-z0-9][a-z0-9._\-*+]{0,254}$/.test(name) && !name.includes('..')
}

export class OpenSearchClient implements VectorSearcher {
  readonly kind: VectorStoreKind = 'opensearch'

  constructor(
    private readonly http: HttpClient,
    private readonly connection: OpenSearchConnection,
  ) {}

  get label(): string {
    return this.connection.label ?? this.connection.url
  }

  private get base(): string {
    return this.connection.url.replace(/\/+$/, '')
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    const { username, password } = this.connection
    if (username !== undefined && username.length > 0) {
      // Basic auth. `SecretStore` supplied these; they are never read from config (§15).
      headers.Authorization = `Basic ${Buffer.from(`${username}:${password ?? ''}`).toString('base64')}`
    }
    return headers
  }

  /**
   * The single choke point, and it enforces read-only.
   *
   * A GET cannot mutate anything in OpenSearch. The only POST permitted is to `_search`,
   * because search bodies are too large for a query string. Everything else — PUT, DELETE,
   * `_bulk`, `_delete_by_query`, index creation — is refused here rather than merely
   * unused, so no future edit or crafted argument can turn a read client into a writer.
   */
  private async request<T>(
    path: string,
    options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
  ): Promise<T> {
    const method = options.method ?? 'GET'
    const isSearchPost = method === 'POST' && /\/_search(\?|$)/.test(path)
    if (method !== 'GET' && !isSearchPost) {
      throw new OpenSearchError(
        `Refusing ${method} ${path}: this client is read-only. Indexing goes through the ` +
          'indexer, which the user starts from Settings.',
      )
    }

    const url = `${this.base}${path}`
    const request: HttpRequestOptions = {
      method,
      headers: this.headers(),
    }
    if (options.body !== undefined) request.body = JSON.stringify(options.body)
    if (options.signal !== undefined) request.signal = options.signal
    if (this.connection.tls !== undefined) request.tls = this.connection.tls

    let response
    try {
      response = await this.http.request(url, request)
    } catch (error) {
      // Corporate clusters sit behind the same intercepting proxy the gateway does, so the
      // TLS explanation matters here as much as it does for a provider (§10).
      throw new OpenSearchError(`Could not reach ${url}: ${describeTlsError(error)}`)
    }

    if (response.status < 200 || response.status >= 300) {
      const text = await response.text().catch(() => '')
      throw new OpenSearchError(describeStatus(response.status, url, text), response.status)
    }
    return (await response.json()) as T
  }

  /** Cheapest possible reachability and auth check, for Test Connection. */
  async ping(signal?: AbortSignal): Promise<{ clusterName?: string; version?: string }> {
    const info = await this.request<{ cluster_name?: unknown; version?: { number?: unknown } }>('/', {
      ...(signal !== undefined ? { signal } : {}),
    })
    const result: { clusterName?: string; version?: string } = {}
    if (typeof info.cluster_name === 'string') result.clusterName = info.cluster_name
    if (typeof info.version?.number === 'string') result.version = info.version.number
    return result
  }

  /**
   * Lists indexes for the settings dropdown.
   *
   * Hidden and system indexes are filtered out: a cluster typically has dozens of
   * `.opensearch-*` internals that are noise in a picker. `_cat` is often denied to a
   * low-privilege user, which is why the UI always keeps free-text entry (§9).
   */
  async listIndexes(signal?: AbortSignal): Promise<IndexInfo[]> {
    const rows = await this.request<Record<string, unknown>[]>(
      '/_cat/indices?format=json&h=index,docs.count,store.size&s=index',
      { ...(signal !== undefined ? { signal } : {}) },
    )
    if (!Array.isArray(rows)) return []

    return rows
      .map((row) => {
        const name = typeof row.index === 'string' ? row.index : undefined
        if (name === undefined) return undefined
        const info: IndexInfo = { name }
        const docs = row['docs.count']
        if (typeof docs === 'string' && docs.length > 0) info.docsCount = Number.parseInt(docs, 10)
        if (typeof row['store.size'] === 'string') info.storeSize = row['store.size']
        return info
      })
      .filter((info): info is IndexInfo => info !== undefined && !info.name.startsWith('.'))
  }

  /**
   * How much room the cluster has, for Settings → Search (asked for: "how much space is used in the configured OpenSearch,
   * used and available"). Read only, like everything here. `_cluster/stats` first - one request, the nodes' disks and the
   * indexes' size - then `_cat/allocation` and `_cat/indices`, which a user without cluster monitoring rights is more
   * often allowed. What could not be read is said, never guessed.
   */
  async storage(signal?: AbortSignal): Promise<ClusterStorage> {
    const opts = signal !== undefined ? { signal } : {}
    const out: ClusterStorage = { problems: [] }
    const num = (v: unknown): number | undefined => {
      const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
      return Number.isFinite(n) ? n : undefined
    }
    try {
      const stats = await this.request<{ nodes?: { fs?: Record<string, unknown>; count?: { total?: unknown } }; indices?: { count?: unknown; store?: { size_in_bytes?: unknown } } }>(
        '/_cluster/stats?filter_path=nodes.fs,nodes.count.total,indices.count,indices.store.size_in_bytes',
        opts,
      )
      const total = num(stats.nodes?.fs?.['total_in_bytes'])
      const available = num(stats.nodes?.fs?.['available_in_bytes']) ?? num(stats.nodes?.fs?.['free_in_bytes'])
      if (total !== undefined && available !== undefined) out.disk = { total, available, used: Math.max(0, total - available) }
      const nodes = num(stats.nodes?.count?.total)
      if (nodes !== undefined) out.nodes = nodes
      const indexBytes = num(stats.indices?.store?.size_in_bytes)
      if (indexBytes !== undefined) out.indexBytes = indexBytes
      const indexCount = num(stats.indices?.count)
      if (indexCount !== undefined) out.indexCount = indexCount
    } catch (error) {
      out.problems.push(`Cluster stats: ${firstSentence(error)}`)
    }
    if (out.disk === undefined) {
      try {
        const rows = await this.request<Record<string, unknown>[]>('/_cat/allocation?format=json&bytes=b&h=node,disk.used,disk.avail,disk.total', opts)
        let total = 0
        let available = 0
        let used = 0
        let nodes = 0
        for (const row of Array.isArray(rows) ? rows : []) {
          const t = num(row['disk.total'])
          const a = num(row['disk.avail'])
          if (t === undefined || a === undefined) continue
          total += t
          available += a
          used += num(row['disk.used']) ?? t - a
          nodes += 1
        }
        if (nodes > 0) {
          out.disk = { total, available, used }
          out.nodes ??= nodes
          out.problems = []
        }
      } catch (error) {
        out.problems.push(`Disk allocation: ${firstSentence(error)}`)
      }
    }
    try {
      const rows = await this.request<Record<string, unknown>[]>('/_cat/indices?format=json&bytes=b&h=index,store.size', opts)
      const sized = (Array.isArray(rows) ? rows : [])
        .map((row) => ({ name: typeof row['index'] === 'string' ? row['index'] : '', bytes: num(row['store.size']) ?? 0 }))
        .filter((row) => row.name !== '' && !row.name.startsWith('.'))
        .sort((x, y) => y.bytes - x.bytes)
      out.biggest = sized.slice(0, 5)
      if (out.indexBytes === undefined) {
        out.indexBytes = sized.reduce((sum, row) => sum + row.bytes, 0)
        out.indexCount = sized.length
      }
    } catch (error) {
      if (out.indexBytes === undefined) out.problems.push(`Indexes: ${firstSentence(error)}`)
    }
    return out
  }

  /**
   * The index's field mapping, so a query can be built against fields that exist rather
   * than guessed at. Returns a flat `path -> type` map, since nested `properties` are
   * awkward to reason about at the call site.
   */
  async getMapping(index: string, signal?: AbortSignal): Promise<Record<string, string>> {
    if (!isSafeIndexName(index)) throw new OpenSearchError(`"${index}" is not a valid index name.`)

    const body = await this.request<Record<string, { mappings?: { properties?: Record<string, unknown> } }>>(
      `/${encodeURIComponent(index)}/_mapping`,
      { ...(signal !== undefined ? { signal } : {}) },
    )

    const fields: Record<string, string> = {}
    for (const entry of Object.values(body)) {
      collectFields(entry.mappings?.properties, '', fields)
    }
    return fields
  }

  /** Runs a query the caller has already built. */
  async search(
    index: string,
    query: Record<string, unknown>,
    options: { size?: number; signal?: AbortSignal } = {},
  ): Promise<SearchResult> {
    if (!isSafeIndexName(index)) throw new OpenSearchError(`"${index}" is not a valid index name.`)

    const body = await this.request<{
      took?: unknown
      hits?: { total?: unknown; hits?: unknown[] }
    }>(`/${encodeURIComponent(index)}/_search`, {
      method: 'POST',
      body: { size: options.size ?? 10, ...query },
      ...(options.signal !== undefined ? { signal: options.signal } : {}),
    })

    const rawHits = Array.isArray(body.hits?.hits) ? body.hits.hits : []
    const total = body.hits?.total
    return {
      tookMs: typeof body.took === 'number' ? body.took : 0,
      // `total` is an object in modern OpenSearch and a bare number in older ones.
      total:
        typeof total === 'number'
          ? total
          : typeof (total as { value?: unknown })?.value === 'number'
            ? ((total as { value: number }).value)
            : rawHits.length,
      hits: rawHits.map((raw) => {
        const hit = raw as { _index?: unknown; _id?: unknown; _score?: unknown; _source?: unknown }
        return {
          index: typeof hit._index === 'string' ? hit._index : index,
          id: typeof hit._id === 'string' ? hit._id : '',
          score: typeof hit._score === 'number' ? hit._score : 0,
          source: (hit._source ?? {}) as Record<string, unknown>,
        }
      }),
    }
  }

  /**
   * Counts and buckets (`aggs`), no documents: the alert tools' trends read thousands of alerts as a few numbers
   * (`monitoring/alertAnalysis.ts`). Read only, like `search`.
   */
  async aggregate(index: string, query: Record<string, unknown>, options: { signal?: AbortSignal } = {}): Promise<{ total: number; aggregations: Record<string, unknown> }> {
    if (!isSafeIndexName(index)) throw new OpenSearchError(`"${index}" is not a valid index name.`)
    const body = await this.request<{ hits?: { total?: unknown }; aggregations?: Record<string, unknown> }>(`/${encodeURIComponent(index)}/_search`, {
      method: 'POST',
      body: { size: 0, track_total_hits: true, ...query },
      ...(options.signal !== undefined ? { signal: options.signal } : {}),
    })
    const total = body.hits?.total
    return {
      total: typeof total === 'number' ? total : typeof (total as { value?: unknown })?.value === 'number' ? (total as { value: number }).value : 0,
      aggregations: body.aggregations ?? {},
    }
  }

  /**
   * The `VectorSearcher` half: nearest neighbours over a collection Light Code indexed.
   *
   * The kNN body lives here rather than in `search_codebase` because it is the one genuinely
   * OpenSearch-shaped thing about that tool — Qdrant and Chroma each want a different request
   * entirely. With it here, adding a backend touches no tool.
   */
  async searchByVector(
    collection: string,
    vector: readonly number[],
    options: VectorSearchOptions,
  ): Promise<VectorMatch[]> {
    const prefix = options.pathPrefix?.trim()
    /*
     * Both filters go *inside* the knn clause, not after it.
     *
     * OpenSearch applies a knn filter during the search rather than to its output, so asking
     * for ten hits returns ten matching ones. A post-filter would return however many of the
     * global ten happened to match — which, searching a team alias for your own code, is
     * frequently zero, and looks exactly like nothing being indexed.
     */
    const clauses: Record<string, unknown>[] = []
    if (prefix !== undefined && prefix.length > 0) clauses.push({ prefix: { path: prefix } })
    if (options.owner !== undefined) clauses.push({ term: { owner: options.owner } })
    if (options.project !== undefined) {
      const named = { terms: { project: [...options.project.names] } }
      clauses.push(
        options.project.includeUnlabelled
          ? { bool: { should: [named, { bool: { must_not: [{ exists: { field: 'project' } }] } }], minimum_should_match: 1 } }
          : named,
      )
    }

    const body: Record<string, unknown> = {
      /*
       * Returning the stored vector would send a 1024-float array per hit — many times the
       * size of the code it describes, and of no use to the model.
       */
      _source: { excludes: ['vector'] },
      query: {
        knn: {
          vector: {
            vector: [...vector],
            /*
             * Neighbours considered per shard. It must be at least the number of hits wanted,
             * or a filter can leave fewer than requested.
             */
            k: Math.max(options.size, 10),
            ...(clauses.length > 0 ? { filter: { bool: { filter: clauses } } } : {}),
          },
        },
      },
    }

    const result = await this.search(collection, body, {
      size: options.size,
      ...(options.signal !== undefined ? { signal: options.signal } : {}),
    })

    return result.hits.map((hit) => {
      const source = hit.source as {
        path?: unknown
        startLine?: unknown
        endLine?: unknown
        text?: unknown
        owner?: unknown
        project?: unknown
      }
      const match: VectorMatch = {
        id: hit.id,
        score: hit.score,
        text: typeof source.text === 'string' ? source.text : '',
        path: typeof source.path === 'string' ? source.path : hit.id,
      }
      // Left absent when the chunk predates attribution, so "unknown" stays distinct from
      // "mine" everywhere downstream.
      if (typeof source.owner === 'string') match.owner = source.owner
      if (typeof source.project === 'string') match.project = source.project
      if (typeof source.startLine === 'number') match.startLine = source.startLine
      if (typeof source.endLine === 'number') match.endLine = source.endLine
      return match
    })
  }
}

/** Flattens nested `properties` into dotted paths, which is how queries address them. */
function collectFields(properties: Record<string, unknown> | undefined, prefix: string, out: Record<string, string>): void {
  if (properties === undefined) return
  for (const [name, raw] of Object.entries(properties)) {
    const field = raw as { type?: unknown; properties?: Record<string, unknown> }
    const path = prefix.length > 0 ? `${prefix}.${name}` : name
    if (typeof field.type === 'string') out[path] = field.type
    if (field.properties !== undefined) collectFields(field.properties, path, out)
  }
}

/**
 * Status codes turned into something a user can act on. §17: an error names what failed and
 * what to do next — "HTTP 403" alone sends someone to a search engine.
 */
function describeStatus(status: number, url: string, body: string): string {
  const detail = body.trim().length > 0 ? ` ${body.slice(0, 300)}` : ''
  if (status === 401) return `Authentication failed for ${url}. Check the username and password.${detail}`
  if (status === 403) {
    return `Access denied by ${url}. The account may lack permission for this index or for _cat/indices.${detail}`
  }
  if (status === 404) return `Not found at ${url}. The index may not exist.${detail}`
  return `${url} returned HTTP ${status}.${detail}`
}
