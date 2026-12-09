import { describe, expect, it } from 'vitest'

import { ALWAYS_ASK_TOOLS } from '../approval/policy.js'
import { USER_SCOPE_ONLY_KEYS } from '../config/scopes.js'
import { buildExport, describeSections, SHARE_SECTIONS } from '../config/share.js'
import type { HttpClient, HttpRequestOptions, HttpResponse } from '../platform/http.js'
import type { ToolExecutionContext } from '../tools/types.js'
import {
  BitbucketClient,
  createBitbucketMergePullRequestTool,
  createBitbucketReadFileTool,
  createBitbucketWritePullRequestTool,
  encodeRepoPath,
  isSafeTagName,
} from './bitbucket.js'
import { createJiraSearchTool, createJiraWriteIssueTool, findTransition, JiraClient } from './jira.js'
import { ATLASSIAN_PRODUCTS } from './products.js'
import { describeAtlassianFailure } from './rest.js'

interface Recorded {
  url: string
  options: HttpRequestOptions
}

/** A site that answers from a table keyed by "METHOD path-without-query". */
function fakeSite(routes: Record<string, { status?: number; json?: unknown; text?: string; headers?: Record<string, string> }>) {
  const calls: Recorded[] = []
  const http: HttpClient = {
    async request(url, options = {}) {
      calls.push({ url, options })
      const path = new URL(url).pathname
      const route = routes[`${options.method ?? 'GET'} ${path}`] ?? { status: 404, json: { errorMessages: ['no route'] } }
      const bytes = new TextEncoder().encode(route.text ?? JSON.stringify(route.json ?? {}))
      const response: HttpResponse = {
        status: route.status ?? 200,
        headers: route.headers ?? {},
        text: async () => new TextDecoder().decode(bytes),
        json: async <T>() => JSON.parse(new TextDecoder().decode(bytes)) as T,
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(bytes)
            controller.close()
          },
        }),
      }
      return response
    },
  }
  return { http, calls }
}

const NO_CONTEXT = {} as unknown as ToolExecutionContext

const ISSUE = {
  key: 'ABC-7',
  fields: {
    summary: 'Login fails',
    description: 'old text',
    status: { name: 'Open' },
    issuetype: { name: 'Bug' },
    labels: ['auth'],
    comment: { comments: [] },
  },
}

