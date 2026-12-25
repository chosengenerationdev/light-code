import { z } from 'zod'

import { resolveModelCapabilities } from '../providers/models.js'
import { seatLabel, seatProfile } from '../providers/seat.js'
import type { ProviderProfile } from '../providers/types.js'
import type { Tool, ToolResult } from '../tools/types.js'
import type { ResolvedAgent } from './team.js'

/**
 * Sub-agents: helpers the main assistant creates for itself, for one job each (asked for: "the main agent to
 * automatically create sub agents to do the work ... assign the appropriate models ... or the same model ... or refer
 * to the choices under Agents").
 *
 * ## A sub-agent is a specialist made on the spot, not a second agent loop
 *
 * Everything a specialist already has applies unchanged, because a sub-agent is consulted through the same path
 * (`consultAgentNow` in the bridge): its own process and context where the Rust helper runs one, reads free, and
 * every change and every command through the user's approval gate with the prompt saying which sub-agent asks. A
 * second agent loop would be a second place for the approval rule to be wrong, and §8 has one.
 *
 * ## Who picks the model
 *
 * The user's setting (`subAgents.models`): `choose` - the assistant picks per sub-agent from the list in its prompt
 * (the chat's own model, the role seats under Agents, and the models of the providers the user allowed); `main` -
 * always the chat's model; `roles` - each sub-agent takes a role's seat (its model and its instructions). Whatever the
 * setting, the list is built here from configuration, never from what the model believes a model is good at.
 */

export type SubAgentModelPolicy = 'choose' | 'main' | 'roles'

export interface SubAgentSettings {
  enabled?: boolean | undefined
  models?: SubAgentModelPolicy | undefined
  /** Providers the assistant may choose from under `choose`. Absent: every provider. */
  profiles?: readonly string[] | undefined
  maxAtOnce?: number | undefined
  /** Whether a sub-agent may change files and run commands - each change approved. Absent: yes. */
  canWrite?: boolean | undefined
  /** Tool calls a sub-agent may make before it must report. */
  maxSteps?: number | undefined
}

export const SUB_AGENT_DEFAULT_MAX = 4
export const SUB_AGENT_LIMIT = 8
export const SUB_AGENT_DEFAULT_STEPS = 30

export function subAgentsEnabled(settings: SubAgentSettings | undefined): boolean {
  // On unless switched off: the assistant may use sub-agents in any chat when it judges they help (asked for).
  return settings?.enabled !== false
}

export function subAgentMax(settings: SubAgentSettings | undefined): number {
  return Math.min(SUB_AGENT_LIMIT, Math.max(1, Math.round(settings?.maxAtOnce ?? SUB_AGENT_DEFAULT_MAX)))
}

/** One model a sub-agent can be given, as the assistant sees it. */
export interface SubAgentChoice {
  /** What the assistant passes as `model`: `main`, `role:<id>`, `<profile>` or `<profile>/<model>`. */
  id: string
  label: string
  kind: 'cli' | 'profile'
  profileId?: string
  model?: string
  /** For a role seat: the role it stands for. */
  role?: ResolvedAgent
  /** Context window and whether it reads images - facts from the table and the user's corrections. */
  hint?: string
}

function hintFor(profile: ProviderProfile): string {
  const caps = resolveModelCapabilities(profile.model, profile.modelCapabilities)
  const parts = [caps.contextWindowKnown === true || caps.known ? `${String(Math.round(caps.contextWindow / 1000))}k context` : 'context size not known']
  if (caps.supportsVision) parts.push('reads images')
  if (!caps.supportsTools) parts.push('no tool calls')
  return parts.join(', ')
}

/**
 * Every model a sub-agent may be given under this setting. The chat's model is always first; under `roles` only the
 * role seats (and the chat's model, for a sub-agent given no role) are offered.
 */
