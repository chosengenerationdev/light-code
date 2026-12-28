import { ReadOnlyStoreError } from '../rag/readOnlyStore.js'
import { alertSignature, stableWords } from './alertIdentity.js'
import { createHash, randomBytes } from 'node:crypto'

import type { HttpClient, HttpRequestOptions } from '../platform/http.js'
import { describeTlsError } from '../providers/auth/apigeeMtls.js'
import type { OpenSearchConnection } from '../rag/opensearch/client.js'
import { isSafeIndexName } from '../rag/opensearch/client.js'

/**
 * A team's monitoring history in one shared OpenSearch index - Fire Code's team monitors (asked for:
 * "if opensearch is configured ... keep it as mandatory for team level monitoring", and "as team will be
 * using same opensearch index, please handle the race condition properly").
 *
 * ## Many writers, no lost or doubled work
 *
 * - **Nothing is ever updated in place.** A check is a new document under an id nobody else can make
 *   (monitor, who, when, random), written with `_create`. Two people's checks cannot overwrite each other.
 * - **One run per monitor per interval, without a lock.** Before a team check, a Fire Code creates
 *   `claim:<monitor>:<slot>` (slot = the interval number) with `_create`. OpenSearch accepts exactly one;
 *   everybody else gets 409 and reads the winner's check instead. A winner that crashes holds nothing:
 *   the next slot is claimed afresh, and the tile goes purple only if nobody manages it.
 * - **The index is created by whoever is first**, with a fixed mapping; the others' attempts end in
 *   "already exists", which is success. **`dynamic: false`**: rows are kept as an unindexed object, so one
 *   person's number field can never clash with another's text field and break everybody's writes.
 * - **Cleanup deletes only the caller's own documents** (`by`), with `conflicts=proceed`: two of one
 *   person's machines pruning at once do not fail each other, and one person's retention cannot empty the
 *   team's history.
 *
 * A writer, so not `OpenSearchClient`, which is read-only by construction and stays so (§19): this class
 * can create, search and delete-by-query in **this one index** and nothing else.
 */

export interface StoredAlert {
  id: string
  level: string
  key: string
  column?: string | undefined
  message: string
  /** The row it fired on - only alerted rows are kept (the user's choice). */
  row: Record<string, unknown>
}

/** One check - the same shape as Fire Code's `CheckRecord` (monitor.rs), with the monitor's name. */
export interface CheckDocument {
  monitor: string
  /** Who ran it - the attribution name, filled here. */
  by: string
  /** Epoch seconds. */
  at: number
  level: string
  headline: string
  error?: string | undefined
  rowCount: number
  durationMs: number
  /** Open alerts in the check. */
  alerts: number
  /** Every alert, with the row it fired on. */
  found: StoredAlert[]
}

const MAPPING = {
  mappings: {
    dynamic: false,
    properties: {
      kind: { type: 'keyword' },
      monitor: { type: 'keyword' },
      by: { type: 'keyword' },
      at: { type: 'long' },
      slot: { type: 'long' },
      level: { type: 'keyword' },
      alertIds: { type: 'keyword' },
      alertKeys: { type: 'keyword' },
      /** A shared grid's content hash (Fire Code 0.65.0). */
      hash: { type: 'keyword' },
      /** What somebody did with an alert of a feed (Fire Code 0.156.0): searchable by every field the alert search filters on. */
      action: { type: 'keyword' },
      actor: { type: 'keyword' },
      actorName: { type: 'text', fields: { raw: { type: 'keyword' } } },
      comment: { type: 'text' },
      doc: { type: 'keyword' },
      alertTitle: { type: 'text' },
      alertSource: { type: 'keyword' },
      alertSeverity: { type: 'keyword' },
      alertAt: { type: 'long' },
      agent: { type: 'boolean' },
      /** Which alert it was, by `alertIdentity.ts` (Fire Code 0.158.0): what people did before with the same alert. */
      alertSignature: { type: 'keyword' },
      payload: { type: 'object', enabled: false },
    },
  },
}

