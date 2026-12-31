import { describe, expect, it } from 'vitest'

import { limitKey, webChatSize } from './driver.js'
import { findingOf, type WebChatStudy } from './models.js'
import { decidePageModel, modelShown, type PageReading } from './pageModel.js'
import { canChooseModel, followsPage, keepModels, setupFor, type WebChatSetup } from './setup.js'
import { changedSetup } from './setupTool.js'

/** Asked for: "possible to make it respect the model selected in web chat too?" */
const SETUP: WebChatSetup = {
  version: 1,
  pageUrl: 'https://ai-chat.example.internal/chat',
  request: { path: '/api/chat', method: 'POST', headers: {}, fromPage: [], body: '{"model":"gemini-pro","q":"%%LIGHT_CODE_QUESTION%%"}', encoding: 'json' },
  response: { kind: 'json', path: ['reply'] },
  model: 'gemini-pro',
  models: ['gemini-pro-max', 'vendor/flash-25', 'brain-x'],
  labels: { 'brain-x': 'Deep Thinking' },
  capturedAt: '2026-12-31',
}
const tab = (part: Partial<PageReading>): PageReading => ({ shown: [], opened: false, visible: true, usedAt: 0, ...part })

describe('the model selected on the web chat page', () => {
  it('is a known one, by its name or what the page calls it', () => {
    expect(modelShown('Gemini Pro', SETUP)).toBe('gemini-pro')
    expect(modelShown('Model: Gemini Pro Max', SETUP)).toBe('gemini-pro-max')
    expect(modelShown('Flash 25 ▾', SETUP)).toBe('vendor/flash-25')
    expect(modelShown('Deep Thinking', SETUP)).toBe('brain-x')
    expect(modelShown('Gemini', SETUP)).toBeUndefined()
    // A chat in the page's history that talks about one.
    expect(modelShown('Compare gemini-pro with other models for reports', SETUP)).toBeUndefined()
  })

  it('is read from the tab the user uses, not one opened for questions', () => {
    expect(decidePageModel([tab({ shown: ['Gemini Pro'], opened: true, usedAt: 9 }), tab({ shown: ['Deep Thinking'] })], SETUP)).toEqual({ model: 'brain-x' })
    expect(decidePageModel([tab({ shown: ['Gemini Pro'], usedAt: 1 }), tab({ shown: ['Deep Thinking'], usedAt: 5 })], SETUP)).toEqual({ model: 'brain-x' })
    expect(decidePageModel([], SETUP).problem).toContain('not open')
  })

  it('is learned from a message sent there, and not guessed', () => {
    const sent = { model: 'office-9', shown: ['Smart'] }
    expect(decidePageModel([tab({ shown: ['Smart'], sent })], SETUP)).toEqual({ model: 'office-9', label: 'Smart' })
    expect(decidePageModel([tab({ sent })], SETUP)).toEqual({ model: 'office-9' })
    // The picker says something else now, and nobody knows what that is called.
    expect(decidePageModel([tab({ shown: ['Smarter'], sent })], SETUP)).toEqual({ problem: expect.stringContaining('"Smarter"') as string })
    expect(decidePageModel([tab({ shown: ['Gemini Pro', 'Deep Thinking'] })], SETUP).model).toBeUndefined()
    expect(decidePageModel([tab({})], SETUP).problem).toContain('no model picker')
  })

  it("is the user's own choice, not one made for a chat with its own model", () => {
    const picked = { was: 'Deep Thinking', now: 'Gemini Pro' }
    expect(decidePageModel([tab({ shown: ['Gemini Pro'], picked })], SETUP)).toEqual({ model: 'brain-x' })
    expect(decidePageModel([tab({ shown: ['Gemini Pro Max'], picked })], SETUP)).toEqual({ model: 'gemini-pro-max' })
  })

  it('is the name to choose where the picker is what chooses', () => {
    const setup: WebChatSetup = { ...SETUP, model: undefined as never, models: [], labels: {}, modelPlace: { in: 'page' } }
    expect(decidePageModel([tab({ shown: ['Gemini 3 Flash'] })], setup)).toEqual({ model: 'Gemini 3 Flash' })
    expect(decidePageModel([tab({ shown: ['Model'] })], setup).model).toBeUndefined()
  })
})

describe('following it', () => {
  it('is on until a model is chosen here, and never for a chat with its own', () => {
    expect(followsPage(SETUP)).toBe(true)
    expect(followsPage({ ...SETUP, modelOverride: 'brain-x' })).toBe(false)
    const following = { ...SETUP, followPage: true, modelOverride: 'brain-x' }
    expect(followsPage(following)).toBe(true)
    expect(setupFor(following)).toMatchObject({ modelOverride: 'brain-x', followPage: true })
    expect(setupFor(following, 'gemini-pro-max').followPage).toBeUndefined()
    // Nothing says how to ask for another model.
    const fixed: WebChatSetup = { ...SETUP, request: { ...SETUP.request, body: 'q=%%LIGHT_CODE_QUESTION%%', encoding: 'form' } }
    expect([canChooseModel(fixed), followsPage(fixed)]).toEqual([false, false])
    expect(keepModels({ ...SETUP, capturedAt: 'later' }, { ...SETUP, followPage: false })).toMatchObject({ followPage: false, labels: SETUP.labels })
  })

  it('can be set by the assistant, and stops when a model is chosen', () => {
    expect(changedSetup({ ...SETUP, modelOverride: 'brain-x' }, { followPage: true })).toMatchObject({ setup: { followPage: true } })
    expect(changedSetup({ ...SETUP, followPage: true }, { model: 'brain-x' })).toMatchObject({ setup: { followPage: false, modelOverride: 'brain-x' } })
  })

  it('keeps each limit with the model it was found for', () => {
    const following = { ...SETUP, followPage: true, modelOverride: 'brain-x', limits: { 'web-chat': 40_000, 'brain-x': 200_000 } }
    expect(limitKey(following, 'web-chat')).toBe('brain-x')
    expect(webChatSize(following)).toEqual({ tokens: 50_000, from: 'learned' })
    expect(webChatSize({ ...following, followPage: false })).toEqual({ tokens: 10_000, from: 'learned' })
  })

  it("learns what the page calls its models from the page's list", () => {
    const study: WebChatStudy = { pickers: [], requests: [], problems: [], lists: [{ from: 'https://ai-chat.example.internal/m', models: [{ fields: { id: 'gemini-pro', displayName: 'Smart' } }] }] }
    expect(findingOf(SETUP, study).change?.labels).toEqual({ 'gemini-pro': 'Smart' })
  })
})
