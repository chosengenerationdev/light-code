# Fire Open Code — plan

Asked for (2026-12-09): people at the office prefer OpenCode, so instead of competing, wrap it. `fire-open-code`
starts a Fire Code–style window whose chat tabs host **the user's own installed OpenCode** (never bundled),
empowered with Fire Code's tools and features. `fire-open-code --cli` starts plain OpenCode in the terminal with the
same tools. The user's own OpenCode setup is never written to.

## Decisions (the user's, 2026-12-09)

1. **Layer on top, never write.** Our config reaches OpenCode only through `OPENCODE_CONFIG` (a generated
   `opencode.json`) and `OPENCODE_CONFIG_DIR` (our agents/commands/plugins), set on the processes we start. The
   user's `~/.config/opencode` still loads, so their providers, sign-ins and MCP servers work; ours wins on conflict.
   Nothing under the user's OpenCode folders is ever created or changed — a test must assert it.
2. **The chat tab looks exactly like the OpenCode CLI** (corrected by the user the same day: not the web UI). Each tab
   is a terminal - xterm.js bundled in the shell (invariant 4) over a Windows pseudoconsole (ConPTY) in Rust - running
   the user's own `opencode attach http://127.0.0.1:<port> --dir <folder>` against an `opencode serve` we start for
   that chat. The TUI is OpenCode's own, unchanged; the server gives us the API and event stream. Our features live in
   Fire Code's side panels, the settings pane and its own windows.
5. **Every Fire Code tool except those OpenCode already has**, and **search docs first**, as in Light Code. Our MCP
   server advertises only `search_docs`, `call_tool`, `light_code_help` and `read_tool_result`; everything else is
   dispatch-only (section 12's dispatcher), found through `search_docs` and run through `call_tool`. The instruction to
   search first concerns *our* tools only. **OpenCode's own tools, skills, agents and commands work exactly as they do
   today** - nothing of theirs is hidden, renamed or wrapped; a user's existing habits must feel the same.
6. **Skills stay native to OpenCode.** Our skills (team skills from the Bitbucket repository, personal ones, ones the
   agent writes) are kept as OpenCode skill folders (`<name>/SKILL.md`) in *our* `OPENCODE_CONFIG_DIR`, so OpenCode's
   own `skill` tool loads them. They are also indexed for `search_docs`. Python tools stay ours (OpenCode custom tools
   are JS/TS), reached through `call_tool`.

## More decisions (the user, 2026-12-09, before an overnight run)

- **Approvals use OpenCode's own prompt** (the user, later the same night: "provide ways to always allow approvals too,
  cant we use existing way of getting approval in opencode?"). Measured in 1.19.6: every built-in tool asks through
  `ctx.ask({ permission, patterns, always, metadata })`, and the TUI's prompt offers once / always / reject, with
  "always" kept by OpenCode's permission store. So our tools reach OpenCode as **native custom tools** generated into
  our `OPENCODE_CONFIG_DIR` (thin wrappers over our tool server) that ask the same way, permission
  `lightcode_<tool>`; read tools do not ask. Light Code's never-auto-approved tools (`ALWAYS_ASK_TOOLS`, risky
  commands, outside-workspace writes) ask with `always: []` and are re-checked host-side, so a remembered "always"
  can never cover them. **Invariant 8**: the computed preview goes in the permission's metadata, and when the TUI
  cannot show it whole, the **small Fire Open Code approval window** shows it beside the prompt (that window was the
  earlier answer for `--cli`; it stays as the place for a diff too large for the terminal).
  To verify first: that a custom tool's context exposes `ask` in 1.19.6 (`ctx.ask(` appears once in the binary).
- **MCP servers are added the Light Code way** (the MCP tab: form, paste a config, JSON editor) and written into
  **our** generated `opencode.json`'s `mcp` block - never the user's own OpenCode config. OpenCode then runs them
  natively, exactly like the user's own servers; they are not wrapped behind our tool server.
- **Bundle local Qdrant** in the npm package, as Fire Code does.
- Git: commit the earlier uncommitted work on `feat/auditor-team-strategies`, then work on `feat/fire-open-code`, a
  commit per finished phase, no push. Build and smoke-test only Fire Open Code's tarball; nothing published.

- **Agent roles (specialists) are included** (asked: "needed for strategy setup"): the Agents tab's roles, `ask_agent`,
  `ask_agents`, `strategy_history`, `set_strategy_contracts`, and the Strategy window - each specialist in its own Rust
  process as in Fire Code. OpenCode's `task` sub-agents stay as they are; only our `run_subagents` is left out.
- **Plans are included** - `update_plan` and `plan_progress` (always asking, as in Light Code) - **shown in Fire Open
  Code's own interface** (a plan panel beside the OpenCode terminal, with each step's progress and who worked on it),
  since the OpenCode TUI cannot show it. OpenCode's own `todowrite` is untouched; the two do different jobs (a user-set
  plan held in the instructions vs the model's scratch list).
