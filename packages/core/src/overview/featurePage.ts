import { markdownToStorage } from '../markdown/confluence.js'

/**
 * One page that says what Light Code and Fire Code are, what they do, what only they do, and how to start - built
 * into the product so "create a Confluence page about Light Code" gives the same well-made page every time (asked for:
 * "attractive and simple ... it shouldn't throw too much on user face, keep everything in single").
 *
 * The content is data here, rendered two ways: as Confluence storage format (`featurePageStorage`, used by
 * `confluence_write_page`'s `template`) and as Markdown for the handbook (`featurePageMarkdown`, help topic
 * `product-overview`). One copy, so the page and the help cannot disagree. Every item names the help topic that
 * explains it; `featurePage.test.ts` fails when a topic named here does not exist.
 *
 * Layout, chosen so a reader is not met with a wall: a short pitch, the two products side by side, six highlights,
 * one table of what only these do, then every area collapsed in an expand block, then getting started.
 */

export type Where = 'both' | 'light' | 'fire'

export interface FeatureItem {
  name: string
  line: string
  where?: Where
  /** The handbook topic that explains it (`light_code_help`). */
  topic?: string
}

export interface FeatureGroup {
  title: string
  /** One line under the title, shown before the reader opens it. */
  lead: string
  items: FeatureItem[]
}

const PITCH_TAIL =
  'built for working inside the organisation: your own model gateway, your Jira, Confluence, Bitbucket and Jenkins, ' +
  'your Excel and Outlook - and nothing leaves for anywhere you did not set up.'

export const PITCH = `Light Code and Fire Code are coding assistants ${PITCH_TAIL}`

export const PRODUCTS: { name: string; where: Where; line: string; points: string[] }[] = [
  {
    name: 'Light Code',
    where: 'light',
    line: 'The assistant beside your code.',
    points: ['In VS Code, IntelliJ and PyCharm, or a browser', 'Chat, edit, run, review - every change shown first', 'Everything below, in one panel'],
  },
  {
    name: 'Fire Code',
    where: 'fire',
    line: 'Every codebase in one Windows app.',
    points: ['Each chat its own agent, working in the background', 'Monitoring dashboard with Windows alerts', 'Jira issues worked branch by branch, with you deciding'],
  },
]

export const HIGHLIGHTS: { title: string; line: string }[] = [
  { title: 'Your gateway, your rules', line: 'Any OpenAI-compatible, Anthropic or Gemini endpoint, corporate certificates and Apigee sign-in. No telemetry; a fresh install contacts nothing.' },
  { title: 'Every change shown first', line: 'The real diff, the literal command, the actual source - approved by you, with checkpoints to roll back.' },
  { title: 'Works with your tools', line: 'Jira, Confluence, Bitbucket, Jenkins, AutoSys, Excel, Outlook and Teams, built in.' },
  { title: 'A team of agents', line: 'Specialists and sub-agents on the models you choose, a decision model that picks the right skill and tool, and observers that keep it truthful.' },
  { title: 'Learns how you work', line: 'Skills, Python tools, codebase instructions and memory - shared with your team, with owners and reviews.' },
  { title: 'Works while you are away', line: 'Scheduled prompts, monitors that alert you, and Jira issues picked up and worked with your approval.' },
]

/**
 * What these have built in that OpenCode and Roo Code do not. Only claims that hold for both as shipped; either may
 * reach some of this through an MCP server or a plugin, which the page says.
 */
