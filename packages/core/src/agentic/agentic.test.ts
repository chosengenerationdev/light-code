import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { AtlassianError } from '../atlassian/rest.js'
import type { JiraClient } from '../atlassian/jira.js'
import type { BitbucketClient } from '../atlassian/bitbucket.js'
import type { FormAnswer } from '../tools/askUserForm.js'
import type { Tool, ToolExecutionContext } from '../tools/types.js'
import { NEVER_AVAILABLE_TO_SCHEDULES } from '../schedule/runner.js'
import { agenticGuidance, agenticPoll, agenticSetup, createAgenticTools, statusesFor, verifyAgenticSetup, type AgenticChannel, type AgenticContext } from './tools.js'
import {
  AGENT_MESSAGE_PREFIX,
  AGENTIC_PREFIX,
  composeAgentMessage,
  branchNameFor,
  buildJql,
  classifyWork,
  composeAssessMessage,
  composeWorkOrder,
  heldByOthersJql,
  isAgenticMessage,
  isNobody,
  isSafeBranchName,
  type AgenticConfig,
} from './workspace.js'

/**
 * The agentic workspace (Fire Code): a codebase whose agent takes its work from Jira. These pin the rules the queue and
 * the agents depend on, and the one decision point - the start-work form - against fake Jira and Bitbucket clients.
 */

const config: AgenticConfig = {
  jiraProject: 'PAY',
  who: 'meOrUnassigned',
  statuses: ['Ready for Work', 'Triaged "now"'],
  pollSeconds: 120,
  maxActive: 2,
  projectSkill: { name: 'agentic-workspace', path: 'D:/pay/.lightcode/skills/agentic-workspace.md' },
  finalSkill: { name: 'release-steps', owner: 'a colleague' },
  strategies: { bug: 's-bug', support: 's-support' },
  newValues: [],
  enhancementValues: [],
  bugValues: [],
  supportValues: ['Help desk'],
  statusInProgress: 'In Progress',
  statusInReview: 'In Review',
  repo: { project: 'PAY', repo: 'payments', host: 'git.example.com' },
}

describe('what the workspace asks Jira', () => {
  it('quotes every status, custom ones included, and says whose issues', () => {
    expect(buildJql(config)).toBe(
      'project = "PAY" AND status in ("Ready for Work", "Triaged \\"now\\"") AND (assignee = currentUser() OR assignee is EMPTY) ORDER BY priority DESC, created ASC',
    )
    expect(buildJql({ ...config, who: 'unassigned', extraJql: 'labels = agent ORDER BY created' })).toContain('assignee is EMPTY AND (labels = agent) ORDER BY priority DESC')
    expect(buildJql({ ...config, who: 'anyone' })).not.toContain('assignee')
    expect(buildJql(config, ['nobody'])).toContain('AND (assignee = currentUser() OR assignee is EMPTY OR assignee in ("nobody")) ORDER BY')
    expect(buildJql({ ...config, who: 'unassigned' }, ['nobody'])).toContain('AND (assignee is EMPTY OR assignee in ("nobody")) ORDER BY')
  })

  it('reads the four kinds of work from the field the user chose, by exact value only', () => {
    expect(classifyWork('Bug', config)).toBe('bug')
    expect(classifyWork('Story', config)).toBe('new')
    expect(classifyWork('Improvement', config)).toBe('enhancement')
    // The user's own list replaces the defaults for that kind.
    expect(classifyWork('Help desk', config)).toBe('support')
    expect(classifyWork('Support', config)).toBe('unknown')
    expect(classifyWork('Bug-ish thing', config)).toBe('unknown')
    expect(classifyWork('', config)).toBe('unknown')
  })

  it('names branches after the key and summary, as git refs that are always valid', () => {
    expect(branchNameFor('bug', 'pay-7', 'Login fails on an empty password!')).toBe('bugfix/PAY-7-login-fails-on-an-empty-password')
    expect(branchNameFor('enhancement', 'PAY-8', 'Ünïcödé — only')).toBe('feature/PAY-8-unicode-only')
    expect(isSafeBranchName('bugfix/PAY-7-x')).toBe(true)
    for (const bad of ['-x', 'a..b', 'a b', 'x.lock', 'x/', 'a@{1}']) expect(isSafeBranchName(bad)).toBe(false)
  })
})

