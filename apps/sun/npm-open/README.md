# Fire Open Code

Your own [OpenCode](https://opencode.ai), with Light Code's tools - in a Windows window of tabs, or in your terminal.

```
npm i -g @chosengeneration/fire-open-code
fire-open-code            # the window: one tab per chat, each OpenCode's own terminal interface
fire-open-code --cli      # OpenCode in this terminal, with the tools added
```

## What it adds, and what it leaves alone

- **OpenCode is yours.** Fire Open Code does not bring one: it runs the OpenCode you installed. Its settings, skills,
  agents and MCP servers keep working exactly as before. Fire Open Code never writes them - its own settings are a
  layer kept in `%LOCALAPPDATA%\fire-open-code` and handed to OpenCode with `OPENCODE_CONFIG`.
- **Light Code's tools, found by searching.** OpenCode gets one MCP server, `lightcode`. Its model is told to call
  `lightcode_search_docs` first and then run what it found with `lightcode_call_tool`: Jira, Confluence, Bitbucket,
  Jenkins, AutoSys, Excel, Outlook, data frames, SQLite, team skills, codebase search, Python tools and the rest.
  Tools OpenCode already has (reading, editing, the shell) are not duplicated.
- **Approvals show what will happen.** A tool that changes something waits for a yes in the Light Code panel beside
  the terminal, showing the literal command, diff or request. "Always allow" works there as it does in Light Code.
- **Tabs.** Several chats per codebase, several codebases in one window, each OpenCode in its own terminal.
- **Local search included.** Qdrant ships in the package for local indexing; nothing is downloaded at install.

## Requirements

Windows 10 or 11 (x64), Node 18 or later, and OpenCode installed (`npm i -g opencode-ai` or any other way). If
OpenCode is not on PATH, set `FIRE_OPEN_CODE_OPENCODE` to its executable.

No telemetry, no update checks, no default endpoints: Fire Open Code contacts only what you configure.