export function subAgentChoices(input: {
  settings: SubAgentSettings | undefined
  main: ProviderProfile | undefined
  profiles: readonly ProviderProfile[]
  team: readonly ResolvedAgent[]
}): SubAgentChoice[] {
  const policy = input.settings?.models ?? 'choose'
  const choices: SubAgentChoice[] = []
  if (input.main !== undefined) {
    choices.push({ id: 'main', label: `the chat's own model (${seatLabel(input.main, undefined)})`, kind: 'profile', profileId: input.main.id, model: input.main.model, hint: hintFor(input.main) })
  }
  if (policy === 'main') return choices
  for (const agent of input.team) {
    // The web chat sees only a question and is approved each time: a specialist to consult, not a worker to hand jobs to.
    if (!agent.available || agent.kind === 'webchat') continue
    const profile = agent.profileId === undefined ? undefined : input.profiles.find((each) => each.id === agent.profileId)
    choices.push({
      id: `role:${agent.role}`,
      label: `the ${agent.name} seat (${agent.label})`,
      kind: agent.kind,
      ...(agent.profileId !== undefined ? { profileId: agent.profileId } : {}),
      ...(agent.model !== undefined ? { model: agent.model } : profile !== undefined ? { model: profile.model } : {}),
      role: agent,
      ...(profile !== undefined ? { hint: hintFor(seatProfile(profile, agent.model)) } : {}),
    })
  }
  if (policy === 'roles') return choices
  const allowed = input.settings?.profiles
  for (const profile of input.profiles) {
    if (allowed !== undefined && allowed.length > 0 && !allowed.includes(profile.id)) continue
    // The profile's own model, then any other model the user has set something for on it - known without asking the server.
    const models = [profile.model, ...Object.keys(profile.modelOverrides ?? {}), ...Object.keys(profile.modelThinking ?? {})]
    for (const model of [...new Set(models.filter((each) => each.trim() !== ''))]) {
      const seat = seatProfile(profile, model)
      choices.push({
        id: model === profile.model ? profile.id : `${profile.id}/${model}`,
        label: seatLabel(profile, model === profile.model ? undefined : model),
        kind: 'profile',
        profileId: profile.id,
        model,
        hint: hintFor(seat),
      })
    }
  }
  return choices
}

/**
 * The prompt section that tells the assistant sub-agents exist and what it may give them. Fixed for a session (it
 * changes only with settings), so the cached prefix stays stable (§12).
 */
export function describeSubAgents(settings: SubAgentSettings | undefined, choices: readonly SubAgentChoice[]): string {
  const policy = settings?.models ?? 'choose'
  const lines = [
    '## Sub-agents',
    '',
    `You can create sub-agents with \`run_subagents\` - up to ${String(subAgentMax(settings))} at once, working at the same time, each with its own context. ` +
      'Use them for jobs that can be done apart from each other: separate files or modules, research while you work, a check of something already done. ' +
      'A sub-agent cannot see this conversation: give each one the whole job - what to do, where, what done looks like, what it must not touch. ' +
      'Give two sub-agents the same file only if one only reads it. What comes back is each one\'s report; check it, and the files, before you rely on it.',
    settings?.canWrite === false
      ? 'Sub-agents here may only read and search - the user switched off their changing anything.'
      : 'A sub-agent you allow to write can change files and run commands; the user approves each change, and sees which sub-agent asks.',
  ]
  if (policy === 'main') {
    lines.push('', 'Every sub-agent uses the chat\'s own model (the user\'s setting), so leave `model` out.')
  } else {
    lines.push(
      '',
      policy === 'roles'
        ? 'Give each sub-agent the role whose seat fits its job (`model`: `role:<id>`) - the user chose these models for these jobs under Agents. Left out, it uses the chat\'s model.'
        : 'Pick each sub-agent\'s model for its job (`model`): a stronger one for planning or hard code, a faster one for searching and routine edits, one that reads images for a picture, a large context for big files - or a role seat, which the user chose for that kind of work. Left out, it uses the chat\'s model.',
      '',
      'Models you can give (`model` value - what it is):',
      ...choices.map((choice) => `- \`${choice.id}\` - ${choice.label}${choice.hint !== undefined ? `; ${choice.hint}` : ''}`),
    )
  }
  return lines.join('\n')
}