describe('what the agents are told', () => {
  it('marks every message Fire Code writes as not the user\u2019s words', () => {
    const item = { key: 'PAY-9', summary: 'Refund rounding', type: 'Bug', status: 'Ready for Work', kind: 'bug' as const, url: 'https://jira/PAY-9' }
    const assess = composeAssessMessage(item, config)
    expect(isAgenticMessage(assess)).toBe(true)
    expect(assess.startsWith(AGENTIC_PREFIX)).toBe(true)
    // Both skills, by how each is read: a file here, or the team pool.
    expect(assess).toContain('read_file D:/pay/.lightcode/skills/agentic-workspace.md')
    expect(assess).toContain('"release-steps" (a team skill: search_team_skills')
    expect(assess).toContain('agentic_propose_work')
    const order = composeWorkOrder({ item, config, kind: 'bug', branch: 'bugfix/PAY-9-x', base: 'main', strategy: 'Fix with tester', userNote: 'Keep it small', assessment: 'A', plan: 'P', testPlan: 'T', tester: true })
    expect(isAgenticMessage(order)).toBe(true)
    expect(order).toContain('follow "Fix with tester"')
    expect(order).toContain('**From the user**: Keep it small')
    expect(order).toContain('reproduces the bug')
    expect(order).toContain('ask_agent, role "tester"')
    expect(order).toContain('final steps skill "release-steps"')
    expect(order).not.toContain('undefined')
  })

  it('keeps Fire Code\u2019s messages out of what authorises http_request and what counts as the user\u2019s words', () => {
    const bridge = fs.readFileSync(path.join(__dirname, '../host/bridge.ts'), 'utf8')
    const userText = bridge.slice(bridge.indexOf('userText: () =>'), bridge.indexOf('signal: activeAbortController.signal,'))
    expect(userText.match(/!isAgenticMessage\(message\.content\)/g)).toHaveLength(2)
  })

  it('never lets a scheduled run start work', () => {
    expect(NEVER_AVAILABLE_TO_SCHEDULES).toContain('agentic_propose_work')
  })

  it('tells the master chat and an issue chat their part', () => {
    expect(agenticGuidance({ role: 'master', config })).toContain('this is the master chat')
    const item = agenticGuidance({ role: 'item', config, item: { key: 'PAY-7', summary: 'Login', type: 'Bug', status: 'x', kind: 'bug', url: 'u' } })
    expect(item).toContain('works on PAY-7')
    expect(item).toContain('Final steps')
  })
})

// ─── The start-work form, against fake Jira and Bitbucket ───────────────────────────────

interface World {
  created: { name: string; startPoint: string }[]
  moved: string[]
  asked: { op: string; args: Record<string, unknown> }[]
  forms: { title: string; description?: string; fields: { name: string; defaultValue?: unknown; options?: { value: string }[] }[] }[]
  usedStrategy: (string | undefined)[]
  opened: number
  assigned: string[]
}

function harness(
  answer: FormAnswer | undefined,
  context: AgenticContext = { role: 'master', config },
  options: { branchExists?: boolean; usable?: boolean; issue?: { status?: string; assignee?: string } } = {},
) {
  const world: World = { created: [], moved: [], asked: [], forms: [], usedStrategy: [], opened: 0, assigned: [] }
  const jira = {
    getIssue: async (key: string) => ({
      key,
      summary: 'Refund rounding',
      type: 'Bug',
      status: options.issue?.status ?? 'Ready for Work',
      url: `https://jira/${key}`,
      priority: 'High',
      ...(options.issue?.assignee !== undefined ? { assignee: options.issue.assignee } : {}),
    }),
    resolveUser: async () => ({ name: 'a.person', displayName: 'A Person' }),
    updateIssue: async (key: string, fields: { assignee?: { name: string } }) => void world.assigned.push(`${key}:${fields.assignee?.name ?? ''}`),
    transitions: async () => [{ id: '21', name: 'Start work', to: 'In Progress' }],
    transition: async (key: string, id: string) => void world.moved.push(`${key}:${id}`),
  } as unknown as JiraClient
  const bitbucket = {
    defaultBranch: async () => 'main',
    createBranch: async (_repo: unknown, name: string, startPoint: string) => {
      if (options.branchExists === true) throw new AtlassianError('Branch already exists', 409)
      world.created.push({ name, startPoint })
    },
  } as unknown as BitbucketClient
  const channel: AgenticChannel = {
    onRequest: () => undefined,
    ask: async (op, args) => {
      world.asked.push({ op, args })
      return op === 'start' ? { chat: 'PAY-9 · Refund rounding' } : {}
    },
  }
  const [propose, report] = createAgenticTools({
    channel,
    context: () => context,
    clients: { jira: async () => jira, bitbucket: async () => bitbucket },
    tester: () => true,
    strategies: async () => ({ list: [{ id: 's-bug', name: 'Fix with tester' }, { id: 's-new', name: 'Build it' }], usable: options.usable !== false }),
    openStrategyEditor: () => void (world.opened += 1),
    useStrategy: async (id) => void world.usedStrategy.push(id),
  }) as [Tool, Tool]
  const ctx = {
    ...(answer !== undefined
      ? {
          requestForm: async (form: World['forms'][number]) => {
            world.forms.push(form)
            return answer
          },
        }
      : {}),
  } as unknown as ToolExecutionContext
  return { world, propose: (params: Record<string, unknown>) => propose.execute(params, ctx), report: (params: Record<string, unknown>) => report.execute(params, ctx), tools: { propose, report } }
}

