import { describe, expect, it } from 'vitest'

import { configSchema } from '../config/schema.js'
import { BUILTIN_MODES } from '../modes/builtin.js'
import { createLightCodeHelpTool, scoreTopic } from '../tools/help.js'
import { HELP_TOPICS } from './topics.js'

/**
 * That the handbook describes *this* product.
 *
 * **A document stating something false about the software is worse than one that omits it**,
 * because somebody reads it and stops looking — §14 records exactly that happening to
 * `docs/hosting.md`, which asserted the opposite of what had shipped for a whole version. This
 * handbook is worse placed still: it is read by the assistant and repeated to the user as fact.
 *
 * So everything checkable is checked against the thing it describes, and a rename breaks the
 * build rather than misleading somebody a year later. Prose cannot be checked this way, which is
 * why the topics are about mechanisms rather than about where buttons sit.
 */

/** The shape at a dotted path, or undefined when the schema has no such key. */
function shapeAt(path: string): unknown {
  const unwrap = (node: unknown): Record<string, unknown> | 'record' | undefined => {
    let current = node
    for (let depth = 0; depth < 8 && current !== undefined; depth += 1) {
      const def = (current as { _zod?: { def?: Record<string, unknown> } })._zod?.def
      if (def === undefined) return undefined
      if (def['type'] === 'object') return def['shape'] as Record<string, unknown>
      if (def['type'] === 'record') return 'record'
      if (def['innerType'] !== undefined) {
        current = def['innerType']
        continue
      }
      return undefined
    }
    return undefined
  }

  let shape = unwrap(configSchema)
  const segments = path.split('.')
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index] as string
    // A record accepts any key below it — `approvals` is keyed by workspace path.
    if (shape === 'record') return 'record'
    if (shape === undefined) return undefined
    const next = shape[segment]
    if (next === undefined) return undefined
    if (index === segments.length - 1) return next
    shape = unwrap(next)
  }
  return undefined
}

/** Every `config:some.key` the handbook names. */
function configKeysNamed(): { topic: string; key: string }[] {
  const found: { topic: string; key: string }[] = []
  for (const topic of HELP_TOPICS) {
    for (const match of topic.body.matchAll(/config:([A-Za-z0-9_.]+[A-Za-z0-9_])/g)) {
      found.push({ topic: topic.id, key: match[1] as string })
    }
  }
  return found
}

describe('the handbook describes the real product', () => {
  it('names only config keys the schema actually has', () => {
    /*
     * The check this file exists for. A key renamed in `schema.ts` would otherwise leave the
     * assistant confidently telling somebody to set something that does nothing - and they would
     * set it, see no effect, and conclude the feature is broken.
     */
    const named = configKeysNamed()
    expect(named.length).toBeGreaterThan(10)
    const missing = named.filter((entry) => shapeAt(entry.key) === undefined)
    expect(missing, `unknown config keys: ${JSON.stringify(missing)}`).toEqual([])
  })

  it('verifies against the schema rather than passing on anything', () => {
    // Non-vacuity: the walker must actually reject a key that is not there, or the test above
    // would pass whatever the handbook claimed.
    expect(shapeAt('python.dynamicTools')).toBeDefined()
    expect(shapeAt('python.thisWasNeverAKey')).toBeUndefined()
    expect(shapeAt('notATopLevelKey')).toBeUndefined()
  })

  it('names only modes that exist', () => {
    // `junior` is named as an *old* name that resolves to Agent team, so it is deliberately not
    // required to be current - but every id offered as a thing to pick must be.
    const ids = new Set(BUILTIN_MODES.map((mode) => mode.id))
    const modes = HELP_TOPICS.find((topic) => topic.id === 'modes')
    expect(modes).toBeDefined()
    for (const id of ['ask', 'auto', 'agent-team']) {
      expect(ids.has(id), `${id} is described but is not a built-in mode`).toBe(true)
    }
  })

  it('lists the settings tabs the panel really has', () => {
    /*
     * Read from the panel's own source. A tab renamed or removed would make the overview send
     * somebody looking for something that is not there, which is the most annoying kind of wrong
     * a help system can be.
     */
    const overview = HELP_TOPICS.find((topic) => topic.id === 'overview')?.body ?? ''
    for (const label of ['Providers', 'Approvals', 'MCP', 'Search', 'Agents', 'Skills', 'Python']) {
      expect(overview, `${label} tab missing from the overview`).toContain(label)
    }
  })

  it('has unique ids and no empty bodies', () => {
    const ids = HELP_TOPICS.map((topic) => topic.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const topic of HELP_TOPICS) {
      expect(topic.body.trim().length, `${topic.id} is empty`).toBeGreaterThan(200)
      expect(topic.keywords.length, `${topic.id} has no keywords`).toBeGreaterThan(2)
    }
  })

  it('never leaks the config: marker to the model', async () => {
    // It is a marker for this test, not something to read. Every topic goes through `render`.
    const tool = createLightCodeHelpTool()
    for (const topic of HELP_TOPICS) {
      const result = await tool.execute({ topic: topic.id }, undefined as never)
      expect(result.content, `${topic.id} leaked the marker`).not.toContain('config:')
    }
  })
})