/** A dashboard group shared with the team: its members are monitor names (`m:<name>`) and alert feeds (`f:<name>`). */
export interface SharedGroup {
  id: string
  name: string
  color?: string | undefined
  members: string[]
  by?: string | undefined
  at?: number | undefined
  /** The group it sits in (Fire Code's nested groups); kept as given. */
  parent?: string | null | undefined
}

/** One saved version of a monitor skill, as Fire Code saw it arrive (`monitor.rs` `Revision`). */
export interface MonitorRevision {
  /** When it was saved: the skill's `updated` label, else when it was first seen. Epoch seconds. */
  at: number
  /** Who saved it: `updated_by`, else the author, else unknown. */
  by?: string | undefined
  author?: string | undefined
  version?: number | undefined
  /** The monitor block's hash - its approval key. */
  hash: string
  /** What changed, in words: created, schedule, the monitor, the text around it. */
  change: string
  block?: string | undefined
}

/**
 * What somebody did with an alert of a feed (asked for: "track snoozing or dismissing of alert in opensearch as well, so
 * that team can know it was looked by someone else ... record who did that action (better user name with his user id in
 * parenthesis), also action time and also related comment"). One document per action, created once, never changed.
 */
export interface AlertActionRecord {
  feed: string
  /** The alert's document id in the feed's index, and Fire Code's key for it. */
  doc: string
  key: string
  action: AlertActionKind
  /** Epoch seconds. */
  at: number
  /** Who: "Name (user id)" as shown, and the user id alone. */
  by: string
  byId: string
  comment?: string | undefined
  /** Decided by the feed's monitoring agent on that person's computer. */
  agent?: boolean | undefined
  /** A snooze or acknowledgement with an end (epoch seconds). */
  until?: number | undefined
  title?: string | undefined
  source?: string | undefined
  severity?: string | undefined
  /** The alert's own time, epoch ms. */
  alertAt?: number | undefined
  /** The feed's same-alert key, when it maps one. */
  sameKey?: string | undefined
}

export type AlertActionKind = 'acknowledge' | 'unacknowledge' | 'snooze' | 'unsnooze' | 'dismiss' | 'restore'

export const ALERT_ACTIONS: readonly AlertActionKind[] = ['acknowledge', 'unacknowledge', 'snooze', 'unsnooze', 'dismiss', 'restore']

/** What the alert search filters on in what people did. */
export interface AlertActionFilters {
  actions?: string[] | undefined
  /** Part of a name or user id. */
  who?: string | undefined
  /** Words in the comment. */
  comment?: string | undefined
  /** Only actions the monitoring agent took (true) or people took (false). */
  agent?: boolean | undefined
  /** Action time, epoch seconds, inclusive. */
  from?: number | undefined
  until?: number | undefined
  size?: number | undefined
}

export class MonitorHistoryError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message)
    this.name = 'MonitorHistoryError'
  }
}

/** A document id from parts that may hold anything: readable where it can be, never a path. */
function docId(...parts: (string | number)[]): string {
  return parts
    .map((p) => String(p))
    .map((p) => (/^[A-Za-z0-9._-]{1,80}$/.test(p) ? p : createHash('sha256').update(p).digest('hex').slice(0, 16)))
    .join(':')
}

export class MonitorHistoryStore {
  private ensured = false

  constructor(
    private readonly http: HttpClient,
    private readonly connection: OpenSearchConnection,
    readonly index: string,
    /** This person, as the team sees them: whose documents cleanup may remove. */
    readonly by: string,
  ) {
    if (!isSafeIndexName(index)) throw new MonitorHistoryError(`"${index}" is not a usable index name (lowercase letters, digits, - and _).`)
  }

