# Fire Code

Every codebase you work on, in one Windows window — each with its own
[Light Code](https://github.com/chosengenerationdev/light-code) agent, all working at the same time.

- **A sidebar of codebases.** Add any folder on your machine. Switch with a click, `Ctrl+1…9`, or
  `Ctrl+K` and a few letters. Hide the sidebar with `Ctrl+B` for more room; a slim strip keeps
  every agent's status in view.
- **Agents keep working in the background.** Each codebase runs in its own process, so a long task
  in one never slows another, and switching away pauses nothing.
- **Your existing settings.** Point a codebase at the Light Code config it already has — the VS Code
  extension's, or the Node host's that IntelliJ and PyCharm use — and its providers, MCP servers,
  search connections and project settings apply in place. Or copy one, or start fresh.
- **Windows notifications** when a background agent finishes, needs your approval, or sends one
  with `notify` — including scheduled runs. Click one to jump to that chat.
- **JupyterHub folders**: Add codebase → On JupyterHub. Fast local search over a copy; edits saved back to the hub; code runs on the hub with `hub_run`, so hub-only libraries work.
- **See who is waiting for you**: a "!" on any codebase whose agent needs your approval, an answer or a form.
- **Refer to other codebases**: `@payments-api:src/app.py`, or just `@` and pick one; every agent knows the others.
- **Git changes at a glance**: +new ~modified −deleted on each codebase that git manages.
- **Schedules run on time even for sleeping codebases**: Fire Code wakes a codebase just before its job is due
  and lets it sleep again afterwards.
- **Idle codebases sleep** after a while to give memory back (never while working, waiting for you,
  or holding schedules), and wake in a moment when clicked.
- **Reach beyond the codebase**: agents read any drive or shared folder, and may write anywhere — asking
  you every time they write outside the codebase. Keys, passwords and Windows folders stay off-limits.
- **Fast, parallel file tools** written in Rust: find files across whole drives and shares, summarise a
  folder, spot duplicates, read many files at once, and work through huge logs and CSV or Excel files
  part by part — search, read any window, filter, group and total millions of rows in about a second.
- **Copy, move and zip** whole folders on every core — always asking first, with exactly what will be
  copied, moved, replaced or extracted.
- **Several chats per codebase**, each its own agent, safe to run side by side.
- **Reports in Fire Code**: Markdown and HTML reports from scheduled runs open in Fire Code's own viewer.
- **One environment for every agent**: a startup script (.cmd, .bat or .ps1), folders to put on PATH,
  and variables — plain values or saved credentials.
- **Monitoring**: a full-window dashboard of glowing tiles for the checks your agents set up — team and
  personal, a grid for each with filters and history, and Windows notifications at the levels you choose.
- **Several branches at once**: a chat on its own branch folder (git worktree), runnable and testable side by
  side; right-click its tab to open that branch in VS Code.
- **Agentic workspace — Jira as the agent's work queue**: right-click a codebase → Enable agentic workspace. People
  create Jira issues for the agent; the codebase's master chat assesses each against your project skill and asks you on
  a form — with the strategy for that kind of work (new, enhancement, bug fix, support) — before anything starts. Code
  work gets its own Bitbucket branch and its own chat tab, tests first, then a pull request; support questions are
  answered in the master chat. A board shows every issue and who it is waiting for, and the
  codebase's folder is kept up to date with origin while it is safe to move it.
- **Acceptance tests per chat**: a window listing every Gherkin feature file with its behave results - features,
  collapsible scenarios and steps, each with its status, the failing step's error, and the feature file with
  highlighting. Main runs every feature; a branch chat reuses main's results and re-runs only the features whose code
  it changed (mapped with coverage), so you see which features a change broke and exactly where. A bulk run
  finishes sooner: several features at once (longest first, `@serial` ones alone), **Run what's left** after a
  restart, and tests that cannot run for a technical reason go to the chat's agent to fix - the tests, never the
  application - and run again.
- **Alert feeds from OpenSearch**: alerts another process records in an index, shown on the monitoring dashboard and
  in a window of their own - HTML kept as written, in light or dark. Search every alert in the index; see how often the
  same alert came before; see who acknowledged, snoozed or dismissed it and why ("Name (user id)", shared with the
  team); have it explained by your team's skill; and, if you switch it on, let a monitoring agent dismiss information
  and success alerts with a reason, clear a problem a later alert says is over, and snooze one that is usual at this hour
  (confirmed by the decision model when you have one), following a team skill you name and using the tools you tick -
  as a scheduled run may, your scheduled jobs' tools ticked to begin with. Instructions, provider and levels are yours to choose. A new
  person on an existing index sees only the last day's alerts at first; older ones are a search away.
  Each feed can make one person's dismissal apply to everyone. **Monitoring settings → Export and import** hands a
  colleague the same settings, feeds, groups and monitors - you tick what goes in, they tick what to take.
- **Agents asking each other**: one codebase's agent can ask another's for help, in a tab of its own.
- **Moving to a new computer**: Settings → Setup exports every codebase and its chats, and imports them there.
- **Picks up after a crash**: a chat that was mid-reply when its agent stopped carries on by itself when it
  restarts, and a log of what happened is kept.
- **Starts quickly**: MCP tool lists are remembered between chats, skills and Python tools are read in one go by
  the Rust helper, and a bar over the message box says what a chat is still getting ready.
- **A decision model, if you have one** (such as D3): picks the specialist for each message in Agent team mode,
  judges strategy loops and decision steps, gives the Anti Hallucinator a first pass, and decides how loudly a
  monitoring alert is announced. Nothing changes without one.
- **A vision model, if your chat model cannot see images** (Qwen VL for GLM, say): attach a screenshot and the
  agent asks the vision model about it; the Anti Hallucinator checks what was read before it is acted on.
  Specialists can read images too.
- **Speak your message**: with a speech model set, a microphone button turns what you say into the prompt.
- **Tuned for self-hosted GLM, Kimi and Qwen**: tool calls a misconfigured server leaves in the reply are still run,
  thinking is switched in each model's own way, and their windows and image support are known.
- **Thinking levels per model**: the Thinking slider shows each model's own levels — Gemini's Minimal to Extra high,
  GLM's Low/High/Max, Qwen's thinking budget — and Off/On for any other model.
- **Everything Light Code does**: the same tools, MCP, Python tools, skills, Excel and Outlook,
  Confluence, Jira, Bitbucket, Jenkins, AutoSys, search and schedules — it is the same agent.

## Install

```
npm i -g @chosengeneration/fire-code
fire-code
```

Used **Sun Code** or **Sun Light Code** before? Fire Code is its new name. Your codebases, chats and credentials move
across by themselves the first time Fire Code starts; then remove the old package with
`npm uninstall -g @chosengeneration/sun-light-code`.

Windows 10 or 11 (x64) and Node.js 18 or newer. The package is prebuilt: it has **no install
scripts and no dependencies**, so installing only copies files — nothing is compiled and nothing is
downloaded, which is what makes it install cleanly on a locked-down office machine. The window uses
Microsoft Edge WebView2, which comes with Windows 11 (and with Edge on Windows 10).

## Settings and keys

When you add a codebase you choose where its Light Code settings come from:

| Choice | What happens |
|---|---|
| **Link** | Uses an existing `config.json` in place. Changes made in Fire Code or in the other app reach both. |
| **Copy** | Takes a copy now; independent afterwards. |
| **New** | Empty settings, set up in that codebase's Settings. |

A folder's own `.lightcode/config.json` is always used, whichever you choose.

**API keys and passwords are not in config files.** The VS Code extension keeps them in VS Code's
encrypted storage, which another program cannot read, so enter each once in Fire Code — it then shares
them with every codebase. Fire Code keeps them in `%LOCALAPPDATA%\fire-code\secrets.json`, readable
by your Windows account only, not in an OS keychain; it says so rather than implying otherwise.

## What it connects to

Nothing on its own. Like Light Code, Fire Code has no telemetry, no update checks and no default
endpoints: the only hosts contacted are the ones you configure. Each codebase's agent runs on
`127.0.0.1` behind a one-time token, and is stopped — with every process it started — when Fire Code
closes.

## Theme

Settings (`Ctrl+,`) chooses light, dark or system and an accent colour. Every chat follows them,
and so do the window and taskbar icons; each chat keeps its own role colours.

## Building it

The source is in [`apps/sun`](https://github.com/chosengenerationdev/light-code/tree/main/apps/sun)
of the Light Code repository, and Fire Code's Settings can export the whole repository as a zip that
builds offline. You need Rust 1.86+ (MSVC) and pnpm; then `node apps/sun/scripts/build.mjs`.

MIT licensed.
