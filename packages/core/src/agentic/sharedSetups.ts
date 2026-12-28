import { ReadOnlyStoreError } from '../rag/readOnlyStore.js'
import path from 'node:path'

import type { HttpClient, HttpRequestOptions } from '../platform/http.js'
import { describeTlsError } from '../providers/auth/apigeeMtls.js'
import type { OpenSearchConnection } from '../rag/opensearch/client.js'
import type { AgenticConfig } from './workspace.js'

/**
 * Agentic workspace setups the team shares (asked for: "store agentic workspace settings in opensearch if available,
 * so that same setup can be done by team members by selecting it in config window", and "agentic workspace may need a
 * name too for reusability, user can give the name").
 *
 * One OpenSearch index, `light-code-agentic-setups`, one document per name. Saving a name that exists replaces it and
 * says who saved it last. What is stored is the settings window's own content - Jira project, statuses, skills, their
 * additions, strategies, moves, token fields - never a credential (the window holds none) and never on/off. A skill
 * inside the codebase is stored by its path relative to the codebase, so it resolves in each colleague's own checkout;
 * the repository is stored only to say which one a setup was made for. Loading fills the window; the readiness check
 * and Turn On still run on the colleague's machine, with their sign-ins.
 */
export const SHARED_SETUPS_INDEX = 'light-code-agentic-setups'

export interface SharedSetup {
  name: string
  config: Partial<AgenticConfig>
  savedBy: string
  savedAt: number
}

const MAPPING = {
  mappings: {
    dynamic: false,
    properties: { name: { type: 'keyword' }, savedBy: { type: 'keyword' }, savedAt: { type: 'long' }, payload: { type: 'object', enabled: false } },
  },
}

/** A setup's name, as typed: one line, 1-80 characters. */
export function setupNameProblem(name: string): string | undefined {
  const trimmed = name.trim()
  if (trimmed.length === 0) return 'Give the setup a name first.'
  if (trimmed.length > 80) return 'Keep the name under 80 characters.'
  if (/[\r\n]/.test(trimmed)) return 'Keep the name on one line.'
  return undefined
}

function docId(name: string): string {
  return `setup-${name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'unnamed'}`
}

function inside(file: string, folder: string): string | undefined {
  const rel = path.relative(folder, file)
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return undefined
  return rel.split(path.sep).join('/')
}

/** What is stored: the window's settings without on/off, with codebase skills by relative path. */
export function forSharing(config: Partial<AgenticConfig>, codebase: string): Partial<AgenticConfig> {
  const copy = JSON.parse(JSON.stringify(config)) as Partial<AgenticConfig> & { enabled?: unknown }
  delete copy.enabled
  for (const key of ['projectSkill', 'finalSkill'] as const) {
    const skill = copy[key]
    if (skill?.path !== undefined) {
      const rel = inside(path.resolve(skill.path), path.resolve(codebase))
      if (rel !== undefined) skill.path = rel
      // A skill outside the codebase is somebody's own file: shared by name only (found again by search).
      else delete skill.path
    }
  }
  return copy
}

/** A stored setup made ready for this codebase: relative skill paths resolved in it, never switched on. */
export function forThisCodebase(config: Partial<AgenticConfig>, codebase: string): Partial<AgenticConfig> {
  const copy = JSON.parse(JSON.stringify(config)) as Partial<AgenticConfig> & { enabled?: unknown }
  delete copy.enabled
  for (const key of ['projectSkill', 'finalSkill'] as const) {
    const skill = copy[key]
    if (skill?.path !== undefined && !path.isAbsolute(skill.path)) {
      const full = path.resolve(codebase, skill.path)
      if (inside(full, path.resolve(codebase)) !== undefined) skill.path = full
      else delete skill.path
    }
  }
  return copy
}

export class SharedSetupStore {
  private ensured = false

  constructor(
    private readonly http: HttpClient,
    private readonly connection: OpenSearchConnection,
    readonly index: string = SHARED_SETUPS_INDEX,
  ) {}

