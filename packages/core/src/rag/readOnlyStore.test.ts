import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { ConfigManager } from '../config/manager.js'
import { parseConfig, type LightCodeConfig, type VectorStoreConfig } from '../config/schema.js'
import type { ConfigScope, ConfigStore } from '../platform/config.js'
import type { HttpClient, HttpRequestOptions } from '../platform/http.js'
import { TeamStore } from '../team/admins.js'
import { createSearchOpensearchTool, type OpenSearchTarget } from '../tools/searchOpensearch.js'
import type { ToolExecutionContext } from '../tools/types.js'
import { chooseUsageStore } from '../usage/auto.js'
import { OWNED_INDEX_MARKER } from './opensearch/writer.js'
import { OpenSearchClient } from './opensearch/client.js'
import { isStoreRead, readOnlyGuard, readOnlyHostRefusal, ReadOnlyStoreError, referenceStores, writableOpenSearch } from './readOnlyStore.js'
import { createVectorIndexWriter } from './vectorStoreFactory.js'

const store = (over: Partial<VectorStoreConfig> = {}): VectorStoreConfig => ({ kind: 'opensearch', label: 'Prod', url: 'https://prod.test:9200', ...over })

function recorder(answer: unknown = {}) {
  const sent: string[] = []
  const http: HttpClient = {
    request: async (url: string, options: HttpRequestOptions = {}) => {
      sent.push(`${options.method ?? 'GET'} ${new URL(url).pathname}`)
      return { status: 200, headers: {}, text: async () => JSON.stringify(answer), json: async <T>() => answer as T, body: null }
    },
  }
  return { http, sent }
}

describe('what counts as a read', () => {
  const at = 'https://prod.test:9200'
  it('lets through reading and each backend’s own query endpoints, and nothing else', () => {
    for (const path of ['/logs/_search', '/_search', '/logs/_search?size=1', '/_msearch', '/logs/_count']) expect(isStoreRead('opensearch', 'POST', at + path)).toBe(true)
    expect(isStoreRead('opensearch', 'GET', `${at}/_cat/indices`)).toBe(true)
    for (const [method, path] of [
      ['PUT', '/logs'],
      ['DELETE', '/logs'],
      ['POST', '/logs/_doc'],
      ['POST', '/logs/_doc/_search'],
      ['POST', '/_bulk'],
      ['POST', '/logs/_delete_by_query'],
      ['POST', '/logs/_update_by_query'],
      ['POST', '/_aliases'],
      ['POST', '/logs/_close'],
      ['PATCH', '/logs/_search'],
    ] as const)
      expect(isStoreRead('opensearch', method, at + path), `${method} ${path}`).toBe(false)
    expect(isStoreRead('qdrant', 'POST', `${at}/collections/a/points/search`)).toBe(true)
    expect(isStoreRead('qdrant', 'POST', `${at}/collections/a/points/delete`)).toBe(false)
    expect(isStoreRead('chroma', 'POST', `${at}/api/v2/collections/a/query`)).toBe(true)
    expect(isStoreRead('chroma', 'POST', `${at}/api/v2/collections`)).toBe(false)
  })
})

describe('a read-only connection', () => {
  it('sends no write, from a writer or any other client, and says why', async () => {
    // An index Light Code made itself, so only the connection being read-only stands in the way.
    const { http, sent } = recorder({ logs: { mappings: { _meta: { createdBy: OWNED_INDEX_MARKER } } } })
    const writer = createVectorIndexWriter(http, store({ readOnly: true }), { url: 'https://prod.test:9200', label: 'Prod' })
    await expect(writer.upsert('logs', [{ id: '1', text: 't', path: 'p', startLine: 1, endLine: 1, vector: [1] }])).rejects.toThrow(/"Prod" is a read-only search connection/)
    const team = new TeamStore(readOnlyGuard(http, store(), () => true), { url: 'https://prod.test:9200' }, 'light-code-team-x')
    await expect(team.saveAdmins(['me'], 'me', undefined)).rejects.toThrow(/^Not sent: "Prod" is a read-only/)
    expect(sent.filter((line) => !line.startsWith('GET') && !line.endsWith('_search'))).toEqual([])
  })

  it('is asked at each write, so ticking it elsewhere stops a client already built', async () => {
    const { http, sent } = recorder()
    let readOnly = false
    const guarded = readOnlyGuard(http, store(), async () => readOnly)
    await guarded.request('https://prod.test:9200/x', { method: 'PUT' })
    readOnly = true
    await expect(guarded.request('https://prod.test:9200/x', { method: 'PUT' })).rejects.toBeInstanceOf(ReadOnlyStoreError)
    await guarded.request('https://prod.test:9200/x/_search', { method: 'POST' })
    expect(sent).toEqual(['PUT /x', 'POST /x/_search'])
  })

  it('is never chosen to keep something in, even when it is the active one', () => {
    const config = { vectorStores: { prod: store({ readOnly: true }), team: store({ label: 'Team' }) }, activeVectorStoreId: 'prod' }
    expect(writableOpenSearch(config)).toBe('team')
    expect(chooseUsageStore(config, [])?.store.storeId).toBe('team')
    expect(referenceStores(config).map(([id]) => id)).toEqual(['prod'])
    const only = { vectorStores: { prod: store({ readOnly: true }) }, activeVectorStoreId: 'prod' }
    expect(writableOpenSearch(only)).toBeUndefined()
    expect(chooseUsageStore(only, [])).toBeUndefined()
  })

  it('refuses http_request writes to its server, and only those', () => {
    const config = { vectorStores: { prod: store({ readOnly: true }), team: store({ url: 'https://team.test:9200' }) } }
    expect(readOnlyHostRefusal(config, 'POST', new URL('https://PROD.test:9200/logs/_doc'))).toContain('read-only')
    expect(readOnlyHostRefusal(config, 'POST', new URL('https://prod.test:9200/logs/_search'))).toBeUndefined()
    expect(readOnlyHostRefusal(config, 'GET', new URL('https://prod.test:9200/logs'))).toBeUndefined()
    expect(readOnlyHostRefusal(config, 'POST', new URL('https://team.test:9200/logs/_doc'))).toBeUndefined()
  })
})