export const ONLY_HERE: { capability: string; gives: string; where?: Where }[] = [
  { capability: 'Agentic Jira workspace', gives: 'Issues become work: assessed against your project skill, started only when you say yes, one branch and chat each, tests first, token use recorded back to Jira.', where: 'fire' },
  { capability: 'Built-in DevOps tools', gives: 'Jira, Confluence, Bitbucket, Jenkins and AutoSys with your own token - every change asked first, read-only per site if you prefer.' },
  { capability: 'Live Excel and Outlook', gives: 'Trace a #DIV/0! to its cause, build charts and pivot tables, search and read mail, draft a message for you to send.' },
  { capability: 'Corporate sign-in', gives: 'Apigee mutual-TLS client-credentials with token refresh, .pfx certificates, one place for the company CA.' },
  { capability: 'Strategies you draw', gives: 'A flow chart of who does what; review loops counted and enforced, hand-over contracts checked.' },
  { capability: 'Auditor and Anti Hallucinator', gives: 'Separate models that watch every step, keep a record in a file or OpenSearch, and step in when it drifts.' },
  { capability: 'Monitoring dashboard', gives: 'Checks built from tools, glowing tiles, alert rules, Windows notifications and a shared team history.', where: 'fire' },
  { capability: 'Team library with owners', gives: 'Skills and Python tools shared through a bucket, a Bitbucket repository or OpenSearch - with admins, owner review and a usage dashboard.' },
  { capability: 'Python tools pinned to what you read', gives: 'The agent writes a tool; it runs only after you approve its source, and changed code is refused until approved again.' },
  { capability: 'Scheduled prompts', gives: 'Unattended runs with only the tools you ticked, and a report waiting in the morning.' },
  { capability: 'A decision model and a reranker', gives: 'Before each reply they pick the skill and tool the request needs, route work to the right specialist, judge review loops and rank every search - set up from your own documentation by the assistant, and shared with the team in one export.' },
  { capability: 'Seats for special models', gives: 'A vision model so a text-only model reads screenshots, speech to text, and the decision model and reranker - each its own provider and model.' },
  { capability: 'Acceptance tests per branch', gives: 'Every Gherkin feature with its result per branch: only what changed or what is left runs, several at once, and tests that cannot run are fixed by the agent - never the application.', where: 'fire' },
  { capability: 'JupyterHub as a codebase', gives: 'Edit locally, run on the hub’s kernel with its libraries, git on the hub.', where: 'fire' },
]