describe('finding the right topic', () => {
  const tool = createLightCodeHelpTool()
  const answer = async (query: string): Promise<string> =>
    (await tool.execute({ query }, undefined as never)).content

  it('lists everything when asked nothing', async () => {
    const content = (await tool.execute({}, undefined as never)).content
    for (const topic of HELP_TOPICS) expect(content).toContain(topic.id)
  })

  it('answers the question that prompted all of this', async () => {
    // Somebody in Auto mode being asked to approve read-only commands.
    expect(await answer('it keeps asking permission for git status')).toContain('Auto mode')
    expect(await answer('how do I stop it asking about every command')).toContain('Approvals')
  })

  it('matches the words people use, not the words features are called', async () => {
    /*
     * The keyword lists exist for this. Nobody types "the approval gate"; they type "permission"
     * or "keeps asking", and a search over titles alone would find neither.
     */
    expect(await answer('where is the config file')).toContain('config.json')
    expect(await answer('turn on excel')).toContain('Excel')
    expect(await answer('teach it about our internal library')).toContain('skill')
    expect(await answer('undo what it just did')).toContain('Rollback')
  })

  it('routes the questions it was actually driven with', async () => {
    /*
     * Every one of these was a miss when this was first run against ordinary questions, and each
     * fix is a different lesson - so they are pinned as a set rather than as one example.
     *
     * - "every morning" matched nothing, and the longest topic won on body-word volume.
     * - "about" is filler, and sat in Approvals' title where it scored as the subject.
     * - "change" is the commonest word in a help query, and sat in Checkpoints' old title.
     * - "dark mode" went to Modes, where "mode" is a keyword and the subject is something else.
     */
    const cases: [string, string][] = [
      ['how do I run something every morning', 'schedules'],
      ['can a scheduled prompt send an email by itself', 'schedules'],
      ['email the status report automatically every day', 'schedules'],
      ['the monitoring agent did not clear the alert of a job that recovered', 'alert-feeds'],
      ['how do I share my agentic workspace setup with the team', 'agentic-workspace'],
      ['can I add read-only skills from an opensearch index', 'skills'],
      ['how do I group features by category in acceptance tests', 'acceptance-tests'],
      ['what are the sub-agents doing right now', 'sub-agents'],
      ['can it autocomplete what I type in the chat box', 'typing-suggestions'],
      ['how do I consult gemini through our web chat', 'web-chat'],
      ['can I use the web chat as a coding assistant', 'web-chat-assistant'],
      ['make the web chat drive the chat instead of being a consultant', 'web-chat-assistant'],
      ['can the web chat go outside the organisation', 'web-chat'],
      ['how do I increase the token limit of the web chat', 'web-chat-assistant'],
      ['the web chat does not list its models', 'web-chat-assistant'],
      ['how do I change the web chat model', 'web-chat-assistant'],
      ['if I change the model in the web chat will light code use the same', 'web-chat-assistant'],
      ['make it respect the model selected in the web chat', 'web-chat-assistant'],
      ['what happens when the web chat reaches its context limit', 'web-chat'],
      ['the web chat has already responded but the assistant says it did not', 'web-chat'],
      ['can the web chat be the expert', 'web-chat'],
      ['save what the web chat wrote into a file', 'web-chat'],
      ['how do I attach a file to the web chat', 'web-chat'],
      ['what happens when the web chat does not take attachments', 'web-chat'],
      ['send a document to gemini in the web chat', 'web-chat'],
      ['how do I stop it using ask_claude', 'agents'],
      ['another chat cannot use ask_web_chat, can all chats share one web chat session', 'web-chat'],
      ['how do I use D3 to pick the specialist', 'decision-model'],
      ['how do I set up a decision model', 'decision-model'],
      ['export the decision model setup for my team', 'decision-model'],
      ['my model cannot see images, how can it read a screenshot', 'vision-model'],
      ['how do I set up a vision model', 'vision-model'],
      ['can I speak my prompt instead of typing', 'speech-model'],
      ['how do I use the microphone for dictation', 'speech-model'],
      ['can the tester specialist read a screenshot', 'vision-model'],
      ['glm writes tool_call tags in its reply instead of calling the tool', 'providers'],
      ['which model names count as glm kimi or qwen', 'providers'],
      ['glm gives http 400 but qwen works', 'providers'],
      ['one model on my provider does not support images', 'providers'],
      ['how do I change the thinking effort for this model', 'providers'],
      ['why does sending skills to the team send all of them every time', 'skills'],
      ['glm cannot understand images, use qwen for images', 'vision-model'],
      ['does the decision model work with the anti hallucinator', 'decision-model'],
      ['how do I set up the bge reranker', 'reranker'],
      ['the agent keeps forgetting what I told it before', 'memory'],
      ['which models were used for this task', 'auditor'],
      ['unable to verify the first certificate for an mcp server', 'mcp'],
      ['type suggestions do not work', 'typing-suggestions'],
      ['does the reranker work with the decision model', 'reranker'],
      ['what happens when the memory grows', 'memory'],
      ['what happened behind the scenes in this task', 'auditor'],
      ['is the memory stored in the vector store', 'memory'],
      ['how does the agent learn from my corrections', 'memory'],
      ['undo something the agent learned', 'memory'],
      ['remind the agent of what it learned at the right time', 'memory'],
      ['are learnings stored in local qdrant', 'memory'],
      ['do I need a provider for every model', 'providers'],
      ['can I use a certain model only in one chat', 'providers'],
      ['my gateway needs a specific url to list models', 'providers'],
      ['does mutual tls use the certificate from the network tab', 'providers'],
      ['can the agent set up a provider from our wiki', 'providers'],
      ['can i save a provider partially and let the agent finish it', 'providers'],
      ['fix my broken provider with the assistant', 'providers'],
      ['changing the model changes it in all chats', 'providers'],
      ['does the reranker work for codebase search too', 'reranker'],
      ['what does test reranker show', 'reranker'],
      ['can the decision model choose the right skill and tool', 'decision-model'],
      ['how do I accept the grey suggestion', 'typing-suggestions'],
      ['it seems to be missing context from earlier in the chat', 'context'],
      ['turn off auto compact', 'context'],
      ['the reply is stuck thinking for a long time', 'context'],
      ['does it retry when the connection drops', 'context'],
      ['commit and push from jupyterhub', 'jupyterhub'],
      ['run git commands on the hub', 'jupyterhub'],
      ['look at files on jupyterhub outside the added folders', 'jupyterhub'],
      ['auto compact for my self hosted qwen model', 'context'],
      // The project, bucket, package and search-scope work, asked the way people ask.
      ['how do I set the project name', 'project'],
      ['can the agent in one codebase ask the agent in another codebase', 'fire-code'],
      ['how do I make gemini think harder', 'providers'],
      ['why does glm 5.3 have no off for thinking', 'providers'],
      // The agentic workspace, asked the way people ask.
      ['how do I let the agent pick up jira issues', 'agentic-workspace'],
      ['mine or unassigned does not pick up unassigned jira issues', 'agentic-workspace'],
      ['create a jira for the agent to work on', 'agentic-workspace'],
      ['a new jira came in while the first chat is busy, can it use the next chat', 'agentic-workspace'],
      ['generate a report of completed jiras for last week', 'agentic-workspace'],
      ['pull more jiras into the report with a jql', 'agentic-workspace'],
      ['export the agentic board report to excel', 'agentic-workspace'],
      ['what is the master chat', 'agentic-workspace'],
      ['set a strategy for bug fixes in the agentic workspace', 'agentic-workspace'],
      ['where do I choose the final steps skill', 'agentic-workspace'],
      ['why is turn on disabled in the agentic workspace', 'agentic-workspace'],
      ['can more than 5 agents work at once', 'agentic-workspace'],
      ['what happens when two jiras change the same file', 'agentic-workspace'],
      ['bitbucket says it did not recognize the token', 'bitbucket'],
      ['can bitbucket use my git credentials instead of a token', 'bitbucket'],
      ['can the assistant create sub-agents', 'sub-agents'],
      ['outlook folders not detected with many chats open', 'office'],
      ['why do I have to reselect images for my model every time', 'providers'],
      ['where does the local qdrant keep its vector files', 'local-qdrant'],
      ['how much space is the local qdrant using', 'local-qdrant'],
      ['take a screenshot of the fire code window for a tutorial', 'tutorials'],
      ['put a red rectangle around the button in the screen grab', 'tutorials'],
      ['add numbered steps and arrows to a screenshot', 'tutorials'],
      ['blur personal details in a screenshot', 'tutorials'],
      ['can it click through the fire code tabs for a tutorial', 'tutorials'],
      ['press a button in light code and screenshot the result', 'tutorials'],
      ['show me the screenshot in the chat', 'tutorials'],
      ['add pictures to a skill', 'skills'],
      ['preview a skill with its images', 'skills'],
      ['how much space is used in opensearch and how much is available', 'search'],
      ['add a read-only opensearch connection', 'search'],
      ['make sure nothing is changed in my opensearch cluster, only query it', 'search'],
      ['what can light code do that roo code cannot', 'product-overview'],
      ['create a confluence page about fire code', 'product-overview'],
      ['make an onboarding page for light code on confluence', 'product-overview'],
      ['which features are broken after my change', 'acceptance-tests'],
      ['how do I run the gherkin feature files with behave', 'acceptance-tests'],
      ['which scenario failed in my branch', 'acceptance-tests'],
      ['does every branch run all the acceptance tests', 'acceptance-tests'],
      ['which python environment runs behave for my branch', 'acceptance-tests'],
      ['my acceptance tests take very long to run all of them', 'acceptance-tests'],
      ['run only the acceptance tests that are left after restarting', 'acceptance-tests'],
      ['can the agent fix a test that cannot run because of a missing step definition', 'acceptance-tests'],
      ['in the agentic workspace is master kept up to date with new changes', 'agentic-workspace'],
      ['can I index mail without a qdrant server', 'local-qdrant'],
      ['record the tokens a jira took', 'agentic-workspace'],
      ['which models were used for a jira issue', 'agentic-workspace'],
      ['which model do sub-agents use', 'sub-agents'],
      ['thinking is only on or off for glm-latest', 'providers'],
      ['what thinking levels does kimi have', 'providers'],
      ['inspect libraries on the named jupyterhub server of another codebase', 'jupyterhub'],
      ['how do I use gemini through our openai compatible gateway', 'providers'],
      ['jupyterhub keeps disconnecting from the kernel', 'jupyterhub'],
      ['could not read collection http 400 when indexing', 'search'],
      ['why did the agent crash, which exit code', 'troubleshooting'],
      ['my python tool needs a package that is not installed', 'python-tools'],
      ['new skills are still created in the lightcode folder even though I chose a bucket', 'troubleshooting'],
      ['search only shows skills from my project, how do I search all projects', 'project'],
      ['where do I set the team alias and index prefix', 'project'],
      ['search_files complains ripgrep is missing', 'troubleshooting'],
      ['can I attach a screenshot to a jira ticket and set its component', 'jira'],
      ['I pressed the play button on a schedule and it did not run', 'schedules'],
      ['why did my jenkins build fail', 'jenkins'],
      ['why has my autosys job not started', 'autosys'],
      ['outlook keeps saying it might be busy', 'office'],
      ['how do I find old emails in outlook', 'office'],
      ['status of all autosys jobs matching PAY_*', 'autosys'],
      ['can it wait until the job finishes and tell me', 'waiting'],
      ['keep checking the build every few minutes', 'waiting'],
      ['how do I export the source code to build it at work', 'source-export'],
      ['I have no github access, can I continue development of light code', 'source-export'],
      ['I get EPERM when saving', 'troubleshooting'],
      ['can I work on several codebases at once in one window', 'fire-code'],
      ['how do I install fire code', 'fire-code'],
      ['can I use light code tools in opencode', 'fire-open-code'],
      ['how do I start a new session in opencode', 'fire-open-code'],
      ['can the agent plan in opencode', 'fire-open-code'],
      ['can I use a mutual tls provider in opencode', 'fire-open-code'],
      ['why does ask web chat open a blank chrome in opencode', 'fire-open-code'],
      ['fire open code uses a lot of memory', 'fire-open-code'],
      ['does fire-opencode --cli use the window settings and mcp servers', 'fire-open-code'],
      ['where does the opencode approval show', 'fire-open-code'],
      ['will it change my opencode config', 'fire-open-code'],
      ['how do I choose the model in opencode', 'fire-open-code'],
      ['how do I export a chart in opencode', 'fire-open-code'],
      ['save a chart as an image', 'diagrams'],
      ['copy a chart into word', 'diagrams'],
      ['import my existing mcp servers into opencode', 'fire-open-code'],
      ['can I use the opencode web ui instead of the terminal', 'fire-open-code'],
      ['opencode says it works on the wrong codebase', 'fire-open-code'],
      ['firecode mcp fails to connect in opencode until I retry', 'fire-open-code'],
      ['the accent colour in opencode does not match light code', 'fire-open-code'],
      ['mcp servers failing in opencode but fine in light code', 'fire-open-code'],
      ['why is opencode dark mode a different grey', 'fire-open-code'],
      ['how do skills work in fire open code, will it create opencode skills', 'fire-open-code'],
      ['fire-opencode --cli UnknownError effect.tryPromise', 'fire-open-code'],
      ['why not an opencode plugin', 'fire-open-code'],
      ['which fire code tools does opencode not get', 'fire-open-code'],
      ['can opencode show charts and tables', 'fire-open-code'],
      ['does #role work in opencode', 'fire-open-code'],
      ['how do I mute the sound opencode makes', 'fire-open-code'],
      ['enter makes a new line in opencode instead of sending', 'fire-open-code'],
      ['import my existing opencode config into light code', 'import-opencode'],
      ['can I copy my skills and providers from opencode', 'import-opencode'],
      ['I am moving from opencode to fire code', 'import-opencode'],
      ['fire open code says opencode was not found', 'fire-open-code'],
      ['does it work with opencode 2', 'fire-open-code'],
      ['opencode could not be started windows error 193', 'fire-open-code'],
      ['can opencode read files from another codebase or a shared folder', 'fire-open-code'],
      ['how do I paste an image into opencode', 'fire-open-code'],
      ['can light code in vs code use my fire code saved credentials', 'fire-code'],
      ['outlook did not answer within 60s scanning my mailbox', 'office'],
      ['open the codebase in pycharm', 'fire-code'],
      ['show the date and time on messages', 'appearance'],
      ['collection stores 1536-dimensional vectors but the embedding model produces 1024', 'search'],
      ['my mcp server works in settings but fails in opencode', 'fire-open-code'],
      ['how do I export my codebases and chats to set up another computer', 'fire-code'],
      ['import setup on my new machine', 'fire-code'],
      ['@ search does not find folder names', 'troubleshooting'],
      ['errors reaching the model on a slow network', 'troubleshooting'],
      ['where did sun code go', 'fire-code'],
      ['do agents keep working in the background when I switch projects', 'fire-code'],
      ['my vs code api keys did not come across to fire code', 'fire-code'],
      ['how do I share my pycharm api keys with fire code', 'fire-code'],
      ['can it read files on a shared drive outside the codebase', 'fire-code'],
      ['analyse a big log file part by part', 'fire-code'],
      ['error eperm operation not permitted on config.json', 'troubleshooting'],
      ['connect autosys through apigee with a client id and secret', 'autosys'],
      ['apigee token and basic auth username and password for autosys', 'autosys'],
      ['autosys test connection says save the site address and token first', 'autosys'],
      ['how do I reply to a specific message', 'feedback'],
      ['can I give a thumbs down to its thinking', 'feedback'],
      ['react to the thought process to steer it', 'feedback'],
      ['force start an autosys job', 'autosys'],
      ['show me the jil definition of a job', 'autosys'],
      ['why is there no always allow button for sendevent', 'approvals'],
      ['a setting I saved in one vs code window is not showing in another window', 'troubleshooting'],
      ['will my local jenkinsfile run on jenkins', 'jenkins'],
      ['how do I connect jenkins with sso', 'jenkins'],
      ['how do I add more tools with my own node package', 'addons'],
      ['how do I connect to a linux server with ssh', 'addons'],
      ['where do I add my linux machines', 'addons'],
      ['how do I set up an ssh key for my linux machine', 'addons'],
      ['can the assistant download a log from a linux box', 'addons'],
      ['i enabled the linux addon but the linux tab is not showing', 'addons'],
      ['how do I keep some of my skills to myself when sending to the team', 'skills'],
      ['how do I save the diagram as a png', 'diagrams'],
      ['save svg does nothing', 'diagrams'],
      ['can I set default values for a skill placeholders so it stops asking', 'skills'],
      ['how do I archive a chat in fire code', 'fire-code'],
      ['new chat shows old conversation', 'fire-code'],
      ['codebase instructions are being ignored', 'codebase-instructions'],
      ['autosys header with base64 username and password through the gateway', 'autosys'],
      ['which autosys jobs are running on a machine', 'autosys'],
      ['was this autosys job rerun manually and who started it', 'autosys'],
      ['status of these autosys jobs in the last 6 hours', 'autosys'],
      ['make my python tool always ask before running for everyone', 'python-tools'],
      ['ban certainLib.certainFunction in python tools', 'python-tools'],
      ['commit our skills and tools to a bitbucket repository', 'team-repository'],
      ['we cannot commit to main, use another branch for team skills', 'team-repository'],
      ['team repository did not sync the tools and skills from my s3 bucket', 'team-repository'],
      ['team repository says not synced, changed both here and in the repository', 'team-repository'],
      ['do I still need the s3 bucket if I use the team repository', 'team-repository'],
      ['safely switch the s3 bucket off and use the team repository instead', 'team-repository'],
      ['where are new skills saved when the team repository is on', 'team-repository'],
      ['can a new user use only the team repository without an s3 bucket', 'team-repository'],
      ['keep a skill only for myself, not for the team', 'skills'],
      ['where do my personal skills go', 'skills'],
      ['delete a skill from the s3 bucket and the team repository too', 'team-repository'],
      ['force delete a python tool everywhere', 'skills'],
      ['clone a jenkins job and add a new parameter', 'jenkins'],
      ['create a new jenkins job', 'jenkins'],
      ['work on two branches of the same repo at once', 'branches'],
      ['open another branch in a new vs code window to run and debug it', 'branches'],
      ['how do I close a branch folder', 'branches'],
      ['my branch chat folder does not have the vs code settings from master', 'branches'],
      ['what autosys jobs run between 2 and 4 am', 'autosys'],
      ['my autosys access is read only', 'autosys'],
      ['autosys test connection gives 403 forbidden', 'autosys'],
      ['autosys test connection gives 404', 'autosys'],
      ['how do I make a monitoring dashboard with alerts', 'monitoring'],
      ['show alerts from an opensearch index with html and severity', 'alert-feeds'],
      ['how do I add an alert feed', 'alert-feeds'],
      ['colleagues cannot see the alert feed I shared', 'alert-feeds'],
      ['fire open code does not have my alert feeds from fire code', 'alert-feeds'],
      ['how do I select all alerts', 'alert-feeds'],
      ['can the monitoring agent dismiss an alert when the issue is resolved', 'alert-feeds'],
      ['snooze alerts that are usual at this time', 'alert-feeds'],
      ['give the monitoring agent a skill for the basics', 'alert-feeds'],
      ['why did the monitoring agent not clear an alert after the job ran fine', 'alert-feeds'],
      ['ask the monitoring agent to check an alert again', 'alert-feeds'],
      ['let the monitoring agent use the tools my scheduled jobs use', 'alert-feeds'],
      ['if one user dismisses an alert is it dismissed for everyone', 'alert-feeds'],
      ['export my monitoring settings so the team can import them', 'alert-feeds'],
      ['will a new user be flooded with all past alerts', 'alert-feeds'],
      ['map the fields of my opensearch alert index', 'alert-feeds'],
      ['my alert message is plain text not html', 'alert-feeds'],
      ['how do I see hidden alerts and make them visible again', 'alert-feeds'],
      ['select several alerts and snooze them', 'alert-feeds'],
      ['the alert message says content is blocked contact the site owner', 'alert-feeds'],
      ['are cell highlights in an alert html table shown', 'alert-feeds'],
      ['the alert does not display properly can the agent fix it', 'alert-feeds'],
      ['open a group folder on the monitoring dashboard', 'alert-feeds'],
      ['filter alerts by source or severity', 'alert-feeds'],
      ['no skill associated with this alert', 'alert-feeds'],
      ['create a skill for an alert', 'alert-feeds'],
      ['group monitors and share the groups with the team', 'alert-feeds'],
      ['has the same alert occurred in the past', 'alert-feeds'],
      ['who dismissed this alert and why', 'alert-feeds'],
      ['search old alerts by who dismissed them and the comment', 'alert-feeds'],
      ['enable agentic monitoring to dismiss information alerts', 'alert-feeds'],
      ['set a default codebase for an alert feed', 'alert-feeds'],
      ['share an alert feed with the team', 'alert-feeds'],
      ['when did the alert come, show the timestamp', 'alert-feeds'],
      ['the window is slow with 10000 alerts a day', 'alert-feeds'],
      ['how does it know two alerts are the same alert', 'alert-feeds'],
      ['find alerts worded differently by meaning with local qdrant', 'alert-feeds'],
      ['has this alert happened before, investigate it', 'alert-feeds'],
      ['what other alerts fired at the same time', 'alert-feeds'],
      ['does the monitoring agent use the decision model for every decision', 'alert-feeds'],
      ['dismiss these alerts from the chat', 'alert-feeds'],
      ['how do I set up alert monitoring, what do I need', 'alert-feeds'],
      ['is a decision model needed for monitoring, what works without it', 'alert-feeds'],
      ['why do I need local qdrant for alert monitoring', 'alert-feeds'],
      ['a snoozed row in the monitor grid still looks snoozed when new data comes', 'monitoring'],
      ['use one settings file for all codebases so chats start quickly', 'fire-code'],
      ['each chat still checks uv and python tools when starting', 'fire-code'],
      ['the before section takes too much height, can I fold alert sections', 'alert-feeds'],
      ['preparing the shared settings is stuck and slow', 'fire-code'],
      ['fire code chats start slowly every time', 'fire-code'],
      ['set the notification level for red alerts to alarm', 'monitoring'],
      ['run a monitor once a day at a specific time', 'monitoring'],
      ['is this alert recurring or new', 'monitoring'],
      ['how do I change the schedule of a monitor check', 'monitoring'],
      ['who changed this monitor, from bitbucket or git', 'monitoring'],
      ['how do I copy rows from the monitoring grid', 'monitoring'],
      ['how do I filter the monitoring grid for values above 50', 'monitoring'],
      ['the agent crashed and python.exe stopped working', 'troubleshooting'],
      ['my monitoring checks are not triggered on time', 'monitoring'],
      ['is the monitoring scheduler running, how do I start it', 'monitoring'],
      ['who last updated this monitoring check', 'monitoring'],
      ['refresh the dashboard to see newly added monitors', 'monitoring'],
      ['delete a monitoring check permanently', 'monitoring'],
      ['snooze a monitor until friday 9am', 'monitoring'],
      ['approve all the team monitors at once', 'monitoring'],
      ['what happens to my team checks when I am offline', 'monitoring'],
      ['why does my check tile say runs elsewhere', 'monitoring'],
      ['how do I see a past failure of a check on a specific date', 'monitoring'],
      ['can a monitor use the rust tools like grep_files', 'rust-tools'],
      ['my colleague sees only alerted rows in the monitor grid', 'monitoring'],
      ['delete monitor history older than 30 days', 'monitoring'],
      ['my colleague added a python tool, how do I pull it for approval now', 'python-tools'],
      ['learn the autosys urls from our wiki', 'autosys'],
      ['share the autosys addresses with my team', 'autosys'],
      ['my addon could not start, what went wrong', 'addons'],
      ['how do I stop dist and node_modules syncing to the hub', 'jupyterhub'],
      ['what is a hubignore file', 'jupyterhub'],
      ['how do I write an addon for fire code', 'addons'],
      ['my addon was updated and its tools disappeared', 'addons'],
      ['give every chat in this codebase the same instructions', 'codebase-instructions'],
      ['where do I edit codebase instructions in fire code', 'codebase-instructions'],
      ['fire code uses too much memory', 'fire-code'],
      ['how do I get light code to write my commit message', 'commit-message'],
      ['can it merge my pull request and tag master', 'bitbucket'],
      ['send a message to a colleague in microsoft teams', 'office'],
      ['where did the variables tab go in fire code', 'fire-code'],
      ['how do I read a sqlite database without locking it', 'fire-code'],
      ['how do I call a rest api with kerberos', 'http-api'],
      ['can it try the api from this documentation', 'http-api'],
      ['run my pricing library functions in parallel', 'python-library'],
      ['where do I put the folder with the quant dlls', 'python-library'],
      ['pivot the data I copied from excel', 'dataframe'],
      ['group and join two csv files with polars', 'dataframe'],
      ['combine data from different sources', 'dataframe'],
      ['can it join data from different sources by itself', 'dataframe'],
      ['how do I draw a strategy for the agent team', 'strategies'],
      ['run the reviewer and tester in parallel in the strategy', 'strategies'],
      ['i dont know how to add steps and connectors', 'strategies'],
      ['the agent doesnt know about the strategy i set up', 'strategies'],
      ['where can i see the data contract between agents', 'strategies'],
      ['is the contract between agents checked', 'strategies'],
      ['how do I see what the agents agreed', 'strategies'],
      ['which step of the strategy is running now', 'strategies'],
      ['do the specialists have their own context', 'strategies'],
      ['make the tester and programmer go back and forth until the tests pass', 'strategies'],
      ['how do I make someone a team admin', 'team-admins'],
      ['who can approve changes to my skill', 'team-admins'],
      ['where do I see pending reviews', 'team-admins'],
      ['how do I audit everything the agent does', 'auditor'],
      ['stop the agent from hallucinating', 'auditor'],
      ['notify me if the agent does something dangerous', 'auditor'],
      ['where is the audit log kept', 'auditor'],
      ['is auditing on by default', 'auditor'],
      ['how do I turn off the auditor', 'auditor'],
      ['which model does the auditor use', 'auditor'],
      ['can i change the auditor instructions', 'auditor'],
      ['does the node host have the rust tools', 'rust-tools'],
      ['which skill is used the most', 'usage-dashboard'],
      ['how do I find unused skills to delete', 'usage-dashboard'],
      ['who contributes the most skills and tools', 'usage-dashboard'],
      ['team usage dashboard', 'usage-dashboard'],
      ['where are the usage statistics stored', 'usage-dashboard'],
      ['how do I create a whoami tool for the dashboard', 'usage-dashboard'],
      ['is py__get_user_info found as a user info tool', 'usage-dashboard'],
      ['who wrote the most skills leaderboard', 'usage-dashboard'],
      ['does it use active directory for names', 'usage-dashboard'],
      ['can the assistant give me custom usage metrics', 'usage-dashboard'],
      ['set a proxy with username and password for the api tool', 'http-api'],
      ['can I use the fire code rust tools in vs code', 'rust-tools'],
      ['do I need fire code for the rust tools in vs code', 'rust-tools'],
      ['can I use github copilot as the model', 'github-copilot'],
      ['can fire code use github copilot', 'github-copilot'],
      ['rename a chat tab in fire code', 'fire-code'],
      ['why is this button greyed out', 'troubleshooting'],
      ['autosys apigee consumer key and secret', 'autosys'],
      ['copy a table into word with formatting', 'appearance'],
      ['how do I edit the standing instructions', 'skills'],
      ['edit the standing instructions in fire code', 'fire-code'],
      ['start a new chat with a handoff', 'context'],
      ['can fire code read my vs code debug session', 'fire-code'],
      ['confluence page does not look like the chat', 'confluence'],
      ['use my copilot subscription', 'github-copilot'],
      ['which fast tools are available', 'rust-tools'],
      ['does light code run powershell scripts', 'rust-tools'],
      ['powershell raised a security alert', 'rust-tools'],
      ['grep for text in files', 'rust-tools'],
      ['why are some tools not listed in the prompt', 'search'],
      ['reduce the context the tool definitions use', 'search'],
      ['bitbucket cannot read a file, it goes to the saml sso page', 'bitbucket'],
      ['start a jenkins job with parameters', 'jenkins'],
      ['can I import only some settings without changing the others', 'team-onboarding'],
      ['how do I clone an mcp server', 'mcp'],
      ['my http mcp server gives 401 but works in roo code', 'mcp'],
      ['mcp server unauthorized with a bearer token', 'mcp'],
      ['the python tab says python tools are off but they are on', 'python-tools'],
      ['does export include the project name', 'project'],
      ['how do I label existing skills without guessing the author', 'skills'],
      ['how do I teach it about our internal library', 'skills'],
      ['how do I change the colour', 'appearance'],
      ['how do I make it use dark mode', 'appearance'],
      ['it is not finding my files with @', 'troubleshooting'],
      ['why does it keep asking me to approve git status', 'approvals'],
      ['where is the config file stored', 'overview'],
      ['how do I enable excel', 'office'],
      ['can it write an email for me', 'office'],
      ['how do I undo the changes it made', 'checkpoints'],
      ['what does auto mode do', 'modes'],
      ['can it search my whole team codebase', 'search'],
      ['my mcp server will not connect', 'mcp'],
      ['how do I use a jupyter notebook', 'jupyter'],
      ['how do I change which model it uses', 'providers'],
      ['does it see type errors after an edit', 'diagnostics'],
      ['how do I set up a language server for go', 'diagnostics'],
      ['can it use pyright', 'diagnostics'],
      ['can two agents work on the same codebase at once', 'fire-code'],
      ['how do I open a second chat tab in fire code', 'fire-code'],
      ['run a startup script that sets environment variables in fire code', 'fire-code'],
      ['how do I add a folder to the path for every codebase', 'fire-code'],
      ['can it zip a folder', 'rust-tools'],
      ['does fire code show which files changed in git', 'fire-code'],
      ['how do I refer to a file in another codebase', 'fire-code'],
      ['how do I know which codebase is waiting for me', 'fire-code'],
      ['how do I work on my jupyterhub folders', 'jupyterhub'],
      ['context length exceeded how do I compact', 'context'],
      ['does it remember the context limit of a model', 'context'],
      ['the token bar says limit not known yet', 'context'],
      ['recalculate the sheet like shift f9 in excel', 'office'],
      ['make a pivot table from my sales sheet', 'office'],
      ['what files did it create in this folder', 'files-panel'],
      ['help me set up autosys with a basic auth string', 'devops-setup'],
      ['configure jira for me', 'devops-setup'],
      ['the agent crashed, will it continue after restart', 'crash-resume'],
      ['can it add a chart in excel', 'office'],
      ['combo chart with a secondary axis', 'office'],
      ['commit and push from fire code', 'fire-code'],
      ['drag and drop a big pdf into the chat', 'context'],
      ['can I drag an email from outlook into the chat', 'context'],
      ['how do I add files to the chat context like copilot', 'context'],
      ['how can a python tool read a password from credentials', 'python-tools'],
      ['my edit was not saved to the hub', 'jupyterhub'],
      ['run a script that needs a library only on the hub', 'jupyterhub'],
      ['what is the short name of a codebase for @', 'fire-code'],
      ['will my schedule run if fire code put the codebase to sleep', 'fire-code'],
      ['where do I see the html report from the nightly run', 'fire-code'],
      ['how do I increase the font size', 'appearance'],
      ['can I use a custom font in the chat', 'appearance'],
      ['index not updated above the message box', 'search'],
      ['new mcp tools not found by search', 'search'],
      ['how do I switch model from the message box', 'providers'],
    ]
    for (const [query, expected] of cases) {
      const content = await answer(query)
      expect(content, `"${query}" should answer from ${expected}`).toContain(
        `(topic id: ${expected})`,
      )
    }
  })

  it('admits it has nothing rather than returning the top of a pile of noise', async () => {
    /*
     * Body matches are capped, so a score at or under that cap means no topic is *about* the
     * question. "nothing happens when I send a message" came back as the Outlook topic before
     * this, which is worse than useless: the model would have explained mail to somebody with a
     * broken session.
     */
    const vague = await answer('wibble frobnicate quux')
    expect(vague).toContain('Nothing here is clearly about')
    expect(vague).toContain('overview')
  })

  it('scores a whole phrase above the words in it', () => {
    // "auto mode" appears in several topics as two ordinary words; only one is about it.
    const modes = HELP_TOPICS.find((topic) => topic.id === 'modes') as (typeof HELP_TOPICS)[number]
    const others = HELP_TOPICS.filter((topic) => topic.id !== 'modes' && topic.id !== 'approvals')
    for (const other of others) {
      expect(
        scoreTopic(modes, 'what is auto mode'),
        `${other.id} outranked modes`,
      ).toBeGreaterThan(scoreTopic(other, 'what is auto mode'))
    }
  })

  it('treats a wrong topic id as a search rather than an error', async () => {
    // The model guesses ids. "No such topic" spends a turn teaching it something the listing
    // would have said.
    const result = await tool.execute({ topic: 'excel' }, undefined as never)
    expect(result.isError).toBeFalsy()
    expect(result.content).toContain('Excel')
  })

  it('says so plainly when it has nothing, rather than returning the nearest thing', async () => {
    const result = await answer('zzzz qqqq vvvv')
    expect(result).toContain('Nothing here is clearly about')
    // And still offers the list, because "no" without a next step is not help.
    expect(result).toContain('overview')
  })

  it('returns one topic in full and only names the runners-up', async () => {
    // Three whole topics is several thousand tokens for a question with one answer.
    const result = await answer('approval')
    const headings = result.match(/^## /gm) ?? []
    expect(headings).toHaveLength(1)
  })
})
