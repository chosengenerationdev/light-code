# Fire Open Code

Your own [OpenCode](https://opencode.ai), with Fire Code's tools - in a Windows window of tabs, or in your terminal.

```
npm i -g @chosengeneration/fire-open-code
fire-opencode             # the window: one tab per chat, each OpenCode's own terminal interface
fire-opencode --cli       # OpenCode in this terminal, with the window's setup for this folder's codebase
```

## What it adds, and what it leaves alone

- **OpenCode is yours.** Fire Open Code does not bring one: it runs the OpenCode you installed. Its settings, skills,
  agents and MCP servers keep working exactly as before. Fire Open Code never writes them - its own settings are a
  layer kept in `%LOCALAPPDATA%\fire-open-code` and handed to OpenCode with `OPENCODE_CONFIG`.
- **Fire Code's tools, found by searching.** OpenCode gets one MCP server, `firecode`. Its model is told to call
  `firecode_search_docs` first and then run what it found with `firecode_call_tool`: Jira, Confluence, Bitbucket,
  Jenkins, AutoSys, Excel, Outlook, data frames, SQLite, team skills, codebase search, Python tools and the rest.
  Tools OpenCode already has (reading, editing, the shell) are not duplicated.
- **Approvals show what will happen.** A tool that changes something waits for a yes in the Fire Code panel beside
  the terminal, showing the literal command, diff or request. "Always allow" works there as it does in Fire Code.
- **Tabs.** Several chats per codebase, several codebases in one window, each OpenCode in its own terminal.
- **Monitoring and alert feeds.** Fire Code's dashboard is here too: checks you describe, and alerts from an
  OpenSearch index - searchable, explained by your skills, triaged by an optional monitoring agent, and the team sees
  who acknowledged or dismissed each one and why.
- **Local search included.** Qdrant ships in the package for local indexing; nothing is downloaded at install.

## Requirements

Windows 10 or 11 (x64), Node 18 or later, and OpenCode installed - 2.x (`npm i -g @opencode/cli`) or 1.x
(`npm i -g opencode-ai`), or any other way. If it is not on PATH, choose it in Settings > OpenCode (Browse), or set
`FIRE_OPEN_CODE_OPENCODE` to it - the program, npm's `opencode.cmd`, or the folder holding either.

With OpenCode 2 each tab runs a private `opencode serve` on loopback, password-protected, and OpenCode's screen
connects to it; your background OpenCode service is not used or changed.

No telemetry, no update checks, no default endpoints: Fire Open Code contacts only what you configure.
