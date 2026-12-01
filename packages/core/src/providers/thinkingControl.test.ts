import { describe, expect, it } from 'vitest'
import { withProfileModel, withThinkingLevel } from './seat.js'
import { thinkingControlFor, thinkingSteps } from './thinkingControl.js'
import type { ProviderProfile } from './types.js'

describe('which models have adjustable thinking', () => {
  it('knows depths, on/off and nothing, by family', () => {
    const cases: [string, string, string][] = [
      ['gpt-5', 'openai', 'levels'],
      ['o4-mini', 'openai', 'levels'],
      ['gpt-oss-120b', 'openai', 'levels'],
      ['claude-sonnet-4-5', 'anthropic', 'levels'],
      ['claude-3-7-sonnet', 'anthropic', 'levels'],
      ['claude-3-5-sonnet', 'anthropic', 'none'],
      ['gemini-2.5-pro', 'gemini', 'levels'],
      ['gemini-3-pro', 'openai', 'levels'],
      ['gemini-2.0-flash', 'gemini', 'none'],
      ['qwen3.8-32b', 'openai', 'onoff'],
      ['Qwen3-32B', 'openai', 'onoff'],
      ['qwen3-coder-30b', 'openai', 'none'],
      ['qwen2.5-72b', 'openai', 'none'],
      ['glm-5.3', 'openai', 'onoff'],
      ['GLM-4.6', 'openai', 'onoff'],
      ['glm-4-9b', 'openai', 'none'],
      ['kimi-k2.5', 'openai', 'onoff'],
      ['kimi-k2', 'openai', 'none'],
      ['kimi-k2-thinking', 'openai', 'none'],
      ['deepseek-reasoner', 'openai', 'none'],
      ['gpt-4o', 'openai', 'none'],
      ['office-coder', 'openai', 'none'],
    ]
    for (const [model, wire, expected] of cases) expect([model, thinkingControlFor(model, wire as 'openai')]).toEqual([model, expected])
  })

  it('lets the profile correct it per model', () => {
    expect(thinkingControlFor('office-coder', 'openai', 'levels')).toBe('levels')
    expect(thinkingControlFor('gpt-5', 'openai', 'none')).toBe('none')
  })

  it('offers the steps the control has', () => {
    expect(thinkingSteps('levels')).toEqual(['off', 'low', 'medium', 'high'])
    expect(thinkingSteps('onoff')).toEqual(['off', 'high'])
    expect(thinkingSteps('none')).toEqual([])
  })
})

describe('the thinking level is kept per model', () => {
  const base: ProviderProfile = { id: 'gw', label: 'Gateway', wireFormat: 'openai', baseUrl: 'https://llm.example/v1', model: 'glm-5.3', auth: { type: 'none' } }

  it('sets the current model\'s, keeping a chosen style, and clears it', () => {
    const set = withThinkingLevel({ ...base, thinking: { level: 'low', style: 'qwen' } }, 'high')
    expect(set.thinking).toEqual({ level: 'high', style: 'qwen' })
    expect(set.modelThinking).toEqual({ 'glm-5.3': { level: 'high', style: 'qwen' } })
    const cleared = withThinkingLevel(set, undefined)
    expect(cleared.thinking).toBeUndefined()
    expect(cleared.modelThinking).toBeUndefined()
  })

  it('follows the model when it changes, carrying the level to a model with none of its own', () => {
    const glm = withThinkingLevel(base, 'off')
    const qwen = withProfileModel(glm, 'qwen3.8')
    expect(qwen.thinking).toEqual({ level: 'off' })
    const qwenHigh = withThinkingLevel(qwen, 'high')
    const back = withProfileModel(qwenHigh, 'glm-5.3')
    expect(back.thinking).toEqual({ level: 'off' })
    expect(withProfileModel(back, 'qwen3.8').thinking).toEqual({ level: 'high' })
  })
})
