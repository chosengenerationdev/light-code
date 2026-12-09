import { z } from 'zod'

import type { HttpClient } from '../platform/http.js'
import type { Tool, ToolPreview, ToolResult } from '../tools/types.js'
import { AtlassianError, AtlassianRest, type AtlassianConnection } from './rest.js'
import { multipartBody } from './uploads.js'

/**
 * Bitbucket Data Center / Server: pull requests and files, with a personal access token.
 *
 * ## Five tools
 *
 * `bitbucket_pull_requests` lists, `bitbucket_read_pull_request` reads one (description, reviewers,
 * comments and the diff), `bitbucket_read_file` reads a file at any branch or commit — code the
 * workspace may not have checked out — `bitbucket_write_pull_request` opens a pull request or
 * comments on one, and `bitbucket_merge_pull_request` merges one **a reviewer has already approved**,
 * optionally tagging the merge.
 *
 * ## What is deliberately absent
 *
 * No approve, no decline, no branch delete. Approving and declining are a reviewer's decisions about
 * somebody's work, taken under the user's name; an assistant that could approve would turn the review
 * it was asked to help with into a formality. Commenting is the assistant's contribution to a review.
 *
 * Merging was absent too until the user asked for it (0.147.0), and it is allowed on exactly the
 * terms that keep that reasoning true: the review has to have happened. The merge tool refuses unless
 * a reviewer has approved, nobody has marked it "needs work", and Bitbucket's own merge checks pass -
 * so it carries out a decision people already made rather than making one. Checked again at the
 * moment of merging, not only in the preview, and the merge is sent with the version that was
 * checked, so a pull request changed in between is refused by Bitbucket.
 *
 * Writing is `edit` and in `ALWAYS_ASK_TOOLS`, and the preview is the literal comment or the literal
 * pull request with both branches (invariant 8).
 */

// -------------------------------------------------------------------------------------------------
// Client

export interface BitbucketRepo {
  project: string
  repo: string
}

export interface PullRequestSummary {
  id: number
  title: string
  state: string
  author: string
  from: string
  to: string
  updated: string | undefined
  url: string
}

export interface PullRequest extends PullRequestSummary {
  description: string
  reviewers: { name: string; status: string }[]
  /** Bitbucket's optimistic-locking version; a merge sent with a stale one is refused. */
  version: number
  /** The target branch's full ref, e.g. refs/heads/master. */
  toRef: string
}

/** Whether Bitbucket would merge it now, and every merge check that says no. */
export interface MergeStatus {
  canMerge: boolean
  conflicted: boolean
  vetoes: string[]
}

interface RawPullRequest {
  id?: number
  title?: string
  description?: string
  state?: string
  updatedDate?: number
  author?: { user?: { displayName?: string } }
  fromRef?: { displayId?: string }
  toRef?: { displayId?: string; id?: string }
  reviewers?: { user?: { displayName?: string }; status?: string; approved?: boolean }[]
  version?: number
  properties?: { mergeCommit?: { id?: string } }
  links?: { self?: { href?: string }[] }
}

/** Project keys and repository slugs, checked so a model-supplied value cannot reshape a path. */
export function isSafeSegment(value: string): boolean {
  return /^~?[A-Za-z0-9_.-]+$/.test(value) && value !== '.' && value !== '..'
}

/** Git's ref-name rules, as far as a model-supplied tag name could break them or reshape a path. */
export function isSafeTagName(name: string): boolean {
  return (
    /^[A-Za-z0-9._/-]+$/.test(name) &&
    !name.startsWith('-') &&
    !name.startsWith('/') &&
    !name.endsWith('/') &&
    !name.endsWith('.') &&
    !name.endsWith('.lock') &&
    !name.includes('..') &&
    !name.includes('//') &&
    !name.split('/').some((part) => part.startsWith('.'))
  )
}

/** A file path, each segment encoded; `..` refused so it cannot climb out of the repository. */
export function encodeRepoPath(path: string): string {
  const segments = path.replace(/\\/g, '/').split('/').filter((segment) => segment.length > 0)
  if (segments.length === 0 || segments.some((segment) => segment === '..' || segment === '.')) {
    throw new AtlassianError(`"${path}" is not a file path inside the repository.`)
  }
  return segments.map(encodeURIComponent).join('/')
}

/** Lines asked for per `browse` page; servers cap a page at their own limit and say where to resume. */
const FILE_PAGE_LINES = 5000
/** Enough for any source file worth reading whole, and a bound on a generated one. */
const MAX_FILE_PAGES = 20

interface RawBrowsePage {
  lines?: { text?: string }[]
  isLastPage?: boolean
  nextPageStart?: number
  binary?: boolean
  children?: { values?: { path?: { toString?: string; name?: string }; type?: string }[] }
}