const proposal = { key: 'PAY-9', kind: 'bug', assessment: 'Rounding in refunds.ts', plan: 'Round half-up', testPlan: 'A failing test in refunds.test.ts' }

describe('starting work: the form', () => {
  it('is the decision: computed from Jira and Bitbucket, with the kind\u2019s strategy preselected', async () => {
    const { world, propose } = harness({ submitted: true, values: { decision: 'start', kind: 'bug', strategy: 's-bug', note: 'Keep it small' } })
    const result = await propose(proposal)
    expect(result.isError).toBeUndefined()
    const form = world.forms[0]!
    expect(form.title).toBe('Start work on PAY-9?')
    expect(form.description).toContain('Branch bugfix/PAY-9-refund-rounding is created in Bitbucket PAY/payments, from main')
    expect(form.description).toContain('PAY-9 moves to "In Progress"')
    const strategy = form.fields.find((f) => f.name === 'strategy')!
    expect(strategy.defaultValue).toBe('s-bug')
    expect(strategy.options?.map((o) => o.value)).toEqual(['__none', 's-bug', 's-new', '__new'])
    // Then, and only then: the branch, the Jira move, and Fire Code opening the chat with the strategy.
    expect(world.created).toEqual([{ name: 'bugfix/PAY-9-refund-rounding', startPoint: 'main' }])
    expect(world.moved).toEqual(['PAY-9:21'])
    const start = world.asked.find((a) => a.op === 'start')!
    expect(start.args['strategyId']).toBe('s-bug')
    expect(start.args['branch']).toBe('bugfix/PAY-9-refund-rounding')
    expect(String(start.args['text'])).toContain('**From the user**: Keep it small')
    // The board heard it was waiting for you before the form came up.
    expect(world.asked[0]!.op).toBe('asking')
    expect(result.content).toContain('continues in the chat "PAY-9 · Refund rounding"')
  })

  it('on a JupyterHub codebase: no Bitbucket at all, its own chat on the hub, and a work order without branches', async () => {
    const hubConfig = { ...config, hub: true }
    const { world, propose } = harness({ submitted: true, values: { decision: 'start', kind: 'bug', strategy: '__none' } }, { role: 'master', config: hubConfig })
    const result = await propose(proposal)
    expect(result.isError).toBeUndefined()
    expect(world.forms[0]!.description).toContain('A new chat opens on this JupyterHub codebase')
    expect(world.forms[0]!.description).not.toContain('Branch ')
    expect(world.created).toEqual([])
    const start = world.asked.find((a) => a.op === 'start')!
    expect(start.args['branch']).toBeUndefined()
    const text = String(start.args['text'])
    expect(text).toContain('JupyterHub codebase: there is no branch and no pull request')
    expect(text).toContain('outcome "done"')
    expect(text).not.toContain('bitbucket_write_pull_request')
    expect(result.content).toContain('on this hub codebase')
  })

  it('creates nothing when the user declines, postpones, or closes the form', async () => {
    for (const [answer, outcome] of [
      [{ submitted: true, values: { decision: 'decline', note: 'Not ours' } }, 'declined'],
      [{ submitted: true, values: { decision: 'later' } }, 'later'],
      [{ submitted: false, values: {} }, 'later'],
    ] as const) {
      const { world, propose } = harness(answer as FormAnswer)
      await propose(proposal)
      expect(world.created).toEqual([])
      expect(world.moved).toEqual([])
      expect(world.asked.some((a) => a.op === 'start')).toBe(false)
      expect(world.asked.find((a) => a.op === 'report')?.args['outcome']).toBe(outcome)
    }
  })

  it('opens the Strategy window for "create a new strategy first", and starts nothing', async () => {
    const { world, propose } = harness({ submitted: true, values: { decision: 'start', kind: 'bug', strategy: '__new' } })
    const result = await propose(proposal)
    expect(world.opened).toBe(1)
    expect(world.created).toEqual([])
    expect(result.content).toContain('call agentic_propose_work again')
  })

  it('follows a kind the user corrected: support is answered here, with its strategy in use, and no branch', async () => {
    const { world, propose } = harness({ submitted: true, values: { decision: 'start', kind: 'support', strategy: 's-new' } })
    const result = await propose(proposal)
    expect(world.created).toEqual([])
    expect(world.usedStrategy).toEqual(['s-new'])
    expect(world.asked.find((a) => a.op === 'start')?.args['kind']).toBe('support')
    expect(result.content).toContain('final steps skill "release-steps"')
  })

  it('uses a branch that already exists in Bitbucket rather than failing', async () => {
    const { world, propose } = harness({ submitted: true, values: { decision: 'start', kind: 'bug', strategy: '__none' } }, undefined, { branchExists: true })
    const result = await propose(proposal)
    expect(result.content).toContain('already exists in Bitbucket - it is used as it is')
    expect(world.asked.find((a) => a.op === 'start')?.args['strategyId']).toBeUndefined()
  })

  it('offers no strategy without a specialist, and refuses without anyone to ask or for another project', async () => {
    const plain = harness({ submitted: true, values: { decision: 'later' } }, undefined, { usable: false })
    await plain.propose(proposal)
    expect(plain.world.forms[0]!.fields.some((f) => f.name === 'strategy')).toBe(false)
    const nobody = harness(undefined)
    expect((await nobody.propose(proposal)).isError).toBe(true)
    expect(nobody.world.created).toEqual([])
    const other = harness({ submitted: true, values: { decision: 'start' } })
    expect((await other.propose({ ...proposal, key: 'OPS-1' })).content).toContain('not in the workspace\u2019s Jira project'.replace('\u2019', "'"))
  })

  it('needs a test plan for code work', async () => {
    const { propose, world } = harness({ submitted: true, values: { decision: 'start' } })
    const noTests = { ...proposal, testPlan: undefined }
    expect((await propose(noTests)).isError).toBe(true)
    expect(world.forms).toEqual([])
  })
})

