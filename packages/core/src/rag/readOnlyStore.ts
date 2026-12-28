import type { LightCodeConfig, VectorStoreConfig, VectorStoreKind } from '../config/schema.js'
import type { HttpClient } from '../platform/http.js'

/**
 * Read-only search connections (asked for: "readonly opensearch connections, which can only be used for reference and
 * querying but no changes or updates should be able to made to it").
 *
 * Two layers, and the second is the promise:
 *
 * 1. **Nothing chooses one to write to.** Every feature that keeps something in a store (the codebase index, usage, the
 *    Auditor's record, team reviews, monitoring history...) picks from `writableStores`, so a read-only connection is
 *    never a default and is not offered where one is chosen.
 * 2. **A write is refused before it is sent.** `readOnlyGuard` wraps the HTTP client a connection is reached with and lets
 *    only reads through, whichever client class is asking - so a feature that got its choice wrong, or one added
 *    later, fails with a sentence instead of changing somebody's cluster.
 */

/** A write that was not sent, because its connection is read-only. Never wrapped as "could not reach". */
export class ReadOnlyStoreError extends Error {
  constructor(label: string, method: string, path: string) {
    super(`Not sent: "${label}" is a read-only search connection, so nothing in it may be changed (${method} ${path}). Choose another connection for this, or untick "Read-only" on it in Settings → Search.`)
    this.name = 'ReadOnlyStoreError'
  }
}

/**
 * Whether a request only reads. GET and HEAD do; a POST does only when it is one of the backend's own query endpoints,
 * whose bodies are too large for an address. Anything not recognised counts as a write.
 */
export function isStoreRead(kind: VectorStoreKind, method: string, url: string): boolean {
  const verb = method.toUpperCase()
  if (verb === 'GET' || verb === 'HEAD') return true
  if (verb !== 'POST') return false
  let path: string
  try {
    path = decodeURIComponent(new URL(url).pathname).replace(/\/+$/, '')
  } catch {
    return false
  }
  switch (kind) {
    case 'opensearch':
      // `POST /index/_doc/_search` would create a document called "_search".
      return /\/_(search|msearch|count)$/.test(path) && !/\/_(doc|create|update|bulk)(\/|$)/.test(path)
    case 'qdrant':
      return /\/points\/(search|query|scroll|count)$/.test(path)
    case 'chroma':
      return /\/collections\/[^/]+\/(query|get|count)$/.test(path)
    default:
      return false
  }
}

/**
 * The HTTP client to reach one connection with. `readOnly` is asked at each write rather than once: a connection made
 * read-only in another window must stop the clients already built here.
 */
export function readOnlyGuard(http: HttpClient, store: { kind: VectorStoreKind; label: string }, readOnly: () => boolean | Promise<boolean>): HttpClient {
  return {
    async request(url, options) {
      const method = options?.method ?? 'GET'
      if (!isStoreRead(store.kind, method, url) && (await readOnly())) {
        throw new ReadOnlyStoreError(store.label, method, new URL(url).pathname)
      }
      return http.request(url, options)
    },
  }
}

/** The connections something may be kept in. */
export function writableStores(config: Pick<LightCodeConfig, 'vectorStores'>): [string, VectorStoreConfig][] {
  return Object.entries(config.vectorStores ?? {}).filter(([, store]) => store.readOnly !== true)
}

/** Read-only OpenSearch connections: always searchable by the assistant, beside the active one. */
export function referenceStores(config: Pick<LightCodeConfig, 'vectorStores'>): [string, VectorStoreConfig][] {
  return Object.entries(config.vectorStores ?? {}).filter(([, store]) => store.readOnly === true && store.kind === 'opensearch')
}

/** The OpenSearch connection features share things through: the active one, else the first - never a read-only one. */
export function writableOpenSearch(config: Pick<LightCodeConfig, 'vectorStores' | 'activeVectorStoreId'>): string | undefined {
  const ids = writableStores(config).filter(([, store]) => store.kind === 'opensearch').map(([id]) => id)
  return ids.find((id) => id === config.activeVectorStoreId) ?? ids[0]
}

/** Why a request to `url` may not be made, when it would change something behind a read-only connection. */
export function readOnlyHostRefusal(config: Pick<LightCodeConfig, 'vectorStores'>, method: string, url: URL): string | undefined {
  for (const store of Object.values(config.vectorStores ?? {})) {
    if (store.readOnly !== true) continue
    let host: string
    try {
      host = new URL(store.url).host
    } catch {
      continue
    }
    if (host.toLowerCase() === url.host.toLowerCase() && !isStoreRead(store.kind, method, url.toString())) {
      return new ReadOnlyStoreError(store.label, method, url.pathname).message
    }
  }
  return undefined
}