export class BitbucketClient {
  private readonly rest: AtlassianRest

  constructor(http: HttpClient, connection: AtlassianConnection) {
    this.rest = new AtlassianRest(http, 'bitbucket', connection)
  }

  async currentUser(signal?: AbortSignal): Promise<string> {
    /*
     * The one endpoint every version has that names the token's owner, as plain text. It is a servlet, not REST, and
     * a project's or repository's HTTP access token - or any token behind single sign-on - often reaches it as
     * nobody: an empty answer, or a refusal. REST names whoever signed in in its X-AUSERNAME header, so that is asked
     * next, on a call that needs a signed-in user to list anything private.
     */
    let name = ''
    try {
      name = (await this.rest.text('reading the current user', '/plugins/servlet/applinks/whoami', signal)).trim()
    } catch (error) {
      if (!(error instanceof AtlassianError) || error.status === undefined || error.status >= 500) throw error
    }
    if (name.length > 0 && !/^<|anonymous/i.test(name)) return name
    const response = await this.rest.send('checking the token', '/rest/api/1.0/projects?limit=1', { method: 'GET' }, signal)
    const header = Object.entries(response.headers).find(([key]) => key.toLowerCase() === 'x-ausername')?.[1]?.trim() ?? ''
    await response.text().catch(() => '')
    if (header.length > 0) return header
    throw new AtlassianError(
      `Bitbucket answered, but as nobody: the token was not accepted as a sign-in. Check it is a personal access token or an HTTP access token for this project or repository, that it has not expired, and that it was pasted whole - or tick "Use git's sign-in" to use what git push uses.`,
    )
  }

  async pullRequests(repo: BitbucketRepo, state: 'OPEN' | 'MERGED' | 'DECLINED' | 'ALL', limit: number, signal?: AbortSignal): Promise<PullRequestSummary[]> {
    const result = await this.rest.json<{ values?: RawPullRequest[] }>(
      `listing pull requests in ${repo.project}/${repo.repo}`,
      `${this.repoPath(repo)}/pull-requests?state=${state}&limit=${String(limit)}&order=NEWEST`,
      { method: 'GET' },
      signal,
    )
    return (result.values ?? []).map((raw) => this.summary(raw))
  }

  async pullRequest(repo: BitbucketRepo, id: number, signal?: AbortSignal): Promise<PullRequest> {
    const raw = await this.rest.json<RawPullRequest>(`reading pull request #${String(id)}`, `${this.repoPath(repo)}/pull-requests/${String(id)}`, { method: 'GET' }, signal)
    return {
      ...this.summary(raw),
      description: raw.description ?? '',
      reviewers: (raw.reviewers ?? []).map((reviewer) => ({
        name: reviewer.user?.displayName ?? 'someone',
        status: reviewer.status ?? (reviewer.approved === true ? 'APPROVED' : 'UNAPPROVED'),
      })),
      version: raw.version ?? 0,
      toRef: raw.toRef?.id ?? (raw.toRef?.displayId !== undefined ? `refs/heads/${raw.toRef.displayId}` : ''),
    }
  }

  async mergeStatus(repo: BitbucketRepo, id: number, signal?: AbortSignal): Promise<MergeStatus> {
    const raw = await this.rest.json<{ canMerge?: boolean; conflicted?: boolean; vetoes?: { summaryMessage?: string; detailedMessage?: string }[] }>(
      `checking whether #${String(id)} can be merged`,
      `${this.repoPath(repo)}/pull-requests/${String(id)}/merge`,
      { method: 'GET' },
      signal,
    )
    return {
      canMerge: raw.canMerge === true,
      conflicted: raw.conflicted === true,
      vetoes: (raw.vetoes ?? []).map((veto) =>
        [veto.summaryMessage, veto.detailedMessage].filter((part): part is string => part !== undefined && part.length > 0).join(': '),
      ),
    }
  }

  /** Merges at `version`, so a pull request that changed since it was checked is refused (409). */
  async merge(repo: BitbucketRepo, id: number, version: number, message: string | undefined, signal?: AbortSignal): Promise<{ mergeCommit: string | undefined }> {
    const raw = await this.rest.json<RawPullRequest>(
      `merging #${String(id)}`,
      `${this.repoPath(repo)}/pull-requests/${String(id)}/merge?version=${String(version)}`,
      { method: 'POST', body: JSON.stringify(message !== undefined && message.trim().length > 0 ? { message } : {}) },
      signal,
    )
    return { mergeCommit: raw.properties?.mergeCommit?.id }
  }