describe('reporting', () => {
  it('records outcomes on the board, and an issue chat only for its own issue', async () => {
    const master = harness(undefined)
    await master.report({ key: 'pay-9', outcome: 'cannot', summary: 'Needs a schema change the skill rules out.' })
    expect(master.world.asked.at(-1)).toEqual({ op: 'report', args: { key: 'PAY-9', outcome: 'cannot', summary: 'Needs a schema change the skill rules out.' } })
    const itemChat = harness(undefined, { role: 'item', config, item: { key: 'PAY-7', summary: 'x', type: 'Bug', status: 'x', kind: 'bug', url: 'u' } })
    // An issue's own chat reports on that issue only, and cannot start other work.
    expect(itemChat.tools.propose.name).toBe('agentic_report')
    expect((await itemChat.tools.propose.execute({ key: 'PAY-9', outcome: 'done', summary: 'x' }, {} as ToolExecutionContext)).isError).toBe(true)
    // Recording changes nothing anywhere else, so it needs no approval; starting work is the form.
    expect(master.tools.report.group).toBe('always')
  })
})

describe('reading the queue', () => {
  it('classifies each issue by the configured field, resolved from its name once', async () => {
    let fieldsAsked = 0
    const jira = {
      site: () => 'https://one/',
      unassignedAccounts: async () => [],
      fields: async () => {
        fieldsAsked += 1
        return [{ id: 'customfield_10200', name: 'Request type' }]
      },
      searchWithField: async (jql: string, _limit: number, field: string | undefined) => {
        expect(jql).toContain('project = "PAY"')
        expect(field).toBe('customfield_10200')
        return [
          { key: 'PAY-1', summary: 'a', status: 'Ready for Work', type: 'Task', assignee: undefined, priority: 'High', updated: undefined, url: 'u1', fieldValue: 'Help desk' },
          { key: 'PAY-2', summary: 'b', status: 'Ready for Work', type: 'Bug', assignee: undefined, priority: undefined, updated: undefined, url: 'u2' },
        ]
      },
    } as unknown as JiraClient
    const clients = { jira: async () => jira, bitbucket: async () => ({}) as BitbucketClient }
    const first = await agenticPoll(clients, { ...config, workTypeField: 'Request type' })
    expect(first.issues.map((i) => [i.key, i.kind])).toEqual([
      ['PAY-1', 'support'],
      ['PAY-2', 'bug'],
    ])
    await agenticPoll(clients, { ...config, workTypeField: 'Request type' })
    expect(fieldsAsked).toBe(1)
  })
})

