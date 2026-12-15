# Fire Open Code

Asked for (2026-12-09): people at the office prefer OpenCode, so instead of competing, wrap it. `fire-open-code`
starts a Fire Code–style window whose chat tabs host **the user's own installed OpenCode** (never bundled),
empowered with Fire Code's tools and features. `fire-open-code --cli` starts plain OpenCode in the terminal with the
same tools. The user's own OpenCode setup is never written to.

## Decisions (the user's, 2026-12-09)

1. **Layer on top, never write.** Our config reaches OpenCode only through `OPENCODE_CONFIG`: a generated
   `opencode.json` in *our* data folder, set on the processes we start. The user's own config still loads, so their
   providers, sign-ins, agents, skills and MCP servers work; ours wins on conflict. Nothing under the user's OpenCode
   folders is created or changed. (`OPENCODE_CONFIG_DIR` was planned for plugins and dropped: measured on 1.19.6, it
   makes OpenCode npm-install `@opencode-ai/plugin` into that folder, and **any configured plugin adds a silent wait of
   about two minutes** at start. Everything is done through the config file and one MCP server instead.)
2. **The chat tab looks exactly like the OpenCode CLI** (the user: not the web UI). Each tab is a Windows
   pseudoconsole (ConPTY, `pty.rs`) running the user's own `opencode --port <free port>` - its own TUI, unchanged -
   drawn by xterm.js, vendored in the shell (invariant 4). `--port` also starts OpenCode's server on loopback, so the
   API and event stream are there for handoff and plans without a second process. (The first plan was `opencode
   serve` plus `opencode attach`; running the TUI directly is one process per tab and the same look.)
