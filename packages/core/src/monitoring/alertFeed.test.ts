import { describe, expect, it } from 'vitest'
import type { OpenSearchClient } from '../rag/opensearch/client.js'
import { alertFeedSpec, feedQuery, flattenDocument, looksLikeHtml, messageHtml, parseAlertTime, pastFromFeed, pollAlertFeed, searchAlertFeed, suggestMapping, testAlertFeed, toAlert, valueAt, type AlertFeedSpec } from './alertFeed.js'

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
    // A time with no zone is UTC, as the index keeps it - never this computer's local time.
    const utc = Date.UTC(2026, 11, 12, 22, 50, 0)
    expect(parseAlertTime('2026-12-12 22:50:00')).toBe(utc)
    expect(parseAlertTime('2026-12-12T22:50:00')).toBe(utc)
    expect(parseAlertTime('2026-12-12T22:50')).toBe(utc)
    expect(parseAlertTime('2026-12-12 22:50:00,250')).toBe(utc + 250)
    expect(parseAlertTime('12/12/2026 22:50:00')).toBe(utc)
    expect(parseAlertTime('Dec 12, 2026 10:50:00 PM')).toBe(utc)
    // A zone written in the text wins.
    expect(parseAlertTime('2026-12-12T22:50:00+08:00')).toBe(utc - 8 * 3600_000)
    expect(parseAlertTime('2026-12-12T22:50:00.000Z')).toBe(utc)
    expect(parseAlertTime('Sat, 12 Dec 2026 22:50:00 GMT')).toBe(utc)
    expect(parseAlertTime('2026-12-12')).toBe(Date.UTC(2026, 11, 12))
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

describe('the past and the search, from the feed\'s own index', () => {
  const recorded = (answer: (body: Record<string, unknown>) => { hits: { id: string; source: Record<string, unknown> }[]; total: number }) => {
    const bodies: Record<string, unknown>[] = []
    const client = {
      async search(_index: string, body: Record<string, unknown>, options: { size?: number }) {
        bodies.push({ ...body, size: options.size })
        return { ...answer(body), tookMs: 1 }
      },
    } as unknown as OpenSearchClient
    return { client, bodies }
  }

  it('counts the same alert before this one by its normalised title and source - numbers ignored, words not - and groups the alike by kind', async () => {
    const doc = (id: string, at: string, title: string, source = 'db1') => ({ id, source: { '@timestamp': at, html: 'x', severity: 'critical', source, title } })
    const { client, bodies } = recorded((body) => {
      const sorted = JSON.stringify(body['sort'])
      if (JSON.stringify(body).includes('multi_match')) {
        return { hits: [doc('l1', '2026-12-10T00:00:00Z', 'Disk 91% full on db1 at 03:14'), doc('l2', '2026-12-12T00:00:00Z', 'Disk nearly full on db1'), doc('l3', '2026-12-11T00:00:00Z', 'Disk nearly full on db1')], total: 3 }
      }
      // Candidates by stable words: the same alert with other numbers, and one that only shares the words.
      const hits = [doc('s1', '2026-12-17T00:00:00Z', 'Disk 97% full on db1 at 09:02'), doc('s2', '2026-12-16T00:00:00Z', 'Disk 93% full on db1 at 03:15'), doc('x1', '2026-12-15T00:00:00Z', 'Disk full on db1 at night')]
      return sorted.includes('asc') ? { hits: [...hits].reverse(), total: 3 } : { hits, total: 3 }
    })
    const past = await pastFromFeed(client, { ...spec, titleField: 'title', query: 'env:prod' }, { id: 'now1', at: Date.parse('2026-12-18T10:00:00Z'), title: 'Disk 91% full on db1 at 03:14', source: 'db1' })
    expect(past).toMatchObject({ same: 2, more: false, first: Date.parse('2026-12-16T00:00:00Z'), last: Date.parse('2026-12-17T00:00:00Z') })
    // l1 is the same alert, so it is not "alike"; l2 and l3 are one kind.
    expect(past.kinds).toEqual([{ signature: 't:db1|disk nearly full on db1', title: 'Disk nearly full on db1', source: 'db1', severity: 'critical', count: 2, last: Date.parse('2026-12-12T00:00:00Z'), by: 'words' }])
    expect(past.similar).toBe(2)
    const same = bodies[0] as { query: { bool: { filter: unknown[]; must_not: unknown[] } } }
    expect(same.query.bool.filter).toContainEqual({ range: { '@timestamp': { lt: Date.parse('2026-12-18T10:00:00Z'), format: 'epoch_millis' } } })
    expect(same.query.bool.filter).toContainEqual({ query_string: { query: 'env:prod' } })
    expect(same.query.bool.filter).toContainEqual({ bool: { should: [{ match_phrase: { source: 'db1' } }], minimum_should_match: 1 } })
    expect(same.query.bool.filter).toContainEqual({ bool: { should: [{ match: { title: { query: 'disk full on db1 at', operator: 'and' } } }], minimum_should_match: 1 } })
    expect(same.query.bool.must_not).toEqual([{ ids: { values: ['now1'] } }])
  })

  it('lets a mapped same-alert key decide outright, whatever the title and source say', async () => {
    const { client, bodies } = recorded(() => ({ hits: [{ id: 's1', source: { '@timestamp': '2026-12-17T00:00:00Z', html: 'x', severity: 'critical', source: 'other', title: 'Reworded', rule: 'R-42' } }], total: 12 }))
    const past = await pastFromFeed(client, { ...spec, keyField: 'rule' }, { id: 'now1', at: Date.parse('2026-12-18T10:00:00Z'), title: 'Disk full', source: 'db1', sameKey: 'R-42' })
    expect(past.same).toBe(12)
    const same = JSON.stringify(bodies[0])
    expect(same).toContain('"match_phrase":{"rule":"R-42"}')
    expect(same).not.toContain('"source":"db1"')
  })

  it('searches by words, severities, sources and time, newest first, and by the documents people acted on', async () => {
    const { client, bodies } = recorded(() => ({ hits: [{ id: 'a', source: { '@timestamp': 1_766_000_000_000, html: '<p>x</p>'.repeat(2000), severity: 'warning', source: 'api' } }], total: 41 }))
    const found = await searchAlertFeed(client, spec, { words: 'disk -test', severities: ['critical', ' '], sources: ['db1', 'db2'], from: 1, until: 2, size: 9999 })
    expect(found.total).toBe(41)
    expect(found.alerts[0]?.html.length).toBe(4000)
    const body = bodies[0] as { size: number; sort: unknown; query: { bool: { filter: unknown[]; must: unknown[] } } }
    expect(body.size).toBe(500)
    expect(body.sort).toEqual([{ '@timestamp': { order: 'desc', unmapped_type: 'date' } }])
    expect(body.query.bool.must).toEqual([{ simple_query_string: { query: 'disk -test', default_operator: 'and', lenient: true } }])
    expect(body.query.bool.filter).toContainEqual({ range: { '@timestamp': { gte: 1, lte: 2, format: 'epoch_millis' } } })
    expect(JSON.stringify(body.query.bool.filter)).toContain('"severity":"critical"')
    expect(JSON.stringify(body.query.bool.filter)).not.toContain('"severity":" "')
    // People acted on nothing that matched: nothing is asked of the index.
    expect(await searchAlertFeed(client, spec, { ids: [] })).toEqual({ total: 0, alerts: [] })
    expect(bodies).toHaveLength(1)
    await searchAlertFeed(client, spec, { ids: ['d1', 'd2'] })
    expect(JSON.stringify(bodies[1])).toContain('"ids":{"values":["d1","d2"]}')
  })
})
