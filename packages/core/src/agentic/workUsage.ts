import { ReadOnlyStoreError } from '../rag/readOnlyStore.js'
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

import type { HttpClient, HttpRequestOptions } from '../platform/http.js'
import { describeTlsError } from '../providers/auth/apigeeMtls.js'
import type { OpenSearchConnection } from '../rag/opensearch/client.js'
import { isSafeIndexName } from '../rag/opensearch/client.js'
import { writeFileAtomically } from '../usage/events.js'

/**
 * Tokens spent finishing one piece of agentic work, by model and by agent (asked for: "track how much token was used
 * to finish a work by agent and recorded back to jira ... cover tokens used by sub agents too ... see what models are
 * used"). The user's choices: a Jira number field for the total, a text field for the detail as JSON - or, when the
 * project has OpenSearch, the full record there and its document id in the text field - written when the work is
 * reported done, after the user sees the values.
 *
 * Counted from what actually ran: the main loop's requests, every in-process consultation, and each Rust specialist
 * process's answer (`spent`). A request whose provider reported nothing is estimated and marked so.
 */
export interface Tally {
  inputTokens: number
  outputTokens: number
  cachedTokens: number
  requests: number
  /** Requests whose counts were estimated rather than reported by the provider. */
  estimated: number
}

export interface WorkUsage {
  key: string
  startedAt: number
  updatedAt: number
  /** `agent model` -> tally. The agent is "main" for the chat itself, else the specialist or sub-agent's name. */
  entries: Record<string, { agent: string; model: string } & Tally>
}

export interface Counted {
  inputTokens: number
  outputTokens: number
  cachedTokens?: number
  estimated: boolean
}

function emptyTally(): Tally {
  return { inputTokens: 0, outputTokens: 0, cachedTokens: 0, requests: 0, estimated: 0 }
}

export function addUsage(usage: WorkUsage | undefined, key: string, agent: string, model: string, counted: Counted, now = Date.now()): WorkUsage {
  const base: WorkUsage = usage ?? { key, startedAt: now, updatedAt: now, entries: {} }
  const id = `${agent}\u0000${model}`
  const before = base.entries[id] ?? { agent, model, ...emptyTally() }
  return {
    ...base,
    updatedAt: now,
    entries: {
      ...base.entries,
      [id]: {
        ...before,
        inputTokens: before.inputTokens + Math.max(0, Math.round(counted.inputTokens)),
        outputTokens: before.outputTokens + Math.max(0, Math.round(counted.outputTokens)),
        cachedTokens: before.cachedTokens + Math.max(0, Math.round(counted.cachedTokens ?? 0)),
        requests: before.requests + 1,
        estimated: before.estimated + (counted.estimated ? 1 : 0),
      },
    },
  }
}

function sum(into: Tally, from: Tally): Tally {
  return {
    inputTokens: into.inputTokens + from.inputTokens,
    outputTokens: into.outputTokens + from.outputTokens,
    cachedTokens: into.cachedTokens + from.cachedTokens,
    requests: into.requests + from.requests,
    estimated: into.estimated + from.estimated,
  }
}

export interface UsageSummary {
  total: Tally
  byModel: Record<string, Tally>
  byAgent: Record<string, Tally & { models: string[] }>
}

export function summariseUsage(usage: WorkUsage): UsageSummary {
  let total = emptyTally()
  const byModel: Record<string, Tally> = {}
  const byAgent: Record<string, Tally & { models: string[] }> = {}
  for (const entry of Object.values(usage.entries)) {
    total = sum(total, entry)
    byModel[entry.model] = sum(byModel[entry.model] ?? emptyTally(), entry)
    const agent = byAgent[entry.agent] ?? { ...emptyTally(), models: [] }
    byAgent[entry.agent] = { ...sum(agent, entry), models: agent.models.includes(entry.model) ? agent.models : [...agent.models, entry.model] }
  }
  return { total, byModel, byAgent }
}

/** The number written to the total field: input plus output. Cached input is part of input, as providers count it. */
export function totalTokens(usage: WorkUsage): number {
  const { total } = summariseUsage(usage)
  return total.inputTokens + total.outputTokens
}

/**
 * The detail as compact JSON for a Jira text field: short keys, so a long piece of work with many models still fits
 * the field's limit (about 32,000 characters). `est` counts estimated requests; zero is left out.
 */
export function compactUsageJson(usage: WorkUsage): string {
  const { total, byModel, byAgent } = summariseUsage(usage)
  const short = (t: Tally): Record<string, number> => ({
    in: t.inputTokens,
    out: t.outputTokens,
    ...(t.cachedTokens > 0 ? { cached: t.cachedTokens } : {}),
    req: t.requests,
    ...(t.estimated > 0 ? { est: t.estimated } : {}),
  })
  return JSON.stringify({
    total: total.inputTokens + total.outputTokens,
    ...short(total),
    models: Object.fromEntries(Object.entries(byModel).map(([model, t]) => [model, short(t)])),
    agents: Object.fromEntries(Object.entries(byAgent).map(([agent, t]) => [agent, { ...short(t), models: t.models }])),
    from: new Date(usage.startedAt).toISOString(),
    to: new Date(usage.updatedAt).toISOString(),
  })
}

/** What the done report shows before anything is written, line by line (invariant 8: the values, not a description). */
export function describeUsage(usage: WorkUsage): string {
  const { total, byModel, byAgent } = summariseUsage(usage)
  const n = (value: number): string => value.toLocaleString('en-US')
  const est = (t: Tally): string => (t.estimated > 0 ? ` (${String(t.estimated)} of ${String(t.requests)} requests estimated)` : '')
  const lines = [`Total: ${n(total.inputTokens + total.outputTokens)} tokens - ${n(total.inputTokens)} in, ${n(total.outputTokens)} out, ${String(total.requests)} requests${est(total)}`]
  lines.push('By model:')
  for (const [model, t] of Object.entries(byModel)) lines.push(`- ${model}: ${n(t.inputTokens + t.outputTokens)}${est(t)}`)
  lines.push('By agent:')
  for (const [agent, t] of Object.entries(byAgent)) lines.push(`- ${agent} (${t.models.join(', ')}): ${n(t.inputTokens + t.outputTokens)}${est(t)}`)
  return lines.join('\n')
}

