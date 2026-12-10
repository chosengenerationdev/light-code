import { describe, expect, it } from 'vitest'

import type { HttpClient, HttpRequestOptions, HttpResponse } from '../platform/http.js'
import { QdrantIndexWriter } from './qdrant/qdrant.js'
import { ensureCollectionRebuilding } from './rebuildCollection.js'
import { CollectionWidthError, VectorStoreError, type VectorIndexWriter } from './vectorStore.js'

/*
 * Reported: "Tool and skill search index not updated - Collection stores 1536-dimensional vectors, but the configured
 * embedding model produces 1024", on every try, after the model was set to 1024 and the local Qdrant folder emptied.
 */
function writer(width: number | undefined, options: { canDelete?: boolean } = {}): VectorIndexWriter & { calls: string[] } {
  let current = width
  const calls: string[] = []
  return {
    kind: 'qdrant',
    calls,
    ensureCollection: (name: string, dims: number) => {
      calls.push(`ensure ${String(dims)}`)
      if (current !== undefined && current !== dims) return Promise.reject(new CollectionWidthError('wrong width', name, current, dims))
      current = dims
      return Promise.resolve()
    },
    ...(options.canDelete === false
      ? {}
      : {
          deleteCollection: () => {
            calls.push('delete')
            current = undefined
            return Promise.resolve()
          },
        }),
    upsert: () => Promise.resolve(),
    deleteByPaths: () => Promise.resolve(),
    listPaths: () => Promise.resolve([]),
    scan: () => Promise.resolve({ documents: [] }),
  } as unknown as VectorIndexWriter & { calls: string[] }
}

describe('a collection at the wrong width', () => {
  it('is made again at the new width, and the caller is told so it starts over', async () => {
    const w = writer(1536)
    expect(await ensureCollectionRebuilding(w, 'docs', 1024)).toBe(true)
    expect(w.calls).toEqual(['ensure 1024', 'delete', 'ensure 1024'])
  })

  it('a collection at the right width is left alone', async () => {
    const w = writer(1024)
    expect(await ensureCollectionRebuilding(w, 'docs', 1024)).toBe(false)
    expect(w.calls).toEqual(['ensure 1024'])
  })

  it('a store that cannot delete keeps the old error', async () => {
    await expect(ensureCollectionRebuilding(writer(1536, { canDelete: false }), 'docs', 1024)).rejects.toBeInstanceOf(CollectionWidthError)
  })
})

describe('Qdrant deleting a collection', () => {
  function http(owned: boolean, log: string[]): HttpClient {
    return {
      request(url: string, options: HttpRequestOptions = {}): Promise<HttpResponse> {
        const method = options.method ?? 'GET'
        log.push(`${method} ${url.replace('http://q', '')}`)
        const payload: unknown = url.endsWith('/points') && method === 'POST'
          ? { result: owned ? [{ id: 0, payload: { light_code_marker: true } }] : [] }
          : method === 'GET'
            ? { result: { config: { params: { vectors: { size: 1536 } } } } }
            : { result: true }
        return Promise.resolve({ status: 200, headers: {}, text: () => Promise.resolve(JSON.stringify(payload)), json: <T,>() => Promise.resolve(payload as T), body: null })
      },
    }
  }

  it('refuses one Light Code did not create', async () => {
    const log: string[] = []
    await expect(new QdrantIndexWriter(http(false, log), { url: 'http://q' }).deleteCollection('theirs')).rejects.toBeInstanceOf(VectorStoreError)
    expect(log.some((line) => line.startsWith('DELETE'))).toBe(false)
  })
})