export const GROUPS: FeatureGroup[] = [
  {
    title: 'Chat and editing',
    lead: 'Ask, change, run - and see exactly what happens first.',
    items: [
      { name: 'Modes', line: 'Auto (works through the shell), Ask (read only) and Agent team.', topic: 'modes' },
      { name: 'Exact edits', line: 'Changes apply only where the text really matches - never a guess - with the diff shown before.', topic: 'approvals' },
      { name: 'Checkpoints', line: 'A snapshot before the first change; Rollback puts every file back.', topic: 'checkpoints' },
      { name: '@ mentions', line: 'Bring files, folders and other codebases into the message.' },
      { name: 'Reply and react', line: 'Quote part of an answer, or react to it, and the agent knows what you meant.', topic: 'feedback' },
      { name: 'Files written', line: 'A list of every file the agent created or changed in this chat.', topic: 'files-panel' },
      { name: 'Debugger', line: 'Reads the paused call stack and variables of any language VS Code can debug.', topic: 'diagnostics' },
      { name: 'Tutorials', line: 'Walks Fire Code and Light Code screens by pressing their buttons, screenshots each step, marks it up with boxes, numbers and arrows on the named button, and shows the pictures in the chat.', topic: 'tutorials' },
    ],
  },
  {
    title: 'Models',
    lead: 'Any model behind your gateway, chosen per seat.',
    items: [
      { name: 'Providers', line: 'OpenAI-compatible, Anthropic and Gemini wire formats, named profiles, a model list with free text, Test connection.', topic: 'providers' },
      { name: 'GitHub Copilot', line: 'Reuse the Copilot already signed in to VS Code.', topic: 'github-copilot' },
      { name: 'Per-model choices', line: 'Images and thinking level remembered for each model.', topic: 'providers' },
      { name: 'Long conversations', line: 'Compact, or hand off to a fresh chat that carries on by itself.', topic: 'context' },
      { name: 'Decision model and Picks', line: 'Picks the right skill and tool for each request (Picks, per chat), sends work to the right specialist and judges review loops - with real probabilities, and nothing changes when it is unsure.', topic: 'decision-model' },
      { name: 'Reranker', line: 'Puts the best result first in every search - tools, skills, code, team skills - and narrows the choice before Picks decides.', topic: 'reranker' },
      { name: 'Set up from your documentation', line: 'Give the assistant your gateway’s docs: it works out the request shape, tests it live, and saves only what answers.', topic: 'decision-model' },
      { name: 'Vision and speech', line: 'A vision model reads screenshots for a text-only model; speak your request instead of typing it.', topic: 'vision-model' },
      { name: 'Slow replies explained', line: 'A reply that takes a while to start says whether Light Code or the model’s server took the time.', topic: 'troubleshooting' },
    ],
  },
  {
    title: 'A team of agents',
    lead: 'More than one mind on hard work, each in its own context.',
    items: [
      { name: 'Specialists', line: 'Reviewer, tester, architect and your own roles, each on its own model.', topic: 'agents' },
      { name: 'Sub-agents', line: 'The assistant splits work into helpers that run at once and report back.', topic: 'sub-agents' },
      { name: 'Strategies', line: 'Draw the flow: who works, who reviews, how many rounds, what each hands over.', topic: 'strategies' },
      { name: 'Auditor and Anti Hallucinator', line: 'Watch every step; record it; step in when the agent drifts or invents.', topic: 'auditor' },
      { name: 'Codebases asking codebases', line: 'One codebase’s agent asks another’s, in its own tab.', where: 'fire', topic: 'fire-code' },
    ],
  },
  {
    title: 'Knowledge',
    lead: 'It learns how things are done here, and finds it again.',
    items: [
      { name: 'Skills', line: 'Short guides it reads when relevant, with templates it can fill in; standing instructions in every chat.', topic: 'skills' },
      { name: 'Codebase instructions and memory', line: 'Rules for one codebase, and lessons it keeps.', topic: 'codebase-instructions' },
      { name: 'Semantic search', line: 'Your code, tool and skill documentation and team skills in OpenSearch, Qdrant or Chroma - and other clusters connected read-only, just to query.', topic: 'search' },
      { name: 'Qdrant on this computer', line: 'Fire Code carries it - vector search with nothing else to install.', topic: 'local-qdrant' },
      { name: 'Built-in help', line: 'Ask it how any feature works - it answers from its own handbook.' },
    ],
  },
  {
    title: 'Tools',
    lead: 'What it can do beyond reading and writing files.',
    items: [
      { name: 'Python tools', line: 'Written by the agent, approved by you, pinned to what you read.', topic: 'python-tools' },
      { name: 'Python libraries in parallel', line: 'Call your own library across worker processes.', topic: 'python-library' },
      { name: 'APIs', line: 'Call an API you name in the chat - each request approved, Windows sign-in supported.', topic: 'http-api' },
      { name: 'MCP and add-ons', line: 'Any MCP server; add-ons such as Linux machines over SSH, read only.', topic: 'mcp' },
      { name: 'Fast Rust tools', line: 'Search gigabyte logs, query CSV, Excel and SQLite, and SQL over data with Polars.', topic: 'rust-tools' },
      { name: 'Diagrams', line: 'Drawn in the chat and on Confluence pages.', topic: 'diagrams' },
    ],
  },
  {
    title: 'Office and DevOps',
    lead: 'The systems you already work in.',
    items: [
      { name: 'Excel', line: 'Read, trace, calculate, chart, pivot, create and save workbooks; check and run macros.', topic: 'office' },
      { name: 'Outlook and Teams', line: 'Search and read mail, index a mailbox, draft messages, or email a scheduled report to people you approved; open a Teams chat ready to send.', topic: 'office' },
      { name: 'Confluence', line: 'Search, read with pictures, write pages with diagrams - like this one.', topic: 'confluence' },
      { name: 'Jira and Bitbucket', line: 'Issues, comments, moves, pull requests and reviews.', topic: 'jira' },
      { name: 'Jenkins and AutoSys', line: 'Builds and logs; jobs, runs, run times and predecessors.', topic: 'jenkins' },
      { name: 'Your web chat', line: 'Ask the organisation’s own web chat model through your browser, with files attached.', topic: 'web-chat' },
    ],
  },
  {
    title: 'Running on its own',
    lead: 'Work that continues when you look away.',
    items: [
      { name: 'Schedules', line: 'Prompts that run on a timetable, with only the tools you allowed.', topic: 'schedules' },
      { name: 'Monitoring', line: 'Tiles, alerts and history for anything a tool can check.', where: 'fire', topic: 'monitoring' },
      { name: 'Alert feeds', line: 'Alerts from an OpenSearch index: searched, explained by your skills, triaged by an agent whose every change a decision model confirms, the same problem recognised however it is worded, and the team sees who looked.', where: 'fire', topic: 'alert-feeds' },
      { name: 'Agentic workspace', line: 'Jira as the agent’s work queue.', where: 'fire', topic: 'agentic-workspace' },
      { name: 'Picks up after a crash', line: 'An interrupted chat resumes where it stopped.', where: 'fire', topic: 'crash-resume' },
      { name: 'Branches side by side', line: 'Work on several branches of one repository at once, each in a short folder of its own.', topic: 'branches' },
      { name: 'Acceptance tests', line: 'Gherkin features per branch; run what changed or what is left, several at once; the agent fixes tests that cannot run.', where: 'fire', topic: 'acceptance-tests' },
      { name: 'OpenCode inside Fire Code', line: 'Fire Open Code: your own OpenCode with Light Code’s tools, skills and approvals.', where: 'fire', topic: 'fire-open-code' },
    ],
  },
  {
    title: 'Team and safety',
    lead: 'Shared where it helps, locked down where it matters.',
    items: [
      { name: 'Share a setup', line: 'Export settings without secrets - the decision model and reranker with their providers too; each person enters their own keys.', topic: 'team-onboarding' },
      { name: 'Team library', line: 'Skills and tools through a bucket or a Bitbucket repository, with admins and reviews.', topic: 'team-repository' },
      { name: 'Usage dashboard', line: 'Which skills and tools are used, by whom, and the tokens spent.', topic: 'usage-dashboard' },
      { name: 'Approvals', line: 'Per category, exact-match always-allow, risky commands always asked.', topic: 'approvals' },
      { name: 'Private by design', line: 'No telemetry, no default endpoints, secrets never shown again, key files never read.' },
    ],
  },
]

