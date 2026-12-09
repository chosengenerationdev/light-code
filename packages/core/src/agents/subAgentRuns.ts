import type { SubAgentRun } from '../agent/protocol.js'
import type { ResolvedAgent } from './team.js'

/**
 * The sub-agents a chat created and what each did, for the panel over the message box (asked for: "show in the chat,
 * above or below input prompt box, about how sub agents are created and used, if they were used"). Filled from what
 * ran: `run_subagents` says when each starts and ends, and the consultation says each tool it calls and what it spent,
 * keyed by the sub-agent's process key (`sub-<name>`) - one run of a name at a time, as `run_subagents` enforces.
 */
export class SubAgentRunLog {
  private list: SubAgentRun[] = []
  private readonly running = new Map<string, string>()
  private counter = 0

  constructor(private readonly changed: () => void) {}

  runs(): SubAgentRun[] {
    return this.list.map((run) => ({ ...run }))
  }

  start(agent: ResolvedAgent, job: string): string {
    this.counter += 1
    const id = `${String(Date.now())}-${String(this.counter)}`
    // The label is "name (model)"; the panel shows them apart.
    const model = /\((.*)\)$/.exec(agent.label)?.[1] ?? agent.model ?? 'chat model'
    this.list.push({ id, name: agent.name, model, job, canWrite: agent.canWrite, status: 'running', startedAt: Date.now(), steps: 0, inputTokens: 0, outputTokens: 0 })
    // A long chat keeps its newest 30: enough to see how they were used, never an ever-growing message.
    if (this.list.length > 30) this.list = this.list.slice(-30)
    this.running.set(agent.role, id)
    this.changed()
    return id
  }

  /** A tool the sub-agent called; `role` is its process key. Anything not a running sub-agent is ignored. */
  step(role: string, tool: string): void {
    const run = this.find(role)
    if (run === undefined) return
    run.steps += 1
    run.lastTool = tool
    this.changed()
  }

  usage(role: string, counted: { inputTokens: number; outputTokens: number }): void {
    const run = this.find(role)
    if (run === undefined) return
    run.inputTokens += counted.inputTokens
    run.outputTokens += counted.outputTokens
    this.changed()
  }

  end(id: string, ok: boolean, report: string): void {
    const run = this.list.find((each) => each.id === id)
    if (run === undefined) return
    run.status = ok ? 'done' : 'failed'
    run.endedAt = Date.now()
    const text = report.trim()
    run.report = text.length > 600 ? `${text.slice(0, 600)}…` : text
    for (const [role, running] of this.running) if (running === id) this.running.delete(role)
    this.changed()
  }

  /** A new chat starts with none. */
  clear(): void {
    if (this.list.length === 0) return
    this.list = []
    this.running.clear()
    this.changed()
  }

  private find(role: string): SubAgentRun | undefined {
    const id = this.running.get(role)
    return id === undefined ? undefined : this.list.find((each) => each.id === id)
  }
}