  /**
   * A tag at `startPoint` (a commit id or a ref). The core REST API has this resource only in later
   * versions; older servers keep it under `/rest/git/1.0`, so a 404 or 405 tries there.
   */
  async createTag(repo: BitbucketRepo, name: string, startPoint: string, message: string | undefined, signal?: AbortSignal): Promise<void> {
    if (!isSafeTagName(name)) throw new AtlassianError(`"${name}" is not a valid tag name.`)
    const annotated = message !== undefined && message.trim().length > 0
    const body = { name, startPoint, ...(annotated ? { message } : {}) }
    try {
      await this.rest.json(`creating tag ${name}`, `${this.repoPath(repo)}/tags`, { method: 'POST', body: JSON.stringify(body) }, signal)
    } catch (error) {
      if (!(error instanceof AtlassianError) || (error.status !== 404 && error.status !== 405)) throw error
      await this.rest.json(
        `creating tag ${name}`,
        `${this.repoPath(repo).replace('/rest/api/1.0/', '/rest/git/1.0/')}/tags`,
        { method: 'POST', body: JSON.stringify({ ...body, type: annotated ? 'ANNOTATED' : 'LIGHTWEIGHT', force: false }) },
        signal,
      )
    }
  }

  async comments(repo: BitbucketRepo, id: number, signal?: AbortSignal): Promise<{ author: string; text: string; file: string | undefined }[]> {
    const result = await this.rest.json<{
      values?: { action?: string; comment?: { text?: string; author?: { displayName?: string } }; commentAnchor?: { path?: string; line?: number } }[]
    }>(`reading the comments on #${String(id)}`, `${this.repoPath(repo)}/pull-requests/${String(id)}/activities?limit=100`, { method: 'GET' }, signal)
    return (result.values ?? [])
      .filter((activity) => activity.action === 'COMMENTED' && activity.comment !== undefined)
      .map((activity) => ({
        author: activity.comment?.author?.displayName ?? 'someone',
        text: activity.comment?.text ?? '',
        file:
          activity.commentAnchor?.path !== undefined
            ? `${activity.commentAnchor.path}${activity.commentAnchor.line !== undefined ? `:${String(activity.commentAnchor.line)}` : ''}`
            : undefined,
      }))
      .reverse()
  }

  /** The unified diff, as text — the same thing `git diff` would print. */
  async diff(repo: BitbucketRepo, id: number, signal?: AbortSignal): Promise<string> {
    return this.rest.text(`reading the diff of #${String(id)}`, `${this.repoPath(repo)}/pull-requests/${String(id)}.diff?contextLines=3`, signal)
  }

  /**
   * A file's text, read through the REST `browse` resource a page of lines at a time.
   *
   * Not the `/raw` URL beside the repository page: that is a web URL, and on a site behind SAML
   * single sign-on the web login filter answers it with a redirect to the identity provider
   * whatever token is sent - while every `/rest/` call accepts the personal access token. The
   * redirect was followed, the login page came back, and the file "could not be read" although
   * pull requests on the same repository could. `browse` is REST, so it authenticates like those.
   */
  async file(repo: BitbucketRepo, path: string, ref: string | undefined, signal?: AbortSignal): Promise<string> {
    const target = encodeRepoPath(path)
    const lines: string[] = []
    let start = 0
    for (let page = 0; page < MAX_FILE_PAGES; page += 1) {
      const query = new URLSearchParams({ start: String(start), limit: String(FILE_PAGE_LINES) })
      if (ref !== undefined && ref.length > 0) query.set('at', ref)
      const body = await this.rest.json<RawBrowsePage>(`reading ${path}`, `${this.repoPath(repo)}/browse/${target}?${query.toString()}`, { method: 'GET' }, signal)
      if (body.children !== undefined) {
        const names = (body.children.values ?? []).map((child) => {
          const name = child.path?.toString ?? child.path?.name ?? '?'
          return child.type === 'DIRECTORY' ? `${name}/` : name
        })
        throw new AtlassianError(`${path} is a folder, not a file. It holds: ${names.join(', ') || 'nothing'}.`)
      }
      if (body.binary === true) throw new AtlassianError(`${path} is a binary file, so there is no text to read.`)
      for (const line of body.lines ?? []) lines.push(line.text ?? '')
      if (body.isLastPage !== false || body.nextPageStart === undefined || body.nextPageStart <= start) return lines.join('\n')
      start = body.nextPageStart
    }
    return `${lines.join('\n')}\n[... stopped after ${String(lines.length)} lines; the file is longer]`
  }