/**
 * Kept per chat in `<storageDir>/agentic-usage.json`, so a restarted chat - a crash, a sleep - keeps counting where it
 * left off. One writer per file (each chat its own storage folder); writes are serialised and whole.
 */
export class WorkUsageStore {
  private cache: Record<string, WorkUsage> | undefined
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly file: string) {}

  private async load(): Promise<Record<string, WorkUsage>> {
    if (this.cache !== undefined) return this.cache
    try {
      const parsed = JSON.parse(await fs.readFile(this.file, 'utf8')) as unknown
      this.cache = parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, WorkUsage>) : {}
    } catch {
      this.cache = {}
    }
    return this.cache
  }

  private run<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work)
    this.queue = next.catch(() => undefined)
    return next
  }

  record(key: string, agent: string, model: string, counted: Counted): Promise<void> {
    return this.run(async () => {
      const all = await this.load()
      all[key] = addUsage(all[key], key, agent, model, counted)
      await fs.mkdir(path.dirname(this.file), { recursive: true })
      await writeFileAtomically(this.file, JSON.stringify(all))
    })
  }

  get(key: string): Promise<WorkUsage | undefined> {
    return this.run(async () => (await this.load())[key])
  }

  /** Once written to Jira the work's record is dropped here; a reopened issue starts a new count. */
  clear(key: string): Promise<void> {
    return this.run(async () => {
      const all = await this.load()
      if (all[key] === undefined) return
      delete all[key]
      await writeFileAtomically(this.file, JSON.stringify(all))
    })
  }
}

/** The project's index for work records - beside the team index, named after the project. */
export function workIndexName(projectSlug: string | undefined): string {
  return `light-code-work-${projectSlug ?? 'default'}`
}

const MAPPING = {
  mappings: {
    dynamic: false,
    properties: {
      key: { type: 'keyword' },
      by: { type: 'keyword' },
      at: { type: 'long' },
      total: { type: 'long' },
      models: { type: 'keyword' },
      agents: { type: 'keyword' },
      payload: { type: 'object', enabled: false },
    },
  },
}

/**
 * Writes a finished work's full token record to OpenSearch, one new document per report (never updated in place), and
 * returns its id for the Jira field. A writer of this one index only, like `MonitorHistoryStore`; `OpenSearchClient`
 * stays read-only.
 */
export class WorkUsageIndex {
  constructor(
    private readonly http: HttpClient,
    private readonly connection: OpenSearchConnection,
    readonly index: string,
    readonly by: string,
  ) {
    if (!isSafeIndexName(index)) throw new Error(`"${index}" is not a usable index name (lowercase letters, digits, - and _).`)
  }

  private async send(method: string, suffix: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    const { username, password } = this.connection
    if (username !== undefined && username.length > 0) {
      headers.Authorization = `Basic ${Buffer.from(`${username}:${password ?? ''}`).toString('base64')}`
    }
    const request: HttpRequestOptions = { method, headers }
    if (body !== undefined) request.body = JSON.stringify(body)
    if (this.connection.tls !== undefined) request.tls = this.connection.tls
    let response
    try {
      response = await this.http.request(`${this.connection.url.replace(/\/+$/, '')}/${encodeURIComponent(this.index)}${suffix}`, request)
    } catch (error) {
      if (error instanceof ReadOnlyStoreError) throw error
      throw new Error(`Could not reach ${this.connection.url}: ${describeTlsError(error)}`, { cause: error })
    }
    const text = await response.text().catch(() => '')
    let json: Record<string, unknown> = {}
    try {
      json = text.length > 0 ? (JSON.parse(text) as Record<string, unknown>) : {}
    } catch {
      // A proxy's page; the status says enough.
    }
    return { status: response.status, json }
  }

  private fail(doing: string, status: number, json: Record<string, unknown>): never {
    const reason = (json['error'] as { reason?: string } | undefined)?.reason ?? JSON.stringify(json).slice(0, 300)
    throw new Error(`OpenSearch refused ${doing} (${String(status)}): ${reason}`)
  }

  /** The document id written to Jira: `<index>/<id>`, so the record can be found from the issue alone. */
  async write(usage: WorkUsage, extra: Record<string, unknown> = {}): Promise<string> {
    const created = await this.send('PUT', '', MAPPING)
    const type = (created.json['error'] as { type?: string } | undefined)?.type
    if (created.status >= 300 && type !== 'resource_already_exists_exception') this.fail('creating the work index', created.status, created.json)
    const summary = summariseUsage(usage)
    const at = Date.now()
    const id = `${usage.key.replace(/[^A-Za-z0-9._-]/g, '_')}-${String(at)}-${createHash('sha256').update(`${this.by}${String(at)}${String(Math.random())}`).digest('hex').slice(0, 8)}`
    const { status, json } = await this.send('PUT', `/_create/${encodeURIComponent(id)}`, {
      key: usage.key,
      by: this.by,
      at,
      total: summary.total.inputTokens + summary.total.outputTokens,
      models: Object.keys(summary.byModel),
      agents: Object.keys(summary.byAgent),
      payload: { usage, summary, ...extra },
    })
    if (status >= 300) this.fail(`recording the tokens of ${usage.key}`, status, json)
    return `${this.index}/${id}`
  }
}