/** This computer's setup, for the onboarding section: names and addresses only, never a credential. */
export interface SetupSummary {
  providers: { label: string; wire: string; baseUrl: string; model: string; signIn: string }[]
  mcpServers: string[]
  search: { label: string; kind: string }[]
  devops: string[]
}

export interface FeaturePageOptions {
  /** Which product the page is about. Both by default. */
  products?: Where
  /** Include the getting-started section. On by default. */
  onboarding?: boolean
  /** This computer's providers and connections, to say what to set up. */
  setup?: SetupSummary
  /** Markdown from the organisation's own wiki or the user: install sources, gateway names, who to ask. */
  notes?: string
  /** Pages the notes came from, linked. */
  sources?: { title: string; url: string }[]
  /** Who to contact. */
  contact?: string
}

// ─── Confluence storage format ──────────────────────────────────────────────────────────

/** Characters XML 1.0 does not allow at all - a pasted wiki excerpt can carry them, and Confluence refuses the page. */
function xmlSafe(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
}

function esc(text: string): string {
  return xmlSafe(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function param(name: string, value: string): string {
  return `<ac:parameter ac:name="${name}">${esc(value)}</ac:parameter>`
}

function lozenge(where: Where | undefined): string {
  if (where === undefined || where === 'both') return ''
  const [title, colour] = where === 'fire' ? ['Fire Code', 'Red'] : ['Light Code', 'Blue']
  return ` <ac:structured-macro ac:schema-version="1" ac:name="status">${param('colour', colour)}${param('title', title)}${param('subtle', 'true')}</ac:structured-macro>`
}

function panel(colour: string, border: string, inner: string): string {
  return `<ac:structured-macro ac:schema-version="1" ac:name="panel">${param('bgColor', colour)}${param('borderColor', border)}${param('borderStyle', 'solid')}<ac:rich-text-body>${inner}</ac:rich-text-body></ac:structured-macro>`
}

function section(type: string, cells: string[]): string {
  return `<ac:layout-section ac:type="${type}">${cells.map((cell) => `<ac:layout-cell>${cell}</ac:layout-cell>`).join('')}</ac:layout-section>`
}

function expand(title: string, inner: string): string {
  return `<ac:structured-macro ac:schema-version="1" ac:name="expand">${param('title', title)}<ac:rich-text-body>${inner}</ac:rich-text-body></ac:structured-macro>`
}

function includes(where: Where | undefined, products: Where): boolean {
  return products === 'both' || where === undefined || where === 'both' || where === products
}

function productName(products: Where): string {
  return products === 'fire' ? 'Fire Code' : products === 'light' ? 'Light Code' : 'Light Code and Fire Code'
}

/** The page, in Confluence's storage format. Everything inside one layout, as Confluence requires once a layout is used. */
export function featurePageStorage(options: FeaturePageOptions = {}): string {
  const products = options.products ?? 'both'
  const name = productName(products)
  const out: string[] = []

  // 1. The pitch.
  out.push(
    section('single', [
      panel('#FFF4E5', '#F5A623', `<p><strong>${esc(name)}</strong> ${products === 'both' ? 'are coding assistants' : 'is a coding assistant'} ${esc(PITCH_TAIL)}</p>`),
    ]),
  )

  // 2. The two products side by side.
  const shown = PRODUCTS.filter((p) => products === 'both' || p.where === products)
  out.push(
    section(
      shown.length === 2 ? 'two_equal' : 'single',
      shown.map((p) =>
        panel(p.where === 'fire' ? '#FFF0EC' : '#EEF5FF', p.where === 'fire' ? '#E8590C' : '#1C7ED6', `<h2>${esc(p.name)}</h2><p><em>${esc(p.line)}</em></p><ul>${p.points.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`),
      ),
    ),
  )

  // 3. Six highlights in two rows of three.
  out.push(section('single', ['<h2>At a glance</h2>']))
  for (let row = 0; row < HIGHLIGHTS.length; row += 3) {
    out.push(section('three_equal', HIGHLIGHTS.slice(row, row + 3).map((h) => `<h3><ac:emoticon ac:name="tick" /> ${esc(h.title)}</h3><p>${esc(h.line)}</p>`)))
  }

  // 4. What only these do.
  const only = ONLY_HERE.filter((o) => includes(o.where, products))
  out.push(
    section('single', [
      `<h2>What only ${esc(name)} ${products === 'both' ? 'do' : 'does'}</h2>` +
        '<p>Built in here, and not built in to OpenCode or Roo Code.</p>' +
        `<table><tbody><tr><th>Capability</th><th>What it gives you</th></tr>${only
          .map((o) => `<tr><td><strong>${esc(o.capability)}</strong>${lozenge(products === 'both' ? o.where : undefined)}</td><td>${esc(o.gives)}</td></tr>`)
          .join('')}</tbody></table>` +
        '<p><sub>Compared with what OpenCode and Roo Code have built in. Either may reach some of this through an MCP server or a plugin.</sub></p>',
    ]),
  )

  // 5. Everything, one expand block per area.
  const groups = GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => includes(i.where, products)) })).filter((g) => g.items.length > 0)
  out.push(
    section('single', [
      '<h2>Everything it does</h2>' +
        groups
          .map((g) =>
            expand(
              `${g.title} - ${g.lead}`,
              `<ul>${g.items.map((i) => `<li><strong>${esc(i.name)}</strong>${lozenge(products === 'both' ? i.where : undefined)} - ${esc(i.line)}</li>`).join('')}</ul>`,
            ),
          )
          .join(''),
    ]),
  )

  // 6. Getting started.
  if (options.onboarding !== false) out.push(section('single', [onboardingStorage(options, products)]))

  out.push(
    section('single', [
      panel('#F4F5F7', '#C1C7D0', `<p><ac:emoticon ac:name="information" /> Ask ${esc(products === 'fire' ? 'Fire Code' : 'it')} "how do I…" about any feature - it answers from its own handbook.${options.contact !== undefined && options.contact.trim().length > 0 ? ` Questions: ${esc(options.contact.trim())}.` : ''}</p>`),
    ]),
  )
  return `<ac:layout>${out.join('')}</ac:layout>`
}