describe('Jira', () => {
  it('searches words as text and passes JQL through untouched', async () => {
    const { http, calls } = fakeSite({ 'GET /rest/api/2/search': { json: { issues: [ISSUE] } } })
    const tool = createJiraSearchTool({ client: async () => new JiraClient(http, { baseUrl: 'https://jira.test', token: 't' }) })

    await tool.execute({ query: 'login "broken"', project: 'ABC' }, NO_CONTEXT)
    expect(new URL(calls[0]!.url).searchParams.get('jql')).toBe('project = "ABC" and text ~ "login \\"broken\\""')

    await tool.execute({ query: 'project = ABC and status = Open' }, NO_CONTEXT)
    expect(new URL(calls[1]!.url).searchParams.get('jql')).toBe('project = ABC and status = Open')
    expect(calls[0]!.options.headers?.['Authorization']).toBe('Bearer t')
  })

  it('previews an update against the live issue, including where the status would move', async () => {
    const { http } = fakeSite({
      'GET /rest/api/2/issue/ABC-7': { json: ISSUE },
      'GET /rest/api/2/issue/ABC-7/transitions': { json: { transitions: [{ id: '31', name: 'Start', to: { name: 'In Progress' } }] } },
    })
    const tool = createJiraWriteIssueTool({ client: async () => new JiraClient(http, { baseUrl: 'https://jira.test', token: 't' }) })
    const preview = await tool.preview?.({ issueKey: 'ABC-7', description: 'new text', transition: 'in progress' }, NO_CONTEXT)
    expect(preview).toMatchObject({ kind: 'diff', before: 'old text', after: 'new text' })
    expect(JSON.stringify(preview)).toContain('Open → In Progress')

    const impossible = await tool.preview?.({ issueKey: 'ABC-7', transition: 'Done' }, NO_CONTEXT)
    expect(JSON.stringify(impossible)).toContain('will be refused')
  })

  it('keeps the field edit when the comment fails, and says which part did not happen', async () => {
    const { http, calls } = fakeSite({
      'GET /rest/api/2/issue/ABC-7': { json: ISSUE },
      'PUT /rest/api/2/issue/ABC-7': { status: 204 },
      'POST /rest/api/2/issue/ABC-7/comment': { status: 403, json: { errorMessages: ['No comment permission'] } },
    })
    const tool = createJiraWriteIssueTool({ client: async () => new JiraClient(http, { baseUrl: 'https://jira.test', token: 't' }) })
    const result = await tool.execute({ issueKey: 'ABC-7', summary: 'Login fails on Safari', comment: 'hi' }, NO_CONTEXT)
    expect(calls.some((call) => call.options.method === 'PUT')).toBe(true)
    expect(result.isError).toBe(true)
    expect(result.content).toContain('Updated summary')
    expect(result.content).toContain('No comment permission')
  })

  it('creates in the default project, and says so to the model', async () => {
    const { http, calls } = fakeSite({ 'POST /rest/api/2/issue': { json: { key: 'ABC-8' } } })
    const tool = createJiraWriteIssueTool({
      client: async () => new JiraClient(http, { baseUrl: 'https://jira.test', token: 't' }),
      defaultProject: 'ABC',
    })
    expect(tool.description).toContain('project ABC')
    const result = await tool.execute({ summary: 'New thing' }, NO_CONTEXT)
    expect(result.content).toContain('Created ABC-8')
    expect(JSON.parse(String(calls[0]!.options.body))).toMatchObject({ fields: { project: { key: 'ABC' }, issuetype: { name: 'Task' } } })
  })

  it('matches a transition by the move or by where it leads', () => {
    const moves = [{ id: '1', name: 'Start progress', to: 'In Progress' }]
    expect(findTransition(moves, 'in progress')?.id).toBe('1')
    expect(findTransition(moves, 'START PROGRESS')?.id).toBe('1')
    expect(findTransition(moves, 'Done')).toBeUndefined()
  })

  it('reads Jira’s per-field errors into the message', () => {
    expect(describeAtlassianFailure('jira', 'creating', 400, JSON.stringify({ errors: { summary: 'You must specify a summary' } }))).toContain(
      'summary: You must specify a summary',
    )
  })
})