describe('the settings file', () => {
  class Memory implements ConfigStore {
    text: string | undefined
    async read(scope: ConfigScope): Promise<string | undefined> {
      return scope === 'user' ? this.text : undefined
    }
    async write(_scope: ConfigScope, content: string): Promise<void> {
      this.text = content
    }
    watch(): () => void {
      return () => undefined
    }
  }

  it('stays read-only when an older version saves the file and drops the flag', async () => {
    const file = new Memory()
    const manager = new ConfigManager(file)
    await manager.save('user', { vectorStores: { prod: store({ readOnly: true }) } })
    // An older version: unknown fields inside a connection are gone, an unknown top-level key is carried through.
    const old = JSON.parse(file.text ?? '{}') as LightCodeConfig
    delete old.vectorStores?.['prod']?.readOnly
    file.text = JSON.stringify(old)
    expect((await manager.load()).config.vectorStores?.['prod']?.readOnly).toBe(true)
    // Unticking it is respected; saving something else is not an untick.
    await manager.save('user', { maxIterations: 9 })
    expect((await manager.load()).config.vectorStores?.['prod']?.readOnly).toBe(true)
    await manager.save('user', { vectorStores: { prod: store() } })
    expect((await manager.load()).config.vectorStores?.['prod']?.readOnly).toBeUndefined()
    expect(parseConfig(file.text).readOnlyStoreIds).toBeUndefined()
  })
})

describe('search_opensearch over several connections', () => {
  const target = (label: string, over: Partial<OpenSearchTarget> = {}) => {
    const { http, sent } = recorder({ hits: { total: { value: 0 }, hits: [] } })
    return { sent, target: { client: new OpenSearchClient(http, { url: 'https://x.test', label }), connectionLabel: label, defaultIndex: 'logs', ...over } }
  }
  const context = {} as ToolExecutionContext

  it('takes no connection when there is one', () => {
    const tool = createSearchOpensearchTool([target('Team').target])
    expect(tool.description).toContain('Search the "Team" OpenSearch cluster')
    expect(tool.parametersSchema.safeParse({ query: 'x', connection: 'Team' }).data).not.toHaveProperty('connection')
  })

  it('searches the named one, the first by default, and lists them for a wrong name', async () => {
    const team = target('Team')
    const prod = target('Prod', { readOnly: true, availableIndexes: ['orders'] })
    const tool = createSearchOpensearchTool([team.target, prod.target])
    expect(tool.description).toContain('"Prod" (reference only)')
    expect(tool.description).toContain('orders')
    await tool.execute({ query: 'x', connection: 'prod' }, context)
    expect(prod.sent.length).toBeGreaterThan(0)
    expect(team.sent).toEqual([])
    await tool.execute({ query: 'x' }, context)
    expect(team.sent.length).toBeGreaterThan(0)
    const wrong = await tool.execute({ query: 'x', connection: 'nope' }, context)
    expect(wrong).toMatchObject({ isError: true })
    expect(wrong.content).toContain('Team, Prod')
  })
})

it('every client of a search connection in the bridge goes through the guard', () => {
  const bridge = readFileSync(new URL('../host/bridge.ts', import.meta.url), 'utf8')
  expect(bridge).not.toMatch(/httpClient,\s*(?:[\w.]+,\s*)?await vectorStoreConnectionFor/)
  expect(bridge).not.toMatch(/(?:createVectorIndexWriter|createVectorSearcher|probeVectorStore|new OpenSearchClient|new MonitorHistoryStore|new AuditIndex|new TeamStore|new SharedSetupStore|new WorkUsageIndex)\(\s*httpClient/)
})