- Measured in 1.19.6: **OpenCode already asks permission for every MCP tool call** itself
  (`CodeMode.invokeChildTool` -> `ctx.ask({ permission: <server_tool>, patterns: ["*"], always: ["*"] })`). Our
  `call_tool` must therefore ask under the *inner* tool's name, or one "always" on `call_tool` would cover every tool.

- **Branch chats, IDEs and debug sessions** (asked the same night): new branch chats as in Fire Code (worktrees,
  §12am); **Open in VS Code, IntelliJ and PyCharm** for a chat's folder; **read the debug session** of VS Code (the
  existing relay, `read_debug_session` / `evaluate_in_debug_session`) **and of IntelliJ/PyCharm** - the deferred
  JetBrains half (Kotlin in `apps/intellij` reading `XDebuggerManager`, serving the same snapshot shape over the same
  kind of relay), offered as tools behind search_docs. **Copy IDE settings into a branch folder** from the master
  folder (the first chat's): `.vscode` already (§12am, `branches.copyVscode`), plus `.idea` for IntelliJ/PyCharm.
- **Discovery never asks under OpenCode** (found by the end-to-end test: `search_docs` is a read tool, and Light Code's
  read tools ask by default, so every search waited for a person). `OPENCODE_DISCOVERY_TOOLS` - search_docs,
  forget_docs, light_code_help, read_tool_result - are pre-approved in the OpenCode gate only; whatever `call_tool`
  reaches is judged by the full policy.
- **The MCP tab's servers run in OpenCode, not behind call_tool**: our host leaves MCP tools out of the OpenCode
  surface, since OpenCode starts those servers itself from our layer.

## Phase 1 - done (2026-12-09)

- `packages/core/src/opencode/surface.ts` (what OpenCode gets; `shapeForOpenCode` reshapes the chat's registry in
  place, since `search_docs` lists it by closure), `opencode/config.ts` (the layer; `${secret:}` -> `{env:}`).
- Bridge: `registryFor` (one assembly for a chat turn and OpenCode), `openCodeTools` / `openCodeCall` (the loop's own
  path via `runToolCallOutsideTurn`, truncation as in a turn) / `openCodeLayer`; `openCodeGate`.
- Host: `--opencode-tools` (token from `LIGHTCODE_TOOLS_TOKEN`; `/api/opencode/tools|call`, token compared in
  constant time, Host still checked), `--opencode-mcp` (the relay, `opencodeRelay.ts`), `--opencode-cli` (writes the
  layer in our data folder, runs the user's `opencode` with `OPENCODE_CONFIG`, log to a file, approvals open the
  host's page). Arguments after `--` go to OpenCode.
- **Verified against OpenCode 1.19.6**: `--opencode-cli -- mcp list` -> `lightcode connected`, layer only under our
  data folder. `apps/host/src/opencode.test.ts` drives the real relay against a running host.

## Tabs, and which OpenCode

Tabs are **Fire Code's own tab bar**, as today: each tab is one chat, its own `opencode serve` and its own terminal
running the real OpenCode TUI (`opencode attach`). So tabs work whatever OpenCode's version, and inside each tab the
user sees and types into OpenCode exactly as in their terminal (keys, slash commands, colours, mouse).
Versions as of 2026-12-09: npm's `opencode-ai` `latest` is **1.19.6** (installed here); OpenCode's changelog
describes a **v2 line (2.2.x)** whose tab features appear to be its desktop app's, not confirmed in the TUI; npm
also carries a `tui-v2` preview tag. Where the office's 2.x comes from is not known yet - ask for `opencode --version`
there and test against that version before release.

## Automatic handoff (asked for 2026-12-09)

Light Code's `autoHandoff` (section 12ay), for OpenCode sessions. The switch is in Fire Open Code's settings, per chat
like Light Code's; off means OpenCode's own compaction, untouched.
- **Watching**: the chat's server event stream (`/event`) reports each assistant message's token counts; the window
  comes from our model table / the provider's report (`withReportedWindow`). Past the threshold (as Light Code: the
  size before the next request, or an overflow refusal), and only when the session has an earlier user message, the
  handoff starts - never mid-tool-call: it waits for the session to go idle.
- **Writing it**: core's `agent/handoff.ts` unchanged - the narrative by the session's model, and the facts (every
  user message verbatim, files read and changed, commands run) from the session's real messages and tool parts,
  read over the API and mapped to our `ChatMessage` shape (OpenCode's read/edit/write/bash parts count as ours did).
- **Carrying on**: create a session (`POST /session`), show it in the user's TUI (`/tui/select-session`), send the
  handoff with `prompt_async`. The old session stays in OpenCode's own history, as Light Code keeps it in History.
- **OpenCode's own auto-compaction** would fire first and dilute the chat, which is what handoff exists to avoid; so
  while handoff is on, our generated config sets `compaction.auto: false` (exists on 1.19.6). Only in Fire Open Code's
  layered config - the user's own OpenCode is untouched. A manual `/compact` still works.
- The strategy and skill/tool picks carry over as in Light Code. Progress shows in Fire Code's side panel.

## Which of our tools are left out (OpenCode 1.19.6 has them)

Measured from `GET /experimental/tool/ids`: `question, bash, read, glob, grep, edit, write, task, webfetch, todowrite,
websearch, skill, apply_patch`.

| OpenCode tool | Ours left out |
|---|---|
| read / write / edit, apply_patch | read_file, write_to_file, apply_diff |
| glob / grep | list_files, search_files |
| bash | execute_command |
| question | ask_followup_question, ask_user_form (our tools' own forms go to a Fire Code card) |
| task | run_subagents (OpenCode's own sub-agents) |
| (loop end) | attempt_completion |
| skill | (none - our skills become native OpenCode skills) |

Kept although near an OpenCode tool, because they do a different job: `http_request` (any method, approved,
credentials by name - webfetch is a plain GET), and the Rust helper's `find_files` / `grep_files` / `big_file` /
`query_table` / `query_sqlite` / `dataframe` (many roots and shares, huge files, tables). Everything else - search,
skills writing, Python tools, DevOps (Confluence, Jira, Bitbucket, Jenkins, AutoSys), S3, JupyterHub, Excel/Outlook,
look_at_image, monitoring, usage, memory, help - is included.

Useful server endpoints seen on 1.19.6: `/event`, `/global/event`, `/session/{id}/prompt_async`,
`/tui/append-prompt`, `/tui/submit-prompt`, `/skill`, `/mcp`, `/experimental/tool/ids`.
3. **Always-ask tools are approved in a Fire Code card**, with the computed preview (invariant 8). Our MCP server holds
   the call; OpenCode just waits for the result. OpenCode's own permission prompt is not relied on for these.
4. **OpenCode V1 and V2 both**: detect the version at start (`opencode --version`, the server's `/doc`) and use the
   matching server API.

## Shape

- **Own data folder** `%LOCALAPPDATA%\fire-open-code`, own single-instance mutex, own AUMID; npm
  `@chosengeneration/fire-open-code`, command `fire-open-code`. Same Rust shell (`apps/sun`), started in an
  "opencode" engine mode, so monitoring, acceptance tests, branches, the agentic board and setup export are reused.
- **Per codebase / chat**: `opencode serve` on 127.0.0.1, port 0, `OPENCODE_SERVER_PASSWORD` random per launch, in
  the codebase's job object (closing ends it). The pane embeds its web UI.
- **Our tools**: a new host mode, `light-code --mcp-stdio`, serving core's tools over MCP stdio (search_docs, skills,
  write_skill, Python tools, DevOps incl. AutoSys and Jenkins, S3 tools, JupyterHub, look_at_image, monitoring,
  usage, help...). Listed in the generated `opencode.json` as a local MCP server. Approval requests for always-ask
  tools go over Fire Code's control line to a card in the shell.
- **Settings pane**: a headless Light Code host per codebase serving the existing Settings tabs (providers and models,
  vision model, Search with OpenSearch or local Qdrant, Bitbucket team repository — no S3 sync settings, S3 tools
  kept — Project prefix and admins, Team reviews and Python approvals, DevOps, Anti Hallucinator / Auditor). Saving
  regenerates `opencode.json`: providers become OpenCode `provider` entries (keys as `{env:…}` references set on the
  process, never written), the model list comes from them plus OpenCode's own.
- **Observers**: read the server's event stream; notes go back as session messages marked as notes.
- **Agentic workspace**: master and issue chats are OpenCode sessions driven over the server API.
- **Import from Fire Code**: copy a codebase's config and credentials (vault) in one step.
- **`--cli`**: runs `opencode` in the current terminal with the two variables set; OpenCode starts our MCP server.

## Phases

1. `--mcp-stdio` host mode + generated `opencode.json` + `--cli`. Verifiable without the window.
2. Shell engine mode: `opencode serve` per chat, embedded web UI, own data folder and package.
3. Settings pane, provider/model mapping, vision model, import from Fire Code.
4. Approval cards over the control line.
5. Observers and automatic handoff on the event stream; agentic workspace over the session API.
6. Monitoring, acceptance tests, branches checked end to end in the new mode.

**OpenCode 1.19.6 is installed on the development machine** (`npm i -g opencode-ai`, 2026-12-09; npm skipped its
postinstall and it runs regardless) - test against it.

Sources: opencode.ai docs, [config](https://opencode.ai/docs/config/), [server](https://opencode.ai/docs/server/).
