import { describe, expect, it } from 'vitest'
import { withProfileModel, withThinkingLevel } from './seat.js'
import { clampThinking, thinkingControlFor, thinkingSteps, thinkingStepsFor } from './thinkingControl.js'
import type { ProviderProfile } from './types.js'

describe('which models have adjustable thinking', () => {
  it('knows levels, on/off and nothing, by family', () => {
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
      ['qwen3.8-32b', 'openai', 'levels'],
      ['Qwen3-32B', 'openai', 'levels'],
      ['qwen3-coder-30b', 'openai', 'none'],
      ['qwen2.5-72b', 'openai', 'none'],
      ['glm-5.3', 'openai', 'levels'],
      ['GLM-4.6', 'openai', 'onoff'],
      ['glm-4-9b', 'openai', 'none'],
      ['kimi-k2.5', 'openai', 'onoff'],
      ['kimi-k2', 'openai', 'onoff'],
      // Reported: shown for Qwen, not for GLM - gateway spellings must not hide it.
      ['GLM_5.3', 'openai', 'levels'],
      ['glm 5.3', 'openai', 'levels'],
      // A GLM with no version: every step either generation takes (asked for - "glm-latest" at the office).
      ['glm-latest', 'openai', 'levels'],
      ['GLM-5.3-FP8', 'openai', 'levels'],
      ['zai-org/GLM-5', 'openai', 'onoff'],
      // Kimi K3 always thinks, at levels.
      ['kimi-k3', 'openai', 'levels'],
      ['Qwen3.8-32B-Instruct', 'openai', 'levels'],
      ['qwen-3.8', 'openai', 'levels'],
      ['gemma-4-31b-it', 'openai', 'onoff'],
      ['google/gemma-4-31B', 'openai', 'onoff'],
      ['gemma-3-27b-it', 'openai', 'none'],
      ['kimi-k2-thinking', 'openai', 'none'],
      ['deepseek-reasoner', 'openai', 'none'],
      // Asked for: a model nothing here knows still gets On or Off.
      ['gpt-4o', 'openai', 'onoff'],
      ['office-coder', 'openai', 'onoff'],
      ['anything', 'vscode-lm', 'none'],
    ]
    for (const [model, wire, expected] of cases) expect([model, thinkingControlFor(model, wire as 'openai')]).toEqual([model, expected])
  })

  /*
   * Each family's own levels, recognised by how the model's name starts (asked for). From the families' documentation,
   * December 2026: Gemini's thinking page and OpenAI-compatibility table, Z.ai's thinking docs, Qwen's model cards.
   */
  it('gives Gemini, GLM and Qwen their own levels', () => {
    const steps = (model: string, wire = 'openai'): string => thinkingStepsFor(model, wire as 'openai').join(' ')
    // Gemini 2.5: a budget, off only on Flash. Gemini 3 and 4 always think, at levels that differ by model.
    expect(steps('gemini-2.5-flash', 'gemini')).toBe('off low medium high')
    expect(steps('gemini-2.5-pro', 'gemini')).toBe('low medium high')
    expect(steps('gemini-3-pro-preview')).toBe('low high')
    expect(steps('gemini-3.1-pro-preview')).toBe('low medium high')
    expect(steps('gemini-3-flash-preview')).toBe('minimal low medium high')
    expect(steps('gemini-3.1-flash-lite')).toBe('minimal low medium high')
    expect(steps('gemini-3.8-flash')).toBe('low medium high')
    expect(steps('gemini-4-carbon')).toBe('low medium high')
    expect(steps('gemini-4-neon')).toBe('low medium high xhigh')
    expect(steps('models/gemini-4-hydrogen', 'gemini')).toBe('low medium high xhigh')
    expect(steps('gemini-1.5-pro')).toBe('')
    // GLM: on/off to 5.1; 5.2 adds reasoning_effort; 5.3 and later always think.
    expect(steps('glm-4.5-air')).toBe('off high')
    expect(steps('glm-5.1')).toBe('off high')
    expect(steps('glm-5.2')).toBe('off high max')
    expect(steps('GLM-5.3-Flash')).toBe('low high max')
    expect(steps('glm-5.4')).toBe('low high max')
    // Qwen: on/off with a thinking budget below High; the Thinking builds and QwQ always think; Instruct-2507 never.
    expect(steps('Qwen3.6-35B-A3B')).toBe('off low medium high')
    expect(steps('qwen3-30b-a3b-thinking-2507')).toBe('low medium high')
    expect(steps('QwQ-32B')).toBe('low medium high')
    expect(steps('qwen3-30b-a3b-instruct-2507')).toBe('')
    // Read loosely (asked for): a family's name anywhere at a word boundary, any case or separator, an Ollama tag.
    expect(steps('office-qwen')).toBe('off low medium high')
    expect(steps('qwen3:32b')).toBe('off low medium high')
    expect(steps('GLM_5_3')).toBe('low high max')
    expect(steps('glm-5-2')).toBe('off high max')
    expect(steps('GLM5p3')).toBe('low high max')
    expect(steps('local:glm-4-9b')).toBe('')
    expect(steps('chatglm3-6b')).toBe('')
    expect(steps('gemini-2-5-flash', 'gemini')).toBe('off low medium high')
    // The first family named wins: a distilled model is its own.
    expect(steps('DeepSeek-R1-Distill-Qwen-32B')).toBe('')
    // A GLM or Kimi with no version may be either generation: every step either takes.
    expect(steps('glm-latest')).toBe('off low high max')
    expect(steps('office/GLM')).toBe('off low high max')
    expect(steps('kimi-latest')).toBe('off low high max')
  })

  it('gives Kimi its levels from Moonshot’s docs: K2.x on or off, K3 low/high/max, K2-Thinking nothing', () => {
    const steps = (model: string): string => thinkingStepsFor(model, 'openai').join(' ')
    expect(steps('moonshotai/Kimi-K2.5')).toBe('off high')
    expect(steps('kimi-k2.6')).toBe('off high')
    expect(steps('kimi-k3')).toBe('low high max')
    expect(steps('Kimi-K3.1-Pro')).toBe('low high max')
    expect(steps('kimi-k2-thinking-turbo')).toBe('')
    expect(steps('moonshot-v1-8k')).toBe('')
  })

  it('lets the profile correct it per model', () => {
    expect(thinkingControlFor('office-coder', 'openai', 'levels')).toBe('levels')
    expect(thinkingStepsFor('office-coder', 'openai', 'levels')).toEqual(['off', 'low', 'medium', 'high'])
    // A family with levels keeps its own under the correction; onoff and none are what they say.
    expect(thinkingStepsFor('glm-5.3', 'openai', 'levels')).toEqual(['low', 'high', 'max'])
    expect(thinkingStepsFor('glm-5.3', 'openai', 'onoff')).toEqual(['off', 'high'])
    expect(thinkingControlFor('gpt-5', 'openai', 'none')).toBe('none')
  })

  it('reads a level the model does not have as its nearest step, upward on a tie', () => {
    expect(clampThinking('medium', ['low', 'high', 'max'])).toBe('high')
    expect(clampThinking('off', ['low', 'medium', 'high'])).toBe('low')
    expect(clampThinking('max', ['low', 'medium', 'high'])).toBe('high')
    expect(clampThinking('minimal', ['off', 'low', 'medium', 'high'])).toBe('low')
    expect(clampThinking('high', ['off', 'high'])).toBe('high')
    expect(clampThinking('low', [])).toBe('low')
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
