import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import type { ProviderProfile } from '../providers/types.js'
import { NEVER_AVAILABLE_TO_SCHEDULES } from '../schedule/runner.js'
import type { ToolExecutionContext } from '../tools/types.js'
import {
  createRunSubAgentsTool,
  describeSubAgents,
  resolveSubAgent,
  subAgentChoices,
  subAgentKey,
  subAgentsEnabled,
  type SubAgentSettings,
} from './subAgents.js'
import type { ResolvedAgent } from './team.js'

const profile = (id: string, model: string, extra: Partial<ProviderProfile> = {}): ProviderProfile =>
  ({ id, label: id.toUpperCase(), wireFormat: 'openai', baseUrl: 'http://127.0.0.1:1/v1', model, auth: { type: 'none' }, ...extra }) as ProviderProfile

const chat = profile('gw', 'glm-5.3', { modelOverrides: { 'qwen3-vl': { supportsVision: true } } })
const local = profile('local', 'qwen3-32b')
const reviewer: ResolvedAgent = {
  role: 'reviewer',
  name: 'Reviewer',
  summary: 'reviews',
  kind: 'profile',
  profileId: 'local',
  label: 'LOCAL',
  prompt: 'You review code for real defects.',
  available: true,
  usesTools: true,
  canWrite: false,
  thinking: 'high',
}
const unassigned: ResolvedAgent = { ...reviewer, role: 'tester', name: 'Tester', available: false }

const choicesFor = (settings: SubAgentSettings) => subAgentChoices({ settings, main: chat, profiles: [chat, local], team: [reviewer, unassigned] })

describe('which models a sub-agent may be given', () => {
  it('lets the assistant choose among the chat model, the role seats and every provider model the user set up', () => {
    const ids = choicesFor({ enabled: true }).map((choice) => choice.id)
    expect(ids).toEqual(['main', 'role:reviewer', 'gw', 'gw/qwen3-vl', 'local'])
    // A role nobody can reach is not offered.
    expect(ids).not.toContain('role:tester')
    // Facts from the table and the user's corrections, so the choice is made on something real.
    expect(choicesFor({ enabled: true }).find((choice) => choice.id === 'gw/qwen3-vl')?.hint).toContain('reads images')
  })

  it('offers only the chat model, or only the role seats, when the user said so', () => {
    expect(choicesFor({ enabled: true, models: 'main' }).map((choice) => choice.id)).toEqual(['main'])
    expect(choicesFor({ enabled: true, models: 'roles' }).map((choice) => choice.id)).toEqual(['main', 'role:reviewer'])
  })

  it('keeps to the providers the user allowed', () => {
    expect(choicesFor({ enabled: true, profiles: ['local'] }).map((choice) => choice.id)).toEqual(['main', 'role:reviewer', 'local'])
  })

  it('puts the list in the prompt, and tells the assistant to leave the model out when it is always the chat model', () => {
    const text = describeSubAgents({ enabled: true, maxAtOnce: 3 }, choicesFor({ enabled: true }))
    expect(text).toContain('up to 3 at once')
    expect(text).toContain('`role:reviewer` - the Reviewer seat (LOCAL)')
    expect(text).toContain('`gw/qwen3-vl`')
    expect(describeSubAgents({ enabled: true, models: 'main' }, choicesFor({ enabled: true, models: 'main' }))).toContain('leave `model` out')
  })
})

describe('when sub-agents are offered', () => {
  it('in any chat unless the user switched them off', () => {
    expect(subAgentsEnabled(undefined)).toBe(true)
    expect(subAgentsEnabled({})).toBe(true)
    expect(subAgentsEnabled({ enabled: false })).toBe(false)
  })
})

