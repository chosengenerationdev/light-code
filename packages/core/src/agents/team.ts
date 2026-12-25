import { seatLabel } from '../providers/seat.js'
import {
  defaultPromptFor,
  knownRoles,
  roleInfo,
  type AgentRole,
  type CustomRoleDefinition,
} from './roles.js'
import type { ThinkingLevel } from '../providers/thinking.js'

/**
 * Who answers each role, as config holds it.
 *
 * `undefined` for a role means nobody is assigned and that specialist is simply not available —
 * absent rather than present and failing, which is the rule the tools already follow.
 */
export interface AgentAssignment {
  /**
   * `cli` is the Claude command line; `profile` names one of the user's provider profiles.
   *
   * The Claude CLI is a *default* for `expert` when it is detected, never a definition. Somebody
   * with a stronger model on their gateway than the one they can run locally should be able to
   * say so, and before this they could not.
   */
  kind: 'cli' | 'profile'
  /** Required when `kind` is `profile`. */
  profileId?: string | undefined
  /** The organisation's web chat answers (stored beside `kind: 'profile'`; see the config schema for why). */
  webChat?: boolean | undefined
  /** A model from that profile's provider, when not the profile's own (providers/seat.ts). */
  model?: string | undefined
  /**
   * The system prompt, when the user has edited it.
   *
   * Stored **only when it differs from the default**. Otherwise everybody would be pinned to
   * whatever the default said on the day they first opened the tab, and every improvement to a
   * role's prompt would reach nobody who had ever looked at it.
   */
  prompt?: string | undefined
  /**
   * Overrides whether this role may look things up.
   *
   * On the *assignment* rather than the role, because it depends on who is answering: a small
   * local model given five lookups can spend them all and answer worse, while a strong one uses
   * them well. Absent means the role's own default.
   */
  tools?: boolean | undefined
  /** Overrides whether this role may change things. Absent means the role's own default. */
  write?: boolean | undefined
  /** Whether the role is in play. Absent means yes; see the config schema for why it is separate. */
  enabled?: boolean | undefined
  /** How hard this seat should think, overriding its profile. Absent means the profile decides. */
  thinking?: ThinkingLevel | undefined
}

export interface AgentTeamConfig {
  roles?: Partial<Record<AgentRole, AgentAssignment>> | undefined
  /** False: the Claude command line is never used. */
  useClaude?: boolean | undefined
  /**
   * Whether what a consultation costs is worth managing.
   *
   * Off hides the budget, the per-task limits and the spend meter entirely rather than showing
   * them at zero — a cap over something nobody is counting looks like protection without being
   * any. On is the honest default only where cost is actually metered, which today is the Claude
   * CLI; a gateway bills elsewhere and this product cannot see it.
   */
  budgetMatters?: boolean | undefined
  /** The Agent team mode's own instruction, when the user has edited it. */
  teamGuidance?: string | undefined
  /**
   * Roles the user defined, beyond the five built in.
   *
   * Carried alongside the assignments rather than merged into them: a definition says what a role
   * *is*, an assignment says who answers it, and the two are edited at different moments. A role
   * can be defined and unassigned, which is the ordinary state just after creating one.
   */
  definitions?: readonly CustomRoleDefinition[] | undefined
}

/** One role, resolved: who answers, with what prompt, and whether it can be used at all. */
export interface ResolvedAgent {
  role: AgentRole
  name: string
  summary: string
  kind: 'cli' | 'profile' | 'webchat'
  profileId?: string
  /** The model this role asks, when not its profile's own. */
  model?: string
  /** The label to show and to attribute an answer to. */
  label: string
  prompt: string
  /** False when the assignment names something that no longer exists. */
  available: boolean
  /** Whether this specialist may read and search the workspace. See `AgentRoleInfo.usesTools`. */
  usesTools: boolean
  /** Whether it may change things, each change approved. See `AgentRoleInfo.canWrite`. */
  canWrite: boolean
  /** The seat's thinking override, where it has one. */
  thinking?: ThinkingLevel | undefined
  /** Why not, when it is not. */
  reason?: string
  /** A sub-agent the assistant created (agents/subAgents.ts): may run commands when it may write. */
  subAgent?: boolean
  /** Tool calls it may make before it must answer. Absent: a consultation's `CONSULT_MAX_STEPS`. */
  maxSteps?: number
}

export interface TeamContext {
  config: AgentTeamConfig | undefined
  profiles: readonly { id: string; label: string }[]
  /** Whether the Claude CLI was detected and is runnable. */
  cliAvailable: boolean
  /** The organisation's web chat, once set up: the name to show for it. Absent when it is not. */
  webChat?: { label: string } | undefined
}

/** Whether the Claude command line may be used at all (Settings → Agents). On unless switched off. */
export function claudeAllowed(config: { useClaude?: boolean | undefined } | undefined): boolean {
  return config?.useClaude !== false
}

