import { describe, expect, it } from 'vitest'

import { ALWAYS_ASK_TOOLS } from '../approval/policy.js'
import { seatProfile, withoutSize } from '../providers/seat.js'
import type { ProviderProfile } from '../providers/types.js'
import { NEVER_AVAILABLE_TO_SCHEDULES } from '../schedule/runner.js'
import { watchScript } from './inpage.js'
import { findingOf, modelListsIn, requestsIn, responseBodyIn, type WebChatStudy } from './models.js'
import { backendOf, chosenOnPage, fillBody, setupFor, type WebChatSetup } from './setup.js'
import { changedSetup, createSetupWebChatTool, createStudyWebChatTool, type WebChatSetupDeps } from './setupTool.js'

/** Reported: "it is not listing available models, and I am not able to change the model". */
const SETUP: WebChatSetup = {
  version: 1,
  pageUrl: 'https://ai-chat.example.internal/chat',
  request: { path: '/api/v2/send', method: 'POST', headers: {}, fromPage: ['authorization'], body: '{"options":{"brain":"pro-25"},"q":"%%LIGHT_CODE_QUESTION%%"}', encoding: 'json' },
  response: { kind: 'json', path: ['reply'] },
  capturedAt: '2026-12-31',
}
const LIST = JSON.stringify({ data: { items: [{ id: 'pro-25', displayName: 'Gemini 2.5 Pro', contextWindow: 1_000_000 }, { id: 'flash-25', displayName: 'Gemini 2.5 Flash', contextWindow: 64_000 }] }, user: [{ name: 'Somebody' }, { name: 'Else' }] })
const study = (part: Partial<WebChatStudy>): WebChatStudy => ({ lists: [], pickers: [], requests: [], problems: [], ...part })

describe('the models a web chat has', () => {
  it('are read out of what its page loaded, whole or cut short, and nothing else is taken for them', () => {
    const [models] = modelListsIn(LIST, false)
    expect(modelListsIn(LIST, false)).toHaveLength(1)
    expect(models).toEqual([
      { fields: { id: 'pro-25', displayName: 'Gemini 2.5 Pro' }, tokens: 1_000_000 },
      { fields: { id: 'flash-25', displayName: 'Gemini 2.5 Flash' }, tokens: 64_000 },
    ])
    expect(modelListsIn(LIST.slice(0, 150), true)[0]?.[0]?.fields['id']).toBe('pro-25')
    expect(modelListsIn('{"models":["office-a","office-b"]}', false)[0]).toHaveLength(2)
    expect(modelListsIn('{"models":{"office-a":{"on":true}}}', false)[0]?.[0]?.fields['id']).toBe('office-a')
    expect(modelListsIn('{"conversations":[{"id":"1","title":"Lunch"}]}', false)).toEqual([])
  })

  it('come from Chrome’s record without its headers', () => {
    expect(requestsIn('## Network requests\nreqid=2 GET https://a.test/api/models [200]\nreqid=3 POST https://a.test/x [failed - net::ERR]')).toEqual([
      { id: 2, method: 'GET', url: 'https://a.test/api/models', status: '200' },
      { id: 3, method: 'POST', url: 'https://a.test/x', status: 'failed - net::ERR' },
    ])
    expect(responseBodyIn('## Request\n### Request Headers\n- authorization:Bearer SECRET\n### Response Body\n{"a":1}')).toBe('{"a":1}')
  })

  it('are matched to the field of the request that holds one, whatever it is called', () => {
    const { change } = findingOf(SETUP, study({ lists: [{ from: 'https://ai-chat.example.internal/api/bootstrap', models: modelListsIn(LIST, false)[0]! }] }))
    expect(change).toEqual({ labels: { 'pro-25': 'Gemini 2.5 Pro', 'flash-25': 'Gemini 2.5 Flash' }, models: ['pro-25', 'flash-25'], sizes: { 'pro-25': 1_000_000, 'flash-25': 64_000 }, model: 'pro-25', modelPlace: { in: 'body', path: ['options', 'brain'] } })
    const asked = setupFor({ ...SETUP, ...change }, 'flash-25')
    expect(JSON.parse(fillBody(asked, 'hi'))).toEqual({ options: { brain: 'flash-25' }, q: 'hi' })
    // The page's own request, when it goes through the chat window, is told the same place.
    expect(watchScript('https://ai-chat.example.internal', undefined, 'https://x', 'flash-25', ['options', 'brain'])).toContain('state.useModelAt = ["options","brain"]')
  })

  it('are chosen on the page where the request names none', () => {
    const { change } = findingOf(SETUP, study({ pickers: [{ label: 'Share', options: ['Link', 'Email'] }, { label: 'Gemini 2.5 Pro', options: ['Gemini 2.5 Pro', 'Gemini 2.5 Flash'] }] }))
    expect(change).toEqual({ models: ['Gemini 2.5 Pro', 'Gemini 2.5 Flash'], modelPlace: { in: 'page' } })
    const asked = setupFor({ ...SETUP, ...change }, 'Gemini 2.5 Flash')
    expect(chosenOnPage(asked)).toBe(true)
    expect(fillBody(asked, 'hi')).toContain('pro-25')
    // Nothing asked for: as captured.
    expect(chosenOnPage(setupFor({ ...SETUP, ...change }))).toBe(false)
    expect(findingOf(SETUP, study({ pickers: [{ label: 'Share', options: ['Link', 'Email'] }] })).change).toBeUndefined()
  })
})