/** What the assistant asks for. */
export const subAgentSpecSchema = z.object({
  name: z.string().min(1).max(40).describe('Short name; the same name later reaches the same sub-agent.'),
  job: z.string().min(1).describe('The whole job, since it cannot see this chat.'),
  model: z.string().optional().describe('A model id from "Sub-agents" in your instructions.'),
  write: z.boolean().optional().describe('May it change files and run commands.'),
  files: z.array(z.string()).optional().describe('Paths to start from.'),
})
export type SubAgentSpec = z.infer<typeof subAgentSpecSchema>

const paramsSchema = z.object({
  agents: z.array(subAgentSpecSchema).min(1).max(SUB_AGENT_LIMIT).describe('Sub-agents to run at the same time.'),
})
export type RunSubAgentsParams = z.infer<typeof paramsSchema>

/** The instructions every sub-agent gets, before its job. A role seat's own instructions come first when it has one. */
export function subAgentPrompt(name: string, role: ResolvedAgent | undefined): string {
  const own = [
    `You are "${name}", a sub-agent the main assistant created for one job. You work alone and report back to it - not to the user.`,
    'Do the job with your tools. Read before you change a file. Stay inside the job: if it needs something outside it, stop and say so in your report.',
    'Finish with a short report: what you did, every file you changed, anything you could not do or check, and anything the assistant must decide.',
  ].join('\n')
  return role === undefined ? own : `${role.prompt.trim()}\n\n${own}`
}

/** A safe process key for a sub-agent's name: one process per name for the chat. */
export function subAgentKey(name: string): string {
  const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30)
  return `sub-${slug === '' ? 'agent' : slug}`
}

/**
 * The sub-agent as a specialist the bridge can consult, or why it cannot be made. The model id is looked up in
 * `choices`, built from this setting - so a model the setting does not allow cannot be named into use.
 */
export function resolveSubAgent(
  spec: SubAgentSpec,
  choices: readonly SubAgentChoice[],
  settings: SubAgentSettings | undefined,
  options: { maySayWrite: boolean },
): ResolvedAgent | string {
  const policy = settings?.models ?? 'choose'
  const wanted = policy === 'main' ? 'main' : (spec.model?.trim() ?? '') === '' ? 'main' : spec.model!.trim()
  let choice = choices.find((each) => each.id === wanted) ?? choices.find((each) => each.id.toLowerCase() === wanted.toLowerCase())
  if (choice === undefined && policy === 'choose' && wanted.includes('/')) {
    // Another model on an allowed provider: the assistant may name one the list does not show.
    const [profileId, ...rest] = wanted.split('/')
    const base = choices.find((each) => each.id === profileId && each.kind === 'profile')
    const model = rest.join('/').trim()
    if (base !== undefined && model !== '') choice = { ...base, id: wanted, model, label: `${base.label.split(' · ')[0] ?? base.label} · ${model}` }
  }
  if (choice === undefined) {
    return `"${spec.model ?? ''}" is not a model sub-agents may use here. Use one of: ${choices.map((each) => each.id).join(', ')}.`
  }
  const write = spec.write === true && settings?.canWrite !== false && options.maySayWrite
  const role = choice.role
  return {
    role: subAgentKey(spec.name),
    name: spec.name.trim(),
    summary: 'A sub-agent the assistant created',
    kind: choice.kind,
    ...(choice.profileId !== undefined ? { profileId: choice.profileId } : {}),
    ...(choice.model !== undefined ? { model: choice.model } : {}),
    label: `${spec.name.trim()} (${role !== undefined ? role.label : choice.id === 'main' ? 'chat model' : choice.label})`,
    prompt: subAgentPrompt(spec.name.trim(), role),
    available: true,
    usesTools: true,
    canWrite: write,
    subAgent: true,
    maxSteps: Math.min(100, Math.max(5, Math.round(settings?.maxSteps ?? SUB_AGENT_DEFAULT_STEPS))),
    ...(role?.thinking !== undefined ? { thinking: role.thinking } : {}),
  }
}