3. **Every Fire Code tool except those OpenCode already has**, and **search docs first**, as in Light Code. Our MCP
   server advertises only `search_docs`, `call_tool`, `forget_docs`, `light_code_help` and `read_tool_result`;
   everything else is dispatch-only (section 12's dispatcher), found through `search_docs` and run through
   `call_tool`. The instruction to search first concerns *our* tools only. **OpenCode's own tools, skills, agents and
   commands work exactly as they do today** - nothing of theirs is hidden, renamed or wrapped.
4. **Skills stay native to OpenCode.** Our skill folders are listed in the layer's `skills.paths`, so OpenCode's own
   `skill` tool loads them; they are also indexed for `search_docs`. Python tools stay ours, reached through
   `call_tool`.
5. **OpenCode V1 and V2 both**: tested against 1.19.6 (npm `latest`); the TUI offers "/update to upgrade to OpenCode
   2.0". Test against the office's version before release.

## More decisions (the user, 2026-12-09, before an overnight run)

- **Approvals.** Measured in 1.19.6: OpenCode asks permission for every MCP tool call itself
  (`ctx.ask({ permission: <server_tool>, patterns: ["*"], always: ["*"] })`), with once / always / reject. A single
  "always" on `firecode_call_tool` would then cover every tool it reaches, so the layer sets `permission:
  { firecode_<tool>: "allow" }` for our five advertised tools, and **the decision is made by Light Code's own gate in
  the chat's host**, judged under the *inner* tool's name: the card in the Light Code side panel shows the computed
  preview (invariant 8), "Always allow" is Light Code's exact-match per workspace, and `ALWAYS_ASK_TOOLS`, risky
  commands and outside-workspace writes ask every time. Discovery (`OPENCODE_DISCOVERY_TOOLS`: search_docs,
  forget_docs, light_code_help, read_tool_result) never asks. When a tool waits, the host prints a
  `light-code-opencode: {"approval":…}` line: the window opens the side panel on that chat; `--cli` opens the host's
  page in the browser.
- **MCP servers are added the Light Code way** (the MCP tab) and written into **our** layer's `mcp` block - never
  the user's config. OpenCode runs them natively; they are not wrapped behind our tool server. `${secret:NAME}`
  becomes `{env:LC_OC_SECRET_<hash>}`, and the values go only into OpenCode's process environment.
- **Bundle local Qdrant** in the npm package, as Fire Code does.
- Git: commit per finished phase on `feat/fire-open-code`, no push. Build and smoke-test only Fire Open Code's
  tarball; nothing published.
- **Agent roles (specialists) are included** (asked: "needed for strategy setup"): `ask_agent`, `ask_agents`,
  `strategy_history`, `set_strategy_contracts`, the Strategy window - each specialist in its own Rust process as in
  Fire Code. OpenCode's `task` sub-agents stay as they are; only our `run_subagents` is left out.
- **Plans are included** - `update_plan` and `plan_progress` - shown in the Light Code side panel, since OpenCode's TUI
  cannot show them. OpenCode's own `todowrite` is untouched.
- **Branch chats, IDEs and debug sessions** (asked the same night): branch chats as in Fire Code (worktrees, §12am);
  Open in VS Code, IntelliJ and PyCharm; read the debug session of VS Code (the existing relay) and of
  IntelliJ/PyCharm (the deferred JetBrains half); copy `.vscode` and `.idea` into a branch folder from the first
  chat's.
- **Automatic handoff** (below).

## Built

### Phase 1 (2026-12-09)

- `packages/core/src/opencode/surface.ts` (what OpenCode gets; `shapeForOpenCode` reshapes the chat's registry in
  place, since `search_docs` lists it by closure), `opencode/config.ts` (the layer).
- Bridge: `registryFor` (one assembly for a chat turn and OpenCode), `openCodeTools` / `openCodeCall` (the loop's own
  path via `runToolCallOutsideTurn`, truncation as in a turn) / `openCodeLayer`; `openCodeGate`.
- Host: `--opencode-tools` (token from `LIGHTCODE_TOOLS_TOKEN`; `/api/opencode/tools|call`, token compared in
  constant time, Host still checked), `--opencode-mcp` (the relay, `opencodeRelay.ts`), `--opencode-cli`
  (`opencodeCli.ts`: `prepareOpenCode` writes the layer in our data folder; runs the user's `opencode` with
  `OPENCODE_CONFIG`; log to a file). Arguments after `--` go to OpenCode.
- Verified against OpenCode 1.19.6: `--opencode-cli -- mcp list` -> `lightcode connected`, layer only under our data
  folder. `apps/host/src/opencode.test.ts` drives the real relay against a running host.

### Phase 2 (2026-12-09)

- **One binary, two editions** (`apps/sun/native/src/edition.rs`): named `fire-open-code.exe`, or with
  `FIRE_OPEN_CODE=1`, it is Fire Open Code - data in `%LOCALAPPDATA%\fire-open-code` (`FIRE_OPEN_CODE_HOME`), its own
  single-instance lock, notification identity (`ChosenGeneration.FireOpenCode`) and title. Fire Code's earlier folder
  names are never adopted by it.
- Each chat's host is started with `--opencode-tools` and a fresh token (`opencode_app::new_token`), prepares the
  layer and prints `light-code-opencode: {"ready":{opencode, config, env}}` (never logged: it carries secret values for
  OpenCode's environment). The shell then starts the terminal (`opencode_app.rs`), in the host's job object, so
  closing a chat or the window ends OpenCode too. `{"type":"opencode","op":"announce"}` on the control line asks the
  host to say it again (Start OpenCode again, after OpenCode was quit; the layer is rewritten then, so MCP changes
  apply).
- Shell: `ui/opencode.js` (loaded only in this edition, after xterm.js 6.0.0 and its fit addon, vendored in
  `ui/vendor` with their MIT licences), the Light Code page in a side panel toggled by a button and opened by an
  approval. xterm's DOM renderer writes a `<style>` element, so this edition's CSP adds `style-src 'unsafe-inline'`
  (styles only); Fire Code's is unchanged.
- Package `@chosengeneration/fire-open-code` (`apps/sun/npm-open`, `scripts/build-open.mjs`, `scripts/smoke-open.mjs`):
  the same exe renamed, host, rg, fire-fs, Qdrant (pinned), source.zip; no install scripts, no dependencies.
  `fire-open-code --cli [-- args]` runs the bundled host with `--opencode-cli` in the current folder.
- Verified in a running window on this machine: OpenCode 1.19.6's TUI drawn in the tab, typing reaching it
  (`/status`), and `lightcode Connected`.

Vendored file hashes (SHA-256): `xterm.js` 14903579ff54664cd72f8e8699e6961a6272c21863ec1c3b118cdc8af5d4a972,
`xterm.css` 854a7c0fb70e8b1a083c16797ab827299fb18744f5ad34f227b48337e33293c6, `addon-fit.js`
ba3ea256ce0620a0992a197d6c9baea64823fc93d8da07a9e366ca9943c18527 (npm `@xterm/xterm@6.0.0`, `@xterm/addon-fit@0.11.0`).

## Automatic handoff (asked for 2026-12-09)

Light Code's `autoHandoff` (section 12ay), for OpenCode sessions. Off means OpenCode's own compaction, untouched.
- **Watching**: the chat's OpenCode server (`--port`) event stream (`/event`) reports each assistant message's token
  counts; the window comes from our model table or the provider's report. Past the threshold, and only when the
  session has an earlier user message, the handoff starts - never mid-tool-call: it waits for the session to go idle.
- **Writing it**: core's `agent/handoff.ts` unchanged - the narrative by the session's model, and the facts (every
  user message verbatim, files read and changed, commands run) from the session's real messages and tool parts, read
  over the API and mapped to our `ChatMessage` shape.
- **Carrying on**: create a session (`POST /session`), show it in the TUI (`/tui/select-session`), send the handoff
  with `prompt_async`. The old session stays in OpenCode's own history.
- While handoff is on, the layer sets `compaction.auto: false` (exists on 1.19.6), so OpenCode's own compaction does
  not fire first. Only in our layer; a manual `/compact` still works. (Done in the layer; the watcher is phase 5.)

## Which of our tools are left out (OpenCode 1.19.6 has them)

Measured from `GET /experimental/tool/ids`: `question, bash, read, glob, grep, edit, write, task, webfetch, todowrite,
websearch, skill, apply_patch`.

| OpenCode tool | Ours left out |
|---|---|
| read / write / edit, apply_patch | read_file, write_to_file, apply_diff |
| glob / grep | list_files, search_files |
| bash | execute_command |
| question | ask_followup_question, ask_user_form |
| task | run_subagents (OpenCode's own sub-agents) |
| Mermaid in the web page | show_chart, show_diagram (they draw in Light Code's own chat) |
| (loop end) | attempt_completion |
| skill | (none - our skills are native OpenCode skills) |

Kept although near an OpenCode tool, because they do a different job: `http_request` (any method, approved,
credentials by name - webfetch is a plain GET), and the Rust helper's `find_files` / `grep_files` / `big_file` /
`query_table` / `query_sqlite` / `dataframe`. Everything else - search, skills writing, Python tools, DevOps
(Confluence, Jira, Bitbucket, Jenkins, AutoSys), S3, JupyterHub, Excel/Outlook, look_at_image, monitoring, usage,
memory, help - is included. `http_request` names its host from the user's own words: under OpenCode those are the
session's own user messages, read over its API for every call (`openCodeCall`'s `userText`), with observer notes and
agentic messages left out as in Light Code.

Useful server endpoints seen on 1.19.6: `/event`, `/global/event`, `/session/{id}/prompt_async`,
`/tui/append-prompt`, `/tui/submit-prompt`, `/tui/select-session`, `/skill`, `/mcp`, `/experimental/tool/ids`, `/doc`.

## Phases 3-6 (2026-12-10)

The user's asks: models from the providers Fire Code has set up, new providers wired into OpenCode by themselves,
Fire Code's skills and tools working unchanged, existing MCP servers onboarded, and "users feel like everything is
happening in OpenCode".

- **The side panel is a companion, not a second chat** (`ui/src/OpenCodeCompanion.tsx`, shown when the settings
  message says `openCode`): approvals and forms, OpenCode's plan (its todos), the model picker, context use with
  automatic handoff, MCP onboarding, and buttons into Light Code's settings tabs.
- **Following OpenCode** (`opencode/link.ts`, `opencode/server.ts`): the host attaches to the chat's OpenCode server
  once Fire Code says which port (`{"type":"opencode","op":"attach","port"}` on the control line) and follows `/event`,
  reconnecting. The current session is a busy root session, else the newest root - never a sub-agent's.
- **Messages to "the agent"** (monitoring's Start a chat, another codebase's agent, a scheduled job, an agentic issue)
  go into OpenCode's session with `prompt_async` (`deliverToOpenCode`); prefills go to `/tui/append-prompt`. The answer
  is read back from the session's messages (`conversationForAnswer`).
- **Model choice**: `openCode.profileId` / `openCode.model` (config, per project, shared under workspace sections).
  The layer lists each profile's models (cached ten minutes, `MAX_LISTED_MODELS` 300) and sets `model`. A change -
  or a provider added, edited or given a key, seen by watching the user config and a 15-second check - rebuilds the
  layer: `/instance/dispose` reloads it, or OpenCode is restarted with `-m provider/model -s session` when its
  environment changed (a new key) or the model did. Never while a reply is running; then it waits for idle.
  `safe_args` in Rust accepts only `-m`/`-s` pairs with safe values.
  **`-m` alone does not switch a running chat** (reported 2026-12-10, found in OpenCode 1.19.6's own code): when its
  TUI opens a session it sets the model from that session's last user message, overriding `-m`. So before the
  restart `OpenCodeLink.chooseModel` posts a silent message (`noReply`, a synthetic text part, which the TUI hides)
  carrying the new model, and calls v2 `switchModel` too. A new chat has no session, and `-m` is enough there.
- **Fire Code's own setup** (`edition::fire_code_root`): when Fire Code is installed (its `vault.key` exists), Fire
  Open Code uses its vault and secrets, bucket mirrors and per-codebase folders, so keys, skills, Python tools
  (approvals included), instructions and memory are one set. `FIRE_OPEN_CODE_OWN_VAULT=1` keeps them apart. "Use my
  Fire Code codebases" (`ImportFireCode`) links its codebases' settings files and records `fire_code` on each, so
  their per-codebase folders are Fire Code's.
- **MCP onboarding** (`opencode/mcpSources.ts`): servers found in the VS Code extension's config, VS Code's
  `mcp.json`, Claude Desktop, Fire Code and Fire Open Code codebases and the Node host; the ticked ones are saved to
  `mcpServers` and reach OpenCode through the layer. A name already used is never replaced.
- **Observers**: OpenCode's steps (user text, assistant text, completed and failed tool parts) become observer events;
  notes go back with `noReply` so OpenCode is not asked to answer them.
- **Automatic handoff** (the watcher): at 80% of the window, once per session, after the session goes idle.
- **Native approvals are not possible on 1.19.6**, measured: a permission created through the v2 API is answered
  `allow` at once and the v1 TUI does not list it. So approvals stay in the panel, which opens by itself, plus a
  toast in OpenCode's TUI (`/tui/show-toast`) saying where.
- **Why MCP and not an OpenCode plugin** (asked): any configured plugin made OpenCode's start wait about two minutes
  with nothing on screen, and our tools need the host's secrets, approval gate and Python and Rust helpers, which live
  in our process. A plugin would have to talk to the host anyway.
- **Branches copy `.idea`** as well as `.vscode` (without `workspace.xml` and `shelf`, which are one checkout's).
- **JetBrains debug reading**: the plugin's `LightCodeDebugRelay` serves its debugger on 127.0.0.1 with a token,
  recorded in `%LOCALAPPDATA%\light-code\ide-debug`; `createRelayDebugReader` asks VS Code windows and IDEs.

Measured OpenCode 1.19.6 endpoints used: `/instance/dispose`, `/session`, `/session/status`,
`/session/{id}/message`, `/session/{id}/todo`, `/session/{id}/prompt_async` (`noReply`, `model`),
`/tui/select-session`, `/tui/append-prompt`, `/tui/show-toast`, `/config/providers` (`limit.context`),
`/event`.

## Phases
1. Tool server, relay, layer, `--cli`. **Done.**
2. Edition, terminal tabs, side panel, package. **Done** (verified in a running window).
3. Settings feeding the layer, model picker, Fire Code sharing and import. **Done** (2026-12-10).
4. Approval polish: notification, TUI toast. **Done.**
5. Observers, automatic handoff, plans panel, messages to the agent over the session API. **Done.**
6. `.idea` copying, JetBrains debug reading, `http_request`. **Done**; monitoring and acceptance tests in this
   edition still to be checked in a running window.

**OpenCode 1.19.6 is installed on the development machine** (`npm i -g opencode-ai`; npm skipped its postinstall and
it runs regardless) - test against it.

Sources: opencode.ai docs, [config](https://opencode.ai/docs/config/), [server](https://opencode.ai/docs/server/).

## OpenCode 2 (2026-12-10)

Reported: after upgrading to OpenCode 2.5.1 Fire Open Code no longer worked, and pointing `FIRE_OPEN_CODE_OPENCODE` at
npm's `opencode.cmd` gave "OpenCode could not be started (windows error 193)". 1.x (1.14.19 at the office, 1.19.6
here) must keep working. Measured against 2.5.1's `/openapi.json` and a live session:

- **Package and program**: 2.x is npm's `@opencode/cli` (`node_modules\@opencode\cli\bin\opencode.exe`), not
  `opencode-ai`. Finding OpenCode now reads the program out of npm's launcher (`.cmd`, `.ps1`, extensionless) for
  any package (`pty::resolve_opencode`, `opencodeCli.ts` `resolveOpenCode`), so a launcher - error 193, a .cmd is not
  a program - or its folder works. Settings → OpenCode (Fire Open Code only) chooses it with Browse; stored in
  `Settings.opencode_program`, passed to each host as `FIRE_OPEN_CODE_OPENCODE` and, when changed, sent to running
  hosts (`op: program`), which start OpenCode again on it. Machine-specific, so not in setup export.
- **Starting it**: 2.x has no `--port` and no `-m`. Its TUI talks to a background service (`opencode service`) or,
  with `--server URL`, to any server. That service is the user's and would not see our layer, so each tab starts its
  own hidden `opencode serve --hostname 127.0.0.1 --port N` (in the host's job, output in `opencode-server.log`) with
  the layer's environment plus `OPENCODE_PASSWORD` (random per host), waits for it on a thread, then runs the TUI with
  `--server http://127.0.0.1:N` (and `-s session`). The server answers only Basic `opencode:<password>`. `--cli`
  does the same in `opencodeCli.ts` (`startPrivateServer`, stopped when OpenCode exits) - `--standalone` did not
  apply `OPENCODE_CONFIG`. **OpenCode 2 lists an MCP server only once it has started connecting it**: the first
  `/api/mcp` answers `[]`, then `pending`, then connected or failed. `--cli` waits for every server to settle (30 s
  at most) before running the subcommand, or `mcp list` says none are configured. The host learns the major version from
  `opencode --version` (`openCodeApiOf`) and says `api: 2` on its ready line.
- **The API**: everything is under `/api`, answers are `{ data }`, every call carries `location[directory]`.
  `OpenCodeServer` has a v2 mode and `opencode/v2.ts` converts 2.x's sessions, messages (newest first, typed
  `user`/`synthetic`/`assistant`/`model-switched`...) and step events (`session.execution.*`, `session.step.ended`
  with tokens, `session.text.ended`, `session.tool.success`...) into the 1.x shapes, so the link, handoff, agentic
  workspace and observers are unchanged. A silent note is `/synthetic` with `resume: false`. Sessions carry their own
  model (`/api/session/{id}/model`), so the panel's model switch needs no restart note.
- **Not in 2.x**: no to-do tool (the plan panel is empty); the TUI cannot be driven over HTTP (no select-session,
  append-prompt, toast) - a new session for agentic work restarts the screen on it (`onSessionOpened`), and "put
  this in the message box" says it cannot.
- Verified against a live 2.5.1 server: health, sessions, busy/idle, a prompt with a tool call (steps, text, tokens per
  step), stored messages, silent note, context window, reload. **The TUI launch in a Fire Open Code tab is checked by the
  smoke test only.**

## Named firecode (Fire Open Code 0.3.1, 2026-12-10)

Asked for: OpenCode should see Fire Code, not Light Code. The MCP server is `firecode` (`OPENCODE_SERVER_NAME`), so
its tools are `firecode_search_docs`, `firecode_call_tool` and so on; `light_code_help` is shown as `firecode_help`
(`openCodeToolName` / `toolNameFromOpenCode` in `opencode/surface.ts`, applied only by the relay and the layer's
permissions - inside the host every tool keeps its name). Provider profiles are `firecode-<profile>`. A session saved
under an old `lightcode-` provider is moved onto the chosen model once the host has read it
(`moveSessionOffOldProviderNames`). The project folder `.lightcode` is unchanged: VS Code's Light Code reads it too.
Earlier notes in this file that say `lightcode` describe the releases before 0.3.1.

## Other codebases and files outside the project (Fire Open Code 0.3.2, 2026-12-10)

Asked for: cross-reference other codebases as Fire Code does, and read freely outside the workspace, Windows shares
included. OpenCode reads with its own tools, so this is OpenCode permission rules (`fileReachPermissions` in
`opencode/config.ts`, only while `services.fileReach === 'anywhere'`; `--cli` passes `--reach-anywhere`):
`external_directory: allow`; `edit` asks for `?:/*` and `/*`; `read` and `edit` deny Fire Code's floor
(`fs/reach.ts`: key and sign-in folders, credential file names and extensions) and `edit` denies Windows and program
folders. **Measured on OpenCode 2.5.1** (scratch probe, a real model): `external_directory` covers reads and writes
alike, which is why the asking moves to `edit`; a file inside the project reaches the `edit` rules by its relative
path even when the model wrote it in full, so full-path rules never touch the project and the user's own rules apply
there; shares arrive as `//server/share/...`; the last matching rule wins. Read outside, read a share: no prompt.
Read under `.ssh`: refused. Write outside or to a share: asks. Write inside: no prompt.

The instructions file (`openCodeInstructions`, now built per session by the bridge and written by the host) names
the other codebases (`services.siblings`) and hub codebases (`siblingHubs`, via `hub_browse`), says to read them by
full path and to ask their agent with `ask_codebase_agent` through `firecode_call_tool` instead of editing there.
OpenCode's `@` picker is its own, so `@name:path` does not exist under OpenCode.

**Never run an older OpenCode against the user's data folder**: OpenCode 1.14.19 started on a machine whose
`~/.local/share/opencode` OpenCode 2 had migrated fails creating its tables. Test old versions with their own
`XDG_DATA_HOME`/`XDG_CONFIG_HOME`/`XDG_STATE_HOME`/`XDG_CACHE_HOME`.

## Pasting, pictures, MCP start-up and the icon (Fire Open Code 0.3.2, 2026-12-10)

Reported: nothing could be pasted, typing felt odd, a tab did not fill the window after switching codebase, local
Python FastMCP servers connected in the MCP tab and failed under OpenCode, the panel still said Light Code; then
"I should be able to paste images too ... if the model doesn't support images, the vision model has to be used".

- **Paste and copy** (`ui/opencode.js`): xterm.js turns Ctrl+V into ^V and swallows it, so Ctrl+V, Ctrl+Shift+V and
  Shift+Insert are handed back to the browser, whose paste xterm turns into a bracketed paste. Ctrl+C copies when text
  is selected (else it is ^C, as in a terminal); right-click copies a selection or pastes.
- **Pictures**: a pasted image is never sent as bytes into the terminal. The tab asks its chat page
  (`ask: 'opencodePasteImage'`, the `pendingAsks` path), the host saves it with the other dropped images
  (`handleOpenCodePasteImage`, a read root) and answers with the path, which is pasted into OpenCode's box - OpenCode
  1.x and 2.x attach a pasted image path themselves. When the session's model is one of ours and its capabilities say
  no images, and a vision model is set, the paste is `[pasted picture: <path> - ...look_at_image]`, and `look_at_image`
  is registered for OpenCode whenever a vision model is set. A model from the user's own OpenCode providers is not
  judged (we do not know it); the path is pasted.
- **Fill and focus**: a tab is refitted (`resize(true)`) when it is shown and when its terminal starts, and focused
  only when the shown tab changes, so typing is not pulled away by state updates.
- **MCP parity** (`toOpenCodeMcp`): arguments go through `stdioCommandLine` as for Fire Code's own MCP client; a
  working folder is honoured through `--mcp-run <folder> -- program` (1.x has no `cwd`; cross-spawn, so `.cmd`
  launchers start); the timeout is the server's own, else `tools.timeoutSeconds`, else 60 s - OpenCode's default is
  5 s, which a Python server importing its libraries often misses. `apps/host/src/mcpRun.test.ts` runs the bundle
  (the first version read the program from the arguments before `--`, which never hold it).
- **Fire Code everywhere it is shown**: the panel header and companion say Fire Code in this edition.
- **Icon**: `assets/open-code.svg` (black tile, orange edge, orange brackets around a flame). The exe icon is compiled
  in, so `build-open.mjs` builds the exe a second time with `FIRE_ICON=open-code` into `target/open` (`app-open.rc`);
  the window and taskbar use `OPEN_CODE_ICON_PNG` and `shell.js` draws `OPEN_CODE_ICON`.
- `apps/sun/native/ui/opencode.test.ts` runs `shell.js` and `opencode.js` together in jsdom with a fake xterm.

## One copy of each MCP server, lazy codebases, one panel, OpenCode's colours (Fire Open Code 0.3.4, 2026-12-10)

Reported: Python MCP servers in a venv failed under OpenCode (`httpx.InvalidURL`, a proxy URL with its password in it)
while the same servers were connected in the MCP tab; every codebase started at launch; putting one to sleep woke
them all again; a panel per chat; a grey that was not OpenCode's.

- **OpenCode no longer starts MCP servers.** `relayedOpenCodeMcp` gives OpenCode one entry per server:
  `--opencode-mcp --mcp-server <name>` (`connectRelayedServer`, apps/host). The relay waits for the server's state in
  Light Code (`/api/opencode/mcp`, `McpRegistry.relayView`, which starts an idle one) for up to 110 s and then serves
  its tools, or exits with Light Code's reason (failed, switched off, unknown). Calls go to Light Code's own
  connection (`/api/opencode/mcp/call`, `callRelayed`: Never and deny rules apply). One process, one state. Two copies
  had caused both failures: a server holding a file, port or lock failed as the second copy, and OpenCode passed its
  whole environment (HTTP_PROXY with a password) where Light Code passes a minimal one. No MCP secret reaches
  OpenCode's environment any more. Add-on servers now reach OpenCode too. `toOpenCodeMcp` is kept but no longer used
  by the layer.
- **Codebases start when opened** (`start_on_launch` skips the recent ones, `wake_for_schedules` returns early in this
  edition). Fire Code runs Light Code's schedules for the shared codebases.
- **Sleep (both editions)**: `schedule_wake_due` wakes a codebase for one schedule state at most every 30 minutes.
  An unarmed or stuck-overdue schedule in a settings file shared by several codebases woke them all every 15 s.
- **One Light Code panel** (`opencode.js` `setSideOpen`): one open/closed state for every tab, remembered; each chat's
  page stays in its own tab, so switching reloads nothing. It still opens itself for an approval (`opencodeApproval`).
- **OpenCode's colours in dark**: `:root.open-code.dark` in shell.css and `[data-palette='opencode']` in the host's
  client.css (sent as `palette` in the appearance message), from OpenCode's default theme read out of its binary.
  The accent is OpenCode's `#fab283` in dark; light mode keeps Fire Code's look.

## Skills and tools the Light Code way, OpenCode 2's colours, a steady cursor, --cli behind a proxy (Fire Open Code 0.3.5, 2026-12-11)

- **Skills are found, not listed.** The layer no longer gives OpenCode `skills.paths` and sets `permission.skill: deny`:
  OpenCode's `skill` tool lists every skill it can see in its own description, which is the prompt cost Light Code's
  dispatcher avoids. The agent finds skills with `firecode_search_docs` and reads the file it names (instructions in
  `openCodeInstructions`). Reading is allowed for every skill folder, after the reach refusals
  (`readableFolderRules`) - bucket and team copies live in Fire Code's data folder, which the reach floor refuses.
- **The user's own OpenCode skills** (`opencode/skillFolders.ts`: `.opencode/skill(s)`, `.claude/skills`,
  `.agents/skills` in the project and home, `XDG_CONFIG_HOME/opencode/skill(s)`) join Light Code's skill search path
  as read-only extras **only under Fire Open Code** (`services.openCode`), so they are indexed and found like any
  skill. In `readOnlySkillDirs`: never published to the team pool, never saved over; the team-repository push and
  bucket uploads use their own folder lists and never include them.
- **Creating**: skills through `write_skill`, Python tools through `create_python_tool`, both via `firecode_call_tool`;
  every skill and tool folder refuses OpenCode's own `edit`/`write` (`protectedFolderRules`, full path and, inside
  the project, relative). Settings → Skills → **Your OpenCode skills** copies them in (`adoptOpenCodeSkills`, 'me' to
  the personal folder or 'team' to the save folder + Publish bucket + team repository sync) with the folder
  migration's copier: originals untouched, nothing replaced, every name shown first. Node, not Rust: it is a handful
  of files, and the copier already exists and is tested.
- **Colours** measured from OpenCode 2.5's own screen output (`fire-opencode --cli` run in isolation): background
  #080808, panels #202020/#262626, borders #464646, text #ffffff, muted #808080, accent #7699fe - not its 1.x theme.
  `.oc-v1` (from `opencodeProgram`'s version) keeps the 1.x palette; the panel gets `palette: opencode | opencode1`.
- **Cursor flicker**: OpenCode hides and shows the cursor around every redraw; `steadyCursor` holds a hide until the
  output burst has been drawn (60 ms) and drops it when a show follows. `cursorBlink: false`.
- **--cli `UnknownError ... effect.tryPromise`**: reproduced as working here; the office difference is HTTP_PROXY in
  the terminal. `loopbackNoProxy` puts 127.0.0.1, localhost and ::1 into NO_PROXY/no_proxy for OpenCode (window and
  --cli), keeping the user's entries.
- **Codebases waking or sleeping together** (reported, not reproduced: this machine's Fire Open Code has one
  codebase): every `start` and `stop` writes `lifecycle.log` with the caller's file and line (`#[track_caller]`) and
  the tab on screen. Read it before changing anything here.

## The tab's own codebase, OpenCode's web page, a patient firecode (Fire Open Code 0.3.6, 2026-12-11)

- **"Which codebase are you on?"** Reported: tab 7 answered codebase 1. Each tab's instructions listed the *other*
  codebases (codebase-1 first) and never this one, so the model picked the first folder it saw. `openCodeInstructions`
  takes `current` and says it first; the list of others says they are not the one you are in. Light Code's own prompt
  for a Fire Code chat says the same before its sibling list.
- **Codebases starting and sleeping together.** Driven in an isolated Fire Open Code 0.3.5 (`FIRE_OPEN_CODE_HOME`,
  private `XDG_*`, three codebases, WebView2 driven over `--remote-debugging-port`): clicking codebase 2 started only
  codebase 2, and sleeping it slept only it (`lifecycle.log`). Up to 0.3.4 the schedule wake woke every codebase sharing
  a schedule and the "two idle minutes after a schedule wake" rule slept them together; 0.3.5 wakes nothing for
  schedules in this edition.
- **Measured on OpenCode 2.5.1**: two `opencode serve` started at the same moment on a fresh database - the second dies
  on a migration ("CREATE TABLE account_state"). Not reachable now that a codebase starts only when opened; worth
  remembering before anything starts several tabs at once.
- **OpenCode's web page in the tab.** `opencode serve` is also OpenCode's web server; every asset comes from it (checked:
  no remote script). The page loads without the password and its API needs it; the app reads `?auth_token=` (base64 of
  `opencode:<password>`, as its pairing links carry it) and removes it from the address. A conversation opens at
  `/server/<base64url of http://127.0.0.1:port>/session/<id>`. The tab's **Web** button sends `openCodeWeb`; Rust asks the
  host (`op: web`), the host returns the path for the current session (creating one in this folder if there is none, so
  the page never opens on another folder's), and Rust adds port and token (`web_url`, path checked by `web_path_ok`).
  The frame sits after the chat page's in the pane: the shell finds the chat page as the pane's first frame. Choice
  remembered (`fire-open-code:view`). Not `opencode pair` - it offers OpenTunnel remote access, which we never want.
- **firecode failing until a retry.** The `firecode` entry had no `timeout`, so OpenCode's few-second default applied;
  the relay is Node loading the host bundle and the first list waits for the host's start-up. It now has
  `RELAYED_MCP_TIMEOUT_MS`, and the relay asks again while the host answers 503 or not at all (100 s); a 401 still fails
  at once.

## Web by default, one look everywhere (Fire Open Code 0.3.7, 2026-12-11)

- **Web is the default view** (`preferredView`: web unless `fire-open-code:view` is `terminal`). OpenCode 1.x answers
  `unsupported` and the tab shows the terminal without changing the preference.
- **One accent and mode for the window, the Light Code panel and OpenCode's web page.** 0.3.6 and earlier forced
  OpenCode's blue in dark and kept Fire Code's accent in light, and the panel's palette hard-coded the blue for its
  buttons - the accent changed with the mode. Now the chosen accent (or the codebase's own) applies everywhere; the
  panel palettes (`client.css`, OpenCode 2 light and dark) take `--lc-accent` for buttons and focus; new installs start
  in OpenCode's blue (`state.rs`, `#3b5cf6`; peach for 1.x when unset in the shell).
- **The web page's theme**: `ui/opencode-web-theme.js`, run by WebView2 in every frame of the main window
  (`with_initialization_script_for_main_only(.., false)`, Fire Open Code only), acts only in a frame on 127.0.0.1 named
  `fire-open-code-theme:{scheme, accent}` by opencode.js. It writes `opencode-color-scheme` / `opencode-theme-id` into
  the page's storage before the page's own preload reads them, and sets the accent variables (`--v2-*-accent*`) inline
  on the root element, `important`, re-applied by a MutationObserver because the page rewrites that style after start.
  Accent changes are posted (origin-checked); a mode change opens a **new frame** from the signed-in address: the page
  reads its mode once, keeps the frame name it started with, and a plain reload lands on "Connect to a server" because
  the `auth_token` is gone from its address.
- OpenCode's terminal (TUI) keeps its own theme: a custom TUI theme needs files in the user's OpenCode folders, which we
  never write.
- **Fire Code's chat tabs are the tabs.** The frame script hides OpenCode's title bar (`header[data-slot="titlebar-v2"]`:
  Home, Search sessions, Automations, its conversation tabs, New session) with a constructed stylesheet (the page's
  start-up replaces style elements in its head); the Terminal / Light Code buttons get a 44 px strip above the page,
  themed like the window. Each chat owns one conversation (`opencode-conversation.json` in its storage folder): kept,
  else the one worked in through its own OpenCode (`OpenCodeLink.workedHere`), else - first chat only - the folder's
  latest, else a new one. Chats on one folder share OpenCode's history, so "the latest" alone gave a new chat another
  chat's conversation.

## Dark matches the window (Fire Open Code 0.3.11, 2026-12-12)

OpenCode's web page draws itself in `--v2-background-bg-base` (#161616 in dark) on a ground of `bg-deep` (#080808), which is
the window's colour: beside the sidebar it was a grey card with a black strip. The frame script sets bg-base to the window's
colour (message box, bubbles and lists keep their own raised greys) - **reversed in 0.3.12**: near-black everywhere was too dark, so the window
and the panel take the page's #161616 instead (`shell.css`, `client.css`) and bg-deep with it - and removes the padding of the element whose class
names `--shell-inline-inset` - it sets that variable itself, so setting it on `:root` in 0.3.9 left 8 px.

## Lists for `#` and `@`, and pictures to take away (Fire Open Code 0.3.10, 2026-12-12)

- **The white line** across messages was OpenCode's `.session-header-fade`, which faded them out under the header 0.3.9
  made clear. Hidden; the header's own buttons get a background, since messages now pass under them.
- **`#role` and `@codebase:` are listed as they are typed** (reported: typed they worked, but nothing was offered). The frame
  script reads the word at the caret, asks the window (`fireOpenCodeSuggest`), which asks the chat's page
  (`opencodeSuggest`), which uses the same two messages as Light Code's own box (`openCodeSuggestions.ts`). OpenCode's
  own `@` list stays: ours stands above it and the arrow keys cross between them; inside `@name:` OpenCode's is hidden, as
  it can only offer this codebase. Keys are taken in the capture phase, so an Enter that chooses never sends. Known names
  are painted with the CSS Highlight API - the box's content is never touched.
- **Copy image / PNG / SVG over a drawn diagram.** OpenCode's SVG takes its colours from variables; each is written out as
  its value (the drawing's light ones, on white) because Word and Inkscape do not read `var()`. Saved through the window's
  `saveFile`. A floating bar, not buttons inside the block, which OpenCode's renderer owns. Its buttons are
  `all:unset` first (0.3.13): OpenCode styles every `button` on the page, which drew them large.
- **`save_picture`** (core, every product): a chart or diagram spec to a file. SVG in core (`charts/svg.ts`,
  `diagrams/svg.ts`); a PNG is drawn by the open chat page (`rasterizeSvg` / `rasterizedSvg`).

## The whole tab, faster new chats, importing an OpenCode setup (Fire Open Code 0.3.9, 2026-12-12)

- **Codebases that opened together.** `state::new_id` was the millisecond and the process id, so codebases added in one
  loop (Use my Fire Code codebases, a setup import) shared an id and every lookup found the first. It has a counter now,
  and `separate_shared_ids` gives each of them its own id at start. Chats made under the shared id stay with the first.
- **No gap, no strip, full width.** The frame script removes the page's margins, card corners and the folder and
  conversation name, and sets `--container-session: none` (unless OpenCode's width is "focused"). Our three buttons lie
  over the page's top right (`.oc-buttons`); the page's own icons stop short of them (`--session-header-inset-end`).
- **New chats.** Measured: 3.6-5.8 s to a page, most of it the host starting, OpenCode's server starting and a terminal
  nobody was looking at. The terminal (2.x) starts when first looked at (`ptyOpen`; host op `terminal`), and one chat is
  kept ready for the codebase on screen (`spare.rs`, `Settings.warm_chat`, needs 3 GB free, dropped two minutes after
  moving to another codebase). Fire Code has it too since 0.137.0, with the chat's page loaded in a hidden pane
  (`spare` message), so + only shows it. Not the page here: it would open a conversation in the person's OpenCode that
  nobody asked for. **One server for every chat was looked at and not taken**: the server's tool connections
  belong to the chat that started it, so closing that chat would end the tools, approvals and settings of the others.
- **Enter sends.** OpenCode swaps Enter and Shift+Enter when `(hover: none) and (pointer: coarse)` matches; the frame
  script answers no to exactly that query, and resends an `insertParagraph` as Enter.
- **Sounds.** Muting stops `Audio` elements that are not in the document. OpenCode's preferences (`settings.v3`, its
  language) are handed to the window and given back to the next page: each server has a new port, so a page's storage was
  lost at every start. A mode change is now told to the running page (a `storage` event) instead of opening a new one.
- **Pictures in the web page.** The page attached a pasted picture itself, so a model that cannot see them failed on it and
  the vision model was never used. The frame script holds paste, drop and attach, sends each picture with the model name on
  the composer's button to the window, the chat's page and its host; `openCodeModelSees` decides (`opencode/vision.ts`).
  Seen: the same event is given to the page again. Not seen: saved, and the box gets the `look_at_image` line.
- **Highlighted words.** Inline code, quotes and table headings take Fire Code's accent styling (the frame script's sheet),
  and the instructions ask for names in backticks and the finding in bold.
- **`#role` and `@codebase:`** are told to OpenCode in its instructions, with the specialists that can answer.
- **Import from OpenCode** (`opencode/importSetup.ts`, `settings/OpenCodeImport.tsx`; in every product): adds only. The
  panel is told where a key is, never the key; OpenCode 2's credential database is not read.

## Buttons, plans, notes, one conversation per chat, less memory (Fire Open Code 0.3.14, 2026-12-13)

Reported together: the codebase sidebar vanished after the panel button; wanted icon buttons for new session, handoff and
strategy; whether the agent plans here; the Anti Hallucinator's comments were nowhere; chat 1 showed chat 2's
conversation; 27 GB with three chats; pasted pictures had become a line of text.

- **The sidebar.** The panel's strategy editor set the shell's full-window `strategy-focus` and closing the panel left
  it set. In this edition the shell ignores that message, opening the panel clears the class, and Strategy opens in its own
  window: a second WebView2 window (`main.rs` `open_strategy_window`) on the chat's host page with `?view=strategy`, which
  joins the session as an **extra viewer** (`server.ts` `Connection` extras: every frame goes to it too, nothing is
  replayed to it, the chat page keeps its stream). Its "Ask the agent why" comes back through wry's ipc to the tab and is
  typed into OpenCode's box (`fireOpenCodePrefill`). Only an address on the chat's own loopback origin is opened.
- **Buttons** are icons (`OC_ICONS`): new session (`OpenCodeLink.newSession`, host `openCodeNewSession`), handoff, strategy,
  then sound, web/terminal and the panel. New session and handoff are disabled, with the reason, while OpenCode replies.
- **Plans.** OpenCode never sees our system prompt, so the plan and the strategy in use are delivered as silent notes
  (`openCodePlanNote`, `openCodeStrategyNote`, `noReply`) whenever either changes, and with a new session or handoff (in
  the handoff's own message, not a second one mid-reply). The instructions name `update_plan` and `plan_progress`, and say
  notes starting `[Fire Code plan` / `[Fire Code strategy` are not requests. `isOpenCodePlanNote` keeps them out of the
  user's words (http_request hosts). The panel's **Plan** section writes or changes the plan; OpenCode's todos are listed
  separately.
- **Anti Hallucinator notes** were delivered to OpenCode and never shown. `flushOpenCodeNotes` posts each as
  `observerNote`; the panel lists them, the page tells the window, and the panel button gets a dot until opened.
- **One conversation per chat.** The first chat fell back to "the codebase's latest conversation", which was another
  chat's. `opencode-conversations.json` in the codebase folder records which chat owns which conversation; a chat keeps
  its own only while no other chat owns it (an extra chat may take the first chat's, which then starts a new one), and
  otherwise starts a new conversation. Never "the latest".
- **Memory.** Measured on this machine with two chats: about 3.3 GB (each host ~380 MB, each OpenCode server 200-550 MB,
  WebView2 ~450 MB, MCP servers, and one relay per MCP server at ~97 MB each). The 27 GB was not reproduced. Two savings:
  the relay is its own bundle (`apps/host` `dist/relay.cjs`, 650 KB, `@light-code/core/relay`), measured 156 MB → 47 MB a
  process; and OpenCode's web page in a chat out of sight and idle for `unloadMinutes` is let go
  (`parkIdleWebPages`) and loaded at the same address when shown. Found doing it: once the shell had let go of a chat's own
  page, "the pane's first frame" was OpenCode's, and showing the tab again replaced OpenCode's page with the chat's.
  Every shell lookup of the chat's page now skips `[data-oc-web]`.
- **Thumbnails.** The pasted-picture line is `[pasted picture: <path>]`; the frame script keeps a small thumbnail of each
  picture it sent (`fire-open-code:thumbs`, newest 40) and shows it under the message and above the box, muting the line.
- **Skills in OpenCode's list** are OpenCode's own (`.opencode`, `.claude`, `.agents`); Light Code's are found with
  `firecode_search_docs` and are deliberately not listed there (the prompt cost the dispatcher avoids).

## The handoff button shows its work (Fire Open Code 0.3.15, 2026-12-13)

Reported: the handoff button opened the Fire Code panel and seemed to do nothing. It did hand off, out of sight: the new
conversation was opened in OpenCode 2 only by restarting OpenCode, and the restart waits for the reply the handoff's
first message had just started. Now the host names the new conversation to the window at once (`onConversationChange`
-> a `web` line -> `opencodeWeb`), for New session too, so the page moves there while OpenCode replies; the restart (for
the terminal screen) still follows when it is idle. The button no longer opens the panel: the page forwards
`handoffProgress` and the tab shows it over OpenCode (`__oc.handoff`), with Cancel (`cancelHandoff`). The panel button
draws Fire Open Code's mark (brackets and a flame) instead of a window outline.

The tab notices are cards in the window's colours since 0.3.16 (reported: the handoff line was drawn with no background over
OpenCode's page): progress about the conversation sits under the buttons with a spinner (`showNotice` `{ busy, top }`),
and OpenCode starting stays centred.
A **Files** button (folder icon) joined the row in 0.3.16: it opens the panel with the same Files list as the chat
header's (`ArtifactsPanel`, asked for as `showFiles` -> `lc-show-files`), and Mention there sends `opencodeMention` to the
window, which types `@path` into that chat's OpenCode box.

## Lighter (Fire Open Code 0.3.17, Fire Code 0.142.0, host 0.243.0, 2026-12-14)

Reported: Fire Open Code used 8 GB with one chat in use; `opencode` in a terminal uses under 1 GB. Measured first, on a
scratch data folder with the reporting codebase's settings (two MCP servers): **42 processes, 2.4 GB at idle** for the
one chat and the hidden spare - per chat a host (~143 MB, 81 MB heap), an OpenCode server (375-615 MB), six relay
programs (~57 MB each), the MCP servers (an `npx` server keeps an extra 80 MB Node alive) and two browser pages; the
window's WebView2 ~360 MB once. The growth to 8 GB during use was not reproduced (it needs a model), but OpenCode's log
showed the cause most likely behind it:

- **OpenCode opened the project twice.** It keys a project by the folder's text, and the host sent `d:\...` (as saved)
  while OpenCode's own working folder came out `D:\...`: two instances in one server, so two of every MCP connection,
  file watcher and language server - the language servers are the large part during use. `openCodeFolder` (core
  `opencode/relayNames.ts`) and Rust `opencode_folder` give it one spelling (capital drive letter) everywhere: the host's
  `location[directory]`, `opencode serve`'s and the terminal's working folder, `--cli`.
- **No relay programs.** OpenCode reaches `firecode` and each MCP server over HTTP at the chat's host (`type: "remote"`,
  `url: {env:LIGHTCODE_TOOLS_URL}/api/opencode/mcp-http[/<name>]`, token header from its environment, `oauth: false`).
  `apps/host/src/opencodeMcpHttp.ts` answers with the same handlers the relay ran (`opencodeRelay.ts` now has a
  `RelayBackend`: HTTP for the program, the session's own functions in the host), stateless Streamable HTTP with JSON
  answers; the SDK's web-standard transport, not its Node wrapper (which loads `@hono/node-server`, which replaces Node's
  global Request/Response by default). Verified with real OpenCode 2.5.1: `mcp list` shows all three connected.
  **Found doing it:** `/api/opencode/call` cancelled every call at once - it listened to the request's `close`, which
  Node emits as soon as the body is read. Both routes listen to the response's now.
- **One copy of each MCP server for the whole window** (core `mcp/broker.ts`, `platform/node/mcpBrokerPipe.ts`, Rust
  `keeper.rs`): `relay.cjs --mcp-keeper <pipe>`, started with the first chat in a job of its own (ends with the window,
  not with a chat). Hosts get the pipe and a token in the environment (removed at once); a stdio server is joined by its
  exact spec (program, arguments, folder - the host's working folder when none is set - and environment after secrets).
  The keeper answers `initialize` once, renumbers ids both ways (and cancellations), routes progress, answers `ping` and
  `roots/list`, sends other server requests to the last active host, broadcasts notifications and stderr (last 50 lines
  replayed), cancels a departed host's calls, stops a server unused for 10 minutes. Restart from one host restarts it for
  all (`restarted` -> the others reconnect). Every host still applies its own approvals, Never and deny rules.
  `McpConnection` now notices a dropped connection (`onClosed`); before, a server that died still showed connected.
- **Nothing ahead of time**: `warmChat`/`startRecent` became `keepChatReady`/`startAtLaunch`, off, so every install
  starts light once.
- **`--codebase-dir` never reached the session** (server.ts neither declared nor forwarded it): each chat kept its own
  checkpoints, venv, MCP tool cache and codebase instructions. Forwarded now.
- **`fire-opencode --cli` uses the window's setup**: the launcher asks `fire-opencode.exe --cli-spec <folder>` (Rust
  `cli.rs`, before the single-instance check), which prints the codebase's launch as one JSON line - settings file,
  shared secrets and credentials, codebase folder, approvals, siblings, Settings' environment - and the vault key, which
  goes to the host as `LIGHT_CODE_SECRETS_KEY` (`--secrets-key-env`, removed before anything starts; stdin is OpenCode's
  terminal there). A folder that is no codebase gets the old settings of its own, said in one line. The CLI does not
  join the window's keeper.

Not done: the Light Code panel page is still loaded for the chat on screen while the panel is closed (~80 MB); one
OpenCode server and one host per chat remain, because OpenCode tells an MCP server nothing about which session calls it.

## Header buttons measured (Fire Open Code 0.3.18, 2026-12-15)

Reported: the window's buttons at the top right lay over OpenCode's own header icons. The page kept a fixed 214 px clear
for them (`--session-header-inset-end`), and the row had grown to seven buttons since. `opencode.js` now measures the row
(`theme.inset` = its width + 28) and sends it with the theme, again whenever the row changes size (a `ResizeObserver`);
the frame script sets `--fire-buttons-inset`, which the header rules use (260 px until the first measurement).
`opencode-web-theme.test.ts` pins it.

## Fire Code's chats, fonts, a quiet panel (Fire Open Code 0.3.19, Fire Code 0.143.0, host 0.244.0, 2026-12-15)

- **Chat tabs come from Fire Code** (asked for). Adding a Fire Code codebase brings its chat tabs: the same names, and a
  branch chat's folder when it is still there (`merge_fire_code_chats` in `opencode_app.rs`; numbered after every chat
  folder this codebase has used). Codebases added earlier get them once, at the next start (`Settings.fire_code_chats`
  records which); "Add Fire Code's chats" in the codebase menu brings later ones. The conversations do not come - they
  are Light Code's history, which OpenCode cannot load - so each tab starts a fresh OpenCode conversation.
- **Fonts reach OpenCode's page.** The size and families chosen in any chat's Appearance tab go with the theme
  (`theme.font`) as `--oc-font-sans`/`--oc-font-mono`. A value cleared is taken off again (`painted`). The size: see
  0.3.20 below (setting the page's base size zoomed it).
- **No Anti Hallucinator notes on screen** (asked for): OpenCode is given them; the panel section and the button's dot
  are gone.
- **Memory**: the sidebar's total is `host::tree_memory` - Fire Code and every process under it (WebView2 pages, hosts,
  OpenCode, the MCP keeper), private working set as Task Manager's Memory column. It counted only the chats' jobs, so
  closing the window freed about a gigabyte more than it showed (reported: 3 GB shown, 4 GB freed).

## Text size without zoom (Fire Open Code 0.3.20, Fire Code 0.144.0, 2026-12-16)

- Reported: changing the font size in Fire Open Code looked like zooming. Measured on OpenCode 2.5's served CSS (a
  private `opencode serve` with its own XDG folders): text is in pixels (76 rules at `font-size:13px`, `--font-size-base:
  14px`, line heights in px) and spacing is in rem (`--spacing:.25rem`). Changing the root size grew spacing and icons
  and left most text alone.
- The frame script now scales every `font-size`, `line-height`, `--font-size*`, `--line-height*` and `--*-font-size`
  given in pixels in the page's own stylesheets by size / 13, always from OpenCode's value (kept in a `WeakMap` per
  declaration) so going back restores it exactly. Sheets that arrive later (OpenCode loads parts lazily) are scaled
  when a `<link>`/`<style>` is added or loads. The root size is no longer touched. Our own constructed sheet is not in
  `document.styleSheets`, so it is left alone.