  async createPullRequest(
    repo: BitbucketRepo,
    pr: { title: string; description: string; from: string; to: string },
    signal?: AbortSignal,
  ): Promise<PullRequestSummary> {
    const ref = (branch: string) => ({
      id: branch.startsWith('refs/') ? branch : `refs/heads/${branch}`,
      repository: { slug: repo.repo, project: { key: repo.project } },
    })
    const raw = await this.rest.json<RawPullRequest>(
      `opening "${pr.title}"`,
      `${this.repoPath(repo)}/pull-requests`,
      { method: 'POST', body: JSON.stringify({ title: pr.title, description: pr.description, fromRef: ref(pr.from), toRef: ref(pr.to) }) },
      signal,
    )
    return this.summary(raw)
  }

  async comment(repo: BitbucketRepo, id: number, text: string, signal?: AbortSignal): Promise<void> {
    await this.rest.json(`commenting on #${String(id)}`, `${this.repoPath(repo)}/pull-requests/${String(id)}/comments`, { method: 'POST', body: JSON.stringify({ text }) }, signal)
  }

  // --- A repository as a store of files: the team repository for skills and tools (`teamrepo/sync.ts`). ---
  // Every call is REST under /rest/, so the personal access token authenticates it like the rest (no git, no web URL).

  /**
   * The commits that changed one file on a branch, newest first - who changed a team skill or tool, and when
   * (`sharing/provenance.ts`). Empty when the file is not in the repository.
   */
  async fileCommits(repo: BitbucketRepo, file: string, branch: string, limit = 50, signal?: AbortSignal): Promise<{ id: string; by: string; email?: string; at: number; message: string }[]> {
    try {
      const page = await this.rest.json<{ values?: { displayId?: string; id?: string; author?: { name?: string; displayName?: string; emailAddress?: string }; authorTimestamp?: number; message?: string }[] }>(
        `reading the history of ${file}`,
        `${this.repoPath(repo)}/commits?${new URLSearchParams({ path: file, until: `refs/heads/${branch}`, limit: String(limit) }).toString()}`,
        { method: 'GET' },
        signal,
      )
      return (page.values ?? []).map((c) => ({
        id: c.displayId ?? (c.id ?? '').slice(0, 11),
        by: c.author?.displayName ?? c.author?.name ?? 'unknown',
        ...(c.author?.emailAddress !== undefined ? { email: c.author.emailAddress } : {}),
        at: Math.floor((c.authorTimestamp ?? 0) / 1000),
        // The first line: the subject of the commit.
        message: (c.message ?? '').split(/\r?\n/)[0] ?? '',
      }))
    } catch (error) {
      if (error instanceof AtlassianError && (error.status === 404 || error.status === 400)) return []
      throw error
    }
  }

  /** The newest commit on a branch, or undefined when the branch does not exist. */
  async branchHead(repo: BitbucketRepo, branch: string, signal?: AbortSignal): Promise<string | undefined> {
    try {
      const page = await this.rest.json<{ values?: { id?: string }[] }>(
        `reading branch ${branch} of ${repo.project}/${repo.repo}`,
        `${this.repoPath(repo)}/commits?${new URLSearchParams({ until: `refs/heads/${branch}`, limit: '1' }).toString()}`,
        { method: 'GET' },
        signal,
      )
      return page.values?.[0]?.id
    } catch (error) {
      if (error instanceof AtlassianError && (error.status === 404 || error.status === 400)) return undefined
      throw error
    }
  }

  /** The repository's default branch, e.g. "main". */
  async defaultBranch(repo: BitbucketRepo, signal?: AbortSignal): Promise<string | undefined> {
    try {
      const raw = await this.rest.json<{ displayId?: string }>(`reading the default branch of ${repo.project}/${repo.repo}`, `${this.repoPath(repo)}/branches/default`, { method: 'GET' }, signal)
      return raw.displayId
    } catch (error) {
      if (error instanceof AtlassianError && error.status === 404) return undefined
      throw error
    }
  }

  /** A new branch at `startPoint` (a branch name or commit). */
  async createBranch(repo: BitbucketRepo, name: string, startPoint: string, signal?: AbortSignal): Promise<void> {
    if (!isSafeTagName(name)) throw new AtlassianError(`"${name}" is not a valid branch name.`)
    const body = JSON.stringify({ name, startPoint: /^[0-9a-f]{40}$/.test(startPoint) ? startPoint : `refs/heads/${startPoint}` })
    await this.rest.json(`creating branch ${name}`, `${this.repoPath(repo)}/branches`, { method: 'POST', body }, signal)
  }

