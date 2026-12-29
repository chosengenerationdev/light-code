import { describe, expect, it } from 'vitest'

import { chatUrlFor, endpointProblem, extraBodyOf, modelsUrlFor, namedModelIds, plainBaseUrl } from './endpoints.js'

const p = (endpoints?: object, wireFormat: 'openai' | 'anthropic' = 'openai') => ({ baseUrl: 'https://gw.test/llm/v1/', model: 'team/qwen 3', wireFormat, ...(endpoints !== undefined ? { endpoints } : {}) })

describe('a gateway with addresses of its own', () => {
  it('changes nothing when none are set', () => {
    expect(chatUrlFor(p())).toBe('https://gw.test/llm/v1/chat/completions')
    expect(chatUrlFor(p(undefined, 'anthropic'))).toBe('https://gw.test/llm/v1/messages')
    expect(modelsUrlFor(p())).toBe('https://gw.test/llm/v1/models')
    expect(plainBaseUrl(p())).toBe('https://gw.test/llm/v1/')
  })
  it('takes a whole address or a path, and fills in the model', () => {
    expect(modelsUrlFor(p({ modelsUrl: 'https://catalogue.test/list?kind=chat' }))).toBe('https://catalogue.test/list?kind=chat')
    expect(chatUrlFor(p({ chatUrl: '/deployments/{model}/chat/completions' }))).toBe('https://gw.test/llm/v1/deployments/team%2Fqwen%203/chat/completions')
  })
  it('refuses what is neither', () => {
    for (const bad of ['v1/models', '//other.test/x', 'ftp://x.test', 'https://user:pw@x.test/', 'https://x.test/a b']) expect(endpointProblem(bad), bad).toBeDefined()
    for (const good of ['', undefined, '/models', 'https://x.test/{model}/chat']) expect(endpointProblem(good)).toBeUndefined()
  })
  it('reads model names from the list and field it is told', () => {
    expect(namedModelIds({ data: [{ id: 'a' }] }, undefined)).toBeUndefined()
    expect(namedModelIds({ r: { items: [{ name: 'b' }, { name: 'a' }] } }, { modelsList: 'r.items' })).toEqual(['a', 'b'])
    expect(namedModelIds({ data: [{ dep: { name: 'x' } }] }, { modelId: 'dep.name' })).toEqual(['x'])
    expect(namedModelIds({ models: { qwen: {}, glm: {} } }, { modelsList: 'models' })).toEqual(['glm', 'qwen'])
  })
  it('never lets extra fields replace the conversation or tools', () => {
    expect(extraBodyOf(p({ extraBody: { project: 'x', messages: [], tools: [], stream: false } }) as never)).toEqual({ project: 'x' })
  })
  it('gives other programs a plain base URL only when one says the same thing', () => {
    expect(plainBaseUrl(p({ chatUrl: 'https://gw.test/d/qwen/chat/completions' }))).toBe('https://gw.test/d/qwen')
    expect(plainBaseUrl(p({ chatUrl: '/generate' }))).toBeUndefined()
    expect(plainBaseUrl(p({ extraBody: { project: 'x' } }))).toBeUndefined()
  })
})
