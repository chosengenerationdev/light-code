import { describe, expect, it } from 'vitest'

import type { ToolExecutionContext } from '../tools/types.js'
import { SubAgentRunLog } from './subAgentRuns.js'
import { createRunSubAgentsTool, subAgentChoices, type SubAgentSettings } from './subAgents.js'
import type { ProviderProfile } from '../providers/types.js'

/**
 * Asked for: "show in the chat, above or below input prompt box, about how sub agents are created and used". The log
 * behind the panel over the message box is filled from what ran: run_subagents says when each starts and ends, and the
 * consultation says each tool it calls and what it spent.
 */
const chat = { id: 'chat', name: 'Gateway', wireFormat: 'openai', baseUrl: 'https://gw.example', model: 'qwen3-32b', auth: { type: 'none' } } as unknown as ProviderProfile

describe('the sub-agents a chat used', () => {
  it('records each from start to end, with its model, job, tools and tokens', async () => {
    let changes = 0
    const log = new SubAgentRunLog(() => (changes += 1))
    const settings: SubAgentSettings = { enabled: true }
    const tool = createRunSubAgentsTool({
      settings: () => settings,
      choices: () => subAgentChoices({ settings, main: chat, profiles: [chat], team: [] }),
      modeAllowsWrite: () => true,
      consult: async (agent, request) => {
        // What the consultation reports as it goes, keyed by the sub-agent's process key.
        log.step(agent.role, 'read_file')
        log.step(agent.role, 'search_files')
        log.usage(agent.role, { inputTokens: 1200, outputTokens: 300 })
        if (request.question.includes('fail')) throw new Error('the model refused')
        return { advice: `Changed a.ts. ${'x'.repeat(900)}`, label: agent.label }
      },
      onStart: (agent, job) => log.start(agent, job),
      onEnd: (id, ok, report) => log.end(id, ok, report),
    })
    await tool.execute({ agents: [{ name: 'fixer', job: 'Fix the null check', write: true }, { name: 'checker', job: 'fail on purpose' }] }, {} as ToolExecutionContext)
    const runs = log.runs()
    expect(runs.map((r) => [r.name, r.status, r.steps, r.lastTool, r.inputTokens + r.outputTokens, r.canWrite])).toEqual([
      ['fixer', 'done', 2, 'search_files', 1500, true],
      ['checker', 'failed', 2, 'search_files', 1500, false],
    ])
    expect(runs[0]!.model).toBe('chat model')
    expect(runs[0]!.job).toBe('Fix the null check')
    expect(runs[0]!.report!.length).toBeLessThanOrEqual(601)
    expect(runs[1]!.report).toContain('the model refused')
    expect(runs.every((r) => r.endedAt !== undefined)).toBe(true)
    expect(changes).toBeGreaterThan(0)
    // A tool step after the end, or from anybody else, changes nothing.
    log.step('sub-fixer', 'write_to_file')
    log.step('reviewer', 'read_file')
    expect(log.runs()[0]!.steps).toBe(2)
    log.clear()
    expect(log.runs()).toEqual([])
  })
})