  /** Every file under `folder` at `at`, as paths relative to `folder`. A folder that does not exist yet holds none. */
  async listFiles(repo: BitbucketRepo, folder: string, at: string, signal?: AbortSignal): Promise<string[]> {
    const files: string[] = []
    let start = 0
    const base = folder.length > 0 ? `/files/${encodeRepoPath(folder)}` : '/files'
    for (let page = 0; page < 100; page++) {
      try {
        const raw = await this.rest.json<{ values?: string[]; isLastPage?: boolean; nextPageStart?: number }>(
          `listing ${folder || 'the repository'}`,
          `${this.repoPath(repo)}${base}?${new URLSearchParams({ at, limit: '1000', start: String(start) }).toString()}`,
          { method: 'GET' },
          signal,
        )
        files.push(...(raw.values ?? []))
        if (raw.isLastPage !== false || raw.nextPageStart === undefined) return files
        start = raw.nextPageStart
      } catch (error) {
        if (error instanceof AtlassianError && error.status === 404) return files
        throw error
      }
    }
    return files
  }

  /** The files changed between two commits: path, and whether it was added, changed, moved or deleted. */
  async changes(repo: BitbucketRepo, since: string, until: string, signal?: AbortSignal): Promise<{ path: string; type: string; from?: string | undefined }[]> {
    const out: { path: string; type: string; from?: string | undefined }[] = []
    let start = 0
    for (let page = 0; page < 100; page++) {
      const raw = await this.rest.json<{ values?: { path?: { toString?: string }; srcPath?: { toString?: string }; type?: string }[]; isLastPage?: boolean; nextPageStart?: number }>(
        'reading what changed',
        `${this.repoPath(repo)}/changes?${new URLSearchParams({ since, until, limit: '1000', start: String(start) }).toString()}`,
        { method: 'GET' },
        signal,
      )
      for (const change of raw.values ?? []) {
        if (change.path?.toString === undefined) continue
        out.push({ path: change.path.toString, type: (change.type ?? 'MODIFY').toUpperCase(), ...(change.srcPath?.toString !== undefined ? { from: change.srcPath.toString } : {}) })
      }
      if (raw.isLastPage !== false || raw.nextPageStart === undefined) return out
      start = raw.nextPageStart
    }
    return out
  }

  /** A file's bytes at `at`, or undefined when it is not there. */
  async readBytes(repo: BitbucketRepo, path: string, at: string, signal?: AbortSignal): Promise<Uint8Array | undefined> {
    try {
      return await this.rest.bytes(`reading ${path}`, `${this.repoPath(repo)}/raw/${encodeRepoPath(path)}?${new URLSearchParams({ at }).toString()}`, signal)
    } catch (error) {
      if (error instanceof AtlassianError && error.status === 404) return undefined
      throw error
    }
  }

  /**
   * Commits one file to a branch. `sourceCommitId` is the commit the file was last seen at; Bitbucket refuses
   * (409) when the file changed since, so a colleague's edit is never overwritten. Absent for a new file.
   * Returns the new commit.
   */
  async commitFile(
    repo: BitbucketRepo,
    file: { path: string; bytes: Uint8Array; branch: string; message: string; sourceCommitId?: string | undefined },
    signal?: AbortSignal,
  ): Promise<string | undefined> {
    const name = file.path.split('/').pop() ?? 'file'
    const body = multipartBody(
      { name, bytes: file.bytes, contentType: 'application/octet-stream', field: 'content' },
      { message: file.message, branch: file.branch, ...(file.sourceCommitId !== undefined ? { sourceCommitId: file.sourceCommitId } : {}) },
    )
    const raw = await this.rest.json<{ id?: string }>(
      `committing ${file.path}`,
      `${this.repoPath(repo)}/browse/${encodeRepoPath(file.path)}`,
      { method: 'PUT', headers: { 'Content-Type': body.contentType, 'X-Atlassian-Token': 'no-check' }, bodyBytes: body.bytes },
      signal,
    )
    return raw.id
  }

  private repoPath(repo: BitbucketRepo): string {
    if (!isSafeSegment(repo.project) || !isSafeSegment(repo.repo)) {
      throw new AtlassianError(`"${repo.project}/${repo.repo}" is not a project key and repository slug.`)
    }
    return `/rest/api/1.0/projects/${repo.project}/repos/${repo.repo}`
  }

  private summary(raw: RawPullRequest): PullRequestSummary {
    return {
      id: raw.id ?? 0,
      title: raw.title ?? '',
      state: raw.state ?? '?',
      author: raw.author?.user?.displayName ?? 'someone',
      from: raw.fromRef?.displayId ?? '?',
      to: raw.toRef?.displayId ?? '?',
      updated: raw.updatedDate !== undefined ? new Date(raw.updatedDate).toISOString() : undefined,
      url: raw.links?.self?.[0]?.href ?? this.rest.url(undefined),
    }
  }
}

// -------------------------------------------------------------------------------------------------
// Tools

export interface BitbucketToolOptions {
  client: () => Promise<BitbucketClient>
  defaultProject?: string | undefined
  defaultRepo?: string | undefined
}

