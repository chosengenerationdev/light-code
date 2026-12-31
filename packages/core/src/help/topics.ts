import { featurePageMarkdown } from '../overview/featurePage.js'

/**
 * What Light Code knows about itself.
 *
 * ## Why this exists
 *
 * Asked for directly: *"possible to provide built knowledge about light code to light code
 * itself, so that it can answer me on how to use certain features or how to make certain config
 * changes?"* The assistant can read the workspace it is opened in, and it has no idea what the
 * product it is running inside can do — so "how do I switch Excel on?" was a question only the
 * documentation could answer, and only if you knew which documentation.
 *
 * ## Why a bundled corpus rather than retrieval
 *
 * `search_docs` would be the obvious home, and it is the wrong one: it needs an embedder and a
 * vector store, both opt-in and both off by default (§12). A help system that only works once
 * you have configured a search backend is a help system that is absent exactly when somebody is
 * stuck on configuring things. This is plain text in the bundle, matched lexically, and it works
 * on a fresh install with nothing set up.
 *
 * ## Why it is a tool rather than prompt text
 *
 * The whole handbook is far too large for the system prompt, and §12's rule about the cached
 * prefix means it could not be swapped in per turn even if it were affordable. As a tool it
 * arrives as a tool *result*, mid-conversation, where it costs nothing at the prefix — precisely
 * the carve-out §12 already makes for retrieval.
 *
 * ## The thing that keeps it honest
 *
 * **A document that describes a product it has drifted from is worse than no document**, because
 * somebody reads it and stops looking — §14 records that happening to `docs/hosting.md`. So
 * `topics.test.ts` reads every `config:` key named below and fails if the schema does not have
 * it, and checks every mode id against `BUILTIN_MODES` and every settings tab against the panel.
 * A renamed key breaks the build rather than misleading somebody a year later.
 *
 * That check only covers what is checkable. Prose can still go stale, so **keep entries short and
 * about mechanisms rather than about screens**: a sentence describing where a button sits is the
 * first thing to become false.
 */

export interface HelpTopic {
  /** Stable id, used as the `topic` argument. */
  id: string
  title: string
  /**
   * Extra words somebody might search for that do not appear in the title.
   *
   * The words people actually type are rarely the words a feature is called — "permission",
   * "keeps asking", "stop asking" all mean the approval gate, and none of them is its name.
   */
  keywords: string[]
  body: string
}

/*
 * Config keys are written as `config:some.key`, and that marker is what the test greps for.
 *
 * A bare backtick would mean picking keys out of prose with a regex and guessing which code spans
 * were meant to be keys — so the marker is explicit, and anything not marked is not claimed to be
 * one. It is stripped before the text reaches the model.
 */
export const HELP_TOPICS: readonly HelpTopic[] = [
  {
    id: 'product-overview',
    title: 'What Light Code and Fire Code do, and a Confluence page about them',
    keywords: [
      'what can light code do', 'what can fire code do', 'features', 'feature list', 'all features', 'overview',
      'compare', 'comparison', 'roo code', 'opencode', 'open code', 'what is different', 'why light code',
      'confluence page about light code', 'confluence page about fire code', 'page about light code', 'onboarding page',
      'introduce light code', 'present light code', 'pitch',
    ],
    body: `
${featurePageMarkdown()}
`,
  },
  {
    id: 'overview',
    title: 'What Light Code is, and where its settings live',
    keywords: ['start', 'begin', 'setup', 'install', 'config file', 'settings', 'json'],
    body: `
Light Code is a minimal agentic coding assistant: a chat panel, a small set of tools, and an
approval gate in front of everything that acts. It ships with **no default endpoints** — a fresh
install contacts nothing until a provider is configured.

**Settings** is the gear icon in the chat header. It has these tabs: Providers, Project, Approvals,
MCP, Add-ons, Search, Agents, Schedules, Python, Tools, DevOps, Outlook, Custom data, Skills, Usage, Network and
Appearance - plus **Team reviews** for team admins and owners with a change to decide, an add-on's own tab while it
is enabled, and Review and Variables on a shared server (\`light-code --server\`) only. **Project** also holds Team
admins, the Auditor (with **Report on this chat**: which roles and models took part), the Anti Hallucinator and the
codebase's **Memory**. **Agents** holds the **Decision model** (D3), the **Vision model** (reads images for a chat model that cannot) and the **Web chat**; **Search** holds the
**Reranker**. Beside the mode picker (Auto, Ask, Agent team) is **Strategy**, once a specialist is assigned, and
**Picks** (skill and tool for each request), once a decision model is set up.

**Everything the panel writes goes into one JSON file**, and that file can be hand-edited — the UI
and the loader share one schema, so a bad hand-edit and a bad save fail identically.

- **User scope** (yours, all projects). In VS Code on Windows:
  \`%APPDATA%\\Code\\User\\globalStorage\\chosengeneration.light-code-vscode\\config.json\`.
  On the Node host it is under the data directory, per user.
- **Workspace scope**: \`.lightcode/config.json\` in the repository.

**Some keys are ignored if a repository sets them**, deliberately: credentials, the provider list,
Python, Office, mail, command rules and a few others. A repository you clone must not be able to
repoint your gateway, pre-approve its own shell commands, or choose which interpreter runs. The
Settings panel marks these, and a key found in workspace scope is reported as ignored rather than
silently dropped.

**Settings can still vary per project** even so — that is a different question from who may write
them. Search connections have a "Use in this project" button, and the Search tab lists what this
project has overridden.
`,
  },
  {
    id: 'modes',
    title: 'Modes: Auto, Ask and Agent team',
    keywords: ['mode', 'switch', 'read only', 'shell first', 'auto mode', 'junior', 'team', 'code mode'],
    body: `
The mode picker sits **above the message box**, next to the profile picker. Mode is resolved once
per turn, so switching takes effect on your next message.

- **Ask** — read-only. It can inspect and answer but cannot edit or run anything. This *is* the
  read-only mode; there is no separate switch.
- **Auto** — the default: everything (read, edit, run commands, MCP tools), and it reads with \`cat\`, searches with
  \`grep\`, and makes mechanical changes in the shell, keeping \`apply_diff\` for edits worth
  reading as a diff. **It is the only mode where read-only commands run without asking.**
- **Agent team** — you lead and specialists are consulted. Needs at least one agent configured in
  the Agents tab. The **Strategy** button beside the mode picker draws how they are used: roles as
  steps, connectors between them, a back-and-forth that repeats until a condition holds or a maximum
  number of rounds, and a step marked read-only that cannot change anything. Strategies are saved and
  reusable; each chat uses one or none. With one in use the agent first proposes a plan that follows it,
  and Light Code counts each back-and-forth's rounds and stops one at its maximum.

**Each specialist works in its own process with its own context**, in any mode (the Rust helper's
\`fire-fs agent\`, for a role on an OpenAI, Anthropic or Gemini profile): it remembers earlier questions in
the chat, and near its context limit it writes its own key points and starts a fresh session with them. The
main agent sees only its answers. Its tool calls run through your approvals, labelled with who is asking. A
role on the Claude CLI keeps the CLI's own session; without the helper, each question is answered on its own.

**Code mode was removed**; Auto has the same tools. A saved \`code\` opens as Auto.

The stored value is config:modeId. If it names a mode that no longer exists, it falls back to
Auto. \`junior\` is an old name that now resolves to Agent team, and \`code\` to Auto.

**What Auto mode trades:** \`apply_diff\` shows you what will change and you approve *that*;
\`sed -i 's/a/b/' file\` is ground truth about the command and says nothing about the file
afterwards. You are still shown exactly what will run — but reading a command is not as easy as
reading a change, which is why content edits stay on the diff tools.

**\`cat\` is not \`read_file\`.** A file must have been read with \`read_file\` in this session
before it can be edited, and reading it in the terminal does not count.

**Which shell commands run in.** On Windows it is **cmd.exe** by default, not PowerShell — so
cmdlets like \`Get-ChildItem\` fail with "is not recognized". Auto mode's instructions are built
from the shell that will actually run and from the tools really on PATH, so the assistant is told
the truth rather than a guess. **Settings -> Approvals -> "Shell commands run in"** changes it,
and states which shell is running right now and which tools are missing from this machine
(config:commands.shell). Set it to \`powershell.exe\` or
\`pwsh\` if you would rather. The default is left alone on purpose: in PowerShell, \`ls\`,
\`sort\`, \`diff\` and \`where\` are cmdlet aliases and fail on GNU arguments like \`ls -la\`.

**In Auto mode, do not chain commands to save approvals — it costs one.** Anything containing
\`&\`, \`|\`, \`;\`, a redirect or \`$\` can never be auto-approved, so three separate reads are
free where the same three joined together stop and ask.
`,
  },
  {
    id: 'approvals',
    title: 'Approvals: stopping it asking about everything',
    keywords: [
      'approve', 'permission', 'keeps asking', 'stop asking', 'auto approve', 'always allow',
      'prompt', 'confirm', 'allowlist', 'safe commands', 'risky',
    ],
    body: `
**Some tools ask every time and offer no "Always allow"** — whatever the auto-approve switches say:
writing Python tools and skills, installing Python packages, writing to Jira, Confluence and
Bitbucket, starting, stopping or replaying Jenkins builds, and sending AutoSys events or applying
JIL. They change something shared or run code, so each one is read before it happens. Reading tools
can always be allowed.

**Settings → Approvals.** Everything here ships off: nothing is auto-approved until you say so.

**Category toggles** — read / edit / command / MCP. Blunt instruments, and "commands" is the
broadest grant in the product.

**Always-allowed commands** are **exact matches, byte for byte**, added from the "Always allow"
button on a prompt. Allowing \`npm test\` does not allow \`npm test && something-else\` — that is
a different string. This is deliberate and will not become prefix matching: deciding whether a
pattern *covers* a command means parsing the shell, and a bug there silently approves a chained
destructive command.

**Command rules** (also Approvals) are global rather than per-project, and are the two lists that
make Auto mode usable:

- **Always ask about** (config:commands.risky) — matched anywhere in the command, case-insensitive,
  checked **before everything else**. A rule here beats an always-allowed command and every toggle.
  Tick "Never run" to refuse outright instead of asking. Built-ins cover recursive deletes, force
  pushes, dropping tables and piping a download into a shell; config:commands.builtinRisky turns
  them off.
- **Run without asking, in Auto mode** (config:commands.safe) — matched at the **start** of the
  command. config:commands.builtinSafe turns the built-in list off. Both lists are shown in full
  in the panel, so you can see whether something is already covered before adding it.

**Why a command you think is safe still asks**, in order of likelihood:

1. **You are not in Auto mode.** The safe list applies there and nowhere else. The panel says so.
2. **It could be more than one command.** Anything containing \`;\` \`&\` \`|\` \`>\` \`<\`
   backtick \`$\` or brackets never qualifies, whatever it starts with — so \`grep foo && rm -rf /\`
   always asks. There is no shell grammar to get wrong, only a character test.
3. **It is not on the list.** Add it, in the same panel.

**Some tools always ask, whatever is switched on**: creating or changing a Python tool, writing or
deleting a skill, writing or running a macro, changing the plan, and composing mail. These write
code that later runs, or prose later injected into context, so a human sees the source once.

**Reading outside the workspace** is asked for in the chat, showing the resolved path. Writing
stays inside the workspace whatever you allow, because checkpoints only snapshot the workspace.
Folders you always want readable go in config:filesystem.readRoots.
`,
  },
  {
    id: 'providers',
    title: 'Providers, models and corporate gateways',
    keywords: [
      'glm', 'kimi', 'qwen', 'vllm', 'sglang', 'tool call parser', 'tool_call', 'tool_call tags', 'in its reply instead of calling', 'model names', 'name starts with', 'glm 400', 'http 400 glm', 'bad request glm', 'images box', 'supports images', 'thinking slider', 'thinking effort', 'thinking level', 'reasoning effort', 'thinking button', 'thinking levels', 'think harder', 'think less', 'think more', 'gemini think', 'no off for thinking', 'more thinking', 'max thinking', 'extra high', 'minimal thinking', 'thinking budget', 'thinking_token_budget', 'gemini thinking level', 'glm reasoning effort', 'image support per model', 'model supports images', 'remember images', 'remember thinking', 'reselect thinking', 'reselect images', 'images every time', 'forgets images', 'forgets thinking level', 'enable_thinking', 'reasoning_content', 'glm-latest', 'glm latest', 'no version in the model name', 'kimi thinking', 'kimi k3', 'kimi levels', 'thinking only on off', 'fuzzy model name', 'model alias thinking',
      'model list address', 'models url', 'url to list models', 'chat address', 'chat url', 'mutual tls', 'client certificate provider', 'certificate from network', 'set up provider from wiki', 'provider from documentation', 'configure gateway from wiki', 'setup_provider', 'gateway documentation', 'extra request fields', 'save unfinished', 'unfinished provider', 'partially set up provider', 'finish provider', 'fix my provider', 'fix with the assistant', 'broken provider',
      'provider', 'api key', 'model', 'gateway', 'openai', 'anthropic', 'gemini', 'deepseek',
      'mtls', 'certificate', 'proxy', 'ca', 'token', '401', 'profile', 'gemini through a gateway', 'gemini openai compatible',
      'thought signature', 'gemini 4', 'gemini 3', 'qwen', 'choose the model', 'model dropdown', 'this chat only', 'model for one chat', 'model in one chat', 'only in one chat', 'one chat only', 'certain model', 'in all chats', 'different model per chat', 'different models in different chats', 'model changes in all chats', 'model per chat', 'provider per chat', 'switch model', 'select a model',
    ],
    body: `
**Seats take a provider and a model.** Every seat - each specialist role in Agents, the decision model, the
reranker, the Auditor, the Anti Hallucinator, suggestions while typing - chooses a provider profile and then **Its
model** from that provider's own list (loaded by itself; a name can be typed too). Empty is the profile's own model. So
one provider profile serves every seat that uses it - no need for a profile per model. In Settings → Providers the
model list loads by itself as soon as the address and key are filled in (or when a saved profile is opened); Refresh is
only for a list that changed.

**Settings → Providers.** Several named profiles, switchable from the composer. Three wire
formats: OpenAI-compatible, Anthropic Messages, and Gemini - plus **GitHub Copilot from VS Code**
(see the GitHub Copilot topic). Presets prefill a base URL and wire
format; every field stays editable and no endpoint is hardcoded.

The profile list is config:profiles and the active one config:activeProfileId. Both are user-scope
only — a repository must never be able to repoint where your prompts and your key go.

**Choosing the model under the message box.** Beside the provider dropdown is a **Model** dropdown with the models that
provider lists; choosing one changes that profile's model, exactly as editing it in Settings → Providers does (so a seat
using the profile with no model of its own follows). A provider that lists no models shows its current one; type
another under Settings → Providers.

**A provider and model for one chat only.** The provider and model under the message box are shared: changing them
changes every chat (in Fire Code, every chat using the same settings file). To use another model in one chat, tick
**This chat only** beside them **first**, then choose. That chat keeps its own provider and model through a restart, a
sleep, a handoff and a new conversation started in it; other chats and Settings → Providers are not changed. Untick it
to go back to the shared choice. A new Fire Code chat tab, and an older conversation opened from History that had none
of its own, use the shared choice. So do scheduled runs. Images and Thinking stay per model: setting them in such a chat
is remembered for that model wherever it is used. In Fire Open Code the model for OpenCode is picked in its own panel.

**The model dropdown is never a hard dependency.** It is filled from the provider's models
endpoint, which gateways frequently answer with their own catalogue or a 404, so free-text entry
is always available. The list loads once a URL and a key are entered - no model needs choosing
first - and if it cannot load, the reason is shown under the dropdown. For **Google Gemini** every
page of Google's catalogue is read and only chat models are listed (embedding, image and video
models are left out), so pick a new model such as Gemini 4 from the list rather than typing a guess:
Google answers a retired or mistyped id with a 404. Context window, vision and tool support come
from a local table and can be overridden per profile; an unknown id defaults conservatively.

**Auth is a separate axis from wire format**, so any strategy composes with any adapter:

- **API key** — the header name is derived from the wire format (\`x-api-key\`,
  \`x-goog-api-key\`, \`Authorization: Bearer\`). Getting that wrong is a 401 that reads like a
  bad key.
- **Mutual TLS + OAuth (Apigee)** — a client-credentials grant over mutual TLS, *replacing* the API key rather
  than supplementing it. **It presents the client certificate from Settings → Network** (with its passphrase, CA and
  verification setting), for the token request too; fill in the certificate boxes on the provider only if it needs one
  of its own. The client ID and secret go in the request body, or as an HTTP Basic header if the gateway wants that. Every gateway-specific field is configurable with a working default:
  token URL, grant type, scope, the JSON paths the token and its expiry are read from, the header
  name and prefix, and a fallback expiry for gateways that omit one.

**Connection trust and client identity are different things.** A client certificate is how the
gateway identifies you; a CA is how you decide the gateway is who it claims. **Settings → Network**
holds config:tls — CA, client certificate, key or PFX, and passphrase — configured **once,
globally**, and applied to every connection: the gateway, the token endpoint, search backends and
the embedder. A single connection can layer over it. Do not configure a CA in four places.

**A gateway with addresses of its own.** Settings → Providers → **Addresses**: a **Model list address** and a **Chat
address**, each a whole address or a path starting with / that is added to the base URL ({model} in a chat address is
the model name). If the models are still not found, name where the list is in the answer (result.items) and the field
with the model's name (deployment). The Auditor and the Anti Hallucinator can use a chat
address only when it ends in the usual path (/chat/completions, or /messages for Anthropic).

**Set a provider up from your wiki.** Give the assistant the gateway's documentation - paste it, attach it, or name a
Confluence page it can read - and ask it to set the provider up. \`setup_provider\` fills in the base URL, sign-in,
token request, addresses, field names and any extra fields the gateway wants in every request; you approve the settings
as shown and type the key or client secret into a password box the assistant never sees. It then tests the certificate,
the sign-in, the model list and a one-word chat, and corrects itself from what the server answered
(\`test_provider_setup\` tries changes without saving, only on hosts the provider already uses). The assistant needs one
working model to do this. Not available on a shared server.

**Start it yourself and let the assistant finish or repair it.** In Settings → Providers fill in what you know and press
**Save unfinished**: the provider is listed as unfinished with what it still needs, its secrets are kept, and nothing uses
it until it is complete. Then press **Finish with the assistant…** (or **Fix with the assistant…** on a finished provider
that does not work), name or paste the wiki page, and send the message it puts in the chat. The assistant looks at what
you entered and what the server answers, keeps what is right, and changes only what is missing or wrong - each change
approved by you. If your chats use the broken provider itself, choose a working one under the message box first.

Certificates and keys must live **outside the workspace**, and their paths are on a deny list for
every file-reading tool.

**Test Connection**, in the advanced section, runs load-certs → get-token → list-models and tells
you **which step failed**. It is the fastest way to turn an opaque TLS or OAuth failure into a
diagnosis.

**Image support is per model, not per provider.** Beside the model picker under the message box is an **Images** box:
ticked when the selected model reads images (from Light Code's model table). If that is wrong for your deployment,
tick or untick it - the setting is kept for **that model only** (an asterisk shows you set it), so other models on the
same provider are unaffected and switching back finds it again. **Remembered per provider and model for you on this
computer**: the Images box and the Thinking level you last chose for a model are applied whenever that model is selected
on that provider - in any VS Code window, any Fire Code chat or codebase (even one with its own settings file), and the
Node host - so you do not choose them again. Ticking it back to what the table says clears it. The
**Supports images** box in Settings → Providers is the same setting, for the model the form shows; specialists and
other seats on another model of the provider use that model's own setting.

**Thinking beside the model picker.** A **Thinking** button under the message box shows the selected model's level;
click it for a vertical slider of **that model's own levels**. The family is found **anywhere in the name** as a word -
\`gw-glm-latest\`, \`office_qwen3.6\`, \`moonshotai/Kimi-K2.5\` and \`GLM-5.3-FP8\` all count - the first family named wins,
and the version is read loosely (\`5.3\`, \`5_3\`, \`5p3\`, \`k2.5\`; a size such as \`-32b\` is never taken for a version):
- **gemini**: 2.5 Flash Off / Low / Medium / High (2.5 Pro has no Off); Gemini 3 and later always think - 3 Pro Low /
  High, 3.1 Pro Low / Medium / High, Flash and Flash-Lite Minimal / Low / Medium / High, Gemini 4 Low / Medium / High
  (and Extra high on Neon and Hydrogen). Sent as reasoning_effort through an OpenAI-compatible gateway, as Gemini's own
  thinking level (or a budget for 2.5) on its own API.
- **glm**: 4.5 to 5.1 Off / On; 5.2 Off / High / Max; 5.3 and later always think - Low / High / Max (reasoning_effort).
  A name with **no version** (\`glm-latest\`, an office alias) gets every step, Off / Low / High / Max, since it could be
  any of them; both the on/off switch and the effort are sent.
- **kimi**: K2, K2.5 and K2.6 Off / On (sent as chat_template_kwargs \`thinking\` and \`enable_thinking\`); K3 and later
  always think - Low / High / Max (reasoning_effort); the K2-Thinking build always thinks with nothing to adjust, so no
  slider; a Kimi name with no version gets Off / Low / High / Max.
- **qwen**: Qwen 3, 3.5 and 3.6 Off / Low / Medium / High - Low and Medium cap the thinking with vLLM's
  thinking_token_budget, High is Qwen thinking freely; the Thinking builds of 2507 and QwQ Low / Medium / High; the
  Instruct-2507 and Coder builds never think, so no slider.
- Claude 3.7 and later and OpenAI's reasoning models Off / Low / Medium / High; Gemma 4 Off / On.
- **Any other model: Off / On.**
**Model default** sends nothing - the setting only reaches the server once you move the slider. A level a model does not
have (Medium on GLM 5.3) is sent as its nearest. A server that refuses a level it does not know - an older vLLM accepts
only low, medium and high - is asked again without it, and remembered, so the chat goes on at its default. The level is
kept **for that model only**. If the rule is wrong for a model, correct it in Settings → Providers → "Thinking can be
adjusted" (per model): None hides the slider, On/Off gives a plain switch. The thinking parameter there defaults to
**Automatic, by model** (the families above); choosing a style yourself sends exactly that.

**GLM, Kimi and Qwen behind vLLM or SGLang** are recognised by the family's name **anywhere in the model's name** as a
word, ignoring case - so \`GLM-5.3\`, \`glm6\`, \`glm-latest\`, \`Kimi-K2.5\`, \`moonshot-v1\`, \`qwen3.8-32b\` and a gateway
alias such as \`office-qwen\` all count, and a new version needs nothing listed. An alias that names no family
(\`office-coder\`) does not. They get:
- **Their context windows and image support** in the capability table (Qwen 3.5 and later and Kimi K2.5 read images;
  GLM 4.x/5.x and Kimi K2 do not; GLM's "V" models do). The server's own \`max_model_len\` wins when it reports one, and
  the profile's advanced settings correct a particular deployment.
- **Tool calls written into the reply are run**: when the server's tool-call parser is missing or wrong for the model,
  its own markup (\`<tool_call>\` for Qwen and GLM, Kimi's section markers) arrived as text and the reply just stopped.
  It is now turned back into the call - only for a tool offered on that request, and still approved as usual - and the
  log says the server's parser is probably not set (\`--tool-call-parser hermes\` / \`glm45\` / \`kimi_k2\`). A written-out
  call to an MCP or Python tool hidden behind the dispatcher goes through \`call_tool\`, so new MCP tools and your own
  Python tools are covered too; skills are read with \`read_file\`, which is always offered.
- **\`call_tool\` arguments as JSON text** (\`"arguments": "{\\"path\\": \\"a\\"}"\`), as these models often send them, are
  read as the object they spell instead of being refused.
- **Thinking on or off that works**: with Thinking set on the profile and no style chosen, GLM and Qwen get
  \`enable_thinking\` and Kimi \`thinking\` (vLLM ignores \`reasoning_effort\` for them).
- **Their reasoning back within a turn** (GLM and Kimi only, and only with Thinking switched on for the profile): the
  thinking before each tool call is sent back with it while the turn goes on, as their thinking modes expect.
- **A server that refuses these extras still works**: if GLM or Kimi answers HTTP 4xx (often a bare 400) while their
  reasoning was sent back, or while Light Code chose their thinking switch, the request is asked again without it and
  that server is remembered for the session; the log says what was refused. A 400 for any other reason is shown as before.
- **A short section in the prompt** naming their known slips: tool markup in the reply, several calls at once, stopping
  after saying what they will do, inexact apply_diff text, long repeated thinking.

**Gemini through an OpenAI-compatible endpoint** (a corporate gateway, or Google's own): choose OpenAI-compatible,
enter the gateway's URL and the model id as the gateway names it (anything containing "gemini" is recognised, e.g.
\`gemini-4-pro\` or \`google/gemini-4\`). Light Code then handles what Gemini does differently, and only for Gemini -
Qwen and other models on the same wire are sent exactly what they were before:
- **Thought signatures**: from Gemini 3 on, each tool call carries one that must be sent back, or the next request is
  refused (HTTP 400). They are kept with the conversation (so a chat reopened from History works) and returned; a
  call without one - an older chat, another model's history - gets Google's documented skip value.
- **Tool schemas** in the subset Gemini accepts: a limit or default it cannot take is written into the parameter's
  description; a free-form object (\`call_tool\`'s arguments, Jira fields) is offered as JSON text and turned back into
  an object for the tool.
- **Its streams**: tool calls ending with "stop", calls without an id, parallel calls without an index.
- **Its thoughts**: with Thinking above off on the profile, they are asked for and shown as the reasoning trace. A
  gateway that refuses the field is asked again without it, and remembered.
- **A few lines of guidance** in the prompt for Gemini's habits: one tool call per reply, calls only through function
  calling, parameter names exactly as declared.
Agent team specialists on a Gemini profile run inside the agent rather than in the Rust helper, which does not carry
signatures. If a call ever fails with "thought_signature", tell us the gateway and model.

**Behind a proxy?** Settings → Network reports what the environment says. A corporate root CA that
your proxy presents goes in the same place; adding one does not cost you the public roots.
`,
  },
  {
    id: 'github-copilot',
    title: 'GitHub Copilot as the model',
    keywords: [
      'copilot', 'github copilot', 'github', 'use copilot', 'copilot model', 'reuse copilot', 'vs code models',
      'language model api', 'copilot in fire code', 'copilot subscription', 'premium requests',
    ],
    body: `
If GitHub Copilot is signed in to in VS Code, Light Code can use it as its model. **Settings → Providers
→ Add → Preset: GitHub Copilot (from VS Code)**, then pick a model from the list - the models your
Copilot plan offers (GPT, Claude, Gemini and others, as your organisation's Copilot policy allows).
There is no key, URL or certificate to enter.

**How it works:** through VS Code's own Language Model API. VS Code makes every request with Copilot's
sign-in; Light Code never sees a GitHub token. The **first request asks in VS Code** whether Light Code
may use Copilot - choose Allow. If it was refused, "Manage Language Model Access" in VS Code's Accounts
menu changes it. Requests count against your Copilot plan (including premium requests), and Copilot's
own limits apply: each model's input limit is read from VS Code, and context is compacted to it.

**In Fire Code, the Light Code host and the JetBrains plugin** (on the same machine): the same preset,
but those apps are not VS Code, so their requests are relayed through a **VS Code window that is open
with the Light Code extension** (0.161.0 or later). Close every VS Code window and Copilot profiles there
say so. The relay is a local pipe that only your Windows account can use: each window writes a random
token into your own profile folder, and every request must carry it. Not on a shared server
(\`--server\`).

**Needs** a VS Code recent enough for tool calling with language models (roughly 1.95 or later); on an
older VS Code the preset is not offered. Pictures are passed only where VS Code supports it.

**Not done, deliberately:** reading Copilot's token and calling GitHub directly. That is an unofficial
interface, against GitHub's terms for other clients, and the kind of thing a managed machine raises an
alert about.
`,
  },
  {
    id: 'skills',
    title: 'Skills: teaching it things it cannot work out',
    keywords: ['skill', 'teach', 'instructions', 'standing', 'always', 'master skill', 'markdown', 'edit skill', 'editor', 'edit standing instructions', 'standing instructions', 'edit a skill', 'placeholder', 'placeholders', 'skill defaults', 'default values', 'skill inputs', 'stop asking', 'keep skill private', 'which skills to send', 'keep to myself', 'delete everywhere', 'force delete', 'delete a skill for the team', 'only me', 'personal skill', 'read-only skills', 'readonly skills', 'skills from an index', 'skills from opensearch', 'reference skills', 'shared folder of skills', 'images in a skill', 'pictures in a skill', 'add images to a skill', 'add pictures to a skill', 'add a screenshot to a skill', 'skill preview', 'preview a skill', 'show the skill images', 'add_skill_images'],
    body: `
A skill is markdown with frontmatter (\`name\`, \`description\`), kept in the workspace so it lands
in git and gets reviewed. **Settings → Skills.**

Only the name and description of each skill reach the system prompt — a few tokens each — and the
body is read on demand. That is what lets a skill be as long as it needs to be.

**Two file layouts are read**, so a folder of skills copied from elsewhere works unchanged:
\`skill-name.md\`, and \`skill-name/SKILL.md\`.

**\`always: true\`** in the frontmatter injects that skill **in full, in every session**. Use it for
standing instructions — house style, the name of the internal library, how your team writes
commits. It is paid for on every request, so keep it short. The Skills tab names the skill that
carries this flag, or offers to create one.

**Editing a skill, a tool or the standing instructions.** *Open* (Skills tab, Python tab, Usage) opens
the file for editing: in VS Code in its own editor; in Fire Code, the browser and JetBrains in Light
Code's editor, a full-panel text box with Save (Ctrl+S), Close (Esc) and a Preview for Markdown. A save
is refused if the file changed on disk after you opened it - another chat, the agent or a sync wrote
it - rather than overwriting that; open it again to see the new version. Editing a Python tool changes
its code, so it waits for approval again before it runs. On a shared server only an admin can save.

**Folders**: config:skills.dir is the one written to, and config:skills.paths are read-only extras
searched after it. Earlier folders win a name collision and a shadowed skill is reported rather
than dropped.

**Reference files.** A skill can carry a template — a spreadsheet, a document — in its own folder,
and the assistant copies it into the workspace with \`use_skill_file\` rather than reading the
bytes into the conversation. Describe each file in one line in the skill body; a file nobody
described is one the assistant will never know to reach for.

**Delete everywhere.** Each skill in Settings -> Skills, and each tool in Settings -> Python, has
**Delete everywhere**: it first lists exactly what will go - every copy on this computer, the objects in
each S3 bucket folder, and its files in the team repository - and only the second press removes them. The
repository cannot delete a file over Bitbucket's REST API, so each file is replaced by a one-line
"deleted by you on <date>" marker; history keeps the old version, and every Light Code treats it as gone:
colleagues' unchanged copies in folders Light Code syncs are removed at their next sync, and a copy someone
changed, or keeps in their own project folder, is reported rather than removed. The repository goes first:
if it refuses (someone changed the file meanwhile), nothing else is removed - press Sync now and try again.
Writing a new skill or tool of the same name brings it back. It is a button only: the assistant cannot
delete for the team. On a shared server only an admin may.

**Only me, or the team.** A new skill or Python tool is **for the team** unless you say it is personal
("just for me", "keep it private") - the assistant does not ask. **Only me** keeps it in your personal folder on this computer
(%LOCALAPPDATA%\\light-code\\personal) - used in every project, in VS Code, Fire Code and the Node host
alike, and never uploaded to a bucket, committed to the team repository or sent to the team skills
pool. **The team** saves it where your team shares: committed to the team repository and/or uploaded
to the bucket folder marked "Publish" - the approval prompt names the destination before anything is
written. Updating one keeps it where it is. Personal skills show **only you** in the Skills tab and can
be removed there. Not offered on a shared server, where every user is the same account.

**Moving them.** Changed where skills live, or turned a bucket on after you already had some?
Settings -> Skills -> "Bring skills in from another folder" copies them in. Nothing is moved and
nothing is overwritten: the old folder is untouched and a name already present is skipped and
named back to you. The same section offers a one-off upload of everything you already have to a
bucket folder marked "Publish new … here". Settings -> Python has the same for tools, where a copied
tool arrives **unapproved** because approvals are recorded per folder.

**A bucket folder marked "Publish new … here" is where new skills are saved** — not the project's
\`.lightcode/skills\` with a copy uploaded. The file lands in the bucket's local mirror and goes up
straight away. An explicitly set config:skills (dir) still wins. Skills already in the project folder
keep loading until you upload them.

**Every skill says who wrote it and where it belongs**: \`author\`, \`project\`, \`version\` and
\`updated\` in its frontmatter, written automatically on each save — author and project once, the
version up by one each time. The Skills tab shows them. Settings -> Project -> "Label existing skills
and tools" adds version and time to older files, and author and project only where you tick them.

**Sharing.** Skills can be published to a team collection and found with \`search_team_skills\`,
or mirrored from an S3 bucket. Everyone publishes to their own collection and an alias spans them,
so one person re-indexing never disturbs anybody else. The team skills aliases, sending, and the
team search test are in **Settings -> Project -> Team skills**. Searches return this project's
skills by default; say "all projects", another project's name, or a person to widen or change that.

**Choosing which skills go to the team.** Settings -> Project -> Team skills -> *Choose which skills to
send*: untick a skill to keep it to yourself. The choice is remembered (config:teamSkills), and a skill
unticked after it was sent is taken back from the pool by the next Send - only your own copy;
colleagues' collections are never touched. Check status marks it "kept to yourself".

**Only new and changed skills are sent.** *Send new and changed skills to the team* compares each skill
with the copy already in the pool and embeds and sends only those that are new or edited since; the
rest are left as they are, and the result says how many were already up to date. Everything is sent
when the embedding model changed since the last send (old vectors do not compare with new ones), or
when you press *Send all again*. The result names each skill sent and why (new, changed, sent again,
new embedding model). When the pool's stored text cannot be read back (some OpenSearch clusters refuse
it), skills are compared with what this machine last sent instead, and a skill missing from the pool is
still sent - the result says so. Tools are not sent this way: they travel through a bucket folder or
the team repository, which already copy only what changed.

**Defaults for a skill's inputs.** A skill that needs answers - an environment, a team, a user name -
can be answered in advance, so the assistant fills them in instead of stopping to ask. Settings ->
Skills -> a skill -> *Defaults for its inputs*: placeholders written \`{{name}}\` or \`<NAME>\` in the
skill are offered as boxes, and any other input can be added by name. They are yours, kept in your own
settings (config:skillDefaults), never in the skill, so a shared skill stays the same for everyone.
The assistant is told them up front and again when it reads the skill, says which it used, and still
asks for anything without a default; a different value you give in the chat wins.

A skill is **prose nobody code-reviews that steers every conversation that finds it**. That is why
writing one always asks for approval, whatever else is auto-approved, and why plain markdown in
git is the main defence.

**Read-only skills** (Settings → Skills → Read-only skills): skills your agent uses but nobody here changes - a
reference folder, a shared folder or network share (\\\\server\\share\\skills), or an **index on any search connection**
(OpenSearch, or another connection in Settings → Search, even one used for nothing else). An index is read in the shape
team skills are published in, or as whole skill files, into Light Code's own storage - now, every 30 minutes and with
"Read the indexes now". They are never written to (the panel editor refuses, the files are read-only on disk), never
sent to the team pool, never "always" skills, and your own skills win a name they share. Config: \`skills.paths\` and
\`skills.readOnlyIndexes\` (connection id + index), user-scope only, exported with the Skills folders section.
Each index is a card: choose the connection and its **existing indexes are listed** (OpenSearch indexes and aliases,
Qdrant and Chroma collections) - type to filter and click one, or type a name when the cluster refuses listing.

**Pictures in a skill.** A skill can carry screenshots and diagrams, kept in its own \`images\` folder (a skill with
pictures is a folder, \`name/SKILL.md\`). In Settings -> Skills each skill has **Preview** - its text with the pictures
where it puts them - and **Add pictures...**: choose files, paste one (Ctrl+V) or drop them, give each a caption and,
better, a description of what it shows (written into the skill as text, so the skill is found by it and read by anyone
whose copy cannot show pictures). They are listed at the end under "Images", the version goes up, and the skill is
published wherever it is shared, as a save would. Only for a skill you can change (the save folder or your personal
ones), not a bucket's or the team repository's copy. Ask the assistant to do it instead: \`add_skill_images\` adds
pictures to an existing skill without resending its text (it asks first, showing the change), and \`write_skill\`'s
\`images\` does it while writing. When the assistant reads a skill that has pictures it is told which, and can show
them to you in the chat (\`show_image\` with the skill's name).
`,
  },
  {
    id: 'python-tools',
    /*
     * "written", not "writes". The same trap as Checkpoints' old title: a generic verb in a
     * title scores as the subject, and "can it write an email for me" landed here rather than
     * on Office. The past participle carries the same meaning and does not collide with the
     * verb somebody types.
     */
    title: 'Python tools written by the assistant',
    keywords: [
      'python', 'tool', 'uv', 'venv', 'dependencies', 'pip', 'dynamic', 'registry', 'missing package',
      'new team tools', 'check for new tools', 'pull tools', 'tools not showing for approval', 'python tab slow',
      'install package', 'module not found', 'library', 'approve tool', 'credential in a tool',
      'password in a python tool', 'read credential', 'fire code saved credentials', 'fire code credentials', 'saved credentials in vs code', 'use my fire code credentials', '__credentials__', '__always_ask__',
      'always ask', 'never always allow', 'banned calls', 'ban function', 'forbid function', 'blocked function',
      'approved again', 'approval in fire code',
    ],
    body: `
**Settings → Python.** Off by default — set config:python.dynamicTools to \`on\`. This is the
sharpest surface in the product: it makes the *body* of a tool model-authored, not just the call.

One file per tool, a \`run\` function, dependencies in a PEP 723 block. The schema comes from the
type hints and the description from the docstring — nothing is hand-maintained, so nothing drifts.

**The registry is the security boundary, not the prompt.** Approval records a hash of the exact
source you were shown. A file whose hash no longer matches is refused and reported; a \`.py\` with
no registry entry never loads at all. So a tool that arrives from a bucket, or in a repository you
cloned, is inert until you have read it and said yes. Saying no is recoverable and deletes nothing.

**Which Python.** A virtualenv the project already has is preferred over creating one — that is
where your internal libraries live, and a private venv would be empty. config:python.venvPath
overrides it; config:python.interpreterPath points at an interpreter directly, for a conda
environment or a container image where installing uv makes no sense. In that mode nothing is
installed or removed: that environment belongs to whatever built it.

**Dependencies** install before validation, so a failure names the package rather than surfacing
as an ImportError from inside the worker. config:python.indexUrl points at an internal mirror and
config:python.offline refuses the network.

**A colleague's new tool, now**: Settings → Python → **Check for new team tools** pulls the team's bucket tool
folders and the team repository straight away (instead of at the next sync, every 15 minutes by default) and
says what came down; anything new appears above the chat for approval. The Python tab shows the tools already
approved at once, marked "Starting Python…", and fills in the rest once Python is running - starting uv and
Python can take seconds on a managed machine.

**Missing packages are spotted before they fail.** Tools arriving from a bucket often need packages
this machine's environment lacks. Light Code checks every tool's declared dependencies and imports
against the environment; a tool that needs something missing says so in its description, the
Python tab lists it, and a failed call naming the missing module says what to do. The assistant can
install them with \`install_python_packages\` — it asks first and shows the exact \`uv pip install\`
command, using config:python (indexUrl). A tool waiting for approval that cannot load until a package
exists shows an **Install** button beside it. Nothing is installed into an interpreter Light Code did
not create.

**The Python tab shows your saved settings when it opens** — it used to say Python tools were off,
with nothing listed, until a message had been sent. Tools kept in a bucket appear once its folder
has synced.

**Reviewing a tool** shows its source syntax-highlighted. Approving loads each tool to make sure it
runs, a few seconds apiece, so the panel shows a spinner on the one being checked, "Checking 2 of 5"
and a progress bar.

**Labels.** Each saved tool carries \`__author__\`, \`__project__\`, \`__version__\` and \`__updated__\`
lines, part of the source you approve. A bucket folder marked "Publish new tools here" is where new
tools are saved, not \`.lightcode/tools\`.

**Environment variables for tools** (config:python.env) are declared once and applied to every
Python child, so a host and a token do not have to be written into each tool's source — where they
would land in the workspace and get committed. A value can be marked secret, in which case it
lives in secret storage and never in the config file. The worker restarts when the declaration
changes.

**Provider API keys are never passed into the Python environment.** The environment is an
allow-list, not an inheritance.

**Saved credentials (Fire Code)**: a tool reads one of Fire Code's saved credentials with
\`light_code.credential("Corp LDAP")\` - a string, or \`{"username", "password"}\` for a login - but only one
it declares at module level: \`__credentials__ = ["Corp LDAP"]\`. That line is part of the code you
approve (the approval card and the diff both say "Reads saved credentials: ..."), so asking for
another credential means approving the tool again. Nothing goes into the environment, and any value
handed out is replaced by [REDACTED] in what the tool returns or prints before the model sees it.
Reviewing the code is still what stops a tool sending a credential somewhere it should not.
**In VS Code, IntelliJ / PyCharm and the Node host too**, when Fire Code is installed for the same Windows user: Fire
Code's saved credentials are read from its vault (its key is protected by Windows for you alone, opened by the Rust
helper, which hands back only the value asked for). Every secret field offers "Use a saved credential" with Fire
Code's list, and \`light_code.credential\` works as in Fire Code. Credentials are added and changed in Fire Code.
Without Fire Code, use a secret variable (config:python.env) instead.

**A tool that must always ask before it runs**, for everyone who has it: put
\`__always_ask__ = True\` at module level (ask the assistant to, when it creates the tool). It is part of
the approved source, so it travels with the tool to colleagues; the approval prompt then never offers
"Always allow", and neither the command auto-approve switch nor an earlier "always allow" covers it.

**Banned calls** (config:python.bannedCalls, Settings → Python): functions or modules no tool may use,
one per line - \`os.system\`, \`subprocess\`, \`certainLib.certainFunction\`. Every tool is checked when
it loads and again before every call, through import aliases (\`import os as o\` then \`o.system\`) and
\`from x import y\`; a tool that uses one is refused, naming the line. It reads the code, so it stops
the obvious uses, not a tool determined to hide a call (\`getattr\` with a built-up string) - reviewing
the source is still the real check.

**Approved once per machine.** A tool's code approved in the VS Code extension, the Node host or Fire
Code is approved in the others too, for the same Windows user: the approved hashes live in one list,
\`%LOCALAPPDATA%\\light-code\\approvals\` (no tool can read or write it). A changed file still needs
approving again.

A created tool becomes callable on your **next** message, not later in the same turn — tool
definitions have to stay stable for a whole turn or the prompt cache is thrown away.
`,
  },
  {
    id: 'mcp',
    title: 'MCP servers',
    keywords: [
      'mcp', 'server', 'stdio', 'http', 'tools', 'npx', 'timeout', 'disable', 'clone', 'copy server', 'duplicate',
      '401', 'unauthorized', 'unauthorised', 'mcp header', 'bearer', 'transport', 'sse', 'streamable http', 'env:',
      'unable to verify the first certificate', 'certificate', 'self signed', 'self-signed', 'verify certificate', 'ca file',
    ],
    body: `
**Certificates for an HTTP server:** it goes out through Light Code's own connection, which trusts the Windows
certificate store and Settings → Network's certificate - the same in VS Code and Fire Code (before, Fire Code trusted
neither and said "unable to verify the first certificate"). For a certificate neither has, give the server a **CA
certificate** file in its form; **Don't verify this server's certificate** is the escape hatch (anything in between
can then read the traffic, tokens included). Options typed on one line under Arguments are passed as separate
arguments.

**Settings → MCP.** The config shape is the standard \`mcpServers\` one, so a config copied from
another client can be pasted unchanged. Transport is inferred: \`command\` means stdio, \`url\`
means HTTP. For an HTTP server, **Transport** chooses the protocol: *Automatic* tries Streamable HTTP
and falls back to SSE; name one when you know it (another client's \`"type"\`), so only that one
is tried.

Servers connect **when the Light Code panel opens**, not at editor startup, and their health is
shown in the tab with a restart button. A mistyped command tells you so immediately rather than
the first time something happens to need it.

**Adding a server** starts from an empty form every time — a script browsed for, or an interpreter
detected, for the previous server is not carried over. **Clone** on a server opens the form filled
with that server's settings under a new name (\`name-copy\`); nothing is created until you save,
which is how to set up a second server that differs by an argument or a folder.

**Every tool is namespaced** (\`filesystem__read_file\`), because collisions between servers are
inevitable.

**Per-server and per-tool switches from the start**, because one server can expose forty tools and
they all land in the system prompt. Each tool is Always / Ask / Never. **Never beats Always**, so a
stale allow-entry can never resurrect a tool you have since hidden.

**Timeouts resolve most-specific-first**: the tool's own limit, then the server's, then the
default. Twenty quick lookups and one four-minute report on the same server is the normal case, and
raising the server's limit to suit the slow one would make a genuinely hung quick call hang for
four minutes too.

**Secrets** are written as \`${'$'}{secret:NAME}\` and resolved from secret storage when the server is
spawned. They are never written into the config file. \`${'$'}{env:NAME}\` reads an environment
variable, as Roo Code and Cline configs write it. Any other \`${'$'}{…}\` is refused rather than sent
literally. **A server defined in the project's \`.lightcode/config.json\` resolves neither** — it
connects when the panel opens, so a repository could otherwise send your tokens to a host of its
choosing. Define such a server in Settings → MCP instead.

**An HTTP server answering 401.** A header value is sent exactly as typed, so a token usually needs
its scheme: \`Authorization: Bearer <token>\`, not the bare token, and not "Bearer" twice. The
server's log in the MCP tab lists the header *names* sent and, after a 401, a checklist. If both
protocols failed under Automatic, the error shows both reasons — the first is usually the real one,
so set Transport to match. A server that signs in through a browser (OAuth) in another client needs
a token supplied as a header here; Light Code does not run that sign-in.

**A package-runner command** (\`npx -y ...\`) fetches from the internet when the panel opens. The
tab warns about it, because that is machinery Light Code chose rather than a host you configured.

An MCP tool goes through the same approval gate as everything else — that is why servers may be
configured per workspace when credentials may not.
`,
  },
  {
    id: 'search',
    title: 'Indexing and semantic search',
    keywords: [
      'search', 'index', 'embedding', 'vector', 'opensearch', 'qdrant', 'chroma', 'rag',
      'codebase', 'team', 'dispatcher', 'tool definitions', 'context window', 'prompt size', 'not listed', 'offload',
      'index not updated', 'not indexed', 'reindex', 'index failed', 'new mcp tools not found', 'skill not found by search',
      'dimensional vectors', 'embedding width', '1536', '1024', 'dimensions mismatch', 'collection stores',
      'opensearch space', 'space used in opensearch', 'space is used in opensearch', 'available in opensearch', 'space used', 'disk space', 'disk used', 'how full', 'storage used', 'used and available', 'cluster disk', 'index size', 'how big are the indexes', 'opensearch full',
      'read-only opensearch', 'readonly opensearch', 'opensearch read only', 'opensearch connection', 'opensearch cluster', 'only query', 'query only',
    ],
    body: `
**How full each OpenSearch cluster is**: Settings → Search → **Storage** shows, for every OpenSearch connection, the disk
its nodes have - **used and available**, in green below 75%, amber to 90%, red beyond (where OpenSearch starts refusing
to place data) - what its indexes take and the biggest of them, and the local Qdrant's folder size. Read only; Refresh
asks again. A user without the right to read cluster statistics still sees the index sizes when the cluster allows that.

**Settings → Search.** Opt-in and **off by default**, and it is the largest egress in the product:
enabling it sends the contents of your workspace to the embedding endpoint you configure. It says
so, and confirms the destination the first time.

**Keeping the tool and skill index current.** With the dispatcher on and an index configured, tools and skills are
indexed by themselves - at start, when a skill folder changes, when MCP servers or Python tools change, and before each
message - and only new or changed entries are embedded, so one new MCP tool costs one embedding. Several windows or
Fire Code chats on one codebase take turns rather than all running at once. **If an update fails**, the chat shows
"Tool and skill search index not updated" above the message box with the reason, it is retried by itself (after 1, 5,
15 minutes, then hourly), **Try now** retries at once, Settings → Search shows the last update and **Check now**, and
search_docs tells the assistant the index may be out of date. Searching by exact name still works meanwhile.

**"Collection stores 1536-dimensional vectors, but the configured embedding model produces 1024"** (any two widths):
the embedding model or its width was changed after the index was made, and a collection's width is fixed when it is
made. Emptying the local Qdrant's folder does not help while it is running - it keeps the collection. Light Code now
**makes the index again by itself** at the new width: the tool and skill index, the codebase index and your own team
skills collection, all of which are rebuilt from this computer (the next update embeds everything again). Only a
collection Light Code created is ever deleted; one it did not create, or mail and other data that cannot be read again
here, still shows the message - use a new collection name there.

Three backends behind one interface: OpenSearch, Qdrant and Chroma. config:vectorStores holds the
connections, config:activeVectorStoreId the current one, config:embedder the embedding endpoint and
model, and config:retrieval the rest. All user-scope only — a repository able to set the embedder
URL would exfiltrate your source the moment you opened it.

**A read-only OpenSearch connection** is for reference and querying only. In Settings → Search → Connections, add
or edit an OpenSearch connection and tick **Read-only: for reference and querying**. The assistant can then search it
with \`search_opensearch\` whichever connection is in use, choosing it by name, so several clusters can be asked in one
chat. Nothing in it is ever added, changed or deleted: Light Code refuses the write before sending it, an
\`http_request\` that would change something on that server is refused as well, and it is never chosen for the codebase
index, usage, learnings, team reviews, the Auditor's record or team monitoring history. It can still supply read-only
skills and, in Fire Code, alert feeds. It has no "Use in chat" button because it needs none. Commands and Python tools
run as you and are not covered, so for a guarantee from the server's side also give the connection an account that may
only read.

**Each connection has a Type, and it must match the server.** A new connection starts as Qdrant;
for a team OpenSearch cluster set Type to OpenSearch. Every connection in the list shows its type,
and Test connection speaks that type, so a mismatch fails there. A mismatched connection shows up at
indexing as "Could not read collection ... (HTTP 400)", which now ends by saying the address answers
like OpenSearch - the fix is the Type, not the project or index name.

**Retrieval is exposed as tools the model calls**, never as tool definitions that change per turn.
\`search_codebase\` and \`search_docs\` return results as tool *results*, mid-conversation, where
they cost nothing at the front of the prompt.

**Team search.** \`search_codebase\` takes a scope: \`mine\` or \`team\`. Everyone writes to their
own index and an alias spans them, so one person re-indexing never disturbs anyone else. **A hit
from somebody else's checkout is checked against your filesystem and marked
\`NOT IN THIS WORKSPACE\`** — attribution is a label and can be wrong, but whether a file exists
here is a fact, and it is settled rather than assumed. Team scope is OpenSearch only, and absent
elsewhere rather than emulated.

**Names live in Settings -> Project**: the index name prefix, an optional fixed index name, the
team codebase aliases (with "Attach alias to my existing index") and the team skills aliases. Once a
project name is set, derived index names start with it; "Move indexes to the project's names" copies
existing ones across without re-embedding. Settings -> Search keeps the store, the embedding model and
the Index button, and shows where the index is written.

**\`search_docs\` and \`search_team_skills\` stay in this project** by default — its skills and tools,
plus anything with no project label. They take \`project\` ("all", or another project's name) and
\`author\`, used when you ask to look wider, elsewhere, or at one person's work.

**The dispatcher** is on by default. Tools are registered but not advertised, and the model finds
them with \`search_docs\` — so the prompt does not grow with the size of your tool catalogue. It
is a prompt-size control and **not** a security control: a hidden tool is still callable. Use
modes and the approval gate to withhold a capability.

**With a search index, the built-in integrations move there too.** When the dispatcher is on and a
documentation index is configured (a vector store and an embedding model), the Excel, Outlook,
Confluence, Jira, Bitbucket, Jenkins, AutoSys, JupyterHub, S3, API, data and Python tools leave the
prompt: their full instructions live in the index, and the prompt keeps a short list naming every one
of them, telling the assistant to call \`search_docs\` before using one or planning a job in that area.
With everything switched on that is roughly 38,000 tokens of tool definitions down to about 11,000 on
every request. **Without an index nothing changes** - every tool stays listed in full, because finding
a tool by name alone is not reliable enough to hide it. The file, edit, command and Rust file tools are
always listed, because nearly every conversation uses them.

**Switching over is automatic.** The message after you configure an index already uses the lighter
prompt, and the tool documentation is indexed in the background within seconds - so that first message
finds tools by name, and later ones by meaning. Switching on another integration later (Jira, Excel, ...)
is picked up the same way. Nothing to press; the Search tab's Index button forces a full rebuild.

**If a switch here breaks nothing when it fails, that is deliberate.** With the backend down,
\`search_docs\` falls back to matching names, the search tools are simply not offered, and chat,
editing, commands and MCP never touch it.
`,
  },
  {
    id: 'local-qdrant',
    title: 'Qdrant on this computer, carried by Fire Code',
    keywords: [
      'local qdrant', 'qdrant.exe', 'bundled qdrant', 'native qdrant', 'qdrant on this computer', 'qdrant folder',
      'where are vector files', 'vector files folder', 'qdrant storage', 'qdrant directory', 'index mail locally',
      'email indexing without a server', 'without a qdrant server', 'index mail without', 'qdrant not running', 'start qdrant', 'stop qdrant',
      'qdrant space', 'qdrant size', 'how much space qdrant', 'qdrant disk', 'qdrant using',
    ],
    body: `
**For alert monitoring** it can hold an alert feed's **meanings cache** (alike alerts worded differently) - optional;
see the alert-feeds topic for what monitoring needs and what works without it.

**Fire Code carries Qdrant** (qdrant.exe), so vector search can run on this computer with nothing else installed.
Light Code (VS Code, the Node host) uses Fire Code's copy when Fire Code is installed - only Fire Code's package is
large. **Settings → Search → Local Qdrant (Fire Code)**, shown only where it is available:

**How much it takes**: Settings → Search → **Storage** shows the size of its folder (every file in it, whether or not
it runs) and the room left on that drive, coloured by how full the drive is.

- **Folder for its vector files** (\`localQdrant.storageDir\`): blank is the default under your local app data. Browse
  or type a folder; a fast local disk is best. Changing it starts Qdrant on the new folder at its next use; the old
  folder is left as it is, and what was indexed there is indexed again.
- **Stop after unused for** (\`localQdrant.idleMinutes\`, default 30).
- **Add as a search connection** and **Use it for mail indexing** (Settings → Outlook then indexes mail into it).

It starts when something first needs it, listens only on 127.0.0.1 with its own key (no key, no answer), has its
telemetry off, and is shared by every Light Code and Fire Code window of yours. Both settings are yours only - a
repository cannot set them, and they are not exported.
`,
  },
  {
    id: 'office',
    title: 'Excel, Outlook and Teams on Windows',
    keywords: [
      'excel', 'outlook', 'spreadsheet', 'workbook', 'email', 'mail', 'macro', 'vba', 'com',
      'draft', 'attachment', 'compose',
      'write an email', 'send an email', 'write a mail', 'draft an email',
      'outlook busy', 'outlook is busy', 'outlook slow', 'old emails', 'old mail', 'archive', 'outlook folders not found', 'folders not detected', 'outlook many chats', 'outlook connection',
      'search outlook', 'outlook not responding', 'recalculate', 'shift f9', 'f9', 'calculate',
      'manual calculation', 'stale values',
      'pivot table', 'pivot tables', 'pivot chart', 'excel chart', 'chart in excel', 'graph in excel', 'combo chart',
      'teams', 'microsoft teams', 'message a colleague', 'tell a team member', 'chat',
    ],
    body: `
**Settings → Tools** for the switches, **Settings → Outlook** for the mail index. Both off by
default, both **user-scope only** (config:office), and **Windows only** — they attach over COM to
an application on your desktop. The COM work is done by the Rust helper (\`fire-fs.exe\`, carried by
the Windows VS Code package, the Windows Node host package and Fire Code), **never by PowerShell**: a
hidden PowerShell started by an editor raised security alerts on managed machines. Without the helper
(another platform, or a shared server) these tools are not offered.

**Teams** (its own switch in the same panel, config:office.teams): \`teams_open_chat\` opens a Teams
chat with colleagues, named by email, with a message already typed in - say, a pull request and its
link. It uses Teams' own \`msteams:\` link, handled by the Teams desktop app under your account (no
Graph API; new Teams has no automation interface). Long messages do not fit in a link; a title and a
link do.

**Sending**: ask it to message, tell or inform someone and it sends - it asks to open the chat *and
press Enter*, and the approval says so in capitals. Ask for a draft instead and it only types the message. Enter is pressed only once a Teams window has been in front,
unchanged, for 2.5 seconds, and is still in front at that instant - a keypress goes to whatever window
has focus, and Enter in a terminal runs what is typed there. If Teams does not come to the front within
20 seconds, or you click elsewhere, nothing is pressed and it says the message was not sent. A keypress
cannot confirm delivery, so glance at the chat if it matters.

**Recalculating** (\`excel_calculate\`): a range on its own, a sheet (as Shift+F9), a workbook, or
every open workbook (F9; full for Ctrl+Alt+F9). It reports whether calculation is set to manual -
the usual reason values look stale - and what a small range shows afterwards, and can select the
range so you see it. It asks first, like other changes to a workbook.

**Charts** (\`excel_chart\`): from data already in a sheet - column, bar, line, pie, doughnut, area,
scatter, bubble, radar, and on Excel 2016 or later histogram, pareto, waterfall, treemap, sunburst,
box-and-whisker and funnel. Choose the columns (\`A1:A20,C1:D20\` picks columns A, C and D), titles, axis
titles, legend, data labels and the value axis's number format. A **combo chart** is a column chart
with some series given another type, optionally on a secondary axis. It can list, change or delete
existing charts, and take a picture of one so the assistant can check it shows what you asked for. The
result lists the cells each series plots.

**Pivot tables** (\`excel_pivot_table\`): name the column headings for rows, columns, values (sum,
count, average, max, min and others, optionally as a percentage of the total, row or column) and report
filters; it goes on a new sheet unless you say where, and can draw a pivot chart beside it. The approval
shows the data's headings and flags any name that is not one of them. It can also read, refresh (after
the data changes) and delete pivot tables. Both tools ask every time and leave the workbook unsaved -
ask it to save the workbook to keep them.

**They attach; they do not launch.** The question people have is about the workbook in front of
them, with unsaved edits, so answering it by starting a second invisible copy would be worse than
refusing. Two exceptions, both because there is nothing to guess at: opening a workbook by a path
you named, and creating a new one.

**Excel.** List open sessions, read ranges, and — the one that justifies the rest —
\`excel_trace_cell\`, which walks a formula back through its precedents, across sheets, to raw
input. That is the "why is this #DIV/0!" question, and Excel's own precedents only cover the
current sheet. Also: create, save and restructure workbooks, evaluate a formula without writing it
anywhere, and read, check and run VBA.

**Every Excel write leaves the workbook dirty on purpose.** Closing without saving is the undo, and
it is the only undo this product has over somebody else's spreadsheet. Saving is therefore its own
separately approved tool.

**VBA needs one Trust Center setting**: "Trust access to the VBA project object model". Without it
the project reads as empty rather than blocked, so the tools say which setting to turn on.

**A saved \`.msg\` file** is read with \`read_document\`, on any platform and with no Outlook
running - subject, from, to, cc, sent time and attachment names above the body. **Drag the email
into the chat instead** and its attachments are read as well. \`outlook_read_email\` also reads a
message's attachments (PDF, Word, Excel, attached emails, text; pictures are shown).

**Outlook.** List folders, search, read a message, and open one on screen. Mail formatting is
preserved as annotations — in an alerting mailbox the red line often *is* the message, and the
plain-text rendering drops it.

**When Outlook is busy or slow.** Outlook that is sending, receiving or syncing turns automation
away for a while; Light Code now waits that out inside each call (up to 30 seconds) instead of
failing at once. If a request still runs out of time, the helper that talks to Outlook is restarted
on the spot, so the requests after it do not fail too — that is what "Outlook might be busy" over
and over used to be. A request can also wait on a window in Outlook — its security prompt ("A
program is trying to access e-mail address information…") holds a request until somebody answers
it. If this machine is simply slow, raise the time in Settings → Tools.

**Finding old mail.** Give a **date range** — "between 1 and 31 March" — so Outlook filters it
itself; without one, a search starts from today and reads backwards. Say which folder: old mail is
often in an **Archive** folder or an **Online Archive** mailbox rather than the Inbox (ask it to
list the folders). Text to look for is filtered by Outlook too, and a search that looks at 2,000
messages without finding enough stops and says so rather than timing out. Mail older than what
Outlook keeps on this computer comes from the server, so it is slower; the indexed mail search
(below) is fastest for anything it has indexed.

**Composing mail.** \`outlook_create_draft\` fills in recipients, cc, bcc, subject, body,
attachments and images embedded in the body, and **shows it to you**. It cannot send: you read it and press Send, or close it — closing is what offers to save,
so deciding against it leaves nothing behind. **Only a scheduled prompt can send by itself**, to addresses you approve on
that schedule (Settings → Schedules; ask about "schedules").

**Indexed mail** (config:mail) keeps configured folders searchable and answers the questions
embeddings are bad at — "any alerts in the last six hours", "does this happen every day at the same
time". Received time, folder, sender and status tag are exact filters; meaning only ranks what the
filters already produced.

**Several chats or windows at once.** Every Fire Code chat and every VS Code window has its own Outlook helper; they
now **take turns** - one Outlook request at a time on this computer - instead of asking Outlook all at once, which made
it refuse as busy and left the folder list empty. The mailbox's folder tree is walked once and shared by all of them
(Refresh in the Outlook tab walks it again), and the mail index is synced by one chat of a codebase at a time. A
request that waits too long for its turn says another chat is using Outlook; try again in a moment.

**The folder list is partial ("Outlook answered slowly").** Listing a mailbox's folders stops at the request's time
limit and shows what it found - every mailbox's top levels first - instead of failing. Public Folders are not walked
(thousands of folders on Exchange). Refresh lists more; a folder not shown can still be typed by its full path.

**"Outlook did not answer within 60s" while scanning a mailbox, with no prompt on screen.** A mailbox that is not cached
on this computer (Exchange online mode) is read from the server message by message, and a large one cannot be read in
one request. Indexing now reads to a time limit (the tool timeout less 15 seconds), keeps what it read, and carries on
from there on the next pass; each folder gets its share of the time, and a folder it did not finish is read again rather
than taken as having no older mail. Raising Settings → Tools → timeout gives each pass longer.
`,
  },
  {
    id: 'jira',
    title: 'Jira issues',
    keywords: [
      'jira', 'issue', 'ticket', 'bug', 'story', 'jql', 'backlog', 'transition', 'status',
      'log a bug', 'raise a ticket', 'move to done', 'comment on issue', 'component', 'attach to ticket',
      'assign ticket', 'custom field',
    ],
    body: `
**Settings → DevOps → Jira**: the site address, a personal access token, and optionally a default
project key, a CA file and the skip-verify escape hatch. Off until switched on; **user-scope only**
(config:jira). The token is kept in secure storage and never shown again. **Test connection** says who
the token belongs to.

Jira **Data Center / Server** only; Cloud is not supported.

**Four tools.** \`jira_search\` (plain words, or JQL passed through as written), \`jira_read_issue\`
(every field with a value — custom fields included — the description, comments, attachments, links,
sub-tasks and the status moves available right now; it can also look at attached images),
\`jira_project\` (a project's issue types, components and versions, and every field a new issue of a
type takes, with custom field ids and allowed values), and \`jira_write_issue\`, which creates an
issue or updates one by key. In one call it can set summary, description, priority, labels,
assignee (\`me\`, a username, a name or an email), components, fix and affects versions, due date,
parent, and **any other field by id** through \`fields\`; attach workspace files and drawn diagrams,
shown inline in the description with \`!name.png!\`; link other issues; comment; and move the status.

**Every write asks first.** An update shows the description diffed against the issue as it is now,
every other field from what to what, each file with its size, each link, the literal comment, and
where the status would move. A component or version the project does not have, a person who cannot
be identified, or a move that does not exist is named as refused before you approve. If an upload,
comment or move fails after the fields were saved, the result says exactly which part did not happen.
`,
  },
  {
    id: 'jenkins',
    title: 'Jenkins builds, logs and Jenkinsfiles',
    keywords: [
      'jenkins', 'ci', 'build', 'pipeline', 'jenkinsfile', 'job', 'console log', 'build log',
      'why did the build fail', 'failed build', 'start a build', 'trigger', 'rerun', 'replay',
      'stop build', 'abort', 'queue', 'agent offline', 'api token', 'sso',
      'create job', 'new job', 'clone job', 'copy job', 'modify job', 'job parameters', 'add parameter', 'job config', 'config.xml',
    ],
    body: `
**Settings → DevOps → Jenkins**: the site address, an **API token**, your **Jenkins user id**, and
optionally a default job (\`folder/name\`), a CA file and the skip-verify escape hatch. Off until
switched on; **user-scope only** (config:jenkins). The token is kept in secure storage. **Test
connection** says who the token belongs to.

**Getting a token, single sign-on included.** Sign in to Jenkins in the browser as usual, open
\`<your Jenkins>/me/security\` (or click your name → Security), API Token → **Add new Token**,
and copy it at once — Jenkins shows it only once. Your user id is the last part of your profile
address, \`/user/<id>\`. Token plus user id is sent as HTTP Basic, which works behind SAML or
OpenID Connect sign-on. If your administrators have turned API tokens off and your SSO plugin accepts
an access token as a Bearer token, leave the user id empty and paste that token instead.

**Reading** — never asks beyond the ordinary gate:
- \`jenkins_find_jobs\` — jobs by name, through folders, with their last status.
- \`jenkins_job\` — health, the last ten builds, the last good and failed build, and the parameters
  the job takes with defaults and choices.
- \`jenkins_build\` — one build: result, who or what started it, parameters, commits, pipeline
  stages and their status, failed tests with their errors, artifacts. Start here for "why did it fail".
- \`jenkins_build_log\` — the console log without loading all of it: the end, only lines matching a
  pattern (with context), or the failed steps of one pipeline stage.
- \`jenkins_queue\` — what is waiting and why, and which agents are offline.
- \`jenkins_check_jenkinsfile\` — validates a local declarative Jenkinsfile with your Jenkins's own
  linter. Changes nothing.

**Acting** — always shown to you first, never available to a schedule:
- \`jenkins_start_build\` — starts a build, with parameters; the preview lists every value, defaults
  included, and names any parameter the job does not have.
- \`jenkins_stop_build\` — aborts a running build.
- \`jenkins_try_jenkinsfile\` — **does my local Jenkinsfile run?** Replays a recent build of a pipeline
  job with the local file as its script — the job's real agents, credentials and parameters, nothing
  committed — and waits (10 minutes by default) for the answer: success, or the failing stage and the
  end of its log. Needs a pipeline job that has run at least once and the Replay permission. Run
  \`jenkins_check_jenkinsfile\` first; it is instant and catches syntax and unknown steps.

- \`jenkins_write_job\` — **create a job, copy one into a new job, or change a job**. "A job like
  platform/api but with a HOTFIX branch parameter" is a copy with new parameters. Parameters are set by
  name, type (string, text, boolean, choice), default, description and choices, or removed; anything
  else (script path, branch, schedule, agent label) is an exact edit of the job's config.xml. The
  approval shows the diff of the configuration Jenkins will be sent - against the job copied, or the job
  as Jenkins holds it now - and it **cannot be set to always allow**. It never deletes a job, never
  creates or copies over an existing one, and refuses to save if the job was edited on Jenkins after
  you were shown the change. Ticking **My access is read-only** removes it with the other acting tools.
  Needs the Job/Create or Job/Configure permission on your Jenkins.
`,
  },
  {
    id: 'autosys',
    title: 'AutoSys jobs, status, logs and dependencies',
    keywords: [
      'autosys', 'workload automation', 'wcc', 'jil', 'sendevent', 'autorep', 'force start',
      'force_startjob', 'on hold', 'on ice', 'kill job', 'change status', 'job definition',
      'job dependencies', 'condition', 'box', 'average run time', 'how long does', 'eta', 'when will it finish', 'usual start time', 'normal start time', 'predecessors', 'upstream jobs', 'top most job', 'why has my job not started', 'job failed', 'job log',
      'apigee', 'gateway', 'token url', 'client id', 'client secret', 'oauth', 'consumer key', 'consumer secret',
      'machine', 'agent', 'running on', 'jobs on host', 'long running', 'global variable', 'calendar',
      'run calendar', 'what runs at', 'scheduled', 'start times', 'read only', 'read-only', 'readonly access',
      '403', 'forbidden', 'test connection details', 'service account',
      'rerun', 're-run', 'started manually', 'who started', 'manual run', 'run history', 'runs today',
      'last n hours', 'aews', '404', 'wrong address', 'addresses', 'urls', 'endpoints', 'wiki', 'share addresses',
    ],
    body: `
**Settings → DevOps → AutoSys**: the web services address, as far as the web services' own prefix (for
example \`https://autosys.example.com:9443/AEWS\`), your **username** and **password**, and optionally a default
job pattern such as \`PAY_*\`, a CA file and the skip-verify escape hatch. Off until switched on;
**user-scope only** (config:autosys). The password is kept in secure storage. **Test connection**
signs in without listing any jobs; with **Job to check in Test connection** filled in
(config:autosys (testJob)) it reads that one job's definition instead - the same request as
\`<site>/job/<name>\` in Postman, so the two answers can be compared. Under its result, **Details** shows every request it made and what
came back - the address, HTTP status, response headers and the start of the body, the gateway's token
request first - with passwords, tokens and secrets masked; open by default when the test failed, with a
**Copy details** button for whoever runs the service. Details begin with **Likely cause**, the first step that failed
read in plain words (a name that does not resolve, a certificate not trusted, a redirect to a login page, what a
401, 403 or 404 usually means there), and each step says the same - for Confluence, Jira, Bitbucket and Jenkins too.
**A pattern finds only some jobs?** Many servers answer a page at a time; when an answer says it has more (a total,
a "next" link), the status and find tools say how many came back of how many, and to add the server's page-size
parameter to the address in config:autosys (paths) - autosys_check_addresses shows what each address answers. Error messages name the HTTP status (401 not signed
in, 403 forbidden - signed in but that account is not allowed) so they can be compared with Postman.

**Read-only access?** Tick **My access is read-only** in the panel. The tools that change things
(\`autosys_send_event\`, \`autosys_apply_jil\`) are then left out entirely and the reading tools tell
the assistant the access is read-only, so it explains what someone with access would need to do instead
of trying. The same tick box is on Confluence, Jira, Bitbucket and Jenkins (config:autosys (readOnly)).

**Behind an API gateway (Apigee)?** Fill in **API gateway (Apigee)** in the same panel — typing a
token URL ticks "Sign in through the gateway" — and press the panel's one **Save**, which stores the
site address and the gateway together. Test connection runs against what is saved and says on the
page what it is still waiting for; a refused save is explained there too. Enter the **token URL** (where the token is issued — usually a
different address from the AutoSys API), the **consumer key** and **consumer secret** (Apigee's names
for the client id and secret; the secret is kept in secure storage), and a scope if the gateway asks
for one. The token is fetched with those **alone** — your AutoSys username and password are never sent
to the token URL — kept in memory only, renewed before it expires, and sent with every call to the site
address. The **client certificate** comes from Settings → Network unless you
name one under *Client certificate* (certificate and key, or a PFX, plus a passphrase); the same
certificate is presented to the token URL and to the API. If the token request is refused with 401
and the secret is right, switch *How the consumer key and secret are sent* between the request body
and a Basic header — gateways differ. **Gateway token and AutoSys username and password together** (an AutoSys that wants both, plus the
certificate, for job status, details and actions): tick *Also send the AutoSys username and password
with each job call (HTTP Basic)* — it sends the username and password entered above as Basic on every
AutoSys call, alongside the gateway's token, and never on the token request. **Or paste the whole header
value yourself** in *Header value* (for example \`Basic \` followed by the base64 of username:password -
in Python \`"Basic " + base64.b64encode(b"user:pass").decode()\`): it is sent exactly as stored, kept in
secure storage, and the username and password are then not needed. *Header name for the sign-in* takes
whatever your gateway expects (for example x-api-authorization-header-for-service-provider), and is
editable if it was mistyped. One header holds one value, so the two must go in different headers:
usually the token in a gateway header (Advanced → *Header the token is sent in*, such as
x-apigee-token) and the Basic sign-in in Authorization, or the token in Authorization (Bearer) and the
sign-in in a header of its own. The panel warns before saving if both would land in the same one. *Advanced* covers the grant type, where the token and its
expiry sit in the response, the header and prefix it is sent with, extra headers (an API key, say)
and extra token parameters (config:autosys).

Without a gateway, it talks to AutoSys's REST web services (AEWS) with HTTP Basic. **The site address is used
exactly as typed, so include the web services' own prefix** - usually \`https://autosys.example.com:9443/AEWS\`.
Light Code adds only the resource and its query to it (\`/job\`, \`/job-run-info?filter=...\`, \`/event\`,
\`/jil\`); a 404 from Test connection usually means the prefix is missing or doubled - its Details show the
exact address used. A server that answers
elsewhere can be pointed at with config:autosys (paths) — one template each for jobs, job,
runInfo, jobRunInfo, boxMembers, event, jil, log, machines, machine, globalVariables, calendar,
extendedCalendar, runHistory and eventHistory. A tool whose address this server does not answer says which of these to set.

**Your office's server answers at other addresses?** (Test connection 404, one job works but \`JOB*UK\`
does not.) Fill in **Job to check in Test connection** with a job that exists, and ask the assistant to
**"find the AutoSys addresses"**. \`autosys_check_addresses\` tries the saved addresses and the usual
layouts (\`/v1\`, \`/AEWS\`, \`/AEWS/v1\`, \`/api/v1\`, other query forms) with that job and says what each
answered, with the field names. **If your wiki documents the AutoSys REST service**, ask it to read that
page first (Confluence configured: it searches and reads it; otherwise drop the page into the chat) - it tries
what the page names, since a wiki page can be out of date and the server cannot. \`autosys_set_addresses\`
then saves the ones that answered: it asks **every time**, the prompt shows the addresses before and after
with each changed one tried live, and it is never available to a schedule or with read-only access.
Addresses must be paths on your site (\`/v1/job/{job}\`) - never another host - and the ones that send
(events, JIL) are never tried. Placeholders: {job}, {pattern}, {filter:name} (\`name==PAY_LOAD\` for one job, \`name=@PAY_*\` for a pattern - \`=@\` is how AutoSys matches a wildcard), {runNum},
{type}, {machine}, {calendar}. Even without any of this, a **pattern** works on a server with no pattern
status address: the jobs are listed and each one's status read in turn.

**Share all of AutoSys**: Settings → Export, tick only **AutoSys** - the site, addresses, gateway (token address, client
id, headers), test job and read-only setting, without your user name or any password or secret; importing it with only
**AutoSys** ticked replaces the importer's AutoSys settings and nothing else, keeping their own user name.

**Share only the addresses**: Settings → Export, tick only **AutoSys addresses**; colleagues import the
file with that section ticked. It carries config:autosys (paths) alone, so their own site, sign-in and
other DevOps settings are not touched. The assistant can write the same file (\`light_code_export_config\`
with the section \`autosysAddresses\`), for example next to an onboarding page.

**Reading** — ordinary read tools, which you may set to always allow:
- \`autosys_find_jobs\` — jobs matching a name pattern, with type, box, machine and owner, narrowed by
  what their definitions say: the **machine** they run on, **owner**, **box**, **type**, a **calendar**
  they use, or text in their **command** ("which jobs call load_gl.sh").
- \`autosys_job\` — job definitions in JIL terms with each job's status, and a box's members. One
  job, a list, or a **pattern** for every matching job; for many jobs ask for just the attributes
  you need ("the command and start times of every PAY_* job").
- \`autosys_status\` — like autorep: status, last start and end, exit code, run number. One job, a
  pattern, or **several at once** ("PAY_LOAD and every GL_* job"), with a count by status first and
  failures at the top; \`only\` narrows to FAILURE, or to several statuses at once. Also by
  **machine** ("what is running on host X"), by **time** ("what failed in the last 6 hours"), and
  **long runners** ("running longer than 2 hours", each with how long it has run).
- \`autosys_runs\` — **today's runs, or the last N hours**, for a list of jobs: each run's start, end,
  status and exit code, and **how it was started** - on its schedule, **by hand** (a STARTJOB or
  FORCE_STARTJOB event shortly before it, with **who** sent it and when), or an automatic retry.
  It needs the server's run history and event history; where those live elsewhere set
  config:autosys (paths) runHistory and eventHistory, and the tool names which one is missing. A run
  with no event record is reported as "not known", never guessed as scheduled.
- \`autosys_run_stats\` — **how long a job usually runs**, from its run history (last 30 days, or as many as you
  say): typical (median), average, fastest, slowest, and the time nine runs in ten finish within - successful runs
  only when there are any. For a job **running now**, an **ETA in local time**: when it should finish at its typical
  run time, the likely latest, and whether it is already running longer than usual.
- \`autosys_usual_start\` — **when a job normally starts**, in local time, especially one with no start time that a
  dependency or its box starts. Two answers side by side: what its run history shows (the usual time of day,
  measured around the clock so a midnight job comes out right, and the range nine starts in ten fall in; manual
  starts and retries left out), and what its **definitions** imply (its predecessors up to jobs with start times,
  each with its typical run time - "GL_EXTRACT starts at 01:00 -> PAY_LOAD after it (01:30) -> this job (02:10)").
- \`autosys_predecessors\` — **every predecessor of a job, all the way up**, from the job definitions: each job its
  condition names (met or not) and the box it sits in, then theirs, until the topmost jobs (no condition, no box),
  each with its status, last start and end, and its start schedule at the top. Ends with what is not met and what
  failed. With eta, predecessors running now get an ETA too - "when will my job start?".
- **Both read the condition and box wherever the server puts them**: any spelling (\`condition\`, \`Condition\`,
  \`job_condition\`), one level down (a definition wrapped in \`job\` or \`attributes\`), or a \`condition:\` line in
  raw JIL text. When a job with no start time shows neither, they say so and list the fields the server did
  return - then the job address (config:autosys paths.job) does not return the whole definition; find one that
  does with \`autosys_check_addresses\` or the office wiki.
- Ask it to **follow a job until it finishes**: it checks the status, waits, and checks again.
- \`autosys_job_log\` — a job's stderr or stdout, the end of it or matching lines. If the server
  offers no log endpoint, it says which file on which machine the job writes to instead.
- \`autosys_dependencies\` — **why has it not started?** Upstream: each job its condition names
  (success, failure, done, notrunning, terminated, exit code) with its status and whether the
  condition is met, following unmet ones further up, and the box it runs in. Downstream: the jobs
  whose conditions name it, and a box's members.
- \`autosys_machines\` — machines (agents) like autorep -M: definition and status, and for one machine
  the jobs **running on it now** and the jobs **defined on it**, each with its status.
- \`autosys_schedule\` — **what starts when**, from the definitions' start times, start minutes, days and
  run calendar: "what runs between 2 and 4 am", "what is scheduled on Saturday", "what starts on host X
  tonight", in start order, optionally with each job's current status. Jobs started only by a condition
  or their box are counted rather than listed.
- \`autosys_calendar\` — a calendar's dates (between two days, or whether one day is in it), or an
  extended calendar's rules: "will this job run on the 31st?".
- \`autosys_global_variables\` — global variables like autorep -G, for conditions such as
  \`v(RUN_DATE)\`.
- There is no run-history tool: the web services report each job's latest run; earlier runs are in
  AutoSys's own reports.

**Changing** — asked **every time**, and cannot be set to always allow; never available to a
schedule:
- \`autosys_send_event\` — force-start, start, kill, hold, ice, no-exec, change status or priority,
  comment. The prompt shows the equivalent \`sendevent\` and what the event will do.
- \`autosys_apply_jil\` — insert, update or delete job definitions. The prompt shows the whole JIL
  and says plainly when it deletes.

Whether any of it succeeds is still decided by your AutoSys permissions.
`,
  },
  {
    id: 'bitbucket',
    title: 'Bitbucket pull requests',
    keywords: [
      'bitbucket', 'pull request', 'pr', 'review', 'diff', 'branch', 'repository', 'repo',
      'open a pull request', 'comment on pr', 'file on branch', 'stash', 'merge', 'merge pull request',
      'tag', 'release tag', 'create tag', 'http access token', 'project token', 'repository token',
      'did not recognize the token', 'not recognised the token', 'git sign-in', 'git credentials', 'credential manager', 'use git',
    ],
    body: `
**Settings → DevOps → Bitbucket**: the site address, a personal access token, and optionally a
default project key and repository slug, used when a request names no repository. Off until switched
on; **user-scope only** (config:bitbucket).

Bitbucket **Data Center / Server** only; Cloud is not supported.

**Five tools.** \`bitbucket_pull_requests\` lists them, \`bitbucket_read_pull_request\` reads one with
reviewers, every comment (with its file and line) and the diff, \`bitbucket_read_file\` reads a file
at any branch, tag or commit, \`bitbucket_write_pull_request\` opens a pull request or comments on
one, and \`bitbucket_merge_pull_request\` merges one and can then tag the merge (e.g. \`v1.4.0\` on
master). Every write asks first, showing the literal text.

**Merging only after a person has approved.** The merge is refused unless a reviewer has approved,
nobody has marked it "needs work", there are no conflicts, and Bitbucket's own merge checks pass; the
refusal says which. Checked again at the moment of merging. If the merge succeeds and the tag does not
(say the tag already exists), it says so - the merge is not undone. Neither runs in a schedule.

**It cannot approve or decline — deliberately.** Those are a reviewer's decisions about somebody's
work, made under your name; commenting is what the assistant contributes to a review. To tell the
reviewer about a new pull request, it can open a Teams chat for you to send (see the Office topic).

**Behind single sign-on (SAML).** Everything goes through Bitbucket's REST API, which accepts the
personal access token; files are read with its \`browse\` resource a page of lines at a time. Earlier
versions read files from the web \`/raw/\` address, which a SAML site sends to the login page
whatever the token - so pull requests worked and files did not. If a call still comes back as "a web
page instead of data", the site address is going through the login portal: use the server's own
address. Granting the token more permission does not help with this; it is not a permission problem.

**Project and repository HTTP access tokens** (not tied to a person) are accepted: Bitbucket's "who am I" answers
nothing for them, so the sign-in is confirmed from the user name Bitbucket reports on an ordinary REST call instead.
If Test connection still says the token was not recognised, check the token has not expired and was copied whole.

**Use git's sign-in instead of a token.** Tick it under Settings → DevOps → Bitbucket and Light Code asks git for the
credentials it already uses to push to this site (\`git credential fill\` - Git Credential Manager, the Windows
credential store, whatever git is set up with), never prompting: if git has none stored, it says so. They are read
when needed, kept in memory for five minutes, sent only to the Bitbucket site, and never written anywhere. Test
connection shows them masked.
`,
  },
  {
    id: 'team-repository',
    title: 'Team repository for skills and tools (Bitbucket)',
    keywords: [
      'team repository', 'team repo', 'skills repository', 'tools repository', 'commit skills', 'push skills',
      'push tools', 'share skills with team', 'sync skills', 'git for skills', 'branch for skills',
      'cannot commit to main', 'bitbucket skills', 'skills and tools', 'commit our skills', 'team skills branch',
    ],
    body: `
**Settings → DevOps → Team repository for skills and tools.** Offered once Bitbucket is set up: the
repository is reached with that site and its personal access token, through Bitbucket's REST API -
nothing is cloned and git is not needed. It is a separate repository from your working folder's
(config:teamRepo): project key, repository slug, a **branch** (if your team cannot commit to main,
name another - it is created from the default branch when missing), an optional folder holding
\`skills/\` and \`tools/\`, and how often to sync. User-scope only; it travels in export under DevOps.

**Two-way, every few minutes, and soon after you save.** The first sync commits every skill and tool
you already have; after that, each one you write or change is committed directly to the branch, and
your colleagues' are brought into a local copy that joins your skill and tool folders read-only.
Tools from the repository still need approving once on each machine before they run.

**Nothing is overwritten.** A file changed both here and in the repository since the last sync is
listed as not synced, on the panel and in Settings → Usage → Needs attention; a commit Bitbucket
refuses because someone committed first is the same. A skill or tool you **delete** stays in the
repository until somebody removes it there - the panel lists them.

**With S3 buckets too.** Everything skills and tools load from is committed - the folder new ones are
saved in, the project's .lightcode folders, **and the S3 bucket folders** - so a team that keeps its
skills and tools in a bucket gets all of them in the repository. Never the repository's own copy, so the
two syncs cannot bounce files between them. Two colleagues committing the same bucket file meet as
identical content, which is agreement, not a conflict; an edit someone makes in the bucket is committed
by the next sync. The same name in two folders here is one file when identical; when the copies differ,
the one Light Code uses is committed and the other is listed.

**Deleting one for the team.** Use **Delete everywhere** on the skill (Settings -> Skills) or tool (Settings -> Python): it lists every copy - this computer, S3 bucket folders, the repository - before removing them, and replaces the repository file with a "deleted" marker that every Light Code honours. See the skills topic for the details.

**Where new ones are saved.** While the repository is on, new skills and Python tools are saved in a
folder of its own outside the project (the panel shows the path), so they never land in the project's git.
A folder you chose in Settings -> Skills or Settings -> Python, or an S3 bucket folder marked "Publish",
still wins. Skills and tools already in the project's .lightcode folders keep loading and are committed
too. The agent can read every skill and tool folder, wherever it is, without asking.

**Starting with the repository alone** needs no S3 bucket: set up Bitbucket, fill in this panel and press
Sync now. Everyone's skills and tools come down; yours are committed as you create them.

**Python tools from the repository** need approving once on each machine, like any shared tool. Tool code
approved before (from a bucket, say) with exactly the same content is recognised and not asked again.

**"Newer in the repository"** (grey, not red): a colleague's change reached the repository before your
bucket sync brought it here. Your copy is unchanged, so nothing clashes; it clears once the bucket syncs.
**"Not synced - changed both here and in the repository"** (red) means both sides really changed. Compare
your copy with the team copy, keep one, and the next sync agrees. Line-ending differences (Windows CRLF
against LF) are not counted as changes.

**Do I still need the S3 bucket?** Either is enough to share: the bucket delivers files to everyone's
machine, and the repository does too while keeping history and diffs. With both on, the same file in both
is one file. A team can switch the bucket folders off and use the repository alone: **Use the repository
instead of the S3 bucket**, in the same panel. **Check** syncs the bucket and the repository, then makes sure
every skill and tool in the bucket folders is in the repository with the same content, listing anything that
is not. Only after a clean check can **Switch bucket folders off** be pressed, and it checks once more first.
It switches the skills and tools bucket folders off together and only unticks them - nothing is deleted in the bucket or on this computer, and ticking them again in
Settings -> S3 undoes it. Afterwards new skills and tools are saved in the project's folders and committed to
the repository, and what came from the bucket loads from the team copy (tools approved before stay approved
when their content is the same). Colleagues still using only the bucket stop receiving yours, so switch over
together.

Problems from syncing in the background (the repository, buckets, tools that did not load) show in
**Settings → Usage → Needs attention**.
`,
  },
  {
    id: 'branches',
    title: 'Several branches at once, side by side',
    keywords: [
      'branch', 'branches', 'worktree', 'git worktree', 'different branches', 'another branch', 'switch branch',
      'work on two branches', 'parallel branches', 'branch folder', 'new chat on a branch', 'open branch',
      'close branch', 'run and debug a branch', 'port offset', 'setup command', 'pnpm install in branch', 'branch chat', 'vscode folder in branch',
      'vs code settings', 'copy vscode settings', 'launch.json in branch', 'settings from master',
    ],
    body: `
Work on several branches of one repository at the same time, each in its own folder - git worktrees, part of
git since 2015. You clone once; opening a branch makes a folder for it beside the repository
(<repo>.worktrees\\\\<branch>, or under config:branches (folder)), sharing the repository's history. Nothing is
downloaded again, your codebase stays on its own branch, and a commit in any branch folder is in the one
repository straight away.

The folder gets a short name, never the whole branch name: the Jira key when the branch has one (PAY-1234), else the
branch name if it is short, else its last part cut to 20 characters. Long branch names made long paths, and Python
libraries with deep folders then failed on Windows' 260-character limit. The full branch name is under the chat
name, and its tooltip shows both the branch and the folder. Folders made before this keep their names.

**VS Code**: Light Code: Open Branch in New Window (Command Palette, or the branch button in Source Control)
lists local branches, fetched remote branches and those already open, plus New branch… - which starts from
the repository's main branch (the remote's default, else main or master) unless you pick another. The branch opens in a new VS Code window - running, debugging and terminals there use that
branch's files and its own launch.json, with its own Light Code. Light Code: Branches lists every branch folder
with its state (clean, uncommitted changes, commits not pushed) to open it or close it.

**Fire Code**: New chat on a branch… (the + button, a tab's right-click menu, or the codebase's) lists every
branch to pick from, and has a New branch box at the top: type a name and it is made starting from the main
branch (main or master) unless you pick another. The branch opens as a chat tab working in its own folder. Each tab shows its chat name with the branch underneath (trimmed when long - a Jira key is kept
whole - full name on hover); renaming the chat never changes the branch. Close branch… (right-click a branch
chat's tab) removes its folder and the chat. To debug a branch, right-click its tab -> Open this branch in
VS Code: that window runs and debugs the branch, and the agent in Fire Code can read the paused session
(read_debug_session). Tests run from the chat itself - ask the agent; it runs them in the branch's folder. Fire Code's Commit and push acts on the codebase's own folder; in
a branch chat, commit through the agent or git in that folder.

**Setting a branch up** (once, when its folder is first opened): config:branches (copyFiles) - files git does
not track that it needs, such as .env, copied from the main checkout - and config:branches (setupCommand),
e.g. pnpm install or uv sync (VS Code runs it in a terminal you can watch). Each branch folder has its own
node_modules or .venv, because a shared one breaks as soon as branches differ. Per project; user-scope only
(a repository cannot set a command for you), and never exported.

**.vscode and the venv**: a committed .vscode folder is part of the branch already. An uncommitted one is copied
automatically: whenever a branch folder is opened (a Fire Code branch chat, or a VS Code branch window) and has no
.vscode at all, the main checkout's is copied in - settings, launch and debug configurations, tasks - including into
branch folders made earlier. A branch folder with its own .vscode is left alone. Switch it off with
config:branches (copyVscode) set to false. A virtualenv
is never copied - it records absolute paths, so a copy breaks; give each branch its own with the setup command
(uv sync, or python -m venv .venv and a pip install), or point VS Code's python.defaultInterpreterPath at the
main folder's .venv while branches share the same dependencies.

**Running two at once**: commands and debug sessions in a branch folder get LIGHT_CODE_BRANCH and
LIGHT_CODE_PORT_OFFSET (0 in the main checkout, 1, 2... in branch folders), so a dev server can add the
offset to its port. Nothing is written into your repository for this.

**Shared or separate**: codebase instructions, skills, settings and "always allow" approvals are shared by all
of a repository's branches; checkpoints and rollback, chat history and running processes are each folder's own.
The agent in a branch folder can only change files in that folder.

**A repository with no commits yet has no branches** - git makes a branch with the first commit - so there is
nothing to open or start from until you make one (Commit and push, or ask the agent to commit). Both products
say so instead of showing an empty list.

**Safe by git's own rules**: one branch can be open in only one folder at a time; closing a folder checks for
uncommitted changes and unpushed commits first and never deletes the branch; folders stay until you close them
(not temporary). If you delete one by hand, git forgets it (git worktree prune) and committed work is safe.
`,
  },
  {
    id: 'commit-message',
    title: 'Writing a commit message',
    keywords: [
      'commit message', 'write commit message', 'source control', 'git commit', 'commit', 'scm',
      'describe my changes', 'light code button',
    ],
    body: `
**VS Code**: the Light Code button (its brackets-and-diamond mark) on the **Source Control** title bar (or the command "Write commit
message with Light Code") has the active model describe your changes and puts the message in the
commit box. When anything is staged, it describes what is staged - that is what VS Code will commit;
otherwise every change. You read and edit it, and commit yourself: nothing is committed for you. A
message you had already typed is only replaced after you agree. It uses VS Code's built-in Git
extension, so that has to be enabled.

**Fire Code**: **Write with agent** in the Commit and push dialog does the same from the codebase's own
model, describing everything changed (that dialog commits everything).

The diff is sent to the model with known secrets redacted, cut at 24,000 characters.
`,
  },
  {
    id: 'project',
    title: 'Project name, and labelling skills and tools',
    keywords: [
      'project name', 'project', 'author', 'owner', 'label', 'metadata', 'version', 'which team',
      'index prefix', 'rename index', 'who wrote this skill', 'belongs to',
    ],
    body: `
**Settings → Project**: the name of this project (config:project). Saved for this project only,
on this machine — a repository cannot set it. Blank means the folder name.

The same tab holds everything else about how this machine appears to the team: the **author**
(config:identity), the **index name prefix**, an optional fixed codebase index name, the **team
codebase aliases** (with "Attach alias to my existing index"), and **Team skills** — its aliases,
sending your skills, and testing what colleagues can see. Each box saves on its own. Team names
work on OpenSearch only.

**Export and import.** "Share settings with your team" has a *Project name and search scope*
section: exported from the project you have open, and imported into the project open on the other
machine — never as a default for every project. The author is never exported. The index prefix and
team aliases travel in the search section.

**Searches stay in this project** — or whatever **Search scope** is set to on the Project tab:
*This project*, *Only mine* (what you wrote, in any project) or *Everything*, saved per project in
config:project (searchScope). \`search_docs\` and \`search_team_skills\` return this project's
skills and tools, plus anything with no project label (built-in and MCP tools, older skills). Ask
the assistant to "look in all projects" and it passes \`project: "all"\`; name another project and it
searches that one; name a person and it limits to their work with \`author\`. The result says how
many matches were left out, so a narrow search never looks like an empty one.

**What it labels.** Every skill and Python tool Light Code saves carries its author, project,
version and the time of the save: \`author:\`, \`project:\`, \`version:\`, \`updated:\` in a skill's
frontmatter, and \`__author__\`, \`__project__\`, \`__version__\`, \`__updated__\` in a tool. Author and
project are filled in once and never replaced; the version goes up by one on each save. The author
is config:identity (owner), or the login name. The Skills and Python tabs show them.

**Existing files.** "Label existing skills and tools" lists every file here missing a label. It
**never guesses author or project** — files are mixed, colleagues' and other teams', and a wrong
label is worse than none. Version (1) and the time the file last changed are filled on their own;
author and project only on rows you tick, with the values you choose. Evidence is offered where it
exists — the git author who added the file, or the team skills index holding the same text — and
"Fill ticked rows" sets several at once. Files in the bucket folder are left alone unless ticked.
An unlabelled file still works and is still found by project searches. An approved tool stays
approved on this machine; other machines ask once for the labelled version.

Saving a skill or tool labels it only if it is **new**; saving an existing unlabelled file adds the
version and time and leaves author and project blank, since whoever edits it next is not evidence of
who wrote it.

**Index names.** Once a name is set, derived index names start with it (names typed into
config:embedder or config:retrieval are left alone). "Move indexes to the project's names" copies
existing indexes to the new names inside the cluster — nothing is embedded again — and labels each
document with the project. The old indexes are left in place to remove when convenient. Indexing
the codebase also copies the old index across by itself if it finds one.
`,
  },
  {
    id: 'http-api',
    title: 'Calling REST APIs, and their proxy',
    keywords: [
      'http', 'rest', 'rest api', 'api', 'call an api', 'try the api', 'get request', 'post request', 'endpoint',
      'negotiate', 'kerberos', 'ntlm', 'windows authentication', 'apigee', '202', 'accepted', 'poll',
      'client certificate', 'ca certificate', 'curl', 'proxy', 'http proxy', 'https proxy', 'proxy password',
      'proxy username', 'no proxy',
    ],
    body: `
\`http_request\` calls a REST API with GET or POST - give it the API's documentation and it can try the API.

**Only hosts you named.** The host must appear in something *you* wrote in this chat - typed, or in a
document you attached or @-mentioned. A host it read in a tool result does not count, so a web page or
file cannot send it somewhere else. Named the domain but not the exact host? It asks you to confirm.
**Every request asks first**, showing the method, URL, headers and body.

**Credentials**: never paste a token into the chat. Save it as a secret and write \`\${secret:NAME}\` in a
header (e.g. \`Authorization: Bearer \${secret:orders-token}\`); the approval shows the name, not the value.
**Negotiate** (Kerberos/NTLM as your Windows login): ask for "negotiate" - it goes through Windows' own
HTTP stack (WinHTTP, through the Rust helper - no PowerShell), trusts the Windows certificate store, and
takes a client certificate only as a .pfx.
**Apigee or another gateway**: name a provider profile ("use the Gateway profile's auth") and its token,
refreshing and certificates are used. **Certificates**: Settings → Network's global CA and machine
certificate always apply; a request may add a CA file, a client cert + key, or a .pfx.

**202 Accepted** is polled - the Location it names, or the same request - waiting Retry-After or a growing
interval, for up to two minutes by default (ask for longer). Headers work on every request.

**Proxy** (Settings → Network → Proxy for API calls): an HTTP proxy (for http:// APIs) and an HTTPS proxy
(for https:// APIs) - usually the same one - and hosts to reach directly. Write the login into the address,
\`http://user:password@proxy.corp:8080\`: the password is moved into secret storage and the box keeps only
the user name; leave the password out when saving again to keep it. Used by \`http_request\` only, on both
transports - with negotiate, when no proxy is set, Windows' own proxy settings apply. A proxy never applies
to localhost or 127.0.0.1. A refused address is reported on the panel.
`,
  },
  {
    id: 'python-library',
    title: 'Pricing and other Python libraries, in parallel',
    keywords: [
      'pricing library', 'pricing', 'quant', 'quants', 'dll', 'dlls', 'pyd', 'library', 'python library', 'gil',
      'parallel', 'process pool', 'many calls', 'batch', 'import my library', 'library folders',
    ],
    body: `
\`python_library\` uses a Python library installed or kept in a folder - the quants' pricing modules whose DLLs
sit beside them: **list** its functions, **describe** one (signature and documentation), and **call** one -
once, or thousands of times at once.

**Parallel without the GIL.** Calls run in a pool of Python *processes* (Fire Code's Rust helper), each its
own interpreter with its own GIL, each importing the library once and taking calls from a shared queue -
so 8 workers really run 8 prices at the same moment, whatever the library does with the GIL, without
changing it. Results come back in the order asked. A call that hangs past its timeout is stopped and its
worker restarted; one failing call does not fail the rest.

**Where the DLLs are**: tell it the folder ("the pricing library is in C:\\quant\\bin"), or save it once
in **Settings → Python → Library folders**. It is added to Python's path and to Windows' DLL search path.
If the library will not import and no folder was given, it asks you - it never searches drives. Which
Python: the tools' own, Settings → Python's interpreter, the first on PATH, or one you name.

**Results**: numbers and strings come back as themselves; a list of lists shows as a table (like the range
an Excel array formula fills); numpy arrays and pandas frames are converted. Every call asks first - the
library's code runs on this machine as you. Needs Fire Code's helper (Fire Code, or VS Code with Fire
Code installed).
`,
  },
  {
    id: 'dataframe',
    title: 'Data analysis: dataframes over CSV, Excel and the clipboard',
    keywords: [
      'dataframe', 'polars', 'pandas', 'analyse data', 'analyze data', 'data analysis', 'pivot', 'group by',
      'join', 'clipboard', 'copied cells', 'csv', 'excel data', 'aggregate', 'window function',
      'combine data', 'join data from different sources', 'json records', 'join sqlite',
    ],
    body: `
\`dataframe\` reads CSV/TSV/delimited text, Excel sheets and **the clipboard** (cells copied in Excel) with
Polars, in Rust on every core: **describe** shows each source's columns, types, empty counts and first rows;
**sql** queries them - joins across several files, GROUP BY, window functions, CASE - and can **pivot**
the result (index columns, a column whose values become columns, a value column and sum/count/avg/min/
max/first/last). Each source gets a name you query it by.

**Joining data from different places.** Besides files and the clipboard, a source can be a **SQLite**
table or read-only query (the same never-create, never-lock reader as \`query_sqlite\`), a **JSON** file of
records (a list, a wrapper like \`{"results": [...]}\`, or one object per line), or **records the assistant
already has** - results from Jira, an API call, a mail search - passed straight in as a list of objects.
So "join the open Jira issues with the owners spreadsheet and the trade counts in our SQLite database" is
one query. Every key becomes a column, records of different shapes line up, nested values stay as JSON.
When a tool's output was too large to show in full, its note gives a handle, and that saved output can be a
source **by handle**: the records go straight from where they were saved into the table, never retyped.

**The assistant writes the joins itself** - inner, left, several tables at once - in SQL. For a join built
in stages ("totals per owner, then add each owner's team"), it uses **steps**: named intermediate results,
each a query, usable by the later steps and the final query like any source table.

**Forgiving, without losing data.** Every value is read as text first, so nothing is dropped; a column
becomes numbers, true/false, dates or date-times only when *every* value converts. Empty markers (NA,
N/A, null, -, #N/A, ...) count as empty; thousands separators and "(1,234.50)" negatives are understood;
ragged rows, odd bytes, duplicate or blank headers and Excel error cells are tolerated. A column with stray
values stays text and the answer says which values, so a total is never quietly wrong. A pivot cell with no
data is empty, not 0. Needs Fire Code's helper (Fire Code, or VS Code with Fire Code installed).
`,
  },
  {
    id: 'team-admins',
    title: 'Team admins, owners and team reviews of shared skills and tools',
    keywords: [
      'admin', 'admins', 'team admin', 'owner', 'ownership', 'owns', 'approve a change', 'approval of changes',
      'team reviews', 'pending review', 'pending reviews', 'waiting for approval', 'who can change', 'modify a skill',
      'someone changed my skill', 'changed my tool', 'review a change', 'readonly', 'read-only', 'windows user id',
      'approve changes', 'who can approve', 'changes to my skill', 'changes to my tool',
    ],
    body: `
**Settings → Project → Team admins**, kept in the team's OpenSearch index (\`light-code-team-<project>\`, on the
active OpenSearch connection), so everybody on the project sees the same list. Ids are **Windows user ids** (the
signed-in account, lower case, any \`DOMAIN\\\` dropped) - never a name typed in settings.

**The first list saved wins**: whoever saves it first decides it (two at once: one wins, the other is shown the winner's
list). From then on only an admin can change it - for everyone else the field is read-only. Saving a list without your
own id means you cannot change it afterwards; the panel warns.

**Whoever creates a skill or tool owns it.** The owner is recorded in the team index the first time it is saved or
seen (from its author label), once - editing the author line later does not move it. While the team has admins, a
change by anybody else - through write_skill, create/update_python_tool, or Delete everywhere - is **not written**: it
goes to the owner (or any admin) for approval, and **nobody, the person who made it included, uses it until it is
approved**. An approved change is published where the team keeps it (bucket folder, team repository, or the project
folder) and reaches everyone at their next sync; a tool's code is still approved once on each computer, as always.
A change that adds pictures or files to a skill cannot be sent for review yet. With no admins, nothing needs approval.

**Settings → Team reviews** lists the changes waiting, how long each has waited, and the diff; **Approve and publish** or
**Reject** (with a reason). It is shown to admins, and to an owner with something to decide. Two people approving at
once: one wins, the other is told.

These are Light Code's checks, not access control: somebody with write access to the cluster, bucket or repository can
still change files by hand.
`,
  },
  {
    id: 'auditor',
    title: 'Auditor and Anti Hallucinator: recording, reviewing and steering the agent',
    keywords: [
      'auditor', 'audit', 'auditing', 'auditing on by default', 'audit log', 'audit trail', 'record everything', 'recording', 'compliance',
      'dangerous', 'not allowed', 'alert me', 'anti hallucinator', 'anti hallucination', 'hallucinate',
      'hallucinating', 'hallucination', 'focused', 'stay focused', 'making things up', 'watch the agent',
      'second model', 'reviewer', 'read_audit_log', 'audit index', 'handoff', 'observer',
      'audit everything', 'everything the agent does', 'what the agent did', 'audit the agent',
      'something dangerous', 'does something dangerous', 'dangerous command', 'not allowed to', 'from hallucinating', 'is hallucinating', 'hallucinates', 'makes things up', 'keep the agent focused', 'audit log',
      'which models', 'which roles', 'roles report', 'report on this chat', 'who worked on', 'models used',
      'behind the scenes', 'what happened', 'task report', 'audit report', 'how the reranker was used', 'how the decision model was used',
      'audit index name', 'audit alias', 'choose the audit index', 'audit monitoring agent', 'audit agentic workspace', 'audit specialists', 'audit sub-agents', 'every agent',
    ],
    body: `
**Settings → Project → Auditor** and **Anti Hallucinator**, saved for the open project (\`observers\` in
config, user-scope only - a repository cannot switch either on or off, or choose their model).

**The Auditor is on by default** in every project, for each user on their own machine, and reviews with **the model you
chat with**, following it when you change it. Each review is an extra request to that model: under "Model that reviews"
choose a cheaper one, or **Record only** for none (\`observers.auditor.review\` false). Untick **Audit this project** and
save to switch it off; a project where it was already saved as off stays off. The Anti Hallucinator is off until you
switch it on and choose its model. Fire Code's background monitoring host is the exception: it is audited only where you
saved the Auditor as on for the codebase whose settings monitoring uses.

**The Auditor records everything the agent does** in this project: your requests, its reasoning (unless
"Record the agent's reasoning too" is off), every tool call, every approval with the literal action you were
shown, every result, and how each turn ended. The record is written by Light Code itself, so it is complete
even with no model chosen. It goes to a journal on this machine (one file per session and day, under Light
Code's storage folder, outside the repository; kept 90 days, \`observers.auditor.retentionDays\`), with
secrets removed. With an OpenSearch connection it can also go to **your own index**,
\`light-code-audit-<your name>\`: tick "Also record in my own OpenSearch index" - an Auditor that is on only by default
keeps its record on this machine until you do. **Choose another index or
an alias** under that box: type to search the connection's indexes and aliases (aliases are marked), or pick one; with
several OpenSearch connections, choose which. Blank is your own. A name that does not exist yet is created; an alias
takes the records through its write index (\`is_write_index\`), and says so if it has none.

**Every agent's work is recorded, not only the chat's** - each under its own name: specialists and sub-agents (what
they were asked, what they answered, every tool they called with its approval and result), the **monitoring agent** of
an alert feed (the alerts it was given, each step, its tools, its decisions and the decision model's confirmations),
each **monitor's check** (the tool it ran and what came back), monitoring explanations and triage, and the **agentic
workspace** (Jira's queue whenever it changes, each issue given to the agent, work orders, messages between issue
chats, the setup checked before Turn On) - alongside the agentic chats' own turns, which are recorded as every chat's
are. The rules below apply to all of them. The Anti Hallucinator watches only the chat's own agent. Monitoring and the
agentic workspace run in the chat of the codebase they belong to (monitoring: the codebase chosen in Fire Code's
monitoring settings); for monitoring, tick and save the Auditor in that project.

**It tells you at once when the agent does something dangerous or not allowed**: runs a command marked risky,
changes a file outside the workspace, is refused a path on the deny list or outside the workspace, or calls a
tool the mode does not allow. That is a Windows notification in Fire Code and a warning in VS Code; a run of
them becomes one notice. Unless set to Record only, the Auditor also reviews each batch of steps and raises its own
alerts. Agents can read the record back with **read_audit_log** (summary first, then records with filters;
rows go straight into the dataframe tool for custom analysis).

**What happened in a task:** **Report on this chat** (in the Auditor panel), or ask the agent - it uses
\`read_audit_log\` with action \`roles\`. It lists who took part - the main agent's model and mode, every specialist
consulted with its model, how often and how long (and which failed), the decision model, the reranker and the
reviewers - and then, **request by request, everything that happened behind the scenes**: each decision model choice
with its probability (routing, picks, loop verdicts, first passes), each time the reranker reordered a search (which
search, how many candidates, what it put first with scores, what it set aside - or that it did not answer and the
search kept its own order), the memory kept, selected or used to redirect the agent, specialists consulted, retried
model requests, compaction, denials, refusals, alerts and the Anti Hallucinator's notes. Read from the record as it
happened, so you can check things went the way you wanted. Recorded while the Auditor is on.

**With a decision model** (Settings → Agents → Decision model, e.g. D3), the Anti Hallucinator gets a **first pass**:
the decision model is asked, for each step, whether it is grounded in its tool results and still on your request. A
step it is sure of (0.85 by default, config:decisionModel.firstPassThreshold) is still given to the Anti
Hallucinator, which keeps its whole context, but is reviewed together with the next step that needs a review rather
than on its own; anything else is reviewed straight away, as before. Fewer full reviews, never none. Off with
config:decisionModel.firstPass false.

**Their instructions are yours to edit**: each panel has an **Instructions** box (Reset to default puts the shipped
text back). The reply format and the running notes they must keep are always added after your text, so an edit
cannot stop the reviews being read or the handoff working.

**The Anti Hallucinator watches the agent's reasoning and results** and, when it states something the evidence
does not support, contradicts a result, drifts from what you asked or loops, sends it a short note at its next
step. The note is labelled as the reviewer's, shown in the chat as such, never counts as your words, and grants
no permission. It stays silent otherwise.

**Each runs as its own process with its own context** - the Rust helper's \`fire-fs watch\`, which calls the
model you chose (an OpenAI, Anthropic or Gemini profile; GitHub Copilot cannot be used here). Its auth and
certificates are the profile's, exactly as for the chat. Every reply carries the observer's running notes, so
when its context passes 70% Light Code starts a fresh process seeded with those notes - nothing has to be
written at the limit. A process that keeps failing is stopped after five starts in ten minutes; **Restart
processes** starts both afresh. The helper ships with Fire Code, the Windows VS Code extension and the Windows
Node host, so reviewing works without Fire Code installed; with an older Fire Code installed, Light Code uses its
own copy for reviews. On other systems the Auditor still records but nothing reviews.
`,
  },
  {
    id: 'usage-dashboard',
    title: 'Usage dashboard: most used skills, contributors, unused and duplicate skills and tools',
    keywords: [
      'usage', 'dashboard', 'usage dashboard', 'team dashboard', 'most used skill', 'most used skills', 'used the most', 'used most',
      'who contributes', 'contributors', 'leaderboard', 'unused skills', 'unused tools', 'delete unused',
      'duplicate skill', 'duplicate tool', 'statistics', 'stats', 'metrics', 'analytics', 'usage statistics',
      'where are statistics stored', 'user details', 'whoami', 'by team', 'user info tool', 'get_user_info',
      'employee lookup', 'create whoami', 'leaderboard', 'company directory', 'active directory',
      'who wrote the most skills', 'most contributions', 'usage_stats', 'custom metrics', 'usage data',
      'tokens burned', 'token usage', 'tokens by person', 'tokens per user', 'token spend', 'who uses the most tokens',
    ],
    body: `
**Settings → Usage** shows which skills and tools are used, by whom, who writes them, and what needs
attention - for **Me** or the whole **Team**, over the last 24 hours, 7 days, 30 days, 90 days, a year,
or a **custom** date range. Every figure is compared with the previous period of the same length.

**Tokens burned**: every model request's tokens - input (cached included), output, and how much of the input the
provider served from its cache - by person (with each person's share of the team's tokens, a trend line and the
models they used) and by model. The counts are the providers' own; a request whose provider gave no count is
estimated, and the section says what share was. Counts and the model only, never the prompt or the reply. The
\`usage_stats\` tool's \`events\` with kind \`tokens\` gives one row per request for your own sums.

**Collection is automatic** wherever the team already shares a store: an **OpenSearch** connection
first, then **any other vector store** (Qdrant, Chroma - from Settings → Search, in a collection named
\`light-code-usage\`), then a **team S3 bucket** (one a skills or tools folder syncs or publishes to,
under \`usage/\`). Nothing is asked: the first time a session sees such a store, collection starts.
With none of those configured nothing is collected and the tab only explains why. In the tab's
"Collection and storage" panel you can instead choose a **shared folder** (a network share everybody can
write to), a particular bucket or store, or tick **Stop collecting on this machine**. Choosing a store
by hand writes a test entry first, so one that cannot be written is refused with the reason. The
settings travel in Settings → Export as **Usage dashboard** (config:usage, config:usage.store,
config:usage.enabled, config:usage.userInfoTool); a repository cannot set them.

**The first time, past conversations are imported** - the saved chats on this machine are read for the
tools they called and the skills they read, so the dashboard has history from day one. With Fire Code
installed its Rust helper does this (and reads a shared folder) in parallel; otherwise it is done in
Node. It runs once per install.

**People instead of login names.** On a Windows machine on a company domain, names come from the
**company directory** first - display name, email, department (shown as the team), title and office -
read as you (Windows' own sign-in, nothing to configure). In the background only **you** are looked up;
every author named on a skill or tool and every colleague in the numbers are looked up when the dashboard
is opened. The Rust helper reads the directory through Windows' own LDAP client - Fire Code's, or the one
the Windows VS Code package carries. **PowerShell is never used for it**: that way raised a security alert
on a managed machine. With no helper (a plain Node host without Fire Code, or not Windows) the directory
is simply not used. Only searches, only those fields, only while usage is collected; answers are kept for
30 days. Off a domain, or for someone the directory does not list, the
**second way** is used: if a tool that looks users up is available - an MCP or Python tool named like
\`whoami\`, \`user_info\` or \`employee_lookup\`, the one named in the panel, or failing those a
**skill** named like \`who-am-i\` or \`user-info\` that describes how - the assistant does it once
(approved as usual) and records the result with \`record_user_profile\`. The dashboard then shows names and
a **By team** table. It asks again after 30 days. Settings → Usage says whether the directory is reachable.

**Ask the assistant for any other metric.** The same data is a tool, \`usage_stats\`: \`summary\` (the
dashboard in words), \`events\` (every use as a row - time, person, name, team, skill or tool, author,
project, failed, duration - filtered by range, person, team, kind or name), \`inventory\` (installed
skills and tools with author, version and dates) and \`people\` (who each user is). For a metric the page
does not draw - "which skills does Rates use that FX never touches", "failed tool calls per project per
week" - the assistant takes the rows into \`dataframe\` and answers it in SQL. It reads exactly what the
dashboard reads, so the numbers agree.

**The leaderboard** ranks authors three ways: **Most written** (skills and tools they wrote), **Most
impact** (uses of their work × people it reached, in the range) and **Most active this period** (skills
and tools they added or updated in the range - a label at version 1 is new, a later one an update).
Authorship comes from the \`author\` label on a skill or the \`__author__\` line in a tool; unlabelled
ones count for nobody and are listed under Needs attention.

**Which tools count as a user-info tool.** The name is matched by its words between underscores, so the
\`py__\` (Python) or \`<server>__\` (MCP) prefix does not matter: \`py__whoami\`, \`py__get_user_info\`,
\`py__user_info\`, \`py__employee_lookup\`, \`hr__whoami\` are all found. The words are whoami, who_am_i,
current_user, user_info, user_details, user_profile, my_profile, employee (with _info, _details, _lookup,
_profile), get_user, lookup_user, find_user, people_lookup and identity. A name that does not split into
one of them - \`py__getuserinfo\`, \`py__staff_record\` - is not found; type it in Settings → Usage →
"Tool that looks up who a user is" (with or without \`py__\`), which also makes it the only one used.

**Having the assistant create one.** Ask in the chat, for example: "Create a Python tool called whoami
that looks up the current user in our directory and returns displayName, email, team, department, title
and location." You approve its source like any Python tool, and it runs only after that. Name it
\`whoami\` (or another of the words above) so nothing needs configuring, and return those six field
names - \`record_user_profile\` keeps only them. If the directory needs a login, declare it in the tool
with \`__credentials__ = ['directory']\` and read it with \`light_code.credential('directory')\` rather
than writing it into the file. If looking people up is not obvious, write a skill first ("how to find
a person in our directory": the endpoint or library, and which field is the team) - the assistant reads
it when building the tool, and colleagues' assistants can build the same one. A tools folder that
publishes to the team bucket shares it: each person approves it once, and every machine then records its
own user.

**In a shared folder the statistics are plain files**: one JSON Lines file per person, per day, per
install (\`<folder>\\<user>\\2026-10-10__<install>.jsonl\`, one event per line) and one small JSON file
per person in \`_profiles\`. No database and no locks: each file is written whole and swapped in, so
readers never see half of one. **Each month is rolled up**: three days after a month ends, each machine
merges its own day files for it into one month file (\`2026-09__<install>.jsonl\`), reads it back to
check every event is there, and only then deletes those day files - so a year is about a dozen files per
person and machine rather than a few hundred. Only a machine's own files are ever merged or deleted. In a
bucket the layout is the same under \`usage/\`; in OpenSearch, Qdrant or Chroma each file is one document
(its text the events, its vector a placeholder - nothing is searched by meaning there).

**What is collected**: the skill or tool name, who, when, the project, the author named on the skill or
tool, whether a tool call failed and how long it took. Never arguments, file contents or results. A
skill counts as used when it is read with \`read_file\` or its file is copied with \`use_skill_file\`.
Events are queued on this machine (\`usage\\queue\` in Light Code's storage, one file per day per
window) and sent about a minute after the last one, and when the tab opens. Several windows or chats at
once are safe: each writes only its own files, a day is sent again whenever any of its files grew, and
whoever sends a day checks afterwards that nothing changed meanwhile - so nothing is lost or counted
twice, with no locks to get stuck.

**On the dashboard**: totals with trends; activity over time; most used skills and tools with
sparklines, people, failures and average time; rising skills; top contributors (skills and tools
written, how often their work is used, how many people it reached); who uses Light Code; a weekday and
hour heat map; **your contribution**; **unused** skills and tools (unused by *anybody* in the range,
marked *stale* when not updated for a year); and new or updated ones.

**Needs attention** lists problems: the same name with different content in two folders (only the first
is used), identical content under two names, near-identical names, skills without a description,
skills and tools without an author, Python tools not loaded, tools that fail often, and skills
colleagues use that are not installed here. A copy of the same file in a bucket mirror is *not* a
problem - that is how sharing works. Things that broke behind the scenes come first: a team repository
or bucket sync that failed or skipped a file to avoid overwriting it, and Python tools that did not load
(a banned call, a missing package) - each with what to do.

**Acting on it**: Open any skill or tool, and **Delete** one that lives in this project's own folder (two
clicks; the second names it). A shared or bucket copy belongs to everybody and is only opened here -
delete those from Settings → Skills or Python.
`,
  },
  {
    id: 'tutorials',
    title: 'Tutorials: walk the screens, capture each step, mark it up, show it',
    keywords: [
      'take a screenshot', 'take screenshots', 'screenshot of the', 'screenshot for', 'screen shot', 'screen grab', 'screen capture', 'capture the screen', 'capture a window',
      'tutorial', 'tutorials', 'how-to guide', 'user guide', 'step by step guide', 'annotate', 'annotate image', 'mark up',
      'markup', 'marker', 'markers', 'red box', 'red rectangle', 'outline', 'rectangle around', 'highlight a button',
      'circle a button', 'arrow', 'numbered steps', 'callout', 'blur', 'hide personal details', 'crop', 'screen_capture', 'annotate_image',
      'click a button', 'click the button', 'press a button', 'click through', 'click through the tabs', 'tabs for a tutorial', 'walk through', 'traverse', 'rpa', 'automate the clicks', 'open each tab',
      'ui_action', 'ui_controls', 'show_image', 'show me the screenshot', 'show the picture', 'show images in the chat', 'display images',
    ],
    body: `
Two tools for making tutorials and guides - for Fire Code, Light Code or any other program on the screen. Windows only;
everywhere the Rust helper is (Fire Code, the Windows VS Code extension and the Windows Node host), never on a shared server.

**\`screen_capture\`** takes a screenshot and saves it as a PNG: one **window** (by its title or part of it - "Fire Code",
"Visual Studio Code"; only that window is in the picture, even when something covers part of it), the whole **screen**, or
a **region**. \`action: "windows"\` lists the windows to choose from; \`delaySeconds\` (up to 30) gives you time to open a
menu or hover first. For a window it also records **every named control** - buttons, tabs, fields, links, menu items -
and where each is in the picture, read from Windows UI Automation, in \`<picture>.elements.json\` beside it. It only
reads the screen: it clicks and types nothing. Each capture asks for approval, saying what will be captured and where it
is saved - whatever is on screen there is in the picture.

**\`annotate_image\`** marks up a screenshot and saves a new PNG or SVG; the screenshot itself is kept as taken. Markers:
- **box** - a coloured outline rectangle around something (red unless you say otherwise) - "click here";
- **circle** - an outline ellipse; **arrow** - an arrow pointing at it, with optional text;
- **number** - a numbered step badge (1, 2, 3 in order) beside it; **label** - a text callout beside it;
- **highlight** - darken everything else; **blur** - hide names, numbers or anything private.
Each marker points at a control **by its name** from the capture (\`target: "Acknowledge"\`, or \`"button:Snooze"\` when two
share a name), which places it exactly; a name that matches several controls is refused with the candidates rather than
guessed. For anything without a name, give x, y, width and height in picture pixels. Badges and callouts are placed where
they cover the fewest other controls. \`crop\` keeps just the part that matters (around a control, with padding).
Colours: red, orange, yellow, green, blue, purple, pink, black, white or #rrggbb. A PNG is drawn by the open chat window;
with none open, save as .svg.

**Walking through the screens for you** - Fire Code, Fire Open Code and VS Code (with Light Code in it) only; every
other program is refused. **\`ui_controls\`** lists a window's named controls, reading only. **\`ui_action\`** does one
thing to one control by its name: **press** (a button, tab, link or menu item), **select**, **toggle**, **expand** /
**collapse**, **scroll** into view, **focus**, or with the mouse **click**, **rightClick** (a context menu) or **hover**
(a tooltip). It uses the control's own accessibility action first; the mouse is used only when the control has none (or
you asked for a mouse action), and only after the window is brought to the front and the point is checked to belong to
that window and that control - if anything else covers it, nothing is clicked. It never types. Each action asks first,
naming the window and the control it found (press **Always allow** to let a tutorial run on without stopping); never in
a scheduled run.

**Showing the pictures**: **\`show_image\`** puts pictures in the chat - a screenshot, a marked-up step, a skill's
pictures - and a reply can write \`![caption](path)\` too. They are read from disk when drawn, under the same rules as
reading a file (the workspace, the folders it may read, the deny list), and a picture from the web is never fetched.
Pictures you attach stay in your message, and pictures a tool returns are shown under it. Click one to see it full size.

**Making a tutorial**: ask, for example, "make a tutorial for snoozing an alert in Fire Code: open the alert window,
screenshot it, put a red box around Snooze with a number 1, press Snooze, screenshot the result ...". The assistant walks
the screens with ui_action, captures each step, marks it up, shows you the pictures, and can write the steps into a
Markdown file, a skill (with the pictures) or a Confluence page. None of these tools is available to scheduled runs.
`,
  },
  {
    id: 'rust-tools',
    title: 'The fast Rust tools, and where they are available',
    keywords: [
      'rust', 'rust tools', 'fast tools', 'fire code tools', 'fire-fs', 'helper', 'what tools', 'which tools',
      'available tools', 'big file', 'huge log', 'find files', 'grep', 'grep files', 'search contents', 'search shares', 'read many files', 'query table', 'sqlite',
      'dataframe', 'python library', 'copy files', 'move files', 'zip', 'vs code rust', 'tools in vs code',
      'bundled helper', 'without fire code', 'node host rust', 'fire-fs agent', 'fire-fs watch',
      'powershell', 'no powershell', 'powershell scripts', 'run powershell', 'security alert', 'antivirus', 'edr',
    ],
    body: `
A Rust helper (\`fire-fs.exe\`) runs file and data work on every CPU core. Fire Code ships the full one;
the Windows VS Code package and the Windows Node host package carry a slim one with every tool below except
\`dataframe\`. Its tools:

- \`find_files\` - find files by name, type, size or date across drives and shares; summarise a folder; find
  duplicate files by content.
- \`grep_files\` - search file contents (text or a regular expression, with context lines) across several
  folders, drives or shares at once, filtered by name, extension and date; reads UTF-16 files, and lists every
  file or folder it could not read with Windows' own reason - useful when a share says access is denied.
  \`search_files\` (ripgrep) is still the one for searching inside the workspace.
- \`read_many_files\` - up to 50 files (or line windows) in one call.
- \`big_file\` - a file of any size, logs especially: inspect (lines, columns), read a window, tail, or search
  with a regular expression and context lines.
- \`query_table\` - filter, group and total one CSV or Excel sheet.
- \`dataframe\` - SQL over CSV, Excel and the clipboard: joins, grouping, window functions, pivot; forgiving
  with messy data (see the dataframe topic).
- \`query_sqlite\` - read a SQLite database without creating it or locking it.
- \`screen_capture\` - a screenshot of a window, the screen or a region, with where each named control is (Windows UI Automation); see the Tutorials topic.
- \`python_library\` - call a Python library's functions many times in parallel processes (pricing DLLs).
- \`transfer_files\` / \`archive_files\` - copy or move, and zip/unzip, showing the plan before anything changes.

It also runs two kinds of agent as processes of their own, each with its own model and context:
- **\`fire-fs agent\`** - each specialist of the agent team (tester, programmer, reviewer...) on an OpenAI,
  Anthropic or Gemini profile: a sub-agent that remembers the chat and hands off its own key points near its
  context limit; its tool calls come back to Light Code and your approvals (see the Strategy topic).
- **\`fire-fs watch\`** - the Auditor and the Anti Hallucinator (see the Auditor topic).

**Where they are available**
- **Fire Code**: always.
- **VS Code on Windows**: always - every tool but \`dataframe\`, from the helper bundled with the
  extension. With Fire Code installed on the same machine, its full helper is used instead and
  \`dataframe\` is there too. Nothing to configure; reload the VS Code window after installing or
  updating Fire Code.
- **\`light-code\` run on its own (Node host) on Windows**: always - the slim helper is in the npm package;
  Fire Code's full one is used instead when Fire Code is installed.
- **Not**: on a shared server (\`--server\`), or on a platform other than Windows. There the built-in tools
  (read_file, search_files, list_files) do the work, specialists answer each question on its own, and the
  Auditor records without a model reviewing.

To see whether they are on right now, look at the tool list in Settings → Tools, or ask "which tools do
you have?" - the assistant answers from the tools it was actually given.

**No PowerShell.** The same helper does the work that used to run in hidden PowerShell: Excel and Outlook
(\`fire-fs office\`), the Teams Enter keypress, Kerberos/NTLM requests, and the company directory lookup.
PowerShell runs only if you choose it: as the shell for commands (Settings → Approvals, default cmd.exe), or
for a \`.ps1\` startup script you pick in Fire Code's Settings → Environment.


**For a monitor**: find_files, grep_files, big_file (search), query_table, query_sqlite and dataframe take \`"records": true\` and answer as a JSON list of records, so a Fire Code monitor can use them as its source directly - Rust collects, Rust judges, no Python in between. See the Monitoring topic.`,
  },
  {
    id: 'confluence',
    title: 'Confluence pages',
    keywords: [
      'confluence', 'wiki', 'page', 'pat', 'personal access token', 'space', 'publish', 'document',
      'documentation page', 'diagram on a page', 'image on a page', 'replace image',
    ],
    body: `
**Settings → DevOps → Confluence**: the site address (including any path before \`/display\`), a
personal access token, and optionally a default space key and a CA file. Off until switched on;
**user-scope only** (config:confluence), so a repository can never repoint it. The token is kept in
secure storage, never in the settings file, and never shown again — the field says whether one is
stored. **Test connection** reports who the token belongs to, or which step failed.

Confluence **Data Center / Server** with a personal access token. Confluence Cloud (email and API
token) is not supported.

**Three tools.** \`confluence_search\` (words or CQL), \`confluence_read_page\` (body, attachments,
and with \`images\` the pictures on the page — shown to the model when it can see images, SVG
diagrams read as their source), and \`confluence_write_page\`, which creates a page or updates one
given its id, with attached files and drawn diagrams.

**Pages look like the chat.** The assistant writes a page as Markdown - the same Markdown a reply
uses - and it is converted to Confluence's own format: real headings, tables with a shaded header row,
code in Confluence's code macro with highlighting, quotes, lists and links. Raw storage format is still
there for what Markdown cannot say (info and note panels, expand blocks, images on the page). The
approval shows the converted page, so what you approve is what is published.

**Every write asks first.** An update shows a diff against the page as it is now; a new page shows
its whole body; every attachment is listed, and one that **replaces** an existing attachment of the
same name is marked so. Pages are published as you.

**Replacing an image**: write to the page with its id and attach a file — or a diagram — with exactly
the same name as the existing attachment. The page text can be left out; only the attachment
changes.

**Diagrams** are drawn with the same shapes \`show_diagram\` uses and attached as SVG. A page shows
one with an \`ac:image\` element naming the attachment.
`,
  },
  {
    id: 'team-onboarding',
    title: 'Setting a team up with Light Code',
    keywords: [
      'onboard', 'onboarding', 'team', 'colleague', 'new joiner', 'share settings', 'export',
      'import', 'config json', 'setup guide', 'rollout',
    ],
    body: `
**Export once, import on each machine.** Settings → Providers → Share settings with your team →
**Export** writes a JSON file of the sections you tick — providers, MCP servers, search, skills,
Python, buckets, DevOps (Confluence, Jira, Bitbucket, Jenkins), AutoSys on its own, and more. The **decision model**,
**reranker**, **vision model** and **speech model** are each a section of their own, carrying the provider they use, so one can
be passed on alone - for example a decision model whose request format was worked out on one machine (the format the
assistant learned from your documents travels in the file) - and the decision model, reranker, vision model and speech
model panels have their own **Export…** and **Import…** for exactly that. In Fire Code, Fire Open Code, JetBrains and a
browser the window itself asks for the file to import and saves the export (Fire Code's Save dialog, else a download);
VS Code uses its own dialogs. **Select all** and **Select none** tick
or clear every section, on the way out and in. On import each asks
which provider holds it - the one from the file or one of the importer's own - and keeps the model name as exported. The assistant can write the same file with
\`light_code_export_config\` for a guide or a page.

**An onboarding page on Confluence**: ask for one - the assistant writes it with \`confluence_write_page\` and the
\`light-code-overview\` template - or \`fire-code-overview\` for a Fire Code page - (what it does, what only it does, how to start), adds this computer's providers
(names and addresses, never a key) and what it read from the internal wiki pages you name, and shows the whole page
before publishing. See product-overview.

**Never in the file**: any secret (API keys, passwords, tokens), approvals, other per-project settings,
and identity (the author). Index names that identify one person are stripped from the search section,
because everyone must publish to their own collection.

**Import only changes what you choose.** The file's sections are listed with checkboxes; only the
ticked ones are written, and every other setting is left exactly as it was. A ticked section
*replaces* yours — importing MCP servers swaps your server list for theirs rather than merging two
lists that cannot be matched up. The DevOps section covers Confluence, Jira, Bitbucket and Jenkins;
tokens are never in the file and a Jenkins user id is left out.

**Project name and search scope** are a section of their own. They are exported from the project you
have open, and an import applies them **to the project open on the importing machine** — never as a
default for every project. The index prefix and team aliases travel in the search section.

**Each colleague then:**
1. Settings → Providers → Share settings with your team → **Import**, choose the file, pick the
   sections, confirm.
2. Enter their own credentials — the import names each one: provider API keys, the search
   connection's username and password, S3 secret access keys, the Confluence personal access token.
3. Settings → Providers: **Test connection** on each profile.
4. Settings → Project → Team skills: the team skills name must be exactly the same everywhere
   (config:embedder). **Test team search** shows whose skills this machine can see.
5. Settings → Python: switch Python tools on if the team shares tools through a bucket; new ones
   arrive on their own and wait above the chat input for approval.

**Everything is per machine.** Nothing syncs between two installs by itself, including two virtual
desktops of the same person; importing the file is how a second machine is set up.
`,
  },
  {
    id: 'jupyterhub',
    title: 'JupyterHub',
    keywords: [
      'jupyterhub', 'jupyter hub', 'jupyter', 'hub', 'notebook server', 'kernel', 'hub token', 'api token',
      'hub_run', 'hub_inspect', 'hub_sync', 'run on the hub', 'hub libraries', 'library only on the hub',
      'remote folder', 'remote code', 'not saved to the hub', 'changed on the hub', 'conflict', 'merge',
      'git on the hub', 'commit on the hub', 'push from the hub', 'hub git', 'outside the folder',
      'hub_browse', 'browse the hub', 'other codebase hub', 'files on the hub',
      'named server', 'named jupyterhub server', 'another server', 'libraries on another hub', 'inspect libraries',
      'hubignore', '.hubignore', 'ignore files', 'do not sync', 'not synced', 'exclude from sync', 'skip folder',
      'node_modules', 'dist folder', 'angular', 'build output', 'sync ignore',
    ],
    body: `
**Add codebase → On JupyterHub** (Fire Code): the hub's address, your hub user name, the folders on
your hub server (one per line, from your home folder; / for all of it), and an API token - create one
on the hub's Token page (\`<hub>/hub/token\`). The token is saved encrypted in Credentials as
"JupyterHub <user>@<host>" and only ever sent to that hub, in a header. Optional: a named server and
a kernel (e.g. python3). Right-click the codebase → JupyterHub settings… changes them later.

**A dropped connection is reconnected by itself.** The kernel channel is a WebSocket through the hub's proxy, which
VPNs, sleep and proxy timeouts cut. The agent reconnects to the **same kernel**, so variables survive; a run cut off
mid-way finishes from what the hub kept, and if the hub kept nothing the result says the run finished with its output
lost. A connection that goes silent without closing is noticed by a heartbeat. Every call to the hub has a time limit,
and a hub server stopped by idle culling is started again (when your token may) - no agent restart needed. Only a
kernel the hub no longer has is replaced, and then the result says the earlier state is gone.
Your hub server must be running; if it is not, the agent says so - start it from the hub's home page.

**\`.hubignore\`** lists files and folders that are never synced, either way - \`.gitignore\` syntax
(\`dist/\`, \`*.log\`, \`/build/\`, \`!keep.me\`), in any synced folder, applying beneath it. Dot-files and
dot-folders, \`node_modules\`, \`.git\`, virtualenvs and Python caches are skipped already; \`!.editorconfig\`
brings one back. The \`.hubignore\` file itself is synced, so the hub and other machines follow it too.
A file synced before a rule listed it just stops being synced - nothing is deleted on either side. For
an Angular project: \`dist/\`, \`.angular/\`, \`out-tsc/\`, \`coverage/\`, \`*.log\`. The agent writes one
when it sets up such a project, before installing or building, and says what it put in it.

**How it works**: Fire Code keeps a copy of the folders on this computer, so reading and searching
are as fast as for any local codebase (and the Rust search tools apply). Changes on the hub are
fetched when the agent starts and every 5 minutes; \`hub_sync\` "pull" fetches now. Every edit the
agent makes - approved with a diff, as always - is **saved straight back to the hub**, and the edit's
result says so. Nothing is ever overwritten that somebody changed: an edit to a file that changed on
the hub meanwhile is NOT saved (it is kept here; compare with \`hub_sync\` "hub_version" and choose
how to merge, or take theirs with "use_hub_version"), and fetching never replaces a local edit.
A file deleted on the hub is removed here only if unchanged here. Notebook checkpoints, \`__pycache__\`,
\`.git\` and hidden files are not copied; files over 20 MB are listed but not copied.

**Code runs on the hub**, where its libraries are: \`hub_run\` runs Python in a kernel kept for the
session (variables persist), a script from the copy (saved to the hub first, run from its own folder,
with arguments), or a shell command on the hub server. Every run asks first and shows the code - for
a script, the script itself; "Always allow" works for an identical command. Files a run writes on the
hub are fetched afterwards. Stop or a time limit interrupts the kernel; a kernel that ignores the
interrupt is replaced, and the result says earlier variables are gone. \`hub_inspect\` looks up a
library that exists only on the hub - signature, docs, members and (with source) its code - or lists
the hub's installed packages; it asks first because importing runs the module's code.
The local language server cannot see hub-only libraries, so "import could not be resolved" is not
reported for these codebases. Commands run with execute_command run on this computer, not the hub.

**Git runs on the hub too**: the repository, its remote and its credentials are there, not in the
copy. Fire Code's sidebar counts and its Commit and push / Pull buttons work for a hub codebase while
any chat of it can run - whichever chat is loaded answers, an unloaded chat page is loaded again, and a
sleeping codebase is woken for a Commit or Pull - local edits are saved to the hub first, then git commits and pushes there
(fast-forward-only pulls, fetched here afterwards); "Write with agent" describes the hub's diff. The
agent runs any other git command with \`hub_run\` shell, approved like any command.
**Outside the added folders**: \`hub_browse\` lists folders, finds files by name and reads text files
anywhere your hub user can see - read only, nothing copied or changed. It is offered in the hub
codebase for its own hub, and in **every other Fire Code codebase** for each hub codebase, named by
its @name - so a local codebase can look at the hub's files without its own token. Only the added
folders are copied here and searched with the fast tools; editing stays in the hub codebase.
**Another codebase's libraries**: \`hub_inspect\` and \`hub_run\` take \`hub\` - another JupyterHub codebase's name,
a named server included - and then run in that server's own kernel: what is installed there, a function's
signature and source, or code and shell commands from a folder on that server. That kernel is this chat's own,
started on first use and shut down with the chat; the other codebase's chat is not touched. Each call is approved,
and the approval names the server. A local workspace script cannot run there - use shell (\`python path/to/x.py\`).

**Not done for you**: a file deleted here is not deleted on the hub (\`hub_sync\` "status" lists it);
edits made outside the agent (in VS Code, say) are saved with \`hub_sync\` "push".
`,
  },
  {
    id: 'monitoring',
    title: 'Monitoring dashboard (Fire Code)',
    keywords: [
      'monitoring', 'monitor', 'monitors', 'dashboard', 'alert', 'alerts', 'alerting', 'tile', 'tiles', 'data grid',
      'highlight', 'highlighted', 'traffic light', 'red amber green', 'watch', 'check every', 'notification level',
      'alarm', 'snooze', 'acknowledge', 'team alerts', 'personal alerts', 'monitor_create', 'quiet hours',
      'run window', 'specific time', 'once a day', 'history of alert', 'recurring alert', 'recurring', 'recurring or new', 'retention', 'cleanup',
      'opensearch history', 'explain alert', 'tool_calls', 'edit schedule', 'change schedule', 'delete monitor',
      'delete check', 'remove monitor', 'personal monitor', 'personal check', 'monitor schedule', 'schedule of a monitor',
      'monitor check', 'monitoring check', 'snooze until', 'snooze row', 'review all', 'approve several monitors',
      'run history', 'past failures', 'polars', 'team monitors', 'approve monitors', 'approve the team monitors',
      'offline', 'runs elsewhere', 'claim', 'who runs the check', 'not shared', 'team checks', 'my checks', 'checks offline',
      'past failure', 'specific date', 'grid as it was', 'delete a check', 'delete one check', 'rust tools',
      'find_files', 'grep_files', 'records', 'only alerted rows', 'all rows', 'lazy load', 'many rows',
      'older than', 'delete old history', 'delete history older than', 'clean up history',
      'not on time', 'not triggered', 'late check', 'check is late', 'waiting', 'scheduler', 'scheduler stopped',
      'start the scheduler', 'stop the scheduler', 'is the scheduler running', 'refresh monitors', 'new checks',
      'still snoozed', 'still looks snoozed', 'snoozed row', 'row still snoozed', 'snoozed row new alert', 'acknowledged row new alert', 'acknowledge information', 'info alerts',
      'deleted checks', 'who wrote the monitor', 'author of the monitor', 'last updated by', 'who changed the monitor',
      'monitor changes', 'changes to the monitor', 'audit of changes', 'updated_by', 'takeover', 'due since',
      'who changed this monitor', 'commits', 'bitbucket history', 'git history', 'personal check created as team',
      'copy from the grid', 'copy cell', 'copy the grid', 'copy rows',
      'filter the grid', 'column filter', 'filter by value', 'column chooser', 'hide columns', 'greater than', 'between',
    ],
    body: `
**Fire Code only.** Settings → Monitoring switches it on; a Monitoring button then appears at the top of the
sidebar (Ctrl+M), showing the worst colour and how many monitors are alerting. Chats that were idle restart
so their agents get the monitoring tools.

**The dashboard** fills the window: one glowing tile per monitor, under **Team alerts** and **Personal**, with
a search box and a chip per colour - **red** failure, **amber** warning, **purple** no fresh data (the check
failed or is late), **blue** information, **green** all clear, **grey** paused, not run yet, or waiting for
your review. Hover a tile for what it watches and when it last checked; right-click it to check now, pause,
snooze or change how it notifies. **Click it for its grid**, in a window of its own: rows and cells coloured
by its alert rules, a filter on every column (text, or \`>10\`, \`<5\`, \`=x\`), sort by a header, the alerts
as chips above. **Double-click a row** for every field and, when the monitor names one, a breakdown fetched
for that row. **Acknowledge** an alert (or snooze its row) and it stops counting until it gets worse - or until the row says something new: a new status, run or message in the same row is a new alert, so it shows again (only numbers changing, a percentage or a duration, keep it acknowledged). Only problems - amber, red and purple - are acknowledged or snoozed; information (blue) and all-clear (green) wait for nobody.

**A monitor is a skill** with a \`monitor\` block - what to read, how often (\`every\`, \`activeHours\`,
\`days\`), the columns and the alert rules - so it travels like any skill: a **personal** one stays in your
personal skills; a **team** one goes where the team shares skills (the codebase, a bucket, the team
repository), and each person's Fire Code runs it with their own credentials. Ask an agent: "monitor the
PAY_* jobs every 15 minutes, red when one fails". It reuses a tool that returns the data or writes a Python
tool, and creates the monitor with \`monitor_create\`; you approve the file, which approves it here. A
colleague's monitor shows grey **Review** until you approve exactly what it runs.

**Tools written for monitoring** return a list of records - one per job, host or feed, the same fields in each,
numbers as numbers, times as ISO timestamps, a field naming the row - return an empty list when there is
nothing to report, and fail loudly when the data cannot be read (the tile then turns purple rather than
falsely green). The agent tries a tool with \`monitor_create\` \`tryOnly\` first: it shows the columns, rows and
alerts Fire Code would see, saving nothing. A tool that answers in sentences is read one line per row, and the
result says how to change it.

**Checks need no model.** Fire Code (Rust) runs them on schedule and judges the rows itself. SQLite and
CSV/Excel/JSON files are read by Fire Code; a Python, MCP or read tool runs in a background agent with the
settings of the codebase chosen under Settings → Monitoring. A monitor may never run a tool that changes
things.

**Notifications at your level**, per colour (Settings → Monitoring): Off, Count (only on the button and
title bar), Silent, Sound, Stays (on screen until dismissed) or Alarm (loops until dismissed); a reminder
while it stays red or amber, a quiet word when it clears, and quiet hours when only failures get through.
Each monitor can override it (right-click → How this one notifies), and its own \`notify\` sets the least
severe level that notifies. Notifications have Open, Acknowledge and Snooze buttons. **Send a test** there shows one, or
says which Windows setting stops them; Windows' Do not disturb keeps them in the notification centre.

**Triage by a decision model** (Settings → Agents → Decision model in Light Code; config:decisionModel.triageAlerts):
before an alert that just got worse is announced, the decision model is asked whether it needs a person now. Sure
it does (0.8 or more): it stays on screen (at least Stays) even where the level is set to Sound or Silent. It is given
the monitor, the level, the headline and the first ten alerts with their rows. Sure it
can wait (0.2 or less): silent - **never for red**, which is always announced as set. Unsure, no decision model, or no
answer within 20 seconds: as set. The notification says what the decision model thought. It is asked only while the
monitoring executor is already running.

**When checks run**: \`every\` ("15m") for an interval - once in each window of the clock (every 10 minutes is
10:00, 10:10, 10:20 ..., windows counted from UTC so a team across time zones agrees), whoever joined when, kept to \`activeHours\` ("07:00-19:00", or "09:00-" for not
before nine, "-17:00" for until five); \`at\` for exact times of day ("07:30" - once a day - or ["07:30", "12:00",
"18:00"]); \`days\` for the days of the week, for both. A time missed while Fire Code was closed is not made up the
next day.

**Change when it runs**: in its grid window, **Schedule** (or right-click a tile → Edit schedule…): every N minutes
or hours, only between two times (either may be empty), at set times of day, on chosen days. Saving writes only those
fields into the skill file and keeps an approved monitor approved. An agent can change it too ("run the batch check
every 10 minutes on weekdays"); you approve the change as a diff.

**Delete a monitor for good**: right-click its tile → Delete this monitor… (or ⋯ → Delete in its window). Its skill
file, its results and history here, and your own checks in the team history go; Pause stops it for a while instead.
A copy synced from the team's bucket or repository is changed or deleted **where the team keeps it** - uploaded
to the bucket or committed to the repository (a deletion goes from the repository, the bucket and this computer,
like Delete everywhere in Settings → Skills) - so the next sync does not put the old one back. Colleagues get the
change at their next sync and approve it once. This uses the bucket and repository of the codebase chosen under
Settings → Monitoring ("Run tools with the settings of").

**Snooze**: right-click a tile → Snooze 1 hour / until tomorrow / **Snooze until…** (a date and time, up to 30 days),
or the Snooze button in its window. **One row**: right-click the row in the grid (or **Snooze row** in its details)
→ 1 hour, 4 hours, until tomorrow 09:00, or until a date and time - its alerts stop counting until then, unless one
gets worse, which counts again at once.

**Reviewing a colleague's monitors**: a blue banner on the dashboard says how many wait for your review; **Review
all…** lists each with its definition and a tick box - approve the ones you ticked (Select all ticks every one).

**Run history**: the wide button across the bottom of each tile shows the last checks as bars, oldest on the left.
Press it for the monitor's History - every check kept, earlier days too (24 hours to 90 days, or **On** a chosen
date); press one bar to open on that check. Choosing a check shows, under the bars: its time, result, who ran it,
rows read, how long it took, and **its whole grid as it was** - every row, coloured as it was - straight away;
**Open in grid view** for filters and sorting, read-only, with **Back to now**. Whole grids are kept from Fire Code
0.64.0 on, once per distinct grid, for as long as its history; a **team** check's grid is also shared in the team
index (from 0.65.0), so **every member sees every row** of the newest check and of past ones, whoever ran it. A grid
over 5,000 rows or about 2 MB is not shared - members then see its alerted rows, and an older check says why.

**Big grids** are drawn as you scroll: the first 200 rows at once, more as the bottom comes near - filters, search,
sorting and counts cover every row. **Delete this check**
removes one check: here, and your own record of it in the team history.

**A team check is collected once, not once per person**: each scheduled run is claimed in the team index first, so
one member's Fire Code runs it and everyone sees that result ("checked by …"); **Run now** claims a two-minute slot, so
people pressing it together get one check. The full history is stored once, in the team index; each computer keeps
only the newest 200 checks of a team monitor, for its tile.

**Only a computer that can run it claims it.** Before claiming, Fire Code checks the monitor can run here: a SQLite
or file source's path is reachable, a tool exists, is approved here and is allowed for monitors (checked without
running it, re-checked every 10 minutes). A computer that cannot leaves it to colleagues, and its tile says **Runs
elsewhere** with the reason on hover. A check that **failed** here (a credential, a network route) makes this computer
step back for three windows (at least 30 minutes) while a colleague's runs succeed - unless nobody has checked it for
a window, when it tries again rather than leave it unrun.

**When a check has not run on time**, its tile says so: **waiting…** with the reason on hover (making sure it can run
here first, its turn behind 4 checks already running, a colleague's Fire Code has this window, the monitoring
executor still starting), or **due N min ago** when it is past its time; its grid window says **Due since** the time
it should have started (never "Next … ago"). The executor is started as soon as a monitor
uses a tool, not when the check falls due, and a tool's timeout counts from when the executor is up. A file or
database path on a share is checked in the background, so a share that does not answer never holds the dashboard up.
**If the colleague who won a window never reports** (their Fire Code closed or failed mid-check), one other member
takes the window over once its timeout and three more minutes have passed - by a second claim, so still only one.

**Is the scheduler working?** A line at the top of the dashboard says **Scheduler running** and when it last looked
(every 3 seconds), with **Stop**; stopped, it says so, with **Start**; not heard from for 90 seconds it says **not
responding**, with **Start again**, which lets go of anything stuck and restarts its timer. Stopped means no check
starts by itself - Run now still works and colleagues' checks still show - until you start it again or Fire Code
restarts: **it always starts with Fire Code**. Only you stop or start it, never an agent.

**Refresh** (the circular arrow at the top of the dashboard) brings the team's skills down now - its bucket folders and
the team repository - instead of at the next timed sync, reads the folders again, and says which monitors are new
and which are gone.

**Who wrote it, and who changed it** come from the file's history first: its commits in the **team repository
(Bitbucket)** when it is kept there, else in the **git checkout** holding it - the newest commit says who changed it
and when, unless the file has changed here since. Otherwise from its labels: every save Light Code or Fire Code makes
labels a skill with \`version\`, \`updated\` and \`updated_by\` (who saved it), and a new one with its \`author\`; a
file saved before \`updated_by\` existed shows no "by" rather than its author. The tile's tooltip and the grid
window's header show them, with "(Bitbucket)" or "(git)" when from a commit; **Changes** (the grid window's arrow button, or "Updated … by …" in its header) lists every
version - when, by whom, what changed (the schedule, which fields, or only the text around the monitor) and the
monitor as it was - and the file's commits, with who, when and the commit message. Each Fire Code records a version as it arrives; a team monitor's changes are also kept in the team
index, so every member sees the same list however long their Fire Code was closed. Cleaning up history keeps them;
deleting the monitor removes your own record of it. The grid window's buttons are icons - hover one to see what it does.

**Filtering the grid**: every column has a filter box under its name - text to find, or a condition: \`>50\`, \`>=50\`,
\`<50\`, \`10..50\` (between), \`=x\`, \`!=x\`, \`!text\` (does not contain), \`"exact"\`, \`=\` (empty), \`!=\` (not empty);
\`a, b\` for either and \`>10 & <50\` for both. A time column compares times. The funnel beside a column's name lists its
values with how many rows have each - search them, tick the ones to show, **Only these** for what the search found.
**Columns** in the toolbar chooses the columns shown, remembered for that monitor. Only the rows in view are drawn, so
a grid of 100,000 rows filters, sorts and scrolls quickly; the count says how many rows the filters leave, with
**Clear filters**.

**Copying from the grid**: click a cell to select it, Shift+click another for the block between, Ctrl+C to copy;
right-click a cell for Copy cell / row / column / whole grid; the grid window's copy button takes every row the filters
show, with headers. It pastes into Excel as cells and into Word or Outlook as a table, in the text the grid shows.

**Offline**: when the team history cannot be reached, a team monitor still runs on this computer - its tile, colours
and notifications stay current - and the tile says **Offline · N not shared**. Once the history answers again, each
offline check claims its window: written if nobody had it, dropped if a colleague already checked that window. At
most 50 per monitor are kept for this, on disk.

**Personal monitors need nothing set up.** Ask for "a personal check" (or just a check, before team history exists)
and the agent makes one only on this computer. Your own words decide: a request saying personal, private or just
for me is made personal whatever the agent passes.

**Team monitors need OpenSearch** (Settings → Monitoring → Team history): choose an OpenSearch connection from the
codebase monitoring runs with, and an index name the whole team shares. Without it a team monitor stays grey
("Needs team history"); personal monitors keep their history on this computer. Every member's Fire Code may run a
team monitor, but each slot is **claimed** first, so it runs once across the team, and everyone's dashboard shows
the newest check, saying who ran it. Writes never overwrite each other, and cleanup removes only your own checks.

**History** (the grid's History view): a bar per check in its colour, its height how many alerts it had; each
alert's pattern - **new** today, **ongoing** since when, **recurring** on several days ("usually starting around
02:00"), comes and goes, or cleared; and any past check's alerted rows. A check keeps its colour, headline and the
rows that had an alert. **Kept 90 days** by default (30 days to a year), cleaned every few hours; **Clean up now** in
Settings → Monitoring, and **Delete its history** on a tile's right-click menu - **everything, or only checks older
than 7, 30, 90 or any number of days**; **Clean up…** takes the same choice for every monitor. Both remove checks on
this computer (with the grids they kept) and **your own** records in the team index; a colleague's records are theirs
and stay until their Fire Code cleans them up. A snoozed or paused monitor keeps its
colour on its tile but no longer colours the Monitoring button.

**An alert explained**: double-click a coloured row. The author's advice for that rule comes first (asked for when
the monitor is created), then **the agent's explanation** - what is wrong, whether it is new or known from the
history, what to do. **Start a chat** opens a chat named after the alert in the codebase you pick (the first by
default), with what is known already in the message box - the alert, its facts and history, and the explanation
you just read - press Enter to send it. (Before Fire Code 0.80 the box could open empty when the chat's agent was
still starting.)

**Fast data collection**: a monitor that reads SQLite or a CSV/Excel/JSON file is read by Fire Code's Rust helper
(Polars) - no Python at all. Fire Code's Rust tools can be a monitor's source too, with \`"records": true\` (a JSON list
of records): find_files (a feed file late or missing - ageMinutes, sizeBytes), grep_files (ERROR lines across logs or
shares), big_file search (one huge log), query_table, query_sqlite and dataframe. Prefer, in order: a SQLite or file
source, a Rust tool, an existing Python or MCP tool that returns records, and only then a new Python tool. Reusing an
existing Python tool is fine when it only reads and is approved on each member's computer. A Python tool source is Python: the agent is told whether Polars is installed in the tools'
environment and to prefer it to pandas (filter and aggregate there, return df.to_dicts()). Rust then judges the rows.

**Tools can call tools**: a Python tool lists what it calls in \`__tool_calls__ = ["server__query", "autosys_status"]\`
- MCP tools, other Python tools and Fire Code's reading tools. That line is part of the approved code; in a
monitor's check those calls run without asking - the same when the agent tries the monitor in a chat - and nothing
that edits or runs commands is reachable. A tool calling another Python tool several times works (before Fire Code
0.61.0 only the first call did, which read as an approval problem).

**Agents can**: \`monitor_history\` (an alert's history: new, ongoing, recurring), \`monitor_check_tool\` (run a tool once and check its answer strictly: PASS or FAIL with what
to change, and the columns and key for the monitor - an agent writing a Python tool for a monitor works until
it passes), \`monitor_status\` (every monitor, or one monitor's alerts and rows), \`monitor_show\` (check
now, open a grid or the dashboard), \`monitor_control\` (pause, snooze, acknowledge, notification level -
always asks you).
`,
  },
  {
    id: 'alert-feeds',
    title: 'Alert feeds from OpenSearch, and groups (Fire Code monitoring)',
    keywords: [
      'alert feed', 'alert feeds', 'alert index', 'alerts index', 'opensearch alerts', 'alerts in opensearch', 'poll an index',
      'poll opensearch', 'html alert', 'alert html', 'alert severity', 'severity field', 'source of the alert', 'alert source',
      'group by source', 'filter alerts', 'filter by severity', 'filter by source', 'search alerts', 'dismiss alert', 
      'acknowledge alert', 'snooze alert', 'alert skill', 'no skill associated', 'create skill for alert', 'skill for an alert',
      'explain an alert', 'ask the agent about an alert', 'group monitors', 'monitor groups', 'monitoring groups', 
      'bundle monitors', 'share groups', 'shared groups', 'team groups', 'arrange dashboard', 'alerts by source',
      'another process records alerts', 'add alert feed', 'alert window', 'map fields', 'field mapping', 'map the fields', 'plain text alert', 'plain text or html', 'message format', 'text alert', 'alert message', 'not html', 'is html', 'hide alerts', 'hidden alerts', 'unhide', 'make visible', 'alert tiles', 'tile cards', 'select several alerts', 'multi select', 'dark mode alert', 'alert colours',
      'content is blocked', 'contact the site owner', 'cannot read the alert', 'alert blank', 'alert table', 'html table', 'cell highlight', 'highlighted cell', 'cell colour', 'row colour', 'bgcolor', 'fix display', 'fix the alert', 'repair alert', 'alert does not display', 'displayed wrongly', 'group folder', 'groups as folders', 'open a group', 'double click group', 'group status',
      'alert history', 'history of alerts', 'history of its alerts', 'past alerts', 'happened before', 'occurred before', 'occurred in the past', 'same alert before', 'similar alerts', 'alike alerts', 'share alert feed',
      'who dismissed', 'who acknowledged', 'who snoozed', 'dismissed by', 'reason for dismissing', 'dismiss reason', 'dismiss with a reason', 'comment on alert', 'who looked at the alert', 'looked at by someone', 'alert actions', 'search old alerts', 'search the alert index', 'alert search filters', 'filter by who', 'filter by comment',
      'agentic monitoring', 'monitoring agent', 'check again', 'check an alert again', 'recheck alert', 'ask the agent why', 'why was the alert not cleared', 'alert not auto cleared', 'question the monitoring agent', 'agent dismisses', 'auto dismiss', 'dismiss information alerts', 'dismiss success messages', 'agent comment', 'agent system prompt', 'agent instructions', 'default codebase', 'codebase for the agent', 'codebase for alerts', 'share feeds', 'add feed from team', 'feeds from the team', 'timestamp', 'when the alert came', 'alert time', 'information tab', '10000 alerts', 'many alerts', 'thousands of alerts',
      'issue resolved', 'issue is gone', 'recovered alert', 'back to normal', 'dismiss resolved alerts', 'resolved alert', 'usual at this time', 'normal at this time', 'snooze usual alerts', 'happens every day', 'decision model alerts', 'decision model monitoring', 'onboard alert index', 'flood of past alerts', 'all past alerts', 'new user alerts', 'first read', 'skill for the monitoring agent', 'generic skill', 'agent skill', 'basic alerts skill', 'skill for agentic monitoring', 'dismissed for everyone', 'dismiss for all users', 'dismissed by one user', 'shared dismissal', 'apply to everyone', 'export monitoring', 'import monitoring', 'export my monitoring', 'import the monitoring', 'monitoring file', 'monitoring settings export', 'same monitoring for the team', 'edit alert feed', 'change alert feed', 'edit the feed', 'tools for the monitoring agent', 'agent tools', 'monitoring agent tools', 'tool access', 'scheduled job tools', 'same tools as schedule', 'let the agent use tools', 'same alert', 'group inside a group', 'subgroup', 'nested groups', 'folder inside a folder', 'groups of groups', 'executor stopped', 'monitoring executor stopped', 'feeds in fire open code', 'fire open code monitoring', 'sync monitoring', 'colleagues cannot see shared feed', 'shared feed not visible', 'select all alerts', 'select none', 'resize list', 'list width', 'divider', 'start it back', 'start the executor', 'alert time', 'time zone', 'local time', 'utc', 'same problem', 'alike alerts', 'similar alerts', 'how does it know it is the same alert', 'same alert field', 'alert key', 'fingerprint', 'meanings cache', 'by meaning', 'alerts worded differently', 'alert embeddings', 'investigate alert', 'investigate_alert', 'alert history tool', 'alert stats', 'alert trend', 'alert incidents', 'alert context', 'other alerts at the same time', 'alert_action', 'act on alerts from chat', 'decision model for every decision', 'decision model checks dismissals', 'group the same alert', 'collapse alert sections', 'fold alert sections', 'before section takes height', 'alert message too short', 'only this section', 'set up alert monitoring', 'setup monitoring', 'set up monitoring', 'what do i need for monitoring', 'monitoring prerequisites', 'is a decision model needed', 'without a decision model', 'why local qdrant', 'is local qdrant needed', 'without local qdrant', 'what works without', 'monitoring requirements', 'what is needed for alert monitoring', 'local qdrant for alert monitoring', 'qdrant for alert monitoring', 'qdrant for monitoring', 'local qdrant for monitoring',
    ],
    body: `
**What it is**: alerts another process records in an OpenSearch index - each document with the alert as **HTML**, a
**severity**, a **source** and a time - shown on Fire Code's monitoring dashboard (and Fire Open Code's). Fire Code
reads the index on a schedule, **read only**, through its monitoring executor (Fire Code has no network of its own),
using an OpenSearch connection from the settings monitoring runs with. **"The monitoring executor stopped"** on the
dashboard means that background host ended; it is started again by itself within a minute, or press **Start again** on
the banner, and **Open its log** for why it stopped (\`monitoring\\executor.log\` in Fire Code's data folder).

**Setting it up: what you need, and what each extra adds.** Start with the first two; add the rest when you want what
they give. Everything below works without the optional parts - they make decisions better, never make the feed work.
1. **Fire Code** (or Fire Open Code) - required. The dashboard, the alert window and notifications are Fire Code's.
   Light Code in VS Code has no alert window, but these help pages still apply.
2. **An OpenSearch connection to the alerts index** - required. Light Code Settings → Search → add the connection
   (address, sign-in, certificates through Settings → Network). Then Monitoring dashboard → **+** and **Read the index** to
   check it. *Gives*: alerts on the dashboard, filters, acknowledge/snooze/dismiss, notifications, the "happened before"
   counts, search, the alert tools in chats.
3. **Team history** (Settings → Monitoring → Team history: an OpenSearch connection and an index name, default
   \`fire-code-monitoring\`) - optional, for teams. *Why*: it is where who-did-what is recorded and read back, and where
   shared feeds and groups live. *Without it*: everything works on this computer; actions are not seen by colleagues, a
   dismissal cannot apply to everyone, feeds and groups cannot be shared, and the agent and the alert tools do not know what
   people did with an alert before.
4. **A provider for the monitoring agent** (any model in Settings → Providers) - optional. *Why*: an agent can read each
   new alert and dismiss, acknowledge, snooze or keep it with a reason, and explain alerts. *Without it*: you handle every
   alert yourself; Explain and "Fix display" need a model too.
5. **A decision model** (Light Code Settings → Agents → Decision model, e.g. D3) - optional, recommended with the agent.
   *Why*: a model that answers yes or no with a calibrated probability. *How it works*: every change the agent proposes
   (dismiss or acknowledge at any level, snooze, a problem dismissed as over) is asked of it with the alert, its history
   and the agent's reason, and is done only on a yes at its threshold - otherwise the alert is kept for a person. It also
   judges whether alike alerts are the same problem, and whether an alert that got worse needs a person now
   (notification triage). *Without it*: the agent's own decision stands, alike alerts are shown without a verdict, and
   notifications follow your settings as set.
6. **A meanings cache** (in the feed's settings; a **local Qdrant**, Settings → Search → Local Qdrant, keeps it on this
   computer; it also needs an embedding model, Settings → Search → Embedding) - optional. *Why*: finds alike alerts worded
   differently ("No space left on device" beside "Disk full"). *How it works*: one embedding per distinct alert (not per
   document), added as alerts arrive and for the last 30 days once; each distinct alert's source and title is sent to your
   embedding endpoint. *Without it*: alike alerts are found by shared words, which catches rewordings with the same words
   but not different wording.
7. **A same-alert field** (in the feed's mapping) - optional. *Why*: when the index has a rule id, check name or
   fingerprint, it decides exactly which alerts are the same alert. *Without it*: the same source and title with times,
   numbers and ids taken out - right for most alerts.
8. **A skill for the agent and skills that explain alerts** - optional. *Why*: the agent and Explain then follow your
   team's way of handling alerts. *Without them*: the agent follows its instructions only, and Explain says no skill is
   associated.
Ask "set up alert monitoring" in a chat and the assistant can walk through these with you.

**Adding one**: Monitoring dashboard → **+** (Add an alert feed). Name it, choose the connection, type the index
(wildcards like \`alerts-*\` work) and optionally a query string (\`env:prod AND NOT team:test\`). **Read the index**
reads it once: how many documents match, the newest three as they would be shown, and its fields. The **field mapping**
then lists each part of an alert - time, severity, message, source, title, skill - with a choice of the index's fields
(each with its type) and the newest document's value beside it; **Use the suggested fields** fills them from the names.
Nested fields are dotted (\`alert.severity\`). **The message is**: detected for each alert (HTML when it has tags, else
plain text), always **HTML** (shown as written, styles kept, no scripts), or always **plain text** (shown as text, line
breaks kept, nothing read as markup); the alert window says which each alert was. Also: how
often to read (15 seconds to an hour), how long an unhandled alert colours the tile, the least severe level that
notifies, extra severity words (\`sev1 = red\`; critical/error/high are red, warning/medium amber, info/low blue,
resolved/ok green, anything else purple), and how far back the first read goes - alerts already there are shown, not
notified one by one. **Notify** set to "Information and worse" or "All clear and worse" notifies about those too, without
sound unless the monitoring settings or the feed's **Notifications** say otherwise (Count there: only counted). For **every
alert of every feed and monitor**, turn on **Notify about every alert** in the monitoring settings (the cog on the dashboard).

**On the dashboard**: a tile per feed with its worst open alert's colour and title, the open count, the newest alert
(**Latest**, on its own line in its own colour, when a newer one arrived - a success does not close an earlier warning) and a chip
per source (click a chip for only that source). Right-click: read now, pause, snooze notifications, edit, delete. The
arrange menu shows **Team and personal**, **By group**, or **Alerts by source** (a tile per source of each feed).
**By group** shows each group as a **folder**: its colour, its worst state glowing, a bar and chips counting its monitors
and feeds by state, and its open alerts. **Click** a folder (or Enter) to open it and see what is inside. **Groups go inside
groups**, as many levels as you need: an opened folder shows the folders inside it and then its own monitors and feeds, a
folder's colour and counts include everything below it, and the trail **Groups / Payments / Nightly** takes you back to any
level (**‹**, Esc or Backspace go up one). What is in no group has a folder of its own.

**The alert window** (click the tile): a list beside the alert itself, or **tiles** - compact cards in a grid (the switch
beside the filters; the alert opens in a panel over the grid, Esc closes it). The HTML is shown as written, with its
styles - a \`<span style="color:red">\` stays red - in a sandbox: no scripts, nothing fetched from the internet. It
follows Fire Code's **light or dark** mode and accent: colours that would not read are made lighter or darker, keeping
their hue (dark grey text written for a white mail turns light grey in dark mode), and a colour the author paired with
its own background, like a white label on a red badge, is left as it is. **Tables** keep their layout and **cell
highlights**: a coloured cell or row (\`bgcolor\` or a background style) stays the colour the author gave it in both modes,
with text that reads on it; only white or grey "paper" follows the mode, and the page's own row shading never covers a
cell the author coloured. A wide table scrolls sideways.
**Not displaying properly?** Under the alert, **Fix display with the agent** (also on its right-click menu): say what looks
wrong if you like, and the monitoring agent's model rewrites the alert's HTML so it shows - closing broken tags, making a
table of text that is plainly one, undoing double escaping. The words stay as recorded: Fire Code checks the repair
against the recorded alert and names any word or number missing from it. It is labelled **Shown as repaired by the
agent**; **Show as recorded** switches back, **Forget the repair** removes it. The recorded alert is never changed.
**Selecting several**: tick the box on a card or tile, Ctrl+click, Shift+click for a range, Ctrl+A, or **Select all** beside the
count (then **Select none**) for every alert shown with the filters as they are; in tiles, once one is picked a plain click
picks more. **The list's width**: drag the line between the list and the alert (or focus it and use the arrow keys); it is
remembered, and a double-click puts it back. The bar then acknowledges, snoozes, dismisses or **hides** them.
**Hidden** alerts leave every view and count nothing; the **Hidden** tab lists them, where **Make visible** brings them
back (one, several, or a whole group). Filter by **words** (every
word must appear; \`source:db1\`, \`severity:p1\` or any field name for one field; \`-word\` leaves out), by **severity**
(chips, several at once), by **source**, and by state: Open, Acknowledged, Snoozed, Older, Dismissed, All. Group the
list by source, severity or day. Each alert can be **acknowledged** (for good or for a time), **snoozed** (an hour,
tomorrow, a week, until a date), **dismissed** and restored - one, several ticked, or all from one source from its
right-click menu. Keys: arrows or j/k, a acknowledge, d dismiss, e explain, / search.

**When it came**: every card and tile shows the time the alert came, and the open alert shows it in full with how long
ago - **in this computer's time zone, as 12-Dec-2026 6:50 AM HKT** (hover the open alert's time for the UTC it was
recorded at). The zone's name comes from Windows' region setting (Settings → Time & language → Region), the same way in every
country: the region's own time zone at the current offset, named as people there write it. So a Hong Kong machine shows
HKT although Windows calls its zone China Standard Time; Singapore shows SGT, Tokyo JST, Sydney AEST or AEDT, Johannesburg
SAST, and London GMT in winter and BST in summer. A region whose zones are all at another offset (a laptop set to another
country's time) leaves the computer's own zone; with no short name anywhere it shows the offset, such as GMT+3. The index keeps UTC, and a time written in it without a zone is read as UTC. The alert tools give the
agent both, the UTC and the local time, so it quotes your local time. **Only problems wait for you**: red, amber and purple alerts are open until handled;
**information** (blue) and **all clear** (green) are listed under the **Information** tab and are never acknowledged or
snoozed, so they never count as waiting.

**Many alerts**: a feed keeps up to 50,000 alerts (90 days), and the window holds up with ten thousand a day - the list is
drawn in batches as it is scrolled, a new poll sends only what changed, and searching waits for a pause in the typing.

**Which alerts are the same alert**: each alert is a new document, so Fire Code decides it the same way everywhere (the
window, the agent, its tools): when the feed maps a **Same alert when** field (a rule id, check name or fingerprint - in the
feed's settings), alerts with the same value are the same alert; otherwise the same **source** and the same **title once
times, dates, numbers and ids are taken out** - "Disk 91% full on db1 at 03:14" and "Disk 95% full on db1 at 04:02" are the
same alert, "…on db2" is not (words are never changed). **Group the same alert** in the list's grouping menu puts them
together. **Alike** alerts share most of the title's lasting words.

**Alike by meaning** (each person's own, off by default): in the feed's settings, **Keep a meanings cache** stores one
embedding per distinct alert - not per document - in a search connection you choose (a **local Qdrant** keeps it on this
computer), so alerts worded differently ("No space left on device" beside "Disk full") are found too. Each new kind is
added as alerts arrive, and the last 30 days once at the start. It **sends each distinct alert's source and title to your
embedding endpoint** - the dialog says so. Never shared or exported.

**Same problem, judged by the decision model**: with a decision model (Settings → Agents in Light Code), the closest
alike alerts - by words or by meaning - are judged whether they are **the same problem worded differently**; the history
marks each "same problem 0.91" or "different".

**Has it happened before?** Open an alert: Fire Code asks the feed's **own index** - every alert is in it already, so
nothing else is kept or needed - how often **the same alert** came before, first and last, and the **alike** ones by kind
(by words, by meaning, with the decision model's verdict). "14× before" then shows on its card; **Show them** lists them,
newest first. **Search alerts like it…** opens the search with its title and source filled in.

**Every part of an alert folds** - Explanation, Fields, Who acted, Before and the Message: click a part's title to fold or
open it; folded, it says in one line what it holds. The message takes all the height the open parts leave; with it folded,
the open parts share the whole height. **Only this** (the corner button that appears over a part's title, or a
double-click on the title) opens that part alone so it takes the whole height. Before and Fields start folded; what you
choose is remembered for every alert.

**Who looked at it**: every **acknowledge**, **snooze**, **dismiss** and their undoing is recorded in the team's monitoring
history in OpenSearch (Settings → Monitoring → Team history) with **who** - "Name (user id)": the name from the company
directory, else the author name in Settings → Project - **when**, and the **comment**. Dismissing asks for an optional
**reason** (Enter to dismiss without one). Each alert lists what was done with it, and its card shows the latest ("Dismissed ·
Ann Lee"), so the team sees someone already looked. Colleagues' actions arrive within a minute; they are shown, not applied
- your own state stays yours. Without the team history, actions stay on this computer and the alert says so.

**Dismissed for everyone?** Not unless the feed says so. By default each person's dismissals, acknowledgements and
snoozes are their own; colleagues see them on the alert, nothing more. In the feed's settings, **What colleagues do** →
**A dismissal, acknowledgement or snooze by anyone applies to everyone** makes them apply for the whole team (each
colleague's Fire Code applies them as it reads them, within a minute, in the order they were done - a later restore undoes
a dismissal). **…including monitoring agents' decisions** extends that to agents; off, an agent's decision applies only
to its owner. Both travel with the feed when it is shared or exported. Needs the team history.

**Changing a feed**: right-click its tile → **Edit the feed…**, the gear in its alert window, or Monitoring settings →
**Alert feeds** → **Edit…**. Every setting can be changed there, imported feeds included.

**The same monitoring for the whole team**: Monitoring settings → **Export and import** → **Export…** lists the monitoring
settings (notifications by level, quiet hours, history kept, the team index), every alert feed, every group kept here
and every monitor, each with a tick - tick what to send and save the file. A colleague presses **Import…**, chooses the
file and ticks what to take: a feed or group with the same name replaces theirs (their codebase and their agent's
provider, tools and on/off are kept), a feed reading a connection they do not have asks which of theirs holds the alerts,
and monitors are added to their personal skills - each runs once they approve it (**Review all**), and one whose name is
already there is left alone. Never in the file: passwords, providers, tool grants, the codebase monitoring runs with.

**Searching alerts**: the window's search button (Ctrl+Shift+F) searches **every alert in the index**, not only the ones
kept here: words (\`disk -test "out of space"\`), severities, sources and when it came - and, with the team history, what
was done: the action, who (a name or user id), people or monitoring agents, words in the comment, and when it was done.
An alert kept here opens; an older one shows its message as text, with what was done with it.

**Codebase for the agent**: in the feed's settings, choose the codebase **Ask the agent** and **Create a skill for alerts
like this** open their chat in; the window then does not ask. Blank means the window's choice (the first codebase).
Each person's own - not shared.

**Monitoring agent**: in the feed's settings, switch on **Monitoring agent** to have an agent read each new alert and
**dismiss**, **acknowledge** or **keep** it, saying why in a sentence. Choose its **provider** and **model** (from the
settings monitoring runs with), the **levels** it may decide for (information, all clear and grey by default - a problem is
never sent to it unless you tick that level, and the window warns when you do), and its **instructions** - a default that
dismisses information and success messages, which you can change (**Use the default instructions** puts it back); how to
answer is added after them, so editing cannot break it. It decides only about alerts that arrive after it is switched on,
never about one somebody already handled, and Fire Code applies a decision only at a level it may decide for. Each
decision and comment is shown on the alert ("The monitoring agent dismissed it - Backup finished") and recorded for the
team as "Name's agent (user id)" - for example "Ann Lee's agent (alee)", named after whoever runs Fire Code - in the place a person's name goes, so lists and
searches show whose agent acted (search for the person to find their agent's actions too). Its instructions are shared with the feed; whether it runs is each
person's choice.

**A skill for the basics**: the agent's **Skill** field names a team skill - say \`alert-basics\`, listing which alerts are
noise, which clear themselves and what each team expects. Its text is given to the agent with every batch, after its
instructions, so it handles the routine cases the way the skill says. It is shared with the feed. If that skill is not
among the skills here, the agent stops and the alert window says so (sync with Refresh, or choose another).

**Tools it may use**: the agent can look things up before it decides - a job's status, a ticket, a log - with the same
permissions as a scheduled run. In the feed's settings, **Tools it may use** lists every tool a scheduled run could be
given, with the ones **your scheduled jobs may already use ticked** to begin with; tick or untick any (**Tick my scheduled
jobs' tools**, **None**). Ticking is the approval, made in advance: nobody is asked while it runs. Tools that install code,
write skills or ask a question are never offered, and the few every unattended run has (notify, wait, search_docs,
call_tool, read_tool_result) are always there. Each person's own - a shared feed never grants anybody a tool.

**Problems that are over, and problems that are usual** - two more things the agent may do, each a tick under **Also** (both
on by default, and both can also be steered in its instructions):
- **Dismiss a problem a later alert says is over**: with each new alert it is shown the open problems of the
  last 24 hours about the same thing (the same source, or a job or host named in both titles; the closest ten). When the new alert says the issue is gone (recovered, back to normal, resolved), it dismisses the earlier
  problem and names it; the comment says which alert cleared it.
- **Snooze problems that are usual at this time**: Fire Code asks the index when the same alert (same title and source)
  came over the last two weeks; when it came around this hour on most days, the agent may snooze it for a while instead of
  dismissing it. This works even at problem levels you did not tick - there, snoozing or keeping is all it may do.
- **With a decision model** (Settings → Agents), **every decision that changes an alert is confirmed before Fire Code
  acts** - a dismissal or acknowledgement at any level (information and all clear too), a snooze, and a problem dismissed as
  over. It is given the alert in full, its history (how often it came, what people did with it before, any agent decision a
  person reversed), the agent's proposal and its reason, and asked yes or no; only a yes at the decision model's threshold
  is acted on. Otherwise the alert is **kept for a person**, and the comment says the decision model did not confirm it.
  "Keep" changes nothing, so it is not asked. The decision model also judges which alike alerts are the same problem.
  Without a decision model, the agent's own decision stands.

**Why did it not act? Check again.** An alert's **Monitoring agent** section has both. Type a question ("The job ran fine
later - why is this still open?") and press **Ask**: it answers and changes nothing; you can ask on. Above the answer is
**What Fire Code recorded** - facts, not the model's words: when it was sent, what was decided, whether a later success arrived
in this feed and what happened to that one, and which setting held the agent back. **Check again** has the agent look afresh
at the alert, everything about the same thing that came after it, and - with its ticked tools - the job itself; it may then
dismiss, acknowledge or snooze it, also a problem at a level it does not otherwise decide for (while "Dismiss a problem a
later alert says is over" is on; a decision model still confirms). Right-click several alerts, or a group, to check up to 20 at once.
The usual reasons a problem stays open: the job sends no success alert to the feed (the agent looks only when an alert
arrives - use Check again, and tick a tool that can read the job's status); the success is at a level not ticked; somebody
had already acknowledged the problem; or the decision model did not confirm it. If a request fails, or the agent gives no decision, those
alerts are sent again after two minutes, up to three times.

**What the agent knows before it decides**: each alert comes with a short history - how often the same alert came before,
first and last, what people and agents did with it (and any agent decision somebody reversed), and alike alerts the
decision model judged the same problem. It also has **alert tools** of its own, always, whatever is ticked:
\`investigate_alert\` (everything about one alert at once), \`alert_history\` (the same and alike alerts, and what was done),
\`alert_stats\` (counts over time, by source or severity, and the trend against the week before), \`alert_context\` (what
else fired in every feed around that time), \`alert_incidents\` (bursts from one source grouped into incidents) and
\`alert_search\`. They only read.

**A failed AutoSys job is looked up again by itself** (on unless you untick **Look failed AutoSys jobs up again** in the feed's
monitoring agent). With AutoSys connected in Settings → DevOps of the settings monitoring runs with, Fire Code finds the job
named in an open problem - AutoSys itself says whether such a job exists - and looks at it every 5 minutes for the first hour,
every 15 until six hours, then every 30, for three days. Once the job has **run successfully after the alert**, and the decision
model (or the feed's own model, when none is set up) agrees the alert was about that job, the alert is dismissed with when it
ran as the comment. This works at every level, also ones the agent does not otherwise decide for, and never on an alert
somebody has handled. The alert shows what AutoSys last said. The agent can also use AutoSys itself, without ticking anything -
status, runs, definition, log and predecessors, reading only - when it decides, on **Check again**, and when you ask it why.
Not cleared? Look at the AutoSys line on the alert: no line means no job AutoSys knows is named in it; times are read in this
computer's time zone, so the first look can miss a run when AutoSys reports in another one - the next run is still noticed.
If AutoSys refuses the sign-in it is left alone for six hours, so your account is not locked.

**In a chat**: the same alert tools are there in any Fire Code chat - "has this alert happened before?", "what else fired at
03:00?", "is this getting worse this week?". \`alert_action\` acknowledges, snoozes, dismisses or restores alerts from the
chat; it **always asks**, showing each alert as Fire Code holds it, and records the action in your name. Never in a
scheduled run.

**A new person on an existing index is not flooded.** The first read goes back only as far as the feed's first-read
setting (24 hours unless changed) and shows those alerts without a notification each; the monitoring agent decides only
about alerts that arrive after it is switched on. Everything older stays in the index, reachable through **Search alerts**
and the "happened before" counts. Colleagues' actions are read from the last 30 days and only shown.

**Sharing feeds with the team**: the dashboard's **team** button (beside Groups) → tick the feeds to share; the settings go
to the team's monitoring history in OpenSearch - index, field mapping, severity words, skills, notification choices and
the monitoring agent's instructions - **never your connections, codebase or provider**. Untick one to take it back. Colleagues tick the ones they want
under **Shared by the team**, choose the OpenSearch connection the alerts are in, and **Add**. Only what you tick is shared - not your monitors, groups or other settings.
Colleagues see it without looking for it: their dashboard says a feed was shared, by whom, with **Add…** (it opens the team
dialog with the feed ticked) and **Not now**, and the team button shows how many are not added yet. They need the same team
history (Settings → Monitoring → Team history: the same OpenSearch connection and index name) and monitoring switched on;
shared feeds are read every few minutes.

**Fire Code and Fire Open Code share the monitoring setup**: with Fire Code installed, Fire Open Code reads and writes Fire
Code's - alert feeds, groups, monitoring settings, which monitors are approved and how each notifies - so nothing is set up
twice, and a change in one shows in the other within seconds. The first time, what Fire Open Code had set up alone is added
(Fire Code's own is kept). Each keeps its own alerts and results. While Fire Code is open, Fire Open Code shows the same
monitors and feeds but leaves the notifications and the monitoring agent to Fire Code, so nothing is told or decided
twice.

**Help from the agent**: **Explain** asks the agent, using the skill that explains this kind of alert - the one the
alert names, else the one set for its source, else the feed's. With none, it says plainly that **no skill is
associated** with the alert. Right-click an alert → **Create a skill for alerts like this with the agent…** opens a
chat that writes it with you (asking what you know), linked to the alert's source so later alerts from it are
explained with it. **Ask the agent** opens a chat about the alert in the feed's codebase (or the one you choose), filled in
for you to send.

**Groups**: bundle monitors and alert feeds - right-click any tile → Group → New group…, or the Groups button. A group
has a name, a colour, its members and where it sits - **Inside** another group, or at the top (right-click a folder →
**New group inside…**, or the + on an opened folder). Deleting a group keeps the groups inside it: they move up a level. **Shared with the team**, it is kept in the team's monitoring history index in
OpenSearch (Settings → Monitoring), so everyone sees and can change the same groups - the last save wins and says who
made it; without that history a group stays on this computer.
`,
  },
  {
    id: 'fire-open-code',
    title: 'Fire Open Code: your own OpenCode with Light Code\'s tools',
    keywords: [
      'opencode', 'open code', 'fire open code', 'fire-open-code', 'opencode tools', 'opencode mcp', 'lightcode mcp', 'firecode mcp', 'firecode_call_tool', 'firecode_search_docs',
      'opencode config', 'opencode.json', 'opencode providers', 'opencode model', 'opencode terminal', 'opencode tabs',
      'opencode approval', 'use opencode', 'opencode cli', 'opencode model picker', 'mtls in opencode', 'provider in opencode', 'tls provider in opencode', 'opencode provider', 'oauth in opencode', 'mutual tls opencode', 'certificate opencode', 'web chat in opencode', 'web chat opencode', 'blank chrome', 'empty chrome', 'copilot in opencode', 'choose model opencode', 'model in opencode', 'in opencode', 'into opencode',
      'opencode add provider', 'onboard mcp', 'import mcp servers', 'existing mcp servers', 'opencode handoff',
      'opencode plugin', 'opencode addon', 'opencode skills', 'skill in opencode', 'create skill opencode', 'cursor flicker', 'opencode web', 'web ui', 'opencode role', 'opencode specialist', 'opencode chart', 'opencode export chart', 'opencode save chart', 'opencode save diagram', 'opencode role list', 'opencode hash', 'opencode table', 'opencode excel', 'opencode tools missing', 'tools does opencode', 'tools in opencode', 'tools to opencode', 'fire code tools in opencode', 'opencode vision', 'opencode at codebase', 'opencode sound', 'mute opencode', 'reply sound', 'shift enter', 'enter new line', 'several codebases open at once', 'wrong folder', 'accent', 'accent colour', 'theme not in sync', 'colours do not match', 'web page', 'which codebase', 'wrong codebase', 'firecode failed', 'firecode not connecting', 'mcp retry', 'effect.trypromise', 'unknownerror', 'lifecycle.log', 'mcp failing in opencode', 'invalid url', 'httpx', 'opencode dark', 'opencode colours', 'fire code codebases in opencode', 'fire-opencode', 'opencode 2', 'opencode v2',
      'opencode not found', 'error 193', 'choose opencode', 'opencode program', 'opencode version', 'where is opencode',
      'opencode other codebase', 'opencode shared folder', 'opencode outside workspace', 'opencode external directory', 'opencode read share', 'opencode read', 'opencode read files', 'opencode paste', 'opencode paste image', 'opencode picture', 'opencode mcp timeout', 'opencode mcp failing',
      'opencode new session', 'opencode strategy', 'opencode plan', 'plan in opencode', 'anti hallucinator opencode', 'opencode thumbnail', 'opencode memory', 'opencode ram', 'opencode uses a lot of memory', 'opencode same conversation', 'fire open code memory', 'fire opencode heavy', 'cli settings', 'cli mcp servers', 'cli uses window settings', 'use the window settings', 'window settings', 'fire-opencode --cli', 'mcp keeper', 'shared mcp servers',
    ],
    body: `
**What it is**: \`npm i -g @chosengeneration/fire-open-code\`. \`fire-opencode\` opens a window like Fire Code's where
each chat tab is **your own OpenCode** - its own terminal interface, drawn in the tab - and \`fire-opencode --cli\`
runs OpenCode in the current terminal - **with the window's setup** when the folder belongs to one of its codebases
(since 0.3.17): that codebase's providers, MCP servers, skills and tools, saved keys and credentials, other codebases
and the environment from Settings. A folder that is not a codebase gets settings of its own, and says so; add it in the
window to share them. (The command was \`fire-open-code\` before 0.3.0.) Either way OpenCode gets one MCP server, \`firecode\` (named \`lightcode\` before 0.3.1), with Fire Code's tools; our provider profiles appear in OpenCode as \`firecode-<profile>\`.

**Which OpenCode**: OpenCode 1.x (\`npm i -g opencode-ai\`) and 2.x (\`npm i -g @opencode/cli\`) both work. It is found on
PATH by itself; otherwise choose it in **Settings → OpenCode → Browse** (opencode.exe, npm's opencode.cmd, or the folder
holding either), or set \`FIRE_OPEN_CODE_OPENCODE\`. "Windows error 193" meant a launcher (.cmd) was given where a program
was expected; it is read for the program it names now. With 2.x each tab runs a private, password-protected
\`opencode serve\` on loopback and the screen connects to it - your background OpenCode service is not used. 2.x has no
to-do list, so the panel's plan stays empty there; text cannot be put into its message box from the panel.

**Your OpenCode is left alone**: Fire Open Code brings no OpenCode and never writes its settings. Its own settings are a layer in \`%LOCALAPPDATA%\\fire-open-code\` handed to
OpenCode with \`OPENCODE_CONFIG\`; your providers, agents, skills and MCP servers keep working, and ours are added.

**Finding tools**: OpenCode's model is told to call \`firecode_search_docs\` first and run what it found with
\`firecode_call_tool\` (\`firecode_help\` for questions about Fire Open Code). Tools OpenCode already has (read, edit, write, grep, glob, bash, question, task) are not
duplicated. Skills from Light Code's skill folders load as native OpenCode skills.

**Other codebases and files outside**: with **Reach anywhere** on (Settings, on by default; always with \`--cli\`)
OpenCode reads any drive or Windows shared folder (\`\\\\server\\share\`) with its own read, grep and glob, with no
folder prompt; writing outside the project asks each time, and folders holding keys, passwords and sign-ins are
refused, as in Fire Code. OpenCode is told the other codebases open in Fire Code by name and folder, reads them by
full path, and asks a codebase's own agent with \`ask_codebase_agent\` (through \`firecode_call_tool\`) to do work
there; a codebase on JupyterHub is looked around with \`hub_browse\`. Codebases added later reach a chat when it
starts again. Typing \`@name:\` and then a request (\`@payments: is the new field live?\`) asks that codebase's own agent, in a new tab
there, and its answer comes back (since 0.3.9; OpenCode's own @ list still shows only files). Without a request, name the
codebase in words instead.

**Approvals**: a Fire Code tool that changes something waits for a yes in the **Fire Code** panel beside the
terminal (the button at the top right opens it; an approval opens it by itself, and a Windows notification says so
when the window is not in front). It shows the literal command, diff or request; "Always allow" works as in Light Code.
With \`--cli\` the panel opens in your browser.

**Choosing the model**: the **Fire Code** panel's Model section lists every provider set up in Settings → Providers
(the same list Fire Code uses) with each one's models, searchable, and a typed name works too. Choosing one restarts
OpenCode on it in the same session. Profiles also appear in OpenCode's own picker as "<name> (Fire Open Code)". Keys
are passed to OpenCode in its environment, never written.

**Mutual TLS, OAuth and token providers work too** (0.3.63). OpenCode cannot present a client certificate, get a gateway
token or run a token command itself, so for those - and for any provider while Settings → Network holds a certificate -
its requests go through this chat's Light Code, which adds the certificate and the token. Nothing to set: they are in
the Model list. The certificate and token are never given to OpenCode.

**The web chat as OpenCode's model** (0.3.63): set it up once (Settings → Agents → Web chat), press **Use it as OpenCode's
model** there, then pick between its models in the Model section. Everything OpenCode works with is then sent to the web
chat, and each step is a question to it, so it is slower than a model reached directly. **GitHub Copilot** works
the same way while a VS Code window with the Light Code extension is open.

**If asking the web chat opened a blank Chrome** in Fire Open Code: it now uses the Chrome set up in Fire Code - through
Fire Code's own session while that is running, else started the same way. Update Fire Code as well and open it once, so
that what was set up there is kept where Fire Open Code finds it.

**Adding providers**: "Add or change providers" opens Settings → Providers. A provider added, changed or given a key
there reaches OpenCode by itself: the layer is rebuilt and OpenCode reloads it, or restarts on the same session when a
new key is needed - never in the middle of a reply.

**Sharing with Fire Code**: when Fire Code is installed, Fire Open Code uses its saved keys and credentials, its bucket
copies and its per-codebase folders, so skills, Python tools (approved once per machine), codebase instructions and
memory are the same in both. "Use my Fire Code codebases" on the start page adds them linked to the same settings,
**with their chat tabs** - the same names, and a branch chat's folder when it is still there. Codebases added before
this got their tabs once, by themselves; **Add Fire Code's chats** in a codebase's right-click menu brings over chats
made in Fire Code since. The conversations do not come: they are Light Code's, which OpenCode cannot read, so each tab
starts a fresh OpenCode conversation.

**Fonts**: the size and fonts chosen in any chat's Settings → Appearance reach OpenCode's own page too. The size
changes the text only, never the spacing or icons, so the page is not zoomed.

**MCP servers run once, in Light Code**: OpenCode does not start its own copy of a server from the MCP tab. Each one
reaches OpenCode over HTTP at the chat's own Fire Code host (since 0.3.17; before, through a small relay program per
server), using the server Light Code already runs. So OpenCode's state for a
server is the MCP tab's (started, failed with the same reason, or switched off), a tool set to Never in the MCP tab
is not offered, and add-on servers work too. Two copies were why servers failed under OpenCode and worked in Light Code:
a Python server holding a file, port or lock failed as the second copy, and OpenCode handed servers its whole
environment, including a proxy URL with a password that httpx refused as an invalid URL. The panel's **MCP servers** section finds
servers set up elsewhere on this PC - the VS Code extension, Fire Code codebases, VS Code's own mcp.json, Claude
Desktop - and adds the ticked ones in one press. Secret references come across as references; a key not saved here is
named so you can enter it.

**Pasting and pictures**: Ctrl+V (and Shift+Insert, Ctrl+Shift+V) pastes text into OpenCode; right-click pastes when
nothing is selected and copies a selection; Ctrl+C copies when text is selected. A **picture** pasted into a tab is saved
beside the chat and its path goes into OpenCode's message box, which OpenCode attaches. In the web page (since 0.3.9) the
same holds for a picture pasted, dropped or attached: one the model shown on the button can see is attached as usual. If the chosen model cannot see
pictures and a vision model is set (Settings → Agents → Vision model), the note says so and OpenCode reads the picture
with \`look_at_image\` through \`firecode_call_tool\`. A tab redraws to fill the window whenever it is shown.

**Starting only what you open**: a codebase starts when you open it, not when Fire Open Code starts. Light Code's
schedules are left to Fire Code, which shares the codebases; a codebase that is open still runs its own.

**One Fire Code panel**: the **Fire Code** button at OpenCode's top right (called Light Code before 0.3.9) opens one panel for the whole window, showing the
chat on screen (approvals, the model, OpenCode's plan, MCP servers, settings). It stays open or closed as you switch
tabs, and opens by itself when a chat waits for an approval.

**Dark mode matches OpenCode**: in dark, the window and the panel use the colours OpenCode itself draws - OpenCode 2:
background #161616, panels #242424 and #2e2e2e, borders #464646, text #ffffff, accent blue #7699fe (OpenCode 1's
theme, #0a0a0a and peach #fab283, when that is the one installed). The terminal cursor no longer flickers while
OpenCode redraws.

**Skills and tools under Fire Open Code**: skills are not listed in OpenCode's prompt (it would list every one); the
agent finds them with firecode_search_docs, as in Light Code, and reads the file it names. Your own OpenCode skills
(.opencode/skills, ~/.config/opencode/skills, .claude/skills, .agents/skills) are found the same way, read-only:
nothing changes them, and OpenCode run on its own is exactly as before. To create or change a skill the agent uses
write_skill, and for a Python tool create_python_tool - approved, labelled and shared like any other; skill and tool
folders refuse OpenCode's own writes. Settings → Skills → **Your OpenCode skills** copies them into Light Code - for
you only, or for the team - without changing the originals.

**"UnknownError: An error occurred in effect.tryPromise" from fire-opencode --cli**: OpenCode's screen talks to its own
server on 127.0.0.1, and with HTTP_PROXY set in the terminal (common in an office) that went to the proxy. Loopback is
now always in NO_PROXY for OpenCode.

**Codebases waking or sleeping together**: up to 0.3.4, codebases sharing a schedule were woken together and put back
to sleep together two idle minutes later; since 0.3.5 Fire Open Code wakes nothing for schedules, and clicking a
codebase starts only that one. Every start and stop is written, with what asked for it, to lifecycle.log in Fire Open
Code's data folder (%LOCALAPPDATA%\\fire-open-code). Send it with a report.

**"Which codebase are you on?" answered with another one**: each tab's OpenCode was told the other codebases' folders
but not its own, so the model picked the first one listed. Since 0.3.6 its instructions start by naming this tab's
codebase and folder.

**OpenCode's web page, the default view** (OpenCode 2): a tab shows OpenCode's own web interface, served by that tab's
private OpenCode server on this computer - nothing is loaded from opencode.ai - opened on the tab's conversation, at
the full width of the tab (OpenCode's own "Focused" width setting narrows it). **Terminal** (top right) switches to the
terminal, which is started the first time you look at it and keeps running underneath; the choice is remembered
for new tabs. OpenCode 1.x has no such page, so its tabs show the terminal. The page's own tab row (Home, Search
sessions, its conversation tabs, New session) is hidden: each Fire Open Code chat tab is one OpenCode conversation, and
**+** starts a new chat with a new conversation. A codebase's first chat carries on with the folder's latest one.

**One look everywhere**: Fire Open Code's light/dark setting and accent (Settings, or a codebase's own accent) apply to
the window, the Fire Code panel and OpenCode's web page alike; switching light/dark changes the open page in
place. New installs start in OpenCode's blue. OpenCode's terminal keeps its own colours. Do not change the theme
inside OpenCode's web page - Fire Open Code sets it each time the page opens.

**Talking to a specialist**: \`#tester check this\` (any role set under Settings → Agents, custom ones too) sends it to
that specialist and brings back its answer, as in Light Code. In OpenCode's web page, typing \`#\` lists them and \`@\` lists
your other codebases; choose \`@codebase-2:\` and it lists the files there. Arrow keys, Enter or Tab, or a click. With \`@\`,
OpenCode's own list (this codebase's files) is just below: press up from its first row to reach the codebases. In the terminal,
type the name in full.

**Tables, charts and diagrams**: OpenCode's web page draws Markdown tables, and Mermaid blocks as pictures: bar and line
charts, pie, flowcharts, sequence, Gantt and more. Fire Code's own chart tool is not offered there, because it draws in Light
Code's chat. The terminal shows tables and the Mermaid text. **To keep one as an image**, put the mouse over it: **Copy image**
(paste into Word, Outlook, Teams or a slide), **PNG** and **SVG** (a Windows Save dialog). Or ask the agent to save a chart or
diagram as a file: it uses \`save_picture\`.

**Which Fire Code tools OpenCode gets**: all of them except those OpenCode has its own of - read, write and edit a file, list
and search files, run a command, ask a question, sub-agents - and the chart and diagram tools above. So big files, SQLite,
tables and dataframes, many folders or shares at once, Excel and Outlook (Windows, switched on under Settings → Tools),
DevOps, S3, JupyterHub, Python tools, skills and search are all there; the agent finds them with firecode_search_docs.

**Sending and new lines**: Enter sends, Shift+Enter starts a new line. OpenCode turns this round on a computer Windows
calls touch-first; since 0.3.9 Fire Open Code tells it there is a keyboard.

**Sounds**: the speaker button at the top right mutes OpenCode's sounds (a reply finished, a question, an error) in
every chat, or opens OpenCode's own settings to choose which events make a sound and which one. Both are remembered.

**New chats**: nothing is started ahead of time unless you ask for it (since 0.3.17). Settings → **Keep a new chat
ready** starts the next chat of the codebase on screen in the background so **+** opens it at once (about 500 MB, only
when 3 GB is free); off by default. Each chat still has its own OpenCode server, because the tools and approvals belong
to the chat that started it.

**Opening one codebase opened several, or a codebase worked in another's folder**: codebases added together (Use my
Fire Code codebases, or a setup import) could be given one shared id, so every one of them opened the first. Fixed in
0.3.9 (Fire Code 0.137.0), which also separates the ones already in the list when it starts; nothing has to be re-added.

**"firecode" failing to connect until you retry**: OpenCode gave our server only a few seconds, and on a machine with a
virus scanner starting it took longer. Since 0.3.6 it gets two minutes and waits for a chat that is still starting.

**The panel is the companion**: OpenCode's session is followed live - its plan (todos), its context use, the model -
and a message sent to "the agent" (from monitoring, another codebase's agent, a scheduled job, an agentic issue) is
delivered into OpenCode's own session. The Auditor and Anti Hallucinator watch OpenCode's steps; their notes go into
the session without asking OpenCode to reply.

**Automatic handoff**: at 80% of the model's window (once per session) the panel writes a handoff and starts a new
OpenCode session with it, selected in the terminal. "Hand off to a new session now" does it on request. While
automatic handoff is on, OpenCode's own automatic compaction is switched off in the layer (a manual \`/compact\` still
works).

**Agentic workspace**: works as in Fire Code - right-click a codebase, Enable agentic workspace. The master tab's OpenCode
assesses each issue, the start form appears in the Fire Code panel, and each issue gets its own tab with OpenCode on
the issue's branch. Tokens are counted per issue from OpenCode's own counts.

**http_request**: the hosts named in your messages to OpenCode count as named in the chat, as in Light Code.

**The buttons over OpenCode** (top right, icons; hover for what each does): **New session** - a new, empty OpenCode
conversation in this chat; **New session with a handoff** - this conversation written up and a new one carrying on from
it (its progress shows on the tab, with Cancel, and OpenCode's page moves to the new conversation as soon as it is
started); **Strategy** - draw how the agent uses its specialists, in a window of its own (the one this chat uses is given
to OpenCode); **Files** - what is in the folder the agent works in, newest first, and what this chat made or changed,
shown in the panel (Mention puts \`@path\` into OpenCode's box); then sound, web page or terminal, and the Fire Code
panel (the flame-and-brackets button). New session and
handoff wait while OpenCode replies.

**Plans**: OpenCode proposes a plan with \`update_plan\` (through \`firecode_call_tool\`), you approve it, and reports
progress with \`plan_progress\`. You can also write or change the plan yourself in the panel's **Plan** section. The plan,
and the strategy in use, are given to OpenCode as a quiet note it does not answer - again whenever either changes and
with every new session or handoff. OpenCode's own todo list is shown under it, separately.

**The Anti Hallucinator's notes** are listed in the panel, newest first; a dot on the panel button says a new one came.

**Pictures you paste** show as a small thumbnail in OpenCode's conversation and above its message box; what OpenCode
gets is the saved picture's path, so a model that cannot see pictures is told how to read it.

**Each chat keeps its own conversation.** A new chat opens a new conversation, and a chat never opens one another chat
of the same codebase holds.

**Memory** (made lighter in 0.3.17, measured): each chat runs its own OpenCode and its own Fire Code host - nothing else.
- **MCP servers run once for the whole window**, not once per chat: a small keeper starts each server the first time any
  chat needs it and shares it with every chat and codebase that starts it the same way (same program, arguments, folder
  and settings). A server set up differently for another codebase gets its own copy. Restart in one chat's MCP tab
  restarts it for all of them, and the others reconnect by themselves; a server nobody uses stops after 10 minutes.
- **No relay programs**: OpenCode reaches the tools over HTTP at the chat's host. It used to start a Node program per
  MCP server, and OpenCode 2 started each twice.
- **One copy of the project in OpenCode**: OpenCode treated \`d:\\x\` and \`D:\\x\` as two projects and opened yours twice
  (two of every connection, file watcher and language server). Fire Open Code now always gives it one spelling.
- **Nothing starts ahead of time**: no spare chat, no codebases at launch, unless switched on in Settings.
Pages of chats out of sight and idle for **Settings → Unload hidden chat pages after** (default 5 minutes) are let go and
loaded again when shown - OpenCode keeps the conversation. If memory still grows, Task Manager's Details tab (memory per
process) shows which part; OpenCode's own language servers (started for the files it touches) are usually the largest.
The figure at the bottom of the sidebar is everything Fire Code uses - the window and its pages, every chat and what it
started, the MCP keeper - counted as Task Manager's Memory column counts it (private working set).

**Why the tools come through MCP and not an OpenCode plugin**: a configured plugin made every OpenCode start wait about
two minutes with nothing on screen (measured on 1.19.6), and Light Code's tools need its secret store, approvals and
Python and Rust helpers, which live in Light Code's own process.`,
  },  {
    id: 'import-opencode',
    title: 'Import providers, MCP servers, skills and tools from OpenCode',
    keywords: [
      'import from opencode', 'import opencode', 'import opencode config', 'import opencode settings', 'copy opencode config', 'copy from opencode',
      'opencode to light code', 'opencode to fire code', 'move from opencode', 'switch from opencode', 'migrate from opencode', 'coming from opencode',
      'existing opencode config', 'existing opencode', 'bring opencode', 'skills and providers from opencode', 'providers from opencode', 'skills from opencode', 'tools from opencode', 'moving from opencode', 'move to light code', 'move to fire code', 'import opencode skills', 'import opencode tools', 'import opencode providers', 'opencode custom tools', 'reuse opencode',
    ],
    body: `**Settings → Providers → Import from OpenCode** brings in what the OpenCode on this computer already has. It is in
Light Code, Fire Code and Fire Open Code, and is shown only when there is an OpenCode setup to read (never on a shared
server). Tick what you want and press **Import**:

- **Providers**: address, format, models, request headers and the key - from opencode.json, OpenCode's sign-in file or
  the environment variable it names. The key is stored with your other keys, never in a settings file or on screen.
- **MCP servers**: added under Settings → MCP. A token in a header or variable is stored as a secret.
- **Skills**: copied for you only, or for the team like any new skill.
- **Custom tools**: OpenCode's are TypeScript and tools here are Python, so they cannot be copied. **Ask the assistant to
  write them in Python** puts that request in the message box; you see each tool's code before it is saved.

**It only adds.** A provider at an address already set up, a server or skill already here: left exactly as it is, and the
row says so. OpenCode's own files are read and never changed. What came with the project folder
(opencode.json or .opencode in the repository) is listed but not ticked, and never gets a key of yours.

**"No key in OpenCode's files"**: OpenCode 2 can keep sign-ins in its own database, and a browser sign-in cannot be
copied. Add the provider, then enter the key once under Providers → Edit.`,
  },
  {
    id: 'fire-code',
    title: 'Fire Code: several codebases in one Windows window',
    keywords: [
      'fire', 'fire code', 'sun', 'sun code', 'sun light code', 'several codebases', 'multiple codebases', 'multiple projects',
      'agent to agent', 'ask another agent', 'other codebase agent', 'ask_codebase_agent', 'agents talk', 'another codebase\'s agent',
      'many projects', 'one window', 'parallel', 'background agents', 'desktop app', 'windows app',
      'sidebar', 'sleep', 'idle', 'switch project', 'credentials', 'saved credential',
      'share keys', 'share api keys', 'pycharm', 'intellij keys', 'shared drive', 'network drive',
      'big log', 'large log', 'big csv', 'large csv', 'huge file', 'find files', 'duplicate files',
      'sqlite', 'sqlite database', 'sqlite db', 'read a database', 'query a database', 'locking',
      'several chats', 'two chats', 'parallel chats', 'parallel agents', 'chat tabs', 'new chat tab',
      'archive chat', 'archived chat', 'close chat', 'blank chat', 'new chat shows old', 'reopen chat',
      'two agents same codebase', 'same codebase at once', 'same codebase', 'second chat',
      'environment variable', 'environment variables', 'startup script', 'setenv', 'add to path',
      'path variable', 'report viewer', 'open report', 'html report', 'markdown report',
      'copy folder', 'move folder', 'move files', 'copy files', 'zip', 'unzip', 'archive', 'compress',
      'export credentials', 'sun code', 'other codebase', 'another codebase', 'refer to another project',
      'file from another codebase', 'cross codebase', 'waiting for me', 'which codebase is waiting',
      'needs my approval', 'short name', 'codebase name', 'review python tools once',
      'export setup', 'import setup', 'new machine', 'another computer', 'other machine', 'move to a new laptop',
      'same setup', 'set up again', 'export codebases', 'import codebases', 'export chats', 'migrate fire code',
      'global config', 'one config', 'one settings file', 'same settings for all codebases', 'shared settings',
      'chats start slowly', 'slow chat start', 'faster chat start', 'each chat checks uv', 'chat checks python tools', 'chats still check', 'each chat still checks', 'still checks uv', 'checks uv and python tools when starting', 'start chats quickly', 'checked once', 'prepare again', 'preparing stuck', 'preparing slow', 'stuck while preparing',
    ],
    body: `
**One settings file for every codebase** (Fire Code's Settings → "One settings file for every codebase"): choose one of
your codebases' settings files and every chat in every codebase uses it. Fire Code then does the slow checks **once,
when it starts** - Python and uv, the shared virtual environment, every MCP server and its tools, skills - and every
chat starts from what was found instead of checking again, so new chats and chats waking from sleep start quickly.
The row says what was found (seconds taken, MCP servers ready and any that failed with the reason); **Prepare again**
re-runs it after you change MCP servers or Python. Choosing a file restarts idle chats with it; busy ones keep theirs
until they are idle. Off (the default), each codebase uses its own file as before. Preparing does not sign in to the
model gateway or look for the expert (neither is shared), stops waiting for any part after two minutes and says which,
and the shared Python environment is created by one process at a time - chats starting together wait for it rather
than each creating it again. What preparing found stays valid while what it depends on is unchanged - uv's own file, the
environment's packages - rather than for a day, so a chat started days after Fire Code opened does not check again; and a
chat reads each skill folder a couple of times at most when it starts. To see every step a slow start took, start Fire
Code with the environment variable LIGHT_CODE_STARTUP_TRACE=1: each chat's log names each step and its time.
**While it prepares, chats wait for it** - a chat opened or woken then shows "Waiting for Fire Code to prepare…" and starts
the moment preparing is done, from its answers, instead of every chat doing the same checks at once in the same folders
(which made all of them slow). A chat waits at most a minute and a half; then it starts and finishes for itself whatever
is still missing. **Switching it on (or to another file) stops the idle chats first** - one still starting too - prepares,
and then starts them again from what was found, so nothing prepares alongside it. A chat that was working is left to
finish and switches over by itself once it is idle and you are not looking at it.
**Preparing covers each codebase too**: Fire Code tells it every codebase (and branch folder) on the file, and it works out
each one's own Python - the codebase's own virtual environment if it has one, the packages its Python tools import, and
approving a tool already approved elsewhere on this computer (which takes loading it in Python once) - plus whether git
and the expert's command line are there. A chat started after that shows one step on the bar, **"Python tools: using
what Fire Code prepared"**, and starts no Python, uv or git of its own; anything it still had to start (a codebase added
after Fire Code prepared, a tool changed since) is named in its log as "[python] asked …" or "[python] started the
worker", so a slow start says why. Package answers are kept per module, so a module one codebase's tools checked is not
checked again for another's.

**Moving to another computer**: Settings → Setup → **Export…** saves every codebase with its open chats by name (and,
if ticked, each codebase's Light Code settings) to \`fire-code-setup.json\`. On the other computer, Settings → Setup →
**Import…** lists them: each folder can be pointed at where that codebase is there (Browse), a codebase already in
Fire Code is left alone, and a JupyterHub codebase keeps its hub, user and folders and asks for its token - a saved
credential with the same name is picked by itself. Chats arrive empty under their names; conversations stay where they
were. The file holds no password or token: export credentials separately (Settings → Credentials → Export, under a
passphrase) if the other computer needs them.

**Agents asking each other**: the agent in one codebase can ask the agent in another for help, or to do something
there, with \`ask_codebase_agent\` - you approve it, seeing the exact request and which codebase it goes to. Fire Code
opens a new tab on that codebase ("From <codebase>: ...") without switching to it, and that agent starts on the
request by itself, with its own files, tools, skills and instructions; **its approvals are asked in its own tab**, where
you can watch or step in. When it finishes, its answer goes back to the first agent. If it stops to ask you something,
the first agent is told it is waiting in that tab. **Once it has answered, the tab archives itself** (it stays in
History) - unless it stopped to ask you something, it failed, or you are looking at it (then it goes when you leave
it). Chains stop three asks deep, scheduled runs cannot ask, and closing the tab tells the first agent there will be
no answer.

**Editing skills, tools and the standing instructions in Fire Code.** Fire Code has no code editor, so
*Open* on a skill or tool (and the standing-instructions button in the Skills tab) opens Light Code's own
editor: a full-panel text box with Save (Ctrl+S), Close (Esc) and a Markdown preview. A save is refused if
the file changed on disk after it was opened, rather than overwriting that change.

**Fire Code** (called Sun Code until 0.6.0, and Sun Light Code before that) is a Windows app holding every codebase you work on,
each with its own Light Code agent. Install with \`npm i -g @chosengeneration/fire-code\` and run
\`fire-code\`. Its data moves across from the old name by itself on first start. The
package is prebuilt with no install scripts or dependencies, so nothing compiles or downloads.

**Each codebase is its own process**, so agents work in parallel and keep going while you look at
another chat. A dot on each codebase in the sidebar shows working, waiting for your approval, or
finished; a Windows notification says so when that codebase is not on screen, and the \`notify\` tool
appears there too, including from scheduled runs.

**Adding a codebase**: + or Ctrl+N, then a folder (any folder; recent ones from VS Code, IntelliJ,
PyCharm and earlier Light Code chats are offered). Its settings come from one of: **Link** an existing
config.json in place (the VS Code extension's, or the Node host's that the JetBrains plugin uses), so
edits in either app reach both; **Copy** one; or **New**. The folder's own .lightcode/config.json
always applies. Right-click a codebase → Settings source… changes it later.

**Credentials** (the key button in Fire Code's sidebar): keys and passwords saved once, by name, encrypted for
your Windows account, and picked in any codebase's settings with "Use a saved credential" — changing one
updates everything that uses it. Values are never shown again. Bring keys in from VS Code with the command
"Light Code: Share credentials with Fire Code" (API keys, passwords, usernames, tokens), from IntelliJ / PyCharm with the button on the
Credentials page, or from another computer with Export / Import (a passphrase-encrypted file).
The other way round too: **Light Code in VS Code, IntelliJ / PyCharm or the Node host uses Fire Code's saved
credentials** on the same computer - every secret field's "Use a saved credential" lists them, and Python tools read
them with \`light_code.credential\` (see Python tools). They are still added and changed here.
Codebases whose settings are linked to or copied from that VS Code config work at once - their settings
already point at what was shared. A codebase with its own (New) settings picks them with "Use a saved
credential". A username and password for the same connection arrive as one login, offered as
"— username" and "— password". Hover a long name in any dropdown to see it in full.

**Python tools are reviewed once for all codebases**: approving a tool records its exact code for this
machine, so every other codebase holding the identical file approves it too, within a few seconds and
with a note saying so - whether the copies come from a bucket, a shared folder or each project's own
.lightcode/tools. A changed byte is a different tool and asks again; a declined tool stays declined.

**Starts light** (since Fire Code 0.142.0): a codebase starts when you open it. Settings → **Start recent codebases
at launch** starts the codebase you used last with Fire Code and two more just after; Settings → **Keep a new chat
ready** keeps the next chat of the codebase on screen started, page and all, so **+** opens it at once (about 300 MB,
skipped below 3 GB free). Both are off unless you switch them on - they were on before, and every install starts with
them off once.

**Several chats per codebase**: the tabs above the chat. + (or Ctrl+T, or right-click → New chat) opens
another chat on the same codebase — its own agent, working at the same time, with the same settings and
keys. To rename a chat - the first one too - double-click its tab, or right-click it → Rename chat; the
name shows on the tab and in notifications. × or Ctrl+W asks how to close a chat: **Archive** keeps its
conversation and takes the tab away; **Close and delete** removes its conversations, reports and log
(files it changed in the codebase stay). **New chat** starts with an empty conversation - a closed chat's number is
never reused - and keeps the strategy of the chat you were on (its loops start fresh; pick another or Stop using) - and when chats are archived, + offers *New blank chat* or any archived chat, which opens exactly
where it was left (each archived row also has a delete). Ctrl+T is always blank. Two safeguards make
this safe: an edit is refused when the file changed since that chat read it (another chat, you, or any
program edited it) — the agent re-reads and edits what is there now; and **Rollback undoes only the files
that chat changed**, never another chat's work. If another chat also changed one of those files since,
Rollback asks first and leaves it alone unless you say so. A **shell command** that names a file which
changed since the chat read it is refused until the chat reads it again (reading commands are fine).

**Environment** (Fire Code's Settings → Environment): given to every agent in every codebase. A **startup
script** (.cmd, .bat or .ps1) runs when Fire Code starts, and the variables it sets and folders it adds to PATH
reach every session — agents wait for it; Run now re-runs it after an edit. **Folders put in front of
PATH** (%NAME% expands). **Variables**, each a value or a saved credential (use a credential for anything
secret). Commands the agents run see all of it; Python tools and MCP servers see PATH only, unless their
own settings name a variable. Changes apply to agents started afterwards — the page offers to restart the
running ones.

**Reports**: "Open report" on a notification opens it in Fire Code's own viewer — Markdown (tables, code,
lists) or HTML (shown with its styles, but no scripts and nothing loaded from the internet).
Right-click a codebase → Reports… lists every report its chats wrote. An agent can attach a report file
it wrote, .md or .html, with \`notify\`'s \`report\`.

**Copy, move and zip** (Rust, every core): \`transfer_files\` copies or moves files and whole folders
(a move on one drive is an instant rename), and \`archive_files\` creates, extracts or lists a .zip.
Both **always ask**, showing every source, destination, file count, size and anything replaced, and are
never available to a schedule. An archive whose entries would land outside the destination is refused.

**Other codebases**: every agent knows the other codebases open in Fire Code, by a short name (shown when you
type \`@\`, and at the top of the codebase's right-click menu with a Copy button), and may read them.
\`@payments-api\` attaches that codebase's top folder; \`@payments-api:\` opens the picker inside it;
\`@payments-api:src/app.py\` attaches that file. A codebase's own name works in its own chats too.
@ matches file and folder **names**; when nothing matches, the picker says so - to find text inside
files, ask the assistant. Writing in another codebase asks every time. Just ask
"how does payments-api handle retries?" and the agent can look.

**@ search** in Fire Code runs on the Rust helper: every core, and files your .gitignore excludes stay out.

**Waiting for you**: when an agent needs you - an approval, an answer to its question, a form - a "!"
appears on top of that codebase's tile, its row turns amber and says what it needs, its chat tab is marked,
and "2 waiting" appears beside the Codebases heading (each click opens the next one). The title bar counts
them, the taskbar button flashes when Fire Code is in the background, and a notification says which.

**What changed, at a glance**: a codebase managed by git shows **+new ~modified −deleted** on its sidebar
row (only the non-zero ones; hover for the branch and the changed file names). Refreshed every 30 seconds,
when you open it, and when an agent finishes. It never takes git's lock, so it cannot get in the way of
your own git commands. Hover the row for two buttons: **Commit and push…** opens a dialog listing what
changed, with a message box and **Write with agent** (the codebase's model drafts a message from the
diff; you edit it; nothing is committed until you press Commit and push) - everything changed is
committed, and a new branch is pushed to origin and tracked. **Pull** brings in the remote's changes,
fast-forward only: when your branch and the remote have both moved, nothing is pulled and it says so.

**No Review or Variables tab**: those belong to a shared server (\`light-code --server\`), and a chat's
settings on your own machine leave them out. Environment variables for agents go in Fire Code's
Settings → Environment.

**Exporting credentials**: tick the ones to export (nothing is ticked to begin with; filter by label).

**Keyboard**: Ctrl+K switch, Ctrl+1–9 jump, Ctrl+Tab next, Ctrl+T new chat, Ctrl+W close chat, Ctrl+B
hide the sidebar (a strip of status dots stays), Ctrl+, Fire Code's settings.

**Appearance**: Fire Code's Settings choose light, dark or system and an accent colour; every chat follows
the theme. A codebase may keep its own accent — pick one in its Appearance tab — and its sidebar
icon follows; "Use Fire Code's accent" goes back. Role colours stay each chat's own. None of this
is written to the config file.

**A decision model** (Settings → Agents → Decision model in any codebase's settings, e.g. D3): besides Agent team
routing and strategy decisions, it decides **how loudly a monitoring alert is announced** - louder when it needs you
now, quieter when it can wait, never quieter for red. See the decision-model and monitoring topics.

**After a crash**: a chat whose agent stopped mid-reply carries on by itself when Fire Code restarts it (at most three
times in a row), and the log of the run that stopped is kept under crashes in the data folder.

**Memory**: idle codebases sleep after 30 minutes by default (Fire Code's Settings), freeing their agent,
MCP servers and Python worker. Never while working or waiting for you. **Schedules still run**: Fire Code
keeps their timetable itself and wakes a codebase a minute before a job is due — asleep or never
started this session — then lets it sleep again a couple of minutes after. A job missed while the PC
slept runs when Fire Code next sees it. Only a codebase's first chat runs its schedules, so a job runs once
however many chats are open.
Clicking wakes it with the chat intact. Right-click → Keep awake exempts one. A codebase is woken for the same
schedule at most once every half hour: a schedule its agent does not arm or run (one with no folder, in settings shared by
several codebases) used to wake every codebase on that settings file seconds after each was put to sleep.

**Reach beyond the codebase** (Fire Code's Settings, on by default): agents read any drive or shared folder
(\\\\server\\share) without a folder prompt, and may write anywhere — but every write outside the codebase
asks, shows the diff, and says Rollback cannot undo it. Keys, passwords, browser logins, Light Code's
own vault and Windows/program folders stay off-limits whatever the setting.

**DFS shares** (\`\\\\company\\dfs\\...\`) are used exactly as written - also through a drive letter mapped onto
one. Before 0.153.0 Light Code followed DFS to the server behind it and opened that path directly, which
can be refused even when the DFS path works for you; a plain NAS share was never affected.

**Parallel file tools** (Rust, every CPU core), for big jobs: \`find_files\` (find by name, type, size or
date across drives and shares; summarise a folder; find duplicate files), \`read_many_files\` (up to 50
at once), \`big_file\` (inspect, read any window, tail, or search a huge log with context) and
\`query_table\` (filter, group and total a CSV or Excel sheet of millions of rows, a page at a time).
All read-only. Ask in plain words — "summarise the errors in this 2 GB log", "total sales by region in
this spreadsheet".

**In VS Code too**: when Fire Code is installed on the machine, the Light Code extension (and \`light-code\`
run on its own) finds Fire Code's Rust helper and offers these tools as well - nothing extra to install,
and the extension stays small. Fire Code records where its helper is each time it starts; an older Fire
Code offers only the tools it has. Reload the VS Code window after installing or updating Fire Code.

**SQLite databases** (\`query_sqlite\`): the schema with row counts, any read-only SQL, a big table
filtered, grouped and sorted across every core, or a piece of text found in any column of any table.
**It never creates a database** - a mistyped path is reported, not turned into a new empty file - and
writes are refused. **It never blocks the program that owns the database**: a classic database is opened
without taking any lock (and checked before and after for a write that landed mid-read, retried, or
flagged as possibly inconsistent); a WAL database with recent changes is read as a WAL reader, which
never blocks a writer. Parallel ranges pay off on heavy work - grouping by several columns, text across
every column - by two to three times on 8 cores; a light filtered count is limited by reading the file.

**Reading a program paused in VS Code's debugger** works from Fire Code too: with a VS Code window open
(Light Code 0.166.0 or later installed there), \`read_debug_session\` asks every open VS Code window and
reads the one stopped at a breakpoint - call stack, variables, recent output - through the same private
link Copilot uses. Read-only: it cannot step or continue. **IntelliJ and PyCharm too**, with the Light Code plugin
installed there: a program paused in their debugger is read the same way. When several are debugging, the session of
**this chat's codebase** is used (paused first), and the answer names the IDE and the project.

**DataFrames and complex objects:** a variable shows only the debugger's summary (a DataFrame as its type and shape).
\`read_debug_session\` with \`expand\` opens one up through the debugger - its columns, attributes or items, a few levels
deep, running nothing. For the data itself, \`evaluate_in_debug_session\` evaluates an expression where the program
stopped (\`df.head(50).to_string()\`, \`vars(obj)\`) and asks you first with the exact expression, because it runs code
in your program. Both work in VS Code, IntelliJ and PyCharm, and from Fire Code and the Node host through them.

**Open in VS Code, IntelliJ IDEA or PyCharm**: right-click a codebase or a chat tab. Fire Code reads the folder - a
\`.vscode\` folder or \`.code-workspace\` file means VS Code; \`.idea\` means a JetBrains IDE, its module files saying
PyCharm (Python) or IntelliJ (Java) - and offers that. When the folder says nothing, VS Code and every JetBrains IDE
installed here are offered (installers, JetBrains Toolbox, PATH). A chat tab opens the chat's own folder (a branch).

**Memory and disk.** Each chat is its own agent process. A chat page you are not looking at is
**unloaded after a few idle minutes** while its agent keeps running (Settings → *Unload hidden chat
pages after*; never while it is working or waiting for you), and a whole codebase **sleeps** after
the idle time set there. The chats of one codebase **share** its checkpoint store, its Python venv
and its index bookkeeping, so a new chat no longer adds another copy of the codebase's snapshots (the codebase folder
never reached the chats before Fire Code 0.142.0 - each chat kept its own copies until then). **MCP servers run once
for the whole window**: a small keeper shares each server with every chat and codebase that starts it the same way,
instead of every chat starting its own copy; restarting one in a chat's MCP tab restarts it for all of them.
WebView2's cache is capped at 32 MB.

**Starting a chat quickly.** MCP servers are processes of each chat's own agent, so they cannot be shared
between chats - but what they offer can. Every chat of a codebase remembers each server's tool list in
one shared file, so a chat started after a crash or a sleep offers those tools at once and replies
without waiting for the servers; a server keeps starting in the background, and a call to one of its
tools waits for it. A server with no remembered list is waited for at most 45 seconds, after which the
reply goes ahead and its tools join the next message. While anything is still getting ready, a bar over
the message box names it with how long it has taken - each MCP server still starting, Python tools, skills, the model
gateway's sign-in - and, for skills and Python tools, which folder or step is under way (a folder by its last two
parts; hover for the whole path); it goes when nothing is left.
A message sent meanwhile waits at most 20 seconds for skills and 45 for tools, then is answered with what has loaded;
the rest joins the next message. When that keeps happening, a slow folder (often a network share or a disconnected
drive) is the usual cause - the log names it. **Skills and Python tools are read in one go**: every folder - the
bucket and team-repository copies too - is listed and read at once, by the Rust helper where there is one (Fire Code,
and the VS Code extension on Windows) and by Node in parallel otherwise, and a file not changed since the last load
is not read again, so after the first message a load costs a folder listing. The agent log
(\`host.log\`) also names each slow part with a \`[startup]\` line.

**Not in Fire Code**: editor file pickers — paths are typed. Fire Code's
Settings → Export source code saves the whole repository as a zip that builds offline.
`,
  },
  {
    id: 'addons',
    title: 'Add-ons',
    keywords: [
      'addon', 'add-on', 'add-ons', 'addons', 'plugin', 'plugins', 'extension', 'extend', 'extendable',
      'more tools', 'my own tools', 'node app', 'node package', 'npm package', 'install tools', 'npm i -g',
      'write an addon', 'create an addon', 'build an addon', 'lightcode addon', 'package.json',
      'addon for fire code', 'fire code addon', 'addon for light code', 'light code addon', 'addon tools',
      'linux', 'linux machine', 'linux server', 'ssh', 'putty', 'plink', 'pageant', 'remote server', 'connect to a server',
      'run a command on a server', 'download a log', 'jump host', 'bastion', 'host key', 'addon tab', 'linux tab',
      'add-ons tab', 'enable addon', 'disable addon', 'linux tab missing', 'addon could not start', 'addon failed', 'start again',
      'ssh key', 'set up ssh key', 'key setup', 'authorized_keys', 'passwordless',
    ],
    body: `
**An add-on is an npm package that runs an MCP server**, labelled in its \`package.json\`:

    {
      "name": "light-code-addon-weather",
      "version": "1.0.0",
      "type": "module",
      "lightCode": { "addon": { "main": "server.js", "displayName": "Weather" } },
      "dependencies": { "@modelcontextprotocol/sdk": "^1.30.0", "zod": "^3.25.0" }
    }

\`main\` is an MCP server over stdio, written with \`@modelcontextprotocol/sdk\` (\`McpServer\`,
\`registerTool\`, \`StdioServerTransport\`). \`examples/light-code-addon-hello\` in the source is a
complete one. Light Code, Fire Code, the Node host and the JetBrains plugin all use the same add-ons.

**Install it** with \`npm i -g <package or folder>\`, then open **Settings → Add-ons** (the puzzle
piece). Light Code finds it by itself in npm's global folder - also where \`npm config set prefix\` moved
it, and beside node.exe - and in any folders listed there (Browse… adds one). **Installed is not
enabled**: press Enable, read the program it will run, and confirm. Its tools then appear as
\`addon-<name>__<tool>\` and are asked about like every other tool. An add-on's server is not listed on
the MCP tab, which keeps the servers you configured yourself.

**An update stays off until you enable the new version** - new code is looked at first. An add-on
that is no longer installed stays off and is listed so you can remove it. Enabling writes an ordinary
\`mcpServers\` entry, so export and the JSON editor carry it; on another machine it runs only if that
machine has the add-on installed, and from wherever it is installed there. A repository's own settings
can never switch an add-on on. \`addons.folders\` is user-scope only.

**Add-ons run as you and can do anything you can.** Only install ones you trust. They run with the
editor's own Node inside VS Code, so no Node install is needed there; Fire Code uses its Node.

**An add-on can bring its own settings tab**, with its own icon - it appears in Settings only while
the add-on is installed **and enabled**; disable it and the tab goes (what you entered is kept). The tab
lists the tools the add-on gives the assistant, each with Ask first / Always allow / Never. The add-on describes the fields in \`package.json\`
(\`lightCode.addon.settings\`: a title, its own fields, and a list such as "machines" with buttons like
Test connection); Light Code draws the form. What you enter is kept in your settings, passwords in
secret storage, and the add-on receives them when it starts - saving the tab restarts it.

**The Linux add-on** (\`npm i -g @chosengeneration/light-code-addon-linux\`): enable it on the
**Add-ons** tab, then add machines on its **Linux** tab, each with a short label (\`prod-web-1\`), host, user
and sign-in (Pageant - the default - the Windows OpenSSH agent, a key file, or a password), and press
Test connection. The assistant can then list the machines, **run read-only commands** (\`df -h\`, \`tail\`,
\`grep\`, \`ps\`, \`journalctl\`, \`systemctl status\`, \`docker ps\`... joined with \`|\`; nothing that writes,
chains or never ends is sent) and **download a file** to read here. SSH runs inside Node - no plink, no
ssh.exe, no new program - with one sign-in per machine reused, and a refused sign-in never retried, so
it does not set off security monitoring or lock an account. Host keys are trusted the first time and
checked after; a changed key is refused until you press Forget host key. A machine behind a bastion:
add the bastion too and put its label in *Connect through*. Newer PuTTY keys (.ppk version 3): load
them into Pageant, or export an OpenSSH key from PuTTYgen. **No key yet?** Choose Password, then press
**Set up SSH key** on the machine: it makes one key for this PC (\`.ssh\\light-code_ed25519\`), adds its
public half to the server's authorized_keys with the stored password, proves the key works, and switches
the machine to it. It is a button only - the assistant cannot call it - and the tab lists the tools the
assistant does get. A globally installed add-on is found by itself (npm's folder, your .npmrc prefix,
or beside node.exe); the folder box is only for somewhere else.

**The Linux tab is missing, or Enable seemed to do nothing?** Look at the add-on's row on the **Add-ons**
tab: once enabled it says Running, or *Could not start* with the reason, a **Log** with what the add-on
printed, and **Start again**. An add-on that cannot start is still enabled, so its tab is there. Any
other failure is shown at the top of the Add-ons tab (not in the chat). Fire Code writes the full error to
the agent's log too (right-click the codebase → View agent log); VS Code to View → Output → Light Code.
`,
  },
  {
    id: 'codebase-instructions',
    title: 'Codebase instructions',
    keywords: [
      'codebase instructions', 'project instructions', 'instructions for this codebase', 'every chat',
      'all chats', 'instructions for all chats', 'always tell it', 'remember for this project',
      'agents.md', 'claude.md', 'rules for this repo', 'house rules', 'system prompt', 'custom instructions',
      'edit codebase instructions', 'codebase instructions in fire code',
    ],
    body: `
**Three levels**, most specific first: what you say **in the chat**, then **codebase instructions**,
then **standing instructions**. Every chat on a codebase gets the codebase instructions with every
message; where they disagree with the standing instructions the codebase instructions win. They are
placed at the end of what the agent is told (before only a plan you set for the chat), and named at the
very start, because instructions in the middle of a long prompt are the ones a model follows least.

**Codebase instructions** are about one codebase and are kept on this machine, not in the repository,
so a cloned repository cannot write them. Edit them in **Settings → Skills → Codebase instructions**,
or in **Fire Code** from a codebase's right-click menu → **Codebase instructions…**. A save reaches every
chat on that codebase from its next message - nothing restarts. Only the first 20,000 characters are
sent; keep them short, they are paid for on every request.

**Standing instructions** are a skill with \`always: true\` (Settings → Skills → Standing
instructions). They can live in the repository or a shared bucket, so they can apply to many
codebases and a whole team. Fire Code's dialog has a button that opens them too.
`,
  },
  {
    id: 'diagrams',
    title: 'Diagrams and charts as pictures: SVG and PNG',
    keywords: [
      'diagram', 'flowchart', 'flow chart', 'architecture diagram', 'draw', 'save svg', 'save png',
      'save diagram', 'export diagram', 'download diagram', 'diagram as image', 'show_diagram', 'save_picture', 'save chart', 'save a chart', 'chart as an image', 'export chart', 'chart as image', 'chart as png', 'copy chart', 'copy a chart', 'chart into word', 'copy image', 'export image', 'export picture',
      'table too wide', 'wide table', 'chart too wide', 'compact table', 'chart size', 'full width',
    ],
    body: `
Ask for a diagram ("draw the request flow", "show the architecture") and the assistant draws one in the
chat with \`show_diagram\`. It follows your theme and accent.

Under each diagram and chart: **Copy image** copies it as a picture, to paste into Word, Outlook, Teams or a slide; **Copy
SVG** copies the markup to paste into a document or editor; **Save SVG** and
**Save PNG** open a Save dialog - VS Code's own, or a Windows one in Fire Code starting in Downloads - and
say where the file went. A PNG is drawn at twice the size so it stays sharp in a slide. In a plain browser
the file downloads instead. If a save fails, the reason is shown under the buttons. A saved chart is on white with its
title, legend and numbers, whatever your theme.

**As a file, by asking**: "save that chart as reports/sales.png" - the assistant uses \`save_picture\`, for a chart or a
diagram, as PNG or SVG. You approve it with the numbers or boxes it draws; a file already there is replaced only if you
asked. It can then attach the file to an email, a Jira issue or a Confluence page. A PNG is drawn by the chat window, so a
scheduled run with no window open should save an SVG.

**How wide pictures and tables are**: diagrams and charts are drawn at most "large" (680 pixels) unless the
assistant is asked otherwise - say "make it smaller" or "show it full width" - and tables are as wide as their
content, wrapping long cells. So in a wide window, such as Fire Code's, they stay compact while the text around
them uses the full width; in VS Code's narrow panel nothing changes.
`,
  },
  {
    id: 'schedules',
    title: 'Scheduled prompts and unattended runs',
    keywords: [
      'schedule', 'cron', 'timer', 'unattended', 'background', 'notify', 'report',
      // The words people use for it. Nobody types "unattended"; they type "every morning".
      'every morning', 'every day', 'daily', 'nightly', 'weekly', 'recurring', 'automatically',
      'repeat', 'regularly', 'run now', 'play button', 'did not run', 'nothing happened',
      'email a report', 'scheduled prompt', 'send an email by itself', 'send email by itself', 'email by itself', 'send email automatically', 'status report by email', 'email the status', 'send email from a schedule', 'send it by email every', 'outlook_send_email',
    ],
    body: `
**Settings → Schedules**, or ask the assistant to set one up and approve the result.

A scheduled run has **nobody present to approve anything**, so it does not inherit your
auto-approve settings. Instead it gets an **allowlist**: you tick the tools it may use when you
write the schedule, and that ticking *is* the approval, made in advance for one named job. The
default is nothing.

**Some tools can never be granted to a schedule**, whatever you tick: creating or changing a Python
tool, writing or deleting a skill, running or installing a macro, rewriting the plan, and creating
another schedule. Authorising a *change* and authorising a *capability* are different acts, and the
second needs somebody to read the source.

A run may always **discover** — search documentation, look a tool up, re-read a truncated result —
because none of that reaches the workspace, the network or a process. A hit it may not call is
marked as such, so it reports what it needed instead of spending a step being refused.

**Schedules are bound to the project they were written in** and are claimed before they run, so two
windows open on the same project do not both fire it. A claim from a crashed window is taken over
after an hour, because a nightly job that stops for ever and silently is worse than an occasional
double run.

**Run it now** with the play button on the schedule. If a reply is still in progress — easy to hit
right after asking the assistant to create the schedule — the run waits for it and says so, rather
than being skipped. You are told when it starts and when it finishes, with a link to open the run.
**A run that hits an error is recorded as failed** with the reason, and you are notified: errors are
kept off the chat while a run works in the background, but never out of its record.

**Email the result: a scheduled prompt can send from your Outlook by itself.** In the schedule, tick
\`outlook_send_email\` and fill in **Who it may email**; saving is your approval, given once for that job. Or ask in a chat -
"every weekday at 8, email ana@company.com the status of overnight alerts" - tick the tool in the form, check the addresses,
and approve. Then:
- It sends **only to those addresses**; naming anybody else sends nothing. Full addresses, not names; a distribution list's
  address is fine. At most five messages a run, and never the same one twice.
- **Nobody reads it first.** Press **Run now** once and read what arrives before leaving it to the timer.
- Outlook must be switched on in Settings → Tools and **open** on this computer when it runs (Windows), and Light Code or
  Fire Code running. With Outlook closed nothing is sent, and the run says so.
- It can attach files, and show pictures and tables in the message. A chat still only drafts.
- "Handed to Outlook" is as far as it can tell; whether it was delivered shows in Sent Items. If Outlook asks whether a
  program may send mail, that is your organisation's Outlook policy, and nobody is there to answer it at night.
- An exported or imported settings file never carries this permission: tick it again on the new computer. A schedule marked
  **email: no address** has lost its addresses (an older window saved it): edit it and enter them again.

**Alerts in a scheduled report** (Fire Code): tick \`alerts_now\` - every alert feed's colour and its alerts with their state
(open, acknowledged, snoozed), severity, time and what was last done - and, for more, \`alert_stats\`, \`alert_incidents\`,
\`alert_search\` and \`monitor_status\`. Type "alert" in the tool filter to find them. They only read. In VS Code there are no
alert feeds, so make that schedule in Fire Code.

**A run's report is a file.** Put findings in \`notify\`'s details and keep the one-line message
saying what happened — that line is all that appears on screen, and the report is read in the
morning, by which time a toast is long gone. The run log keeps a Report button.
`,
  },
  {
    id: 'strategies',
    title: 'Strategy: drawing how the agent team works, step by step',
    keywords: [
      'strategy', 'strategies', 'flow chart', 'flowchart', 'chart', 'draw', 'node', 'nodes', 'step', 'steps', 'connector',
      'connectors', 'arrow', 'connect', 'back and forth', 'loop', 'rounds', 'until', 'parallel', 'parallel box', 'contract',
      'custom role', 'custom roles', 'own context', 'context filling up', 'hand over', 'handover between agents',
      'strategy per chat', 'different strategy', 'strategy lost', 'keep the strategy', 'new topic', 'strategy after restart',
      'connect a box', 'box to an agent', 'group of agents', 'box of agents', 'when they all complete', 'instructions for each agent', 'reference files in instructions',
      'read-only role', 'instructions for a role', 'what passed between', 'why did it go back', 'which step is running',
      'add steps', 'add a step', 'add connectors', 'how do i connect', 'sub agent', 'subagent', 'sub agents', 'own process',
      'in the strategy', 'strategy window', 'strategy button', 'a strategy', 'the strategy', 'strategy for', 'agents agreed', 'what was agreed', 'agreed between', 'specialists have', 'their own context', 'own context', 'specialist', 'specialists', 'data contract', 'contract between', 'between agents', 'know about the strategy', 'doesnt know about the strategy',
    ],
    body: `
A strategy is a flow chart of how the main agent uses its specialists: which role does what, in which order, which
pairs go back and forth until a condition holds, and which work at the same time. Saved strategies are reusable;
each chat uses one or none.

**Opening it.** Assign at least one specialist in Settings → Agents (any role - the expert is no longer required);
a **Strategy** button then appears beside the mode picker above the message box, in every mode. In VS Code it opens
as its own editor tab, where the chart has room; in Fire Code and the browser it opens over the chat. The command
"Light Code: Open Strategy (Agent team)" opens it too.

**Adding a step.** Click a role in the list on the left (Programmer, Tester...). It appears on the chart as a box.
Drag a box to move it. A role with no model yet is marked and has to be assigned before the strategy can run it.

**Connecting two steps.** Select a step and press **Connect to...** on the right, then click the step it should lead
to (Esc cancels). Or drag from the coloured dot on a step's right edge onto the other step. Click a connector to
change it; Delete removes whatever is selected.

**A back-and-forth** (the programmer changes it, the tester checks, and back): connect the two steps again the other
way, or tick **Back and forth** on the connector. Then write **Until** - the condition that ends it, judged by the
step the arrow points to ("every test passes and the tester has no concerns") - and **At most this many rounds**
(10 when left alone). **Reverse** swaps which side works and which judges. Light Code counts the rounds from the
consultations that actually ran, asks the judging role to end its answer with CONDITION: MET or NOT MET and why, and
refuses a round past the maximum - the agent then stops and tells you what is still open.

**A parallel box.** Press **Add a parallel box** on the left and drop steps into it: they are consulted at the same
time, each specialist in its own process, and the strategy carries on when all have answered (the agent uses one
ask_agents call). Drag the box to move it with its steps, its corner to resize it. One role belongs in a parallel box
once. If several of them need your approval at once, the prompts come one at a time.

**A box (a group of steps).** Press **Add a box** for steps done as a group, one after another - in the order of the
connectors between them, else as drawn. A box of either kind can be switched on the right ("Run at the same time" or
"Run as a group").

**A strategy belongs to its chat.** Each chat keeps its own strategy, or none: choosing one with **Save and use in
this chat** sets it for that chat only. A new chat started from it - **+**, New chat, or in Fire Code a new tab -
keeps the same strategy with its loops starting afresh; a chat with no strategy gives a new chat with none, and **Stop
using** takes it off. It is saved with the chat
and comes back whenever the chat does - reopened from History, after the window reloads, when a Fire Code chat wakes
from sleep or restarts after a crash - and it is kept even if you chose it before sending anything. **New chat with a
handoff** carries it into the new chat. **Stop using** in the Strategy window takes it off the chat. Every request in
the chat follows it, not only the first: for a new topic the agent proposes a new plan that goes through the strategy
again, and the back-and-forth loops start afresh for it, with their full number of rounds.

**Custom roles work in a strategy** like the built-in ones: a role made in Settings → Agents is consulted by its id
or its name, and the strategy tells the agent the id beside a custom role's name.

**Each specialist keeps its own context, and the main chat stays lean.** A specialist runs in its own process with
its own memory. When a step is consulted, Light Code hands it the latest full answer of every step connected into it -
a box's steps for a connector from a box, and in a back-and-forth the other side's latest - so the main agent does not
paste one specialist's answer into the next one's question. Each specialist ends with a short "Summary for the main
agent", and that summary (with any loop verdict or contract note) is all the main chat receives; the full answer stays
in the strategy record, readable with strategy_history. A new topic starts these hand-overs afresh.

**Connecting a box.** A box is one step of the flow: connect it like a step, from its own dot on the right edge or with
**Connect to...** when it is selected, to a step or to another box - and connect a step or a box into it. A connector
out of a box is followed only once every step inside has answered; a connector into a box gives every step inside what
arrives along it. A back-and-forth joins two steps, never a box, and a box is not connected to a step inside it -
connect the steps inside to each other instead. A contract on a connector out of a box is told to every step inside;
its required items are part of that contract rather than checked, since no single answer holds all of them.

**Each step:** the ✎ on a step opens **Instructions for this specialist** - what is expected of it in this strategy -
sent to it with every question it is asked under this strategy. Type **@** in it to name a workspace file or folder,
as in the message box: its contents are attached each time the specialist is asked, with the same confinement and
deny list as @ in the chat. Leave it empty and the main agent decides what to ask it, from its plan. **Read-only** means
it cannot change anything: it gets no tool that edits or runs commands, and recommends instead.

**A decision step** (only with a decision model - Settings → Agents → Decision model): tick **The decision model picks
the next step** on a step with two or more connectors out of it, and optionally give the question ("Did the review find
a security problem?"). Once that step answers, the decision model chooses which connector to follow - by where it leads
and its label - from the answer, and the main agent is told "go there next". When it is not sure, or there is no
decision model, the main agent chooses as before. With a decision model, **hand-overs are also scored** against their
contract: one that falls short is asked for once more and the main agent is told; and **loop conditions** are judged by
it (see the decision-model topic).

**A contract on a connector** ("What passes along here"): what one step hands to the next, such as "the failing
tests, each with file:line". The first is told its answer must contain it, the second that it will be given it and to
say what is missing - so what was agreed between them is written down.

**Checked contracts.** Under the contract, **Required items** (one per line: "Changed files", "Tests run") are
checked, not hoped for. The sending specialist is told to give each on a line of its own ("Changed files: ...");
after it answers, Light Code checks every item is there and asks the same specialist again for any it left out -
twice at most - before anything moves on. The main agent is told if a hand-over is still incomplete, and the exchange
log marks each contract kept or what was missing. The check reads the text; no model is asked whether it was kept.

**The agent proposes contracts** for connectors you left without one: when it plans, it calls
set_strategy_contracts with a contract and required items, and you approve it (the prompt shows every change). It
changes this chat's copy; save in the Strategy window to keep it in your library. **Where to see it:** click the arrow - the
contract is on the right; with nothing selected, the right-hand panel lists every contract in the strategy, and an
arrow carrying one is labelled "contract". What was actually sent and answered along it is under "What passed
between them" (select the arrow to narrow it to those two).

**Using it.** **Save** only keeps it in your library; **Save and use in this chat** puts it to work here - the
button then reads "Strategy: <name>". The list at the top opens a saved one; **Stop using** takes it off this chat.

**When the agent knows it:** from your next message, in any mode. The strategy goes into the agent's instructions
each time you send something, so a strategy set while a reply is running applies from the next one. If the agent
seems not to know it, check the button says "Strategy: <name>" - Save alone does not use it. A new chat starts with
none (choose it from the list); New chat with handoff keeps it. With a strategy in use, the agent first proposes a
plan with update_plan that carries out every step, then follows it. A question of yours that is not part of the
strategy is answered normally.

**Watching it run.** The step at work glows (moving while it works), its box says "working now" or "answered last",
and the **Now** panel names it with every loop's round and verdict. The Strategy button shows who is working.
**What passed between them** lists every consultation - what was asked, what came back, the round and verdict -
for the whole strategy or for the selected step or connector. **Ask the agent why** puts a question in the chat for
the main agent, which answers from that record (the strategy_history tool), even after the chat was compacted.

**Each specialist is a sub-agent with its own process and its own memory**, in every mode, Auto included - the Rust
helper's fire-fs agent, for a role on an OpenAI, Anthropic or Gemini profile. It remembers earlier questions in the
chat; near its context limit it writes its own key points and starts a fresh session with them by itself. The main
agent sees only its answers, never its working. Its tool calls run through your approvals, and the prompt says which
specialist is asking. A new chat starts every specialist afresh. A role on the Claude CLI keeps the CLI's own session;
where the helper is missing, each question is answered on its own. Strategies are saved in config:strategies and can
be shared through export (the Strategies section).
`,
  },
  {
    id: 'agents',
    title: 'The expert and the agent team',
    keywords: ['expert', 'agent', 'team', 'role', 'reviewer', 'consult', 'claude', 'cost', 'budget', 'ask_claude', 'stop using claude', 'turn off claude', 'without claude', ],
    body: `
**Settings → Agents.** Off by default; nothing is spawned and nothing is spent until you enable it.

**Strategies** - a flow chart of how the specialists are used, each running as its own sub-agent process - have
their own topic: ask about strategies.

A cheaper model does the work and consults a stronger one on hard problems. The specialist can be
**the Claude command line** or **any provider profile you have configured** — on a server there is
no \`claude\` binary, and the gateway answering your chat usually has a stronger model behind it.

**The expert is read-only by construction.** It may read, grep and glob the workspace so it gathers
its own context; it cannot edit or run anything. A second agent mutating the repository would sit
entirely outside the approval gate, which is the thing the gate exists for. It is also much
cheaper.

**To never use Claude**, untick **Use the Claude command line** under Roles: the assistant loses \`ask_claude\`, Claude
holds no role, and nothing of it is started. **Your organisation's web chat can hold a role** too, the expert's
included, once it is set up (see the web chat topic).

**Roles** are prompts you can read and edit, and changing one always asks — softening a reviewer
does not error, it approves things, in the same tone as before.

**Agent team mode plans first.** With no plan it asks for one and proposes it for your approval;
with a plan it works it. Every consultation carries the roster, including the roles that are *not*
set up, so a plan cannot come back naming a specialist who does not exist.

**Cost, where it is metered.** Only the Claude command line reports a price, and it is **measured
on this machine** rather than assumed from published rates — a corporate plan can price a cold
start an order of magnitude away from the documented figure. A button in the tab measures it. What
the mode saves is reported as a **floor**, with the working on the page, and shows a dash when
nothing has been measured: zero would read as "this saved you nothing", which is a claim and the
wrong one.

Where nothing is metered, the budget controls are **absent** rather than shown at zero. A cap over
a number nothing measures looks like protection and is not.
`,
  },
  {
    id: 'sub-agents',
    title: 'Sub-agents the assistant creates for itself',
    keywords: [
      'sub-agents', 'sub agents', 'subagents', 'sub-agent', 'subagent', 'helpers', 'parallel agents', 'agents in parallel',
      'create agents', 'spawn agents', 'delegate', 'split the work', 'run_subagents', 'which model for sub-agents',
      'same model for sub-agents', 'role seats for sub-agents', 'see the sub-agents', 'what are the sub-agents doing',
    ],
    body: `
**Settings → Agents → Sub-agents**, on unless you switch it off. In any chat and any mode the assistant can create helpers, when it judges they help, with
\`run_subagents\` - each with one job, its own context and a model - that work **at the same time** and report back.
Only their reports come into the chat, so the main conversation stays small. A sub-agent cannot see the chat; the
assistant gives it the whole job. The same name later in the chat reaches the same sub-agent, which remembers its work.

**Their models**, your choice:
- **The assistant picks a model for each job** - from the chat's own model, the role seats under Agents, and the
  models of the providers you tick (the profile's model and any model you have set something for on it). It is shown
  each one's context size and whether it reads images.
- **The same model as the chat.**
- **The role seats I chose under Agents** - each sub-agent takes a role's model and its instructions.

**What they may do**: read and search freely; with "They may change files and run commands" on (the default) and when
the assistant allows it, edit files and run commands - **every change and every command is asked of you**, with the
sub-agent named on the prompt, and auto-approve and the always-allow list apply as usual. In Ask mode they only read.
At most 4 at once by default (up to 8), 30 steps each (up to 100). Each runs in its own Rust process where Fire Code's
helper is available. Never in a scheduled run. **User-scope only**, shared under Agents in export.

**Seeing them work.** Once the assistant uses sub-agents, a "Sub-agents" panel over the message box lists each one:
its name and model, the job it was given, what it is doing now (the tool it last called), steps, tokens and time, and -
opened - the whole job and the start of its report. A new chat starts empty.
`,
  },
  {
    id: 'jupyter',
    title: 'Driving it from a Jupyter notebook',
    keywords: ['jupyter', 'notebook', 'kernel', 'ipykernel', 'dataframe', 'session', 'connection'],
    body: `
Python tools can run **inside a live Jupyter kernel**, so they see the session's own state: the
dataframe already loaded, the model already fitted.

From the notebook:

\`\`\`python
import subprocess
from ipykernel import get_connection_file

subprocess.Popen(["light-code", "--jupyter-kernel", get_connection_file()])
\`\`\`

\`LIGHT_CODE_JUPYTER_CONNECTION_FILE\` does the same if you would rather set it when spawning, and
config:python.jupyterConnectionFile sets it in the config file. A session launched with the flag
wins over the config file, because a stored path goes stale the moment that kernel restarts —
Jupyter writes a new connection file each time.

**The notebook has to name its own kernel.** A kernel knows its connection file and nothing outside
it does. From another process the most you can do is list the runtime directory and guess, and with
two kernels running a guess is right most of the time and silently wrong the rest — which here
means running your tool inside somebody else's notebook.

Inside a tool the session is a plain dict:

\`\`\`python
def run(name: str) -> str:
    return f"{name}: {session[name].shape}"
\`\`\`

\`light_code.session\` is the same object for a tool that prefers the import.

Three things to know: \`jupyter_client\` must be importable from the worker's interpreter (it ships
with Jupyter); \`light_code.call_tool\` does not work in this mode and says so rather than hanging;
and a kernel runs one thing at a time, so a tool call waits behind whatever cell you just ran.

Approval is unchanged — a tool was still approved here, with its source shown, before it could be
called at all.
`,
  },
  {
    id: 'context',
    title: 'Context, token cost and long tasks',
    keywords: [
      'context', 'token', 'window', 'truncate', 'compact', 'cost', 'cache', 'steps', 'iterations',
      'limit', 'continue', 'context length exceeded', 'remember the context limit', 'learned limit', 'limit not known', 'wrong limit', 'forget the limit', 'too long', 'token limit', 'compact now',
      'lost what i typed', 'draft', 'missing context', 'forgot', 'forgets', 'auto compact', 'compact automatically', 'auto handoff', 'hand off automatically', 'handoff at limit', 'no step limit', 'unlimited steps', 'disable step limit', 'step limit',
      'retry', 'retries', 'stuck thinking', 'thinking forever', 'hangs', 'connection dropped', 'timeout', '502', '429', 'drag and drop', 'drop a file', 'dropped', 'attach a file',
      'file is too large', 'drag an email', 'add files to context', 'add file to chat', 'copilot',
      'select files', 'current file', 'handoff', 'hand over', 'new chat with handoff', 'new chat with a handoff', 'a handoff', 'start fresh', 'clean handover',
    ],
    body: `
The token bar under the composer shows where the window is going — system prompt, tool
definitions, history, results — plus the cache hit rate. Before a reply the numbers are **estimates**: a real tokeniser would be a large download and
would still be wrong for a gateway that rewrites the prompt. **After each reply the total is the
provider's own count** (OpenAI-compatible gateways and vLLM are asked for it; Anthropic and Gemini
send it), and that count corrects the estimate for the same model from then on - so the bar, and
the point where compaction starts, follow what the model really holds. Code, JSON, paths and logs
take more tokens per character than prose, which is why an estimate alone read 175k while the
gateway already counted over 262k. A refusal for length that states the prompt's size corrects it too.

**The limit in the token bar is learned, for every provider and model.** When a model refuses a chat as too long, its
real limit is remembered - the number it names, or a little under the length it refused - and used from then on in every
chat, codebase and window on this computer: for the token bar, automatic compaction and handoff, specialists, and
OpenCode in Fire Open Code. How the model counts tokens is remembered too, so a new chat's first estimate is close. Open
the token bar to see where the limit comes from: learned, reported by the server, set by you, or the usual size for the
model. "Limit not known yet" means nobody has said and the model has not refused anything. **Forget it** there drops
what was learned, for a server that takes more now. It is also dropped by itself when the server reports another size,
when you change the size in the provider's settings, or when the model takes more than was learned. **It wins over a size
you set**, once the model shows that size to be wrong. All of this is the tick box **Learn each model's limit and
remember it** in the opened token bar (config:learnContextLimits), on by default; untick it to go only by the size you
set, the server's own or the usual one. It is kept in model-limits.json in your own Light Code
folder, holds sizes and no text, and is not part of an export. The web chat keeps its own limit with its setup.

**Results dominate**, not the prompt. So an oversized tool result is capped, the full output is
written to disk, and a handle is returned that the model can re-read with an offset. Nothing is
lost; it is just not all in the window at once.

**Superseded reads are dropped** — if a file was read three times, only the latest matters. Repeated
*commands* are not dropped, because running the tests twice gives two real answers.

**A new chat with a handoff** (the button beside +, a page with an arrow): when a long chat is near the
limit and compacting would blur it, start clean instead. The assistant writes a handoff - the goal, what
is done and decided, the current state, open questions and next steps - and a new chat opens with it as
its first message - and **carries on by itself**: the new chat's first turn starts at once, so there is nothing to send. Your own messages are quoted word for word, and the files read and changed and the
commands run are listed from the actual tool calls, so nothing important rests on the summary alone. A
progress panel shows each step and how much has been written; Cancel stops it, and a failure leaves the
chat as it was. The old chat stays in History. When a reply fails because the conversation is too long
for the model, the error offers this too - it still works then, because the write-up is made from a
shortened transcript.

**History is compacted only when you say so.** **Compact now** under the token bar summarises the
older part (highlighted near the limit); the stored transcript keeps everything, only what is sent to
the model is shortened, and never in the middle of a tool call. Your own messages are kept **word for
word** inside the summary, every time, so what you asked for is never paraphrased away.
Or tick **Hand off automatically** (config:autoHandoff) instead: when the chat reaches the limit the reply stops,
the assistant writes a handoff, and a new chat starts from it and carries on by itself - this chat stays in History,
nothing in it summarised. The two are one or the other; ticking one unticks the other. A chat full on its very first message
is not handed over, since the next would be just as full; one filled by the work done in it is. After five in a row with
nothing from you it stops and waits, unless the step limit is off.
Tick **Compact automatically** beside the button (config:autoCompact) to have it done near the limit,
keeping roughly the last third of the window verbatim - and only for a model whose window Light Code
knows: from the table, from the model's own server (a self-hosted vLLM or SGLang reports its real
limit on /models, and every server states it when it refuses a request as too long - Light Code
remembers that number for later chats), or from the window you set under the profile's capabilities.
For a model none of these covers it waits for the model to refuse instead of guessing. **When the model refuses the conversation as too long**: with
automatic compaction on it is compacted and sent again; with it off the message says to press Compact
now. Scheduled runs always compact by themselves - nobody is there to press the button.

**A reply that hangs or a connection that drops is retried by itself.** A request that sends nothing
at all - no text, no thinking - for 5 minutes is stopped and sent again, and a dropped connection, a
gateway error (5xx), rate limiting (429) or overload (529) is retried after a few seconds, waiting
longer each time, up to 3 times; the chat shows "Retrying in Ns" while it waits. A rejected key, a bad
request or a certificate problem is never retried. Both numbers are in Settings → Approvals →
"Unresponsive or failing model" (config:connection.stallSeconds, 0 = never give up;
config:connection.retries).

**What you type is kept** if you switch away - Settings, History, another view - and come back.

**Drop any file into the chat**, or attach it with the clip: a picture goes to the model as a picture;
a small text file is pasted in; anything else - a big log, a PDF, Word, Excel, an **email dragged out
of Outlook** (up to 20 MB) - is saved to a temporary folder and read for you, and an email's own
attachments are read too. A long one is cut, with the saved path, and the assistant reads the rest
with read_file without asking. Nothing is saved into your project.

**Choosing files for the message, as in Copilot** (VS Code): the page-with-a-plus button beside the
clip lists the workspace - open files first, the current one ticked - and adds what you tick as
\`@\` mentions. Or right-click files in the Explorer, an editor tab or the editor and choose **Add to
Light Code chat**. Typing \`@\` does the same from the keyboard, everywhere.

**The step cap** (config:maxIterations, default 25) counts tool calls since you last said
something. If it trips, nothing is lost: send another message and it carries on with the full
transcript. Typing **while a turn is running** grants a fresh 25 as well — the cap exists to stop a
model looping unattended, and somebody typing is evidence that this is not that.
**No step limit** (Settings → Approvals, config:unlimitedSteps) lets a chat's reply run until the job is done, you
press Stop, or the same thing fails three times in a row - pair it with the Anti Hallucinator (Settings → Project),
which watches each step and steers the agent back when it drifts. Scheduled runs keep the limit.

**Prompt caching is why tool definitions do not change mid-session.** They sit at the front of the
prompt, so swapping them to "save context" would throw away the cached prefix *and all the history
after it* — costing more than sending everything. The dispatcher exists so the catalogue can grow
without the prompt growing with it.
`,
  },
  {
    id: 'feedback',
    title: 'Replying to a message, and reactions',
    keywords: [
      'reply', 'reply to a message', 'quote', 'react', 'reaction', 'thumbs up', 'thumbs down',
      'feedback', 'focus', 'wrong direction', 'thought process', 'thinking', 'steer',
    ],
    body: `
Under each finished reply from the assistant: **↩ Reply**, **👍** (right direction, keep this),
**👎** (wrong, do not pursue this) and **🎯** (focus on this). The same controls appear under a
**Thought process** once you expand it.

**Point at one part.** Select a sentence inside the message first, then press Reply or a reaction:
only the selection is quoted. With nothing selected the whole message is quoted, cut to a sensible
length.

**Reply** puts a "Replying to…" line above the composer (× removes it). Your next message goes with
the quote above it, so the assistant answers about *that* part rather than guessing which.

**Reactions never start a turn by themselves.** They wait: with your next message, or — if the
assistant is working — at its next step, which is the earliest anything you add can reach it. A
line above the composer says how many are waiting. Pressing the same reaction again takes it back
while it is still waiting; once delivered it is part of the conversation and stays.

**What the assistant actually receives is words**, written into your message: a quoted block for a
reply, and a short list for reactions ("👎 Wrong, do not pursue this: '…' (from your thought
process)"). The saved conversation shows exactly that text, so reopening it later reads the same.

**Reacting to a thought process steers the next step; it does not change the thinking already
done.** Most models do not see their earlier reasoning on the next turn at all, so the quote is how
it learns which line of thought you meant. 👎 on an approach while it is still working is the most
useful use of it: the next step reads it before deciding what to do.
`,
  },
  {
    id: 'source-export',
    title: 'Taking the Light Code source with you',
    keywords: [
      'export source', 'source code', 'export the source', 'build it myself', 'no github',
      'offline development', 'zip of the project', 'work on light code', 'continue development',
    ],
    body: `
The **export button beside Help** in the chat header (an arrow out of a box) saves the complete
Light Code source as a zip — every app, CLAUDE.md, the build scripts and the lockfile — for working on
Light Code where GitHub cannot be reached. It is the source of exactly the version you are running,
packed when that version was built, so it needs no network to export.

Extract it **to a short path** (C:\\src\\light-code, not deep inside Downloads): Windows will not
start a program whose full path passes 260 characters, and the build tools sit deep in
node_modules. Then open the folder in VS Code and follow **START_HERE.md**: Node 18 or newer, pnpm,
\`pnpm install --ignore-scripts\` (from the npm registry or your organisation's mirror), then
\`pnpm build\`, \`pnpm test\`, \`pnpm package\`. Start Claude Code in the folder; CLAUDE.md is the
project's context and is read automatically.

The export has no git history — START_HERE.md shows the three commands to begin a repository — and
leaves out the demo animations. The Node host has its own \`--export-code\` for the Node half.
`,
  },
  {
    id: 'files-panel',
    title: 'Artefacts',
    keywords: [
      'files button', 'files panel', 'artefacts', 'artifacts', 'what did it create', 'what files did it make', 'files it changed',
      'files created', 'output files', 'no git', 'non-code', 'files did it', 'did it create', 'files in this folder', 'what changed in the folder', 'show the files', 'list my files',
    ],
    body: `
The **Files** button in the chat header (a folder) opens a list of the files in the folder the agent works
in, newest first - made for folders of reports, workbooks and documents, where there is no git to show
what changed. **This chat** shows what this conversation made or changed: files its tools wrote (with
the tool and the reason it gave) and anything changed since the chat started, by a command, a script or
you. **All files** shows the rest.

Each row says what kind of file it is, its size, when it changed, and a line about what is in it where
that is cheap to tell - a table's columns, a document's first heading, the first line of a script. Click
a row for more: line and row counts, a workbook's sheets, the start of its text, and every write this
chat made to it. **Open** opens it in its usual program (text and code in the editor, in VS Code), **Show
in folder** selects it in Explorer, and **Mention in message** puts \`@path\` in the message box.

Version-control folders, environments (.venv, node_modules) and hidden folders are left out, and a
code base's .gitignore is honoured. Files on the deny list are not read. On a shared server there is no
Open or Show in folder: it would happen on the server's screen.
`,
  },
  {
    id: 'devops-setup',
    title: 'DevOps setup by the assistant',
    keywords: [
      'set up autosys', 'setup autosys', 'configure autosys', 'set up jira', 'configure jira', 'set up jenkins', 'set up confluence',
      'set up bitbucket', 'help me set up', 'help me configure', 'devops setup', 'devops_setup', 'basic header', 'basic auth string',
      'svc:pwd', 'base64 username password', 'gateway sign-in', 'apigee autosys',
    ],
    body: `
Ask the assistant to set one up ("help me set up AutoSys"). It asks for the ordinary settings - the site
address, user name, default project - in a form, then uses **devops_setup**. You approve exactly what will
be saved; **then** a password box asks for the token, password or client secret. What you type goes
straight to secure storage: the assistant is told only whether it was stored, and never sees it.

Technical parts are done for you. For AutoSys behind an API gateway that wants a ready-made sign-in value
(\`Basic\` followed by the base64 of \`user:password\`), choose "gateway with a header value": the value is
built from the user name and the password you type, stored, and the password itself is not kept. The
other AutoSys sign-ins are a plain user name and password, the gateway token alone, or the gateway token
plus the user name and password in a header of their own.

It saves exactly as Settings → DevOps does, then runs Test connection and says who signed in or why not
(Details in the DevOps tab has every request, credentials masked). It always asks first and never runs in
a scheduled job. Asking it to "show how Jira is set up" changes nothing.
`,
  },
  {
    id: 'crash-resume',
    title: 'Resuming after an agent crash (Fire Code)',
    keywords: [
      'agent crashed', 'agent stopped', 'crashed', 'stopped unexpectedly', 'continue after crash', 'resume after crash', 'restart agent',
      'lost my progress', 'carry on after restart', 'resume interrupted', 'automatic restart', 'restart automatically', 'auto restart',
    ],
    body: `
The conversation is saved while a turn runs, not only when it ends. When a chat's agent process stops
unexpectedly, Fire Code shows why and keeps the crash log; press **Restart** and the agent **carries on
by itself** with the task it was in the middle of - you do not need to type "continue". It is told the
process stopped, so it checks whether its last step (a command, a file write) already took effect before
repeating it. Approvals still apply.

**It is restarted for you**, in Fire Code and Fire Open Code: **Restart agents automatically** is on unless you switch it off
in the window's own Settings (the gear beside your codebases). An agent that stops unexpectedly is started again after 3 seconds, on screen or not; if it
stops again, after 15 seconds and then a minute. After three restarts in ten minutes Fire Code stops trying and waits for you. A
chat you stopped, closed or put to sleep is never restarted. In Fire Open Code this also covers OpenCode ending with
an error; the conversation is reopened, but a reply that was cut off has to be asked for again.

It resumes after a crash only. A chat you stopped yourself, or one reopened from History, waits for
you. If a task crashes the agent three times in a row, it stops resuming and says so - look at the crash
log (Fire Code keeps it under crashes/ in the chat's folder) before sending a message to go on.
`,
  },
  {
    id: 'waiting',
    title: 'Waiting for something to finish',
    keywords: [
      'wait', 'waiting', 'wait for', 'until it finishes', 'keep checking', 'poll', 'check again',
      'monitor', 'watch the job', 'when it is done', 'sleep', 'wait until', 'until the job finishes',
      'job finishes', 'tell me when',
    ],
    body: `
The assistant has a **wait** tool. Ask it to follow something — "watch PAY_EOD until it finishes",
"tell me when the build is green", "check again in ten minutes" — and it checks with the ordinary
tool, waits, and checks again, saying each time what it is waiting for.

- **Each wait is up to 15 minutes**; for longer it checks and waits again.
- **It stops waiting the moment you type a message or react**, so it never holds up your reply.
- **Every check is an ordinary tool call**, shown and approved like any other. The wait itself does
  nothing and never asks. To let it check without asking each time, allow that read tool always
  (Settings → Approvals, or "Always allow" on the prompt).
- Each check and each wait counts toward the step limit (config:maxIterations); a very long watch
  may stop and ask you to continue — sending any message carries on.

A scheduled run can wait too, which is how a nightly job can watch something finish and report.
`,
  },
  {
    id: 'diagnostics',
    title: 'Language servers: compile and type errors after every edit',
    keywords: [
      'language server', 'language servers', 'lsp', 'diagnostics', 'type errors', 'compile errors',
      'compiler errors', 'pyright', 'pylsp', 'gopls', 'rust-analyzer', 'clangd', 'jdtls',
      'typescript-language-server', 'get_diagnostics', 'red squiggles', 'errors after edit',
    ],
    body: `
After every edit, the result tells the assistant the **errors and warnings its change produced**, and
\`get_diagnostics\` checks any file — without running a build. So a broken import or a type error is
fixed in the same turn rather than found later.

**In VS Code** this is VS Code's own language support: whatever language extensions you have installed
already answer, nothing extra runs. To add a language, install its VS Code extension.

**In the Node host, PyCharm / IntelliJ and Fire Code** Light Code starts language servers itself —
the ones already installed on the machine, found on PATH, started the first time a file in that
language is checked. Nothing is downloaded. Supported: Python (pyright, basedpyright, pylsp,
jedi-language-server), TypeScript / JavaScript (typescript-language-server), Java (jdtls), C# (csharp-ls,
OmniSharp), Go (gopls), Rust (rust-analyzer), C / C++ (clangd), Kotlin, PHP, Ruby, Swift, Dart, Scala,
Lua, Bash, PowerShell, YAML, JSON, HTML, CSS, Terraform, Elixir, Haskell, Zig and SQL.

**Settings → Tools → Language servers** lists each language with its state — running, available, not
installed (with what to install), off or failed (with why) — and lets you turn one off or name the
command to use (e.g. a server outside PATH). Unticking "Check edits with language servers" turns it off.
In the config file: \`lsp.enabled\` and \`lsp.servers\` (a language set to false is off; otherwise
\`{ "command": ..., "args": [...] }\`). User settings only — a repository cannot choose a program to run.

A server's first check takes a few seconds while it indexes; later ones are under a second. The
typescript-language-server needs a TypeScript 5 install (in the project or globally) — TypeScript 7
ships no tsserver, and the panel shows that as the failure.
`,
  },
  {
    id: 'checkpoints',
    /*
     * Not "undoing a change". A title word is weighted as though it were the subject, and
     * "change" is the commonest word in a help query - "how do I change the colour" landed here
     * rather than on Appearance. A generic verb in a title magnetises every question of that
     * shape, which in a help system is most of them.
     */
    title: 'Checkpoints: rolling back an edit',
    keywords: ['checkpoint', 'undo', 'rollback', 'revert', 'snapshot', 'git', 'mistake'],
    body: `
Before the first edit of a task, Light Code takes a **shadow-git snapshot** of the workspace, and
the Rollback button restores it.

**Your own git repository is never touched** — not the index, not your branches, not your stash,
not your history. It is a separate git directory with your workspace as its work tree.

Rollback also removes files created after the snapshot, because leaving them would produce a state
that never existed. It then tells the model the workspace was reverted and clears what it had
read, so it does not keep editing against content that is no longer there.

**In Auto mode the snapshot is taken before the first command**, not the first edit, because that
is where edits come from there. Without that the Rollback button would be present and cover
nothing, which is worse than not having one.

**If a snapshot cannot be taken, the edit does not happen.** Editing anyway would leave you
believing you can undo something you cannot. If \`git\` is missing entirely, checkpoints are
disabled with a warning rather than the session breaking.

**Where several chats share a codebase** (Fire Code's chat tabs, or a host started with
\`--shared-workspace\`), Rollback restores only the files that chat changed, so another chat's work is
kept; files outside the codebase are not covered either way.

Conversations survive closing the panel, reloading the window and restarting the editor. A resumed
task must **re-read a file before editing it**, deliberately: the file may have changed since the
transcript was written.
`,
  },
  {
    id: 'web-chat',
    title: "Consulting your organisation's web chat (such as Gemini)",
    keywords: [
      'web chat', 'webchat', 'another chat', 'other chats', 'one session', 'share the session', 'shared session', 'gemini', 'ask_web_chat', 'chrome', 'chrome mcp', 'chrome devtools', 'browser', 'internal chat',
      'consult gemini', 'second opinion', 'capture', 'backend address', 'chat window', 'another site', 'on another site', 'test both ways', 'backup way', 'primary way', 'fix it for me', 'cannot be used yet', 'must include', 'which chrome', 'devtoolsactiveport', 'could not connect to chrome', 'remote debugging', 'already running', 'isolated', 'wrong answer', 'answer extraction', 'inside the network', 'outside the organisation',
      'read_web_chat', 'save_web_chat_answer', 'thinking model', 'takes a long time', 'gave up', 'did not respond', 'already responded', 'wait for the web chat', 'web chat as expert', 'save the answer', 'web chat document',
      'attach a file to the web chat', 'web chat does not take files', 'web chat cannot take attachments', 'describe the attachment', 'describe a picture for the web chat', 'attach files', 'send a file', 'upload to the web chat', 'send a document to gemini', 'test a file', 'filesas',
    ],
    body: `
**\`ask_web_chat\` consults the model behind your organisation's internal web chat** - for when a model (Gemini, say) is
offered only as a web chat, not as an API. It goes through **your own Chrome, signed in as you**, using your Chrome
DevTools MCP server. Set it up in Settings → Agents → **Web chat**; it is offered to the assistant only while a Chrome
DevTools MCP server is connected, and never on a shared server.

**One web chat session for every chat on this PC.** Only one chat can hold the Chrome session, so the chat (Fire Code
tab or VS Code window) whose web chat server is connected shares it, and every other chat's \`ask_web_chat\` asks
through it - questions are answered one at a time, so two chats never type into the web chat at once. Each chat still
asks you to approve the exact question. When no chat has the server connected, the tool says so; connect it in one.

**Setting it up (once, for every chat and codebase on this PC):**
1. **Give the web chat a Chrome DevTools MCP server of its own** - a second entry in Settings → MCP under its own name
   (e.g. chrome-webchat), so any Chrome server you already use is left exactly as it is - and choose it in the Web chat
   panel. Add it with \`--autoConnect\`, \`--no-usage-statistics\` and
   \`--no-performance-crux\`. Typed on one line, or the whole command line typed into Command, they are split into
   separate arguments when the server starts (a line with quotes or a backslash is left as typed). When the panel says
   the server **cannot be used yet**, press **Fix it for me**: it adds what is missing to that server's entry (each
   option on its own line, npx pinned to the tested version) and restarts it. The panel shows the entry to paste.
   **Which Chrome** (in the panel, once a server is chosen):
   - **Your own Chrome** (\`--autoConnect\`): the Chrome you have open, already signed in; VS Code and Fire Code can
     both use it. Needs Chrome 144 or newer with remote debugging switched on once at chrome://inspect/#remote-debugging
     - otherwise it fails with "Could not connect to Chrome ... DevToolsActivePort". Your organisation may block it.
   - **A Chrome it starts**: the server opens a Chrome with a profile of its own - sign in to the web chat there once
     and it remembers. Only one app at a time can have it ("The browser is already running ... Use --isolated" means
     another app has it).
   Either installed once (\`npm i -g chrome-devtools-mcp\`), or run with **npx**
   and a pinned version (\`chrome-devtools-mcp@1.13.0\`, not \`@latest\`); the panel shows where npx downloads it from
   (\`npm config get registry\` - it should be your organisation's registry).
2. Type the web chat page's address and press **Capture**. In the tab Light Code selects, start a new chat, choose the
   model, and send the phrase shown (or press **Send it for me**).
3. Light Code shows the request that carried it: **the backend address**, the model, and the start of the answer it read.
   **Use this** approves it - only that backend address is ever used afterwards. **Capture again** to change it.

**Two ways a question is sent, wherever the backend is (its own site or another, such as an \`api.\` address):**
- **Directly (the primary way):** Light Code sends the approved request itself, from inside the chat page, signed in as
  you, to exactly the approved address - with cookies or without, as the page's own request was.
- **Through the chat window (the backup):** when the direct request is refused or fails, the question is typed into the
  chat and sent, as you would, and the answer is read from the page's own reply from the approved backend. A path part
  that is plainly an id (a conversation id) may differ; anything else must match. When no such reply is seen (a chat
  over a WebSocket), the answer is read off the screen once it stops changing, and the result says so. A sign-in
  refusal (401/403) is not retried this way - sign in to the web chat in Chrome.
- **Test both ways** (beside Capture again) asks one short question each way and shows which works here, how long
  each took, the answer, and what the reply was made of (its fields and sizes, never its text) - send that line if the
  answer looks wrong.

**If the answer is wrong** (a run of words like \`chat_idprogresscompletion…\`): the answer was read from the field that
labels each event. Since 0.229.0 such fields are never taken, ids rank below words, and a capture saved earlier is read
afresh - no need to capture again. **"The browser is already running … Use --isolated"**: this copy of the Chrome
DevTools server is starting a Chrome of its own while another copy (VS Code's, another chat's) already has - give it
\`--autoConnect\` on its own line so every copy uses your own Chrome. \`--isolated\` would start a Chrome that is not
signed in to the web chat.

**It cannot go outside the organisation, by rule - each checked before every consultation, and nothing is sent when one fails:**
- Light Code opens no connection itself: the request runs inside the chat page, in your Chrome, to the approved
  backend address on the chat's own site only, with redirects refused; a reply from another site is not used. Your session
  never reaches Light Code - a header that carries a credential is taken from the page each time, never stored.
- The Chrome DevTools MCP server must run on this PC (not a remote server) - installed, or through npx with a pinned
  version - with its reporting to Google off (both flags above), attached to this PC's Chrome only.
- **The assistant never gets the web chat's Chrome server's tools**: it cannot open a page, click or run anything
  through it - \`ask_web_chat\` and its one approved request are the only way in. Its tools are replaced by that one
  tool, so the assistant is given fewer tools, not more. Any other Chrome server you have is untouched - and with it the
  assistant can still browse as before, with your approvals; only the web chat's server is held to these rules.
- Every consultation asks you first, showing the exact text and the backend address. Never in scheduled runs.

What stays outside Light Code's control: where your organisation's web chat itself sends what it is given - the same as
when you type into it. Put in a question only what you would paste into that chat yourself.

**Slow, high-thinking models.** The answer is waited for up to **Wait for an answer up to** (in the Web chat panel; 30
minutes unless changed, up to 4 hours), and shows in the chat as it is written. If the wait runs out, or you press Stop,
the question is **not** sent again: the web chat carries on, and \`read_web_chat\` reads the answer afterwards - tell the
assistant "the web chat has answered, read it". It takes the reply to that question if it arrived, else what the web chat
tab shows. Reloading the web chat tab loses an answer that was still being written directly. In Fire Open Code each wait
is 90 seconds, because OpenCode itself gives up after two minutes; the answer is then read with \`read_web_chat\`.

**Attaching files.** Ask in plain words ("send report.xlsx and this screenshot to the web chat and ask what is wrong"):
\`ask_web_chat\` takes up to 10 files - from the workspace, dropped or pasted into the chat, or anywhere you allow it to
read - 25 MB each, 50 MB together. The approval lists every file with its size.
- **As files (the usual way):** each is put into the chat page in your Chrome as you would - its file picker, its attach
  button, a drop or a paste, whichever the page takes - and the question is sent once the upload has finished. If the page
  takes no files, or turns one down, it is **put into words on this computer** and sent in the question instead: a document's text (Word,
  Excel, PDF, mail, code, up to 60,000 characters each), or for a picture a full description by your **vision model** (Settings →
  Agents → Vision model; without one, by your own chat model if it sees images). The answer says so. A zip, a scanned PDF or a
  picture with no model to describe it cannot be put into words: that file is named as missing, and with nothing left to send, nothing is sent.
- **As text:** ask for the file's text to be written into the question. Works with a web chat that takes no files, for
  text, code, Word, Excel, PDF and Outlook messages.
- **Where the files go:** to the chat page's own site or the approved backend's site. If the page uploads them to another
  site, Light Code stops the upload before it leaves and names the site under **Files** in the Web chat panel; press
  **Allow** there only if it belongs to your organisation. (An upload a page makes through a background worker or a hidden
  form cannot be seen, so it is not stopped.)
- **Test a file** (beside Test both ways) attaches a small file and checks the model could read it.
- A role held by the web chat sees only the question: for files, ask for the web chat itself.

**Always visible.** The question and the answer stay open in the chat - during and after - rather than folded in a tool
line. That includes a specialist answered by the web chat.

**A new chat here is a new conversation there.** The first question from a new chat (**+**, a handoff, or another chat from
History) starts a new conversation in the web chat, where it allows one. If its conversation becomes full, a new one is
started by itself and your question asked there, after what this chat already asked and was told; the answer says so, and the
approval mentions it beforehand. When the web chat is this chat's own model and reaches its limit, **Hand off automatically**
under the message box decides: ticked, a handoff is written and the work carries on in a new chat here and there; unticked, it
stops and says what to do.

**Documents and files from the web chat.** Ask for them in plain words ("have the web chat write the report and save it as
docs/report.md"). \`save_web_chat_answer\` writes the whole answer, or one of its code blocks, to a file **exactly as
written** - the assistant does not copy it out, so nothing is shortened or changed - and you approve the diff as for any
edit. For Excel, Confluence and the like the assistant takes the content and builds it with its own tools.

**As the expert (or any role).** Settings → Agents → Roles: choose **Web chat** for the role, once the web chat is set up.
It sees only the question, never the workspace, and each question is approved with its exact text (or "Always allow").
To stop Claude being used, untick **Use the Claude command line** there: no \`ask_claude\`, no role, nothing started.

**Using it:** ask in plain words ("ask the web chat / Gemini what it thinks of this design"), or let the assistant decide
when a second opinion is worth an approval. Gemini sees only the question and the files sent with it - the assistant puts the code and context in it.
If the chat tab is signed out, it says so; if the chat changed how it replies, it says to capture again.

**To have it do the work itself**, not just answer questions, see the web chat as a coding assistant.
`,
  },
  {
    id: 'web-chat-assistant',
    title: "Your organisation's web chat as the coding assistant",
    keywords: [
      'web chat as coding assistant', 'web chat as a coding assistant', 'as a coding assistant', 'coding assistant', 'web chat as model', 'drive the chat', 'drives this chat', 'web chat as provider', 'gemini as coding assistant',
      'web chat is full', 'web chat reaches its context limit', 'web chat context limit', 'web chat conversation too long', 'web chat limit reached', 'new session in the web chat',
      'attach a picture for the web chat to work on', 'view_files', 'use the web chat as the model', 'make the web chat drive the chat', 'instead of being a consultant', 'different model in the web chat', 'another web chat model', 'change the web chat model', 'web chat models', 'web chat does not list its models', 'web chat models not listed', 'web chat does not list', 'web chat model', 'list its models', 'models of the web chat', 'cannot change the web chat model', 'find models', 'follow the web chat page', 'model selected in the web chat', 'selected on the web chat page', 'respect the model selected', 'change the model in the web chat', 'model in the web chat', 'fix the web chat', 'study_web_chat', 'setup_web_chat', 'web chat token limit', 'limit of the web chat', 'token limit of the web chat', 'web chat 100k', 'increase the web chat limit', 'raise the web chat limit', 'web chat hands off too early', 'use the web chat in several chats', 'web chat only one chat at a time', 'release the web chat', 'instead of consultant', 'consultant', 'test as a coding assistant', 'web chat harness', 'web chat provider',
    ],
    body: `
**The model behind your organisation's web chat can be the assistant itself**: it reads files, makes changes and runs
commands with Light Code's own tools, with the same approvals, diffs and Rollback as any other model.

1. Set the web chat up in Settings → Agents → **Web chat** (steps 1 and 2 there; see the web chat topic).
2. Press **Test as a coding assistant**. It asks a few made-up questions and says whether the web chat **starts clean
   each time**, **uses tools**, and **takes long messages**. Where every question lands in one conversation it finds a way to
   start a new one each time, if the web chat allows it; where long messages are cut, it finds the length that works and
   Light Code keeps to it.
3. Press **Use it as this chat's model**. It becomes a provider, chosen for this chat only. Choose another provider under
   the message box to stop; from then on it is in that list, for any chat.

**Different models.** Press **Find models** in the Web chat panel. It reads the list the web chat page loads for itself, or opens
the page's own model picker, and sends the web chat nothing. Then choose one under **Model** there for every chat, or under the
message box, beside the provider, for one chat. Where the web chat's request names its model, that name is changed; where it does
not, the model is chosen in the page's picker before each question, which is then typed into the chat window (slower). If one is
missing, press **Capture again** with it selected in the web chat, or type names under **Other models to choose from**. Run
**Test as a coding assistant** after changing it: some follow it better than others.

**Following the model selected on the web chat page.** With **Model** set to **Follow the web chat page**, which it is until you choose a
model there, whichever model you select on the web chat page is used, looked at before each question. Change it on the page in the web chat's
Chrome and the next question goes to it; nothing is sent for this. It holds for every chat and window, except a chat that has picked a web
chat model of its own under the message box. The panel shows the one last seen. When the page's words cannot be matched to a model, it says so
and keeps the last one: send any message on the page once, or press **Find models**. To stop, choose a model under **Model**.

**If its models are not listed, the model does not change, or answers are read wrongly,** press **Fix with the assistant…** there, say
what is wrong and name any documentation, and send the message it puts in the chat. The assistant looks at the web chat page
(\`study_web_chat\`, which sends nothing), corrects the setup (\`setup_web_chat\`, which you approve each time), checks it with one
short question and undoes a change that does not work. It needs a chat whose window has the web chat's Chrome connected, and cannot change
the page or the backend's site.

**Its context limit.** Type it under **Context limit (tokens)** in the Web chat panel, such as 400k, for every model of it. Empty, it is worked
out: from the web chat's own list of models, the usual size of a model Light Code knows (200,000 at most), or what it refused before. When none of
these is known there is no limit: the token bar says so, and the chat carries on until the web chat itself says it is full. A number you
type is lowered only if the web chat turns less than that away.

**Several chats at once.** Any number of chats and windows on this PC can use the web chat, driving or consulting; up to four
questions are answered at a time and the rest wait their turn. Extra tabs of the web chat open in its Chrome for this; leave them, they
are used again. If one program holds the web chat's Chrome, the others go through it by themselves, so there is nothing to
release; a window still on an older version may have to be reloaded.

**What is thinking and what is a reply.** Headings a model writes about its own work at the start of a reply ("Assessing
requirements", "Validating logic"), its thinking,
what it says before a tool call, and progress notes such as
"Searching…" go into the folded thought process above the step. Replies hold only its answer.

**What is sent, and that it is not asked each time.** A web chat remembers nothing reliably and has no tools, so every step
sends everything again as one message: the instructions, the tools, your messages, the files read and what the commands
printed. Choosing it is your approval of that; \`ask_web_chat\` still asks each time when another model consults it. It goes
through your Chrome, signed in as you, to the approved backend address only, and may appear in your web chat history. Check
that your organisation allows its web chat to be used this way - automated use may be limited or not permitted.

**What to expect.** Slower than a model reached directly: a whole new message for every step. The
model is the one the web chat was captured with, or the one chosen in the Web chat panel or under the message box. Suggestions while typing never use
it. The Auditor and Anti Hallucinator cannot use it as their model; Fire Open Code's OpenCode can.

**When the web chat is full.** It has a length limit too. Tick **Hand off automatically** (config:autoHandoff) under the message box:
when the chat gets close to a known limit, or the web chat refuses it as too long, the assistant writes a handoff, a new chat starts
here and a new conversation in the web chat, and the work carries on by itself with its files. Unticked, the reply stops and says what to do: press
**New chat with a handoff** or **Compact now**. A length it refused is remembered for that model, so the next chat hands off
before being refused; run **Test as a coding assistant** again to measure it afresh. After five handoffs in a row with nothing from you, it
stops and waits (unless the step limit is off).

**Attachments.** Paste, drop or attach anything as usual - pictures, PDFs, Word and Excel files, emails, zips. Each goes into the web
chat with your message, as it is, and stays with it while the assistant works on that message. For a file already on your
computer just name it: the assistant asks for it with \`view_files\`, which you approve. Up to 10 files and 50 MB at a time; a file dropped
into the message box may be 20 MB. What a file can be is up to the web chat: if it takes no files of that kind, the reply starts with
**Not attached** and the reason, and the file goes **in words** instead: a document's text, or your vision model's description of a
picture (it can ask more about the picture with look_at_image). Only a file that cannot be put into words is left out, and the web chat is told so. If it uploads to a site that is not allowed yet, allow it
under **Files** in the Web chat panel. Steps with files are slower, since they go through the chat window; press **Test a file** in
that panel to check it works.

**If it goes wrong:** "stopped part way through a tool call" means the answer was cut; nothing was run - send "continue", and
ask for long files in smaller parts. If it describes a step and does nothing, tell it to use the tool. If it is still thinking when
the wait ends, raise **Wait for an answer up to**. Only one app at a time can hold a Chrome that the server starts; other chats
use it through the one that does.
`,
  },
  {
    id: 'reranker',
    title: 'Reranker (BGE) relevance scoring',
    keywords: [
      'reranker', 'rerank', 'reranking', 'bge', 'bge reranker', 'bge-reranker', 'cross encoder', 'cross-encoder', 'relevance',
      'relevance score', 'better search', 'search quality', 'wrong skill found', 'wrong tool found', 'test reranker', 'tei',
      'infinity', '/rerank', '/v1/rerank', '/v1/score', 'reranker 404', 'rerank 404', 'base url itself', 'no suffix', 'set aside', 'the reranker', 'reranker work', 'reranker for', 'with the reranker',
      'setup_reranker', 'test_reranker_format', 'reranker payload', 'reranker format', 'set up the reranker', 'reranker 422', 'reranker picks',
    ],
    body: `
**A reranker reads each thing a search found together with the question, and puts the most relevant first** - BAAI's
bge-reranker-v2-m3 is one. Set it up under Settings → Providers as an **OpenAI-compatible** profile (its server's
address as the base URL, with or without /v1, and its model name), then choose it in Settings → Search → **Reranker**
(config:reranker.profileId) - the same panel is also under Settings → Agents, beside the decision model. Until one is
chosen, searches work exactly as before.

**Where it is used** (each can be switched off):
- **Finding tools and skills** (\`search_docs\`, config:reranker.docs): the vector index's nearest
  config:reranker.candidates (30) are reordered and the best kept. **With no vector index at all**, it ranks every
  tool and skill on its name, description and parameter names - far better than the word match used otherwise.
- **Team skills** (\`search_team_skills\`, config:reranker.teamSkills) and **codebase search** (\`search_codebase\`,
  config:reranker.codebase): more candidates are fetched, reordered, and the best returned, each with "relevance 0.93".
- **With a decision model too** (config:reranker.picks): the per-chat skill and tool picks first narrow every skill and
  tool to the ten the reranker puts first, and the decision model chooses among those - sure of a choice between ten,
  where among a hundred and thirty it rarely was. Nothing else the decision model does involves the reranker.
- **Without a decision model** (config:reranker.picks too): the chat's **Picks** (beside the mode picker) works with the
  reranker alone. Before each reply it scores every skill and tool against the request, and the best two of each that
  score at least config:reranker.pickScore (0.5) are added to your message as advice, labelled [Reranker].

Results scoring under config:reranker.minScore (0.05) are set aside, and the result says how many.

**Finding the server:** automatic tries \`/v1/rerank\` and \`/rerank\` (vLLM, Infinity, Jina and Cohere style:
documents in, relevance scores out), TEI's \`/rerank\` (texts in), then vLLM's \`/v1/score\` and \`/score\`, from the
server's root (a base URL ending in /v1 is fine), then the same paths on the base URL as typed, then **the base URL
itself**, and remembers which answered. **Address** chooses instead: **The base URL itself** (config:reranker.exactUrl)
adds nothing at all - for a gateway that gives the reranker its own full address, which every added path answers with
404; put that whole address as the profile's base URL. **A path** (config:reranker.endpoint) is added to the base URL
as typed. **Test reranker** ranks four sample texts against one question and shows the order, the scores, the time and
where it answered - or, when nothing answered, every full address it tried and what each said (the server's own
words included).

**A server with a payload of its own.** Give the assistant its documentation (a file, or a Confluence page) and ask it
to set the reranker up. It tries request formats with \`test_reranker_format\` - nothing saved, the server's reply
shown each time - and saves the one that works with \`setup_reranker\`, which asks you first, shows the format before
and after, and runs the test again before saving (config:reranker.format). A format is a path on the profile's base URL,
a JSON body with {{query}}, {{documents}}, {{count}} and {{model}}, and where the scores are in the answer. The panel says
when one is in use; **Forget it** goes back to trying the usual APIs.

**Passing it to the team:** Settings → Providers → Share settings → Export → tick **Reranker** alone to pass just this setup to a colleague: its address or request format, the searches it sharpens, its scores, the model
name, and the provider it uses (address, never its key). Importing it, they either **add the provider it carries** or
**pick one of their own** - the model name stays exactly as exported whichever they choose, because the scores and format were worked out against that model.
An OpenAI-compatible provider is required for it, so only those are offered. Each person enters the API key once.

**It never stops a search:** slow (5 seconds; 2 for the picks), refused or misshapen, and the search keeps its own
order and says "The reranker did not answer (...)". It is sent the question and the texts searched - skill and tool
descriptions, code chunks - only at the profile's own address; the setting is yours alone, never a repository's.
`,
  },
  {
    id: 'speech-model',
    title: 'Speaking your message: speech to text',
    keywords: [
      'speech', 'speech to text', 'dictation', 'dictate', 'voice', 'voice input', 'microphone', 'mic', 'speak',
      'transcribe', 'transcription', 'whisper', 'gemma e4b', 'audio model', 'test speech model', 'tidy',
      'speak my prompt', 'instead of typing', 'talk to it', 'say my prompt',
    ],
    body: `
**Speak your message instead of typing it.** Set up a model that understands speech under Settings → Providers
(OpenAI-compatible) - Whisper, Gemma 4 E2B or E4B, or a Qwen Omni or Audio model; text-only models such as Gemma 4 31B
cannot hear - and choose it in Settings → Agents → **Speech model** (config:speechModel.profileId). A **microphone
button** then appears beside the attach button whenever a microphone is connected: click, speak, click again (Esc
cancels; five minutes at most). The words are put in the message box for you to check and send - never sent on their own.

- **Tidy** (config:speechModel.tidy): the chat model rewrites what you said as a clear request first - filler, repeats and
  corrections cleaned up.
- **How it is asked** (config:speechModel.endpoint): automatic tries \`/audio/transcriptions\` (Whisper's shape), then chat
  completions with the audio attached (how vLLM serves Gemma E4B and Qwen Omni), and remembers which worked.
- **Language** (config:speechModel.language): an optional hint such as \`en\`.
- **Test speech model** sends a second of silence and says whether the model accepts audio.

**Where it works**: Fire Code and the browser version. VS Code does not let extension panels use the microphone - there,
Windows voice typing (**Win+H**) types into the message box instead. The recording goes only to the speech model you
chose and is kept nowhere; the setting is yours alone, never a repository's.

Settings → Providers → Share settings → Export → tick **Speech model** alone to pass just this setup to a colleague: how it is asked, the language and tidying, the model
name, and the provider it uses (address, never its key). Importing it, they either **add the provider it carries** or
**pick one of their own** - the model name stays exactly as exported whichever they choose, because how it is asked depends on the model.
`,
  },
  {
    id: 'vision-model',
    title: 'A vision model that reads images for a chat model that cannot',
    keywords: [
      'vision model', 'vision', 'images', 'image', 'screenshot', 'picture', 'cannot see images', 'does not accept images',
      'text-only model', 'look_at_image', 'look at image', 'read the image', 'understand images', 'glm', 'qwen vl',
      'attach image', 'attach a screenshot', 'test vision model', 'image check', 'specialist image', 'tester image',
    ],
    body: `
**When the chat model cannot see images, another model can read them for it.** Set the image-reading model up under
Settings → Providers like any other, then choose it in Settings → Agents → **Vision model** (config:visionModel.profileId,
and a model from its provider with config:visionModel.model). Until one is chosen nothing changes.

With one chosen and a chat model that does not accept images:
- **Attaching images is offered** in the message box. An attached image is saved to this session's temporary drops
  folder (never the workspace) and the chat model is told where it is.
- **The chat model asks about it with \`look_at_image\`** (a path and a question) - as many questions as it needs, such as
  "transcribe the error in the red box exactly". It only ever gets the vision model's words, never the picture.
- **Pictures a tool fetches** (a Confluence page's images, an Excel chart picture) are saved the same way instead of
  being dropped.
- **The Anti Hallucinator checks readings** (config:visionModel.observerCheck, on by default, with the Anti Hallucinator
  on in Settings → Project): when a reading holds text, numbers or codes the agent may act on, the picture is looked at
  again with a question of its own - by the Anti Hallucinator's model when it can see images, else the vision model - at
  most config:visionModel.checksPerTurn times a turn (3). A wrong detail reaches the agent as a note at its next step.
- The Auditor records every image saved, every question and answer, and every check ("behind the scenes").

**Specialists** (Agent team, strategies, \`ask_agent\`) are never shown a picture, so with a vision model set every one
of them can use \`look_at_image\` - even a role that otherwise has no tools, when the question names an image - and the
main assistant is told to put the image's saved path in its question. When the chat model does see images, attached
images are saved too (only while specialists exist), so there is a path to hand on.

**Test vision model** shows it a plain coloured square and asks the colour; "it saw the picture" means images reach it.
Settings → Providers → Share settings → Export → tick **Vision model** alone to pass just this setup to a colleague: the checks it runs and how often, the model
name, and the provider it uses (address, never its key). Importing it, they either **add the provider it carries** or
**pick one of their own** - the model name stays exactly as exported whichever they choose, because a different model may not read images at all.

When the chat model reads images itself, it is shown them directly and the vision model is not used. The setting is
yours alone, never a repository's: it is sent every image you attach.
`,
  },
  {
    id: 'decision-model',
    title: 'A decision model (D3) for Agent team and strategies',
    keywords: [
      'decision model', 'd3', 'semantic router', 'vllm semantic router', 'routing', 'route', 'router', 'which specialist',
      'pick the specialist', 'probabilities', 'calibrated', 'logprobs', 'decision', 'decisions by', 'loop condition',
      'first pass', 'anti hallucinator first pass', 'decision step', 'hand-over score', 'triage', 'alert triage', 'role suggestion',
      'right skill', 'right tool', 'choose the skill', 'choose the tool', 'which skill', 'which tool',
      'judge the loop', 'sent to', 'answer it yourself', 'test decision model', 'systemone', 'decision endpoint', 'noul',
      'decision model 422', 'http 422', 'setup_decision_model', 'test_decision_model_format', 'decision payload', 'decision format',
      'set up the decision model', 'vllm-sr', 'vllm-sr-d3', 'd3 payload',
    ],
    body: `
**In alert monitoring** (Fire Code) it confirms every change the monitoring agent proposes, judges which alike alerts
are the same problem, and triages notifications - optional; the alert-feeds topic says what works without it.

**A decision model answers narrow questions with probabilities** - D3 from vLLM Semantic Router is one. Set it up
under Settings → Providers as an **OpenAI-compatible** profile, then choose it in Settings → Agents →
**Decision model** (config:decisionModel.profileId). Until one is chosen, nothing else about it appears and Agent team
and strategies work exactly as before.

With one chosen:
- **Agent team mode sends each message to the specialist it picks** (config:decisionModel.routing, on by default), when
  it is at least config:decisionModel.routeThreshold sure (default 0.75). The main assistant is then told to consult
  that specialist with \`ask_agent\` - the same as typing \`#role\` yourself - so approvals, read-only roles and the
  specialist's own context are unchanged. A note above the message box says "Sent to Tester · 0.91"; **Answer it
  yourself** takes it back while the reply runs. Not done when you address someone with \`#\`, while a strategy is in
  use (the strategy says who acts), or for scheduled runs. The header says "decisions by <profile>".
- **Strategy loops are judged by it** (config:decisionModel.judgeLoops, on by default): for a back-and-forth connector
  with an "until" condition, it is asked whether the condition is met, from the work handed in and the judge's review.
  At config:decisionModel.loopThreshold or above (default 0.8) it is met; at its mirror or below (0.2) it is not; in
  between the judging specialist's own CONDITION line decides, as before.

**How it is asked.** D3 does not generate text and does not serve chat completions: it answers on its own decision
API, \`POST /v1/systemone\` from the server's root (vLLM, the hosted API and the Semantic Router engine), with a probability for every option of a
**choice**, a **noul** (yes/no) or a **score** (named levels) question. Light Code asks it that way: the input goes as
\`state\`, the options with their descriptions as the question's \`criteria\`, pictures as data URLs, and the answer's
answers (\`answers.q.probabilities\`, \`answers.q.noul\`; a score's levels by number) are read per option. **Endpoint**
(config:decisionModel.endpoint) is the path on the profile's base URL: blank asks \`/systemone\` on a base URL ending in
/v1, else \`/v1/systemone\` then \`/systemone\`, and if none is there (404), chat completions from then on; a path you
type - such as \`/d3/v1/systemone\` where an office gateway puts D3 behind its OpenAI-compatible address - is used as
it is, with no fallback; \`chat\` is for a decision model that only answers chat completions (its probabilities are then
read from JSON in the answer or from token log-probabilities). An answer with no probabilities is not used - a bare
"B" says which, not how sure - and the note says why.

**Test decision model** asks a yes/no, a choice and a score sample and shows which API answered, what was read from it,
and the raw answer. Press it first: a wrong endpoint shows here as HTTP 404 with the path that was asked, and a refusal
(HTTP 400 or 422) with the server's own words.

**A deployment with a payload of its own** (an HTTP 422, or no probabilities): give the assistant its documentation (a
file, or a Confluence page) and ask it to set the decision model up. It tries request formats with
\`test_decision_model_format\` - nothing saved, the server's reply shown each time - and saves the one every sample
question answers with \`setup_decision_model\`, which asks you first, shows the format before and after, and runs the
test again before saving (config:decisionModel.format). A format is a path on the profile's base URL, a JSON body with
placeholders ({{model}}, {{state}}, {{question}}, {{type}}, {{criteria}}, {{options}}, {{option_keys}}, {{levels}},
{{images}}...), optional separate bodies for yes/no and score questions, and where the probabilities are in the answer.
The shape is the assistant's to write from the documentation, item shapes included: \`{"$each": "choices", "as":
{"value": "{{key}}", "description": "{{description}}"}}\` makes a list with one item per choice, and \`$object\` an
object keyed per item; \`choices\` (the options, yes and no, or the score levels) and \`score_levels\` (label,
description) are the lists to shape. An answer that is a list of objects is read by the field naming each option.
It can also choose the profile and model. The panel says when one is in use; **Forget it** goes back to automatic.
Settings → Providers → Share settings → Export → tick **Decision model** alone to pass just this setup to a colleague: the request format the assistant worked out here (path, body, where the probabilities are), the endpoint, thresholds and what it decides, the model
name, and the provider it uses (address, never its key). Importing it, they either **add the provider it carries** or
**pick one of their own** - the model name stays exactly as exported whichever they choose, because the format was worked out against that model.
So a colleague does not have to work the format out again: importing is enough, then **Test decision model**.

Also, each with its own switch in the same panel (all on once a decision model is chosen):
- **The skill and the tool for each request**, in any mode - chosen **per chat** with **Picks** beside the mode picker
  (it appears once a decision model is set up, or a reranker alone - see the reranker topic): **off**, **skills** only, **tools** only, or **skills & tools**. Skills
  only is often enough - a good skill names the tools to use - and is the quicker, with one question instead of two.
  The chat keeps the choice, and a chat started from it keeps it too: "+", a handoff, a new Fire Code tab. Before each
  reply it is asked which skill and/or which tool the request needs, from the request and the two messages before it;
  what stands out (config:decisionModel.suggestThreshold, default 0.25, at most three of each; "nothing in particular"
  is always an option) is added to your message for the assistant as advice - the skill's file to read first, and for a
  hidden tool how to reach it. The tools on offer and the prompt's fixed part never change, and every tool is still
  approved as always. **Speed:** once per message (not per step); with both, the two questions go at once, and D3
  generates no text, so it is usually a fraction of a second before the reply starts; it never waits more than 4
  seconds, and a late answer is simply not used. A chat with Picks off asks nothing. Not for scheduled runs.
  **With a reranker too** (Settings → Search → Reranker, config:reranker.picks): the reranker first narrows every skill
  and tool to the ten most relevant to the request, and the decision model chooses among those - a choice between ten it
  can be sure about, where among a hundred and thirty the probability spread too thin to pass the threshold. The
  reranker gets 2 seconds; if it does not answer, the decision model chooses among all of them as before. See the
  reranker topic.
- **Anti Hallucinator first pass** (config:decisionModel.firstPass): a step it is sure is grounded and on course
  (config:decisionModel.firstPassThreshold, default 0.85) is reviewed with the next one instead of on its own.
- **Decision steps** in the Strategy window: a step whose next step it picks (see the strategies topic).
- **Hand-over scores** (config:decisionModel.scoreHandOvers): a strategy hand-over that falls short of its connector's
  contract is asked for once more.
- **Role suggestions** (config:decisionModel.suggestRoles): in Agent team, when the main assistant consults one
  specialist and another fits the question better, the answer says so - advice only.
- **New topics** (config:decisionModel.newTopics): when a plan is rewritten, whether it is new work - then a strategy's
  loops start again; the built-in rule still applies as well.
- **Monitoring triage** in Fire Code (config:decisionModel.triageAlerts): an alert is announced louder when it needs you
  now, quieter when it can wait - never quieter for red.

It advises and never authorises: it cannot approve anything, grant a tool, or change a strategy. Every decision,
with its probabilities, is in the Auditor's record when the Auditor is on. A decision model that does not answer (10
seconds) is skipped for that message, with a one-line note.
`,
  },
  {
    id: 'memory',
    title: 'The agent\'s memory: what it learns, and when it is reminded',
    keywords: [
      'memory', 'remember', 'remembered', 'remembered guidance', 'forget', 'keeps forgetting', 'i told you', 'told you before',
      'correction', 'corrections', 'every chat', 'next chat', 'from now on', 'always do', 'never do', 'memory db',
      'learn', 'learning', 'learnings', 'learned', 'recall', 'local qdrant memory', 'undo learned', 'reminded', 'reminder',
      'remind the agent', 'agent forgets', 'everywhere memory', 'learn from my corrections', 'agent learn', 'what it learned', 'learnings stored', 'learnings in qdrant', 'learnings stored in local qdrant',
    ],
    body: `
**The agent keeps a memory of your corrections, preferences and key information** ("no, we use pnpm", "I am in the
payments team"), so they apply in every later chat. Settings → Project → **Memory** lists all of it.

- **The agent learns by itself**, with its \`learn\` tool, the moment you tell it something worth keeping. Nothing is
  asked first: each learning shows in the chat as a **Learned** line with **Undo**. It may correct its own earlier
  learnings; one you wrote is never changed by it.
- **Two scopes**: *this codebase* (its build, conventions, layout) and *everywhere* (about you and your organisation,
  for every codebase, chat and product on this computer). The agent chooses; a chat with no folder keeps everything for
  everywhere. You can add your own to either.
- **The Anti Hallucinator adds to it too** while it is on, and redirects the agent when it is about to go against an
  entry; the panel counts how often each one did.
- **Reminded at the right time**, not just once: the entries are given with the instructions, then the ones that bear on
  **your message** are given with it, and after **each step** (a command, an edit, a failure) the ones that bear on that
  step are put in front of its result - so "use pnpm" reaches the agent just as it runs \`npm install\`. **Searches** get
  the ones matching the query. Each is given at most once per message, and only on a fair match.
- **\`recall\`** lets the agent search all of it when it wants to.

**Search by meaning:** once an embedding model is set (Settings → Search), the memory is also embedded and searched by
meaning - in OpenSearch when you have a connection, else in **Fire Code's local Qdrant**, which is started for it
(config:learnings.storeId picks another connection). Before then, and whenever the store does not answer, it is
searched by words, and nothing is lost: the files are the record and the index is rebuilt from them. Switch the
embedding off in the Memory panel (config:learnings.search).

**Using it at all** can be switched off there too (config:observers.antiHallucination.memory); nothing is then added or
given to the agent.

**As it grows:** every entry is given while they fit (about 6,000 characters, 40 entries). Past that, each request gets
the entries that bear on it - by the reranker when one is set up, otherwise shared words - and the step reminders still
reach the rest. Up to 500 are kept in each scope; an entry you added is never removed to make room.

Kept on this computer, outside the repository: this codebase's memory per codebase, shared by its chats; the everywhere
memory one per Windows user. Neither is part of an export.
`,
  },
  {
    id: 'typing-suggestions',
    title: 'Suggestions while typing in the chat box',
    keywords: [
      'autocomplete', 'auto complete', 'completion', 'type completion', 'type ahead', 'typeahead', 'suggestion',
      'suggestions', 'grey text', 'gray text', 'ghost text', 'tab to accept', 'accept suggestion', 'ctrl space',
      'complete my message', 'predict', 'inline suggestion', 'suggest as i type', 'grey suggestion',
    ],
    body: `
**The chat's model can suggest the rest of what you are typing**, in grey after the cursor. Off unless you turn
it on: Settings → Project → **Suggestions while typing** (config:composerCompletion).

- **Tab** takes the next word, so you can take part of a suggestion and go on typing.
- **Ctrl+Space**, or **Right arrow** with the cursor at the end, takes all of it.
- **Esc** hides it. Typing something else drops it; typing what it offers keeps the rest in view.

A suggestion is asked for when you pause (half a second) with at least six characters typed and the cursor at the
end. It uses the model selected for the chat, with your text and the last few messages of the conversation (no tool
output), and is cut to one line. Each pause is one request to that model's gateway - that is why it is a switch. A
slow or failing request shows nothing; it never puts an error in the chat. While the \`@\` or \`#\` picker is open,
Tab and the arrows belong to the picker.

**With a thinking model** (Qwen3, Gemini 2.5 and later) the request asks it not to think (\`enable_thinking: false\`
for Qwen, \`thinkingBudget: 0\` for Gemini) - it used to spend the whole time limit thinking, so nothing appeared. A
suggestion has 12 seconds.

**No suggestion appears?** The panel says why under **Last suggestion** - most often that the model did not start
answering within 12 seconds. A large model is usually too slow for this: choose the provider under **Model for
suggestions** (config:composerCompletionProfileId) and a small, fast model from it under **Its model**
(config:composerCompletionModel) - a Flash or mini model - and the chat keeps its own model. A 404 means the model
name is not available to that provider or key: pick one from the list. Why a suggestion did not come is also written
to the log.
`,
  },
  {
    id: 'appearance',
    title: 'Appearance: theme, accent and the guide',
    keywords: [
      'colour', 'color', 'theme', 'dark', 'light', 'accent', 'font', 'look', 'ui', 'walkthrough',
      'guide', 'tour', 'help',
      // Phrases, which score above their words: "dark mode" would otherwise go to Modes, where
      // "mode" is a keyword and the subject is something else entirely.
      'dark mode', 'light mode', 'change the colour', 'change the color', 'pycharm dark', 'intellij dark',
      'copy', 'paste', 'word', 'onenote', 'copy table', 'paste into word', 'formatting',
      'font size', 'text size', 'bigger text', 'larger text', 'smaller text', 'font family', 'custom font', 'code font',
      'change the font', 'increase font', 'zoom',
      'time stamp', 'timestamp', 'message time', 'when was it sent', 'date and time',
    ],
    body: `
**Text size and fonts** - Settings → Appearance → **Text**. **A− / A+** or a number sets the text size
(config:ui.fontSize, 9 to 24 px; 13 is the default) and everything in the panel scales with it. **Chat font**
(config:ui.fontFamily) and **Code font** (config:ui.codeFontFamily) list the fonts installed on this machine - type to
filter, or type any font's name; **Default** goes back to the editor's own. In **Fire Code** these are Fire Code's:
set in any chat, every chat follows, and the codebase's own settings file is not changed.

**Copying a reply keeps its formatting.** Select part of a reply and press Ctrl+C, or press a reply's
**Copy** button for the whole of it: tables (with borders and a header row), headings, lists, quotes
and code paste into Word, OneNote, a wiki or an email as they look in the chat - in dark text on a
white page, whatever theme the editor uses. The plain-text version is the reply's Markdown, for wikis
and Markdown editors.

**Settings → Appearance.**

**Accent colour** (config:ui.accentColor) and **expert colour** (config:ui.expertColor), both hex.
They are two colours rather than one because a single colour cannot mean both "this is Light Code"
and "this is *not* the model you are talking to". The expert colour marks text that came from a
consulted specialist rather than from the primary model; a reply that was merely *informed* by one
gets a small chip instead, because that text is the primary model's own words.

Text colour on either is computed rather than fixed, so a pale accent still reads.

**Light or dark** (config:ui.theme) is offered **only where the host has no theme of its own** —
in VS Code the editor's theme is the answer and a second control would fight it. In the browser it
is \`system\`, \`light\` or \`dark\`, because \`prefers-color-scheme\` follows the *browser's*
setting, and a corporate browser pinned to light shows a light panel on a dark desktop with no way
out.

**In IntelliJ and PyCharm the panel follows the IDE's theme**, and changes with it (plugin 0.4.63 on).
There \`system\` means the IDE's theme - the embedded browser on its own always reports light - and
Light or Dark in Settings → Appearance overrides it.

Everything else follows the editor's theme through its own CSS variables, so Light Code tracks
whatever you have active rather than a fixed palette.

**The guide** is the button in the chat header, not buried in Settings — help you can only reach
after you have navigated is help for people who no longer need it. In VS Code it opens the
walkthrough, whose steps link straight into the tab each one is about. On the Node host,
\`light-code --guide\` serves the operator documentation as a page.

**When each message was said**: the time sits under every message - today's as a time, then "Yesterday 14:05", a date,
and a year when it is another year; the full date and time on hover. Chats saved before this was added keep no times.
`,
  },
  {
    id: 'agentic-workspace',
    title: 'Agentic workspace: Jira as the agent\u2019s work queue (Fire Code)',
    keywords: [
      'agentic workspace', 'agentic', 'jira queue', 'work queue', 'jira work', 'work on jira', 'jira for the agent',
      'create a jira for the agent', 'pick up jira', 'watch jira', 'monitor jira', 'poll jira', 'ready for work',
      'master chat', 'master tab', 'master chat is busy', 'master 2', 'another master chat', 'next chat', 'first chat is busy', 'assess', 'assessment', 'feasible', 'project skill', 'final steps skill',
      'final steps', 'deployment skill', 'start work', 'start working on a jira', 'permission to work', 'share agentic setup', 'shared agentic settings', 'agentic setup name', 'team agentic setup', 'extra instructions for the skill',
      'branch per jira', 'bitbucket branch', 'tests first', 'kind of work', 'work type', 'new enhancement bug support',
      'strategy per kind', 'strategy for bug fixes', 'agentic board', 'jira board', 'report of completed jiras', 'completed work report', 'done items report', 'report of done jiras', 'export the report to excel', 'jira report', 'report by jql', 'jql report', 'jql in the report', 'pull more jira', 'more jiras in the report', 'custom jql', 'needs info', 'max jira at a time',
      'assigned to me', 'unassigned', 'mine or unassigned', 'unassigned jira issues', 'custom status', 'turn on disabled', 'cannot turn on', 'ready to turn on',
      'readiness', 'check the setup', 'more than 5', 'more agents', 'how many at once', 'same file', 'conflict between agents',
      'agents talk', 'agents discuss', 'shared files', 'two jiras same file', 'stuck talk', 'claim files', 'merge conflict',
      'dropdown', 'searchable', 'base branch list', 'status list', 'kind field',
      'tokens a jira took', 'token use', 'tokens used', 'record the tokens', 'token field', 'models used for a jira', 'which models were used', 'models were used for a jira issue',
      'master up to date', 'master is up to date', 'fetch', 'regular fetch', 'pull master', 'latest changes', 'out of date master', 'behind origin',
    ],
    body: `
**Fire Code only.** Right-click a codebase → **Enable agentic workspace…**. People create Jira issues for the agent;
Fire Code watches the Jira project and the codebase's first chat - the **master chat** - works through them with you.

**What it needs**, checked when the window opens: Jira and Bitbucket set up in this codebase's Settings → DevOps (not
read-only), and a git **origin** that points at the Bitbucket repository. The window says which is missing.

**A JupyterHub codebase** needs Jira only (Fire Code and Fire Open Code). Changes are made on the hub itself, so there
is no Bitbucket, branch or pull request: each started issue gets its own chat on the hub codebase, its edits are saved
to the hub as they land, issues worked at the same time claim their files first, and the chat reports "done" with the
files it changed. The final steps skill says what happens after that.

**The settings**: the Jira project; whose issues (assigned to you, unassigned, either, anyone); the statuses that
mean "ready for the agent" - custom ones too, offered from the project; optional extra JQL; how often to check; how
many issues at once. An account named "Unassigned", "Not assigned" or the like counts as unassigned, for Jira sites that allow
no empty assignee. **If unassigned issues are not picked up**, the board says why at its top. Usually they wait in a status
that is not watched (many workflows change the status when an issue is assigned, so only assigned ones seem to work):
press **Watch "that status" too** and save. The settings say the same: under "ready to turn on", **The query** says how
many it finds and, when none, which statuses they are in, whether the extra JQL excludes them, or who the issues in the
watched statuses are assigned to. **Kinds of work**: New, Enhancement, Bug fix and Support, read from a field you choose (the
issue type by default), each with the values that mean it and **a strategy to follow** - "New strategy…" opens the
Strategy window (the whole Fire Code window) and brings the settings back when you close it. **Two skills**, found by
a search that understands meaning across this codebase's skills and the team's: the **project skill** (how things
are built and tested here, what the agent may take on) and the optional **final steps skill** (what happens once work
is finished: deploying, or replying to the requester for support). "Create from template" and "Write it with the
agent" help write them. Then the Jira statuses to move to, and the branch new work starts from.

**How it runs**: each new issue is assessed in the master chat against the project skill - read only. If it can be
done, a **form** asks you to start it, showing what will happen (the branch, the Jira move) with the strategy for its
kind preselected; you can change the kind, pick another strategy, create a new one first, say not now, or decline.
Nothing starts without that answer, and Windows tells you when one is waiting. **When the master chat is busy** - you
are talking to it, or its form for another issue waits for you - a new issue does not wait: it is assessed in **another
master chat** ("Master 2", opened in the background, marked with the same bolt) and its form waits for you there, with
the tab marked and a Windows notification that opens it. Those chats are kept and reused (at most three); one you close
is not used again. Code work gets a branch in Bitbucket
(\`bugfix/KEY-summary\` or \`feature/KEY-summary\`) and **its own chat tab** on that branch, in its own folder,
which writes the tests first (a failing test for a bug; tests for existing behaviour if there are none), then the
change, then a pull request - asking a tester specialist to review the tests when one is set up. A support question
is answered in the master chat. Comments to the requester and later status moves go through jira_write_issue, which
always asks you. The master chat is kept awake while the workspace is on; you can still talk to it about anything.

**The board**: the pill at the right of the tab bar (or the codebase menu → Agentic board) shows every issue -
waiting for you, in progress, queued, waiting on others, closed - with Open chat, Assess again, Skip and Mark done,
plus Check Jira now, Pause and Report. Settings travel with Settings → Setup → Export (imported paused, to be checked on the
new computer); the board does not.

**A report of completed work**: on the board, press **Report…**, choose the dates (the last week at first, both days
included) and press **Run report**. The table has the Jira ID (opens the issue), a short description the agent writes from
the issue, the requestor (Jira's reporter) and when it was completed. **Copy table** puts it on the clipboard for Excel,
Word, a wiki or a mail; **Export to Excel…** saves an .xlsx workbook with links and real dates. "Completed" is when the
workspace marked the issue done: its pull request was merged, its chat reported it done, or you pressed Mark done. Completed issues are kept for the report after their card is removed
(for work finished before this was added, only those whose card was still on the board). One report covers up to 300
issues. The issues' text goes to the chat's model; if it or Jira does not answer, the table still shows the Jira titles.

**More issues in the report, by JQL**: the workspace's own list has only what the agent completed. Tick **More issues from
Jira, by JQL** in the report window and write any JQL - other projects, other people's work, a label, an epic. The buttons
under it write one for the chosen dates to start from: *Resolved in these dates*, *Done, by status* (for a Jira that sets no
resolution), *Anything updated*. The JQL runs exactly as written; changing the dates afterwards does not change it. Both ticked:
one list, each issue once, newest first. Only the JQL ticked: the whole report is the JQL, in its own ORDER BY. **Completed**
is then Jira's resolution date ("Not resolved" when it has none), and a **Status** column is added. The last JQL is remembered
for the codebase. It only reads Jira: nothing is added to the board's queue. To make the *agent work on* more issues, use
**More JQL** in the board's Settings instead.

**Turn On waits for a full check.** Every change in the settings window asks the master chat's host to check the
whole setup against the real systems: the Jira sign-in, the project, every status and status move, the field that
says the kind, the JQL as built, the Bitbucket sign-in and that the base branch exists in the repository, both skills
readable, each strategy present (and a specialist to run it), and the master chat's own model answering. "Ready to
turn on?" lists each check with what is wrong; **Turn On stays disabled until every one passes**, and only the
settings that passed are saved.

**Pick lists you can type in**: the project, the statuses, the kind field (the issue type or any Jira field) and its
values, the status moves, and the base branch (from the repository's branches, read with this codebase's git) are
searchable lists filled from Jira and git - type to filter, or type a value that is not listed.

**How many at once**: 1, 2, 3, 5, 8, or any number up to 20. Each item chat is its own agent process, so more at once
means more memory and more requests to the model.

**Several issues touching the same files.** Before its first change each item chat **claims** the files it means to
change. When another item has claimed or already changed one of them, the two chats are put in touch: the one that
claimed proposes terms ("I change the parser's signature; you add the new flag after I push"), the other accepts or
answers - messages passed between their chats by Fire Code, marked as coming from the other agent, never as your
words, and delivered mid-turn without starting the turn's step count again. Three proposals or ten messages without
agreement and the talk is **stuck**: the board's "Shared files" section shows it with "KEY first" buttons and a box
for your own terms. If git shows two branches changing one file nobody claimed, the chat that started later is told,
once per file. An item can wait for another ("waiting for KEY") and starts by itself when that one is merged; a pull
request with conflicts shows on its card with "Ask its chat to resolve".

**Tokens each issue took, recorded in Jira.** Under **Token use** choose a Jira **number** field for the total and a
**text** field for the detail (each a searchable list of the fields of that kind; Turn On checks both). Every request
the work makes is counted for its issue - the chat itself, its specialists and its sub-agents, by model and by agent;
the master chat's tokens count for a support issue while it answers one. When the work is reported done, a form shows
the exact values - total, by model, by agent - and they are written only if you say yes. The total goes to the number
field. The detail goes to the text field as JSON - or, when the project has an OpenSearch connection (Settings →
Search), the full record is written to the index \`light-code-work-<project>\` and the text field holds its id
(\`opensearch:<index>/<id>\`). Jira has no JSON field type; a multi-line text field holds about 32,000 characters.
Counts are the provider's own where it reports them, otherwise estimated and marked so.

**No approval needed for the plan or a draft email during agentic work.** Once you said yes to the work, the chat
creates and updates its plan, marks progress, and opens an Outlook draft or an email on screen without asking again -
you still press Send yourself. Everything else asks as usual.

**Master is kept up to date.** While the workspace is on, Fire Code fetches from origin on the Jira check's rhythm (at
most every two minutes) and fast-forwards the codebase's own folder - the master chat's - to \`origin/<base branch>\`.
Only when that is safe: the folder is on the base branch, has no commits of its own and no uncommitted changes, and the
master chat is idle (files never move under it mid-assessment). Never a merge commit, a reset or a stash: otherwise the
board says why it was left behind ("Master is 3 commits behind origin/main. It has uncommitted changes…"). New issue
branches always start from the freshly fetched \`origin/<base>\`, so new work is current either way.

**Your own additions to the skills.** Under each skill picker, "Your own additions": instructions given to the agent
with that skill, every assessment and every issue chat, winning where they differ - for what the skill does not say.

**The kind of work is the agent's call.** The settings no longer map a Jira field's values to kinds: the master chat
reads the issue and decides new, enhancement, bug fix or support (Jira's type is only a hint). Choose the strategy each
kind follows under Strategies.

**Issue chats run in Auto mode with handoff on** by default, whatever the codebase's settings say; change either in that
chat and it stays with that chat. Plan updates, Outlook drafts and setting the strategy's contracts are not asked about
in agentic chats - the user's yes on the start form covers them.

**Named and shared setups.** Give the setup a name (top of the settings window) and press **Share with the team**: the
settings are kept in OpenSearch (\`light-code-agentic-setups\`, the codebase's OpenSearch connection), never a sign-in or
token, never on/off. A colleague opens the same window, chooses it from the team's setups, and it fills the window -
the readiness check and Turn on then run with their own sign-ins. A skill inside the codebase travels by its path in
the codebase; one outside it by name. Saving a name that exists replaces it and says whose it was.
`,
  },
  {
    id: 'acceptance-tests',
    title: 'Acceptance tests: features, scenarios and results per branch (Fire Code)',
    keywords: [
      'acceptance tests', 'acceptance test', 'acceptance', 'feature file', 'feature files', '.feature', 'gherkin', 'behave',
      'bdd', 'cucumber', 'scenario', 'scenarios', 'scenario outline', 'examples table', 'step definitions', 'steps folder',
      'which features are broken', 'broken features', 'failing scenario', 'which scenario failed', 'test results per branch',
      'run tests for a feature', 'run a feature', 'run a scenario', 'only changed tests', 'run what changed', 'affected tests', 'group features', 'feature category', 'clear test results', 'clear results',
      'impacted features', 'shared libraries', 'shared code', 'test cache', 'reuse main results', 'coverage mapping',
      'no feature files', 'gherkin highlighted', 'feature file syntax', 'which python runs behave', 'behave venv',
      'python environment for tests', 'venv in branch folder', 'runs behave', 'behave uses',
      'run what is left', "run what's left", 'resume tests', 'continue the run', 'unfinished run', 'tests already done',
      'faster tests', 'tests take long', 'run tests in parallel', 'parallel tests', 'at once', 'serial', '@serial',
      'fix the tests', 'test cannot run', "can't run", 'technical failure', 'missing step definition', 'agent fixes tests',
    ],
    body: `
**Fire Code only.** Right-click a chat tab → **Acceptance tests…**, or click the pill at the right of the tab bar
("2 failing", "3 to run", "12 passing") once the chat has feature files. Each chat gets its own window, beside the chat.

**What it shows**: every \`.feature\` file in that chat's folder (git's view, so \`.gitignore\` holds), each with a
status - passed, failed, needs a run, not run yet - and a bar of its scenarios. Choose one to see its scenarios as
collapsible cards, each with its steps; every level has its status, a failed scenario opens by itself at the failing
step, with behave's error under it (Copy). An outline lists its example rows, each with its own result and Run. Tabs:
**Feature file** (the Gherkin, highlighted, with a status mark beside each scenario, step and example row), **Depends
on** (the files its result rests on, changed ones marked) and **Output** (behave's output from that run). With no
feature files it says "No feature files are set up in this codebase, so there are no acceptance tests."

**Running**: Run on a feature, a scenario or an example row; on main, **Run all**; in a branch chat, **Run what
changed**. Features run with **behave** in the chat's own folder with Fire Code's environment, under \`coverage\` when
it is installed, one at a time unless the settings (⚙) say more - only if the tests share no database, files or ports.
Stop ends the whole process tree. A notification says how it went when you were looking elsewhere.

**A bulk run that finishes sooner.** "At once" in the header sets how many features run at the same time, each in its
own process - more is faster when the tests share no database, files or ports. The longest features start first (by
how long each took last time), so the run does not end waiting on one long feature started last. Tag a feature
\`@serial\` and it runs on its own, after the others. With Python 3.12 or later, coverage uses Python's low-overhead
monitoring, so recording what each feature runs costs less.

**Picking up where you left off.** Results are saved as each feature finishes, and kept for the code they ran against.
On main, **Run what's left** runs only the features with no result for this code (never run, or code they run
changed) and keeps the rest. If Fire Code closed in the middle of a run, the window says so: **Finish it** runs just
the features that run had not reached.

**Tests that cannot run.** A feature that fails for a technical reason - a step with no definition, an import that
fails, a hook in environment.py failing, behave not starting - is marked "can't run", with the reason; a failed
assertion never is, and neither is a timeout. When a run ends with such features (on by default, ⚙ "ask this chat's
agent to fix the tests"), the chat's agent is asked to fix **the tests only** - step definitions, environment.py,
fixtures, behave's configuration, test dependencies - never the application, and not what a scenario checks; when the
only fix is in the application or outside the folder it changes nothing and says what is needed. It works in the chat
as usual, its changes asked for your approval there; Fire Code waits if the chat is busy. When it finishes, Fire Code
runs those features again - up to "Fixes per run" times (2) - and the window shows what the agent said, and names any
file it changed that is not part of the tests. Any time: "Fix N that can't run" in the header, or "Ask the agent to fix
it" on the feature.

**Why branch chats run little**: a result belongs to the code it ran against, not to a branch. Each run records the
feature's footprint - the feature file, the step files its steps match and what they import, behave's configuration,
and the files coverage saw it actually execute (code reached only at run time and shared libraries included; what
merely loading the steps executes is left out, so one shared module does not tie every feature to every change) - with
a hash of each file. A result is reused wherever those files hash the same: **main runs every feature, and branch chats
reuse main's results**, re-running only features whose footprint they changed, and saying which files did it.
Uncommitted edits count. Without coverage installed, the footprint comes from step definitions and imports only, and
the window says so.

**Shared code the run does not execute** - configuration, SQL, templates, data files a feature reads - is what
**Ask the agent** (in a branch chat) is for: it puts the changed files and every feature's status in the chat's message
box, asking which features those changes could affect; you then run them from the window. Files every feature depends on
can also be listed in the settings (globs allowed): a change to one re-runs them all.

**Which Python** (⚙, per codebase): left blank it is chosen automatically - a \`.venv\`/\`venv\` in the chat's own
folder, else Light Code's Python setting (\`python.venvPath\`, this codebase's own first), else the main checkout's
\`.venv\`/\`venv\` (a branch folder usually has none, so it uses master's), else \`python\` on PATH. The settings list
every environment found - those, the Python launcher's installed versions (\`py -0p\`) and the one on PATH - each saying
whether behave and coverage are installed in it; click one to use it, or **Browse…** to any \`python.exe\`.

**Settings** (⚙, per codebase): the Python, more behave arguments (\`--tags=~@wip\`), features at once, a time limit, coverage on or off,
whether the agent fixes tests that cannot run and how many times, and shared files. They travel with Settings → Setup → Export; results do not.

**Grouping.** "Group by" above the list: folder, category, my groups, tag or status - up to three levels, each heading
folds. A feature's **category** comes from its file: a \`# category: Payments / Refunds\` comment at the top, or a tag
\`@category:Payments\` (a \`/\` makes levels). **My groups** are yours: "Group…" on a feature, or right-click it in the
list, and type a group - "Team A / Sprint 3" nests. They are kept for every chat of the codebase.

**Clearing results.** "Clear results" on a feature (and under an error a run left), and "Clear all results" in the
settings, each pressed twice. Results are the codebase's, so every chat sees them go; nothing in the codebase changes.

**Depends on** lists the feature file, the step files whose definitions its steps match - including step definitions
kept in a module the steps folder imports, and behave's \`steps_dir\` setting - what they import, and with coverage what
the run executed. When nothing is linked it says why (usually steps with no definition).
`,
  },
  {
    id: 'troubleshooting',
    title: 'When something is not working',
    keywords: [
      'broken', 'not working', 'error', 'fails', 'missing', 'gone', 'lost', 'why', 'help',
      'debug', 'slow', 'timeout',
      // The `@` picker lives here rather than in a topic of its own, so it needs the words
      // somebody would use for it - the symbol itself does not survive tokenising.
      'mention', 'mentions', 'picker', 'autocomplete', 'attach', 'finding', 'cannot find',
      'does not find', 'excluded', 'hidden',
      // "nothing happened" is how people report a turn that ended silently, and it matched no
      // topic at all - so the best score was body noise from somewhere unrelated.
      'nothing happens', 'nothing happened', 'no response', 'stuck', 'hangs', 'hung', 'frozen',
      'stop button', 'stop does not stop', 'takes ages to stop', 'cannot stop',
      'slow reply', 'slow to start', 'stalling', 'stalls', 'takes long to answer', 'slow response', 'reply took',
      'fire code freezes', 'fire code frozen', 'window freezes', 'not responding', 'cannot click any tab', 'freeze log', 'kill fire code',
      'silent', 'crashed', 'stopped', 'ripgrep', 'rg', 'lightcode folder',
      'eperm', 'ebusy', 'could not save', 'permission denied saving', 'operation not permitted',
      // Settings saved in one window and missing in another: a window runs the version it started with.
      'another window', 'other window', 'second window', 'not reflecting', 'not showing',
      'greyed out', 'grayed out', 'disabled', 'cannot click', 'not clickable',
      'python.exe crashed', 'python crashed', 'stopped working', 'agent crashed', 'conversation lost', 'draft lost',
      'typed message gone', 'host.log', 'crash log', 'why did it crash', 'exit code', 'out of memory',
      'slow network', 'network slowness', 'flaky network', 'unreliable network', 'connection reset', 'could not reach',
      'reaching the model', 'first reply slow', 'first message slow', 'first prompt slow', 'folder names', 'directory names',
    ],
    body: `
**A reply that is slow to start** says why, under it, when it took 15 seconds or more: how long Light Code took to be
ready to ask the model and which of its steps were slow (starting MCP servers and Python tools, loading skills, search
connections, Picks...), and how long the model's server took to send anything back - so you can tell a slow setup from a
slow gateway without sending any log. The same line goes into the log, prefixed [timing].

**Fire Code's whole window freezes** (no tab or box answers): its window is one thread, so anything slow on it stops
everything. Fire Code now writes down what that was: after 8 seconds stuck - or a window kept busy almost all of ten
seconds by many small things, such as a burst of agent output - it saves \`freezes\\freeze-<time>.log\` in its data
folder (\`%LOCALAPPDATA%\\fire-code\`) with what it was doing, and a minidump beside it with every thread's stack, even
if you then end it from Task Manager. When the window answers again it says so. Send those files with a report. Making
and closing branch folders no longer runs on that thread (git can take minutes on a large repository), and the branch
dialog stays open until the chat is there.

**Stop** ends the turn within a few seconds whatever is running. A tool is asked to stop first: an MCP server is
sent a cancellation, a Python tool's worker is ended (it starts again on the next call), a command's process tree is
killed. A tool that still has not stopped after three seconds is left to finish in the background, and the chat says
so - anything it already changed has not been undone.

**The agent crashed, or python.exe "stopped working".** A Python tool's worker that crashes is restarted on the
next call, and the call that hit it says why - the Windows crash code in words (an access violation in a native
library, a stack overflow, a missing DLL) and Python's own last lines, which it now prints on a native crash. It no
longer takes the agent down with it (it used to, through the worker's closed input). Fire Code also stops Windows
showing its "stopped working" box for the programs it starts, which kept a crashed worker alive until dismissed. The
conversation is saved as the turn goes - after your message and after each tool result - and what you were typing is
kept by the agent as well, so a restart loses neither. Each chat's log is \`host.log\` in its data folder, with the
run before as \`host.previous.log\`: an error the agent survived is written there as "kept running".

**Why did the Fire Code agent stop?** The stopped chat says it: the exit code in words (out of memory, a native
crash, ended from outside such as antivirus or Task Manager) and where the crashed run's log is kept - a copy in
\`crashes/host-<date>.log\` in the chat's data folder that a Restart never overwrites (the newest ten are kept). An
out-of-memory stop also leaves a Node report in \`crash-reports\`. The log has a \`[memory]\` line every ten minutes
and a warning near the heap limit, so growth before a crash shows; a log that ends without "exiting through Node"
means the process was killed or crashed natively. Send the kept log and the report when asking for a fix.
The message's first line names the Node that ran the agent - its version and path. In VS Code the agent runs on VS
Code's own built-in Node; Fire Code runs \`node.exe\` from the PATH it was started with (or \`FIRE_CODE_NODE\`), never
one from a folder added in Settings → Environment - so an old Node on the PATH is worth checking first.

**A button is greyed out.** Hover over it: every control that can be disabled says why in its
tooltip - nothing changed since the last save, a field still empty, a reply still running, a
feature switched off elsewhere - and usually what to do about it.

**"EPERM" (or EBUSY) naming config.json when saving.** On Windows a file cannot be replaced while
another program has it open — another VS Code window loading the same settings, antivirus checking
the write that just happened, or OneDrive syncing the folder. Saves retry for a few seconds, which
covers nearly all of it; if one still fails the message says so, the previous settings are intact,
and saving again works. If it keeps happening, exclude the settings folder from the sync tool or
the antivirus scan.

**A setting saved in one VS Code window does not show in another** — every window of the same VS Code
shares one settings file and one token store, but a window keeps running the Light Code version it
started with until it is reloaded. After an update, run **Developer: Reload Window** in each open
window. A window on an older version does not know settings added since (Jenkins arrived in 0.122.0);
from 0.122.1 on, saving in an older window keeps them rather than erasing them, but a window older
than that can still drop them — re-enter them once every window is reloaded. A different VS Code
*profile*, or a remote (SSH, WSL, container) window, has settings of its own.

**Several settings appear to have been forgotten at once** — suspect the config *file*, not the
features. One damaged file reads as the expert vanishing, approvals being asked again and skills
disappearing, all at the same time. Writes are atomic and serialised now, and a file that will not
parse is restored from the last good copy with the damaged one kept aside.

**It keeps asking permission for read-only commands** — check the mode picker first. The safe
command list applies in **Auto mode only**, and the Approvals panel says whether it is in force.
Then check that the command is on the list, which the panel shows in full.

**\`@\` does not find a file** — the picker searches the workspace only, and skips \`node_modules\`,
\`.venv\`, build output and similar. config:filesystem.excludeFromMentions changes that list. Typing
more of the name narrows it; matching is case-insensitive and matches letters in order, so
\`mrank\` finds \`mentionRanking.ts\`. Folder names count too: \`@reports\` offers the \`reports/\` folder
and the files in it, and choosing a folder keeps the picker open inside it, as does typing a path
such as \`@src/reports/\`.

**Errors reaching the model on a slow or unreliable network** — a connection gets a minute to come up
(it used to be ten seconds), and a dropped or reset connection, a slow name lookup or a timeout is
tried again by itself, up to config:connection (retries) times, showing "Retrying in Ns" with the
reason. An error that says nothing about retrying is one a retry would not fix: a certificate this
computer does not trust, a 401, an address that is wrong.

**The first reply of a chat is slow and the rest are quick** — the first message used to wait for
Python tools to load, skills to be read and the gateway's sign-in, one after another. These now start
as soon as the chat opens, while you type; if you send before they finish, the message waits only for
what is still running.

**A tool call times out** — config:tools.timeoutSeconds is the global limit, and a single tool or
MCP server can have its own; the Tools tab shows which number applies. If raising it changes
nothing, stop raising it: a timeout is the right instrument for something slow and the wrong one
for something that is not going to finish.

**A command fails with "is not recognized"** — you are in cmd.exe, and something emitted
PowerShell. Settings -> Approvals -> "Shell commands run in" says which shell is actually running
and switches it (config:commands.shell). The same
message for \`grep\` or \`sed\` means this machine has no Git-for-Windows tools on PATH; Auto mode
detects that and says so in its own instructions.

**An MCP server will not start** — the MCP tab keeps its stderr. A package-runner command needs the
network when the panel opens.

**The Python tab says Python tools are off, or lists none, although they are on** — fixed: the tab
now applies your saved settings when it opens. If it still says so, check config:python (dynamicTools)
is \`on\` and a folder is open; tools kept in a bucket are listed once the bucket folder has synced.

**A Python tool will not run** — it is probably unapproved. One that arrived from a bucket or a
repository has no registry entry on this machine and stays inert until you read its source and say
yes. The list of those sits above the message box. If it names packages it "needs", they are
missing from the tools' Python environment: press **Install**, or ask the assistant to install them.

**Approving tools seems to take a while** — each one is loaded to make sure it runs. The panel shows
which one is being checked and how many are left.

**File search or listing mentions ripgrep** — it no longer depends on it. Light Code tries its own
ripgrep, then the one VS Code ships, and if a managed machine blocks both it searches and lists files
itself, honouring \`.gitignore\`. The assistant should not need to run \`rg\` as a command.

**New skills or tools appear in \`.lightcode\` although a bucket is chosen** — only a bucket folder
marked "Publish new … here", enabled, on a connection that is not read-only, becomes the save folder,
and an explicitly set folder in config:skills or config:python wins over it.

**Skills from other projects show up, or yours do not** — searches are limited to the project named
in Settings -> Project, plus anything unlabelled. Ask for "all projects" to look wider. A skill
labelled with the folder name still counts as this project's.

**Excel says there is no open session** — if Excel really is running, a privilege mismatch is the
usual cause: an editor started as administrator cannot reach an Excel that was not, or the reverse.

**A skill was added by hand and does not appear** — folders are watched, so it should be immediate.
Check the frontmatter parses and that the file is \`name.md\` or \`name/SKILL.md\`.

**Nothing at all is happening** — the output channel named "Light Code" has the turn log.
`,
  },
]