  private async send(method: string, path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    const { username, password } = this.connection
    if (username !== undefined && username.length > 0) {
      headers.Authorization = `Basic ${Buffer.from(`${username}:${password ?? ''}`).toString('base64')}`
    }
    const url = `${this.connection.url.replace(/\/+$/, '')}/${encodeURIComponent(this.index)}${path}`
    const request: HttpRequestOptions = { method, headers }
    if (body !== undefined) request.body = JSON.stringify(body)
    if (this.connection.tls !== undefined) request.tls = this.connection.tls
    let response
    try {
      response = await this.http.request(url, request)
    } catch (error) {
      if (error instanceof ReadOnlyStoreError) throw error
      throw new MonitorHistoryError(`Could not reach ${this.connection.url}: ${describeTlsError(error)}`)
    }
    const text = await response.text().catch(() => '')
    let json: Record<string, unknown> = {}
    try {
      json = text.length > 0 ? (JSON.parse(text) as Record<string, unknown>) : {}
    } catch {
      // A proxy's HTML page; the status says enough.
    }
    return { status: response.status, json }
  }

  private fail(doing: string, status: number, json: Record<string, unknown>): never {
    const reason = (json['error'] as { reason?: string } | undefined)?.reason ?? JSON.stringify(json).slice(0, 300)
    const hint = status === 401 ? ' - the sign-in was refused' : status === 403 ? ' - this account may not write to that index; ask whoever runs the cluster' : ''
    throw new MonitorHistoryError(`OpenSearch refused ${doing} (${String(status)}${hint}): ${reason}`, status)
  }

  /** Creates the index with its mapping, once; "already exists" - another member won - is success. */
  async ensureIndex(): Promise<void> {
    if (this.ensured) return
    const { status, json } = await this.send('PUT', '', MAPPING)
    const type = (json['error'] as { type?: string } | undefined)?.type
    if (status >= 300 && type !== 'resource_already_exists_exception') this.fail('creating the monitoring index', status, json)
    if (type === 'resource_already_exists_exception') {
      // An index made by an earlier Fire Code lacks the fields added since: adding a field is allowed, and the same
      // again is a no-op, so every member may do it. Until it is there, shared grids cannot be found by hash.
      const { hash, action, actor, actorName, comment, doc, alertTitle, alertSource, alertSeverity, alertAt, agent, alertSignature } = MAPPING.mappings.properties
      const added = await this.send('PUT', '/_mapping', { properties: { hash, action, actor, actorName, comment, doc, alertTitle, alertSource, alertSeverity, alertAt, agent, alertSignature } })
      if (added.status >= 300) this.fail('updating the monitoring index', added.status, added.json)
    }
    this.ensured = true
  }

  /** True when this Fire Code may run `monitor` for interval `slot`; false when a team member already is. */
  /**
   * A check's whole grid, shared once per distinct grid and day (asked: every member must see the same rows, not
   * only the alerted ones). Named by the grid's content hash, so unchanged data adds nothing; created once - a
   * second writer the same day gets "already there", which is success.
   */
  async writeGrid(monitor: string, hash: string, evaluation: unknown): Promise<void> {
    await this.ensureIndex()
    const day = Math.floor(Date.now() / 86_400_000)
    const { status, json } = await this.send('PUT', `/_create/${encodeURIComponent(docId('grid', monitor, hash, day))}`, {
      kind: 'grid',
      monitor,
      by: this.by,
      at: Math.floor(Date.now() / 1000),
      hash,
      payload: { evaluation },
    })
    if (status === 409) return
    if (status >= 300) this.fail(`sharing the grid of ${monitor}`, status, json)
  }

  /** A shared grid by its hash: the newest copy, or undefined when no member shared it (or it was cleaned up). */
  async grid(monitor: string, hash: string): Promise<unknown> {
    const json = await this.search({
      size: 1,
      sort: [{ at: 'desc' }],
      _source: ['payload'],
      query: { bool: { filter: [{ term: { kind: 'grid' } }, { term: { monitor } }, { term: { hash } }] } },
    })
    const hits = ((json['hits'] as { hits?: unknown[] } | undefined)?.hits ?? []) as { _source: { payload: { evaluation: unknown } } }[]
    return hits[0]?._source.payload.evaluation
  }