/**
 * The default assignment for a role nobody has configured.
 *
 * Only `expert`, and only to the CLI, and only when it is actually there. Filling the other roles
 * with whatever profile happens to be active would look helpful and be a trap: the point of a
 * specialist is a *second* reader, and a team where every member is the model already doing the
 * work is four extra round trips that agree with it.
 */
function defaultAssignment(role: AgentRole, context: TeamContext): AgentAssignment | undefined {
  return role === 'expert' && context.cliAvailable && claudeAllowed(context.config) ? { kind: 'cli' } : undefined
}

/** Every role, with whoever answers it. Roles nobody assigned are absent from the result. */
export function resolveTeam(context: TeamContext): ResolvedAgent[] {
  const resolved: ResolvedAgent[] = []
  // Built-ins first, then whatever the user defined — `knownRoles` owns that order so the roster,
  // the picker and the team all present the roles the same way round.
  const custom = context.config?.definitions ?? []
  for (const role of knownRoles(custom)) {
    const assignment = context.config?.roles?.[role] ?? defaultAssignment(role, context)
    if (assignment === undefined) continue
    /*
     * A switched-off role is not on the team at all — not present-and-unavailable.
     *
     * Unavailable means "this was meant to work and does not", and it is reported as a problem:
     * the roster names it with a reason, and the tab shows it in red. Switching one off is a
     * choice, not a fault, so it leaves the same shape as never having assigned anybody — while
     * the assignment, prompt and flags stay in the file, waiting.
     */
    if (assignment.enabled === false) continue

    const info = roleInfo(role, custom)
    const prompt = assignment.prompt ?? defaultPromptFor(role, custom)
    // The assignment may override the role's own default, so somebody who wants a frugal reviewer
    // or a well-read tester can say so without editing prompts.
    const usesTools = assignment.tools ?? info.usesTools
    const canWrite = assignment.write ?? info.canWrite
    const thinking = assignment.thinking

    if (assignment.webChat === true) {
      resolved.push({
        role,
        name: info.name,
        summary: info.summary,
        kind: 'webchat',
        label: context.webChat?.label ?? 'Web chat',
        prompt,
        // It sees the question and nothing else, whatever the role allows elsewhere.
        usesTools: false,
        canWrite: false,
        available: context.webChat !== undefined,
        ...(context.webChat === undefined ? { reason: 'The web chat is not set up: Settings → Agents → Web chat.' } : {}),
      })
      continue
    }

    if (assignment.kind === 'cli') {
      const usable = context.cliAvailable && claudeAllowed(context.config)
      resolved.push({
        role,
        name: info.name,
        summary: info.summary,
        kind: 'cli',
        label: 'Claude',
        prompt,
        usesTools,
        canWrite,
        ...(thinking !== undefined ? { thinking } : {}),
        available: usable,
        ...(usable
          ? {}
          : { reason: claudeAllowed(context.config) ? 'The Claude CLI is not available on this machine.' : 'Claude is switched off in Settings → Agents.' }),
      })
      continue
    }

    /*
     * An assignment naming no profile is not an assignment.
     *
     * It exists because settings that live *on* the assignment — the tools flag, an edited
     * prompt — have to be stored somewhere before anybody has been picked. Treated as assigned it
     * showed the role as "unassigned" and unavailable, so turning a preference on for a role you
     * had not staffed yet made it look broken. Skipped, the preference is kept and the role still
     * reads as nobody-yet.
     */
    if (assignment.profileId === undefined) continue

    const profile = context.profiles.find((candidate) => candidate.id === assignment.profileId)
    resolved.push({
      role,
      name: info.name,
      summary: info.summary,
      kind: 'profile',
      ...(assignment.profileId !== undefined ? { profileId: assignment.profileId } : {}),
      ...(assignment.model !== undefined && assignment.model.trim() !== '' ? { model: assignment.model.trim() } : {}),
      label: profile !== undefined ? seatLabel(profile, assignment.model) : (assignment.profileId ?? 'unassigned'),
      prompt,
      usesTools,
      canWrite,
      ...(thinking !== undefined ? { thinking } : {}),
      available: profile !== undefined,
      /*
       * A profile that has been deleted leaves the role unavailable and says so, rather than
       * falling back to the model already doing the work. A specialist that is quietly the
       * primary model gives advice with nothing to distrust about it, which is worse than none.
       */
      ...(profile === undefined
        ? { reason: `No profile "${assignment.profileId ?? ''}" exists any more.` }
        : {}),
    })
  }
  return resolved
}

/** The roles that can actually be consulted right now. */
export function availableAgents(context: TeamContext): ResolvedAgent[] {
  return resolveTeam(context).filter((agent) => agent.available)
}

/**
 * Whether a budget is worth showing.
 *
 * Defaults to *whether anything meters*, rather than to true. Only a Claude CLI consultation
 * reports a cost; a gateway bills somewhere this product cannot see, so offering a spend cap over
 * one would be a control that binds on nothing.
 */
export function budgetMatters(context: TeamContext): boolean {
  const stated = context.config?.budgetMatters
  if (stated !== undefined) return stated
  return resolveTeam(context).some((agent) => agent.kind === 'cli' && agent.available)
}