function onboardingStorage(options: FeaturePageOptions, products: Where): string {
  const parts: string[] = ['<h2>Get started</h2>']
  const install: string[] = []
  if (products !== 'fire') {
    install.push('<strong>Light Code</strong> - VS Code: install "Light Code" from the extensions view (or a .vsix). IntelliJ / PyCharm: the Light Code plugin. Browser: <code>npm i -g @chosengeneration/light-code</code>, then <code>light-code</code>.')
  }
  if (products !== 'light') install.push('<strong>Fire Code</strong> (Windows) - <code>npm i -g @chosengeneration/fire-code</code>, then <code>fire-code</code>. Add your codebases from the sidebar.')
  const steps = [
    `<li><strong>Install.</strong><ul>${install.map((i) => `<li>${i}</li>`).join('')}</ul></li>`,
    '<li><strong>Add a model provider</strong> - Settings → Providers → Add, then <strong>Test connection</strong>; it names the step that failed.' +
      (options.setup !== undefined && options.setup.providers.length > 0 ? ' The team uses the providers below.' : '') +
      '</li>',
    '<li><strong>Import the team’s settings</strong> (optional) - Settings → Import a file a colleague exported. It never holds secrets: you enter your own keys and tokens.</li>',
    '<li><strong>Connect your tools</strong> (optional) - Settings → DevOps for Jira, Confluence, Bitbucket, Jenkins and AutoSys with your own token; Settings → Search for indexing.</li>',
    '<li><strong>Ask.</strong> Open a chat and describe what you want. Everything that changes something is shown to you first.</li>',
  ]
  parts.push(`<ol>${steps.join('')}</ol>`)

  const setup = options.setup
  if (setup !== undefined && setup.providers.length > 0) {
    parts.push(
      '<h3>Providers the team uses</h3>' +
        `<table><tbody><tr><th>Name</th><th>Address</th><th>Model</th><th>Format</th><th>Sign-in</th></tr>${setup.providers
          .map((p) => `<tr><td><strong>${esc(p.label)}</strong></td><td><code>${esc(p.baseUrl)}</code></td><td>${esc(p.model)}</td><td>${esc(p.wire)}</td><td>${esc(p.signIn)}</td></tr>`)
          .join('')}</tbody></table>` +
        '<p><sub>Your own key or certificate is entered in Settings → Providers; it is never shared or exported.</sub></p>',
    )
  }
  if (setup !== undefined && (setup.mcpServers.length > 0 || setup.search.length > 0 || setup.devops.length > 0)) {
    const rows: string[] = []
    if (setup.devops.length > 0) rows.push(`<li><strong>DevOps:</strong> ${esc(setup.devops.join(', '))}</li>`)
    if (setup.search.length > 0) rows.push(`<li><strong>Search:</strong> ${esc(setup.search.map((s) => `${s.label} (${s.kind})`).join(', '))}</li>`)
    if (setup.mcpServers.length > 0) rows.push(`<li><strong>MCP servers:</strong> ${esc(setup.mcpServers.join(', '))}</li>`)
    parts.push(expand('Other connections in this setup', `<ul>${rows.join('')}</ul>`))
  }
  if (options.notes !== undefined && options.notes.trim().length > 0) {
    parts.push(panel('#E3FCEF', '#36B37E', `<h3>In our organisation</h3>${markdownToStorage(xmlSafe(options.notes))}`))
  }
  if (options.sources !== undefined && options.sources.length > 0) {
    parts.push(`<p><sub>From: ${options.sources.map((s) => (/^https?:\/\//i.test(s.url) ? `<a href="${esc(s.url)}">${esc(s.title)}</a>` : esc(s.title))).join(', ')}</sub></p>`)
  }
  return parts.join('')
}

