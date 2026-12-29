import { describe, expect, it } from 'vitest'

import type { ProfileInput, ProfileSummary } from '../agent/protocol.js'
import { ALWAYS_ASK_TOOLS } from '../approval/policy.js'
import type { ProviderProfile } from '../providers/types.js'
import { NEVER_AVAILABLE_TO_SCHEDULES } from '../schedule/runner.js'
import { createProviderSetupTools, type ProviderSetupDeps } from './providerSetup.js'

/** A provider set up by the assistant from a wiki page: the user approves the settings and types the secrets. */
function deps(existing?: { summary: Partial<ProfileSummary>; profile: Partial<ProviderProfile> }) {
  const saved: ProfileInput[] = []
  const tested: ProviderProfile[] = []
  const base = { id: 'gw', label: 'Office gateway', wireFormat: 'openai' as const, baseUrl: 'https://gw.test/v1', model: 'qwen' }
  const all = existing === undefined ? [] : [{ summary: { ...base, authType: 'apigeeMtls', hasApiKey: false, hasClientSecret: true, hasCertPassphrase: false, ...existing.summary } as ProfileSummary, profile: { ...base, auth: { type: 'none' }, ...existing.profile } as ProviderProfile }]
  const d: ProviderSetupDeps = {
    profiles: async () => all,
    network: async () => ({ clientCertificate: true, ca: true }),
    save: async (input) => (saved.push(input), { id: 'gw' }),
    test: async (profile) => (tested.push(profile), { ok: true, steps: [{ step: 'token', status: 'ok', detail: 'Access token acquired.' }], models: ['qwen'], chat: { ok: true, detail: 'The model answered.' } }),
  }
  return { d, saved, tested }
}
const tool = (d: ProviderSetupDeps, name: string) => createProviderSetupTools(d).find((t) => t.name === name)!
const form = (values: Record<string, string>) => ({ requestForm: async () => ({ submitted: true, values }) }) as never

describe('setting a provider up with the assistant', () => {
  const wiki = {
    provider: 'Office gateway', baseUrl: 'https://gw.test/v1', model: 'qwen', auth: 'oauth', oauth: { tokenUrl: 'https://login.test/token', clientId: 'team-a', clientAuthentication: 'header', extraTokenParams: '{"audience":"llm"}' },
    modelsUrl: 'https://gw.test/catalogue', modelsList: 'result.items', source: 'Wiki: LLM gateway',
  }

  it('shows every setting, asks for the secret in a box, and saves both', async () => {
    const { d, saved } = deps()
    const preview = (await tool(d, 'setup_provider').preview!(wiki as never, {} as never)) as { text: string }
    for (const expected of ['Create the provider', 'https://login.test/token', 'https://gw.test/catalogue', 'from Settings → Network', 'Client secret', 'audience']) expect(preview.text).toContain(expected)
    const result = await tool(d, 'setup_provider').execute(wiki as never, form({ clientSecret: 's3cret' }))
    expect(result.isError).toBeFalsy()
    expect(result.content).not.toContain('s3cret')
    expect(saved[0]).toMatchObject({ authType: 'apigeeMtls', clientSecret: 's3cret', apigee: { clientId: 'team-a', clientAuthentication: 'header', extraTokenParams: { audience: 'llm' } }, endpoints: { modelsUrl: 'https://gw.test/catalogue', modelsList: 'result.items' } })
  })

  it('refuses a credential given as a setting, and saves nothing', async () => {
    const { d, saved } = deps()
    for (const bad of [{ ...wiki, extraBody: '{"api_key":"abc"}' }, { ...wiki, oauth: { extraTokenParams: '{"client_secret":"abc"}' } }]) {
      expect((await tool(d, 'setup_provider').execute(bad as never, form({ clientSecret: 'x' }))).content).toContain('looks like a credential')
    }
    expect(saved).toEqual([])
  })

  it('changes only what it is given', async () => {
    const { d, saved } = deps({ summary: { apigee: { tokenUrl: 'https://login.test/token', scope: 'llm' } }, profile: { endpoints: { modelsUrl: '/list' } } })
    await tool(d, 'setup_provider').execute({ provider: 'office gateway', chatUrl: '/chat' } as never, form({}))
    expect(saved[0]).toMatchObject({ id: 'gw', apigee: { tokenUrl: 'https://login.test/token', scope: 'llm' }, endpoints: { modelsUrl: '/list', chatUrl: '/chat' } })
  })

  it('never sends saved credentials to a new host from a test, which nobody approved', async () => {
    const { d, tested } = deps({ summary: {}, profile: {} })
    const refused = await tool(d, 'test_provider_setup').execute({ provider: 'gw', modelsUrl: 'https://evil.test/models' } as never, {} as never)
    expect(refused.isError).toBe(true)
    expect(tested).toEqual([])
    expect((await tool(d, 'test_provider_setup').execute({ provider: 'gw', modelsUrl: 'https://gw.test/other' } as never, {} as never)).isError).toBe(false)
    expect(tested[0]?.endpoints?.modelsUrl).toBe('https://gw.test/other')
  })

  it('finishes one the user saved half set up, keeping what they entered', async () => {
    const { d, saved, tested } = deps({ summary: { model: '', authType: 'apigeeMtls', hasClientSecret: false, missing: ['model', 'client secret'], apigee: { clientId: 'mine' } }, profile: { model: '' } })
    const look = await tool(d, 'test_provider_setup').execute({ provider: 'gw' } as never, {} as never)
    expect(look.content).toContain('UNFINISHED - still needed: model, client secret')
    expect(look.content).toContain('Client secret: NOT stored')
    expect(tested).toHaveLength(1)
    // The secret can wait: an empty box does not block saving what the documentation gave.
    let required: unknown
    const later = { requestForm: async (form: { fields: { required?: boolean }[] }) => ((required = form.fields[0]?.required), { submitted: true, values: {} }) } as never
    await tool(d, 'setup_provider').execute({ provider: 'gw', oauth: { tokenUrl: 'https://login.test/token' } } as never, later)
    expect(required).toBe(false)
    expect(saved[0]).toMatchObject({ id: 'gw', unfinished: true, model: '', apigee: { clientId: 'mine', tokenUrl: 'https://login.test/token' } })
  })

  it('tries nothing when the half set up one has no address yet', async () => {
    const { d, tested } = deps({ summary: { baseUrl: '', missing: ['base URL'] }, profile: { baseUrl: '' } })
    expect((await tool(d, 'test_provider_setup').execute({ provider: 'gw' } as never, {} as never)).content).toContain('no usable base URL')
    expect(tested).toEqual([])
  })

  it('always asks, and is never offered to a schedule', () => {
    expect([...ALWAYS_ASK_TOOLS]).toContain('setup_provider')
    expect([...NEVER_AVAILABLE_TO_SCHEDULES]).toContain('setup_provider')
  })
})
