import { ALWAYS_ASK_TOOLS } from '../approval/policy.js'
import { NEVER_AVAILABLE_TO_SCHEDULES } from '../schedule/runner.js'
import type { Tool } from '../tools/types.js'

/**
 * Fire Code's monitoring, as a Light Code host sees it.
 *
 * The engine is Fire Code's own (Rust, `apps/sun/native/src/monitor.rs`): it finds monitor skills, runs
 * them on their schedule, judges their rows, keeps history and sends the Windows notifications. A host
 * reaches it over its own stdin and stdout - a `light-code-monitor:` line out, one JSON line back - so
 * there is no socket or port to secure. Absent in the VS Code extension and the plain Node host: there is
 * no dashboard there to show anything on.
 *
 * Two roles, both optional:
 * - **`MonitoringChannel`**: a chat's agent asking the engine (list, a monitor's rows, run now, acknowledge,
 *   approve what it just wrote). Every Fire Code chat has it while monitoring is on.
 * - **`MonitorExecutorChannel`**: the background host that runs the tools monitors name. One per Fire Code,
 *   with no window. The only way a monitor reaches the network or a credential, so every request still
 *   goes through the one HttpClient (invariant 2).
 */
export interface MonitoringChannel {
  /** One engine operation. Rejects with the engine's own sentence when it refuses. */
  request(op: string, args?: Record<string, unknown>): Promise<unknown>
}

/** What the engine asks the executor for. */
export type MonitorRequest =
  /** Run a monitor's tool once; the answer's `data` is the tool's text. */
  | { kind: 'fetch'; id: string; tool: string; args: Record<string, unknown>; timeoutMs: number; monitor?: string }
  /** The team's history in OpenSearch (`history.ts`): claim, write, latest, history, prune. */
  | { kind: 'store'; id: string; op: string; storeId: string; index: string; args: Record<string, unknown> }
  /** Explain an alert from the facts Fire Code gathered (`explain.ts`); `data` is Markdown. */
  | { kind: 'explain'; id: string; context: Record<string, unknown> }
  /**
   * A monitor's skill file that is a copy synced from the team (a bucket folder, the team repository), changed
   * by the user on the dashboard: `write` its new text where the team keeps it, or `delete` it everywhere.
   * Fire Code has no network of its own; this host has the bucket and repository connections.
   */
  | { kind: 'skill'; id: string; op: 'write' | 'delete'; name: string; file: string; content?: string }
  /**
   * Whether a monitor's tool can run on this computer - present, approved, allowed for monitors - without running
   * it. Asked before this computer claims a team monitor's run, so a member who cannot run it leaves it to one who
   * can. `data` is `{ ready: true }` or `{ ready: false, reason }`.
   */
  | { kind: 'probe'; id: string; tool: string }
  /** Whether an alert needs a person now, asked of the decision model before Fire Code notifies (null without one). */
  | { kind: 'triage'; id: string; context: Record<string, unknown> }
  /**
   * The dashboard's refresh: bring the team's skills and tools down now - the bucket folders and the team
   * repository - rather than at the next timed sync, so a monitor a colleague just added (or deleted) shows.
   * `data` is `{ synced: string[] }`, the places synced.
   */
  | { kind: 'sync'; id: string }
  /**
   * Who changed a monitor's skill file, and when: its commits in the team repository, else in the git checkout
   * holding it. `data` is a `FileHistory` (`sharing/provenance.ts`) or null when neither has it.
   */
  | { kind: 'history'; id: string; file: string }
  /**
   * An alert feed (`alertFeed.ts`): `poll` the alerts at or after `args.after` (epoch ms) from the index another process
   * records them in; `test` the feed's settings (count, newest three, the index's fields); `past` what came before one
   * alert (`args.alert`), from the same index; `search` the index with the alert search's filters (`args.filters`), and
   * with `args.team` (the team's history connection and index) the filters on what people did too. Read only.
   */
  | { kind: 'alertFeed'; id: string; op: 'poll' | 'test' | 'past' | 'search'; storeId: string; args: Record<string, unknown> }
  /**
   * A feed's monitoring agent (`alertAgent.ts`): decisions on the alerts sent, from the model of `profileId` (else the
   * active one) and `model`; `storeId`/`spec` name the feed's index, read for how usual an alert is at this time. `data` is
   * `AlertDecision[]`.
   */
  | { kind: 'alertAgent'; id: string; feed: string; prompt: string; skill?: string; tools?: string[]; profileId?: string; model?: string; alerts: Record<string, unknown>[]; storeId?: string; spec?: Record<string, unknown>
      /** This feed's own name, every feed, and the team's history: what the agent's alert tools look into. */
      feedName?: string; feeds?: Record<string, unknown>[]; team?: { storeId?: string; index?: string }
      /** The user asked about these alerts (`AlertReview`); `why` is answered `{ answer }` instead of decisions. */
      review?: Record<string, unknown> }
  /**
   * Open problems looked up in AutoSys again (`jobCheck.ts`): `data` is `{ enabled, results: JobCheckResult[] }`, `enabled`
   * false when AutoSys is not connected in the settings monitoring runs with.
   */
  | { kind: 'jobCheck'; id: string; feed: string; profileId?: string; model?: string; alerts: Record<string, unknown>[] }
  /** An alert's HTML repaired for display by the model (`explain.ts` `REPAIR_HTML_SYSTEM`); `data` is the HTML. */
  | { kind: 'repairHtml'; id: string; html: string; problem?: string }
  /** Which of these skills exist in the settings monitoring runs with: `data` is the names found. */
  | { kind: 'skillCheck'; id: string; names: string[] }
  /** The tools a feed's monitoring agent could be given, each marked where a scheduled job here may already use it. */
  | { kind: 'agentTools'; id: string }

export type MonitorAnswer = { ok: true; data: unknown } | { ok: false; error: string }

export interface MonitorExecutorChannel {
  /** Called once: how this host answers the engine. Then the engine is told it is ready. */
  serve(handler: (request: MonitorRequest) => Promise<MonitorAnswer>): void
}

/**
 * Why a monitor may not run this tool unattended, or undefined when it may.
 *
 * A monitor only *observes*: it runs again and again with nobody watching, so anything that changes
 * something is refused whatever the user approved - edit and command tools, everything that always asks,
 * and everything a schedule may never have. **Python tools are the exception** to the command rule: they
 * are code this machine approved byte for byte (§13), and a monitor reading an internal system needs one.
 * The same function decides for the executor and for `monitor_create`, so the two cannot disagree.
 */
export function monitorToolRefusal(tool: Tool | undefined, name: string): string | undefined {
  if (tool === undefined) {
    return (
      `There is no tool called "${name}" here. A monitor uses a Python tool (py__name), an MCP tool, or a read tool ` +
      "that exists in the settings monitoring runs with (Fire Code → Settings → Monitoring → 'Run tools with the settings of')."
    )
  }
  if (ALWAYS_ASK_TOOLS.has(tool.name) || NEVER_AVAILABLE_TO_SCHEDULES.includes(tool.name)) {
    return `"${tool.name}" changes something or always asks, so a monitor - which runs unattended - may not use it.`
  }
  if (tool.group === 'edit' || tool.group === 'always') {
    return `"${tool.name}" is not a reading tool (${tool.group}), so a monitor may not use it.`
  }
  if (tool.group === 'command' && !tool.name.startsWith('py__')) {
    return `"${tool.name}" runs commands, so a monitor may not use it. Write a Python tool that reads what is needed and returns rows.`
  }
  return undefined
}