describe('making a sub-agent', () => {
  const settings: SubAgentSettings = { enabled: true }
  it('takes a role seat with its model, its instructions and its thinking', () => {
    const agent = resolveSubAgent({ name: 'Review API', job: 'Review src/api', model: 'role:reviewer' }, choicesFor(settings), settings, { maySayWrite: true })
    if (typeof agent === 'string') throw new Error(agent)
    expect(agent).toMatchObject({ role: 'sub-review-api', profileId: 'local', thinking: 'high', usesTools: true, canWrite: false, subAgent: true, maxSteps: 30 })
    expect(agent.prompt.startsWith('You review code for real defects.')).toBe(true)
    expect(agent.prompt).toContain('a sub-agent the main assistant created')
  })

  it('uses the chat model when none is named, or always when the setting says so', () => {
    const plain = resolveSubAgent({ name: 'a', job: 'x' }, choicesFor(settings), settings, { maySayWrite: true })
    expect(plain).toMatchObject({ profileId: 'gw', model: 'glm-5.3' })
    const forced = resolveSubAgent({ name: 'a', job: 'x', model: 'local' }, choicesFor({ enabled: true, models: 'main' }), { enabled: true, models: 'main' }, { maySayWrite: true })
    expect(forced).toMatchObject({ profileId: 'gw' })
  })

  it('accepts another model on an allowed provider, and refuses a provider or model the setting does not allow', () => {
    expect(resolveSubAgent({ name: 'a', job: 'x', model: 'local/qwen3-coder' }, choicesFor(settings), settings, { maySayWrite: true })).toMatchObject({ profileId: 'local', model: 'qwen3-coder' })
    expect(resolveSubAgent({ name: 'a', job: 'x', model: 'elsewhere/gpt' }, choicesFor(settings), settings, { maySayWrite: true })).toContain('not a model sub-agents may use here')
    const roles: SubAgentSettings = { enabled: true, models: 'roles' }
    expect(resolveSubAgent({ name: 'a', job: 'x', model: 'local' }, choicesFor(roles), roles, { maySayWrite: true })).toContain('role:reviewer')
  })

  it('writes only when asked, allowed by the setting and by the mode', () => {
    const asked = { name: 'a', job: 'x', write: true }
    expect(resolveSubAgent(asked, choicesFor(settings), settings, { maySayWrite: true })).toMatchObject({ canWrite: true })
    expect(resolveSubAgent(asked, choicesFor(settings), { ...settings, canWrite: false }, { maySayWrite: true })).toMatchObject({ canWrite: false })
    expect(resolveSubAgent(asked, choicesFor(settings), settings, { maySayWrite: false })).toMatchObject({ canWrite: false })
  })

  it('gives each name its own process key', () => {
    expect(subAgentKey('API tests!')).toBe('sub-api-tests')
    expect(subAgentKey('***')).toBe('sub-agent')
  })
})

describe('run_subagents', () => {
  const tool = (settings: SubAgentSettings, seen: ResolvedAgent[] = []) =>
    createRunSubAgentsTool({
      settings: () => settings,
      choices: () => choicesFor(settings),
      modeAllowsWrite: () => true,
      consult: async (agent, request) => {
        seen.push(agent)
        if (request.question.includes('fail')) throw new Error('the model refused')
        return { advice: `${agent.name} did: ${request.question}`, label: agent.label }
      },
    })
  const context = {} as ToolExecutionContext

  it('runs every sub-agent and returns their reports, a failure named alone', async () => {
    const seen: ResolvedAgent[] = []
    const result = await tool({ enabled: true }, seen).execute(
      { agents: [{ name: 'one', job: 'update docs', write: true }, { name: 'two', job: 'fail please', model: 'role:reviewer' }] },
      context,
    )
    expect(result.isError).toBeUndefined()
    expect(result.content).toContain('one did: update docs')
    expect(result.content).toContain('(failed)')
    expect(result.content).toContain('the model refused')
    expect(seen.map((agent) => agent.role)).toEqual(['sub-one', 'sub-two'])
  })

  it('keeps to the number at once and to one name per sub-agent', async () => {
    const many = await tool({ enabled: true, maxAtOnce: 1 }).execute({ agents: [{ name: 'a', job: 'x' }, { name: 'b', job: 'y' }] }, context)
    expect(many).toMatchObject({ isError: true })
    expect(String(many.content)).toContain('At most 1')
    const same = await tool({ enabled: true }).execute({ agents: [{ name: 'Docs', job: 'x' }, { name: 'docs', job: 'y' }] }, context)
    expect(String(same.content)).toContain('share the name')
  })

  it('shows every job in full, with its model and whether it may change anything, before it runs', async () => {
    const preview = await tool({ enabled: true }).preview!({ agents: [{ name: 'fixer', job: 'Fix the null check in a.ts', model: 'local', write: true }] }, context)
    expect(preview).toMatchObject({ kind: 'text' })
    const text = (preview as { text: string }).text
    expect(text).toContain('Fix the null check in a.ts')
    expect(text).toContain('fixer (LOCAL)')
    expect(text).toContain('may change files and run commands, each change asked')
  })
})

describe('the wiring', () => {
  const bridge = fs.readFileSync(path.join(__dirname, '../host/bridge.ts'), 'utf8')
  it('consults a sub-agent through the one specialist path, with its own step limit, and never in a schedule', () => {
    expect(bridge).toContain('consult: async (agent, request) => consultAgentNow(agent, request, false)')
    expect(bridge).toContain('maxSteps: agent.maxSteps ?? CONSULT_MAX_STEPS')
    expect(bridge).toMatch(/agent\.subAgent === true && currentModeAllows\('command'\)\) extraTools\.add\('execute_command'\)/)
    expect(NEVER_AVAILABLE_TO_SCHEDULES).toContain('run_subagents')
  })
})