  private async send(method: string, suffix: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    const { username, password } = this.connection
    if (username !== undefined && username.length > 0) headers.Authorization = `Basic ${Buffer.from(`${username}:${password ?? ''}`).toString('base64')}`
    const request: HttpRequestOptions = { method, headers }
    if (body !== undefined) request.body = JSON.stringify(body)
    if (this.connection.tls !== undefined) request.tls = this.connection.tls
    let response
    try {
      response = await this.http.request(`${this.connection.url.replace(/\/+$/, '')}/${this.index}${suffix}`, request)
    } catch (error) {
      if (error instanceof ReadOnlyStoreError) throw error
      throw new Error(`Could not reach ${this.connection.url}: ${describeTlsError(error)}`, { cause: error })
    }
    const text = await response.text().catch(() => '')
    let json: Record<string, unknown> = {}
    try {
      json = text.length > 0 ? (JSON.parse(text) as Record<string, unknown>) : {}
    } catch {
      // A proxy's page: the status says enough.
    }
    return { status: response.status, json }
  }

  private fail(doing: string, status: number, json: Record<string, unknown>): never {
    const reason = (json['error'] as { reason?: string } | undefined)?.reason ?? JSON.stringify(json).slice(0, 300)
    const hint = status === 401 ? ' - the sign-in was refused' : status === 403 ? ' - this account may not use that index; ask whoever runs the cluster' : ''
    throw new Error(`OpenSearch refused ${doing} (${String(status)}${hint}): ${reason}`)
  }

  private async ensureIndex(): Promise<void> {
    if (this.ensured) return
    const { status, json } = await this.send('PUT', '', MAPPING)
    const type = (json['error'] as { type?: string } | undefined)?.type
    if (status >= 300 && type !== 'resource_already_exists_exception') this.fail('creating the shared setups index', status, json)
    this.ensured = true
  }

  async list(): Promise<SharedSetup[]> {
    const { status, json } = await this.send('POST', '/_search', { size: 200, sort: [{ savedAt: 'desc' }], query: { match_all: {} } })
    if (status === 404) return []
    if (status >= 300) this.fail('listing the shared setups', status, json)
    const hits = ((json['hits'] as { hits?: unknown[] } | undefined)?.hits ?? []) as { _source?: Record<string, unknown> }[]
    return hits
      .map((hit) => hit._source ?? {})
      .filter((source) => typeof source['name'] === 'string')
      .map((source) => ({
        name: String(source['name']),
        savedBy: String(source['savedBy'] ?? ''),
        savedAt: Number(source['savedAt'] ?? 0),
        config: ((source['payload'] as { config?: Partial<AgenticConfig> } | undefined)?.config ?? {}) as Partial<AgenticConfig>,
      }))
  }

  /** Saves under the name; a setup of that name is replaced. Returns who had it before, if anybody. */
  async save(name: string, config: Partial<AgenticConfig>, by: string): Promise<{ replaced?: string }> {
    const problem = setupNameProblem(name)
    if (problem !== undefined) throw new Error(problem)
    await this.ensureIndex()
    const id = docId(name)
    const before = await this.send('GET', `/_doc/${encodeURIComponent(id)}`)
    const { status, json } = await this.send('PUT', `/_doc/${encodeURIComponent(id)}?refresh=true`, { name: name.trim(), savedBy: by, savedAt: Date.now(), payload: { config } })
    if (status >= 300) this.fail(`saving "${name.trim()}"`, status, json)
    const previous = (before.json['_source'] as { savedBy?: string } | undefined)?.savedBy
    return before.json['found'] === true ? { replaced: previous ?? 'someone' } : {}
  }

  async remove(name: string): Promise<void> {
    const { status, json } = await this.send('DELETE', `/_doc/${encodeURIComponent(docId(name))}?refresh=true`)
    if (status >= 300 && status !== 404) this.fail(`deleting "${name.trim()}"`, status, json)
  }
}