describe('Bitbucket', () => {
  it('reads a file at a ref, and never lets a path climb out of the repository', async () => {
    const { http, calls } = fakeSite({
      'GET /rest/api/1.0/projects/PLAT/repos/api/browse/src/app.py': { json: { lines: [{ text: 'print(1)' }, { text: 'print(2)' }], isLastPage: true } },
    })
    const tool = createBitbucketReadFileTool({
      client: async () => new BitbucketClient(http, { baseUrl: 'https://git.test', token: 't' }),
      defaultProject: 'PLAT',
      defaultRepo: 'api',
    })
    const result = await tool.execute({ path: 'src/app.py', ref: 'feature/x' }, NO_CONTEXT)
    expect(result.content).toContain('    2  print(2)')
    expect(new URL(calls[0]!.url).searchParams.get('at')).toBe('feature/x')

    expect(() => encodeRepoPath('../../admin')).toThrow(/not a file path/)
    const escaped = await tool.execute({ path: 'a/../../x' }, NO_CONTEXT)
    expect(escaped.isError).toBe(true)
  })

  it('reads through the REST API, never the web /raw URL that single sign-on redirects', async () => {
    // Behind SAML, /projects/../raw/.. is answered with the identity provider's login page.
    const calls: string[] = []
    const http: HttpClient = {
      async request(url) {
        calls.push(url)
        const start = Number(new URL(url).searchParams.get('start'))
        const text = JSON.stringify(
          start === 0
            ? { lines: [{ text: 'a' }, { text: 'b' }], isLastPage: false, nextPageStart: 2 }
            : { lines: [{ text: 'c' }], isLastPage: true },
        )
        return { status: 200, headers: {}, text: async () => text, json: async <T>() => JSON.parse(text) as T, body: null }
      },
    }
    const client = new BitbucketClient(http, { baseUrl: 'https://git.test', token: 't' })
    expect(await client.file({ project: 'PLAT', repo: 'api' }, 'src/app.py', undefined)).toBe('a\nb\nc')
    expect(calls).toHaveLength(2)
    for (const url of calls) {
      expect(new URL(url).pathname.startsWith('/rest/api/1.0/projects/PLAT/repos/api/browse/')).toBe(true)
    }
  })

  it('says a folder is a folder, and names a login page as single sign-on', async () => {
    const folder = fakeSite({
      'GET /rest/api/1.0/projects/PLAT/repos/api/browse/src': {
        json: { children: { values: [{ path: { toString: 'app.py' }, type: 'FILE' }, { path: { toString: 'lib' }, type: 'DIRECTORY' }] } },
      },
    })
    const client = new BitbucketClient(folder.http, { baseUrl: 'https://git.test', token: 't' })
    await expect(client.file({ project: 'PLAT', repo: 'api' }, 'src', undefined)).rejects.toThrow(/folder.*app\.py, lib\//)

    const sso = fakeSite({
      'GET /rest/api/1.0/projects/PLAT/repos/api/browse/x.py': { text: '<!DOCTYPE html><html><form action="https://idp.test/saml">' },
    })
    const behindLogin = new BitbucketClient(sso.http, { baseUrl: 'https://git.test', token: 't' })
    await expect(behindLogin.file({ project: 'PLAT', repo: 'api' }, 'x.py', undefined)).rejects.toThrow(/single sign-on/)
  })

  it('refuses a project or repository that could reshape the request path', async () => {
    const { http, calls } = fakeSite({})
    const tool = createBitbucketReadFileTool({ client: async () => new BitbucketClient(http, { baseUrl: 'https://git.test', token: 't' }) })
    const result = await tool.execute({ project: 'PLAT/../../x', repo: 'api', path: 'a' }, NO_CONTEXT)
    expect(result.isError).toBe(true)
    expect(calls).toHaveLength(0)
  })

  it('asks which repository when none is given and none is configured', async () => {
    const { http } = fakeSite({})
    const tool = createBitbucketReadFileTool({ client: async () => new BitbucketClient(http, { baseUrl: 'https://git.test', token: 't' }) })
    const result = await tool.execute({ path: 'a' }, NO_CONTEXT)
    expect(result.content).toMatch(/Which repository/)
  })

  it('previews a comment as the literal text, on the pull request it names', async () => {
    const { http } = fakeSite({
      'GET /rest/api/1.0/projects/PLAT/repos/api/pull-requests/12': { json: { id: 12, title: 'Add retry' } },
    })
    const tool = createBitbucketWritePullRequestTool({
      client: async () => new BitbucketClient(http, { baseUrl: 'https://git.test', token: 't' }),
      defaultProject: 'PLAT',
      defaultRepo: 'api',
    })
    const preview = await tool.preview?.({ id: 12, comment: 'Looks good, one nit.' }, NO_CONTEXT)
    expect(JSON.stringify(preview)).toContain('#12 Add retry')
    expect(JSON.stringify(preview)).toContain('Looks good, one nit.')
  })

  /** Approving is the person's decision about somebody's work; commenting is the assistant's contribution. */
  it('has no way to approve or decline, and merges only through its own tool', () => {
    const write = createBitbucketWritePullRequestTool({ client: async () => ({}) as BitbucketClient })
    const writeFields = Object.keys((write.parametersSchema as unknown as { shape: Record<string, unknown> }).shape)
    expect(writeFields.some((field) => /approve|merge|decline/i.test(field))).toBe(false)
    const merge = createBitbucketMergePullRequestTool({ client: async () => ({}) as BitbucketClient })
    const mergeFields = Object.keys((merge.parametersSchema as unknown as { shape: Record<string, unknown> }).shape)
    expect(mergeFields.some((field) => /approve|decline/i.test(field))).toBe(false)
  })

  const PR_PATH = '/rest/api/1.0/projects/PLAT/repos/api/pull-requests/12'
  const openPr = (reviewers: { status: string }[]) => ({
    id: 12,
    title: 'Add retry',
    state: 'OPEN',
    version: 7,
    fromRef: { displayId: 'feature/retry' },
    toRef: { displayId: 'master', id: 'refs/heads/master' },
    reviewers: reviewers.map((reviewer, index) => ({ user: { displayName: `Reviewer ${String(index)}` }, ...reviewer })),
  })
  const mergeTool = (http: HttpClient) =>
    createBitbucketMergePullRequestTool({
      client: async () => new BitbucketClient(http, { baseUrl: 'https://git.test', token: 't' }),
      defaultProject: 'PLAT',
      defaultRepo: 'api',
    })

  it('refuses to merge until a reviewer has approved, and never merges one marked needs-work', async () => {
    for (const reviewers of [[], [{ status: 'UNAPPROVED' }], [{ status: 'APPROVED' }, { status: 'NEEDS_WORK' }]]) {
      const { http, calls } = fakeSite({
        [`GET ${PR_PATH}`]: { json: openPr(reviewers) },
        [`GET ${PR_PATH}/merge`]: { json: { canMerge: true, conflicted: false, vetoes: [] } },
        [`POST ${PR_PATH}/merge`]: { json: {} },
      })
      const result = await mergeTool(http).execute({ id: 12 }, NO_CONTEXT)
      expect(result.isError).toBe(true)
      expect(result.content).toMatch(/^Not merged/)
      expect(calls.some((call) => call.options.method === 'POST')).toBe(false)
    }
  })

  it("refuses when Bitbucket's own merge checks say no, naming them", async () => {
    const { http } = fakeSite({
      [`GET ${PR_PATH}`]: { json: openPr([{ status: 'APPROVED' }]) },
      [`GET ${PR_PATH}/merge`]: { json: { canMerge: false, vetoes: [{ summaryMessage: 'Requires 2 approvals' }] } },
    })
    const preview = await mergeTool(http).preview?.({ id: 12 }, NO_CONTEXT)
    expect(JSON.stringify(preview)).toContain('WILL BE REFUSED')
    const result = await mergeTool(http).execute({ id: 12 }, NO_CONTEXT)
    expect(result.content).toContain('Requires 2 approvals')
  })

  it('merges an approved pull request at the version it checked, then tags the merge commit', async () => {
    const { http, calls } = fakeSite({
      [`GET ${PR_PATH}`]: { json: openPr([{ status: 'APPROVED' }]) },
      [`GET ${PR_PATH}/merge`]: { json: { canMerge: true, vetoes: [] } },
      [`POST ${PR_PATH}/merge`]: { json: { properties: { mergeCommit: { id: 'abc123def4567890' } } } },
      // An older server: the core API has no tags resource, the git API does.
      'POST /rest/git/1.0/projects/PLAT/repos/api/tags': { json: {} },
    })
    const result = await mergeTool(http).execute({ id: 12, tag: 'v1.4.0', tagMessage: 'Release 1.4.0' }, NO_CONTEXT)
    expect(result.isError).toBeUndefined()
    expect(result.content).toContain('Merged #12')
    expect(result.content).toContain('Tagged v1.4.0 on master')
    const merge = calls.find((call) => call.options.method === 'POST' && call.url.includes('/merge'))
    expect(new URL(merge!.url).searchParams.get('version')).toBe('7')
    const tag = calls.find((call) => call.url.includes('/rest/git/1.0/'))
    expect(JSON.parse(String(tag!.options.body))).toMatchObject({ name: 'v1.4.0', startPoint: 'abc123def4567890', type: 'ANNOTATED' })
  })

  it('reports a failed tag as that alone - the merge already happened', async () => {
    const { http } = fakeSite({
      [`GET ${PR_PATH}`]: { json: openPr([{ status: 'APPROVED' }]) },
      [`GET ${PR_PATH}/merge`]: { json: { canMerge: true } },
      [`POST ${PR_PATH}/merge`]: { json: {} },
      'POST /rest/api/1.0/projects/PLAT/repos/api/tags': { status: 409, json: { errors: [{ message: 'Tag v1 already exists' }] } },
    })
    const result = await mergeTool(http).execute({ id: 12, tag: 'v1' }, NO_CONTEXT)
    expect(result.content).toContain('Merged #12')
    expect(result.content).toContain('merge succeeded, but tag v1 was not created')
    expect(result.content).toContain('already exists')
  })

  it('refuses a tag name that is not a git ref name before merging anything', async () => {
    for (const bad of ['../x', '-v1', 'v1.lock', 'a b', 'v1/', '.hidden']) expect(isSafeTagName(bad)).toBe(false)
    for (const good of ['v1.4.0', 'release/2026-10', 'V_1-rc.2']) expect(isSafeTagName(good)).toBe(true)
    const { http, calls } = fakeSite({})
    const result = await mergeTool(http).execute({ id: 12, tag: '../evil' }, NO_CONTEXT)
    expect(result.isError).toBe(true)
    expect(calls).toHaveLength(0)
  })
})

describe('the rules around them', () => {
  it('always asks before writing to Jira or Bitbucket', () => {
    expect(ALWAYS_ASK_TOOLS.has('jira_write_issue')).toBe(true)
    expect(ALWAYS_ASK_TOOLS.has('bitbucket_write_pull_request')).toBe(true)
    expect(ALWAYS_ASK_TOOLS.has('bitbucket_merge_pull_request')).toBe(true)
  })

  it('cannot be set by a workspace', () => {
    for (const product of ATLASSIAN_PRODUCTS) expect(USER_SCOPE_ONLY_KEYS).toContain(product.id)
  })

  /** Shared together as one section, and every token named as something the colleague must enter. */
  it('exports every DevOps site as one section, naming each credential but never including one', () => {
    const section = SHARE_SECTIONS.find((entry) => entry.id === 'atlassian')
    // AutoSys is its own section, so it can be exported and imported alone (asked for).
    expect(section?.keys).toEqual(['confluence', 'jira', 'bitbucket', 'jenkins', 'teamRepo'])
    expect(SHARE_SECTIONS.find((entry) => entry.id === 'autosys')?.keys).toEqual(['autosys'])
    const config = {
      confluence: { enabled: true, baseUrl: 'https://wiki.example.com', tokenRef: 'confluence:token' },
      jira: { enabled: true, baseUrl: 'https://jira.example.com', tokenRef: 'jira:token', defaultProject: 'ABC' },
      jenkins: { enabled: true, baseUrl: 'https://ci.example.com', tokenRef: 'jenkins:token', username: 'jsmith', defaultJob: 'platform/api' },
    } as never
    const exported = JSON.stringify(buildExport(config, ['atlassian']))
    expect(exported).toContain('"defaultProject":"ABC"')
    expect(exported).toContain('"defaultJob":"platform/api"')
    // A Jenkins user id names one person, so it stays behind.
    expect(exported).not.toContain('jsmith')
    const summary = describeSections(config).find((entry) => entry.id === 'atlassian')
    expect(summary?.secretRefs).toEqual(['Confluence: personal access token', 'Jira: personal access token', 'Jenkins: API token and user id'])
  })
})

describe('who a Bitbucket token signs in as', () => {
  it('reads the owner from whoami, and from REST when whoami answers as nobody (an HTTP access token)', async () => {
    const person = fakeSite({ 'GET /plugins/servlet/applinks/whoami': { text: 'a.person' } })
    expect(await new BitbucketClient(person.http, { baseUrl: 'https://git.test', token: 't' }).currentUser()).toBe('a.person')
    // A project or repository token: the servlet says nothing, REST names the token's own user.
    const projectToken = fakeSite({
      'GET /plugins/servlet/applinks/whoami': { text: '' },
      'GET /rest/api/1.0/projects': { json: { values: [] }, headers: { 'X-AUSERNAME': 'bot-pay-payments' } },
    })
    expect(await new BitbucketClient(projectToken.http, { baseUrl: 'https://git.test', token: 't' }).currentUser()).toBe('bot-pay-payments')
    // Nobody either way: the token was not taken as a sign-in, and the message says what to check.
    const nobody = fakeSite({ 'GET /plugins/servlet/applinks/whoami': { text: '' }, 'GET /rest/api/1.0/projects': { json: { values: [] } } })
    await expect(new BitbucketClient(nobody.http, { baseUrl: 'https://git.test', token: 't' }).currentUser()).rejects.toThrow(/answered, but as nobody.*Use git's sign-in/)
    // A refused token is still a refusal, not a fallback.
    const refused = fakeSite({ 'GET /plugins/servlet/applinks/whoami': { text: '' }, 'GET /rest/api/1.0/projects': { status: 401, json: { errors: [{ message: 'Authentication failed' }] } } })
    await expect(new BitbucketClient(refused.http, { baseUrl: 'https://git.test', token: 't' }).currentUser()).rejects.toThrow(/401|Authentication failed|not accepted/i)
  })
})
