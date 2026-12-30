/**
 * What OpenCode gets of Light Code's tools under Fire Open Code (docs/fire-open-code.md).
 *
 * Two rules, both the user's:
 * - **Every tool except the ones OpenCode already has.** OpenCode 1.19.6 answers `GET /experimental/tool/ids` with
 *   `question, bash, read, glob, grep, edit, write, task, webfetch, todowrite, websearch, skill, apply_patch`; ours
 *   that do those jobs are left out entirely, so the model never meets two tools for one job.
 * - **Search docs first, as in Light Code.** Only `ADVERTISED_TO_OPENCODE` is listed to OpenCode; everything else is
 *   dispatch-only, found with `search_docs` and run through `call_tool` - section 12's dispatcher, unchanged. That
 *   concerns our tools only: OpenCode's own tools, skills and agents are untouched.
 */
import type { ToolRegistry } from '../tools/registry.js'

/** OpenCode's own tools, as 1.19.6 reports them. Kept for the help text and tests; the rule below is by our names. */
export const OPENCODE_BUILTIN_TOOLS = [
  'question',
  'bash',
  'read',
  'glob',
  'grep',
  'edit',
  'write',
  'task',
  'webfetch',
  'todowrite',
  'websearch',
  'skill',
  'apply_patch',
] as const

/**
 * Ours that OpenCode already has, and which of its tools covers each. Never registered for OpenCode.
 *
 * Kept although they sit near an OpenCode tool, because they do a different job: `http_request` (any method, approved,
 * named credentials - webfetch is a plain GET), the Rust helper's file tools (many roots and shares, huge files,
 * tables), our plans (a user-set plan held in the instructions, shown in Fire Open Code's panel - not the model's
 * scratch list), and the agent team (`ask_agent`/`ask_agents`, which strategies are built on).
 */
export const LEFT_OUT_FOR_OPENCODE: ReadonlyMap<string, string> = new Map([
  ['read_file', 'read'],
  ['write_to_file', 'write'],
  ['apply_diff', 'edit / apply_patch'],
  ['list_files', 'glob'],
  ['search_files', 'grep'],
  ['execute_command', 'bash'],
  ['ask_followup_question', 'question'],
  ['ask_user_form', 'question'],
  ['attempt_completion', "OpenCode's own end of turn"],
  ['run_subagents', 'task'],
  // They draw in Light Code's own chat, which is not on screen here: the model was told a chart was shown and nobody saw it.
  ['show_chart', "Mermaid charts in OpenCode's web page"],
  ['show_diagram', "Mermaid diagrams in OpenCode's web page"],
])

/** The only tools OpenCode is told about. Everything else is behind `search_docs` + `call_tool`. */
export const ADVERTISED_TO_OPENCODE: ReadonlySet<string> = new Set([
  'search_docs',
  'call_tool',
  'forget_docs',
  'light_code_help',
  'read_tool_result',
])

/**
 * Never asked about under OpenCode: they only find and describe our tools (the reasoning that makes them always
 * available to a scheduled run). Every tool `call_tool` reaches is judged on its own, by Light Code's full policy.
 */
export const OPENCODE_DISCOVERY_TOOLS: ReadonlySet<string> = new Set(['search_docs', 'forget_docs', 'light_code_help', 'read_tool_result'])

/**
 * Our names that read wrongly under Fire Open Code, and what OpenCode is shown instead. OpenCode prefixes the server
 * name, so `light_code_help` would appear as `firecode_light_code_help`. Only the relay and the layer's permissions use
 * these; inside the host every tool keeps its own name.
 */
const OPENCODE_TOOL_NAMES: ReadonlyMap<string, string> = new Map([['light_code_help', 'help']])

/** The name OpenCode is shown for one of our tools. */
export function openCodeToolName(name: string): string {
  return OPENCODE_TOOL_NAMES.get(name) ?? name
}

/** Our tool's name, from the name OpenCode used. */
export function toolNameFromOpenCode(name: string): string {
  for (const [ours, shown] of OPENCODE_TOOL_NAMES) if (shown === name) return ours
  return name
}

export function isLeftOutForOpenCode(name: string): boolean {
  return LEFT_OUT_FOR_OPENCODE.has(name)
}