// ─── Markdown, for the handbook ─────────────────────────────────────────────────────────

const WHERE_MARK: Record<Where, string> = { both: '', light: ' (Light Code)', fire: ' (Fire Code)' }

export function featurePageMarkdown(): string {
  const lines: string[] = [PITCH, '']
  for (const p of PRODUCTS) lines.push(`**${p.name}** - ${p.line} ${p.points.join('; ')}.`)
  lines.push('', '**At a glance**')
  for (const h of HIGHLIGHTS) lines.push(`- **${h.title}** - ${h.line}`)
  lines.push('', '**What only these do** (built in here, not built in to OpenCode or Roo Code):')
  for (const o of ONLY_HERE) lines.push(`- **${o.capability}**${WHERE_MARK[o.where ?? 'both']} - ${o.gives}`)
  for (const g of GROUPS) {
    lines.push('', `**${g.title}** - ${g.lead}`)
    for (const i of g.items) lines.push(`- ${i.name}${WHERE_MARK[i.where ?? 'both']} - ${i.line}${i.topic !== undefined ? ` (help: ${i.topic})` : ''}`)
  }
  lines.push(
    '',
    'To put this on Confluence as a designed page, ask for it: the assistant uses confluence_write_page with template ' +
      '"light-code-overview" (a page about Light Code) or "fire-code-overview" (about Fire Code), can add an onboarding section from this computer’s setup (names and addresses, never a credential) ' +
      'and from notes it reads from your internal wiki, and shows the whole page before publishing.',
  )
  return lines.join('\n')
}