describe('setting it up with the assistant', () => {
  it('can name the model in the address, on the approved site only', () => {
    const inUrl: WebChatSetup = { ...SETUP, backendUrl: 'https://api.example.internal/models/pro-25/chat?v=1' }
    const changed = changedSetup(inUrl, { modelIn: 'address', address: 'pro-25', model: '../../x', models: ['pro-25'] })
    if ('problem' in changed) throw new Error(changed.problem)
    expect(backendOf(changed.setup)).toBe('https://api.example.internal/models/..%2F..%2Fx/chat?v=1')
    expect(changedSetup(inUrl, { modelIn: 'address', address: 'api.example' })).toHaveProperty('problem')
  })
  it('refuses what cannot work', () => {
    expect(changedSetup(SETUP, { model: 'flash-25' })).toHaveProperty('problem')
    expect(changedSetup(SETUP, { modelIn: 'field', field: 'q' })).toHaveProperty('problem')
    expect(changedSetup(SETUP, { modelIn: 'field', field: 'nothing.here' })).toHaveProperty('problem')
  })
  it('sets the limit over what was measured, and answers where they are read', () => {
    const changed = changedSetup({ ...SETUP, maxChars: 60_000, limits: { 'web-chat': 50_000 } }, { contextTokens: 300_000, answerKind: 'sse', answerField: 'choices.0.text', answerMode: 'delta' })
    expect(changed).toMatchObject({ setup: { contextTokens: 300_000, response: { kind: 'sse', path: ['choices', 0, 'text'], mode: 'delta' } } })
    expect(changed).not.toHaveProperty('setup.maxChars')
    expect(changed).not.toHaveProperty('setup.limits')
  })

  const deps = (over: Partial<WebChatSetupDeps>): { deps: WebChatSetupDeps; saved: WebChatSetup[] } => {
    const saved: WebChatSetup[] = []
    return {
      saved,
      deps: { setup: () => Promise.resolve(saved.at(-1) ?? SETUP), problem: () => Promise.resolve(undefined), chrome: () => undefined, save: (setup) => (saved.push(setup), Promise.resolve()), test: () => Promise.resolve({ text: 'Flash' }), redact: (text) => text, ...over },
    }
  }
  it('shows what changes, checks it, and puts it back when it does not answer', async () => {
    const good = deps({})
    const params = { modelIn: 'field' as const, field: 'options.brain', models: ['pro-25', 'flash-25'], model: 'flash-25' }
    const preview = (await createSetupWebChatTool(good.deps).preview!(params, {} as never)) as { text: string }
    expect(preview.text).toContain('+ Model: flash-25; the field options.brain of its request')
    expect(preview.text).toContain('Which model are you?')
    expect((await createSetupWebChatTool(good.deps).execute(params, {} as never)).isError).toBeUndefined()
    expect(good.saved).toHaveLength(1)
    const bad = deps({ test: () => Promise.reject(new Error('HTTP 400: unknown model')) })
    expect(await createSetupWebChatTool(bad.deps).execute(params, {} as never)).toMatchObject({ isError: true, content: expect.stringContaining('put back') })
    expect(bad.saved.at(-1)).toEqual(SETUP)
  })
  it('is always asked for and never scheduled', () => {
    expect([...ALWAYS_ASK_TOOLS]).toContain('setup_web_chat')
    expect(NEVER_AVAILABLE_TO_SCHEDULES).toEqual(expect.arrayContaining(['study_web_chat', 'setup_web_chat']))
    expect(createStudyWebChatTool(deps({}).deps).group).toBe('mcp')
  })
})

describe('a size set on the web chat provider', () => {
  const profile: ProviderProfile = { id: 'web-chat', label: 'Web chat', wireFormat: 'vscode-lm', baseUrl: 'vscode://web-chat', model: 'web-chat', auth: { type: 'none' }, modelCapabilities: { supportsVision: true, contextWindow: 300_000 } }
  it('holds for whichever of its models a chat picks', () => {
    expect(seatProfile(profile, 'flash-25').modelCapabilities).toEqual({ supportsVision: true, contextWindow: 300_000 })
    expect(seatProfile({ ...profile, modelOverrides: { 'flash-25': { contextWindow: 50_000 } } }, 'flash-25').modelCapabilities?.contextWindow).toBe(50_000)
    expect(withoutSize(profile).modelCapabilities).toEqual({ supportsVision: true })
  })
})