/**
 * Reshapes a registry for OpenCode in place: removes what OpenCode has, hides the rest behind `call_tool`.
 * In place, because `search_docs` lists the live registry through a closure - a copy would leave it searching tools
 * OpenCode can never call. Idempotent, so it can run before and after later registrations.
 */
export function shapeForOpenCode(registry: ToolRegistry): void {
  for (const tool of registry.list()) {
    if (isLeftOutForOpenCode(tool.name)) registry.unregister(tool.name)
    else if (!ADVERTISED_TO_OPENCODE.has(tool.name)) registry.register(tool, { dispatchOnly: true })
    else registry.register(tool)
  }
}

/** The instructions file OpenCode reads (`instructions` in our generated config): search our tools first. */
export interface OpenCodeInstructionsInput {
  /**
   * The codebase this tab works in. Said first and plainly: with only the other codebases listed, a model asked
   * "which codebase is this?" answered with the first one in the list (reported: tab 7 said codebase 1).
   */
  current?: { name?: string; path: string }
  /** The other codebases open in Fire Code, by the name used for them (`HostServices.siblings`). */
  codebases?: readonly { name: string; path: string }[]
  /** Other codebases kept on a JupyterHub server, looked around with `hub_browse` (`HostServices.siblingHubs`). */
  hubCodebases?: readonly string[]
  /** `ask_codebase_agent` is here, so `@name:` can be answered. */
  canAskCodebases?: boolean
  /** The agent team's specialists that can answer, for `#role`. */
  specialists?: readonly { role: string; name: string }[]
  /** Fire Code's "reach anywhere": every drive and share is readable (`fileReachPermissions`). */
  reachAnywhere?: boolean
  /** The web chat is set up, and does not drive this conversation itself: `ask_web_chat` is here. */
  webChat?: boolean
}