function errorResult(error: unknown): ToolResult {
  return { content: error instanceof Error ? error.message : String(error), isError: true }
}

const repoFields = {
  project: z.string().optional().describe('Project key. Defaults to the configured project.'),
  repo: z.string().optional().describe('Repository slug. Defaults to the configured repository.'),
}

function resolveRepo(options: BitbucketToolOptions, params: { project?: string | undefined; repo?: string | undefined }): BitbucketRepo {
  const project = params.project ?? options.defaultProject
  const repo = params.repo ?? options.defaultRepo
  if (project === undefined || repo === undefined) {
    throw new AtlassianError(
      'Which repository? Give project and repo — no default is configured in Settings → DevOps → Bitbucket.',
    )
  }
  return { project, repo }
}

function defaultsNote(options: BitbucketToolOptions): string {
  return options.defaultProject !== undefined && options.defaultRepo !== undefined
    ? ` Without project and repo it uses ${options.defaultProject}/${options.defaultRepo}.`
    : ''
}

const listSchema = z.object({
  ...repoFields,
  state: z.enum(['OPEN', 'MERGED', 'DECLINED', 'ALL']).optional().describe('Default OPEN.'),
  limit: z.number().int().min(1).max(50).optional().describe('Default 20.'),
})

export function createBitbucketPullRequestsTool(options: BitbucketToolOptions): Tool<z.infer<typeof listSchema>> {
  return {
    name: 'bitbucket_pull_requests',
    group: 'read',
    description: `List pull requests in a Bitbucket repository, newest first.${defaultsNote(options)}`,
    parametersSchema: listSchema,
    async execute(params): Promise<ToolResult> {
      try {
        const repo = resolveRepo(options, params)
        const list = await (await options.client()).pullRequests(repo, params.state ?? 'OPEN', params.limit ?? 20)
        if (list.length === 0) return { content: `No ${(params.state ?? 'OPEN').toLowerCase()} pull requests in ${repo.project}/${repo.repo}.` }
        return {
          content: [
            `${String(list.length)} pull request(s) in ${repo.project}/${repo.repo}:`,
            ...list.map((pr) => `- #${String(pr.id)} [${pr.state}] ${pr.title} — ${pr.author}, ${pr.from} → ${pr.to}  ${pr.url}`),
          ].join('\n'),
        }
      } catch (error) {
        return errorResult(error)
      }
    },
  }
}

/** A diff past this is cut, and says so; the whole of it is rarely what a review needs first. */
const DIFF_LIMIT = 60_000

const readSchema = z.object({
  ...repoFields,
  id: z.number().int().positive().describe('The pull request number.'),
  diff: z.boolean().optional().describe('Include the diff. Default true.'),
})

export function createBitbucketReadPullRequestTool(options: BitbucketToolOptions): Tool<z.infer<typeof readSchema>> {
  return {
    name: 'bitbucket_read_pull_request',
    group: 'read',
    description:
      'Read a Bitbucket pull request: title, description, branches, reviewers and their verdicts, ' +
      `every comment (with the file and line it is on), and the diff.${defaultsNote(options)}`,
    parametersSchema: readSchema,
    async execute(params): Promise<ToolResult> {
      try {
        const repo = resolveRepo(options, params)
        const client = await options.client()
        const pr = await client.pullRequest(repo, params.id)
        const comments = await client.comments(repo, params.id).catch(() => [])
        let diff = ''
        if (params.diff !== false) {
          const full = await client.diff(repo, params.id)
          diff =
            full.length > DIFF_LIMIT
              ? `${full.slice(0, DIFF_LIMIT)}\n… diff cut at ${String(DIFF_LIMIT)} characters of ${String(full.length)}; read individual files with bitbucket_read_file.`
              : full
        }
        return {
          content: [
            `#${String(pr.id)} ${pr.title}  [${pr.state}]`,
            `${pr.author}: ${pr.from} → ${pr.to}`,
            `Link: ${pr.url}`,
            `Reviewers: ${pr.reviewers.length === 0 ? 'none' : pr.reviewers.map((reviewer) => `${reviewer.name} (${reviewer.status.toLowerCase()})`).join(', ')}`,
            '',
            'Description:',
            pr.description.length > 0 ? pr.description : '(none)',
            '',
            comments.length === 0
              ? 'No comments.'
              : `Comments (${String(comments.length)}):\n${comments
                  .map((comment) => `--- ${comment.author}${comment.file !== undefined ? ` on ${comment.file}` : ''}\n${comment.text}`)
                  .join('\n')}`,
            ...(diff.length > 0 ? ['', 'Diff:', diff] : []),
          ].join('\n'),
        }
      } catch (error) {
        return errorResult(error)
      }
    },
  }
}

