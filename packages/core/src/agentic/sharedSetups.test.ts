import path from 'node:path'
import { describe, expect, it } from 'vitest'

import type { HttpClient } from '../platform/http.js'
import { forSharing, forThisCodebase, SharedSetupStore, setupNameProblem } from './sharedSetups.js'
import type { AgenticConfig } from './workspace.js'

/**
 * Asked for: agentic workspace settings stored in OpenSearch under a name, so a team member chooses the same setup in
 * the settings window. Skills in the codebase travel by relative path; on/off never travels; nothing secret is stored.
 */
const mine = path.resolve('/work/payments')
const theirs = path.resolve('/home/colleague/payments')

describe('shared agentic setups', () => {
  it('stores codebase skills by relative path and resolves them in the colleague’s checkout', () => {
    const config = {
      enabled: true,
      jiraProject: 'PAY',
      projectSkill: { name: 'agentic-workspace', path: path.join(mine, '.lightcode', 'skills', 'agentic-workspace.md') },
      finalSkill: { name: 'final', path: path.resolve('/elsewhere/final.md') },
      projectSkillExtra: 'Never touch legacy/.',
    } as unknown as Partial<AgenticConfig>
    const stored = forSharing(config, mine) as Record<string, unknown>
    expect(stored['enabled']).toBeUndefined()
    expect((stored['projectSkill'] as { path: string }).path).toBe('.lightcode/skills/agentic-workspace.md')
    expect((stored['finalSkill'] as { path?: string }).path).toBeUndefined()
    const loaded = forThisCodebase(stored, theirs)
    expect(loaded.projectSkill?.path).toBe(path.join(theirs, '.lightcode', 'skills', 'agentic-workspace.md'))
    expect(loaded.projectSkillExtra).toBe('Never touch legacy/.')
    // A stored path climbing out of the codebase is dropped, never followed.
    expect(forThisCodebase({ projectSkill: { name: 'x', path: '../../secret.md' } } as Partial<AgenticConfig>, theirs).projectSkill?.path).toBeUndefined()
    expect(setupNameProblem('  ')).toBeDefined()
    expect(setupNameProblem('Payments')).toBeUndefined()
  })

  it('saves by name, says whose it replaced, and lists newest first', async () => {
    const docs = new Map<string, Record<string, unknown>>()
    const calls: string[] = []
    const http = {
      async request(url: string, options: { method: string; body?: string }) {
        calls.push(`${options.method} ${url}`)
        const reply = (status: number, body: unknown) => ({ status, text: async () => JSON.stringify(body) })
        const id = decodeURIComponent(/_doc\/([^?]+)/.exec(url)?.[1] ?? '')
        if (options.method === 'PUT' && !url.includes('_doc')) return reply(200, {})
        if (options.method === 'GET') return docs.has(id) ? reply(200, { found: true, _source: docs.get(id) }) : reply(404, { found: false })
        if (options.method === 'PUT') return docs.set(id, JSON.parse(options.body ?? '{}') as Record<string, unknown>), reply(201, {})
        if (options.method === 'POST') return reply(200, { hits: { hits: [...docs.values()].sort((a, b) => Number(b['savedAt']) - Number(a['savedAt'])).map((d) => ({ _source: d })) } })
        return reply(200, {})
      },
    } as unknown as HttpClient
    const store = new SharedSetupStore(http, { url: 'https://os.example' } as never)
    expect(await store.save('Payments', { jiraProject: 'PAY' }, 'a.user')).toEqual({})
    expect(await store.save('payments', { jiraProject: 'PAY2' }, 'b.user')).toEqual({ replaced: 'a.user' })
    const list = await store.list()
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ name: 'payments', savedBy: 'b.user', config: { jiraProject: 'PAY2' } })
    expect(calls.some((c) => c.startsWith('PUT https://os.example/light-code-agentic-setups/_doc/setup-payments'))).toBe(true)
    await expect(store.save('', {}, 'x')).rejects.toThrow('name')
  })
})
