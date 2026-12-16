import { describe, expect, it } from 'vitest'

import { createModelSetupTools, type ModelSetupDeps } from './modelSetup.js'
import type { DecisionFormat } from '../decision/decide.js'

/**
 * Setting the decision model and the reranker up from a deployment's own documentation (asked for after a D3 gateway
 * answered HTTP 422). Testing changes nothing; saving happens only when the live test passes again at save time.
 */

function deps(passes: (format: DecisionFormat | undefined) => boolean) {
  const saved: unknown[] = []
  const tested: (DecisionFormat | undefined)[] = []
  const d: ModelSetupDeps = {
    profiles: async () => [{ id: 'd3', label: 'Office D3', baseUrl: 'https://gw.test/v1', model: 'vllm-sr-d3' }],
    decision: {
      current: async () => ({ profileId: 'd3' }),
      test: async ({ format }) => {
        tested.push(format)
        const ok = passes(format)
        return [{ question: 'Is it even?', expected: 'yes', ok, raw: ok ? '' : '{"detail":"field required"}', ...(ok ? { probabilities: { yes: 0.9, no: 0.1 } } : { error: 'HTTP 422: field required' }) }]
      },
      save: async (choice) => {
        saved.push(choice)
      },
    },
    reranker: {
      current: async () => ({}),
      test: async () => ({ ok: true, order: [{ text: 'deploy', score: 0.9, expectedFirst: true }] }),
      save: async (choice) => {
        saved.push(choice)
      },
    },
  }
  return { d, saved, tested }
}

const tool = (d: ModelSetupDeps, name: string) => createModelSetupTools(d).find((t) => t.name === name)!

describe('setting the decision model up with the assistant', () => {
  const body = JSON.stringify({ model: '{{model}}', text: '{{state}}', q: '{{question}}' })

  it('tries a format without saving, and shows what the server said', async () => {
    const { d, saved } = deps(() => false)
    const result = await tool(d, 'test_decision_model_format').execute({ body, probabilities: 'probs' }, {} as never)
    expect(result.isError).toBe(true)
    expect(result.content).toContain('field required')
    expect(saved).toEqual([])
  })

  it('saves only when the test passes again at save time, and the approval shows before, after and the test', async () => {
    const failing = deps(() => false)
    const refused = await tool(failing.d, 'setup_decision_model').execute({ body, probabilities: 'probs' }, {} as never)
    expect(refused.content).toContain('Not saved')
    expect(failing.saved).toEqual([])

    const passing = deps((format) => format !== undefined)
    const preview = await tool(passing.d, 'setup_decision_model').preview!({ body, probabilities: 'probs', source: 'Wiki: D3 API', profile: 'Office D3' }, {} as never)
    expect(preview.kind).toBe('text')
    const text = (preview as { text: string }).text
    expect(text).toContain('Request format before:\nautomatic')
    expect(text).toContain('"q": "{{question}}"')
    expect(text).toContain('It will be saved.')
    const done = await tool(passing.d, 'setup_decision_model').execute({ body, probabilities: 'probs', source: 'Wiki: D3 API', profile: 'Office D3' }, {} as never)
    expect(done.isError).not.toBe(true)
    expect(passing.saved[0]).toMatchObject({ profileId: 'd3', clearFormat: false, format: { path: '', body: { q: '{{question}}' }, response: { probabilities: 'probs' }, source: 'Wiki: D3 API' } })
  })

  it('refuses bad JSON, an unknown placeholder and an unknown profile before asking anything', async () => {
    const { d, tested } = deps(() => true)
    expect((await tool(d, 'test_decision_model_format').execute({ body: '{not json', probabilities: 'p' }, {} as never)).content).toContain('not valid JSON')
    expect((await tool(d, 'test_decision_model_format').execute({ body: '{"x":"{{password}}"}', probabilities: 'p' }, {} as never)).content).toContain('{{password}}')
    expect((await tool(d, 'test_decision_model_format').execute({ profile: 'Nope' }, {} as never)).content).toContain('No OpenAI-compatible provider profile')
    expect(tested).toEqual([])
  })

  it('the setup tools always ask and never run in a schedule; the test tools are reads', async () => {
    const { ALWAYS_ASK_TOOLS } = await import('../approval/policy.js')
    const { NEVER_AVAILABLE_TO_SCHEDULES } = await import('../schedule/runner.js')
    for (const name of ['setup_decision_model', 'setup_reranker']) {
      expect(ALWAYS_ASK_TOOLS).toContain(name)
      expect(NEVER_AVAILABLE_TO_SCHEDULES).toContain(name)
    }
    const { d } = deps(() => true)
    expect(tool(d, 'test_decision_model_format').group).toBe('read')
    expect(tool(d, 'test_reranker_format').group).toBe('read')
  })
})

describe('setting the reranker up with the assistant', () => {
  it('saves a tested format', async () => {
    const { d, saved } = deps(() => true)
    const result = await tool(d, 'setup_reranker').execute({ profile: 'd3', body: '{"query":"{{query}}","texts":"{{documents}}"}', scores: 'scores' }, {} as never)
    expect(result.content).toContain('Saved')
    expect(saved[0]).toMatchObject({ profileId: 'd3', format: { body: { texts: '{{documents}}' }, response: { scores: 'scores' } } })
  })
})