const fileSchema = z.object({
  ...repoFields,
  path: z.string().min(1).describe('Path inside the repository, e.g. src/app.py.'),
  ref: z.string().optional().describe('Branch, tag or commit. Default: the repository\'s default branch.'),
})

export function createBitbucketReadFileTool(options: BitbucketToolOptions): Tool<z.infer<typeof fileSchema>> {
  return {
    name: 'bitbucket_read_file',
    group: 'read',
    description:
      'Read a file from a Bitbucket repository at a branch, tag or commit — for code that is not ' +
      `checked out here, or a version other than the one on disk.${defaultsNote(options)}`,
    parametersSchema: fileSchema,
    async execute(params): Promise<ToolResult> {
      try {
        const repo = resolveRepo(options, params)
        const text = await (await options.client()).file(repo, params.path, params.ref)
        const numbered = text
          .split(/\r?\n/)
          .map((line, index) => `${String(index + 1).padStart(5)}  ${line}`)
          .join('\n')
        return { content: `${repo.project}/${repo.repo}:${params.path}${params.ref !== undefined ? ` @ ${params.ref}` : ''}\n${numbered}` }
      } catch (error) {
        return errorResult(error)
      }
    },
  }
}

const writeSchema = z.object({
  ...repoFields,
  id: z.number().int().positive().optional().describe('Comment on this pull request. Omit to open a new one.'),
  comment: z.string().optional().describe('The comment to add to pull request `id`. Markdown.'),
  title: z.string().min(1).optional().describe('New pull request: its title.'),
  description: z.string().optional().describe('New pull request: its description. Markdown.'),
  from: z.string().optional().describe('New pull request: the branch with the changes.'),
  to: z.string().optional().describe('New pull request: the branch to merge into.'),
})
type WriteParams = z.infer<typeof writeSchema>

export function createBitbucketWritePullRequestTool(options: BitbucketToolOptions): Tool<WriteParams> {
  return {
    name: 'bitbucket_write_pull_request',
    group: 'edit',
    description:
      'Open a Bitbucket pull request (title, from, to, optional description), or comment on one ' +
      '(id and comment). It cannot approve or decline — tell the user to do that themselves. To merge a ' +
      'pull request reviewers have approved, use bitbucket_merge_pull_request. ' +
      `Always shown to the user before anything is posted.${defaultsNote(options)}`,
    parametersSchema: writeSchema,

    async preview(params): Promise<ToolPreview> {
      const repo = resolveRepo(options, params)
      if (params.id !== undefined) {
        const pr = await (await options.client()).pullRequest(repo, params.id)
        return {
          kind: 'text',
          text: [`Comment on ${repo.project}/${repo.repo} #${String(pr.id)} ${pr.title}`, `(${pr.url})`, '', params.comment ?? '(no comment given — this will be refused)'].join('\n'),
        }
      }
      return {
        kind: 'text',
        text: [
          `Open a pull request in ${repo.project}/${repo.repo}`,
          `${params.from ?? '(no source branch)'} → ${params.to ?? '(no target branch)'}`,
          `Title: ${params.title ?? '(missing — this will be refused)'}`,
          '',
          params.description ?? '(no description)',
        ].join('\n'),
      }
    },

    async execute(params): Promise<ToolResult> {
      try {
        const repo = resolveRepo(options, params)
        const client = await options.client()
        if (params.id !== undefined) {
          if (params.comment === undefined || params.comment.trim().length === 0) return { content: 'A comment needs text.', isError: true }
          await client.comment(repo, params.id, params.comment)
          return { content: `Commented on #${String(params.id)} in ${repo.project}/${repo.repo}.` }
        }
        if (params.title === undefined || params.from === undefined || params.to === undefined) {
          return { content: 'A new pull request needs title, from and to.', isError: true }
        }
        const pr = await client.createPullRequest(repo, {
          title: params.title,
          description: params.description ?? '',
          from: params.from,
          to: params.to,
        })
        return { content: `Opened #${String(pr.id)} ${pr.title} (${pr.from} → ${pr.to}).\nLink: ${pr.url}` }
      } catch (error) {
        return errorResult(error)
      }
    },
  }
}

const mergeSchema = z.object({
  ...repoFields,
  id: z.number().int().positive().describe('The pull request to merge.'),
  message: z.string().optional().describe("Merge commit message. Default: Bitbucket's own."),
  tag: z.string().optional().describe('After merging, create this tag on the merge commit in the target branch, e.g. v1.4.0.'),
  tagMessage: z.string().optional().describe('Makes the tag annotated, with this message. Without it the tag is lightweight.'),
})
type MergeParams = z.infer<typeof mergeSchema>