  /**
   * `attempt` 2 is the one takeover of a window whose winner's check never arrived: a claim of its own, so of the
   * members taking it over, one does.
   */
  async claim(monitor: string, slot: number, attempt = 1): Promise<boolean> {
    await this.ensureIndex()
    const id = attempt > 1 ? docId('claim', monitor, `${slot}-r${attempt}`) : docId('claim', monitor, slot)
    const { status, json } = await this.send('PUT', `/_create/${encodeURIComponent(id)}`, {
      kind: 'claim',
      monitor,
      slot,
      ...(attempt > 1 ? { attempt } : {}),
      by: this.by,
      at: Math.floor(Date.now() / 1000),
    })
    if (status === 409) return false
    if (status >= 300) this.fail(`claiming ${monitor}`, status, json)
    return true
  }

  async write(check: Omit<CheckDocument, 'by'>): Promise<void> {
    await this.ensureIndex()
    const record: CheckDocument = { ...check, by: this.by }
    const id = docId('check', record.monitor, record.by, record.at, randomBytes(4).toString('hex'))
    const { status, json } = await this.send('PUT', `/_create/${encodeURIComponent(id)}`, {
      kind: 'check',
      monitor: record.monitor,
      by: record.by,
      at: record.at,
      level: record.level,
      alertIds: (record.found ?? []).map((a) => a.id),
      alertKeys: [...new Set((record.found ?? []).map((a) => a.key))],
      payload: record,
    })
    if (status >= 300) this.fail(`recording a check of ${record.monitor}`, status, json)
  }

  private async search(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    await this.ensureIndex()
    const { status, json } = await this.send('POST', '/_search', body)
    if (status >= 300) this.fail('reading monitoring history', status, json)
    return json
  }

  /** The newest check of each monitor, by anyone. */
  async latest(monitors: readonly string[]): Promise<Record<string, CheckDocument>> {
    if (monitors.length === 0) return {}
    const json = await this.search({
      size: 0,
      query: { bool: { filter: [{ term: { kind: 'check' } }, { terms: { monitor: monitors } }] } },
      aggs: { m: { terms: { field: 'monitor', size: monitors.length }, aggs: { top: { top_hits: { size: 1, sort: [{ at: 'desc' }], _source: ['payload'] } } } } },
    })
    const out: Record<string, CheckDocument> = {}
    const buckets = ((json['aggregations'] as { m?: { buckets?: unknown[] } } | undefined)?.m?.buckets ?? []) as { key: string; top: { hits: { hits: { _source: { payload: CheckDocument } }[] } } }[]
    for (const bucket of buckets) {
      const hit = bucket.top.hits.hits[0]?._source.payload
      if (hit !== undefined) out[bucket.key] = hit
    }
    return out
  }

  /** A monitor's checks since `since` (epoch seconds), newest first, by anyone. */
  /** Checks from `since`, newest first; with `until`, only before then (one day's, from the History view). */
  async history(monitor: string, since: number, limit = 500, until?: number): Promise<CheckDocument[]> {
    const json = await this.search({
      size: Math.min(Math.max(limit, 1), 2000),
      sort: [{ at: 'desc' }],
      _source: ['payload'],
      query: { bool: { filter: [{ term: { kind: 'check' } }, { term: { monitor } }, { range: { at: { gte: since, ...(until !== undefined ? { lt: until } : {}) } } }] } },
    })
    const hits = ((json['hits'] as { hits?: unknown[] } | undefined)?.hits ?? []) as { _source: { payload: CheckDocument } }[]
    return hits.map((h) => h._source.payload)
  }

  /** Removes one check of this person's - the History view's "Delete this check". A colleague's stays theirs. */
  async deleteCheck(monitor: string, at: number): Promise<number> {
    await this.ensureIndex()
    const filter = [{ term: { kind: 'check' } }, { term: { monitor } }, { term: { at } }, { term: { by: this.by } }]
    const { status, json } = await this.send('POST', '/_delete_by_query?conflicts=proceed', { query: { bool: { filter } } })
    if (status >= 300) this.fail('deleting a check', status, json)
    return Number(json['deleted'] ?? 0)
  }