// Reported twice: "Unassigned jiras are still not picked, agentic workspace picks when it is assigned to me".
describe('unassigned issues', () => {
  type Row = { key: string; status: string; assignee?: string }
  const poll = (site: string, rows: Row[], extra: Partial<AgenticConfig> = {}): ReturnType<typeof agenticPoll> => {
    const jira = {
      site: () => site,
      // The token may not search users, so the account cannot be looked up by name.
      unassignedAccounts: () => Promise.reject(new Error('403')),
      searchWithField: async (jql: string) =>
        rows.filter((row) => {
          if (jql.includes('status in') && row.status !== 'Ready for Work') return false
          if (jql.includes('assignee is not EMPTY')) return row.assignee !== undefined && row.assignee !== 'Me'
          if (jql.includes('currentUser()') && row.assignee === 'Me') return true
          return jql.includes('assignee is EMPTY') ? row.assignee === undefined : !jql.includes('assignee')
        }).map((row) => ({ summary: 's', type: 'Task', url: 'u', ...row })),
    } as unknown as JiraClient
    return agenticPoll({ jira: async () => jira, bitbucket: async () => ({}) as BitbucketClient }, { ...config, ...extra })
  }
  it('are queued when the account standing for nobody cannot be looked up, and nobody else\'s are', async () => {
    const rows = [{ key: 'PAY-1', status: 'Ready for Work', assignee: 'Unassigned User' }, { key: 'PAY-2', status: 'Ready for Work', assignee: 'Dana' }, { key: 'PAY-3', status: 'Ready for Work' }, { key: 'PAY-4', status: 'Ready for Work', assignee: 'Me' }]
    const polled = await poll('https://a/', rows)
    expect(polled.issues.map((i) => i.key).sort()).toEqual(['PAY-1', 'PAY-3', 'PAY-4'])
    expect(polled.unassigned).toBeUndefined()
    expect((await poll('https://a/', rows, { who: 'me' })).issues.map((i) => i.key)).not.toContain('PAY-1')
  })
  it('waiting in a status that is not watched are named, with that status', async () => {
    const polled = await poll('https://b/', [{ key: 'PAY-1', status: 'Open' }, { key: 'PAY-2', status: 'Ready for Work', assignee: 'Me' }])
    expect(polled.issues.map((i) => i.key)).toEqual(['PAY-2'])
    expect(polled.unassigned).toMatchObject({ statuses: ['Open'] })
    expect(polled.unassigned?.text).toContain('Unassigned issues are in: Open (1).')
  })
  it('knows nobody by name, and keeps the extra filter when looking', () => {
    for (const name of ['Unassigned', '- Unassigned -', 'Not Assigned', 'Unassigned Issues', undefined]) expect(isNobody(name)).toBe(true)
    for (const name of ['Dana', 'Nobody Smith', 'Unassigned Work Team Lead']) expect(isNobody(name)).toBe(false)
    expect(heldByOthersJql({ ...config, extraJql: 'labels = a OR labels = b ORDER BY created' })).toContain('AND (assignee is not EMPTY AND assignee != currentUser() AND (labels = a OR labels = b)) ORDER BY priority')
  })
})

// ─── Several issues at once ──────────────────────────────────────────────────────────────