/** Why this pull request may not be merged by the assistant yet, or nothing when it may. */
export function mergeRefusal(pr: PullRequest, status: MergeStatus): string | undefined {
  if (pr.state !== 'OPEN') return `#${String(pr.id)} is ${pr.state.toLowerCase()}, not open.`
  const needsWork = pr.reviewers.filter((reviewer) => reviewer.status === 'NEEDS_WORK')
  if (needsWork.length > 0) return `${needsWork.map((reviewer) => reviewer.name).join(', ')} marked it as needing work.`
  if (!pr.reviewers.some((reviewer) => reviewer.status === 'APPROVED')) {
    return 'No reviewer has approved it. It is merged only after a person has reviewed and approved it.'
  }
  if (status.conflicted) return 'It has merge conflicts; they have to be resolved on the branch first.'
  if (!status.canMerge) return `Bitbucket's merge checks refuse it${status.vetoes.length > 0 ? `: ${status.vetoes.join('; ')}` : '.'}`
  return undefined
}

function describeTag(params: MergeParams, branch: string): string {
  if (params.tag === undefined) return 'No tag.'
  if (!isSafeTagName(params.tag)) return `Tag "${params.tag}" is not a valid tag name - this will be refused.`
  const annotated = params.tagMessage !== undefined && params.tagMessage.trim().length > 0
  return `Then tag the merge commit on ${branch} as ${params.tag}${annotated ? ` (annotated: "${params.tagMessage ?? ''}")` : ' (lightweight)'}.`
}

export function createBitbucketMergePullRequestTool(options: BitbucketToolOptions): Tool<MergeParams> {
  return {
    name: 'bitbucket_merge_pull_request',
    group: 'command',
    description:
      'Merge a Bitbucket pull request that a reviewer has already approved, and optionally create a tag on ' +
      'the merge in the target branch (e.g. a release version on master). Refused while nobody has approved ' +
      "it, anybody has marked it needs-work, it has conflicts, or Bitbucket's merge checks say no - the " +
      'refusal says which, so tell the user rather than retrying. It cannot approve. Always shown to the ' +
      `user before anything happens.${defaultsNote(options)}`,
    parametersSchema: mergeSchema,

    async preview(params): Promise<ToolPreview> {
      const repo = resolveRepo(options, params)
      const client = await options.client()
      const pr = await client.pullRequest(repo, params.id)
      const refusal = mergeRefusal(pr, await client.mergeStatus(repo, params.id))
      return {
        kind: 'text',
        text: [
          `MERGE ${repo.project}/${repo.repo} #${String(pr.id)} ${pr.title}`,
          `${pr.from} → ${pr.to}   (${pr.url})`,
          '',
          'Reviewers:',
          ...(pr.reviewers.length > 0 ? pr.reviewers.map((reviewer) => `  ${reviewer.status.padEnd(10)} ${reviewer.name}`) : ['  (none)']),
          '',
          refusal === undefined ? 'Bitbucket reports it can be merged.' : `WILL BE REFUSED: ${refusal}`,
          describeTag(params, pr.to),
          ...(params.message !== undefined && params.message.trim().length > 0 ? ['', 'Merge commit message:', params.message] : []),
        ].join('\n'),
      }
    },

    async execute(params): Promise<ToolResult> {
      try {
        const repo = resolveRepo(options, params)
        if (params.tag !== undefined && !isSafeTagName(params.tag)) return { content: `"${params.tag}" is not a valid tag name.`, isError: true }
        const client = await options.client()
        // Checked again here: the preview was a while ago, and an approval can be withdrawn.
        const pr = await client.pullRequest(repo, params.id)
        const refusal = mergeRefusal(pr, await client.mergeStatus(repo, params.id))
        if (refusal !== undefined) return { content: `Not merged. ${refusal}`, isError: true }
        const merged = await client.merge(repo, params.id, pr.version, params.message)
        const done =
          `Merged #${String(pr.id)} ${pr.title} (${pr.from} → ${pr.to}).` +
          `${merged.mergeCommit !== undefined ? ` Merge commit ${merged.mergeCommit.slice(0, 12)}.` : ''}\nLink: ${pr.url}`
        if (params.tag === undefined) return { content: done }
        // The merge has happened whatever the tag does next, so a tag failure is reported as that alone.
        try {
          await client.createTag(repo, params.tag, merged.mergeCommit ?? pr.toRef, params.tagMessage)
          return { content: `${done}\nTagged ${params.tag} on ${pr.to}.` }
        } catch (error) {
          return {
            content: `${done}\nThe merge succeeded, but tag ${params.tag} was not created: ${error instanceof Error ? error.message : String(error)}`,
            isError: true,
          }
        }
      } catch (error) {
        return errorResult(error)
      }
    },
  }
}