export interface RunSubAgentsOptions {
  settings: () => SubAgentSettings | undefined
  choices: () => readonly SubAgentChoice[]
  /** Whether this turn's mode lets anything be changed at all (Ask mode does not). */
  modeAllowsWrite: () => boolean
  consult: (
    agent: ResolvedAgent,
    request: { question: string; files?: string[] | undefined; signal?: AbortSignal | undefined },
  ) => Promise<{ advice: string; label: string }>
  /** Told as each sub-agent starts (returns its run id) and ends, for the panel over the message box. */
  onStart?: (agent: ResolvedAgent, job: string) => string
  onEnd?: (id: string, ok: boolean, report: string) => void
}

export function createRunSubAgentsTool(options: RunSubAgentsOptions): Tool<RunSubAgentsParams> {
  return {
    name: 'run_subagents',
    group: 'read',
    // Short on purpose: the "Sub-agents" prompt section carries the rules and the models, and this sits in every request.
    description: 'Run sub-agents at the same time, each doing one job with its own context and model, and get their reports. See "Sub-agents" in your instructions.',
    parametersSchema: paramsSchema,

    async preview(params) {
      // Ground truth (invariant 8): every job in full, the model it goes to, and whether it may change anything.
      const settings = options.settings()
      const choices = options.choices()
      const parts = params.agents.map((spec) => {
        const agent = resolveSubAgent(spec, choices, settings, { maySayWrite: options.modeAllowsWrite() })
        if (typeof agent === 'string') return `${spec.name}: cannot be created - ${agent}`
        return (
          `${agent.label}${agent.canWrite ? ' - may change files and run commands, each change asked' : ' - reads and searches only'}\n\n${spec.job}` +
          (spec.files !== undefined && spec.files.length > 0 ? `\n\nStarts from: ${spec.files.join(', ')}` : '')
        )
      })
      return { kind: 'text' as const, text: parts.join('\n\n───\n\n') }
    },

    async execute(params, context): Promise<ToolResult> {
      const settings = options.settings()
      const max = subAgentMax(settings)
      if (params.agents.length > max) {
        return { content: `At most ${String(max)} sub-agents at once here (the user's setting). Split the work, or give fewer sub-agents bigger jobs.`, isError: true }
      }
      const names = params.agents.map((spec) => subAgentKey(spec.name))
      const repeated = names.find((name, index) => names.indexOf(name) !== index)
      if (repeated !== undefined) return { content: `Two sub-agents share the name "${repeated.slice(4)}". Give each its own name.`, isError: true }
      const choices = options.choices()
      const answers = await Promise.all(
        params.agents.map(async (spec) => {
          const agent = resolveSubAgent(spec, choices, settings, { maySayWrite: options.modeAllowsWrite() })
          if (typeof agent === 'string') return { name: spec.name, failed: true, text: agent }
          const runId = options.onStart?.(agent, spec.job)
          const finish = <T extends { failed: boolean; text: string }>(result: T): T => {
            if (runId !== undefined) options.onEnd?.(runId, !result.failed, result.text)
            return result
          }
          try {
            const answer = await options.consult(agent, {
              question: spec.job,
              ...(spec.files !== undefined ? { files: spec.files } : {}),
              ...(context.signal !== undefined ? { signal: context.signal } : {}),
            })
            const text = answer.advice.trim()
            return finish(text === '' ? { name: agent.label, failed: true, text: 'It returned no report.' } : { name: agent.label, failed: false, text })
          } catch (error) {
            return finish({ name: agent.label, failed: true, text: `It stopped: ${error instanceof Error ? error.message : String(error)}` })
          }
        }),
      )
      const failed = answers.filter((answer) => answer.failed).length
      return {
        content:
          answers.map((answer) => `## ${answer.name}${answer.failed ? ' (failed)' : ''}\n\n${answer.text}`).join('\n\n') +
          '\n\n---\n\nThese are the sub-agents\' own reports. Check the files they name before relying on them; the same name reaches the same sub-agent again, with what it did.',
        ...(failed === answers.length ? { isError: true } : {}),
      }
    },
  }
}