describe('issues being worked at the same time', () => {
  const item = { key: 'PAY-7', summary: 'Login fails', type: 'Bug', status: 'In Progress', kind: 'bug' as const, url: 'u' }
  function itemHarness(answers: Record<string, Record<string, unknown>> = {}) {
    const asked: { op: string; args: Record<string, unknown> }[] = []
    const channel: AgenticChannel = {
      onRequest: () => undefined,
      ask: async (op, args) => {
        asked.push({ op, args })
        return answers[op] ?? {}
      },
    }
    const tools = createAgenticTools({
      channel,
      context: () => ({ role: 'item', config, item }),
      clients: { jira: async () => ({}) as JiraClient, bitbucket: async () => ({}) as BitbucketClient },
      tester: () => false,
      strategies: async () => ({ list: [], usable: false }),
      openStrategyEditor: () => undefined,
      useStrategy: async () => undefined,
    })
    const coordinate = tools.find((t) => t.name === 'agentic_coordinate')!
    return { asked, coordinate, run: (params: Record<string, unknown>) => coordinate.execute(params, {} as ToolExecutionContext) }
  }

  it('gives an issue chat a way to claim files and settle a clash, and the master chat none', () => {
    const { coordinate } = itemHarness()
    expect(coordinate.group).toBe('always')
    expect(harness(undefined).tools.propose.name).toBe('agentic_propose_work')
    const master = createAgenticTools({
      channel: { onRequest: () => undefined, ask: async () => ({}) },
      context: () => ({ role: 'master', config }),
      clients: { jira: async () => ({}) as JiraClient, bitbucket: async () => ({}) as BitbucketClient },
      tester: () => false,
      strategies: async () => ({ list: [], usable: false }),
      openStrategyEditor: () => undefined,
      useStrategy: async () => undefined,
    })
    expect(master.map((t) => t.name)).not.toContain('agentic_coordinate')
  })

  it('a claim says who else changes the files, what they said, and what was agreed', async () => {
    const { asked, run } = itemHarness({
      claim: {
        overlaps: [
          { key: 'PAY-8', summary: 'Retry exports', branch: 'feature/PAY-8', files: [{ file: 'src/api.ts', theirChange: 'adds a retry option to fetchAll' }, { file: 'src/util.ts', theirChange: null }], talk: { status: 'agreed', terms: 'PAY-8 adds retry; PAY-7 only reads it.' } },
        ],
      },
    })
    const result = await run({ kind: 'claim', files: [{ file: 'src/api.ts', change: 'fix the session check in login()' }, { file: 'src/util.ts' }] })
    expect(asked[0]).toEqual({ op: 'claim', args: { files: [{ file: 'src/api.ts', change: 'fix the session check in login()' }, { file: 'src/util.ts', change: '' }] } })
    expect(result.content).toContain('src/api.ts: it changes - adds a retry option to fetchAll')
    expect(result.content).toContain('seen in git; it has not said how')
    expect(result.content).toContain('Already agreed: PAY-8 adds retry; PAY-7 only reads it.')
    // Nobody else changes them: go ahead, with no talk at all.
    const quiet = itemHarness({ claim: { overlaps: [] } })
    expect((await quiet.run({ kind: 'claim', files: [{ file: 'README.md', change: 'docs' }] })).content).toContain('go ahead')
  })

  it('proposes and accepts through Fire Code, and refuses what cannot be sent', async () => {
    const { asked, run } = itemHarness({ say: { delivered: true } })
    expect((await run({ kind: 'propose', to: 'pay-8', text: 'PAY-8 first; PAY-7 builds on it.', files: [{ file: 'src/api.ts' }] })).content).toContain("Sent to PAY-8's chat")
    expect(asked.at(-1)).toEqual({ op: 'say', args: { to: 'PAY-8', kind: 'propose', text: 'PAY-8 first; PAY-7 builds on it.', files: ['src/api.ts'] } })
    expect((await run({ kind: 'propose', to: 'PAY-8' })).isError).toBe(true)
    expect((await run({ kind: 'accept', to: 'PAY-7' })).isError).toBe(true)
    expect((await run({ kind: 'message', to: 'nonsense', text: 'hi' })).isError).toBe(true)
    const stuck = itemHarness({ say: { stuck: true, note: 'The user decides now. Do not change src/api.ts until they do.' } })
    expect((await stuck.run({ kind: 'propose', to: 'PAY-8', text: 'again' })).content).toContain('The user decides now')
  })

  it('tells the other chat what was written, with the one step that settles it, and never as the user', () => {
    const talk = { status: 'proposed', terms: 'PAY-8 first.', proposedBy: 'PAY-8', rounds: 1, maxRounds: 3, files: ['src/api.ts'] }
    const proposal = composeAgentMessage({ item, from: 'PAY-8', fromSummary: 'Retry exports', fromBranch: 'feature/PAY-8', kind: 'propose', text: 'PAY-8 first.', files: ['src/api.ts'], talk })
    expect(proposal.startsWith(AGENT_MESSAGE_PREFIX)).toBe(true)
    expect(isAgenticMessage(proposal)).toBe(true)
    expect(proposal).toContain('proposal 1 of at most 3')
    expect(proposal).toContain('accept them')
    const notice = composeAgentMessage({ item, from: 'PAY-8', kind: 'notice', files: ['src/api.ts'], theirIntents: [{ file: 'src/api.ts', change: 'adds retry' }], talk: { status: 'open' } })
    expect(notice).toContain('seen by Fire Code in both branches with git')
    expect(notice).toContain('`src/api.ts`: adds retry')
    expect(notice).toContain('If they cannot clash')
    expect(composeAgentMessage({ item, from: 'PAY-8', kind: 'stuck', files: ['src/api.ts'], talk: { status: 'stuck' } })).toContain('Do not change those files')
    // The work order asks for a claim before the first change.
    expect(composeWorkOrder({ item, config, kind: 'bug', branch: 'b', base: 'main', assessment: 'a', plan: 'p', tester: false })).toContain('agentic_coordinate with kind "claim"')
  })
})

