import { describe, expect, it } from 'vitest'
import type { OpenSearchClient } from '../rag/opensearch/client.js'
import { alertFeedSpec, feedQuery, flattenDocument, looksLikeHtml, messageHtml, parseAlertTime, pollAlertFeed, suggestMapping, testAlertFeed, toAlert, valueAt, type AlertFeedSpec } from './alertFeed.js'

const spec: AlertFeedSpec = { index: 'alerts-*', timeField: '@timestamp', htmlField: 'html', severityField: 'severity', sourceField: 'source' }

describe('alert feeds', () => {
  it('reads dotted paths, nested or stored as one key', () => {
    expect(valueAt({ a: { b: { c: 1 } } }, 'a.b.c')).toBe(1)
    expect(valueAt({ 'a.b': 2 }, 'a.b')).toBe(2)
    expect(valueAt({ a: 1 }, 'a.b')).toBeUndefined()
  })

  it('takes a time as ISO text, epoch seconds or milliseconds', () => {
    expect(parseAlertTime('2026-12-18T10:00:00Z')).toBe(Date.parse('2026-12-18T10:00:00Z'))
    expect(parseAlertTime(1_766_000_000)).toBe(1_766_000_000_000)
    expect(parseAlertTime(1_766_000_000_123)).toBe(1_766_000_000_123)
    expect(parseAlertTime('1766000000')).toBe(1_766_000_000_000)
    expect(parseAlertTime('yesterday-ish')).toBeUndefined()
    expect(parseAlertTime(null)).toBeUndefined()
  })

  it('turns a document into an alert with its source, severity, HTML and other fields', () => {
    const alert = toAlert('d1', { '@timestamp': '2026-12-18T10:00:00Z', html: '<h1>Disk full</h1><p>on db1</p>', severity: 'critical', source: 'db1', host: 'db1.local', nested: { x: 1 } }, spec)
    expect(alert).toMatchObject({ id: 'd1', severity: 'critical', source: 'db1', title: 'Disk full on db1', fields: { host: 'db1.local' } })
    expect(typeof alert === 'object' && 'nested' in alert.fields).toBe(false)
  })

  it('falls back to the usual names when a field is missing, and says why a document cannot be an alert', () => {
    const alert = toAlert('d2', { '@timestamp': 1_766_000_000, body: '<b>x</b>', level: 'warning', system: 'payments', title: 'Slow' }, { ...spec, sourceField: undefined })
    expect(alert).toMatchObject({ severity: 'warning', source: 'payments', title: 'Slow', html: '<b>x</b>' })
    expect(toAlert('d3', { html: 'x' }, spec)).toBe('document d3 has no time in "@timestamp"')
  })

  it('keeps the skill a document names', () => {
    const alert = toAlert('d4', { '@timestamp': 1_766_000_000, html: 'x', runbook: 'alert-db' }, { ...spec, skillField: 'runbook' })
    expect(alert).toMatchObject({ skill: 'alert-db' })
  })

  it('asks for documents since the cursor, oldest first, narrowed by the query string', () => {
    expect(feedQuery(spec, undefined)).toEqual({ query: { match_all: {} }, sort: [{ '@timestamp': { order: 'asc', unmapped_type: 'date' } }] })
    expect(feedQuery({ ...spec, query: 'env:prod' }, 1000)).toEqual({
      query: { bool: { filter: [{ range: { '@timestamp': { gte: 1000, format: 'epoch_millis' } } }, { query_string: { query: 'env:prod' } }] } },
      sort: [{ '@timestamp': { order: 'asc', unmapped_type: 'date' } }],
    })
  })

  it('polls a page and reports documents it skipped and whether there may be more', async () => {
    const asked: unknown[] = []
    const client = {
      search: async (index: string, body: unknown, options: { size: number }) => {
        asked.push({ index, body, size: options.size })
        return {
          total: 3,
          hits: [
            { id: 'a', source: { '@timestamp': 1_766_000_000, html: 'one', severity: 'info' } },
            { id: 'b', source: { html: 'no time' } },
          ],
        }
      },
    } as unknown as OpenSearchClient
    const answer = await pollAlertFeed(client, spec, 5, 2)
    expect(answer.alerts.map((a) => a.id)).toEqual(['a'])
    expect(answer.skipped).toEqual(['document b has no time in "@timestamp"'])
    expect(answer.more).toBe(true)
    expect(asked[0]).toMatchObject({ index: 'alerts-*', size: 2 })
  })

  it('tests a feed: the total, the newest as alerts, and the field names', async () => {
    const client = {
      search: async () => ({ total: 42, hits: [{ id: 'z', source: { '@timestamp': '2026-12-18T10:00:00Z', html: '<p>hi</p>', severity: 'warning', source: 'api' } }] }),
      getMapping: async () => ({ severity: 'keyword', '@timestamp': 'date', html: 'text' }),
    } as unknown as OpenSearchClient
    const answer = await testAlertFeed(client, spec)
    expect(answer.total).toBe(42)
    expect(answer.sample[0]).toMatchObject({ source: 'api', severity: 'warning' })
    expect(answer.fields).toEqual(['@timestamp', 'html', 'severity', 'source'])
    expect(answer.fieldTypes).toMatchObject({ '@timestamp': 'date' })
    expect(answer.example).toMatchObject({ source: 'api', severity: 'warning' })
    expect(answer.suggested).toMatchObject({ timeField: '@timestamp', htmlField: 'html', severityField: 'severity', sourceField: 'source' })
  })

  it('tells HTML from plain text, and shows plain text as text with its line breaks', () => {
    expect(looksLikeHtml('<p>Disk <b>full</b></p>')).toBe(true)
    expect(looksLikeHtml('queue depth < 10 on <none>')).toBe(false)
    expect(messageHtml('a < b\nnext line', 'auto')).toEqual({ format: 'text', html: '<div style="white-space: pre-wrap; overflow-wrap: anywhere; font-family: inherit">a &lt; b\nnext line</div>' })
    expect(messageHtml('<p>x</p>', 'text').html).toContain('&lt;p&gt;x&lt;/p&gt;')
    expect(messageHtml('plain', 'html')).toEqual({ format: 'html', html: 'plain' })
    const alert = toAlert('t', { '@timestamp': 1_766_000_000, message: 'Job <PAY_1> failed\nrc=8', severity: 'p1' }, { ...spec, htmlField: 'message', messageFormat: 'text' })
    expect(alert).toMatchObject({ format: 'text', title: 'Job <PAY_1> failed rc=8' })
  })

  it('suggests a field for each part of an alert from the index\'s names and types', () => {
    const fields = ['alert.when', 'alert.body', 'alert.priority', 'app', 'subject', 'msg.keyword']
    expect(suggestMapping(fields, { 'alert.when': 'date' })).toEqual({ timeField: 'alert.when', htmlField: 'alert.body', severityField: 'alert.priority', sourceField: 'app', titleField: 'subject' })
    expect(flattenDocument({ a: { b: 1, c: 'x'.repeat(200) }, d: null })).toEqual({ 'a.b': '1', 'a.c': `${'x'.repeat(117)}...` })
  })

  it('builds a spec from what the window sent, refusing one with no index', () => {
    expect(alertFeedSpec({ index: ' alerts ', sourceField: 'src', titleField: '' })).toMatchObject({ index: 'alerts', timeField: '@timestamp', sourceField: 'src', titleField: undefined, messageFormat: 'auto' })
    expect(alertFeedSpec({ index: 'a', messageFormat: 'text' }).messageFormat).toBe('text')
    expect(() => alertFeedSpec({})).toThrow(/Name the index/)
  })
})