export function openCodeInstructions(input: OpenCodeInstructionsInput = {}): string {
  const codebases = input.codebases ?? []
  const hubs = input.hubCodebases ?? []
  const elsewhere: string[] = []
  if (input.reachAnywhere === true) {
    elsewhere.push(
      '## Files outside this project',
      '',
      'You may read files anywhere on this computer and on Windows shared folders (`\\\\server\\share\\...`) with your own',
      'read, grep and glob tools, by full path, without asking first. Writing outside this project asks the user each time;',
      'do it only when the user asked for that change. Folders holding keys, passwords and sign-ins are refused.',
      '',
    )
  }
  if (codebases.length > 0 || hubs.length > 0) {
    elsewhere.push(
      '## Other codebases open in Fire Code',
      '',
      `These are other codebases, not the one you are working in${input.current !== undefined ? ` (that is \`${input.current.path}\`)` : ''}.`,
      '',
      ...codebases.map((codebase) => `- **${codebase.name}**: \`${codebase.path}\``),
      ...hubs.map((name) => `- **${name}**: on a JupyterHub server - look around it with \`hub_browse\` (through \`firecode_call_tool\`)`),
      '',
      'When the user names one of these, or the work here depends on code there, read its files by full path - they are',
      'part of what you can look at. Do not change another codebase yourself: to have work done there, or to ask what',
      'its own agent knows, use `ask_codebase_agent` through `firecode_call_tool` (search for it first); its answer',
      'comes back to you, and the user approves what it does in its own tab.',
      '',
      ...(input.canAskCodebases === true && codebases.length > 0
        ? [
            `**\`@name:\` addresses one of them.** When the user's message has \`@${codebases[0]?.name ?? 'name'}:\` followed by a request or a question, they are talking to`,
            'that codebase\'s agent: call `ask_codebase_agent` through `firecode_call_tool` with that codebase and what they wrote,',
            'and give them its answer. Do not answer it yourself from reading files. `@name:some/path` with no request is a file in it.',
            '',
          ]
        : []),
    )
  }
  return [
    '# Fire Open Code',
    '',
    'You are running inside Fire Open Code, which adds the organisation\'s tools to OpenCode through the `firecode` MCP server.',
    '',
    ...(input.current !== undefined
      ? [
          `**This codebase.** You are working in ${input.current.name !== undefined ? `the codebase **${input.current.name}**, ` : 'the codebase '}folder \`${input.current.path}\`. When asked which codebase or project you are on, it is this one. Any other codebase named below is a different one.`,
          '',
        ]
      : []),
    'Your own OpenCode tools (read, edit, write, bash, grep, glob, task, webfetch, todowrite and the rest) work exactly as usual.',
    '',
    '**Skills.** Skills are not listed here, to keep this prompt small - yours from OpenCode included. When a task might',
    'have one (a procedure, a template, house rules), call `firecode_search_docs` with what you are doing; it names the',
    'skill and its file - read that file with `read` and follow it. To **create or change a skill**, call `write_skill`',
    'through `firecode_call_tool` (search for it first) - never write a SKILL.md or skill file yourself: write_skill shows',
    'it to the user, labels it, and shares it with the team or keeps it personal as they choose. Skill folders refuse',
    'direct writes. Your existing OpenCode skills are read-only here: change one only if the user asks, by writing a new',
    'skill with write_skill.',
    '',
    ...(input.webChat === true
      ? [
          '**The web chat.** When the user asks you to ask, consult or use the web chat, call `ask_web_chat` through',
          '`firecode_call_tool` (its argument is `question`). It uses the web chat the user set up, signed in as them. Never open',
          'the web chat with browser or Chrome tools: that starts another, empty Chrome that is not signed in.',
          '',
        ]
      : []),
    '**Python tools.** To make a reusable tool, use `create_python_tool` (and `update_python_tool`) through',
    '`firecode_call_tool`, after searching for them: the user reviews the code once, and it becomes callable through',
    '`firecode_call_tool`. Search first for an existing tool that does the job. Tool folders refuse direct writes.',
    '',
    'For anything beyond them - Jira, Confluence, Bitbucket, Jenkins, AutoSys, S3, JupyterHub, Excel and Outlook, indexed codebase or',
    'mail search, team skills, Python tools, monitoring, specialists of the agent team, plans, images for a model that cannot see them -',
    '**call `firecode_search_docs` first** with what you need, then run the tool it names with `firecode_call_tool`',
    '(`name` and `arguments`). Do not guess a tool name; search for it. Use `firecode_help` for questions about',
    'Fire Open Code itself.',
    '',
    '**Tables, charts and diagrams.** The user reads this in OpenCode\'s web page or terminal. Show tabular results as a Markdown',
    'table. For a chart or a diagram write a ```mermaid block - the web page draws it: `xychart-beta` (bar, line), `pie`,',
    '`flowchart`, `sequenceDiagram`, `gantt`, `erDiagram`, `timeline`. Use real numbers only, and keep the table beside a chart',
    'when the exact values matter. Put names the user will look for - files, jobs, tables, fields, commands, values - in',
    'backticks, and the finding that answers them in **bold**: the page highlights both.',
    'To give the user a chart or diagram as an image file (PNG or SVG) - to keep, send or put in a document - use',
    '`save_picture` through `firecode_call_tool`; each one the page draws also has its own Copy and Save buttons. For tables',
    'to keep or send, write an Excel workbook or an HTML report.',
    '',
    ...((input.specialists ?? []).length > 0
      ? [
          `**\`#role\` addresses a specialist.** The agent team here: ${(input.specialists ?? []).map((s) => `\`#${s.role}\`${s.name.toLowerCase() === s.role ? '' : ` (${s.name})`}`).join(', ')}. When the user's message`,
          'has one of these, they chose that specialist: consult it with `ask_agent` through `firecode_call_tool` (`role`, and their',
          'request with the files it concerns), then give them its answer, saying who it is from. Any other `#word` is ordinary text.',
          '',
        ]
      : []),
    '**Plans.** When the user asks for a plan, or the work is large (several files or steps), propose one with `update_plan`',
    'through `firecode_call_tool` (search for it first): the user approves it in the Fire Code panel, which shows its steps and',
    'progress. A plan in force reaches you as a message starting `[Fire Code plan`, and the chat\'s strategy for its specialists',
    'as one starting `[Fire Code strategy` - neither is a new request, so do not answer them; work to them, and call',
    '`plan_progress` when you start a step and when it is done. Your own todo list may still track the small steps.',
    '',
    'Some of these tools ask the user before they run; that is expected. If one is refused, say so and continue another way.',
    '',
    'A line `[pasted picture: <path>]` in the user\'s message is a picture they pasted that this model cannot see (they see it',
    'as a thumbnail):',
    'read it with `look_at_image` through `firecode_call_tool` (`path`, and a `question` about what you need from it) - a',
    'model that can see pictures answers - before replying about it.',
    '',
    ...elsewhere,
  ].join('\n')
}