describe('the readiness check before Turn On', () => {
  function deps(overrides: { statuses?: string[]; head?: string | undefined; model?: { ok: boolean; detail: string }; skill?: string | undefined; usable?: boolean; search?: (jql: string) => unknown[] } = {}) {
    const jira = {
      currentUser: async () => 'A Person',
      project: async () => ({ name: 'Payments', issueTypes: [] }),
      projectStatuses: async () => overrides.statuses ?? ['Ready for Work', 'Triaged "now"', 'In Progress', 'In Review'],
      fields: async () => [],
      site: () => 'https://two/',
      unassignedAccounts: async () => [],
      searchWithField: async (jql: string) => overrides.search?.(jql) ?? [],
    } as unknown as JiraClient
    const bitbucket = {
      currentUser: async () => 'a.person',
      defaultBranch: async () => 'main',
      branchHead: async () => ('head' in overrides ? overrides.head : 'abc123'),
    } as unknown as BitbucketClient
    return {
      clients: { jira: async () => jira, bitbucket: async () => bitbucket },
      skillProblem: async () => overrides.skill,
      strategies: async () => ({ list: [{ id: 's-bug', name: 'Fix' }, { id: 's-support', name: 'Answer' }], usable: overrides.usable !== false }),
      model: async () => overrides.model ?? { ok: true, detail: 'Gateway · glm answers.' },
    }
  }

  it('checks no Bitbucket for a JupyterHub codebase', async () => {
    const result = await verifyAgenticSetup(deps(), { ...config, hub: true })
    expect(result.ok).toBe(true)
    expect(result.checks.map((c) => c.id)).not.toContain('bitbucket')
    expect(result.checks.map((c) => c.id)).not.toContain('repo')
  })

  it('passes when everything the workspace needs is in place', async () => {
    const result = await verifyAgenticSetup(deps(), config)
    expect(result.checks.filter((c) => !c.ok)).toEqual([])
    expect(result.ok).toBe(true)
    expect(result.checks.map((c) => c.id)).toEqual(['jira', 'jiraProject', 'statuses', 'moves', 'field', 'jql', 'bitbucket', 'repo', 'projectSkill', 'finalSkill', 'strategies', 'model'])
  })

  it('says what keeps unassigned issues out of the queue', async () => {
    const query = async (search: (jql: string) => unknown[]): Promise<string> =>
      (await verifyAgenticSetup(deps({ search }), config)).checks.find((c) => c.id === 'jql')!.detail
    const at = (status: string, assignee?: string): unknown => ({ key: 'PAY-1', status, assignee })
    expect(await query((jql) => (jql.includes('EMPTY') ? [at('Ready for Work')] : []))).toContain('Unassigned: 1.')
    const elsewhere = await query((jql) => (jql.includes('status in') ? (jql.includes('assignee') ? [] : [at('Ready for Work', 'Triage Team')]) : [at('Open'), at('Open')]))
    expect(elsewhere).toContain('Unassigned issues are in: Open (2).')
    expect(elsewhere).toContain('assigned to: Triage Team (1)')
    const filtered = await verifyAgenticSetup(deps({ search: (jql) => (jql.includes('labels') ? [] : [at('Ready for Work')]) }), { ...config, extraJql: 'labels = agent' })
    expect(filtered.checks.find((c) => c.id === 'jql')!.detail).toContain('No unassigned issue passes the extra JQL')
  })

  it('names each thing that would fail later: a status, the base branch, a skill, the strategies, the model', async () => {
    const bad = async (o: Parameters<typeof deps>[0], id: string): Promise<string> => {
      const result = await verifyAgenticSetup(deps(o), config)
      expect(result.ok).toBe(false)
      return result.checks.find((c) => c.id === id)!.detail
    }
    expect(await bad({ statuses: ['Ready for Work', 'Triaged "now"', 'Doing'] }, 'moves')).toContain('"In Progress"')
    expect(await bad({ head: undefined }, 'repo')).toContain('no branch "main"')
    expect(await bad({ skill: 'No skill called "x".' }, 'projectSkill')).toContain('No skill called')
    expect(await bad({ usable: false }, 'strategies')).toContain('none is set up')
    expect(await bad({ model: { ok: false, detail: 'Gateway · glm: 401' } }, 'model')).toContain('401')
  })
})