  /**
   * One change to a monitor - who saved which version, when, with its block - created once per version and block:
   * every member who sees it arrive offers it, and the first one stands. The audit the grid window's Changes shows.
   */
  async writeRevision(monitor: string, revision: MonitorRevision): Promise<void> {
    await this.ensureIndex()
    const id = docId('rev', monitor, revision.version ?? 0, revision.hash.slice(0, 16))
    const { status, json } = await this.send('PUT', `/_create/${encodeURIComponent(id)}`, {
      kind: 'revision',
      monitor,
      // `by` is who offered it, so prune and delete stay to each person's own; the saver is in the payload.
      by: this.by,
      at: revision.at,
      hash: revision.hash,
      payload: { revision },
    })
    if (status === 409) return
    if (status >= 300) this.fail(`recording a change to ${monitor}`, status, json)
  }

  /**
   * A dashboard group shared with the team (Fire Code: monitors and alert feeds bundled under a name). One document per
   * group, replaced when anyone saves it - the last save wins and says who made it, which for a list of names is the
   * honest rule; nothing else in this index is ever replaced.
   */
  async saveGroup(group: SharedGroup): Promise<SharedGroup> {
    await this.ensureIndex()
    const saved: SharedGroup = { ...group, by: this.by, at: Math.floor(Date.now() / 1000) }
    const { status, json } = await this.send('PUT', `/_doc/${encodeURIComponent(docId('group', group.id))}?refresh=true`, {
      kind: 'group',
      monitor: group.id,
      by: this.by,
      at: saved.at,
      payload: { group: saved },
    })
    if (status >= 300) this.fail(`sharing the group ${group.name}`, status, json)
    return saved
  }

  /** Every group shared with the team. */
  async groups(): Promise<SharedGroup[]> {
    await this.ensureIndex()
    const json = await this.search({ size: 500, _source: ['payload'], query: { term: { kind: 'group' } } })
    const hits = ((json['hits'] as { hits?: unknown[] } | undefined)?.hits ?? []) as { _source: { payload?: { group?: SharedGroup } } }[]
    return hits.map((h) => h._source.payload?.group).filter((g): g is SharedGroup => g !== undefined && typeof g.id === 'string')
  }

  /** Stops sharing a group - for the whole team, as removing it from the team's arrangement means. */
  async removeGroup(id: string): Promise<void> {
    const { status, json } = await this.send('DELETE', `/_doc/${encodeURIComponent(docId('group', id))}?refresh=true`)
    if (status >= 300 && status !== 404) this.fail('removing a shared group', status, json)
  }

  /**
   * An alert feed's settings shared with the team (asked for: "share this settings with team ... on selection basis"):
   * what it reads and how - index, field mapping, severities, skills, history settings - never the connection, which is
   * each person's own; whoever adds it chooses theirs. Replaced on save; the last save says who.
   */
  async saveFeed(feed: Record<string, unknown> & { name: string }): Promise<Record<string, unknown>> {
    await this.ensureIndex()
    const saved = { ...feed, by: this.by, at: Math.floor(Date.now() / 1000) }
    const { status, json } = await this.send('PUT', `/_doc/${encodeURIComponent(docId('feed', feed.name))}?refresh=true`, {
      kind: 'feed',
      monitor: feed.name,
      by: this.by,
      at: saved.at,
      payload: { feed: saved },
    })
    if (status >= 300) this.fail(`sharing the alert feed ${feed.name}`, status, json)
    return saved
  }

  /** Every alert feed shared with the team. */
  async feeds(): Promise<Record<string, unknown>[]> {
    await this.ensureIndex()
    const json = await this.search({ size: 500, _source: ['payload'], query: { term: { kind: 'feed' } } })
    const hits = ((json['hits'] as { hits?: unknown[] } | undefined)?.hits ?? []) as { _source: { payload?: { feed?: Record<string, unknown> } } }[]
    return hits.map((h) => h._source.payload?.feed).filter((f): f is Record<string, unknown> => f !== undefined && typeof f['name'] === 'string')
  }

