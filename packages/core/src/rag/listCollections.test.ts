import { describe, expect, it } from 'vitest'

import type { HttpClient, HttpResponse } from '../platform/http.js'
import { ChromaIndexWriter } from './chroma/chroma.js'
import { OpenSearchIndexWriter } from './opensearch/writer.js'
import { QdrantIndexWriter } from './qdrant/qdrant.js'

/** Read-only skills pick an existing index (asked: "not listing existing indexes from connection"). */
function http(respond: (url: string) => [number, unknown]): HttpClient {
  return {
    request(url: string): Promise<HttpResponse> {
      const [status, payload] = respond(url)
      return Promise.resolve({ status, headers: {}, text: () => Promise.resolve(JSON.stringify(payload)), json: <T,>() => Promise.resolve(payload as T), body: null })
    },
  }
}

describe('listing the indexes on a connection', () => {
  it('OpenSearch: indexes and aliases, hidden ones left out; a denied index list still gives the aliases', async () => {
    const both = new OpenSearchIndexWriter(
      http((url) => (url.includes('_cat/indices') ? [200, [{ index: 'b-skills' }, { index: '.kibana' }]] : [200, [{ alias: 'team-skills' }]])),
      { url: 'https://os' },
    )
    expect(await both.listCollections()).toEqual(['b-skills', 'team-skills'])
    const denied = new OpenSearchIndexWriter(
      http((url) => (url.includes('_cat/indices') ? [403, { error: 'no' }] : [200, [{ alias: 'team-skills' }]])),
      { url: 'https://os' },
    )
    expect(await denied.listCollections()).toEqual(['team-skills'])
  })

  it('Qdrant and Chroma: their collection names', async () => {
    const qdrant = new QdrantIndexWriter(http(() => [200, { result: { collections: [{ name: 'z' }, { name: 'a' }] } }]), { url: 'http://q' })
    expect(await qdrant.listCollections()).toEqual(['a', 'z'])
    const chroma = new ChromaIndexWriter(http(() => [200, [{ id: '1', name: 'skills' }]]), { url: 'http://c' })
    expect(await chroma.listCollections()).toEqual(['skills'])
  })
})
