import { describe, expect, it } from 'vitest'

import type { HttpClient, HttpResponse } from '../platform/http.js'
import { AuditIndex } from './auditIndex.js'

/** The Auditor's record may go to a chosen index or alias (asked for: "it should include alias too"). */
function cluster(existing: 'alias' | 'none', bulk: [number, unknown] = [200, { items: [{ create: { status: 201 } }] }]) {
  const calls: string[] = []
  const http: HttpClient = {
    request(url: string, options?: { method?: string }): Promise<HttpResponse> {
      const method = options?.method ?? 'GET'
      calls.push(`${method} ${new URL(url).pathname}`)
      const [status, payload] =
        method === 'HEAD' ? [existing === 'alias' ? 200 : 404, {}] : method === 'PUT' ? (existing === 'alias' ? [400, { error: { type: 'invalid_index_name_exception', reason: 'an alias with the same name already exists' } }] : [200, { acknowledged: true }]) : bulk
      return Promise.resolve({ status, headers: {}, text: () => Promise.resolve(JSON.stringify(payload)), json: <T,>() => Promise.resolve(payload as T), body: null })
    },
  }
  return { http, calls }
}

const record = { type: 'event' as const, at: 1, session: 's', workspace: 'w', project: 'p', user: 'u', event: { kind: 'assistant' as const, at: 1, text: 'hi' } }

describe("the Auditor's index", () => {
  it('writes to an existing alias without trying to create an index over it', async () => {
    const { http, calls } = cluster('alias')
    await new AuditIndex(http, { url: 'https://os' }, 'audit-team').write([record as never])
    expect(calls).toEqual(['HEAD /audit-team', 'POST /audit-team/_bulk'])
  })

  it('creates a name that does not exist yet, with its mapping', async () => {
    const { http, calls } = cluster('none')
    await new AuditIndex(http, { url: 'https://os' }, 'audit-new').write([record as never])
    expect(calls).toEqual(['HEAD /audit-new', 'PUT /audit-new', 'POST /audit-new/_bulk'])
  })

  it('says what to do when an alias has no write index', async () => {
    const { http } = cluster('alias', [400, { error: { type: 'illegal_argument_exception', reason: 'no write index is defined for alias [audit-team]' } }])
    await expect(new AuditIndex(http, { url: 'https://os' }, 'audit-team').write([record as never])).rejects.toThrow(/write index \(is_write_index\)/)
  })
})