  /** Stops sharing a feed with the team. Colleagues who added it keep their copy. */
  async removeFeed(name: string): Promise<void> {
    const { status, json } = await this.send('DELETE', `/_doc/${encodeURIComponent(docId('feed', name))}?refresh=true`)
    if (status >= 300 && status !== 404) this.fail('taking back a shared alert feed', status, json)
  }

  /** Actions on alerts, recorded together: each created once under an id of its own (two people never collide). */
  async recordAlertActions(actions: AlertActionRecord[]): Promise<number> {
    if (actions.length === 0) return 0
    await this.ensureIndex()
    let written = 0
    for (const action of actions.slice(0, 500)) {
      if (!ALERT_ACTIONS.includes(action.action)) continue
      const record: AlertActionRecord = { ...action, comment: action.comment?.slice(0, 2000) }
      const id = docId('action', action.feed, action.key, action.at, randomBytes(4).toString('hex'))
      const { status, json } = await this.send('PUT', `/_create/${encodeURIComponent(id)}`, {
        kind: 'action',
        monitor: action.feed,
        by: this.by,
        at: action.at,
        action: action.action,
        actor: action.byId.toLowerCase(),
        actorName: action.by,
        ...(record.comment !== undefined && record.comment.length > 0 ? { comment: record.comment } : {}),
        doc: action.doc,
        alertKeys: [action.key],
        ...(action.title !== undefined ? { alertTitle: action.title } : {}),
        ...(action.source !== undefined ? { alertSource: action.source } : {}),
        ...(action.severity !== undefined ? { alertSeverity: action.severity } : {}),
        ...(action.alertAt !== undefined ? { alertAt: action.alertAt } : {}),
        ...(action.title !== undefined ? { alertSignature: alertSignature({ sameKey: action.sameKey, title: action.title, source: action.source ?? '' }) } : {}),
        agent: action.agent === true,
        payload: { action: record },
      })
      if (status >= 300 && status !== 409) this.fail(`recording what was done with an alert of ${action.feed}`, status, json)
      written += 1
    }
    return written
  }

  /** A feed's actions at or after `since` (epoch seconds), oldest first - what colleagues did, read on every round. */
  async alertActions(feed: string, since: number, limit = 1000): Promise<AlertActionRecord[]> {
    await this.ensureIndex()
    const json = await this.search({
      size: Math.min(Math.max(limit, 1), 2000),
      sort: [{ at: 'asc' }],
      _source: ['payload'],
      query: { bool: { filter: [{ term: { kind: 'action' } }, { term: { monitor: feed } }, { range: { at: { gte: Math.floor(since) } } }] } },
    })
    return actionHits(json)
  }

  /**
   * What people (and agents) did before with the same alert (`alertIdentity.ts`), newest first: by its signature, and -
   * for actions recorded before signatures were - by source and title words, kept when their normalised title matches.
   */
  async precedentActions(feed: string, alert: { title: string; source: string; sameKey?: string | undefined }, limit = 200): Promise<AlertActionRecord[]> {
    await this.ensureIndex()
    const signature = alertSignature(alert)
    const words = stableWords(alert.title).join(' ')
    const older: unknown[] = words.length > 0 ? [{ bool: { must_not: [{ exists: { field: 'alertSignature' } }], filter: [{ match: { alertTitle: { query: words, operator: 'and' } } }, ...(alert.source.trim().length > 0 ? [{ term: { alertSource: alert.source.trim() } }] : [])] } }] : []
    const json = await this.search({
      size: Math.min(Math.max(limit, 1), 500),
      sort: [{ at: 'desc' }],
      _source: ['payload'],
      query: { bool: { filter: [{ term: { kind: 'action' } }, { term: { monitor: feed } }], should: [{ term: { alertSignature: signature } }, ...older], minimum_should_match: 1 } },
    })
    return actionHits(json).filter((a) => alertSignature({ sameKey: a.sameKey, title: a.title ?? '', source: a.source ?? '' }) === signature)
  }