describe('two workspaces watching one project', () => {
  it('claims an unassigned issue for the user before anything starts, and leaves one somebody else took', async () => {
    const free = harness({ submitted: true, values: { decision: 'start', kind: 'bug', strategy: '__none' } })
    await free.propose(proposal)
    expect(free.world.assigned).toEqual(['PAY-9:a.person'])
    // An account called "Unassigned" is nobody: some Jira sites allow no empty assignee.
    const placeholder = harness({ submitted: true, values: { decision: 'start', kind: 'bug', strategy: '__none' } }, { role: 'master', config }, { issue: { assignee: 'Unassigned' } })
    await placeholder.propose(proposal)
    expect(placeholder.world.assigned).toEqual(['PAY-9:a.person'])
    const taken = harness({ submitted: true, values: { decision: 'start', kind: 'bug' } }, { role: 'master', config }, { issue: { status: 'In Progress', assignee: 'Someone Else' } })
    const result = await taken.propose(proposal)
    expect(result.content).toContain('Nothing was started')
    expect(taken.world.created).toEqual([])
    expect(taken.world.asked.find((a) => a.op === 'report')?.args['outcome']).toBe('taken')
  })

  it('offers to start after overlapping work is merged, and records the wait', async () => {
    const context: AgenticContext = { role: 'master', config, inflight: [{ key: 'PAY-7', summary: 'Login', branch: 'bugfix/PAY-7', files: ['src/refunds.ts'] }] }
    const { world, propose } = harness({ submitted: true, values: { decision: 'after:PAY-7', kind: 'bug' } }, context)
    await propose({ ...proposal, plan: 'Round half-up in src/refunds.ts' })
    const decision = world.forms[0]!.fields.find((f) => f.name === 'decision')!
    expect(decision.defaultValue).toBe('after:PAY-7')
    expect(world.created).toEqual([])
    expect(world.asked.find((a) => a.op === 'report')?.args).toMatchObject({ outcome: 'waiting', waitsFor: 'PAY-7' })
  })
})

describe('the statuses offered in the settings', () => {
  const all = ['Done', 'In Progress', 'Ready for Work', 'Waiting']
  const jira = (project: () => Promise<string[]>) => ({ projectStatuses: project, allStatuses: async () => all }) as unknown as JiraClient

  it('offers the project’s own, else every Jira status with the reason - never an empty list', async () => {
    expect(await statusesFor(jira(async () => ['Ready for Work', 'In Progress']), 'pay')).toEqual({ list: ['Ready for Work', 'In Progress'], from: 'project' })
    expect(await statusesFor(jira(async () => []), undefined)).toEqual({ list: all, from: 'all' })
    const refused = await statusesFor(jira(async () => { throw new AtlassianError('Jira refused reading the statuses of PAY (403)') }), 'PAY')
    expect(refused).toMatchObject({ list: all, from: 'all' })
    expect(refused.problem).toContain('403')
    expect((await statusesFor(jira(async () => []), 'PAY')).problem).toContain('no statuses for PAY')
  })

  it('the settings window gets them, and where they came from', async () => {
    const client = {
      currentUser: async () => 'A Person',
      projects: async () => [{ key: 'PAY', name: 'Payments' }],
      project: async () => ({ name: 'Payments', issueTypes: [] }),
      projectStatuses: async () => {
        throw new AtlassianError('not allowed')
      },
      allStatuses: async () => all,
      fields: async () => [],
    } as unknown as JiraClient
    const out = await agenticSetup({ jira: async () => client, bitbucket: async () => { throw new Error('no bitbucket here') } }, { jiraProject: 'PAY' })
    expect(out['statuses']).toEqual(all)
    expect(out['statusesFrom']).toBe('all')
    expect(String(out['statusesProblem'])).toContain('not allowed')
  })
})