  /** Actions matching the alert search's filters on what people did, newest first. */
  async searchAlertActions(feed: string, filters: AlertActionFilters): Promise<AlertActionRecord[]> {
    await this.ensureIndex()
    const filter: unknown[] = [{ term: { kind: 'action' } }, { term: { monitor: feed } }]
    const actions = (filters.actions ?? []).filter((a) => ALERT_ACTIONS.includes(a as AlertActionKind))
    if (actions.length > 0) filter.push({ terms: { action: actions } })
    if (typeof filters.agent === 'boolean') filter.push({ term: { agent: filters.agent } })
    const range: Record<string, number> = {}
    if (typeof filters.from === 'number') range['gte'] = Math.floor(filters.from)
    if (typeof filters.until === 'number') range['lte'] = Math.floor(filters.until)
    if (Object.keys(range).length > 0) filter.push({ range: { at: range } })
    const must: unknown[] = []
    const who = filters.who?.trim() ?? ''
    if (who.length > 0) {
      must.push({
        bool: {
          should: [{ wildcard: { actor: { value: `*${who.toLowerCase().replace(/[*?\\]/g, '')}*` } } }, { match: { actorName: { query: who, operator: 'and' } } }],
          minimum_should_match: 1,
        },
      })
    }
    const comment = filters.comment?.trim() ?? ''
    if (comment.length > 0) must.push({ match: { comment: { query: comment, operator: 'and' } } })
    const json = await this.search({
      size: Math.min(Math.max(filters.size ?? 500, 1), 2000),
      sort: [{ at: 'desc' }],
      _source: ['payload'],
      query: { bool: { filter, must } },
    })
    return actionHits(json)
  }

  /** A monitor's changes, newest first, by anyone. */
  async revisions(monitor: string, limit = 200): Promise<MonitorRevision[]> {
    const json = await this.search({
      size: Math.min(Math.max(limit, 1), 1000),
      sort: [{ at: 'desc' }],
      _source: ['payload'],
      query: { bool: { filter: [{ term: { kind: 'revision' } }, { term: { monitor } }] } },
    })
    const hits = ((json['hits'] as { hits?: unknown[] } | undefined)?.hits ?? []) as { _source: { payload: { revision: MonitorRevision } } }[]
    return hits.map((h) => h._source.payload.revision)
  }

  /**
   * Removes this person's checks and claims older than `before` - only theirs. How many went. A monitor's change
   * record is its audit, not its history, so it stays - unless `revisions` (the monitor itself is being deleted).
   */
  async prune(before: number, monitor?: string, revisions = false): Promise<number> {
    await this.ensureIndex()
    const filter: unknown[] = [{ term: { by: this.by } }, { range: { at: { lt: before } } }]
    if (monitor !== undefined) filter.push({ term: { monitor } })
    // A shared group is the team's arrangement, not history: never pruned; nor what people did with alerts - the team's record of who looked.
    const query = { bool: { filter, must_not: [{ term: { kind: 'group' } }, { term: { kind: 'feed' } }, { term: { kind: 'action' } }, ...(revisions ? [] : [{ term: { kind: 'revision' } }])] } }
    const { status, json } = await this.send('POST', '/_delete_by_query?conflicts=proceed', { query })
    if (status >= 300) this.fail('cleaning up monitoring history', status, json)
    return Number(json['deleted'] ?? 0)
  }
}

function actionHits(json: Record<string, unknown>): AlertActionRecord[] {
  const hits = ((json['hits'] as { hits?: unknown[] } | undefined)?.hits ?? []) as { _source: { payload?: { action?: AlertActionRecord } } }[]
  return hits.map((h) => h._source.payload?.action).filter((a): a is AlertActionRecord => a !== undefined && typeof a.key === 'string')
}
