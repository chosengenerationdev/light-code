# @chosengeneration/light-code

## 0.284.1

- **Web chat: an answer with a code block in it no longer fails** with "Chrome returned something unexpected". The reply was taken to end at the code block's own ``` marks, so the web chat failed as an assistant as soon as it wrote code.

## 0.284.0

- **Web chat: follows the model you select on its page.** Change the model in the web chat's Chrome and Light Code's next question goes to that one, with nothing to set here. It is on until you choose a model in Settings → Agents → Web chat; pick **Follow the web chat page** there to go back to it. It holds for every chat, except one that has picked a web chat model of its own. When the page's words cannot be matched to a model, the last one is kept and the panel says why.
- **Web chat: a picker showing your organisation's own model names is recognised,** once those models are known.

## 0.283.0

- **Web chat: no more handoffs at 100k.** For a model Light Code does not know, 100k was only a guess, but chats were handed off at it and no setting raised it. Now an unknown limit is not a limit: the chat carries on until the web chat itself says it is full. **Context limit (tokens)** in Settings → Agents → Web chat sets it by hand for every model of the web chat, and a size set on the provider holds whichever of its models a chat uses.
- **Web chat: its models are found, and can be changed.** **Find models** reads the list the page loads, or opens the page's own model picker. The model is then changed in the request where the request names it, or chosen in that picker before each question where it does not. A window that already had the web chat open now follows a change made in another.
- **Web chat: the assistant can fix the setup.** **Fix with the assistant…** has it study the page, correct the setup with your approval, check it with one question and undo what does not work.

## 0.282.0

- **A scheduled prompt can send email from your Outlook,** for a status report nobody has to press Send on. Tick `outlook_send_email` on the schedule and say who it may email; saving is the approval. It writes to those addresses only, never sends the same message twice in a run, and Outlook has to be open. A chat still only drafts. The permission never travels in an exported settings file.

## 0.281.0

- **The context limit of every model is learned and remembered.** When a model refuses a chat as too long, its real limit is kept and used in every later chat, on any provider: for the token bar, automatic handoff and compaction, and specialists. How it counts tokens is remembered too, so a new chat's first estimate is close. If the server later reports or takes a different size, that wins. It also corrects a size you set by hand. On by default; the switch is in the opened token bar.
- **The token bar shows the right limit.** It follows the model you choose at once, says "limit not known yet" instead of a guess, and, opened, says where the limit comes from. **Forget it** there drops a learned one.

## 0.280.0

- **Web chat: a full conversation starts a new one.** The web chat has a length limit too. While it drives a chat with **Hand off automatically** ticked, reaching that limit writes a handoff, starts a new chat here and a new conversation there, and carries on by itself, files included. Unticked, it stops and says what to do. The length it refused is remembered, so the next chat hands off in time.
- **Web chat: a new chat here is a new conversation there.** And when a question to the web chat meets a full conversation, a new one is started and given what this chat had already asked and been told.
- **Automatic handoff works in a long first task too,** not only once you have sent a second message, for every model. Your own words are carried over whole however many handoffs follow one another. After five in a row with nothing from you it waits.

## 0.279.0

- **Web chat: files it does not take are now sent in words.** When the web chat's page refuses an attachment, this computer reads it instead: a document goes as its text, a picture as a full description by your vision model (or your chat model, if it sees images). It works for questions to the web chat and while the web chat drives a chat, and the chat says which files went that way. Only a file that cannot be put into words is left out.

## 0.278.0

- **Agentic board report: more issues, by JQL.** In **Report…**, tick **More issues from Jira, by JQL** and write any JQL, or press a button to start from one for the chosen dates. It adds to the issues the agent completed, or is the whole report when those are unticked. A Status column is added, issues Jira has not resolved are listed as such, and copy and Excel export include them. The last JQL is remembered.
- **Alert feeds: ask the monitoring agent why, or have it check again.** An alert's new **Monitoring agent** section takes a question ("The job ran fine later - why is this still open?") and shows what Fire Code recorded beside the answer. **Check again** has the agent look at the alert, everything that came after it and what its tools show, and act on it. Also for several alerts at once, from the right-click menu.
- **Fixed: failures not cleared when the job ran fine later.** The agent now gets the failure of the same job even when many jobs share one source, or when the two alerts come from different sources; a failure the agent itself had snoozed can be cleared; a failure indexed after its success is matched; and alerts whose request failed or timed out are sent again instead of being skipped for good.
- **Fixed: the monitoring agent now really has its alert tools** and sees what people did before with the same alert. Both were lost on the way to it.
- **Fixed: the Auditor and Anti Hallucinator could miss a chat's first reply** when it came before they had finished starting. It is reviewed now.

## 0.277.0

- **Fire Open Code: mutual TLS, OAuth and token providers work.** They are in the Model list like any other; the certificate and token are added by Fire Open Code and never given to OpenCode. Providers behind certificates from Settings → Network, and gateways with a chat address of their own, work too.
- **Fire Open Code: the web chat can be OpenCode's model** (Settings → Agents → Web chat → Use it as OpenCode's model), as can GitHub Copilot while VS Code is open.
- **Asking the web chat no longer opens a blank Chrome in Fire Open Code.** It uses the web chat Chrome set up in Fire Code, and OpenCode's model can no longer drive that Chrome itself.

## 0.276.0

- **Agentic workspace: unassigned issues.** Issues on a placeholder account ("Unassigned", "Not assigned", …) are now picked up even when that account is inactive or your Jira token may not search users. When no unassigned issue is found, the board itself says why - most often they wait in a status that is not watched - with a button to watch that status too. The board also shows whose issues and which statuses it watches.

## 0.275.0

- **The web chat's "Assessing requirements", "Validating logic" lines are thinking, not the reply.** Some models write such headings and notes about their own work into the answer itself. They now go into the folded thought process, however the web chat sends them, and no longer appear in `ask_web_chat` answers.

## 0.274.0

- **Tidier chats when the web chat drives.** What the model says before each step, its thinking, and the web chat's progress notes ("Searching…") now go into the folded thought process. Replies show only the answer.
- **Different models in the web chat.** A chat it drives can pick one under the message box. Add them in Settings → Agents → Web chat: press **Capture again** with the other model selected there, or type names under **Other models to choose from**. A chosen model is now also used where the request names it in another place, and for messages sent through the chat window. Tool calls are understood in the ways different models write them.
- **Several chats can use the web chat at the same time.** Before, a second window was refused because the web chat's Chrome was already open. Now it goes through the chat that has it open, and up to four questions are answered at once, each in its own tab where it needs one. Nothing has to be released. Update every window, as an older one cannot share this way.

## 0.273.0

- **Your organisation's web chat as the coding assistant.** Settings → Agents → Web chat → **Use it as this chat's model**: the model behind it reads files, makes changes and runs commands with Light Code's tools, with the usual approvals. **Test as a coding assistant** checks first that it can. **Attach anything** to such a chat - pictures, PDFs, Office files - and it goes into the web chat with your message. Everything the chat works with is sent to the web chat at every step, so check that your organisation allows it.

## 0.272.0

- **Mutual TLS providers use the certificate in Settings → Network.** A provider signing in with mutual TLS and a token ignored it and looked only at its own certificate boxes, and its token request ignored the CA and "skip verification" there. Leave the boxes on the provider empty to use the Network certificate; Test Connection says which one it loaded.
- **Addresses of a gateway's own** (Settings → Providers → **Addresses**): where the model list is read and where chats are sent, when they are not the usual paths on the base URL, and which fields hold the models.
- **Set a provider up from your wiki.** Give the assistant your gateway's documentation and ask. You approve the settings and type the secrets into a password box it never sees; it then tests the certificate, sign-in, model list and a short chat, and corrects itself from what the server answers.
- **Save a provider half set up, and let the assistant finish it.** **Save unfinished** keeps what you have entered, secrets included, and lists what is still needed; nothing uses it until it is complete. **Finish with the assistant…** there, or **Fix with the assistant…** on a provider that does not work, takes your wiki page: it checks what you entered against the page and the server's answers, and changes only what is missing or wrong, with your approval.
- **A refused save keeps the form open** and says why there, instead of closing it.
- **Fixed: editing a provider no longer drops its Thinking setting.**
- **Client ID and secret as an HTTP Basic header**, for a token address that wants them there.
- **Fixed: a provider that signs in with a header lost its stored value** when it was opened and tested or saved again. If one stopped working, type its value once more.
- **Fixed: saving a provider in Settings no longer drops** extra headers, temperature and other fields written in the settings file.

## 0.271.0

- **A provider and model for one chat only.** Tick **This chat only** beside them under the message box, then choose: that chat uses its own from then on, through restarts, handoffs and new conversations in it, and your other chats keep theirs. Untick it to follow the shared choice again.
- **Picks stays as set** when a scheduled run borrows the chat, or the app restarts before the chat's first message.

## 0.270.0

- **Agentic workspace (Fire Code): a report of completed work.** This host reads each issue's requestor from Jira and has the model write its description, for the board's new **Report…**.

## 0.269.0

- **Agentic workspace: unassigned issues are picked up** when "Mine or unassigned" or "Unassigned" is chosen. Three things kept them out: an issue somebody took and then gave back stayed closed on the board; only the first 50 issues by priority were read, so a long list of your own could hide them (now 300); and an account called "Unassigned", which some Jira sites use because they allow no empty assignee, was not counted as unassigned.
- **The settings say why there are none.** Beside **The query**, the check names how many unassigned issues it finds and, when none, which statuses they are in, whether the extra JQL excludes them, or who has the issues in the watched statuses.

## 0.268.0

- **Read-only OpenSearch connections.** Tick **Read-only: for reference and querying** on a connection in Settings → Search. The assistant can search it beside your main connection - it is told each one's name and indexes - and Light Code never adds, changes or deletes anything in it: a write is refused before it is sent, whatever asked for it, and API requests to that server that would change something are refused too. Usage, team reviews, the Auditor's record and everything else Light Code keeps in OpenSearch go only to connections that are not read-only.

## 0.267.0

- **Files can be attached to the web chat.** Ask for it in plain words: up to 10 files, put into the chat page in your Chrome the way it takes them (its file picker, attach button, drop or paste), and sent once they are uploaded. The approval lists each file. For a web chat that takes no files, a file's text can go in the question instead - Word, Excel and PDF included. If the page takes no file or turns one down, nothing is sent.
- **Files go only where you allow.** An upload the page tries to make to a site other than its own or the approved backend's is stopped and named in Settings → Agents → Web chat → **Files**, for you to allow or not. **Test a file** there checks that the model can read an attached file.

## 0.265.0

- **The web chat is waited for as long as it thinks.** A high-thinking model was given up on after a minute, and the question was then sent a second time through the chat window. Light Code now starts the question and checks on it: up to 30 minutes, or what you choose in Settings → Agents → Web chat → **Wait for an answer up to** (up to 4 hours). A question that reached the web chat is never sent again.
- **An answer that came late can be read.** Tell the assistant the web chat has answered, and it reads it (`read_web_chat`) without sending anything - from the reply, or from what the web chat tab shows. A "Thinking…" that sits still on the page is no longer taken for the answer.
- **The web chat is always visible in the chat**: the question and the answer stay open, and the answer appears as it is written, with how long it has been thinking.
- **Its documents and code go straight into files.** `save_web_chat_answer` writes the answer, or one of its code blocks, exactly as written, with the usual diff to approve - the assistant no longer has to copy it out.
- **The web chat can be the expert**, or any other role: Settings → Agents → Roles. It sees only the question, and you approve the exact text each time.
- **Claude can be switched off**: untick **Use the Claude command line** in Settings → Agents. No `ask_claude`, no role, and nothing of it is started.

## 0.264.0

- **The Auditor is on by default**, in every project, and reviews with **the model you chat with**, following it when you change it. Settings → Project → Auditor: choose another model, **Record only** (no reviews, so no extra requests), or untick **Audit this project**. A project where it was saved as off stays off. An Auditor that was on with no model chosen used to record only; it now reviews with the chat's model unless you choose Record only.
- **On by default, the record stays on this machine.** Nothing goes to OpenSearch until you tick "Also record in my own OpenSearch index"; an Auditor you had switched on yourself keeps writing there as before. The Anti Hallucinator is unchanged: off until you switch it on.
- **A new chat keeps its strategy when you start it the moment a reply ends.** The finished chat was still being saved, and that late save removed the strategy the new chat had just stored, so it was gone after a reload. A session that had been closed could also write its old strategy back over one you had since changed or stopped.

## 0.263.0

- **The Auditor reviews without Fire Code, and with an older one.** Reviewing (and the Anti Hallucinator, and specialists in their own process) runs on the Rust helper this package carries. With Fire Code installed, its helper was used instead - and an older Fire Code's cannot review, so the Auditor fell back to recording only. Light Code now uses its own copy whenever the other cannot.

## 0.262.0

- **The assistant now learns from you.** When you correct it or tell it something worth keeping ("no, we use pnpm", "I am in the payments team"), it keeps it with its new `learn` tool - for this codebase, or for everywhere (every codebase, chat and product on this computer). Nothing is asked first: each learning shows in the chat as a **Learned** line with **Undo**. Settings → Project → **Memory** lists all of it with who added each, and you can add your own to either scope. It may correct its own earlier learnings, never one you wrote.
- **Reminded at the right time.** Besides the remembered guidance in its instructions, the learnings that bear on **your message** are given with it, the ones that bear on **a step** - a command, an edit, a failure - are put in front of that step's result (so "use pnpm" reaches it just as it runs `npm install`), and **searches** get the ones matching the query. Each at most once per message, and only on a fair match. `recall` lets it search the memory itself.
- **Searched by meaning once an embedding model is set** (Settings → Search): embedded into your OpenSearch connection when there is one, else Fire Code's local Qdrant, started for it. Before that, or when the store does not answer, it is searched by words and nothing is lost - the memory files are the record. The Memory panel says where it is indexed and can switch the embedding off.

## 0.261.0

- **`--prepare-codebase <dir>`** (repeatable, with `--prepare`): the preparing host also prepares each codebase's own Python - its virtual environment, the packages its tools import, and approving a tool already approved elsewhere on this computer - so its chats start none of it. Chats after a preparer show one start-up step, "using what Fire Code prepared", and log any Python, uv or worker they still start ("[python] asked …", "[python] started the worker").
- Package checks are remembered per module now. Each codebase's Python tools import a different set of modules, and the answers used to be kept for the exact list asked, so a check made for one codebase never helped another. git and the expert's command line are found once for every chat sharing the folder, while their file is unchanged.

## 0.260.0

- **Export and Import work in Fire Code, Fire Open Code, JetBrains and a browser** - under Settings → Providers and in the decision model and reranker panels. There the buttons did nothing: the host has no Save or Open dialog of its own and answered every request as cancelled. Now the window asks for the file to import itself, and saves an export itself (Fire Code's Save dialog, or a download in a browser), saying where it went.
- **The vision model and speech model panels have their own Export… and Import…**, like the decision model and reranker.

## 0.259.0

- **Pictures in the chat.** The assistant can show you a picture - a screenshot it took, a marked-up tutorial step, a skill's pictures (`show_image`, or `![caption](path)` in a reply). Pictures you attach stay visible in your sent message (it used to say "[2 image(s) attached]"), and pictures a tool returns are shown under it. Click one to see it full size. A picture is read from disk when it is drawn, under the same rules as reading a file - the workspace, the folders Light Code may read, the blocked-file list - and pictures from the web are never fetched.
- **Pictures in skills.** Settings → Skills → **Preview** shows a skill's text with its pictures in place; **Add pictures…** adds screenshots or diagrams from a file, a paste or a drop, each with a caption and a description that is written into the skill. The assistant can do the same with the new `add_skill_images` (it asks first, showing the change), and when it reads a skill that has pictures it is told which, so it can show them to you.
- **Walking Fire Code's and VS Code's screens for a tutorial** (Windows): `ui_controls` lists a window's buttons, tabs and menu items; `ui_action` presses, selects, toggles, expands, scrolls to, hovers over or clicks one by its name, so the assistant can step through the screens, screenshot each step and mark it up. Only Fire Code, Fire Open Code and VS Code windows - every other program is refused. The control's own accessibility action first; a mouse click only after the window is in front and the point is checked to belong to that control. It never types, every action asks first (Always allow is yours to give), and scheduled runs cannot use it. Needs the helper this package carries, or Fire Code 0.167.0's.

## 0.258.0

- **Select all and Select none** in the export and import chooser (Settings → Providers → Share settings).
- **Export and import in the Decision model and Reranker sections themselves**: **Export…** saves just that seat's settings with the provider it uses (never its key); **Import…** takes a colleague's, and you can keep the provider from the file or use one of yours - the model name stays the one exported.
- **Chats start without checking again**: measured with a real preparation and chats on one shared folder, a chat read every skill folder six to eight times as it started (the schedule list reloaded skills on every MCP and tool change); now a couple of times at most. And what was found about uv and the environment's packages stays valid while uv's file and the packages are unchanged, instead of expiring after a day - so a chat started days after Fire Code opened does not check again. `LIGHT_CODE_STARTUP_TRACE=1` names every start-up step with its time in the log.

## 0.257.0

- **Choose the Auditor's index, or an alias**: Settings → Project → Auditor, under "Also record in my own OpenSearch index" - type to search the connection's indexes and aliases (aliases marked) or pick one, and choose the connection when there are several. Blank is your own `light-code-audit-<you>`. An existing alias is written through its write index, and one with none says so.
- **The Auditor records every agent's work, not only the chat's**, each under its own name: specialists and sub-agents (question, answer, every tool call with its approval and result), the monitoring agent of an alert feed (its batch, steps, tools, decisions and the decision model's confirmations), each monitor's check, monitoring explanations and triage, and the agentic workspace (Jira's queue when it changes, issues given to the agent, work orders, messages between issue chats, the setup checked before Turn On). The danger rules apply to all of them; the Anti Hallucinator still watches only the chat's own agent.
- Fire Code's alert feeds: a time in the index written without a zone is read as UTC (it was read as local time), and the alert tools give the agent each time in UTC and in local time.

## 0.256.0

- Fire Code's alert feeds: one same-alert rule (`alertSignature`: a mapped key, else source and normalised title), shared with Fire Code's Rust by test cases; past alerts grouped into alike kinds by words and, with a feed's meanings cache (embeddings in a chosen vector store, filled on poll and a 30-day backfill), by meaning; the decision model judges "same problem".
- Alert tools for the monitoring agent and Fire Code chats: `investigate_alert`, `alert_history`, `alert_stats`, `alert_context`, `alert_incidents`, `alert_search` (read) and `alert_action` (edit, always asks, never scheduled). The monitoring agent always has the read tools, gets each alert's history brief, and with a decision model every change it proposes is confirmed first.
- Actions record `alertSignature` in the team history; precedents are read by it.

## 0.255.0

- Fire Code's alert feeds: the monitoring host reads what came before an alert and searches alerts in the feed's own index (`alertFeed` ops `past` and `search`), records and reads what people did with alerts in the team monitoring history (`recordActions`, `actions`) with "Name (user id)", and answers a feed's monitoring agent (`alertAgent`). The vector-store alert history (`alertHistory`) is gone.
- The monitoring agent may be given `tools`: it then runs as a scheduled run does - those tools plus what every unattended run has, through the scheduled-run gate, its decisions handed in through `attempt_completion`. `agentTools` lists what it could be given, marking the tools scheduled jobs may already use.
- The monitoring agent request takes `skill`: that skill's text is given to the agent after its instructions; a missing skill is reported.
- An action the monitoring agent took is recorded as "<Name>'s agent (<user id>)" for whoever runs that Fire Code.
- The monitoring agent is told each alert's open earlier problems and how often it came near this hour, and the decision model confirms a dismissal by recovery or a snooze by usual time before it is acted on.
- **Each special agent exports on its own.** Share settings → Export now lists the **decision model**, the **reranker**, the **vision model** and the **speech model** as separate sections, each carrying the provider it uses (address, never its key) and its model name. So a decision model whose request format the assistant worked out on one machine can be passed on alone, and colleagues need not work it out again. On import each asks which provider holds it - the one in the file, or one of your own - and keeps the model name as exported either way.
- Fixed: importing a decision model or reranker setup never saved the provider it carried, so the seat pointed at a provider that was not there.

## 0.254.0

- **Screenshots for tutorials.** Two new tools. `screen_capture` takes a screenshot of a window (by its title), the whole screen or a region and saves it as a PNG; for a window it also records every named control - buttons, tabs, fields - and where it is, read from Windows UI Automation. `annotate_image` marks a screenshot up: a red (or any colour) box around a button, numbered steps, arrows, text callouts, darkening everything else, blurring private details, cropping - each marker placed on a control by its name, so it lands exactly. Badges and callouts go where they cover the fewest other controls. Windows only; each capture asks first; never in scheduled runs.

## 0.253.0

- **How full the search connections are**: Settings → Search → **Storage** shows, for each OpenSearch connection, the disk its nodes have - used and available, coloured green, amber (75%) or red (90%) - what its indexes take and the biggest of them, and how much the local Qdrant's folder takes with the room left on its drive. Read only; Refresh asks again.
- Fire Code's alert feeds: the monitoring host records and reads an alert history in a vector store (`alertHistory`), and shares feeds through the team monitoring history.

## 0.252.0

- **The shared Python environment is created once when several hosts ask together** (Fire Code's one settings file for every codebase): a lock beside it, created by one host, the others waiting and then using it. Before, each ran `uv venv`, which replaces an existing environment, so they recreated it under one another.
- `--prepare` skips the gateway sign-in and the expert check, waits at most two minutes for the rest, and reports what it stopped waiting for.
- The monitoring host repairs an alert's HTML for display when Fire Code asks (`repairHtml`), with secrets taken out first.

## 0.251.0

- **`--prepare <file>` and `--shared-cache-dir <dir>`**, used by Fire Code's new "One settings file for every codebase": a host that does what a chat does when it starts (skills, Python, every MCP server), writes what it found to the file and exits, and a folder every codebase's chats share for the Python environment and the remembered MCP tool lists.
- **Alert feeds from OpenSearch** for Fire Code's monitoring: the monitoring host reads them (read only), checks which skills exist, explains an alert with its skill or says no skill is associated, and keeps shared monitoring groups in the team's history index.
- Help: new topic on alert feeds and groups.

## 0.250.0

- **No PowerShell any more.** Excel, Outlook, the Teams Enter keypress and Kerberos/NTLM (`negotiate`) requests used to run in a hidden Windows PowerShell, which some security software flagged. They now run in Light Code's own Rust helper (`fire-fs.exe`, already in the Windows package), using Windows' COM and WinHTTP directly. Everything works as before; nothing to configure. PowerShell runs only when you choose it yourself - as the shell for commands, or a `.ps1` startup script in Fire Code.

## 0.249.0

- **The Light Code feature page is up to date**: asking for a Confluence page about Light Code or Fire Code now covers the decision model and **Picks**, the reranker, setting both up from your documentation, slow-reply notes, Fire Code's acceptance tests and Fire Open Code. The README says the same.

## 0.248.0

- **The assistant writes the whole request shape for the decision model and the reranker, item shapes included.** Some deployments want lists in a shape of their own - choices as `[{"value", "description"}]`, score levels as `[{"label", "description"}]`. A format can now shape each item: `{"$each": "choices", "as": {"value": "{{key}}", "description": "{{description}}"}}` (or `$object` for an object keyed per item), and yes/no, choice and score questions each offer `choices` and `score_levels` lists to shape. An answer given as a list of objects (`[{"value": ..., "probability": ...}]`) is read by name, and the fields can be named. Data only - nothing in a format runs code.

## 0.247.0

- **Export the decision model and reranker setup for the team.** Settings → Export → **Decision model and reranker** carries both, with the request format the assistant worked out, the endpoints, the model, and the provider profile each uses - including its base URL, such as your office's own address. Importing adds those providers to the colleague's own, replacing only one with the same id; the API key is entered once under Providers.
- **A slow reply says why.** When a reply takes 15 seconds or more to start, a line under it says whether Light Code's own preparation took the time (and which steps: MCP servers, Python tools, skills…) or the model's server did. Nothing has to leave the office to find out.

## 0.246.0

- **Decision model (D3, vllm-sr): fixed against its documentation.** A base URL without /v1 is now asked at `/v1/systemone` (then `/systemone`), a score's levels are read by number as D3 answers them, and a refusal (HTTP 400 or 422) shows the server's own words instead of the status alone.
- **The assistant can set up the decision model and the reranker from your documentation.** When a deployment expects a payload of its own, give the assistant its documentation and ask. It tries request formats (`test_decision_model_format`, `test_reranker_format` - nothing saved, the server's reply shown each time), then saves the one that works (`setup_decision_model`, `setup_reranker`). Saving always asks you, shows the format before and after, and runs the test again first. The panels say when such a format is in use, with **Forget it**.
- **Reranker under Settings → Agents too**, beside the decision model. **With only a reranker, Picks works**: it suggests the best two skills and tools for each request that score at least 0.5 (adjustable).

## 0.245.0

- **Short branch folders.** A new branch folder is named by the branch's Jira key (`PAY-1234`), or the branch name when it is short, or its last part cut to 20 characters - never the whole long branch name, which made paths long enough for Python libraries with deep folders to fail on Windows' 260-character limit. The full branch name is still shown, and its tooltip gives the folder. Existing folders keep their names.

## 0.244.0

- **Stop stops.** Pressing Stop ends the turn within a few seconds whatever is running: an MCP server is sent a cancellation, a Python tool's worker is ended (it starts again on the next call), and a tool that still has not stopped after three seconds is left to finish in the background - the chat says so. It used to wait for the tool, which could take minutes or need a restart.
- **New chats start faster with Python tools.** Where uv is and which packages the tools lack are found once and shared by the codebase's chats, instead of two program starts in every new or woken chat; checked again whenever a package is installed or removed.

## 0.243.0

- **Fire Open Code is much lighter** (this package is what each chat runs): OpenCode reaches the tools and MCP servers over HTTP at the chat itself instead of through a Node program per server, and OpenCode is always given one spelling of the project folder - it had opened `d:\\…` and `D:\\…` as two projects, doubling its connections, file watchers and language servers.
- **`fire-opencode --cli` uses the window's setup** for a folder that belongs to one of its codebases: the providers, MCP servers, skills, keys and credentials set up there.
- **Fixed:** the codebase folder Fire Code passes (`--codebase-dir`) never reached the chat, so each chat kept its own checkpoints, Python environment and codebase instructions.
- **Fixed:** a tool OpenCode called was told to stop as soon as it started.
- **MCP servers that stop are shown as stopped.** A server that exited used to keep showing as connected while every call to it failed; the MCP tab now says it stopped, with Restart.

## 0.229.0

- **Sub-agents show over the message box.** Once the assistant uses sub-agents, a panel lists each one: its name and model, the job it was given, the tool it is using now, steps, tokens and time. Open a row for the whole job and the start of its report.
- **Read-only skills.** Settings → Skills → Read-only skills: folders (a network share works) and indexes on any search connection - OpenSearch included, on a connection of its own if you like. Your agent uses them; nothing here changes them, and they are never sent to the team pool. An index is read now and every 30 minutes.
- **Fixed:** saving the skills folder replaced the whole skills setting, and could write every loaded folder - bucket copies included - into the list of folders to read.

## 0.228.0

- **Branch folders get your VS Code settings.** A branch folder (a branch chat in Fire Code, or Open Branch in New Window in VS Code) holds only what git tracks, so an uncommitted `.vscode` folder - settings, launch and debug configurations, tasks - was missing and had to be copied by hand. When a branch folder has no `.vscode`, the main checkout's is now copied in as the folder is opened, including branch folders made before this release. A branch folder that already has its own `.vscode` (committed, or one you made) is left alone. To switch it off, set `"branches": { "copyVscode": false }` in the settings file.

## 0.227.0

- **Two Confluence pages built in: one about Light Code, one about Fire Code.** Ask for a page describing either, or an onboarding page for colleagues, and it is written from Light Code's own handbook as one designed page: a short pitch, six highlights, a table of what only it does (not built in to OpenCode or Roo Code), every area in a collapsed section, and Get started with the right install steps. Built to work the same whichever model writes it. For onboarding it can add this computer's providers and connections (names, addresses and models - never a key) and what it read from the internal wiki pages you name. The whole page is shown to you before it is published. Ask "what can Light Code do" for the same overview in the chat.

## 0.226.0

- **Qdrant on this computer, from Fire Code.** Where Fire Code is installed, Settings → Search → **Local Qdrant (Fire Code)** runs its bundled Qdrant for vector search with nothing else to install - add it as a search connection, or index mail into it - and lets you choose the folder for its vector files. Loopback only, with its own key and telemetry off; started when first needed, shared by your windows, stopped after a while unused.
- **Token use per Jira issue, recorded in Jira** (agentic workspace, Fire Code). Choose a number field for the total and a text field for the detail under **Token use** in the workspace settings - each a searchable list of Jira's fields of that kind, checked by Turn On. Every request the work makes is counted for its issue: the chat, its specialists and its sub-agents, by model and by agent. When the work is reported done, a form shows the exact values, written only if you say yes: the total to the number field, and the detail as JSON to the text field - or, with OpenSearch in the project, the full record to the index `light-code-work-<project>` and its id to the text field.
- **During agentic work, the plan and a draft email no longer ask.** Once you said yes to the work, creating or updating the plan, marking progress, and opening an Outlook draft or an email on screen go ahead without another approval - you still press Send.

## 0.225.0

- **Sub-agents.** In any chat, whenever it judges they help, the assistant can now create helpers for itself with `run_subagents` - each with one job, its own context and a model - that work at the same time and report back, so only their reports come into the chat. Their models are your choice: **the assistant picks** one per job (from the chat's own model, the role seats under Agents, and the models of the providers you tick, each shown with its context size and whether it reads images), **the same model as the chat**, or **the role seats** you set up under Agents. A sub-agent may read and search freely; when allowed, every file change and every command it makes is asked of you with its name on the prompt. Up to 8 at once (4 by default), never in a scheduled run. On by default; Settings → Agents → **Sub-agents** switches it off and sets the models.
- **The Thinking slider finds the model however its name is written.** The family is found anywhere in the name (`gw-glm-latest`, `office_qwen3.6`, `moonshotai/Kimi-K2.5`), and the version is read loosely (`5.3`, `5_3`, `5p3`; a size like `-32b` is never taken for one). A GLM or Kimi name with no version, such as `glm-latest`, now offers every step - Off / Low / High / Max - instead of only On/Off.
- **Kimi has its own levels.** K2, K2.5 and K2.6 Off/On (sent as both `thinking` and `enable_thinking`); K3 and later always think, Low / High / Max; the K2-Thinking build has nothing to adjust, so no slider.
- **Bitbucket project and repository HTTP access tokens are recognised.** Test connection said Bitbucket "did not recognize the token" for them, because its who-am-I answers nothing for a token not tied to a person; the sign-in is now confirmed from an ordinary REST call. And **Use git's sign-in instead of a token** (Settings → DevOps → Bitbucket) uses the credentials git already pushes with, asked of git without prompting and kept only in memory.
- **Fire Code's agentic workspace**: the readiness check, file talks between issue chats and every operation Fire Code sends are answered by this host.
- **Outlook works with many chats open.** Every Fire Code chat and VS Code window has its own Outlook helper, and they asked Outlook all at once - it refused them as busy and the folder list came back empty. They now take turns, one Outlook request at a time on this computer; the mailbox's folder tree is walked once and shared by all of them; and a codebase's chats share one mail index, synced by one of them at a time.
- **Images and Thinking are remembered per provider and model.** What you last chose under the message box for a model is applied whenever that model is selected on that provider - in every VS Code window, every Fire Code chat and codebase (even one with its own settings file) and the Node host. A model no longer keeps a Thinking level it only carried over from the model chosen before it.

## 0.224.0

- **The Thinking slider offers each model's own levels.** Gemini, GLM and Qwen are recognised by how the model's name starts, and the slider shows the levels each actually has (from their documentation): **Gemini** 2.5 Flash Off–High (2.5 Pro without Off), 3 Pro Low/High, 3.1 Pro Low/Medium/High, Flash and Flash-Lite Minimal–High, Gemini 4 Low/Medium/High plus Extra high on Neon and Hydrogen - Gemini 3 and later always think, so they have no Off; **GLM** 4.5–5.1 Off/On, 5.2 Off/High/Max, 5.3 and later Low/High/Max (they always think); **Qwen** 3, 3.5 and 3.6 Off/Low/Medium/High, where Low and Medium cap the thinking with vLLM's thinking_token_budget, and the 2507 Thinking builds and QwQ Low/Medium/High. Claude and OpenAI's reasoning models keep Off–High; Kimi and Gemma 4 keep Off/On; **any other model now gets Off/On** too. Model default still sends nothing. A level a model does not have is sent as its nearest, and a server that refuses a level it does not know (an older vLLM takes only low, medium and high) is asked again without it and remembered, so the chat carries on at its default.
- **Fire Code's agentic workspace** is served by this host: the master chat reads Jira and Bitbucket on Fire Code's request, and its chats can be given work before any page is open (`--eager-session`).

## 0.223.0

- **Every chat can use the one open web chat session.** Only one chat can hold the Chrome session that ask_web_chat uses, so the other Fire Code tabs and VS Code windows could not consult the web chat. The chat whose web chat server is connected now shares it with the rest on this PC, through a local pipe only this Windows user can use; questions are answered one at a time, and each chat still asks you to approve its exact question.
- **Sending skills to the team no longer sometimes sends them all.** When the pool's stored text could not be read back (some OpenSearch clusters refuse the read), every skill looked new. Skills are now compared with what this machine last sent, a skill missing from the pool is still sent, and the result names each skill sent and why.
- **The Thinking slider shows for GLM however its name is spelled, and for Gemma 4.** It was hidden for GLM when a gateway spelled the name differently ("GLM_5.3", "glm-latest", no version); any GLM, Qwen, Kimi or Gemma name now gets On / Off unless it plainly says an old version (Qwen 2, GLM 4, Gemma 3). Gemma 4's thinking is switched with enable_thinking, like Qwen's.
- **Speech to text.** Settings → Agents → **Speech model**: choose a model that understands speech (Whisper, Gemma 4 E2B/E4B, a Qwen Omni or Audio model). A microphone button then appears beside the attach button whenever a microphone is connected: click, speak, click again, and the words go into the message box to check and send. Optionally the chat model tidies them into a clear request first. **Test speech model** checks the model accepts audio. In Fire Code and the browser version; VS Code does not let extension panels use the microphone, so there use Windows voice typing (Win+H).

## 0.222.0

- **Sending skills to the team sends only new and changed ones.** Settings → Project → Team skills: each skill is compared with the copy already in the pool, and only those new or edited since are embedded and sent; the result says how many were already up to date. Everything is sent when the embedding model changed since the last send, or with the new **Send all again** button.

## 0.221.0

- **A Thinking slider beside the model picker.** A **Thinking** button under the message box shows the selected model's level; click it for a vertical slider - Off / Low / Medium / High, or Off / On for models that only switch thinking on or off (Qwen, GLM, Kimi K2.5) - and Model default to send nothing. Hidden automatically for models with nothing to adjust, and kept per model. Settings → Providers can correct the rule for a model ("Thinking can be adjusted").
- **The Providers form's thinking parameter now defaults to "Automatic, by model"**: enable_thinking for GLM and Qwen, thinking for Kimi, reasoning_effort for the rest. It used to always save reasoning_effort, which vLLM ignores for GLM, Kimi and Qwen - so a Thinking level set there had no effect on them.

## 0.220.0

- **Image support per model, not per provider.** An **Images** box beside the model picker under the message box says whether the selected model reads images; tick or untick it when Light Code's guess is wrong for your deployment, and it is kept for that model only - other models on the same provider are unaffected. Settings → Providers' "Supports images" box works the same way, per model. Specialists and other seats on another model use that model's own setting.
- **Fixed: GLM could answer HTTP 400 while Qwen worked.** Since 0.240.0 GLM and Kimi had their earlier reasoning sent back with each request even with Thinking not set on the profile; some servers refuse that field. It is now sent only with Thinking switched on, and if a server refuses it - or the thinking switch Light Code chose for GLM, Kimi or Qwen - the request is asked again without it and that server is remembered for the session. The log says what was refused.

## 0.219.0

- **New MCP tools and your own Python tools benefit too.** A tool call GLM, Kimi or Qwen writes into its reply as text for a tool hidden behind the dispatcher (most MCP and Python tools) is now run through `call_tool` - approved as that tool, as always - instead of being ignored. And `call_tool` accepts the other tool's arguments as JSON text, as these models often send them, instead of refusing the call.

## 0.218.0

- **GLM, Kimi and Qwen are recognised by how the model's name starts**, ignoring case: anything beginning `glm`, `kim` or `qwen` (after any `publisher/` or `gateway:` prefix) gets their tuning - so GLM 6, Qwen 4 or a `-fp8` build needs nothing listed. A name that only contains one of them (`office-qwen`) is not matched.

## 0.217.0

- **Specialists can read images.** With a vision model set, every specialist (Agent team, strategies, `ask_agent`) can use `look_at_image` - including the programmer and tester, which otherwise have no tools, when the question names an image - and the main assistant is told to put the image's path in its question. When the chat model sees images itself, attached images are saved too, so there is a path to hand on.
- **Better with self-hosted GLM, Kimi and Qwen** (vLLM or SGLang):
  - Tool calls the model wrote into its reply as text (`<tool_call>`, Kimi's markers) because the server's tool-call parser was missing are now run - only for tools offered, still approved as usual - instead of the reply just stopping. The log says the parser is probably not set.
  - Thinking on/off is sent in each model's own way (`enable_thinking` for GLM and Qwen, `thinking` for Kimi) when no style is chosen; `reasoning_effort` was ignored by vLLM for them.
  - GLM and Kimi get their reasoning back between tool calls within a turn, as their thinking modes expect.
  - The capability table knows GLM 4.6/4.7/5.x, GLM-V, Kimi K2/K2.5 and Qwen 3.5-3.9 (windows, and which read images - Qwen 3.5+ and Kimi K2.5 do).
  - A short prompt section for each family on its known slips.

## 0.216.0

- **A vision model for a chat model that cannot see images** (Settings → Agents → **Vision model**). Choose a profile and model that reads images (Qwen VL, say) while you chat with one that does not (GLM, say): you can attach screenshots again, and the chat model asks the vision model about them with the new `look_at_image` tool - as many questions as it needs, such as "transcribe the error in the red box exactly". Pictures a tool fetches (Confluence, Excel) are handled the same way instead of being dropped. **Test vision model** shows it a coloured square to prove images reach it.
- **The Anti Hallucinator checks image readings** (on by default with a vision model and the Anti Hallucinator on): when the agent is about to act on text or numbers read from a picture, the picture is looked at again; a wrong detail reaches the agent as a note. At most 3 checks a turn (configurable).
- The Auditor records every image saved, every question asked about one and every check, under "behind the scenes"; the roles report names the vision model.

## 0.215.0

- The first diagnostics line names the path of the Node running the host, as well as its version (Fire Code shows it when an agent stops).

## 0.214.0

- **The tool and skill search index stays current, and says when it cannot.** Skill folders are watched from the start (they were watched only once the Skills tab had been opened, so a skill added by hand, synced in or written by another chat was sometimes not indexed until something else happened). Only new and changed tools and skills are embedded - one new MCP tool costs one embedding, not the whole catalogue - and several windows or chats on one codebase take turns. **If an update fails**, the chat says so above the message box with the reason, it is retried by itself (1, 5, 15 minutes, then hourly), **Try now** retries at once, Settings → Search shows the last update, and the assistant is told the index may be out of date.
- **Text size and fonts:** Settings → Appearance → **Text** - A− / A+ (or a number) for the text size, and the chat font and code font from the fonts installed on this machine (type to filter, or any name).
- **Model beside the provider** under the message box: the models that provider lists; choosing one changes that profile's model, as Settings → Providers does.

## 0.213.0

- **Fixed: HTTP MCP servers in Fire Code and the Node host** failed with "Streamable HTTP failed: fetch failed ... SSE also failed" while the same server worked in VS Code. The Node host's request wrapper dropped Light Code's own fetch, so the MCP connection fell back to Node's bare fetch - without the Windows certificate store, the certificates from Settings → Network, or the proxy. It now goes out exactly as it does in VS Code, and a failure names the real reason (an untrusted certificate, a refused or reset connection, a name that does not resolve) instead of "fetch failed".
- **Reranker: Address.** Choose **The base URL itself** to send to the profile's base URL with nothing added - for a gateway that gives the reranker its own full address. Automatic now also tries `/score`, the usual paths on the base URL as typed, and the base URL itself, last; a failed Test reranker lists every full address it tried and what each answered.

## 0.212.0

- **Choose the provider, then the model, for every seat:** each specialist role, the decision model, the reranker, the Auditor, the Anti Hallucinator and suggestions while typing now have **Its model** under the provider - from that provider's own list, loaded by itself, or typed. One provider profile serves every seat; no more one profile per model. A seat with no model chosen works as before.
- **The provider form loads its model list by itself** - when it opens on a saved profile, when a preset fills in the address, and after the address or key changes - and the dropdown is always there, saying what it is waiting for. Refresh is only for a list that changed.
- **Suggestions while typing moved to Settings → Project** (from Appearance), with the model chosen the same two-step way.
- **Fixed:** saving the Auditor / Anti Hallucinator settings reset the Memory switch. Suggestions show the gateway's whole error, and for a 404 that the model name is not available to the key.

## 0.211.0

- **The Auditor tells you what happened behind the scenes:** Report on this chat (and read_audit_log with action "roles") now goes request by request through everything Light Code did - each decision model choice with its probability, each reranker run (which search, what it put first with scores, what it set aside, or that it failed and the search kept its order), the memory kept, selected or used, specialists consulted, retried requests, compaction, denials, alerts and notes - so you can check it went the way you wanted.
- **Model for suggestions:** suggestions while typing can use a small, fast model of their own (Settings → Project), and the panel says why the last one did not appear. Reported: a large Gemini model never started answering within the time limit.

## 0.210.0

- **Memory as it grows:** past about 6,000 characters (40 entries), each request is given the remembered points that bear on it - by the reranker when one is set up - however old they are; the agent is told how many others there are. Up to 500 are kept, and an entry you added is never removed to make room.
- **The Anti Hallucinator always has the memory:** it is sent first to every new Anti Hallucinator process - after a handoff, a crash or a restart - not only when it changes.
- **Fixed: suggestions while typing with a Gemini model** (2.5 and later think by default): asked with thinkingBudget 0, and given 12 seconds.

## 0.209.0

- **Fixed: HTTP MCP servers and "unable to verify the first certificate" in Fire Code.** HTTP servers now go out through Light Code's own connection, which trusts the Windows certificate store and Settings → Network's certificate - as VS Code did. Each HTTP server can also have its own **CA certificate** file and a **Don't verify this server's certificate** option (with a plain warning). Also fixed: a connection told not to verify a certificate could share a connection that verifies, and the other way round.
- **Fixed: suggestions while typing did not appear with a thinking model** (such as Qwen3): it spent the whole time limit thinking. The suggestion now asks it not to think, and asks again without that option if the gateway refuses it.
- **DataFrames and complex objects in a debug session:** read_debug_session can open a variable up (its columns, attributes or items, a few levels deep, running nothing), and the new evaluate_in_debug_session evaluates an expression where the program stopped (df.head(50).to_string()) - it asks first, showing the exact expression. From Fire Code too, through VS Code.
- **Agents no longer stop on a passing search failure:** an embedding request that fails ("invalid request ... model not allowed") is asked again twice, and if it still fails, codebase and team skills search tell the agent how to carry on instead.
- **Memory:** Settings → Project → Memory. The Anti Hallucinator keeps the lasting corrections and guidance you give, every chat on the codebase is given them, and the Anti Hallucinator redirects the agent when it is about to go against one. Every entry can be edited or removed, and you can add your own.
- **Who worked on a task:** Report on this chat (Auditor panel), or read_audit_log with action "roles" - the main agent's model and mode, every specialist consulted with its model, time and failures, the decision model, the reranker and the reviewers.

## 0.208.0

- **A reranker** (such as BAAI's bge-reranker-v2-m3): add it under Providers as an OpenAI-compatible profile and choose it in Settings → Search → **Reranker**. It reads each thing a search found together with the question and puts the most relevant first, setting aside what does not fit. Used for:
  - **finding tools and skills** (search_docs) - and with no vector index, it ranks every tool and skill itself, in place of the word match;
  - **team skills search** and **codebase search** - more candidates are fetched and reordered, each result showing its relevance;
  - **with a decision model**, the per-chat skill and tool picks: the reranker narrows to the best ten and the decision model chooses among them.
- It finds the server's reranking path by itself (/v1/rerank, /rerank, TEI's /rerank, /v1/score - a base URL ending in /v1 is fine) and remembers it; **Test reranker** shows the order, the scores and where it answered. If it is slow or fails, a search keeps its own order and says so.

## 0.207.0

- **Which Chrome** (Settings → Agents → Web chat, once a server is chosen): **Your own Chrome** - the one you have open and are signed in to, which VS Code and Fire Code can share; it needs Chrome 144 or newer with remote debugging switched on once at chrome://inspect/#remote-debugging - or **A Chrome it starts** - a Chrome with its own profile where you sign in to the web chat once; one app at a time. Switching it rewrites that server's entry and restarts it.
- "Could not connect to Chrome ... DevToolsActivePort" now says what to do. It appeared once --autoConnect really took effect: before, options typed on one line were ignored and the server quietly started a Chrome of its own.
- **Fix it for me** no longer adds --autoConnect; which Chrome to use is your choice above.

## 0.206.0

- **Fixed for good: "cannot be used yet - its arguments must include --no-usage-statistics" with the options already there.** Options typed on one line under Arguments (or the whole command line typed into Command) are now split into separate arguments when the server starts, and the web chat reads them the same way - so what you typed works as you meant it, for any MCP server. A line with quotes or a backslash (a path with a space) is still passed exactly as typed. Checked with chrome-devtools-mcp's own option parser.
- **Fix it for me**: when the web chat says a Chrome DevTools server cannot be used yet, one button adds what is missing to that server's entry (each option on its own line, --autoConnect when it names no Chrome, npx pinned to the tested version) and restarts it.

## 0.205.0

- **Fixed: the web chat answered with a run of words like "chat_idprogresscompletionfinish".** The answer was read from the field that labels each event of the reply, because joined together those labels were longer than the short real answer. Such a field is never taken now, a chat's id ranks below ordinary words, and a capture saved earlier is read afresh - no need to capture again.
- **Fixed: Chrome DevTools options typed on one line were ignored.** Under Arguments each line is one argument, so a line such as "--autoConnect --no-usage-statistics --no-performance-crux" reached the server as one unknown option: it started a Chrome of its own (reported as "The browser is already running ... Use --isolated") and usage reporting stayed on. The web chat now refuses such a server and says to put each option on its own line, and the MCP form warns about it for any server. An earlier release had accepted one line - wrongly.
- "The browser is already running" now comes with what to do: give the server --autoConnect, on its own line, so every copy uses your own Chrome.
- **Test both ways** also shows what the reply was made of (its fields and sizes, never its text), to send if an answer still looks wrong.

## 0.204.0

- **The web chat works when its backend is on another site** (for example an api. address). Once you approve that address, questions go to it **directly** from inside the chat page, signed in as you - only that address. If the direct request is refused, Light Code falls back to the **chat window**: it types the question into the chat and sends it, as you would, and reads the answer from the page's own reply from the address you approved (or off the screen, and says so). A conversation id in the address may change; nothing else may.
- **Test both ways** (Settings → Agents → Web chat, beside Capture again) asks the web chat one short question directly and once through the chat window, and shows which works and how long each took.
- Tested end to end against the real chrome-devtools-mcp and Chrome, with the backend on another site.

## 0.203.0

- **Fixed: Capture in the web chat failed with "pageId: expected number"** on current chrome-devtools-mcp (1.x). The tab's id is now passed, an open web chat tab is recognised from Chrome's list (it was never found, so a new tab opened each time), and a reply that mentions the test phrase is read correctly. Tested end to end against the real chrome-devtools-mcp 1.13.0 and Chrome. A capture error now shows at once instead of the panel waiting.

## 0.202.0

- **The web chat works with internal sites on any address range.** The rule that refused a web chat (or npx's registry) resolving to a public-looking IP is removed - some organisations' internal sites resolve to ranges that look public. The backend address you approve stays the only one used; the panel shows where npx downloads from.

## 0.201.0

- **Fixed: the web chat panel said the Chrome server's flags were missing when they were there**, if the arguments were typed on one line or in the Command box. The command line is now read the way Windows reads it.

## 0.200.0

- **Fixed: the Node host and Fire Code had no personal folder**, so the Web chat panel did not appear and "only me" skills and tools were not available there. Both work now.

## 0.199.0

- **Choose which Chrome DevTools MCP server belongs to the web chat** (Settings → Agents → Web chat). Only that one is used for it and hidden from the assistant - its tools are replaced by `ask_web_chat` - and any other Chrome server you already use is left exactly as it is.

## 0.198.0

- **The web chat's Chrome DevTools MCP server may run through npx** when npm downloads from your organisation's registry (checked: it must be inside the network) and the version is pinned (e.g. `chrome-devtools-mcp@1.13.0`, not `@latest`).

## 0.197.0

- **Consult your organisation's web chat (such as Gemini) with `ask_web_chat`**, through your own Chrome and its Chrome DevTools MCP server. Set up once in Settings → Agents → Web chat: Light Code captures the chat's own request when you send a test phrase, and you approve the backend address it found - only that address is used afterwards. It cannot go outside your network: the request runs inside the chat page to that address only, the chat's address must be inside the network, the Chrome server must be a local install with its reporting to Google off, and the assistant never gets Chrome's own tools. Every consultation shows you the exact text first.

## 0.196.0

- **Choose what the decision model picks, per chat**: **Picks** beside the mode picker - off, skills, tools, or skills & tools. Skills only is often enough (a good skill names its tools) and is quicker. The chat keeps the choice, and so does a new chat started from it. It now also reads the two messages before your request, so a follow-up like "now do the same for production" is understood.
- **Fire Code monitoring triage** now sees the alerts themselves (the first ten, with their rows), not only the headline.
- **The startup bar shows short folder names** instead of whole temp paths; hover for the full path.

## 0.195.0

- **D3 is asked the way it is built to be asked.** D3 answers on its own decision API (`/v1/systemone`), not chat completions; Light Code now uses it, with a probability for every option. If your gateway puts D3 at another path, type it in Settings → Agents → Decision model → **Endpoint**; blank tries `/systemone` and falls back to chat completions for other decision models.
- **The decision model picks the skill and the tool too**, in any mode: switch it on for a chat with **Skills & tools** beside the mode picker; the chat keeps it, and so does a new chat started from it (+, a handoff, a new Fire Code tab). Before each reply it suggests the skill to read and the tool to use, as advice added to your message - at most 4 seconds, usually much less.
- **Fixed: a specialist could forget what it had been told earlier in the same reply** when another part of Light Code looked up the tool list at that moment; it now keeps its context.
- **More from a decision model**, each with its own switch: a first pass for the Anti Hallucinator (steps it is sure of are reviewed with the next one, never skipped), **decision steps** in the Strategy window (it picks which connector to follow), hand-over scores against a connector's contract, suggestions of a better-fitting specialist in Agent team, telling when a rewritten plan is new work, and (Fire Code) announcing monitoring alerts louder or quieter by whether they need you now - never quieter for red.
- Help updated throughout for the recent changes.

## 0.194.0

- **Decision models (such as D3 from vLLM Semantic Router).** Set one up under Providers as an OpenAI-compatible profile and choose it in Settings → Agents → Decision model. In Agent team mode it then sends each message to the specialist it picks, when it is sure enough (0.75 by default); a note above the message box says where it went, with **Answer it yourself** to take it back. It also judges strategy loop conditions (0.8 by default). **Test decision model** shows what your endpoint returns and what was read from it. With no decision model chosen, nothing changes.

## 0.193.0

- **Skills and Python tools load much faster** - the folders kept in step with a bucket especially. They are read in one go, in parallel (by the Rust helper where there is one, otherwise by Node), and a file that has not changed since the last load is not read again.
- **Suggestions while typing** (Settings → Appearance, off unless turned on). The chat's model suggests the rest of what you are typing, in grey: Tab takes the next word; Ctrl+Space, or Right arrow at the end, takes all of it; Esc hides it.
- **AutoSys dependencies and predecessors find conditions wherever the server puts them** - any spelling, one level down, or in raw JIL text. When a job shows none, the answer lists the fields the server returned, so a server that leaves the condition out is no longer reported as "no dependencies".

## 0.192.0

- **More AutoSys tools.** `autosys_run_stats`: how long a job usually runs (typical, average, fastest, slowest) and, for a job running now, an ETA in local time with the likely latest finish and a warning when it is running longer than usual. `autosys_usual_start`: when a job normally starts - from its run history, and for a job started by a dependency, worked out from its predecessors' definitions and run times. `autosys_predecessors`: every predecessor of a job, all the way up to the topmost jobs, with each one's status and whether its condition is met.

## 0.191.0

- **"+" keeps the strategy.** A new chat started from a chat that uses a strategy - "+", New chat, or a new Fire Code tab - now uses the same strategy, its loops starting fresh; pick another or press Stop using to change it. A chat with no strategy still gives a new chat with none.
- **Fewer slow starts.** The host starts with more background threads for file reads, so one slow network share or drive can no longer hold up every other file it reads.
- **A slow start no longer holds up your first message for minutes.** A message sent while the chat is still getting ready waits at most 20 seconds for skills and 45 for tools, then is answered with what has loaded; the rest is there for the next message.
- **The startup bar says which step is slow** - the skills or tools folder being read, or the Python step under way - and the log names every step that took more than two seconds.

## 0.190.0

- **Custom roles work with `ask_agent` and in strategies.** A role made in Settings → Agents was refused as "no such role" however it was assigned. It is now found by its id or its name, and the strategy tells the agent the id to use beside a custom role's name.
- **Following a strategy no longer fills up the main chat.** Each specialist already works in its own process with its own memory; now the hand-over between steps goes directly from one specialist to the next, and the main chat receives only each specialist's short summary. The full answers stay in the strategy record, readable with `strategy_history`.
- **A bar over the message box says what a chat is getting ready** when it starts or wakes up - each MCP server still starting, Python tools, skills, the model gateway's sign-in - with how long each has taken so far.
- **Hand off automatically**, beside Compact automatically under the token bar: when a chat reaches its context limit, the assistant writes a handoff and a new chat starts from it and carries on by itself. The old chat stays in History.
- **No step limit** (Settings → Approvals): let the agent run until it finishes, you press Stop, or it fails the same way three times in a row - with the Anti Hallucinator on, it is watched and steered as it goes. Scheduled runs keep their limit.

## 0.189.0

- **A strategy stays with its chat.** Each chat keeps its own strategy, or none - a new chat starts with none. It now comes back whenever the chat does: after the window reloads, when a Fire Code chat wakes from sleep or restarts after a crash (before, only reopening a chat from History brought the strategy and the plan back), and even when it was chosen before the first message was sent. A handoff still carries it into the new chat.
- **Every new topic follows the strategy.** The agent is told the strategy applies to each request in the chat, not only the first, and proposes a new plan through it for a new topic; that topic's back-and-forth loops start with their full number of rounds instead of finding the last topic's rounds used up.

## 0.188.0

- **Strategy: connect boxes, and a new kind of box.** A box in the Strategy window is now one step of the flow: connect it like a step - from its own dot on the right edge, or with Connect to... when it is selected - to a step or another box, and connect steps and boxes into it. What leads out of a box is followed only once every step inside has answered; what leads in is given to every step inside. Besides the parallel box there is **Add a box**, for a group of steps done one after another (in the order of the connectors between them, else as drawn); either kind can be switched on the right. A back-and-forth still joins two steps.
- **Instructions for each step take `@` files.** The instructions box of a strategy step is larger and works like the message box: type `@` to pick a workspace file or folder, and its contents are attached each time that specialist is asked, with the same confinement and deny list as in the chat. The files named are listed under the box. Left empty, the main agent still decides what to ask that step.
- **Chats start answering sooner after a crash or a restart.** Every chat remembers what each MCP server offered, in one file shared by the codebase's chats, so a newly started chat offers those tools at once and replies without waiting for every server to start; a server keeps starting in the background and a call to one of its tools waits for it. A server with nothing remembered is waited for at most 45 seconds. Each MCP server is also started once per chat now: a message sent while the servers were still starting used to start each of them a second time. The agent log names whatever is slow to start with a `[startup]` line.

## 0.187.0

- **`@` finds folders by name.** Typing `@reports` now offers the `reports/` folder and the files in it, even when no file name contains the word; choosing a folder keeps the picker open inside it, and typing a path such as `@src/reports/` searches inside that folder.
- **Holds on through a slow or unreliable network.** A connection to the model gets a minute to come up instead of ten seconds, and a reset connection, a slow name lookup or a timeout is now tried again by itself ("Retrying in Ns", with the reason). Before, these errors were reworded in a way that hid what they were, so none of them was ever retried and the reply failed at once.
- **Waits longer for a slow gateway to start answering**: 150 seconds instead of 45, which failed on a slow office network while other clients got through.
- **The first reply of a chat comes sooner.** Python tools, skills, the gateway sign-in and its connection are prepared as soon as the chat opens, while you type, and the first message no longer waits for them one after another. The search tool's list of indexes is kept for five minutes instead of being fetched on every message.

## 0.186.0

- **Charts and pivot tables in Excel.** `excel_chart` creates, changes, lists and deletes charts from data in a sheet - column, bar, line, pie, doughnut, area, scatter, bubble, radar, and on Excel 2016 or later histogram, pareto, waterfall, treemap, sunburst, box-and-whisker and funnel - with titles, axis titles, legend, data labels, number format, and combo charts (series of different types, a secondary axis). It can take a picture of a chart so the assistant checks it shows what you asked, and reports which cells each series plots. `excel_pivot_table` builds pivot tables from column headings - rows, columns, filters, values (sum, count, average, max, min and more, or as a percentage of the total, row or column) - on a new sheet, optionally with a pivot chart, and returns the numbers; it also reads, refreshes and deletes them. The approval shows the data's headings and flags any name that is not one. Both ask every time and leave the workbook unsaved.
- **A Files button in the chat header** lists the files in the folder the agent works in, newest first - made for folders of reports and workbooks with no git. "This chat" shows what this conversation made or changed (with the tool and the reason it gave), each row says the kind, size, when it changed and a line about its content, and opening a row shows more (line counts, a workbook's sheets, the start of its text) with Open, Show in folder and Mention in message.
- **The assistant can set up DevOps connections for you** (`devops_setup`): Confluence, Jira, Bitbucket, Jenkins and AutoSys. It gathers the settings, you approve them, then a password box takes the token or password straight to secure storage - the assistant never sees it. It builds technical values itself, such as the `Basic <base64 of user:password>` sign-in an AutoSys API gateway forwards, saves exactly as Settings → DevOps does, and runs Test connection. Forms can now have password fields, whose values are never given to the assistant.
- `--resume-interrupted`: continue the turn the last run was cut off in (Fire Code passes it after a crash).

## 0.185.0

- **Choosing a Gemini model works.** The model list loads as soon as a base URL and key are entered, with no model chosen first; every page of Google's catalogue is read (newer models such as Gemini 4 were past the first page), and only models that can chat are listed. If the list cannot load, the reason is shown under the dropdown instead of in the chat, and the dropdown no longer sits on "Loading…". Test Connection shows its reason in its own result the same way.
- **Gemini no longer refuses a tool schema over `propertyNames`.** The schema cleanup for Gemini (used by GitHub Copilot models and the specialists' Rust process) now keeps only the keywords Gemini accepts, instead of removing a list of known-bad ones.
- **Spent API credit is reported at once.** Gemini answers "prepayment credits are depleted" with HTTP 402 and RESOURCE_EXHAUSTED; that was retried three times as if it were an overload. A 402 or a billing message is now shown straight away.

## 0.184.0

- **Tables, charts and diagrams stay compact in a wide window.** Tables are as wide as their content instead of the whole reply, and a chart or diagram that asks for no size is drawn at most "large" (680 pixels) instead of full width - so in Fire Code they no longer stretch across the screen, while the text beside them still uses the full width. Nothing changes in VS Code's narrow panel.
- **A tab opened for another agent's request archives itself once it has answered** (it stays in History), unless it stopped to ask you something, failed, or is the tab you are looking at.

## 0.183.0

- **Agents can ask each other across codebases** (in Fire Code). With `ask_codebase_agent`, a codebase's agent asks another codebase's agent for help or to do something there - you approve it, seeing the exact request. Fire Code opens a new tab on that codebase without switching to it; that agent works on the request with its own tools and asks for its own approvals in its tab, and its answer comes back to the first agent. Chains stop three asks deep.
- **Another codebase's JupyterHub libraries**: `hub_inspect` and `hub_run` take `hub`, so the agent can see what is installed on another codebase's server (a named server included), read a function's signature or source, or run code there - in a kernel of its own, approved each time.

## 0.182.0

- **Ready for Gemini through an OpenAI-compatible gateway** (Gemini 3, 4 and later; nothing changes for Qwen or any other model on the same wire). Thought signatures are kept and sent back with every tool call - Gemini refuses the next request without them - including in chats reopened from History. Tool schemas are sent in the form Gemini accepts, with limits and defaults kept in the descriptions and free-form objects (such as `call_tool`'s arguments) offered as JSON text and turned back for the tool. Tool calls are kept however Gemini ends its stream, its thoughts are shown when Thinking is on, and a few lines of guidance cover its habits with tools. Every tool parameter now has a description.
- **A tool call is no longer lost when a stream ends without saying "tool_calls"**, and when a model sends several calls at once it is told which ones did not run.
- **A new chat with a handoff carries on by itself**: its first turn starts at once, with nothing to send.
- **JupyterHub connections recover by themselves.** A dropped kernel connection reconnects to the same kernel, so its variables survive; a run cut off mid-way finishes from what the hub kept; a connection that went silent is noticed; every hub call has a time limit; and a hub server stopped by idle culling is started again. No agent restart needed.

## 0.181.0

- **A search connection's type now has to match its server.** Test connection speaks the type the connection is set to (it used to test everything as OpenSearch), each connection in Settings → Search shows its type, and indexing into the wrong kind of server says so - "answers like OpenSearch, but this connection's type is Qdrant" - instead of only "Could not read collection ... (HTTP 400)", which read like a bad index name.
- **Skill warnings are logged once**, when they change, not again on every reload after a bucket sync.
- **Under Fire Code, the agent records why it stopped**: a Node crash report on an out-of-memory stop (in `crash-reports` in its data folder), its memory every ten minutes with a warning near the heap limit, and how it exited.

## 0.180.0

- **Checked contracts.** A connector's **Required items** (one per line) are checked after every hand-over: the specialist is told the format, and Light Code asks it again - twice at most - for any it left out before anything moves on. The main agent is told if a hand-over is still incomplete; the exchange log marks each contract kept or what was missing. **The agent proposes contracts** for connectors without one (`set_strategy_contracts`), and you approve each change.
- **Help is up to date**: checked contracts and agent-proposed contracts, editable observer instructions, the Rust helper in the Windows Node host and its two agent modes, and the Settings tabs as they are now (Team reviews, Add-ons, Strategy beside the mode picker).

## 0.179.0

- **A chat reopened from history keeps its strategy and its plan.** Both were dropped when a chat was read back from disk, so after reopening one the agent no longer followed either. **The record of what passed between specialists holds what the main agent asked**, not the specialists' own instructions, so it no longer reaches the main agent's context. A strategy is now tested end to end against a running host - set, followed, its rounds counted and the last refused, recorded, explained, and reopened - with specialists in the host and in their own Rust processes.

## 0.178.0

- **The agent now knows the strategy in every mode**, from your next message: it was given only in Agent team mode, so with Auto selected it was never told. The Strategy button shows in every mode once a specialist is assigned. **Fixed: a scheduled run removed the chat's plan and strategy** - it put the conversation back afterwards but not those two. **New chat with handoff keeps the strategy.** The window lists every contract when nothing is selected.

## 0.177.0

- **"Start a chat" from a monitoring alert carries the alert again.** The new chat's box was empty: the text was sent to the page in a shape it did not read. It now holds the alert, its history pointer and the dashboard's explanation, ready to send.
- **Agent team mode no longer needs the expert**: any assigned specialist enables it.
- **Help knows strategies**: ask Light Code how to draw one, connect steps, set a back-and-forth, use a parallel box or see what the specialists agreed (`light_code_help`, topic Strategy).
- **Connecting steps is easier to find.** Select a step and press **Connect to…**, then click the step it should lead to (connect them again the other way for a back-and-forth). Dragging from the dot still works. An empty chart lists the steps to follow.

## 0.176.0

- **Code mode is gone; Auto is the default.** Auto has the same tools; a chat or setting that used Code opens as Auto.
- **Strategy** (Agent team mode, beside the mode picker): draw how the main agent uses its specialists - click a role to add it as a step, drag to arrange, drag from a step's dot to another to connect them. A two-way connector is a back-and-forth (the programmer works, the tester checks, and back) that repeats until a condition you write is met, or at most N rounds. A step can be read-only - it cannot change anything. Strategies are saved and reusable; each chat uses one or none. With one in use, the agent first proposes a plan that follows it, and Light Code counts each loop's rounds from the consultations that ran, asks the judging role for a verdict, and stops a loop at its maximum.
- **Each step can carry your instructions** (the ✎ on it), sent to that specialist whenever it is consulted under the strategy; a step without them is left to the main agent's plan. **The window shows what is running**: the step at work glows, the Now panel names it with each loop's round and verdict, and the Strategy button shows who is working.
- **Parallel boxes**: draw a box and drop steps into it; those specialists are consulted at the same time, each in its own process (`ask_agents`). **Contracts**: a connector can say what passes along it, and both specialists are told. **What passed between them**: every consultation under the strategy - what was asked, answered, the loop's round and verdict - is kept with the chat and shown in the window per step or connector; "Ask the agent why" has the main agent explain it from that record (`strategy_history`). Approvals from specialists working in parallel are shown one at a time.
- **Each specialist works in its own process with its own context**, in every mode: it remembers earlier questions in the chat, and near its context limit it writes its own key points and starts a fresh session with them. The main agent sees only its answers. Its tool calls run through your approvals, and the prompt names which specialist is asking.
- **The Auditor's and Anti Hallucinator's instructions can be edited** (Settings → Project), with Reset to default; the reply format they must follow is always added, so an edit cannot break them.

## 0.175.0

- **Team admins and owners' approval** (Settings → Project → Team admins, kept in the team's OpenSearch index): the first admin list saved for a project wins, and after that only an admin can change it - read-only for everyone else. Ids are Windows user ids, never names. Whoever creates a skill or tool owns it; a change by anybody else is not written but sent to the owner or an admin, and nobody - its author included - uses it until it is approved. **Settings → Team reviews** (admins, and owners with something to decide) lists what waits, for how long, with the diff, to approve and publish or reject.
- **Auditor** (Settings → Project, per project): records everything the agent does - your requests, its reasoning, every tool call, every approval with the literal action you were shown, every result, how each turn ended - to a journal on this machine with secrets removed, and to your own OpenSearch index (`light-code-audit-<you>`) when OpenSearch is connected. It tells you at once when the agent does something dangerous or not allowed (a command marked risky, a change outside the workspace, a refused path, a tool outside the mode) - a warning in the page. With a model chosen it also reviews each batch of steps and raises its own alerts.
- **Anti Hallucinator** (Settings → Project): watches the agent's reasoning and results, and when it states something the evidence does not support, contradicts a result, drifts from what you asked or loops, sends it a short note at its next step - shown in the chat as the reviewer's, never counted as your words, granting no permission.
- **Each runs as its own process with its own context and its own model** (Rust: `fire-fs watch`), using the chosen profile's auth and certificates exactly as the chat does. Every reply carries the observer's running notes, so near its context limit a fresh process starts from them - nothing has to be written when the context is full. A process that keeps failing is stopped and said so; recording never depends on it.
- **`read_audit_log`**: agents can read the audit record back for later analysis - a summary (counts by tool and day, alerts, sessions), then the records with filters; rows go straight into the dataframe tool.
- **Rust tools on Windows without Fire Code**: the package carries the slim Rust helper (fast file, table and SQLite tools, the directory lookup, and the observers). Fire Code's full helper is still used when it is installed.

## 0.174.0

- **A crashing Python tool no longer crashes the agent.** When `python.exe` crashed (Windows' "stopped working"), the next request written to the dead worker raised an error nothing listened for, and that ended the whole agent. Every program Light Code starts now has that error handled, and the agent logs a stray error and keeps running instead of stopping. The failed call says why the worker crashed - the Windows code in words and Python's last lines (`PYTHONFAULTHANDLER` is on for tools).
- **Nothing typed or done is lost to a crash.** The conversation is saved during a turn - after your message and after each tool result - not only when it ends, and the message you are typing is kept by the agent as well as the page, so a restart on a new port brings it back.
- **Tokens burned by each team member**, in Settings → Usage: input, output and cached tokens by person - with each person's share, a trend line and their models - and by model, against the previous period. The providers' own counts (estimated, and said to be, where a provider gives none). Recorded only into the team's usage store, like the rest of the dashboard: counts and the model, never the text. `usage_stats` can return them as rows.

## 0.173.0

- **The token bar shows the real count.** It read 175k of 262k while the gateway refused the request as too long: the bar was a 4-characters-per-token estimate, and code, JSON, paths and logs take more tokens than that. OpenAI-compatible gateways and vLLM are now asked for their count (Anthropic and Gemini already send it), the bar shows it after every reply, and it corrects the estimate for that model - so the bar, and the point where compaction starts, follow what the model really holds. A refusal that states the prompt's size corrects it too. A gateway that rejects the usage request is asked again without it.
- **AutoSys patterns use `=@`**: `JOB*UK` is sent as `filter=name=@JOB*UK`. It was sent as `name==JOB*UK`, an exact match, and found nothing. A single job name keeps `==`.
- **Export and import AutoSys on its own**: a new **AutoSys** section carries the site, addresses, gateway, test job and read-only setting - not your user name or any secret. Imported alone it replaces only the importer's AutoSys settings. DevOps now covers Confluence, Jira, Bitbucket, Jenkins and the team repository.

## 0.172.0

- Answers Fire Code's request for a monitor file's history (Bitbucket commits, else git) and its Refresh sync request, which 0.171.0 refused.
- **The JetBrains panel follows the IDE's theme.** In a dark PyCharm or IntelliJ it opened light, because the embedded browser always reports light. The plugin now tells the page the IDE's theme at load and on every theme change; Appearance → System means the IDE's theme there, and Light or Dark still override it.

## 0.171.0

- **Underscores in replies are kept.** `job_status_flag`, `PAY_*_USD`, `__init__` and other names with underscores lost them in a formatted reply, read as italics or bold. An underscore inside a word, or around a single dunder name, is now text; `_this_` and `__these words__` still emphasise.
- **Skills and Python tools record who saved them last** (`updated_by:` / `__updated_by__`), beside the author, version and time they already carried. The author stays whoever wrote it.

## 0.170.0

### Patch Changes

- Help: deleting a monitor’s history older than a number of days.

## 0.169.0

### Patch Changes

- Help: a check chosen in Fire Code’s monitoring History shows its whole grid straight away.
- Fire Code monitoring: the team index can hold a check's whole grid (`writeGrid`, `grid`, a `hash` field added to existing indexes), so every member sees every row.

## 0.168.0

### Patch Changes

- Fire Code's Rust tools (`find_files`, `grep_files`, `big_file` search, `query_table`, `query_sqlite`, `dataframe`) take `records: true` and answer as a JSON list of records, so a monitor can use them directly; `monitor_create` and `monitor_check_tool` say which source to prefer.
- The team monitoring history can delete one of this person's checks.

## 0.167.0

### Patch Changes

- Fire Code monitoring: the team history can be read for one day (`until` on the history query).
- Fire Code monitoring: `probe` - whether a monitor's tool can run on this computer, by the same lookup a check uses (`monitorToolHere`), without running it.

## 0.166.0

### Patch Changes

- Fire Code monitoring: a monitor that is a copy from the team’s bucket or team repository can be changed and deleted from the dashboard - this host writes the change to the bucket or commits it to the repository, and a deletion uses the same "Delete everywhere" as Settings → Skills.
- Settings → Python → **Check for new team tools** pulls the team’s bucket tool folders and the team repository now and reloads, so a colleague’s new tool is offered for approval at once instead of at the next 15-minute sync.
- The Python tab shows the tools already approved straight away (“Starting Python…”) instead of waiting for uv and Python to start.
- Fire Code monitoring: the template for a monitoring tool called another tool with a dict (`call_tool("x", {...})`), a `TypeError` before the call left the tool - it uses keyword arguments now. The guidance prefers Polars to pandas, and `monitor_check_tool` says whether Polars is installed.

## 0.165.0

### Patch Changes

- Fire Code monitoring: a monitoring tool that calls another Python tool more than once now works in the background check. The worker forgot which tool was running after the first nested call, so later calls were judged against the wrong tool and refused - which read as an approval problem.
- Trying a monitor in a chat (`monitor_create`, `monitor_check_tool`) runs its tool’s calls under the same rule as the background check, so a monitor that passes in the chat also passes when Fire Code runs it.
- `monitor_create` makes a **personal** monitor when nobody said who it is for and the team’s OpenSearch history is not set up, instead of refusing over a missing setting.

## 0.164.0

### Minor Changes

- Test connection Details now lead with **Likely cause** - the failing step in plain words - for every DevOps product. AutoSys says when its server pages an answer, so a pattern that found only some jobs explains itself.
- Python tools may call the built-in reading tools they declare in `__tool_calls__` (approved with the tool, and still asked per call in a chat).
- Fire Code monitoring: team history in OpenSearch, schedules by time of day, alert history and explanations, `monitor_history`.

## 0.163.0

### Minor Changes

- Fire Code monitoring: the agent tools (`monitor_create`, `monitor_status`, `monitor_show`, `monitor_control`) and the background executor they run in. Nothing changes outside Fire Code.
- `--control-stdin`, `--monitoring`, `--monitor-executor` and `--extra-tool-folder`, passed by Fire Code.

## 0.162.0

### Minor Changes

- **AutoSys on a server with its own addresses.** A pattern such as `JOB*UK` now works where the server has no pattern status address: the matching jobs are listed and each one's status read in turn (one job falls back to a definition carrying its status). Test connection passes on the job list too, and a 404 says what to do next.
- **The assistant finds and keeps the addresses.** `autosys_check_addresses` tries the saved addresses, the usual layouts (`/v1`, `/AEWS`, `/AEWS/v1`, `/api/v1`) and anything read on the office wiki, with a job you name, and shows what each answered. `autosys_set_addresses` saves the working ones after you approve - always asked, each changed address tried live in the prompt, paths on your own site only, never in a schedule or with read-only access.
- **Share them with the team**: Settings → Export → **AutoSys addresses** carries only `autosys.paths`; importing it changes nothing else of the importer's.

## 0.161.0

### Patch Changes

- Help: how to run and debug a branch opened in Fire Code.
- **Copying a folder into a new branch folder.** `branches.copyFiles` now takes folders as well as files - for example an uncommitted `.vscode` - copying only what the branch does not already have. Help explains .vscode and virtualenvs in branch folders (a venv is never copied: it records absolute paths).

## 0.160.0

### Patch Changes

- **A repository with no commits yet now says so** when you open a branch, instead of showing an empty list and an empty "starting from" box. Git makes a branch with the first commit, so make one (Commit and push, or ask the agent) and the branches appear. Make branch is also disabled, with the reason on hover, whenever there is nothing to start from.

## 0.159.0

### Patch Changes

- **A new branch starts from the main branch by default.** In VS Code's New branch… and Fire Code's New chat on a branch, the "starting from" choice now defaults to the repository's main branch - the one the remote marks as default, else main, else master - instead of whatever branch is checked out. Any other branch can still be picked; the list marks the main branch and the one the codebase is on.

## 0.158.0

### Minor Changes

- **Several branches of one repository at once.** VS Code: **Light Code: Open Branch in New Window** (also a branch button in Source Control) opens a branch - existing, fetched from the remote, or new - in its own folder beside the repository and its own VS Code window, where running, debugging, terminals and Light Code all use that branch. **Light Code: Branches** lists the branch folders with their state and closes one safely. Fire Code: **New chat on a branch…** opens a branch as a chat tab working in its own folder; each tab shows its chat name with the branch underneath (trimmed when long, keeping a Jira key whole, full name on hover) and renaming a chat never changes its branch; **Close branch…** removes the folder. Git keeps it safe: one branch in one folder at a time, a close checks for uncommitted and unpushed work first, and the branch itself is never deleted. Optional per project: files to copy into a new branch folder (such as .env) and a setup command (such as pnpm install), run once. Commands and debug sessions get LIGHT_CODE_BRANCH and LIGHT_CODE_PORT_OFFSET so two branches can run at once. Codebase instructions, settings and approvals are shared by a repository's branches.

## 0.157.0

### Minor Changes

- **Create, copy and change Jenkins jobs.** `jenkins_write_job` creates a job, copies an existing job into a new one, or changes a job - most often its parameters: add one, change a default, its choices or its description, or remove one (string, text, boolean and choice parameters). Anything else - script path, branch, schedule, agent label - is an exact edit of the job's configuration. "A job like platform/api but with a hotfix branch parameter" is one copy with new parameters. It always asks first, showing the diff of the configuration Jenkins will be sent, and cannot be set to always allow. It never deletes a job, never creates or copies over an existing one, refuses to save if the job was edited on Jenkins after you were shown the change, and is removed by "My access is read-only".

## 0.156.0

### Minor Changes

- **New skills and tools are for the team by default.** The assistant no longer asks; a skill or tool becomes personal only when you say so ("just for me", "keep it private").
- **Delete everywhere.** Each skill (Settings → Skills) and tool (Settings → Python) has **Delete everywhere**: the first press lists exactly what will go - every copy on this computer, the objects in each S3 bucket folder and its files in the team repository - and the second removes them. Bitbucket cannot delete a file through its REST API, so each repository file is replaced by a one-line "deleted by you on <date>" marker; history keeps the old version, and every Light Code treats it as gone - colleagues' unchanged copies in folders Light Code syncs are removed at their next sync, while a copy someone changed or keeps in their own project folder is reported in red rather than removed. The repository goes first, and if it refuses (someone changed the file meanwhile) nothing else is removed. Writing a new one of the same name brings it back. A button only - the assistant cannot delete for the team; on a shared server only an admin can.

## 0.155.0

### Minor Changes

- **Choose "Only me" or "The team" when a skill or Python tool is created.** The assistant asks who it is for (unless you said). **Only me** keeps it in your personal folder on this computer (%LOCALAPPDATA%\light-code\personal), used in every project in VS Code, Fire Code and the Node host, and never uploaded to a bucket, committed to the team repository or sent to the team skills pool. **The team** saves it where your team shares - the team repository and/or the bucket folder marked "Publish". The approval prompt says which before anything is written, and updating one keeps it where it is. Personal skills are marked **only you** in Settings → Skills and can be removed there. Not offered on a shared Node server.

## 0.154.0

### Minor Changes

- **New skills and Python tools are saved outside the project while the team repository is on**, in a folder of the repository's own (the panel shows the path), so they never land in the project's git. A folder you chose in Settings → Skills or Settings → Python, or an S3 bucket folder marked "Publish", still takes precedence. Skills and tools already in the project's .lightcode folders keep loading and are still committed.
- **Fixed: the agent could not read skills kept outside the project.** Skills in S3 bucket folders or the team repository's copy were outside every folder the agent may read: VS Code asked permission for each one, and Fire Code refused them. Every skill and tool folder is now readable without asking.
- **Fixed: after switching the S3 bucket folders off, editing a skill that came from the bucket showed as a conflict.** It is now committed as an ordinary update.
- The team repository needs no S3 bucket: a new user can set up Bitbucket, fill in the panel and press Sync now.
- **Hitting the model's context limit now suggests a new chat with a handoff.** The error offers **New chat with a handoff** (beside + at the top) alongside Compact now: the assistant writes up the chat - goal, decisions, what is done, next steps - and a new chat starts from it, so the work carries on.

## 0.153.0

### Minor Changes

- **Switch the S3 bucket folders off safely once the team repository has everything.** Settings → DevOps → Team repository → *Use the repository instead of the S3 bucket*. **Check** syncs the bucket and the repository, then confirms every skill and tool in the bucket folders is in the repository with the same content, and lists anything that is not (not committed yet, or different). **Switch bucket folders off** is offered only after a clean check, and checks once more before acting. It switches the skills and tools bucket folders off together, and only unticks them: nothing is deleted in the bucket or on disk, and ticking them again in Settings → S3 undoes it. Afterwards new skills and tools are saved in the project's folders and committed to the repository, and what came from the bucket keeps loading from the repository's copy. Both buttons are disabled, with the reason, when no bucket folder is syncing skills or tools.

## 0.152.0

### Patch Changes

- **Fixed: the team repository panel showed false "Not synced - changed both here and in the repository" warnings.** When a colleague's edit reached the repository before your S3 bucket sync brought it to your machine, your unchanged copy was reported as a clash. Now only a file changed on both sides is red. A file that is newer in the repository while yours is unchanged is listed in grey as "Newer in the repository" and clears once the bucket catches up. Line-ending differences (Windows CRLF against LF) and a leading byte-order mark no longer count as changes. Existing sync records carry over; the next sync clears the false warnings.

## 0.151.0

### Patch Changes

- **Fixed: the team repository committed almost nothing when skills and tools live in an S3 bucket.** It committed only the folder new skills are saved in and skipped every file a bucket sync had brought down, so a team keeping its skills and tools in a bucket saw one skill and no tools reach the repository. It now commits everything skills and tools load from - the save folder, the project's `.lightcode` folders and every S3 bucket folder (never the repository's own copy). Two people committing the same bucket file agree rather than conflict, and an edit made in the bucket is committed by the next sync. The same name in two folders on one machine: identical is one file; if they differ, the one Light Code uses is committed and the other is listed under Needs attention. Press **Sync now** once after updating.

## 0.150.0

### Minor Changes

- **AutoSys: runs today or in the last N hours, and who started them.** `autosys_runs` takes a list of jobs and reports each run's start, end, status and exit code, and whether it ran on its schedule, was started **by hand** (with who sent the start and when) or was an automatic retry. It reads the server's run history and event history; where your server keeps those elsewhere, set `autosys.paths.runHistory` / `eventHistory` - the tool says which is missing. A run with no event record is reported as "not known", never guessed.
- **AutoSys Test connection can check a named job.** Fill in *Job to check in Test connection* and the test reads that job's definition - the same request as `<site>/job/<name>` in Postman.
- **Python tools that always ask.** A tool with `__always_ask__ = True` at module level asks before every run for everyone who has it: no "Always allow", and no auto-approve covers it. Ask the assistant to add it when it creates the tool.
- **Banned calls for Python tools.** Settings → Python → *Banned calls*: functions or modules no tool may use (`os.system`, `subprocess`, `someLib.someFunction`). Every tool is checked when it loads and before each call, through import aliases, and refused with the line named.
- **A team repository for skills and tools.** Settings → DevOps → *Team repository for skills and tools*, offered once Bitbucket is set up and using its token: a project, repository, branch (created from the default branch if main is protected) and folder. Existing skills and tools are committed on the first sync, changes are committed as you make them, and colleagues' are brought back every few minutes. Nothing is overwritten - a file changed on both sides is listed, not replaced; a deleted skill or tool stays in the repository. Only your own files are committed, never copies synced from an S3 bucket, so the two syncs cannot bounce files. Included in export/import under DevOps.
- **"Needs attention" shows background failures**: a team repository or bucket sync that failed or skipped a file, and Python tools that did not load, first in Settings → Usage.
- **Fixed: a tool approved in VS Code had to be approved again in Fire Code.** Approved tool code is now one list per Windows user (`%LOCALAPPDATA%light-codeapprovals`), shared by the extension, the Node host and Fire Code; Fire Code's earlier approvals are carried over.
- A skill identical in two folders (yours and a synced copy) is no longer reported as shadowed.

## 0.149.0

### Patch Changes

- **Fixed: AutoSys requests went to the wrong address (HTTP 404).** Every request added /AEWS to the site address, so an address that already ended in /AEWS asked for /AEWS/AEWS/... . The site address is now used exactly as you type it - include the web services prefix, e.g. https://autosys.example.com:9443/AEWS - and only the resource and its query are added (/job-run-info?filter=...). Test connection's Details show the exact address used. If you set request paths by hand in config (autosys.paths), they are unchanged.

## 0.148.0

### Minor Changes

- **"My access is read-only" on every DevOps connection** (AutoSys, Jira, Confluence, Bitbucket, Jenkins). Ticked, the tools that would change something there are left out entirely and the reading tools tell the assistant the access is read-only - so it explains what someone with access would need to do instead of trying, and you are never asked to approve a change the server would refuse.
- **More ways to read AutoSys.** Status can be narrowed by machine ("what is running on host X"), by time ("what failed in the last 6 hours") and to long runners ("running longer than 2 hours", with how long). Finding jobs can be narrowed by machine, owner, box, type, calendar or text in the command ("which jobs call load_gl.sh"). New: `autosys_machines` (machines like autorep -M, with the jobs running on and defined on one), `autosys_schedule` (what starts in a time window or on a day, from start times, days and run calendars), `autosys_calendar` (a calendar's dates, or whether a day is in it) and `autosys_global_variables` (like autorep -G). A server that answers one of these somewhere else is told which address setting to change.
- **Test connection shows its details.** Under the result, **Details** lists every request it made - the gateway's token request first - with the address, HTTP status, response headers and the start of the body; passwords, tokens and secrets are masked, and **Copy details** puts it on the clipboard for whoever runs the service. It opens by itself when the test fails.
- **Clearer sign-in errors from DevOps sites**: messages now name the HTTP status (401 not signed in, 403 forbidden) so they can be compared with Postman, and AutoSys and Jenkins are no longer told about a "personal access token" they do not use.

## 0.147.0

### Patch Changes

- **Fixed: Save SVG and Save PNG on a diagram did nothing** in VS Code and Fire Code. They used a browser download link, which neither window acts on. They now open a Save dialog (VS Code's own; a Windows one in Fire Code, starting in Downloads), show "Saving…" while it works, then say where the file went - or why it could not be saved. In a plain browser they still download.
- **Buttons show they are working.** A button that sends something to Light Code (Save, Test connection, Sync, Send…) now shows a small spinner and a busy cursor until the answer comes back, instead of looking like nothing happened for a few seconds.

## 0.146.0

### Minor Changes

- **Choose which skills go to the team.** Settings → Project → Team skills → *Choose which skills to send*: untick a skill to keep it to yourself. The choice is remembered, the Send button counts what goes, and a skill you untick after sending it is taken back from the pool on the next Send (only your own copy). Check status shows it as "kept to yourself".
- **Defaults for a skill's inputs.** Settings → Skills → a skill → *Defaults for its inputs*: placeholders written `{{name}}` or `<NAME>` are offered as boxes, and any other input can be added by name. The assistant uses them instead of stopping to ask, says which it used, and still asks for anything without a default; a value you give in the chat wins. Kept in your own settings, never in the skill.
- **Fixed: codebase instructions were easy for the model to ignore.** They sat in the middle of a long prompt, followed by thousands of words of tool and mode guidance. They now come last (before only a chat's plan) and are named at the very start, with plainer wording that they apply to every reply.
- **AutoSys through a gateway: paste the sign-in header value yourself.** With *Also send an AutoSys sign-in header* ticked, a new *Header value* field takes the whole value (for example `Basic ` + base64 of username:password). It is sent exactly as stored on every AutoSys call, beside the gateway's Bearer token, in the header you name (for example `x-api-authorization-header-for-service-provider`), and kept in secure storage - the username and password are then not needed.

## 0.145.0

### Patch Changes

- **Fixed: enabling an add-on could fail out of sight and leave no tab.** If starting it threw, the add-on list never came back to Settings, so no Linux tab appeared, and the reason went to the chat behind the Settings page (Fire Code showed nothing at all). Now the add-on stays enabled and its tab appears whatever happens; the reason is shown on the Add-ons tab, with the add-on's log and a **Start again** button; a failure preparing one add-on no longer stops the other MCP servers starting; and a start-up failure when Light Code opens is shown on the Add-ons tab too, with the full error in the log.

## 0.144.0

### Minor Changes

- **Set up SSH key**, one press on a Linux machine that signs in with a password: makes one key for this PC (`.ssh\light-code_ed25519`, reused for every machine), adds its public half to the machine's `authorized_keys` using the stored password, proves the key works, then switches the machine to it. A button only - the assistant cannot call it.
- **An add-on's tab lists the tools it gives the assistant**, with whether each asks first.
- **Add-ons installed globally are found with nothing to set**, also where `npm config set prefix` moved npm's folder, and beside node.exe (nvm-windows).
- **Fixed: "New chat with a handoff" refused straight after a reply** with "A reply is still running": the reply had said it was done but was still saving the chat. The button now waits for that instead of refusing.
- **Settings → Add-ons** (puzzle piece): installed add-ons, Enable, and the folders to look in - now with **Browse…**. The MCP tab lists only the servers you configured yourself. An add-on's own tab (Linux) shows only while it is enabled - disable it and the tab goes, keeping what you entered - and lists its tools with Ask first / Always allow / Never, changed right there.

## 0.143.0

### Minor Changes

- **Add-ons can bring their own settings tab.** An add-on declares its fields in `package.json` and Light Code draws the tab, with the add-on's own icon; it appears only while the add-on is installed. What you enter is kept in your settings, passwords in secret storage, and the add-on receives them when it starts.
- **New: the Linux add-on** (`npm i -g @chosengeneration/light-code-addon-linux`). Add your Linux machines with short labels on its Linux tab; the assistant can then run read-only commands there (disk, processes, logs, services, containers) and download files to investigate. SSH runs inside Node - no plink, no ssh.exe, no new program - with one sign-in per machine reused and a refused sign-in never retried. Commands that could change a machine are refused before they are sent, and every command is approved like any other tool.

## 0.142.0

### Patch Changes

- **Fixed: chat tabs stuck on "That link has already been used".** A chat page loaded a second time with its first, single-use link was refused - after a restart, or when a page unloaded while hidden came back. The fresh link that followed never reloaded it, because it differs only after the `#`, and changing only that part of an address does not reload a page. Now a page that already holds its session in that window carries on with it; Fire Code gives a fresh link a new frame, which always loads, unless the page is already connected; and the page reloads itself if a fresh link arrives anyway.

## 0.141.0

### Minor Changes

- **`.hubignore` for JupyterHub codebases.** Files and folders it lists are never synced, in either direction: `.gitignore` syntax (`dist/`, `*.log`, `/build/`, `!keep.me`), in any synced folder, applying beneath it. Dot-files, `node_modules`, `.git`, virtualenvs and Python caches were skipped already and still are; a `!` line brings one back (`!.editorconfig`). The `.hubignore` itself is synced, so the hub and other machines follow it. A file synced before a rule listed it simply stops being synced; nothing is deleted on either side. The agent writes one when it sets up a Node, Angular or other build project in a hub folder, before installing or building.

## 0.140.0

### Minor Changes

- **About 130 MB less memory per running host.** The bundle carried exported copies of itself inside its own source pack, each holding the one before; the pack is 2.3 MB again (was 32.8 MB) and the bundle 8.8 MB (was 49.7 MB). Measured on an idle host: 237 MB before, 103 MB after.
- **Add-ons: more tools from Node packages you install.** An add-on is an npm package whose `package.json` carries `"lightCode": { "addon": { "main": "server.js" } }`, where `server.js` is an MCP server. Install it with `npm i -g`, then Settings → MCP → Add-ons lists it; press Enable, read the program it will run, and confirm. Its tools appear as `addon-<name>__<tool>` and are approved like any other tool. Installed is not enabled, an update stays off until you enable the new version, and a repository's own settings can never switch one on. `examples/light-code-addon-hello` in the source is a complete one to copy.
- **Codebase instructions.** Instructions for one codebase that every chat on it gets with every message, ahead of the standing instructions (where they disagree these win; what you say in a chat wins over both). Edit them in Settings → Skills → Codebase instructions. Kept on this machine, not in the repository.
- **Less disk per chat.** Chats on one codebase (Fire Code) now share its checkpoint store, its Python venv and its index bookkeeping, so a new chat no longer adds another copy of the codebase's snapshots or another venv. Rolling back now refuses, rather than deleting files, if a checkpoint cannot be read.
- `--codebase-dir <dir>`: what every chat on one codebase shares (checkpoint objects, venv, index bookkeeping, codebase instructions).

## 0.139.0

### Minor Changes

- **New chat with a handoff.** A button beside + starts a new chat from a handoff of this one, instead of compacting: the assistant writes up the goal, what is done and decided, the current state, open questions and next steps, and the new chat opens with it as its first message. Your own messages are quoted word for word, and the files read and changed and the commands run are listed from the actual tool calls, so nothing important rests on the summary alone. A progress panel shows each step and how much has been written, with Cancel; a failure leaves the chat as it was. The old chat stays in History.
- **Read a program paused in VS Code's debugger.** With a VS Code window open (Light Code 0.166.0 or later there), `read_debug_session` reads its call stack, variables and recent output - every open window is asked, and the one stopped at a breakpoint wins. Read-only. IntelliJ and PyCharm are not supported yet.

## 0.138.0

### Minor Changes

- **Edit skills, tools and the standing instructions without leaving the app.** Where there is no code editor - Fire Code, the browser host, JetBrains - *Open* (and the standing-instructions button) now opens Light Code's own editor: a full-panel text box with Save (Ctrl+S), Close (Esc) and a Markdown preview. Before, it only pasted the file's text into the chat. A save is refused if the file changed on disk after you opened it, rather than overwriting that change; line endings are kept as the file had them. Editing a Python tool sends it back for approval, as any change to its code does. On a shared server only an admin can save.

## 0.137.0

### Minor Changes

- **Copying a reply keeps its formatting.** Select part of a reply and press Ctrl+C, or use the new **Copy** button on a reply: tables (with borders and a header row), headings, lists, quotes and code paste into Word, OneNote, a wiki or an email as they look in the chat, in dark text on white whatever the editor's theme. Before, a copy carried the theme's colours (white text that vanished in Word) and lost table borders.
- **Confluence pages look like the chat.** The assistant can now write a page as the same Markdown it uses in replies, converted to Confluence's own format: real headings, tables with a header row, code in Confluence's code macro, quotes, lists and links. Before, it had to hand-write Confluence's XHTML, which came out plain. The approval shows the converted page.
- **Links in a reply open in your default browser.** In Fire Code a click opened the site inside the chat, where most sites refuse to appear ("content is blocked"); in the browser-based host it replaced the chat page. Links now always open in a new window, which VS Code and Fire Code send to the default browser (mail links to the mail app).
- **AutoSys behind Apigee says what goes where.** The token is fetched with the consumer key and secret alone; your AutoSys username and password go only with job calls, never to the token URL. The panel used to read as if the gateway replaced the username and password, and called the key and secret "client id" and "client secret". It now uses Apigee's names and says so; a test pins that the token request carries no AutoSys sign-in.

## 0.136.0

### Minor Changes

- **Every greyed-out button says why.** Hover over one and its tooltip gives the reason - nothing changed since the last save, a field still empty, a reply still running, a feature switched off elsewhere - and usually what to do. Before, 55 controls were disabled with nothing to explain them.
- **DevOps → AutoSys reads as username and password.** The username box now comes before the password and is no longer marked optional; the password field, its placeholder, the panel summary and the Remove button all say "password" instead of "token".

## 0.135.0

### Minor Changes

- **GitHub Copilot as a provider.** If Copilot is signed in to in VS Code, choose the **GitHub Copilot (from VS Code)** preset in Settings → Providers and pick one of the models your Copilot plan offers - no key, URL or certificate. It goes through VS Code's own Language Model API: VS Code makes each request with Copilot's sign-in, Light Code never sees a token, and the first request asks in VS Code whether Light Code may use Copilot. Requests count against your Copilot plan. Fire Code, the Light Code host and the JetBrains plugin on the same machine use it through an open VS Code window with the Light Code extension, over a local pipe only your Windows account can use. Not with `--server`.

## 0.134.0

### Minor Changes

- **The company-directory lookup no longer uses PowerShell.** It ran `powershell -EncodedCommand` with an Active Directory search, which raised a security alert on a managed machine; machines doing the same lookup through the Rust helper raised none. It now goes only through the Rust helper (Windows' own LDAP client), and with no helper it is simply not used. In the background only you are looked up; authors and colleagues are looked up when the usage dashboard is opened. Run on its own, the host uses the Rust helper when Fire Code is installed.
- **Fire Code: a second chat no longer says the scheduler is stopped.** Only a codebase's first chat runs its schedules, so a job never runs twice; the others said "The scheduler is not running — nothing will fire" and offered a Restart that started a second timer. They now say the first chat runs them, and offer no Restart.

## 0.133.0

### Minor Changes

- **Monthly roll-up of usage statistics.** Three days after a month ends, each machine merges its own day files for that month into one month file, reads it back to check every event is there, and only then deletes those day files - so a year is about a dozen files per person and machine instead of a few hundred, and dashboards over long ranges stay fast on S3 and vector stores. Only a machine's own files are touched; nothing is ever counted twice, even mid-way; a late day for a finished month still counts.

## 0.132.0

### Minor Changes

- **`usage_stats`: the usage data as a tool.** Ask the assistant for any metric the dashboard does not draw - it reads the same data (summary, every use as a row, installed skills and tools, who people are) and works it out with `dataframe`.
- **Usage collection is safe with several windows or chats open at once.** Each session now writes only its own queue files, a day is sent again whenever any of its files grew, and whoever sends a day checks afterwards that nothing changed meanwhile - so no event is lost, none is counted twice, and the one-time import of past chats cannot run twice. No locks, so nothing can be left stuck by a window that closed. The older queue file is moved over automatically.

## 0.131.0

### Minor Changes

- **People on the usage dashboard come from the company directory.** On a domain-joined Windows machine, display name, email, department (the team), title and office are read in the background for you, every author of a skill or tool, and every colleague in the numbers - by Fire Code's Rust helper when it is installed, otherwise a fixed PowerShell script; search only, as the signed-in user. Off a domain, a user-info tool or a skill describing the lookup is used instead.
- **Leaderboard.** Rank authors by most written, most impact (uses × people reached) or most active this period (skills and tools added or updated in the range), with a This period column.

## 0.130.1

### Patch Changes

- **Help: user-info tools for the usage dashboard.** `light_code_help` now says which tool names are found automatically (the `py__` or MCP prefix does not matter - `py__whoami`, `py__get_user_info`, `py__employee_lookup` are; `py__getuserinfo` is not and has to be named in Settings → Usage), and how to have the assistant create a `whoami` tool: the six fields to return, credentials through `__credentials__`, and a skill to teach it the directory.

## 0.130.0

### Minor Changes

- **The usage dashboard collects by itself.** Wherever the team already shares a store - an OpenSearch connection first, then any other vector store, then a team S3 bucket - collection starts without being switched on (Settings → Usage can pick a shared folder instead, or stop it on one machine). The first time, conversations already saved on the machine are imported so the dashboard has history from day one - by Fire Code's Rust helper when it is installed. If a tool that looks users up is available (whoami, user_info, employee_lookup, ...), the assistant calls it once and records your name and team, so the dashboard shows people and a By-team table instead of login names.

## 0.129.0

### Minor Changes

- **Usage dashboard (Settings → Usage).** Which skills and tools are used most, by whom, who writes them, and what has gone unused - for you or the whole team, over 24 hours to a year or any date range, each figure compared with the previous period. It lists problems (the same name with different content, identical skills under two names, near-identical names, failing tools, tools not loaded, skills colleagues use that are missing here) and lets you open or delete unused skills and tools from this project's folder. Collection is off until you choose a shared folder, S3 bucket or vector store the team can reach; only names and times are recorded, never arguments or files.

## 0.128.0

### Minor Changes

- **Large tool results become tables, and joins can be built in steps.** When a tool returns more JSON records than fit in the reply, `dataframe` reads them by the handle in the truncation note - nothing is retyped. `steps` names intermediate results (totals per owner, then join the owners' teams) that later queries can join and alias like any source.

## 0.127.0

### Minor Changes

- **Join data from anywhere with `dataframe`.** A source can now be a SQLite table or read-only query, a JSON file of records, or records the assistant already has (results from Jira, an API call, a mail search) passed straight in - and joined in one SQL query with CSV, Excel and clipboard data.

## 0.126.0

### Minor Changes

- **Search file contents across folders and shares** (`grep_files`, Fire Code's Rust helper): text or a regular expression with context lines, several folders, drives or shares in one search, filtered by file name, extension and date; reads UTF-16 files, and lists every file or folder it could not read with Windows' reason.
- **DFS shares work.** A DFS path was followed to the server behind it and opened there, which can be refused even when the DFS path works for you (a NAS share was never affected). DFS paths, and drive letters mapped onto DFS, are now used exactly as written.

## 0.125.1

### Patch Changes

- **Switching to the lighter prompt is fully automatic.** Adding a search index, or switching on another integration later, now indexes the tool documentation in the background within seconds; before, it waited for an unrelated change, and the hidden tools were found only by name meanwhile.

## 0.125.0

### Minor Changes

- - **Much less context used by tool descriptions when a search index is configured.** The Excel, Outlook, Confluence, Jira, Bitbucket, Jenkins, AutoSys, JupyterHub, S3, API, data and Python tools now keep their full instructions in the documentation index instead of every request: the prompt lists them by name and tells the assistant to look them up with `search_docs` before using them or planning a job. With everything switched on that is about 38,000 tokens of tool definitions down to about 11,000 per request. Without a search index nothing changes.

## 0.124.0

### Minor Changes

- **Proxy for API calls** (Settings → Network): an HTTP and an HTTPS proxy for `http_request`, written with the login in the address (`http://user:password@proxy:8080`) - the password goes into secret storage, never into settings - plus hosts to reach directly. Works for ordinary and negotiate (Kerberos/NTLM) requests.
- Light Code's help now knows the fast Rust tools and where they are available (Fire Code, or VS Code with Fire Code installed), and lists the settings tabs as they are now.

## 0.123.0

### Minor Changes

- **Call REST APIs** (`http_request`): GET and POST with headers, to hosts you name in the chat - give it an API's documentation and it can try the API. Kerberos/NTLM negotiate as your Windows login, a provider profile's auth (an Apigee gateway token), CA and client certificates, and 202 Accepted polled until done. Credentials go in as `${secret:NAME}`, never pasted; every request asks first.
- **Use Python libraries in parallel** (`python_library`): list, describe and call the functions of a library kept in a folder with its DLLs (pricing libraries, say) - thousands of calls at once across worker processes, each with its own interpreter, so the GIL does not serialise them. Tell it the folder, or save it in Settings → Python → Library folders; without one it asks. Lists of lists come back as tables.
- **Data analysis** (`dataframe`): Polars SQL over CSV, Excel sheets and the clipboard - joins across files, grouping, window functions and pivot - with forgiving reading that never drops a value: a column becomes numbers or dates only when all of it converts, and the answer says which columns stayed text and why.
- **VS Code uses Fire Code's Rust tools when Fire Code is installed**: big files, tables, SQLite, dataframes and the Python library pool, with nothing extra in the extension.

## 0.122.0

### Minor Changes

- Shared groundwork for Fire Code's new `query_sqlite` tool (only Fire Code has the Rust helper it uses).

## 0.121.1

### Patch Changes

- **Asking it to message someone in Teams now sends the message.** "Message Ravi about the PR" opens the chat and presses Enter (after you approve, with the same safety checks); only asking for a draft leaves Send to you.

## 0.121.0

### Minor Changes

- **Teams can send, when you say so.** Ask for the message to be sent and `teams_open_chat` presses Enter in Teams for you - only once a Teams window has been in front and steady for a couple of seconds, and still is at that moment. Otherwise nothing is pressed and it tells you the message was not sent. The approval says plainly that it will send.
- **No Review or Variables tab on your own machine.** Both belong to a shared server (`--server`); a local run, which is every Fire Code chat, no longer shows them.

## 0.120.0

### Minor Changes

- **Merge an approved Bitbucket pull request, and tag it.** `bitbucket_merge_pull_request` merges a pull request once a reviewer has approved it - refused while nobody has, anyone marked it needs-work, it has conflicts or Bitbucket's merge checks say no - and can then create a tag on the merge (e.g. `v1.4.0` on master). Always asks first; never runs in a schedule. It still cannot approve or decline.
- **Tell a colleague in Teams.** `teams_open_chat` (Settings → Tools, off by default) opens a Teams chat with the people you name, the message already typed in - such as the new pull request's link. You press Send; it cannot send by itself. Uses the Teams app installed here and your own account, no Graph API.

## 0.119.1

### Patch Changes

- Light Code's help now describes VS Code's commit-message button by its own icon rather than as a sparkle.

## 0.119.0

### Minor Changes

- **Bitbucket files can be read behind single sign-on.** Reading a file sent the request to Bitbucket's web `/raw/` address, which a SAML site answers with its login page whatever the token, so pull requests could be listed and files could not. Files are now read through the REST API, like everything else. A login page where data was expected is now reported as single sign-on, naming what to check.

## 0.118.1

### Patch Changes

- **A formatted answer no longer collapses into a paragraph as the reply ends.** When the assistant wrote its answer and then finished with a short summary, the summary replaced the answer on screen. Both now show, the summary below; a summary that only repeats the answer is shown once.

## 0.118.0

### Minor Changes

- **Long chats keep their context.** A model Light Code did not recognise (most gateway aliases, and newer families such as Claude 5, GPT-5, Gemini 3, DeepSeek V3) was treated as a 32k window, so history was summarised after a few steps and only the last dozen messages survived. History is now compacted **only when you say so** - **Compact now** under the token bar, or tick **Compact automatically** beside it - and then only against a window Light Code actually knows. Summaries keep about a third of the window verbatim, and **your own messages word for word**, every time.
- **A reply that hangs is retried.** A request that sends nothing at all for 5 minutes is stopped and sent again, instead of showing "thinking" for ever.
- **Connection problems are retried by themselves.** A dropped connection, a gateway error (5xx), rate limiting (429) or overload is retried up to 3 times, waiting a little longer each time, and the chat says "Retrying in Ns". A rejected key, bad request or certificate problem is never retried. Both numbers are in Settings → Approvals → "Unresponsive or failing model".
- **The chat opens at its newest message** even when the whole transcript arrives at once.
- **Compaction follows the model actually deployed.** A self-hosted model's real window (vLLM's `max_model_len` on `/models`, or the number in its "maximum context length" refusal) is learned and used; a window set on the profile still wins.
- **`hub_browse`**: list, find and read files anywhere on a JupyterHub, read only (`--sibling-hub`).
- **`hub_run` works.** On the Node host the WebSocket a kernel needs was dropped on the way, so every hub run failed with "This host cannot open the WebSocket a kernel needs".

## 0.117.0

### Minor Changes

- **Drop any file or Outlook email into the chat.** Big logs, PDF, Word, Excel and messages dragged out of Outlook (up to 20 MB) used to be refused with "too large - save it and tell me where"; they are now saved to a temporary folder and read, an email's own attachments included. A long one is cut with its path, and the assistant reads the rest without asking.
- **`outlook_read_email` reads the attachments** - PDF, Word, Excel, attached emails and text; pictures are shown to a model that can see.
- **What you type is kept** when you switch away (Settings, History) and come back, and when the page reloads.
- **Compaction when the token limit is reached.** If the model refuses the conversation as too long, older messages are summarised at once and the request is sent again; if it still cannot fit, the message says what to do. A **Compact now** button under the token bar does it on request.
- **Excel recalculation** (`excel_calculate`): a range, a sheet (Shift+F9), a workbook or everything open (F9, Ctrl+Alt+F9). Reports manual calculation mode and what the cells now show; can select the range.
- Code blocks in replies have a tinted background in the browser page.

## 0.116.0

### Patch Changes

- **The agent now uses the fast Rust file tools without being reminded.** They were always available, but nothing said when to prefer them, so the agent read big logs with read_file and listed folders with shell commands. The instructions now say which job each one is for (finding files, reading several at once, big logs, CSV/Excel, copy/move, zip), in Auto mode too. (with `--fast-fs`.)

## 0.115.0

### Minor Changes

- `--approved-tools <file>`: Python tool code approved on this machine, shared by every host given the same file, so identical tools are reviewed once (Fire Code).
- **Python tools can read saved credentials safely.** A tool declares what it needs, `__credentials__ = ["Corp LDAP"]`, and reads it with `light_code.credential("Corp LDAP")`. Only declared credentials are given, only to the approved tool, and any value handed out shows as [REDACTED] in what reaches the model. The approval card and diff say "Reads saved credentials: ..." (Fire Code; elsewhere use a secret variable).

## 0.114.0

### Minor Changes

- `--jupyter-hub <file>`: the workspace is a copy of folders on a JupyterHub server. It is kept in step (edits saved back, never over a newer change on the hub), and `hub_run`, `hub_inspect` and `hub_sync` run code and look up libraries on the hub. Fire Code writes the file; the token is read from the secret store.
- The network client can open a WebSocket (a Jupyter kernel needs one) through the same certificates and proxy as everything else.
- The handbook has a JupyterHub topic.

## 0.113.0

### Minor Changes

- `--mention-name <name>`: this codebase's own @ name, so `@name:path` works in its own chats (Fire Code passes it).
- When @ finds no file or folder name matching what you typed, the picker says so instead of disappearing.

## 0.112.0

### Minor Changes

- `--mirror-dir <dir>`: keep copies of bucket folders in one place shared with other hosts on this machine, so a Python tool approved once is approved for each (Fire Code uses it). While tools wait for approval, a host notices an approval made by another within a few seconds.
- Approval records and synced files are written whole (temporary file, then rename).
- `@payments-api` on its own attaches that codebase's top folder (it used to look for a file called payments-api).
- A search connection's Username can be a saved credential, like its Password.
- Hovering a dropdown, or any choice in it, shows the full text when it is cut short.

## 0.111.0

### Minor Changes

- A turn that ends with a question to you is reported as waiting for your answer, so Fire Code can mark the codebase. The handbook covers Fire Code (formerly Sun Code) and its waiting indicator.

## 0.110.0

### Minor Changes

- A config file starting with a byte-order mark (as Notepad and Windows PowerShell save UTF-8) is read instead of refused as "not valid JSON".
- A shell command that names a file changed since the agent read it waits for a re-read, as the edit tools do; reading commands are unaffected.
- For Sun Code: `--sibling` (other codebases, `@name:path`), `--change-ledger` / `--chat-label` (Rollback asks before undoing another chat's work), and `@` search on the Rust helper when present.

## 0.109.0

### Minor Changes

- **`@` finds the file in large codebases**: names that start with what you typed are always found, nearest first, however many other files match; stale answers no longer replace the list.
- `--no-schedules`: leave a codebase's schedules to another process (Sun Code's extra chats), so a job runs once. The handbook explains Sun Code waking codebases for their schedules.

## 0.108.0

### Minor Changes

- **Code is highlighted again** in the browser: strings, numbers and keywords in chat, diffs and charts, in VS Code's colours, with VS Code's code font and no ligatures.
- `notify` can attach a report file the agent wrote (.md or .html).
- Teal accents get white text; the Review tab has its own icon.
- For Sun Code: `transfer_files` (copy and move) and `archive_files` (zip), always asking first, when Sun's helper is present; the handbook covers Sun Code's new name, environment, reports and tools.

## 0.107.0

### Minor Changes

- **Language servers.** After every edit the assistant is told the errors and warnings its change produced, and `get_diagnostics` checks any file without a build. Language servers already installed on the machine are found on PATH and started on first use — Python, TypeScript/JavaScript, Java, C#, Go, Rust, C/C++, Kotlin, PHP, Ruby, Swift, Dart, Scala, Lua, Bash, PowerShell, YAML, JSON, HTML, CSS, Terraform, Elixir, Haskell, Zig and SQL. Nothing is downloaded. Settings → Tools → Language servers shows each one and lets you turn one off or name the command.
- **An edit made from a stale read is refused**, so two agents (or an agent and you) never silently overwrite each other's change.
- `--shared-workspace`: Rollback restores only the files this chat changed, for several agents working in one folder (Sun Light Code's chat tabs).
- Rollback keeps line endings exactly; a global `core.autocrlf` no longer turns LF files into CRLF.

## 0.106.0

### Minor Changes

- `--reach-anywhere` and `--fast-fs` for Sun Light Code. Sun Light Code can let agents reach beyond the codebase (read any drive or share; every outside write asks) and adds parallel Rust file tools: find_files, read_many_files, big_file and query_table. The handbook explains both.

## 0.105.0

### Patch Changes

- The handbook explains Sun Light Code's credentials, including bringing keys in from VS Code and from IntelliJ / PyCharm.

## 0.104.0

### Minor Changes

- Saved credentials for Sun Light Code: every secret field can pick one by name, and changing it once updates everything that uses it. The secrets file can be encrypted (`--secrets-key-stdin`), and a process that cannot open it refuses to save rather than replacing every key.

## 0.103.0

### Minor Changes

- The Variables tab shows only your own variables when one person uses the host - in Sun Light Code and a personal `npx` - instead of a shared server's administrator sections. Administrator variables that exist are still shown, since they win.

## 0.102.0

### Minor Changes

- Ready for Sun Light Code, the new Windows app that holds many codebases at once. `--config-file` and `--secrets-file` keep settings and secrets outside the data folder (an existing config can be used in place); `--desktop-notify` hands the notify tool's notifications to the program that started the host; a page embedded by a named `--allow-frame-ancestor` now loads; a bundled ripgrep can be named with `LIGHT_CODE_RIPGREP`. A secrets file shared by several processes no longer loses a key one of them saved. The handbook explains Sun.

## 0.101.0

### Minor Changes

- Outlook: a busy Outlook is waited out inside each call instead of failing; a request that hangs restarts the helper so the requests after it do not fail too; a restarted Outlook is reconnected automatically; and messages name Outlook rather than Excel. Searching is faster and finds old mail: Outlook filters text and date ranges itself (new `until` and `oldestFirst`), and a long search stops and says so rather than timing out.

## 0.100.0

### Minor Changes

- A wait tool, so the assistant can check something, wait, and check again — following an AutoSys job, a build or a file until it is ready. Waits are up to 15 minutes each and end the moment you type or react. AutoSys status and job details now take many jobs at once — a list of names, patterns, or both — with a count by status, failures first, and job details limited to the attributes you ask for.

## 0.99.0

### Minor Changes

- Saving settings on Windows no longer fails with EPERM when another window, antivirus or a sync tool briefly holds the file: the save is retried for a few seconds, and a lasting failure says which file and why. Applies to every file Light Code saves.
- Reply to a specific message (select part of it to quote just that part) and react to replies or to a thought process with 👍, 👎 or 🎯; reactions go with your next message, or at the assistant's next step while it works. AutoSys can sign in through an API gateway such as Apigee: a token from a token URL with a client id and secret and client certificate, sent to the AutoSys API. Saving the AutoSys form no longer erases hand-set request paths.

## 0.98.1

### Patch Changes

- "Upload all existing Python tools" said there was no folder to copy from.

  Both that button and "bring them in from another folder" asked the Python runtime where the tools
  folder was — and the runtime only works that out _after_ it has decided the feature is switched
  on. With dynamic tools off, it had no answer, so the button reported there was nowhere to upload
  from while the files sat in the folder.

  Asking the runtime was the wrong question. Copying `.py` files in, or uploading them to a bucket,
  does not need Python switched on at all: the folder is a setting, and the files are on disk either
  way. Both now read it from configuration.

  The message when there genuinely is nowhere says what to do about it, and "that folder does not
  exist yet" is now distinguished from "that folder is empty" — only one of those means you are
  looking in the wrong place.

## 0.98.0

### Minor Changes

- Outlook `.msg` files are readable, and skills and tools can be brought in from an old folder.

  **`.msg`** was failing in the worst available way. It is a compound file, and with no case for it
  Light Code decoded it as UTF-8 — so it came back as pages of mojibake with fragments of the real
  subject buried in it, which a model reads as content and summarises confidently. `read_document`
  now returns the Subject, From, To, Cc, Sent time and attachment names above the body. No Outlook
  needed, on any platform, with no new dependency. Attachment contents are not included, and it says
  so rather than leaving you to infer it from a filename.

  **Bringing skills and tools in from another folder.** Changing where they live left everything
  behind, and turning a bucket on published only what you wrote _next_ — the automatic publish fires
  on a write, so a folder of twenty existing skills stayed invisible to your team for ever.
  Settings → Skills and Settings → Python now have "Bring them in from another folder", plus a
  one-off "Upload all existing … to the bucket".

  Nothing is moved and nothing is overwritten. The old folder is untouched, a name already present
  is skipped and named back to you, and the confirmation lists what will be copied rather than
  counting it. A copied Python tool arrives **unapproved** — approvals are recorded per folder, so
  you read it once here before it can run.

## 0.97.0

### Minor Changes

- A tool approval that cannot succeed now says so, in the row.

  Following the approval panel fix: "I am guessing last approval in the list only getting stuck"
  pointed at a second cause, and it is the more annoying one.

  A Python tool that **parses but fails to load** — a missing dependency, an import that raises —
  can never be approved, because recording an approval for it would have the registry certifying
  code that does not run. That is correct. It was also invisible: the row looked like every other
  one, the reason went into a notification that began "1 tool(s) approved" and scrolled past, and
  the only thing left to do was press Approve again and watch nothing happen.

  The reason is now shown in that tool's own row, in red, together with the fact that approving
  again will not help and that Decline will hide it. A dead end that looks like a button is worse
  than an error.

  **Also fixed:** the rows were keyed by tool name, and two folders can legitimately hold the same
  name — so two rows shared a key, which is a list that cannot update predictably as it shrinks.

## 0.96.0

### Minor Changes

- The tool approval panel goes away when you approve.

  Reported: clicking Approve showed "1 tool approved" and the panel stayed, with some tools coming
  back for approval again.

  **The cause was the same tool sitting in two folders** — which is normal, because that is how a
  bucket mirror sits beside the folder you write to. Each folder keeps its own record of what you
  approved, which is what makes approvals per-machine. So the second copy had no record and was
  listed as needing approval, while the Approve button records against the _first_ folder holding
  the file — the one already approved. Nothing changed, and the panel came back identical.

  It was a mistake about what to call it rather than about bookkeeping. "Needs approval" means _this
  cannot run until you read it_, and that is not true once another folder has claimed the name: the
  tool runs, from code you approved. The extra copy is shadowed, and is now reported that way — so
  it still appears in Settings → Python, where you can see there are two of them, and no longer
  blocks the chat.

  Nothing about what may run has changed. The copy that runs still has to match a hash you approved,
  a tool nothing else has claimed is still asked about, and a change to the file that actually runs
  is still refused.

  **Also fixed:** on Windows the same folder spelled two ways (`d:\proj` and `D:\proj`) was read
  twice, so every tool in it was listed twice and approving one reported two.

## 0.95.0

### Minor Changes

- The shell commands run in is now a setting you can see and change.

  **Settings → Approvals → "Shell commands run in".** It was config-file only, which is the same gap
  the command rules had: the mechanism shipped and nothing could reach it.

  It states **which shell is actually running** rather than only what is set — the setting is
  normally empty, because the default is the platform's, and "empty" tells you nothing about what
  your commands are going through. That was the whole of the Auto-mode fault: a claim about the
  shell that nobody could check. It also names the command-line tools this machine does not have,
  since that is what stops the assistant reaching for them.

  Choosing PowerShell warns you first rather than after a command stops working: `ls`, `sort`,
  `diff` and `where` are cmdlet aliases there, so `ls -la` and `head -5 file` begin to fail. That is
  why it is not the default.

## 0.94.0

### Minor Changes

- Auto mode now works as advertised on Windows.

  **It was telling the model the wrong shell.** Auto mode's instructions said "On Windows that is
  PowerShell unless it has been configured otherwise". It is **cmd.exe** — commands spawn through
  `%ComSpec%`, and nothing had ever configured it otherwise because there was no setting to do so.
  Measured: `Get-ChildItem` there returns "is not recognized as an internal or external command". So
  on the platform this is mainly used on, the mode's own guidance produced commands that could not
  run, and it kept producing them, because the prompt said to.

  **Its advice about cost was backwards.** It told the model to work in fewer, larger, chained
  commands because each is approved separately. That is right in Code mode and wrong in Auto: a
  command containing `&` can never be auto-approved, so chaining turns several free commands into
  one that stops and asks. The mode built to remove interruptions was instructing the model to
  create them. It now says the opposite, and says what to do when a command you expected to be free
  asks anyway.

  **And it named tools without checking they exist.** A machine with Git for Windows has `grep`,
  `sed` and `head`; a locked-down corporate build has none, and guidance naming them produces a run
  of "not recognized" errors that reads as the assistant being broken.

  All three are fixed the same way: the guidance is **generated** from the shell that will actually
  run and the tools really on PATH, rather than asserted. A test checks that every idiom it
  recommends is auto-approved, across four different machines — which is the only way the promise
  could break silently.

  **`commands.shell` lets you choose the shell**, which was always specified and never implemented.
  The default is deliberately unchanged: in PowerShell, `ls`, `sort`, `diff` and `where` are cmdlet
  aliases and fail on arguments like `ls -la` that work today, so nobody is moved without asking.

## 0.93.0

### Minor Changes

- Light Code can now answer questions about itself.

  Ask it "why does it keep asking me to approve git status", "where is the config file", "how do I
  turn Excel on", "how do I run something every morning" — and it reads its own handbook before
  answering instead of telling you what it half-remembers about products with similar names. Fifteen
  topics covering modes, approvals, providers and gateways, skills, Python tools, MCP, search,
  Excel and Outlook, schedules, agents, Jupyter, context and cost, checkpoints, appearance, and what
  to check when something is not working.

  **It works on a fresh install with nothing configured.** The obvious home was the documentation
  index, and that was the wrong one: it needs an embedder and a vector store, both off by default —
  a help system that only works once you have set up search is missing exactly when you are stuck
  setting things up. This is text in the bundle, matched by hand, reaching the model as a tool
  result where it costs nothing at the front of the prompt.

  **It is kept honest by a test rather than by discipline.** Every config key the handbook names is
  checked against the real schema, and every mode and settings tab against the real ones, so a
  rename breaks the build instead of leaving the assistant confidently telling you to set something
  that does nothing. A document that has drifted from the software is worse than no document,
  because you read it and stop looking.

  **And it says when it does not know** rather than returning the nearest thing it has.

## 0.92.0

### Minor Changes

- Auto mode stops asking about read-only commands, and you can see and change the list.

  **The safe-command list was written in Unix program names, and commands run through cmd.exe.**
  `execute_command` spawns with `shell: true`, which on Windows is `%ComSpec%` — so `type` and
  `findstr`, the two commonest read-only operations on the primary platform, were not on the list at
  all, and neither was anything else cmd provides. That is the same fault as the last release's, one
  level up: that one covered `python` and missed `py` and `python.exe`; this one covered `cat` and
  `grep` and missed the shell they would have to run in. The list is now 131 entries rather than 40 —
  cmd natives, the read-only `git` subcommands an agent actually reaches for, version flags, and the
  checkers that cannot rewrite what they check.

  The rule that decides an entry has not changed, and the near-misses are the interesting part:
  `eslint` and `ruff check` take `--fix`, so they can write through their own flags; `black` writes
  unless `--check` is given, so only that phrase is vouched for; `pytest` runs what it collects; and
  `git tag` lists with no argument and creates a ref with one, which a prefix cannot tell apart. A
  bare `date` is out too — in cmd it prompts and waits, so auto-approving it would hang the tool.

  **Settings → Approvals now shows both built-in lists in full** and lets you add your own, rather
  than describing them in a sentence. It also says whether the safe list is in force right now: it
  applies in Auto mode only, and the panel tells you when you are in a different mode instead of
  leaving you to wonder why a rule you can see is not being used.

  **The npm package's documentation is current with the release** — `light-code --guide` and the
  package README now cover driving Light Code from a Jupyter notebook, and the Outlook mail drafting
  added in the previous version.

## 0.91.0

### Minor Changes

- Five things from real use, and a new tool.

  **The `@` picker was blind to half of most codebases.** `vscode.workspace.findFiles` is ripgrep
  underneath, and ripgrep globs match case exactly — measured against the shipped `rg.exe`,
  `**/*app*` returns nothing for a file called `App.tsx`. So typing lowercase never found a
  PascalCase filename, which in a TypeScript or Python repository is most of it. Everything else
  about the feature had already decided this the other way: the ranking and the Node host's own
  walk both lowercase both sides. Typing a name containing `[`, `]`, `{`, `}`, `?` or `*` was also
  passed to a glob parser unescaped, so `@data[1].csv` matched nothing at all — the picker went
  empty exactly when you were being most specific. Both fixed, both pinned. There is no cache to
  clear; it was the pattern, not the index.

  **Python tools can now be published to a bucket.** The host half had always been there —
  a newly created tool is uploaded to whichever bucket folder is marked "Save new here" — but that
  checkbox was only ever rendered for skills, so no tools folder could carry the flag and the
  condition was unreachable. Tools came down from a bucket and never went back up, which looks
  exactly like syncing being broken rather than half of it being missing. The box is disabled with
  a reason on a read-only connection, rather than accepting a tick that does nothing.

  **Your own command rules are editable.** Both lists have been in the config schema and in the
  approval path since they were added, with nowhere to edit them — so the answer to "how do I stop
  it asking about _this_ command in Auto mode" was to hand-edit `config.json`, and nobody was told
  that either. Settings → Approvals now has both: commands that always ask (matched anywhere,
  optionally refused outright), and commands Auto mode may run unprompted (matched at the start).
  Each built-in list can be switched off. The safe list is still refused for anything that could be
  two commands, so `grep foo && rm -rf /` keeps asking whatever is on it.

  **`outlook_create_draft`.** Composes a message in the running Outlook — recipients, cc, bcc,
  subject, body, attachments, and images embedded in the body — and puts it on screen. It never
  sends: there is no send call in the worker at all, not behind a flag, and a test asserts that.
  The approval names every recipient and every file rather than counting them, and the draft is
  displayed rather than saved, so closing it is the way out.

  **Python tools can run inside a live Jupyter kernel.** Point a session at a kernel with
  `light-code --jupyter-kernel <connection file>` and tool calls execute _in that kernel_, so they
  see the session's own state — the dataframe already loaded, the model already fitted — through a
  `session` name and through `light_code.session`. The notebook names its own kernel
  (`from ipykernel import get_connection_file`) and nothing guesses: a kernel is the only thing
  that knows which kernel it is, and with two running a guess means executing inside the wrong
  notebook. Verified against a real kernel end to end, which is how two defects were found that no
  amount of reading would have shown.

## 0.90.0

### Minor Changes

- Auto mode stops asking about compiling Python. The safe-command list was written in bare Unix
  program names, so it covered `python -m py_compile` and none of the spellings Windows actually
  produces — the `py` launcher, an `.exe` suffix, or the interpreter inside a virtualenv, which is
  what this product's own Python tooling uses. A command's leading program is now reduced to a bare
  name before it is matched, so all of those are one entry rather than none. `compileall` joins
  `py_compile`, since compiling a project is the usual case.

  The safety argument is unchanged: the chain check still runs on the original command, so a
  metacharacter hiding in a program's path still refuses, and reaching the interpreter by path does
  not make running a script through it safe.

  Interpreter flags are skipped too, so `python -X utf8 -m py_compile app.py` is judged on the
  compile rather than stopping at the flag. `-X` cannot name code to run — the interpreter accepts
  keys it has never heard of, since they are data in `sys._xoptions` — so what decides remains
  `-c`, `-m` or a filename, and `python -X dev app.py` still asks.

## 0.89.1

### Patch Changes

- The operator guide and the npm README no longer contradict what ships. Both still said Excel,
  Outlook and indexed mail were "in the VS Code extension only", which stopped being true in 0.89.0 —
  the exclusion belongs to `--server`, not to the Node host. Neither mentioned `--export-pkg` or
  `--export-code`, which exist for exactly the reader these documents have; `docs/hosting.md` gains a
  section on both, reachable from the top.

## 0.89.0

### Minor Changes

- Carry Light Code to a machine that has Node and nothing else

  **`light-code --export-pkg [file]`** writes a single file you can copy anywhere. Run it with
  `node light-code-pkg` — no `npm install`, no `node_modules`, no network. The browser UI and the
  guide diagrams are inside it; ripgrep is the one exception, so search degrades with a clear message
  and everything else works.

  **`light-code --export-code [dir]`** writes the Node source it was built from, lockfile included,
  for working on it where this repository cannot be reached. `pnpm install --ignore-scripts && pnpm
build` there and you have the same bundle back.

  **Excel, Outlook and the mail index are available in the Node host again**, on your own machine.
  They were declined outright because a service account on a server has no route to anybody's
  desktop — which is still true, and only true of a server. Running it for yourself on Windows, they
  work exactly as they do in the extension. A shared server (`--server`) still declines them.

  The published bundle is now CommonJS at `dist/cli.cjs`, and the client assets are inside it rather
  than beside it.

## 0.88.1

### Patch Changes

- The skills and tool-doc collections are named in Settings

  Everyone publishes their skills to their own collection and an alias spans them — but nothing in
  Light Code ever said which collection yours was. Attaching an alias by hand, or matching what you
  see in the cluster against what Light Code writes, meant guessing.

  The Skills tab now says which collection this machine publishes into, and Settings → Search lists
  what skills and tool documentation resolve to beneath the index name that derives them. Read-only:
  `embedder.indexName` is still where all three are changed, and changing it moves all three.

## 0.88.0

### Minor Changes

- Auto mode stops asking about reading, and attachments queue mid-turn

  **Reading and compiling no longer interrupt you in Auto mode.** `ls`, `cat`, `sed -n`, `rg`, `wc`,
  `git status`/`log`/`diff`/`show`, `python -m py_compile`, `tsc --noEmit` and a few more run without
  a prompt — but only when the command contains no shell metacharacter at all, so `grep foo && rm -rf
/` is never one of them. Add your own with `commands.safe`; turn the built-ins off with
  `commands.builtinSafe: false`. Risky rules are checked first, so a command that trips one still
  asks. Every other mode is unchanged.

  `find` and `python yourscript.py` are deliberately not on the list: `find . -delete` needs no
  metacharacter, and running a script is running whatever is in it.

  **Fixed: attaching a file while the assistant was working.** The attach button was disabled during
  a turn, so only the text was queued — which looked exactly like the attachment being dropped.
  Pasting and dragging always worked; now the button does too.

## 0.87.0

### Minor Changes

- Risky commands always stop and ask

  Destructive commands now stop for approval whatever else is switched on — `rm -rf`, `--force`,
  `git reset --hard`, `git clean -fd`, `mkfs`, `DROP TABLE`, `curl … | sh`, `sudo`, `shutdown` and a
  few more. **This works before you configure anything**, because a protection you have to think of
  first arrives after the first accident.

  You can add your own in Settings' config as `commands.risky` — plain text matched anywhere in the
  command, with a reason that is shown in the prompt, and `refuse` for the handful you never want run
  from here at all. `commands.builtinRisky: false` turns the built-in list off.

  A risky command beats the "always allow" list and beats the auto-approve toggle, so a rule you add
  today covers a command you allowed last week. Matching is substrings rather than regular
  expressions: a regex typed into a settings box fails open when it is subtly wrong, and nothing
  tells you.

  Written for Auto mode, where most of the work arrives as commands, but it applies in every mode.

## 0.86.0

### Minor Changes

- A derived index name now includes who you are

  When you have not named an index yourself, Light Code derived one from the workspace path alone.
  Two colleagues who both clone to the same path — a standardised build, not an exotic one — derived
  the same name and wrote to the same index. Searches still attributed hits correctly, so nothing
  looked broken; it was simply slower and noisier for everyone, permanently.

  The derived name is now `light-code-<you>-<digest>`, which also makes a shared cluster's index list
  readable: you can tell whose is whose.

  **This renames your derived index, so the next index run re-embeds from scratch and the old index
  stays in the cluster until you delete it.** If you set `embedder.indexName` yourself, nothing
  changes. Aliases are untouched, so team search keeps working across the change.

## 0.85.0

### Minor Changes

- Approve synced Python tools from the chat, and undo a "no"

  Tools that arrive from the team's bucket now appear above the composer, and stay there until you
  deal with them — rather than sitting in a Settings tab nobody was looking at. Each row shows the
  source on request and approves on its own; **Review all** expands every source and then offers to
  approve the lot, so a bulk approval still means the code was on screen.

  **Decline** hides one without deleting anything. It records the exact source you said no to, so
  Settings → Python can restore it with nothing to download again, and a version your team publishes
  later comes back for review on its own.

  Tools that changed after you approved them are marked as changed rather than lumped in with new
  ones — that is the case worth reading carefully.

## 0.84.0

### Minor Changes

- Python tools can be shared with a team

  A bucket folder of Python tools is now read as well as written. Publish a tool and it joins the
  folder your team reads; a colleague's tool appears in your Python tab, where you read the source
  and approve it before it can run.

  Approval is per machine, and that is the point. Each folder keeps its own registry, so a tool
  synced from a bucket arrives **unapproved** and a tool that changes after you approved it stops
  loading until you have read the change. Publishing cannot cause code to run on anybody else's
  machine.

  Only your own folder is writable: a shared tool cannot be deleted from here, and the tab says so
  rather than offering a button that would be refused. Writing a tool of the same name is allowed
  and shadows the shared one, so you can fix a colleague's tool locally without editing everyone's
  copy.

  Previously the folder was synced and then ignored — the files arrived and nothing loaded them.

## 0.83.1

### Patch Changes

- 439027b: Exported search settings no longer carry the index names that identify you

  Sending a colleague your search setup is how they join a team skills pool — they need the store,
  the alias, and an embedding model of the same width. But `embedder.indexName` and the `retrieval`
  index names sit under the same settings, and everyone must publish to their _own_ collection.
  Exporting them pointed the importer at the exporter's index; the symptom was skills appearing to
  vanish when a colleague reindexed.

  Those three names are now left out of an export and preserved on an import, and the chooser says
  so beside the section. The aliases, the store and the embedding model still travel, because those
  are the parts that have to match.

## 0.83.0

### Minor Changes

- Delete a skill from its bucket, from the Skills tab

  Skills kept in an S3 bucket could only be removed in the bucket itself — the local mirror is a
  cache the next sync replaces, so there was nowhere in Light Code to do it. The Skills tab now
  offers **Delete from bucket** for a skill that came from a writable connection.

  It asks twice, and the confirmation lists the actual objects it will remove — including a folder
  skill's pictures and reference files — rather than a count. It removes exactly what was shown, so
  a file a colleague adds in between survives rather than being deleted unseen. The local copy goes
  with it, since the sync never deletes and the skill would otherwise load for ever after vanishing
  from the bucket.

  A read-only connection says so instead of offering a button that would fail. On a shared server
  this is admin-only.

## 0.82.0

### Minor Changes

- 75281cc: Calls an MCP server may never make

  Asked for in these terms: the assistant may fill a web form and click Next, but must not click the
  final submit — the person reviews and submits.

  Guidance alone cannot promise that, and a heuristic that tried to _recognise_ a submit button would
  be wrong often enough to be dangerous while sounding certain: plenty of forms submit from a `div`,
  or a button labelled Confirm, or the Enter key. So the rule is **declared, never inferred** — the
  same reasoning as the exact-match command allowlist and `--allow-host`. Where being wrong is
  expensive, the product does not get to be clever.

  On any MCP server:

      "deny": [{ "tools": ["click"], "contains": "submit", "reason": "You review and submit." }]

  Matched against the call's arguments as JSON, so it catches a selector, a visible label, an element
  id or a URL without the rule knowing which field that server uses. Substrings rather than patterns,
  because a regular expression typed into a settings box fails _open_ when it is subtly wrong and
  nothing says so.

  **Checked where the call leaves for the server** — not in the loop, and not in the approval gate.
  Both of those can be auto-approved, and a rule written to mean "never" must not be satisfiable by
  ticking a box. Read at call time, so an edit applies to the next call rather than after a restart.

  What it honestly is: a reliable guard against what the model would ordinarily do. What it is not: a
  defence against an adversary, since a determined model could phrase a call the rule does not match.
  The approval gate remains the thing that cannot be talked past, and this is written into the module
  rather than left for somebody to discover.

- 47890fc: Share settings with the team, reference files in skills, Excel authoring, and Auto mode

  - **Export and import settings by section.** Both buttons now open a chooser: on the way out it
    says what each section holds ("3 providers", "2 MCP servers") and who will have to enter which
    credentials; on the way in it shows what a colleague's file contains before anything changes.
    Approvals and per-project overrides are never shared.
  - **A skill can carry reference files** — a spreadsheet template, a starting config — kept beside
    it and described in it. `use_skill_file` copies one into the workspace to work on, leaving the
    skill's original untouched. The files themselves are never indexed.
  - **Excel can create and save workbooks, and manage sheets**: `excel_create_workbook`,
    `excel_save_workbook` and `excel_sheets` (list, add, rename, delete, copy, move). All three
    always ask, and deleting a sheet shows what is on it first.
  - **Auto mode**: the assistant works through the terminal by preference — reading, searching and
    making mechanical changes with commands — keeping the file tools for edits worth reading as a
    diff. Its shell edits are covered by the task checkpoint like any other.
  - Fixes a bug where writing the first skill with pictures into an empty skills folder failed.

## 0.81.0

### Minor Changes

- 526a24d: A skill's pictures can be seen in the Skills tab

  The screenshots a skill carries are shown where you would go to check them: Settings → Skills, on
  the skill itself. **Show** fetches one and renders it beneath the description.

  **On demand, not with the list.** The skill list carries file names; the bytes cross the bridge only
  when somebody opens one. Shipping every picture of every skill so a panel can print a row of names
  would be megabytes for something most people never look at.

  A `data:` URI rather than a path or a served file, because that is what the webview's policy allows
  — the same route the diagrams take. Already-fetched pictures are held above the tab, so closing and
  reopening Settings does not re-fetch what you just looked at.

  Both halves of a request are checked against what is on disk rather than trusted: the name must be
  a skill that exists, and the picture one that folder actually has. A name arriving in a message is
  supplied text, and joining it into a path unchecked is how a request for a screenshot becomes a
  request for a private key.

  Note what this does _not_ do: the picture is shown to **you**, not to the model. A tool result is
  text, so a skill's screenshots never reach it — what reaches it is the description written beside
  them, which is the whole reason that description is required to be prose.

- f1ec1fb: A skill can carry pictures, and they are findable by what they show

  Asked for with a concrete use: a screenshot of a form field, with what goes in it, kept so the
  assistant can use it later.

  `write_skill` takes `images` — a source path, a required `alt`, and an optional `description`. The
  files are copied in beside the skill and the skill becomes the `name/SKILL.md` folder layout, which
  is the layout §13 already reads and the only one with somewhere to put them. A skill that is
  already a folder stays one, and a flat file left over from before is removed after a successful
  write — both would load under one name and the search path would silently pick one.

  **On indexing, the simpler answer is the better one.** A multimodal embedding would need a second
  embedder and a second vector space, and §19 records what happens when vectors from different models
  mix: confident, plausible, wrong neighbours with no error anywhere. Describing the image and
  embedding the description avoids that — and the cleanest version builds no pipeline at all, because
  **the description belongs in the skill's own markdown**. There it is indexed by the machinery that
  already exists, found by `search_docs` for free, and read by anyone who opens the skill, including
  a colleague whose copy cannot render images.

  So: one embedding type, no image index, nothing to keep in sync.

  The cost is stated rather than hidden: a description is written once and the picture can change
  under it. That is why `alt` is required — something has to stay true when nobody refreshed the
  prose — and why the description is ordinary visible markdown, so it can be corrected.

  Sources go through the same path check as `read_file`, so the deny list and the workspace boundary
  apply; names are reduced to one safe segment; 2 MB and twelve pictures each, because a skill is an
  illustrated page and not an asset library.

## 0.80.1

### Patch Changes

- The starting screen waits for the providers too

  Reported: the screen lifted while the saved providers still were not there — which is the exact
  thing it was added to prevent.

  It waited for `settings` alone. That reply carries the theme, the mode and the approvals; the
  provider list is a **separate** reply, and the chat header cannot render a model selector without
  it. Showing the chat between the two is showing an unfinished panel.

  Both are waited for now, named rather than counted, so adding a third is a deliberate line rather
  than a number whose meaning has to be worked out. While it waits, the detail line says what is
  still outstanding instead of sitting on one sentence.

  It still always comes down, on the timer as well: a starting screen that can stick makes the
  product unreachable, which is worse than one that lifts early — at least then you can see the panel
  and whatever the banner says about why it is empty.

- 1fdcfb6: Choosing Claude's colour no longer says "There is no claude role"

  Reported immediately after the colour shipped. The picker was there and the save refused it — a
  control that exists and cannot work, which is worse than one that is missing.

  **Colourable and assignable are not the same question**, and one guard was answering both. A colour
  marks _authorship_ and belongs to anything that can author a reply; a role is a _seat_ a model can
  be put in. Claude is the first thing that is one without being the other, and the colour handler
  was asking about seats.

  Only that handler changed. The four that configure a role still refuse anything that is not one —
  a "claude" role would be assignable and mean nothing, since nothing consults it.

## 0.80.0

### Minor Changes

- fbcf02c: Claude's colour can be set, and the Appearance tab has headings

  **There was nowhere to set Claude's colour.** The picker list is built from team roles and Claude
  is not one, so the colour existed and could not be changed — a setting that is present and
  unreachable, which is the same as absent. It has its own control now, beside the expert's.

  **The expert's description stopped claiming to be Claude.** It said "answers that came from Claude",
  which was true when Claude was the only thing that could hold the seat. It can now be a configured
  provider, and Claude has its own colour — so a description naming Claude there pointed at the wrong
  control.

  **And the tab has headings.** Reported as "all of them look like the same text": every control
  carried a label and nothing above them did, so a field label and the name of a whole section were
  typographically identical, leaving eight settings in one undifferentiated column. Theme, Colours,
  Specialists and Preview are now groups, and a heading is deliberately unlike the things it heads —
  smaller, spaced, separated by a rule — because one that looks the same is not a heading.

- e3c1696: Charts and diagrams can be asked for smaller

  Reported from the Node host: a chart filled the whole window, and asking the assistant for a
  smaller one got nowhere — because there was nothing to ask _for_. The request was that it work for
  every kind of picture, diagrams included.

  So `size` is one shared vocabulary rather than a field invented twice: `small` (an aside), `medium`
  (the ordinary case), `large` (worth studying), `full` (the whole width). A chart and a diagram
  asked for "small" get the same width, and the next kind of picture inherits it rather than adding
  a third spelling.

  **A word rather than a pixel count**, because the model cannot know how wide the panel is — a
  sidebar in the extension, most of a window in the browser, and the same 900 pixels is comfortable
  in one and absurd in the other. The word says what was meant; the panel decides what it is worth
  there.

  It caps, never stretches: a diagram narrower than its size is left alone rather than blown up.
  `full` is what everything did before, and is still the default, so nothing already drawn changes.

  The chart's own bug is fixed with it. Its drawing was `width: 100%` inside a card with no width of
  its own, so "how big is this chart" was answered entirely by how wide the panel happened to be. The
  cap is on the card, which bounds the title, legend and numbers table too — capping the drawing
  alone would have left those sticking out.

## 0.79.2

### Patch Changes

- An S3 endpoint keeps any path it carries

  Found while checking whether an existing connection would need editing: an endpoint written as
  `https://host/s3api` had its path **silently dropped**, producing `https://host/bucket/key` and a
  request to a route that was never going to answer.

  That is a real shape — an internal store behind a gateway that routes by path — and it failed in a
  way that looks exactly like the earlier subdomain problem, so it would have been easy to think the
  addressing fix had not worked. The path is kept now, for both addressing styles, and a trailing
  slash on the endpoint does not double up with the bucket segment.

## 0.79.1

### Patch Changes

- An internal S3 endpoint is addressed the way it expects

  Reported from real use: listing a bucket failed with "the host could not be resolved", and the
  pattern that works in that office is `https://<endpoint>/<bucket>/<key>`.

  The client was building `<bucket>.s3.<region>.amazonaws.com` — the bucket prepended as a subdomain,
  which is virtual-host style — and asking the network to resolve a name it had never heard of. Path
  style was supported all along, behind a checkbox nobody had a reason to suspect.

  So the default now follows what the endpoint **is**. An address that is not AWS would need wildcard
  DNS and a wildcard certificate for every bucket to serve virtual-host style, which internal
  deployments do not have; AWS itself, including a VPC endpoint, keeps virtual-host style because
  that is what it is built for. The checkbox still wins when it is ticked either way — "almost never"
  is not never, and a rule with no escape is a guess nobody can correct.

  The match is on the host ending in `amazonaws.com`, not a substring, so `notamazonaws.com` and
  `amazonaws.com.internal.example` are both treated as internal.

## 0.79.0

### Minor Changes

- ffbbb4d: Claude is named and coloured as Claude, and the extension honours your proxy

  **"Informed by expert" now says "informed by claude"** when the Claude command line answered.
  `consultationFromToolCall` returned the _seat_ rather than the answerer, which was right when there
  was one expert and is not any more: the expert seat can be held by a configured provider, reached
  through `ask_agent`, and a reply from that was labelled identically to one from Claude.

  `ask_claude` and the legacy `ask_expert` are the command line and nothing else — the tool is only
  registered when the CLI is runnable — so this is the one case where the answerer is known by name.
  Old stored transcripts relabel with it, correctly, because those calls were the CLI too.

  **And Claude has its own colour.** It shared the expert's coral, so a consultation answered by
  Claude and one answered by a configured profile were painted the same — which is exactly what this
  colour family exists to prevent, since it marks authorship. Configurable like every other, in
  Appearance.

  **The extension now honours `HTTPS_PROXY`.** It was constructing its HTTP client with no proxy
  support at all, so on a corporate network anything not reachable directly failed — reported against
  S3 as "the host could not be resolved", from a machine where nothing external resolves without the
  proxy. The Node host has had this since it was written; the extension simply never did.

  Not a widening: `proxyForUrl` returns nothing for loopback and obeys `NO_PROXY`. If you have
  `HTTPS_PROXY` set and an internal gateway that should be reached directly, list it in `NO_PROXY` —
  the same variable every other tool on that machine already needs.

### Patch Changes

- 6341a18: Attachments on a queued message are no longer lost

  Reported from real use. A message typed while a turn is running is queued host-side and folded in
  at the next safe point — but the queue held **only text**, and the composer dropped the images
  before they ever left the panel. So the words arrived, the screenshot they were about did not, and
  the model was asked about something it had never been shown. Nothing on screen said so, which makes
  it read as the model ignoring the attachment.

  The queue carries them now, on both paths: folded in mid-turn, and the leftover case where a turn
  ended before reaching a safe point. That second one mattered more than it looks — there is no
  visible seam there, so the loss would be even harder to notice.

  The **same vision check** applies as on the ordinary path: a queued image for a model that does not
  accept them is reported rather than sent, instead of failing somewhere much further along. And the
  queued row in the composer now says `[1 image]`, so what is waiting is visible rather than implied.

## 0.78.1

### Patch Changes

- "fetch failed" from an S3 bucket now says what actually failed

  Reported from real use: adding a bucket and asking for a listing failed with `fetch failed`.

  That is undici's wrapper for **every** transport failure, with the real reason on `.cause` and
  sometimes nested twice — so an untrusted corporate root, a proxy that was not used, a host that
  does not resolve and a refused connection all arrive looking identical, and none of them is
  actionable. §19 records this exact trap for the gateway, where `describeTlsError` was written to
  walk that chain; the S3 client simply was not using it.

  It is now, and the host is named too, because "the host could not be resolved" is only useful
  alongside _which_ host it tried. So instead of `fetch failed` you get one of:

      Could not reach reports.s3.eu-west-1.amazonaws.com: the host could not be resolved.
      Could not reach reports.s3.eu-west-1.amazonaws.com: the connection was refused.
      Could not reach reports.s3.eu-west-1.amazonaws.com: the server certificate could not be
        verified. If your network intercepts TLS, add the corporate root CA (caFile, or
        NODE_EXTRA_CA_CERTS).

  The original error is kept as `cause`, so nothing is lost on the way.

## 0.78.0

### Minor Changes

- Several bucket folders, not one

  Asked for directly: a bucket folder should work the way "Also read skills from" already does. So
  both skills and Python tools take a **list** of bucket folders rather than a single one, added and
  removed in the panel, read in the order shown.

  That maps onto the split the local folders have had all along — any number of places skills are
  read from, and one place new ones are saved. **At most one folder can be the publish target**, and
  ticking it unticks the rest, because two folders both receiving new skills makes "where did that
  one go" unanswerable. Python tools have no publish target at all: a tool is written here and
  approved here.

  Each folder mirrors to its own place on disk, keyed by connection _and_ prefix, so two sources
  never write over each other — which would otherwise leave only the skills of whichever synced last,
  silently.

  A sync now attempts every folder and reports each on its own line. One with a stale key does not
  stop the others: somebody with two sources and one problem should still get the working one, which
  is the rule `resolveS3` already follows for connections.

  Deleting a connection drops every folder pointing at it, rather than leaving one behind. A folder
  left would not merely stop working — its already-synced files stay on disk and keep being loaded,
  so the skills would still be there with nothing to say where they came from or why they had stopped
  changing.

## 0.77.0

### Minor Changes

- Keep skills and Python tools in an S3 bucket, and reach any bucket from the chat

  **Settings → Skills** manages the buckets: name, region, access key, secret (write-only, so a blank
  box means "unchanged" rather than "clear"), an optional endpoint for an internal address, path-style
  addressing for non-AWS endpoints, a prefix everything is confined to, and a read-only switch.

  The list is shared. **Settings → Python** picks from the same connections rather than keeping its
  own — one bucket and key edited in two places is the drift this project has paid for more than any
  other defect — and the Python tab offers only the picker, not the editor.

  Pointing skills at a folder copies the `.md` files down and adds that folder to the skill search
  path as one more read-only source. Nothing downstream learns that S3 exists: the loader, the
  watcher, the tab, team publishing and the documentation index all see a folder, which is why
  **indexing stays exactly as configured**. Writing a skill publishes it back up when the connection
  allows it; if the bucket is unreachable the file is still written here and the result says the copy
  did not go up, rather than losing the skill.

  Python tools work the same way with one difference that is not a detail: **a downloaded `.py` is
  not run until it is approved with its source shown**. The hash-pinned registry (§13) refuses
  anything else. A bucket is how a tool reaches a machine, not a reason to trust it — otherwise
  anyone with write access to it would be running code as you on every machine that syncs.

  The local folder is `<storageDir>/s3/<connection>/<kind>-<prefix digest>`, and the panel states it:
  a folder people cannot find is one they cannot inspect when a skill fails to appear.

  **Four tools for any configured bucket** — `s3_list_files`, `s3_read_file`, `s3_download_file`,
  `s3_upload_file` — each taking a `connection` name, so extra buckets can be kept around and used ad
  hoc without reconfiguring anything. The name may be omitted when only one is set up. With several,
  a missing name is refused **with the list** rather than resolved to the first: reading the wrong
  bucket is merely wrong, and uploading to it cannot be undone from here.

  Signed with hand-written SigV4 through core's one `HttpClient`, verified against AWS's published
  worked example. No vendor SDK, so TLS, proxies and the corporate CA stay configured in the single
  place §10 requires.

## 0.76.0

### Minor Changes

- Finds the current user by itself, shows a starting screen, and stops waiting to be asked for the provider list

  **The platform already knows who you are, so stop requiring a Python function to say it.** Asked
  directly, having noticed the URL suffix carries the name. JupyterHub spawns a server per person and
  sets `JUPYTERHUB_USER` in it, and settings, secrets and history are now filed under that name with
  nothing to configure. `--identity-tool` remains for a deployment whose own libraries are the only
  thing that knows; it is simply no longer the only answer.

  It is read from **this process's environment, never from a request**. The URL suffix is the same
  name and not the same fact: a path is chosen by whoever made the request, and identity taken from
  one would be a way past the door. It also never falls back to `USER` or `USERNAME` — on a shared
  host those name the _service_ account, so every person's settings would be filed under one name
  while looking like it had worked. And it changes the name only: the bearer token still decides who
  gets in.

  **The provider list is pushed when a view attaches**, like the settings reply before it. Reported
  as "about five minutes for the saved providers to appear", and it is the same fault: the browser
  asks once, and a request lost while the stream was dropping was never repeated.

  **And a starting screen until the panel has what it needs**, asked for as a fallback in case the
  delay could not be fixed. An empty chat with no providers is indistinguishable from a broken one.
  It waits for the settings reply rather than for the connection, so the panel appears furnished
  rather than filling in — and it **always** comes down, on a timer as well, because a starting
  screen that can stick makes the product unreachable rather than merely unfurnished. The bar is
  indeterminate on purpose: nothing here knows how much is left, and a percentage that invents one
  gets believed and then stalls.

## 0.75.0

### Minor Changes

- The panel builds itself even when a startup request was lost, and a working fallback stops looking broken

  Three faults from one JupyterHub session, all reported together.

  **The light/dark control was missing because the settings reply never arrived.** The browser asks
  for its startup state once; the requests sent while the stream was dropping and reconnecting were
  lost, `requestSettings` among them, and `choosesTheme` rides on that reply. Nothing ever asked
  again, so the panel stayed half-built until a reload — and looked like an old build while being
  perfectly current. The server now pushes that state whenever a view attaches, which is what the VS
  Code extension has always done. The browser needs it more, not less: a webview attaches once, and
  this reattaches after every drop. Once per attach, never per poll.

  **"disconnected — retrying (stream failed: 599)" appeared over the top of a working fallback.** The
  reconnect loop is still in flight when polling takes over, and its next failure overwrote a working
  state with a red banner — telling somebody their session had dropped when nothing had. Polling owns
  the status from the moment it starts; the console still records every drop.

  **And the fallback's own banner was red.** Every status shared one error style, so a page that had
  successfully adapted to a network which will not carry a stream announced itself as a failure —
  reported, reasonably, as a bug. Statuses carry a level now: working-but-degraded is a notice, and
  only genuine failure is red.

  **A silent-failure class closed at the same time.** The bridge dispatched ninety-odd handlers as
  `void handleX()`, and `void` discards a promise's rejection — so if `postSettings` threw, and it
  reads config, which throws on a file that fails validation, the panel simply never heard back and
  nothing was logged or shown. Every one of them now reports, to the log and to the UI, naming the
  operation. This is §14's "a rejected reply must be reported", which the client already did, applied
  to the other side of the wire.

  Found by the client's own test harness while fixing the above: it set `ok` from whether the SSE
  stream was up rather than from the status, so a **202 came back marked not-ok** and the polling
  path was being tested against a failure no server produces.

## 0.74.0

### Minor Changes

- Stop depending on a stream that keeps dropping, and say what is happening

  Reported from a JupyterHub deployment: the page loads, then disconnects constantly with
  `stream failed: 599`, the Appearance tab has no light/dark control, Save does nothing, and Test
  Connection says "Testing…" for good.

  **Those are all one fault.** 599 is not a status any server sends — it is tornado's, which is what
  jupyter-server-proxy uses when its own HTTP client gives up on a request. So the proxy is killing
  the long-lived stream. The page reconnects, gets a few seconds, and loses it again; every reply
  produced in the gaps is gone, including the settings reply that carries `choosesTheme`. That is
  why the theme switch is missing and the panel looks like an old build: it is not an old build, it
  is a page that never received the answers it asked for.

  The polling fallback existed for exactly this and **could not engage**, because it is armed once
  and the stream _did_ open. The comment there said a stream that opens and later drops is a
  different thing that the reconnect loop handles. It is not a different thing — a stream that dies
  this quickly, repeatedly, is a stream that does not work, and the honest response is the same as
  for one that never opened: stop depending on it. Two short-lived streams and replies are fetched
  instead. Consecutive, and reset by any stream that lasts, so an ordinary overnight drop never
  accumulates towards abandoning streaming.

  **And it now narrates itself to the browser console**, asked for directly — there is no other way
  to see this from inside a deployment nobody else can reach, where a stream that opens and dies
  looks exactly like one that never opened:

      [light-code] opening event stream { url: ... }
      [light-code] event stream open { afterMs: 41 }
      [light-code] event stream dropped { afterMs: 9120, reason: "stream failed: 599" }
      [light-code] stream closed { lifeMs: 9120, shortStreams: 1 }
      [light-code] falling back to polling { why: "the stream kept dropping", shortStreams: 2 }
      [light-code] sent { type: "saveProfile", status: 202, attempt: 0 }

  Statuses, timings and counts only — **never the token, a header, or a message body**, since a
  settings save carries an API key. A test asserts that against the source, so the output stays safe
  to paste into a bug report.

## 0.73.0

### Minor Changes

- A skills search widens through the alias list

  Asked for directly: if a skill is not found in the first alias, try the next. Until now only the
  first was ever searched — `skillAliases(config)[0]` — so the extra names the panel had just learned
  to accept did nothing at all for skills.

  The list is ordered most-specific-first, so this is "prefer the nearest circle, widen only when it
  has nothing": a squad, then a department, then everyone. Stopped at the first that answers rather
  than merged, because merging would put a stranger's skill in competition with your own squad's on
  raw score and the ordering would stop meaning anything.

  **What it deliberately does not do is judge relevance.** A nearest-neighbour search returns its
  neighbours whether or not they are any good, so "empty" here means _the alias holds nothing_ — an
  agreed name nobody has published to yet, which is the case actually worth widening past — and not
  "my squad has nothing on this subject". Falling through on a low score would need a threshold on
  embedding distance, which is not comparable between models and would silently prefer a stranger's
  answer to the squad's own.

  - An alias that does not exist yet is stepped over rather than failing the search.
  - If **every** alias errors, that error is reported. "Nobody has written one" for a cluster that is
    unreachable would send somebody off to write a skill when the fix is a connection.
  - When the search widened, the result says so — which circle answered is ground truth about where
    the knowledge lives, and a skill from the whole company is not a statement about how this team
    works. On the ordinary path it would be noise, so it is absent.

  **Collision detection walks the list the other way, on purpose.** "Is this name taken" is a
  question about the whole pool, so it checks every alias and deduplicates; stopping at the first
  squad with any skills would answer "no collision" while a colleague one circle out owns that exact
  name. Same corpus, different question, different traversal.

  `search_codebase` is deliberately unchanged: there the model names the scope it wants, and
  answering a request for your squad's code with everyone's would be a different thing than asked
  for.

  Found while wiring it: the bridge declared its own copy of the team-skills option shape, and the
  copy had already fallen behind. It uses the real type now.

## 0.72.0

### Minor Changes

- The step count restarts when you say something

  Requested in those terms: the count should reset when there is a user interaction in between.

  **The cap counts work done unattended.** It is there to stop a model looping on something it cannot
  get right while nobody is watching. Somebody typing mid-turn is direct evidence that this is not
  that situation — they are watching, and they have just changed what the work is. Charging the new
  instruction for the twenty steps spent before it was given counts the wrong thing, and lands as
  "stopped after 25 steps" immediately after you asked for something different.

  - A message typed while the turn is running gives it the full allowance again. This cannot be
    gamed: the model has no way to produce a user message, so every reset costs a person a keystroke.
  - An **answered** `ask_user_form` does the same, bounded at five per turn — there the _model_
    chooses when to ask, and unbounded it could hold a turn open indefinitely by asking again
    whenever it ran low.
  - A **dismissed** form does not. Declining to answer is not somebody redirecting the work, and
    treating it as such would hand a fresh budget to a dialog nobody filled in — the unattended case
    wearing the costume of the attended one.

  The message now says "after 25 steps **since your last message**", which is what it has always
  counted and now visibly so.

## 0.71.0

### Minor Changes

- Several aliases, set from the panel instead of by hand

  The schema has taken a list of aliases for a while — an index can belong to a squad, a department
  and everyone at once, and each is a level of sharing — but there was no way to enter one. Both
  panels had a single box. A mechanism nothing can reach is the same as absent, which this project
  has now shipped four times.

  - **Settings → Search** takes a list of codebase aliases, comma-separated, most specific first.
  - **Skills → Team** takes the same for the shared skills pool.
  - The first is the one a search uses when it is not told which, so the order is an answer and is
    kept as typed rather than sorted.
  - Configs written before this show up as a one-name list; `rag/aliases.ts` merges both spellings
    and is the only place that knows how they fit together, so the panel and the search cannot
    disagree about which circle is the default.

  **Two bugs found while wiring it, both pre-existing:**

  Saving the embedder **erased the shared skills alias.** `ConfigManager` merges a patch shallowly,
  so naming `embedder` replaces the whole block — and the handler rebuilt it from the indexing
  panel's own fields, silently dropping what the Skills tab had written there. Proved against a real
  ConfigManager before fixing. The block is carried forward now, and clearing a field is said
  explicitly rather than expressed as an omission, because those two stopped being the same thing.

  The alias reached the host through a **conditional spread**, which slips past excess-property
  checking — so a field renamed in the protocol kept compiling while going nowhere.

  **And a line in the MCP server log saying what is about to be sent** — the URL, the protocol, and
  the header **names**, never their values. Written for a report this could not otherwise answer: a
  remote server replying "double check your token or domain" while the configuration plainly held a
  token. Four different fixes hide behind that one message — the header was never sent, sent empty,
  sent under a name the server does not read, or sent over the wrong protocol — and nothing told
  them apart from outside. The line is safe to paste into a bug report.

## 0.70.0

### Minor Changes

- A remote MCP server can say which HTTP protocol it speaks

  Reported from real use: an HTTP MCP server taking Jira and Confluence tokens as headers, working
  in another client and answering 401 here.

  **`type` was not in the schema, and zod strips what it does not declare.** A config pasted from
  another client saying `"type": "sse"` parsed happily, lost that word, and was then driven with
  Streamable HTTP — the only HTTP transport that existed here. §11 requires a pasted config to work
  unchanged, and this is the field that decides whether it works at all. Confirmed by parsing one:
  the headers survived, the protocol did not.

  - `type` is now `sse`, `streamable-http`, or `http`, kept as written and obeyed. An unknown value
    is refused rather than ignored, so a typo is visible instead of silently becoming a guess.
  - **SSE is implemented**, using the SDK's own transport. Superseded by Streamable HTTP but widely
    deployed, which §11 already said.
  - Where nothing is declared, Streamable HTTP is tried and **SSE is the fallback** — the order the
    specification recommends — so an undeclared server finds its own protocol instead of failing.
    A declared `type` is never second-guessed: somebody who wrote it down should be told their
    server is not answering, not have another protocol tried behind their back.
  - The URL is deliberately not used to guess. Streamable HTTP endpoints are served at paths
    containing `sse` often enough, and a wrong guess fails in an authentication-shaped way that
    sends people to check a token that was never the problem.
  - Editing a server in the MCP tab keeps `type`, like `disabled` and `disabledTools` — the form has
    no control for it, and a save about a timeout must not turn a declared server back into a guess.

  Configured headers reach the wire on both transports, including the SSE stream's own long-lived
  GET — checked against the SDK rather than assumed, since that GET opening unauthenticated while
  the POSTs carry the token is the classic version of this bug.

## 0.69.0

### Minor Changes

- Same-origin framing is trusted, so JupyterLab needs no flag

  0.68.0 added `--allow-frame-ancestor` and kept the default at `frame-ancestors 'none'`. Asked
  straight afterwards: "can you make it not to restrict iframe loading", then "if iframe is loaded in
  same server, make it to trust it".

  **The default is `'self'` now, and the reason that is safe is that the case being refused was never
  the attack.** `frame-ancestors` exists to stop clickjacking: a page you happen to visit embeds this
  one invisibly, overlays it, and collects a click that lands on an approval — "run this command",
  "write this file". The approval gate is precisely what is being protected. But a lab page at
  `https://hub/user/ana/` embedding `https://hub/user/ana/proxy/8080/` is **the same origin framing
  itself**, and somebody who already controls that origin has no need of an iframe. So `'self'`
  permits the case that was asked for and refuses every case the directive was written for: a page on
  any _other_ origin still cannot embed this one.

  In a notebook cell, with nothing configured:

      from IPython.display import IFrame
      IFrame(src='/user/<you>/proxy/<port>/', width='100%', height=800)

  `--allow-frame-ancestor <origin>` still does what 0.68.0 documented, and is now only needed to embed
  this page from a **different** origin — a dashboard, a portal. That is a real relaxation, so it stays
  declared rather than inferred, and never a wildcard.

  Verified against a running server: the default sends `frame-ancestors 'self'`, a named origin is
  appended beside it, no wildcard appears, no `X-Frame-Options` is sent, and every other directive is
  unchanged.

## 0.68.0

### Minor Changes

- `--allow-frame-ancestor`, so the page can live inside JupyterLab

  Asked for by somebody working in JupyterLab, where the natural way to see a local app is inside the
  lab rather than in a separate browser tab — and an iframe is how that is done. The policy said
  `frame-ancestors 'none'`, so every attempt was refused by the browser with nothing useful to read.

  **It stays `'none'` unless an origin is named**, and that is deliberate rather than cautious.
  `frame-ancestors` is what stops clickjacking: a hostile page embedding this one, overlaying it, and
  collecting a click that lands on an approval. The approval gate is precisely the thing being
  protected, so the relaxation is _named origins only_ — never a wildcard, never inferred. Declared,
  not guessed, exactly as `--allow-host` is.

      light-code --allow-frame-ancestor https://your-jupyterhub

  Then in a notebook cell:

      from IPython.display import IFrame
      IFrame(src='/user/<you>/proxy/<port>/', width='100%', height=800)

  The policy is set once as the server starts rather than passed per response, because
  `securityHeaders()` is called from five places — three of them rejection paths with no access to the
  server's options — and a policy that is stricter on some responses than others is not a policy.

  Verified against a running server: the header carries the named origin and every other directive is
  unchanged.

## 0.67.0

### Minor Changes

- Several aliases per index, and a declared host is taken as declared

  **`--public-url` was refused by the server that printed it.** Reported from JupyterHub:
  `Host "jupyterhub-public-url" is not the one this server answers to`. `reachableHosts` appends this
  process's port to any declared name without one, so `hub` became `hub:64096` — while the browser
  sent `Host: hub`, because the page is https on 443 and a default port is not written.

  Appending a _local_ port to a name that exists **because a proxy is in front** is a guess, and it is
  wrong in exactly the case the flag is for: the port the browser used is the proxy's. A declared name
  is now accepted as declared _and_ with the local port, so it works either way. Nothing else is
  widened — these are names the operator typed, and a foreign host is still refused. Verified against
  a running server: the proxy's headers get 200, loopback still works, `evil.example` still gets 403.

  **An index may now carry several aliases**, which is what makes levels of sharing possible rather
  than one pool. The same codebase index can answer to `my-squad`, `platform-team` and `everyone`, and
  searching one reaches exactly the people who attached it. With a single name there is one circle and
  you are either in it or out.

  - `embedder.indexAliases` and `embedder.skillsAliases` are lists; the singular keys still work and
    are read _through_ `rag/aliases.ts` with them, so the two spellings cannot drift.
  - Order is meaningful: the first is the default, and is what `scope: "team"` resolves to — so a
    single-alias install behaves exactly as it did before.
  - `search_codebase`'s `scope` takes an alias name. An unrecognised one is **reported with the list
    of those that exist**, never resolved to the nearest match: landing on a different circle would
    show somebody a group they are not in, which is the one failure this cannot have.
  - Attaching is idempotent, so an index built before a circle existed picks that name up on its next
    run, and the attach-in-place button applies every configured name.

## 0.65.0

### Minor Changes

- `--print-url`, so a program can start this and find out where it went

  Added for the IntelliJ plugin, which starts the server and needs its address. The banner is prose
  written for a person — it wraps, it explains, and what it says varies with a dozen flags — so a
  plugin scraping it is one broken by the next reworded sentence.

  `--print-url` emits `light-code-url: <url>` on a line of its own and then serves as normal. It is
  prefixed rather than printed bare so a reader can scan for its own line instead of assuming an
  ordering: a proxy warning or a Node compatibility note may legitimately come first. It implies
  `--no-open`, since a program that asked where the server went did not ask for a browser window on
  whatever machine it is running on.

  The banner also stops saying "Opening" when it is not opening anything. With `--no-open` it now
  says "Serving on", which is what is actually happening — found by running it rather than reading it.

## 0.64.1

### Patch Changes

- `--public-url` takes just the hub's base URL

  Asked while reading the flag: how would anybody know the port? They cannot — the server binds an
  unused one by choice, so the port is not knowable when the flag is typed. The first version of this
  flag required the whole address including that port, which made it unusable for the case it was
  written for.

  Each side knows half. The hub's own hostname is the one thing the environment does not reliably
  tell a process it started; the port is the one thing the operator cannot know in advance. So an
  origin on its own is now enough:

      light-code --public-url https://your-hub.example

  and the `/user/<you>/proxy/<port>/` part is completed from `JUPYTERHUB_SERVICE_PREFIX` and the port
  actually bound. Anybody who states a full path still overrides all of it, because stating one means
  knowing something this cannot.

## 0.64.0

### Minor Changes

- Works properly behind a path prefix, and prints an address you can actually open

  Reported from a JupyterHub server, where the only way to reach a local port is the hub's proxy at
  `/user/<name>/proxy/<port>/` — something the user had to have a script written to work out.

  **Every request is now relative to where the page was served.** The client asked for `/api/events`
  and `/api/session` from the _root_, and under a prefix those belong to the hub rather than to this
  app; whether they arrived at all depended on how the proxy in front happened to be configured. They
  are resolved against `document.baseURI` now, and the page asks for its own assets relatively too.
  The proxy strips its prefix before forwarding, so `<prefix>/api/events` arrives as `/api/events`,
  which is what this server already serves. At the root nothing changes.

  **The banner prints the reachable address.** It printed `http://127.0.0.1:<port>`, which is right
  on a laptop and useless on a headless server — there is no browser on that machine, and 127.0.0.1
  from the reader's own laptop is the reader's own laptop. `--public-url` states it, and under
  JupyterHub it is derived from `JUPYTERHUB_SERVICE_PREFIX` without being asked. A stated URL is also
  trusted as a host and an origin, so the link it prints is not one the server then refuses.

  Where only the path can be known, only the path is printed, with a line saying to append it to the
  host already in the browser — a guessed hostname that resolves to nothing would be worse than
  saying less. And the closing "open this" line uses the reachable address: that is the line people
  copy, so printing loopback there undid the whole point.

  **Polling follows the conversation.** The fallback polled once a second regardless, which reads as
  a stutter while text is arriving and is a request a second for nothing when nobody is typing. It
  now polls quickly for a few seconds after anything is sent or received and eases back to every two
  seconds while idle.

## 0.63.0

### Minor Changes

- Diagrams take bold, monospace and a text size

  Asked for directly. Before this the title was semi-bold, nothing else was, and there was one font
  family throughout.

  - **`emphasis: "bold"`** on a node, for the one or two boxes a diagram is really about.
  - **`font: "mono"`**, for a label that _is_ an identifier — a path, a function, a table, an
    endpoint — where proportional text reads as prose.
  - **`textSize`** — small, normal, large or xlarge — on a node for one box, or on the diagram for
    all of them. So "make that box bigger" and "the whole thing is too small to read" both work, and
    a node still overrides the diagram.

  **All three are named rather than free values, and that is the load-bearing part.** A box is
  measured by counting characters against a per-character advance, because the layout runs where no
  text can be measured. A face or a size this cannot measure is one measured with the wrong number —
  and being wrong there does not degrade gracefully, it puts the last word through the wall, which is
  the bug the wrapping was just fixed to prevent. So each face carries its own advance (bold is wider
  than regular; a monospaced face advances the same for an `i` as for a `W`) and each size scales the
  advance, the line height and the wrap threshold together.

  The threshold scales too, deliberately: asking for bigger text and getting a tall thin column of
  the same width is not what anybody means by bigger.

  The monospaced stack ends in the generic `monospace` keyword, since the SVG renders inside an
  `<img>` and can only use what is installed on the machine looking at it — every face listed
  advances closely enough that the estimate holds whichever one wins.

  The sizes travel with each node to the renderer rather than being recomputed there from a scale:
  the measurement used them, and a renderer that worked them out again could disagree by a rounding.

## 0.62.1

### Patch Changes

- Long labels wrap instead of running off the edge of the diagram

  Reported from real use: words chopped at the edge of the image.

  The box width was `Math.min(MAX_WIDTH, …)` — a **clamp**, not a threshold. So a label longer than
  about twenty-seven characters got a box narrower than its own text, and since SVG text does not
  wrap, the words ran out of the box and off the canvas. The wider the label, the further off.

  The instinct that it needed a bigger canvas is understandable and would not have fixed it: a box is
  sized from its label and knows nothing about the canvas, so a larger canvas would have produced the
  same clipped box with more space around it.

  Now the threshold is where wrapping _begins_. A long label breaks across lines on word boundaries,
  the box grows to hold them, the rank grows to hold the box and the canvas grows to hold the rank —
  so nothing can be drawn outside the picture. A single word longer than a line is cut rather than
  allowed to overflow: a hyphen would be a guess at where the word divides, and a word that long is
  nearly always an identifier. Notes wrap on the same rule at their own size.

  The per-character estimate also errs upwards now. There are no font metrics where the layout runs,
  so a guess that is slightly too wide leaves a little air inside a box, while one that is slightly
  too narrow puts the last word through the wall.

  `diagram.test.ts` asserts the property directly — every line must fit the usable width of the box
  it is drawn in — rather than any particular size.

## 0.62.0

### Minor Changes

- Diagrams take a legend, and can be saved as SVG or PNG

  **A legend, written by the model rather than derived.** A tone means whatever the diagram is using
  it to mean — `info` is an external system in one drawing and a cached path in the next, `warning`
  is a retry here and a manual step there. Generating "blue = info" from the tones in use would be a
  key explaining the palette instead of the picture, and a reader who wanted that did not need a key.
  So an entry carries the appearance and the meaning together, and whoever chose the appearance says
  what it was for.

  Entries sit under the drawing, wrap onto further rows, and widen the canvas rather than being cut
  off — an explanation cut in half explains nothing, and the reader cannot tell it was cut. The
  swatches go through the same painter the boxes do, so a key can never drift from what it explains.

  **Save SVG and Save PNG** beside the existing Copy SVG. The SVG is offered first and is the better
  artifact: it is vector, so it stays sharp at any size and in any document. The PNG is rasterised
  through a canvas at twice the drawn size, for the places that cannot take an SVG — and if a host
  refuses to produce one, that is said rather than silently doing nothing.

  The filename comes from the title, flattened: model-authored text must not be able to steer where a
  file lands, so anything that is not a letter or a digit becomes a hyphen and the length is capped.
  `../../etc/passwd` becomes `etc-passwd`.

## 0.61.2

### Patch Changes

- Diagrams are legible: the theme colours never reached the SVG

  Reported with a screenshot — labels invisible against a dark panel, **no arrows at all**, and box
  fills that barely showed. One cause for all three.

  The palette was passed `var(--vscode-foreground)` and friends straight from the theme, and **a CSS
  custom property does not reach an SVG loaded through `<img>`**: that document has its own root and
  inherits nothing from the page. An invalid attribute value is not an error in SVG, it is a
  fallback — `fill` becomes black and `stroke` becomes `none`. So the text went black on black and
  the arrows were never painted. Nothing threw, nothing logged, every test passed.

  - **Colours are resolved before they are used.** `getComputedStyle` on a hidden probe resolves a
    `var()` chain and its fallbacks, so the browser does the work rather than this code
    re-implementing the cascade — and the _result_ is checked, not the input. Anything that is not
    `rgb(…)` or hex becomes a real fallback colour, so a renderer that cannot resolve variables
    draws a readable diagram instead of an invisible one.
  - **Tints are an opacity attribute, not eight-digit hex.** A resolved accent arrives as `rgb(…)`,
    and `rgb(…)1f` is not a colour — it is another invalid value painting another default.
  - **`isDark` understands `rgb(…)`**, which is what a resolved colour actually is. It was reading
    hex only, so a dark theme got the pale tints meant for a light one.
  - **Arrows take the description colour rather than the widget border**, which is meant to be
    barely visible and was the wrong choice for the lines carrying the meaning.

## 0.61.1

### Patch Changes

- A diagram drawn during a turn now appears during that turn

  Reported immediately: `show_diagram` ran, the tool row showed a tick, the assistant described what
  it had drawn — and there was no diagram. It rendered as an ordinary collapsed tool block.

  The derivation existed and the **live path did not**, so the picture would only have appeared after
  reopening the task. That is the identical failure the chart feature had, recorded in CLAUDE.md in
  those words: the transcript derived it and the live path did not. Two places deciding one thing,
  and only one of them updated.

  `diagrams/liveRender.test.ts` reads `bridge.ts` and fails if either half goes missing — the posting
  or the suppression that stops the picture being drawn underneath a tool row. What was wrong was a
  _missing call_, which no test of the function that works can see, which is exactly why the suite
  was green while the feature was not.

## 0.61.0

### Minor Changes

- `show_diagram` — draw a flow chart, an architecture sketch or a state machine

  Requested directly. The model describes a **graph** — nodes with ids and labels, edges between
  them — and the layout is worked out here.

  **Why the model does not write the SVG**, which is the decision the rest follows from:

  - _Layout._ Models place boxes badly: overlapping shapes, edges crossing their own nodes,
    coordinates that drift as the diagram grows. Describing what connects to what is a modelling
    question and a model is good at it; deciding where things go is arithmetic.
  - _Safety._ Model-authored SVG is model-authored markup, and SVG carries script. Generated from a
    validated graph, the only model-supplied strings in the output are labels, and labels are
    escaped. It is still rendered through an `<img>`, where an SVG cannot run script whatever it
    contains — the same property the guide's diagrams already rely on.

  **Colour and icons, so it can draw something worth looking at.** Nodes take a `tone`
  (`success`, `danger`, `warning`, `info`, `accent`, `muted`) and an `icon` from a closed set —
  service, database, user, file, cloud, lock, clock, queue, code, mail, check, cross, warning, gear.

  Tones are _named_, never hex: a model picking `#3b82f6` picks something that may be invisible on
  somebody's background and different in the next diagram, while a tone is resolved against the live
  theme so the same spec reads in light and dark. The fill is a tint and the outline carries the hue
  at full strength — six saturated boxes is a warning label, not a diagram. Icons are paths drawn
  here rather than a font (a dependency and a fetch) or emoji (platform-dependent, and toy-looking in
  a technical drawing).

  Shapes carry their conventional meanings — round for start and end, diamond for a decision,
  cylinder for a store. Loops are drawn round the outside rather than back through everything
  between their ends; a cycle is ranked by excluding the backward edges, which is what stops a
  layered layout recursing for ever.

  The SVG is vector, so it stays sharp at any size, and **Copy SVG** puts it on the clipboard for a
  document or a slide. In a written report a diagram becomes its list of connections, for the same
  reason a chart becomes a table there: the picture is unavailable and the content is what mattered.

## 0.60.0

### Minor Changes

- Works where the network will not carry an event stream

  Reported from a Linux server behind a proxy, on the build that had already been padded to defeat a
  buffering one: the diagnostic said the stream had not opened after fifteen seconds and eighteen
  messages were still waiting. So the stream was not slow — it never opened at all. `fetch` never
  resolved its headers, which is why nothing was refused and nothing errored while the session on the
  server stayed perfectly healthy.

  Padding defeats an intermediary that buffers by **size**. It does nothing against one that holds a
  response until it is **complete**, and an event stream never completes.

  So the client stops depending on one. After eight seconds without a stream it falls back to
  `/api/poll` — an ordinary short request that finishes, which is the one shape every intermediary
  handles. It is worse than a stream (a second of latency, and a reply arrives whole rather than as
  it is written) and enormously better than a page that does nothing at all.

  - **`/api/poll` creates the session**, exactly as `/api/events` does, so a client that polls never
    needs the stream to have worked once.
  - **The first poll happens before the queue is flushed.** A message posted to a server with no
    session is answered `409`, and flushing first would spend every startup request against a server
    that had not built one yet.
  - **It drains the buffer the reconnect path already used**, rather than adding a second record of
    the same replies.
  - **The fifteen-second warning is gone**, superseded: it reported a problem the fallback now fixes,
    and its wording ("nothing has been saved") would be false once the fallback had saved it. A run
    of failed polls is reported instead, since past that there is nothing left to fall back to.

## 0.59.8

### Patch Changes

- An event stream now survives a buffering proxy

  Reported from a Linux server: the light/dark control missing, the Agents tab empty, and Save
  closing its dialog having saved nothing — on the current build, with the same setup working
  perfectly on Windows.

  The difference is what sits between the browser and the server. A proxy with response buffering on
  forwards when its buffer **fills** or the response **ends**, and an event stream never ends.
  nginx's `proxy_buffer_size` defaults to 4 KB and is 8 KB on some builds; this server opened a
  stream with fourteen bytes and sent eight more every twenty seconds. A 4 KB buffer would therefore
  release the first reply about eight minutes later, which from the page is indistinguishable from a
  server that answers nothing at all.

  `X-Accel-Buffering: no` and `Cache-Control: no-transform` ask for the same thing politely, and are
  ignored by most proxies that are not nginx. The stream now opens with 8 KB of padding, which does
  not ask. It is an SSE comment, so no client reads it as an event, and it is varied rather than one
  character repeated — an intermediary that gzips would squeeze 8 KB of the same byte into nothing,
  and compressing is precisely what `no-transform` already failed to prevent.

  Measured against a running server rather than asserted about the source, since the whole claim is
  how many bytes arrive and how soon.

## 0.59.7

### Patch Changes

- A queued message that is never sent now says so

  Reported from a Linux server: the light/dark control missing, and Save closing its dialog having
  saved nothing — with no error anywhere. The same two symptoms as the startup race fixed earlier,
  on a build that already had that fix.

  The queue is what made it silent. Before it, a message posted with no event stream open was
  refused by the server and the refusal was surfaced; after it, the message sits in the list — and a
  message waiting is indistinguishable from a message sent. The requests were never refused because
  they were never sent, so nothing had anything to report.

  The wait is bounded now. If the stream has not opened after 15 seconds, the user is told how many
  messages are outstanding and that nothing has been saved. Nothing is thrown away — the stream may
  still come up and flush them — and when it does, the recovery is said out loud too, because
  somebody just told nothing was saved needs to know when that stopped being true.

  The likely cause is **offered, not asserted**: anything between the browser and the server that
  buffers responses will hold an event stream open and empty, and a reverse proxy is the usual one.
  The server already asks not to be buffered with `X-Accel-Buffering: no` and
  `Cache-Control: no-transform`; not every proxy listens.

## 0.59.6

### Patch Changes

- Refreshing the mail index always says what happened

  Reported from real use: clicking **Refresh that window** did nothing at all — no progress bar, no
  message. Two of the three guards in the handler returned in silence.

  The likeliest of them is `mailBusy`, which fires exactly when the automatic sync timer happens to
  be mid-run — invisible from the tab, so the button simply appears dead. The Outlook availability
  check was silent too, and it now distinguishes _switched off in Settings_ from _not available on
  this host_, because those are different things to fix.

  A control somebody just pressed must answer. It matters more than usual here: the user was chasing
  messages missing from the index, and a silent button removed the one clue that would have told them
  why nothing was happening.

## 0.59.5

### Patch Changes

- `ask_expert` is now `ask_claude`, and Test Connection reports instead of spinning

  **Two doors to "the expert", and only one honoured the seat.** Reported from real use: with a
  profile assigned to the expert seat and the Claude command line still enabled, `ask_expert` was
  registered regardless — it always spawns Claude, whatever the Agents tab says. The model reached
  for the obvious name and the work went to Claude, silently, against the user's configuration.

  A name is all the model has to choose between them, so the name now says which is which:
  `ask_agent` takes a role and answers from whoever holds that seat; `ask_claude` is the command
  line. Calls stored under the old name are still attributed, or every saved transcript would
  quietly lose its labels.

  **Test Connection could not fail, so it could not report.** Reported on the Node host: the button
  sat on "Testing…" against a gateway that answered chat completions perfectly well — proved by
  invoking a LangChain client against the same URL and headers. Two faults, both ours:

  - `testConnection` took an optional `AbortSignal` and the one caller never passed one, so there was
    no deadline anywhere. It now owns a 20s bound of its own, composed with the caller's signal
    rather than replacing it, because "the caller must remember" is how it came to be missing.
  - A gateway that publishes no `/models` was reported as a red failure, with a comment beside the
    code saying this case was normal. §9 has said since Phase 6 that the dropdown must never be a
    hard dependency. It is a **note** now, and the detail carries the HTTP status without asserting
    a cause — a refused catalogue says nothing certain about whether chat works.

## 0.59.4

### Patch Changes

- A consultation routed through the dispatcher is attributed to the role that answered

  Reported from real use: working a plan, the librarian's step arrived labelled "informed by
  reviewer" — the reviewer's name over the librarian's words.

  The model had called `call_tool({name: 'ask_agent', arguments: {role: 'librarian'}})`. The agent
  loop fires `onToolCall` with the **raw** call and unwraps the dispatcher only later, inside
  `prepareToolCall`, so `consultationFromToolCall` saw the name `call_tool`, recognised nothing, and
  returned `undefined` — leaving the caller's `informedBy` holding whatever the previous step had put
  there.

  A stale label is not a missing one. The chat names and colours that role, and a colour reads as a
  fact about who did the work; misattribution is worse than no attribution, which is the entire
  reason the attribution exists.

  Unwrapped in the derivation rather than at `onToolCall`, because the stored history holds the raw
  call too — fixing only the loop would have corrected the live chat and left a reopened task still
  lying. `chartFromToolCall` goes through the same helper: a chart drawn through the dispatcher would
  otherwise render as nothing, which this project has already had once by another road.

## 0.59.3

### Patch Changes

- Ask the user for documentation instead of guessing at an unfamiliar API

  Requested from real use with a model whose training predates the libraries in front of it. The
  failure this addresses is not the assistant refusing to answer — it is answering anyway, from a
  remembered version of an API, which produces code that looks correct and fails against the version
  actually installed. The user very often has the page open.

  It is phrased as a thing to do rather than a permission: a model that is unsure is already
  reluctant to interrupt, and "you may ask" reads as "prefer not to". It is also told to check the
  workspace first — the imports and existing calls here are evidence about the installed version, and
  a skill may already describe it.

## 0.59.2

### Patch Changes

- The plan tools are advertised, not hidden behind the dispatcher

  Reported from real use: in agent team mode the assistant tried to set the plan, could not, and
  wrote it into a file instead — which looks like progress and is not. Nothing reads that file, the
  progress panel stays empty, and the user approved nothing. They had to stop it and explain.

  The cause was ours. Agent team mode opens by telling the model to propose the expert's plan with
  `update_plan`. Both plan tools followed the dispatcher, which is on by default, so that tool was
  **not in the list the model could see** — instructed to call something invisible, with
  `write_to_file` plainly available. The registration comment even carried the assumption that broke:
  that hiding them cost nothing because the guidance names them.

  Naming a tool in guidance and hiding it from the tool block are not compatible, and "still
  reachable through `search_docs`" is not the same as reachable — it asks the model to notice an
  absence, infer indirection, and spend a step on it, which a model under instruction to get on with
  the plan will not do.

  §12 permits this outright: what it forbids is the advertised set _varying_, and always-present is
  strictly more stable than conditioning on a config key. The price is two tool definitions per
  session, against a plan silently written to a file.

  The guidance also now says never to write the plan to a file, and to report the failure rather than
  route around it — an instruction that only forbids leaves a model with nowhere to go, which is how
  it invented the file.

## 0.59.1

### Patch Changes

- The thinking setting is reachable from the panel, including which parameter carries it

  `providers/thinking.ts` shipped complete and correct, and its own doc comment said _"the profile
  says which — and the UI explains the choice rather than hiding it behind a heuristic"_. No such
  control existed. Both the level and the parameter style were config-file-only, which from the
  outside is the same as not having them — the identical gap as the `always: true` skill flag and
  the per-project override, each of which shipped a release ahead of any way to reach it.

  **The style is the half that made it urgent.** "OpenAI-compatible" is not one thing: OpenAI itself
  takes `reasoning_effort`, while vLLM and SGLang serving Qwen3 take
  `chat_template_kwargs.enable_thinking`, and neither accepts the other. The per-seat thinking
  override in the Agents tab could therefore ask a Qwen3 seat to think, and the only spelling
  available was the one that model rejects — a 400 on _every_ request, not a hint quietly ignored on
  the hard ones.

  The provider form now carries both, and the style is offered only for the OpenAI wire format,
  where the parameter is genuinely ambiguous. Sending nothing stays the default, because it is the
  only setting that cannot break a gateway nobody has tested against.

  `providers/thinkingReachable.test.ts` reads the form and the bridge, since the defect is a missing
  connection and no test of the module that works can see it.

## 0.59.0

### Minor Changes

- Decide which model takes which seat from what the models did, not from their names

  The Agents tab gains a **Which model suits which seat** panel: put any profile through the five
  probes, have whoever is in the expert seat grade the answers, and keep every model assessed side
  by side. Each seat says which probes speak to it and what to look for in the answers.

  Three things were in the way, all of them structural:

  - **The assessment was graded by the Claude command line and nothing else**, so the whole feature
    was unreachable for anybody whose expert is a model on their gateway — which is the deployment
    this product is for. It now goes through whoever holds the expert seat, profile or CLI.
  - **It was nested inside the budget panel**, which is hidden whenever no seat is held by Claude.
    Somebody with several models and no Claude at all could not open the one screen that would tell
    them which model to put where. Fitness and cost are different questions; only one is about
    Claude.
  - **Only one assessment was kept**, so assessing the second model destroyed the evidence about the
    first — and comparing is the entire question. They are kept as a list now, and the verdict fed
    back to the expert is the one matching the model actually in the seat, chosen rather than
    assumed.

  **Budget controls are absent, not zeroed, when Claude holds no seat.** Nothing here can see what a
  gateway bills, so every control in that section would be a cap over a number that stays at zero —
  which is worse than no cap, because it is believed.

## 0.58.0

### Minor Changes

- Choose how hard a model thinks, per profile and per seat

  Every vendor spells this differently and none accepts another's spelling: OpenAI takes
  `reasoning_effort`, Anthropic a `thinking` block with a token budget, Gemini a `thinkingConfig`,
  and vLLM or SGLang serving Qwen3 take `chat_template_kwargs.enable_thinking`. §11 calls schema
  translation a silent-failure source; this is the same hazard with a louder failure, because an
  unrecognised top-level field is a 400 on _every_ request rather than a hint quietly ignored on the
  hard ones.

  So `thinking.level` is set once and translated per wire format, and **nothing is sent unless it is
  set** — that is what every request did before, and the only setting that cannot break a gateway
  nobody has tested against. The OpenAI wire format also takes a `style`, because "OpenAI-compatible"
  covers OpenAI itself, vLLM, SGLang and a dozen corporate gateways, and guessing between
  `reasoning_effort` and `chat_template_kwargs` would break every request against half of them.
  Anthropic's budget is clamped under `max_tokens`, which it requires and which is edited elsewhere.

  **A seat can override its profile**, from Settings → Agents. The same model is worth thinking hard
  as the expert, planning a change across files, and worth answering quickly as the librarian,
  reading back what is written down — one profile, two seats, two settings. The override is applied
  to a copy, so the Agents tab cannot change how the assistant itself thinks.

  **Sampling is settable too** — `temperature` and `topP`, sent only when set. A server default is
  frequently 1.0, and on a mid-size model that is felt most sharply where it is least wanted: a model
  that has to emit exactly `{"path":"src/a.ts"}` while sampling freely produces a plausible argument
  that is subtly wrong, and it surfaces as a tool error pointing nowhere near sampling. Large models
  absorb this; smaller ones do not. Left unset by default, because a default would change how
  somebody's working model behaves without their asking.

### Patch Changes

- 9000c30: Qwen3's thinking no longer fills the context window

  DeepSeek puts a reasoning trace in `reasoning_content` and several gateways use `reasoning`; both
  were already routed to the reasoning channel. **Qwen3 does neither** unless whoever runs the server
  switched a reasoning parser on — vLLM and SGLang need `--reasoning-parser` explicitly. Without it
  the thinking arrives in `content`, wrapped in `<think>` tags, with no field to tell it from the
  answer.

  Untouched that costs three things, and the third is the expensive one: it is shown as the reply, it
  is stored as assistant text, and it is therefore **re-sent on every later request for the rest of
  the task**. A model with 32k of context spends a growing share of it re-reading its own discarded
  reasoning — and the models that emit these tags are precisely the ones with the least room to
  spare.

  Tags are now split out of the content stream and sent to the reasoning channel, so they render as
  a trace and never enter the conversation. A state machine rather than a regex, because a tag split
  across two stream chunks — `<thi` then `nk>` — is ordinary, and a regex applied per chunk sees
  neither half. Content that merely starts like a tag is passed straight through, and a stream cut
  off mid-thought gives back what it was holding rather than dropping it.

## 0.57.0

### Minor Changes

- Address a specialist with `#`, and keep the original prompt safe

  **`#reviewer have a look at this`** consults that specialist, whatever the mode. The composer
  offers a picker on `#`, listing only specialists that can actually answer, and it is resolved
  host-side like an `@` mention and for the same reason (§18): you named the specialist, so there is
  nothing for the model to decide. Left to guidance it would be a suggestion weighed against the
  model's own judgement about whether a consultation earns its round trip — and typing the name _is_
  that judgement, already made.

  `#` rather than `@`, which is taken by file mentions and would make `@r` ambiguous at the moment
  the picker has to decide what to show; and rather than `/`, which people expect to be a command
  rather than a recipient.

  Only a name that is a role **here** counts. The first version matched anything shaped like a role
  id, which made `#include` in a pasted C file an unknown specialist, and `#define`, and `#main` — a
  feature that accuses you of mis-addressing somebody every time you paste code is unusable in the
  conversations this product exists for. Addressing a role that exists but cannot answer is still
  reported, because otherwise the message does nothing unusual and reads as broken.

  **Restoring a role's original prompt now survives a rename.** Resetting to default already worked,
  and still does. But when the assistant changed a custom role's _name_, it wrote the prompt then in
  force back into the role's definition — so an earlier edit became the new "default", and the text
  the role was created with was gone for good, with nothing reporting a loss. An edit and the
  original live in separate stores precisely so one can be undone; the identity path no longer
  collapses them.

## 0.56.1

### Patch Changes

- The assistant knows it can change a role's prompt

  Reported with a screenshot: asked to make a role a security specialist, the assistant replied that
  it could not — _"that's Settings → Agents, done by hand in the UI"_ — and offered to draft text to
  paste in. The tools were registered and working the whole time.

  They are `dispatchOnly`, so nothing advertised them, and the model had no reason to suspect there
  was anything to search for: reconfiguring its own team is not a capability an assistant assumes it
  has. A hidden tool is reachable only by a model that thinks to look, and for this one nobody
  thinks to look.

  **This is the second time in the same file.** `create_python_tool` was hidden the same way, and the
  comment recording that fix describes the identical wrong answer, confidently given — guidance
  written for the _absent_ case, with the present case assumed to need none. The system prompt now
  names `read_role_prompt`, `update_role`, `create_role` and `delete_role`, and says outright that
  "make the reviewer stricter" is something to do rather than something to explain how to do by hand.
  `roleToolsAnnounced.test.ts` fails if any of them stops being mentioned.

  Also: a switched-off role says **off** in words. It was reported as a missing switch while on
  screen — an unlabelled checkbox beside the name, with two labelled ones under it. The dimmed row
  said something was different; nothing said what.

## 0.56.0

### Minor Changes

- An on/off switch per role, and the dropdown opens where you clicked

  **Each role can be switched off** without being taken apart. Unassigning it was the only way
  before, and that forgets _who_ answered — somebody standing a specialist down for one job does not
  want to lose the model, the prompt and the flags they set up. The switch keeps all of it; the row
  stays in the list, dimmed, because a role you switched off is one you will switch back on and a
  list that dropped it would leave you hunting.

  A switched-off role leaves the team _entirely_ rather than showing as unavailable. Unavailable
  means "this was meant to work and does not" — it is reported as a fault, in the roster and in red
  in the tab. A choice is not a fault.

  **The provider dropdown opened a thousand pixels from the button** that opened it, near the top of
  the panel. `position: fixed` is resolved against the viewport only while no ancestor establishes a
  containing block, and a transform does — `.lc-panel` carries `animation: lc-fade-up 180ms both`,
  whose keyframes animate `transform`, and `both` keeps it filling after it ends. The measurement was
  right the whole time; it was being measured against the wrong origin. The popup is rendered into
  `document.body` now, so there is no ancestor left to capture it — which is also why this is the
  third fix to this component's positioning and the first that does not depend on what its parents
  happen to be doing.

  Also: a malformed `saveProfile` no longer fails with `Cannot read properties of undefined (reading
'trim')`. Refresh Models and Test Connection validate the form the same way saving already did —
  one owner for "is this a usable profile" — and an unrecognised auth type no longer falls into the
  API-key branch and dereferences a key nobody sent.

## 0.55.2

### Patch Changes

- A custom role can actually be configured

  Reported with a screenshot: a role created in the Agents tab, showing its checkboxes and its
  colour, refused a provider with _There is no "test-role" role._

  Three handlers — assigning somebody to a role, editing its prompt, setting its colour — still
  called `isAgentRole(role)` with one argument, which means "the built-in five and nothing else".
  The role existed everywhere except the places that let you configure it, which is a role you can
  create and cannot use.

  `roleValidation.test.ts` reads `bridge.ts` and fails on any bare `isAgentRole(role)`, because the
  defect lives in the _absence_ of an argument: the function was correct throughout, and no test of
  it could ever have caught this. The same reason `config/retrieval.test.ts` reads the bridge for a
  directly-read config key. Verified non-vacuously by putting one call site back and watching two
  assertions fail.

## 0.55.1

### Patch Changes

- A failed tool no longer breaks a conversation permanently

  Reported with a screenshot: a chat answering every message with an HTTP 400 from the provider —
  _"An assistant message with 'tool_calls' must be followed by tool messages responding to each
  'tool_call_id'."_ Not intermittent. **Permanent.** Starting a new chat was the only way out, and
  nothing said so.

  The assistant message is added to the conversation _before_ the tool runs, which it has to be, or
  the record would lose what was attempted whenever something went wrong afterwards. The result is
  added after. Anything escaping between the two — a tool throwing rather than returning an error
  result, a failure inside the truncation store — left a call with nothing answering it. The turn
  ended with a visible error, the task was saved in its `finally`, and the broken pair was then on
  disk, going out with every request from then on.

  Two fixes, because one is not enough. The loop now turns a throw into an error result, so the
  window is closed rather than narrowed — the same shape a denial already had. And history is
  repaired on the way to the provider, so a conversation broken before this existed heals when it is
  reopened instead of staying unusable for ever; that matters because the broken ones are exactly
  the chats people are in the middle of.

  The repair answers the call rather than deleting it. Removing the assistant message would lose the
  record of what was attempted and leave the model looking at a turn where it had asked for nothing.
  The synthetic result says what actually happened — the tool never reported back, nothing can be
  assumed about whether it ran — and is inserted immediately after its own call, because several
  providers require the ordering and not merely the count.

## 0.55.0

### Minor Changes

- A role can be allowed to change things, with every change approved

  Each role in Settings → Agents gains a second checkbox: **Can edit files and record skills — you
  approve each change.** Off for every built-in role, off for a new custom one unless the box is
  ticked, and present on custom roles exactly as on the built-in five.

  §12b's rule was that a consultant is read-only, because a second agent mutating the repository
  would sit outside the approval gate everything else passes through. That objection is answerable
  now rather than structural: `runConsultation` routes every non-read call through the same gate the
  agent loop uses, so a specialist's edit is approved exactly as the assistant's would be, showing
  the same computed diff.

  **The gate rule had to change to make that true, and it was nearly wrong.** It asked only about
  `ALWAYS_ASK_TOOLS`, which is right for `write_skill` and silently wrong for `write_to_file` — an
  ordinary edit is not on that list, so it would have run with nobody asked, in the one code path
  that asks nobody by default. The test is the tool's _group_ now: the filter admits `read` and
  nothing else, so anything else present arrived through the per-role extras and is privileged by
  definition. A read tool added next year stays free; anything else is gated with no list to keep in
  step.

  What a writing role gets is deliberately short — edit a file, record a skill — and not the whole
  edit group. Creating a Python tool or installing a macro authorises a capability rather than making
  a change, and §13 wants a human reading that source somewhere less hurried than the middle of a
  consultation.

## 0.54.0

### Minor Changes

- Roles can be edited and removed, from the panel and from the chat

  `update_role_prompt` becomes `update_role`, and it changes more than a prompt: a custom role's
  name, its summary, and whether it may read the workspace. Only what you pass is changed. The
  summary matters most of the three — it is the line every other specialist sees and the one the
  expert allocates from, so a role whose summary is wrong gets used for the wrong work, and a diff
  of the prompt alone would have shown nothing for that edit. The approval now shows the whole role.

  A built-in role still only accepts a prompt change, and says so rather than failing quietly.
  Renaming the reviewer would leave a role whose name says one thing and whose prompt says another.

  **`delete_role` is new, and it is a reversal.** It was withheld on the grounds that there is no
  case where the assistant needs to remove a role badly enough to risk getting it wrong — which was
  taste, not a safety argument. The act is gated exactly like creating one, the approval shows the
  whole role including the prompt that would be lost, and refusing it only meant the user went and
  did the same thing by hand. Built-in roles are refused explicitly, because "delete the reviewer"
  is a reasonable thing to try and being told why beats the call doing nothing.

  **Custom roles get colours like any other**, in Settings → Appearance. That needed no wiring — the
  list is built from the roles that exist — but it did need a fix: the swatch fell back to the
  expert's coral for a role with no built-in default while the palette painted a hue derived from the
  id, so the setting you were looking at and the colour you were seeing were different colours.
  `defaultAgentColor` is now the single answer to "what colour is this role before anybody picks
  one", and both read it.

## 0.53.0

### Minor Changes

- Invent your own roles

  The five built-in specialists cover most of a development cycle, and the ones people want next are
  almost always the same shape — a reviewer with a different brief. A security reviewer, a
  performance reviewer, one that knows a particular corner of a codebase. A role _is_ its prompt, so
  the whole feature is a name, what it is for, and what it is told.

  **Settings → Agents** has an Add role form: name, id, one-line summary, prompt, and whether it may
  read the workspace. The id is suggested from the name, because it has rules the name does not — it
  reaches a CSS variable, a config key and the argument a model types, where a space would be
  mangled with no error. Deleting takes two clicks: it takes a prompt somebody wrote and tuned with
  it. Capped at five, and the form says so before a save can fail on it, because the expert
  allocates from that list and its judgement is what a longer one costs.

  Each role also gets a **Can read and search the workspace** switch, so the per-role tool access
  added alongside this is reachable rather than hand-edit only.

  **The expert finds out automatically.** A custom role that has a model assigned appears on the
  roster every specialist is given, with its summary and whether it can look things up — so the
  expert allocates it in plans with no further wiring. It is told to treat the summary as the
  authority on a role it does not recognise.

  **And the assistant can create and maintain them.** `create_role` invents one, `read_role_prompt`
  reads what a role is running on, and `update_role_prompt` changes it — each of the writing ones
  always-ask, never available to a scheduled run, and previewing the whole role or a diff of the
  prompt. Deleting is deliberately not offered to the model.

  Two fixes found while building it. A custom role with no explicit colour now gets one derived from
  its id, quantised to twelve evenly spaced hues — hashing the ids people actually pick put four of
  five within 43° of each other, which on screen is four shades of the same green, and without any
  colour at all they would every one have rendered as the expert. And an assignment naming no
  profile no longer counts as an assignment: setting a preference on a role before staffing it made
  it read as "unassigned" and unavailable, which looks like something broken rather than something
  not yet done.

## 0.52.0

### Minor Changes

- Change what a specialist is, from the chat

  Requested directly: "make the reviewer stricter about error handling" should be something you say
  rather than something you go and edit. Two tools, and the pair is deliberate.

  `read_role_prompt` returns the prompt a role is running on and says whether it is the user's or
  the built-in default; with no role it lists them all. Without it the assistant would rewrite
  blind — asked to make the reviewer stricter it would produce a whole new prompt from its own idea
  of what a reviewer is, discarding whatever had been written. Reading first makes the change an
  edit rather than a replacement.

  `update_role_prompt` changes one, and **always asks**. A role prompt is prose injected into a model
  that is then asked to advise on this repository's own code — the reason `agents` is user-scope only
  in the first place — so it gets `write_skill`'s treatment: never auto-approved by a category
  toggle, never available to a scheduled run, and an approval showing a diff of the prompt that
  stands against the one proposed. The failure it guards against is quiet rather than loud: a
  reviewer whose prompt has been softened does not error, it approves things, in the same tone as
  before. An empty prompt resets the role, and the diff shows the default as the outcome so the
  approval does not read as deletion.

  Both are `dispatchOnly`, so neither costs anything at the front of the prompt in the conversations
  that never need them, and both write through `saveAgents` — the same path the Agents tab uses, so a
  prompt changed from the chat and one changed in Settings cannot behave differently.

## 0.51.0

### Minor Changes

- The librarian records skills itself, and the approval gate reaches consultations

  Asked for directly. The objection was never that the librarian should not write down what it
  knows — it is the role that can see the gap — but that a consultation **asks nobody**, so a skill
  written there would be prose injected into every later prompt that no human had read. §13 calls a
  skill a persistent prompt-injection vector, which is exactly why `write_skill` is always-ask.

  That was answered by making the path ask rather than by letting the write through unseen.
  `runConsultation` now takes an approver and routes anything in `ALWAYS_ASK_TOOLS` through the same
  gate the agent loop uses — same prompt, same ground truth, same rule. The librarian calls
  `write_skill`, the user sees the skill text, and nothing is recorded until they approve. With no
  approver present the call is refused rather than quietly allowed, the direction `requestPathAccess`
  already fails in.

  Everything else stays strictly read-only. The exception is to the _group_ filter and never to the
  approval rule: `consultBoundary.test.ts` pins that any name allowed past the filter must be one the
  gate will stop on, and that an `edit` tool written next year is excluded by default because the
  filter is by group rather than by name.

## 0.50.1

### Patch Changes

- Claude is metered whichever role it answers as, and the librarian drafts skills

  **A real hole in the spend meter.** `recordConsultation` was wired only into `ask_expert`, the tool
  that predates roles. Once Claude could be assigned to _any_ role, a reviewer or a librarian backed
  by the CLI spent real money that the meter never saw and that the per-task budget never checked —
  and nothing looked wrong, because an under-reported number still gets believed and a limit that
  quietly does not apply looks exactly like one that was never reached. Every CLI consultation is now
  checked before the call and recorded after it, including a failed one, which can still have been
  charged. Only where consultations are actually metered: a gateway bills somewhere this product
  cannot see.

  **The librarian drafts skills; it still cannot write them.** It is the role that can see a gap in
  what is written down, so a plan step like "record how this is set up" is a sensible thing for the
  expert to allocate to it — and the roster now says so, including that the step should be worded as
  drafting rather than filing.

  What it must never have is `write_skill` itself. A skill is prose injected into every later prompt,
  which is why that tool is always-ask and a human sees the source; consultation tool calls
  deliberately ask nobody. A librarian able to call it could write a permanent instruction no one
  ever read, through the one path with no gate. So it returns the text as advice, the assistant
  proposes it, and the approval shows exactly what would be recorded. `consultBoundary.test.ts` pins
  the rule generally: nothing a specialist is offered may be a tool that would otherwise demand
  approval, and the filter is by group so an edit tool written next year is excluded by default.

## 0.50.0

### Minor Changes

- A review goes back to the programmer, and the programmer can argue with it

  Requested for Agent team mode, where the point is clean code coming out the other end: when the
  reviewer finds something in code the programmer wrote, the fix belongs to the programmer. It is
  the role hired for writing. Fixing it silently wastes the specialist the user configured, and
  hides the exchange from them.

  **The programmer may push back, and that is the half that makes it worth doing.** A finding can be
  about a path that cannot happen, a convention this codebase deliberately does not follow, or a
  misreading of a fragment. A programmer that rewrites working code to satisfy a mistaken objection
  has made the change worse while looking like it agreed. So it is told to say when a review is
  wrong, the reviewer is told its findings will be contested and must be concrete enough to settle,
  and the assistant — the only one of the three holding the actual file — decides and says which way
  it went.

  Bounded at one lap. Re-review only when the fix was substantial enough that the first review no
  longer describes the code; if they still disagree, put it to the expert or decide it. Two models
  that cannot see the file trading a disagreement is a turn spent deciding nothing.

  **The routing lives in the tool result, not only in the mode instruction.** A standing instruction
  is read at the top of every turn and applies to one moment in a few of them; this codebase has now
  watched four behaviours fail because an instruction did not happen to mention them. The result
  arrives at the moment the decision is made, costs nothing at the prompt prefix, and names the
  programmer only when one is actually assigned.

  **Reporting progress no longer spends the step budget.** `plan_progress` is called twice per
  checkpoint, so a six-step plan was spending twelve of twenty-five steps saying what it was about
  to do — the plan feature taxing the work it exists to organise, and landing as "stopped after 25
  steps" in the middle of something healthy. Those calls are refunded, with the refunds themselves
  bounded so the cap can still be reached: a cap that cannot be hit is not a cap.

## 0.49.0

### Minor Changes

- 0ddc0c0: Specialists are told the truth about what they can do, and tool access is per role

  A correction first. Every specialist's preamble opened with "You cannot see the workspace and
  cannot read files, run commands or search". That was true when a consultation was a single
  request, and false from the moment `agents/consult.ts` gave provider-backed specialists the read
  tool group and the CLI expert its own Read/Grep/Glob. The sentence stayed.

  So the **librarian** — whose entire job is what has been written down in this workspace — was
  being told it could not go and read any of it, and answered from whatever happened to be pasted
  into the question. It is the weakest of the five roles for exactly that reason, and the reason was
  a stale sentence. Worse, the fix written earlier for a misallocated librarian step asserted the
  same falsehood to the expert, telling it not to allocate the librarian the one kind of work it is
  equipped for.

  Tool access is now a per-role flag. On for the **expert** (planning spans files nobody can paste),
  the **reviewer** (most of what a review turns on is around the diff) and the **librarian**
  (definitionally). Off for the **programmer**, handed a spec and asked to write, and the **tester**,
  reasoning about the change in front of it — for those a lookup budget buys a slower answer that is
  no better. An assignment can override the role's default, because it depends on who is answering.

  Read-only remains absolute: no specialist can edit or run anything, which is §12b's line and the
  whole security story in `consult.ts`.

  The preamble is also appended when a consultation is assembled rather than stored inside each
  prompt, so editing a role — or writing one from scratch — can no longer delete the sentences that
  say what it may and may not do.

## 0.48.6

### Patch Changes

- Stop the expert allocating steps a specialist could never carry out

  Reported from a real plan: the librarian was given "confirm the exact import paths for MATCH/ALL
  and ctx.triggered_id in the installed version" — a job that requires opening the installed
  package, which no specialist can do.

  Every specialist's own prompt opens by saying it cannot see the workspace or read files. But that
  sits in _its_ prompt, and the roster the expert reads describes _other_ people — so the expert
  knew it was blind itself and had no reason to think anybody else was. The roster now says it
  outright, and says what follows from it: a step that is really "go and look something up" —
  checking an installed version, confirming an API against the real package, reading what a file
  currently says — belongs to the assistant, which can simply do it. Specialists judge, design and
  review once the facts have been fetched.

  The planned-role chip also loses its trailing question mark. `reviewer?` was meant as "intended,
  not confirmed" and read as uncertainty about the name. The chips now sit behind a small `plan:`
  label, which says what they mean rather than asking anyone to decode punctuation.

## 0.48.5

### Patch Changes

- Drop the "Next: step N" line from the progress panel

  It was redundant and slightly misleading. The checkpoint list beside it already shows which step
  is open, and shows it more precisely — a filled ring for in progress, a dashed one for not
  started. Worse, it sat directly above the plan text, so it read as a description of that box
  rather than of the work.

  The box is labelled "The plan", which is what it holds.

## 0.48.4

### Patch Changes

- The programmer gets allocated too

  Reported from a real plan: the reviewer and the tester were named across four steps and the
  programmer nowhere, on a machine where all of them were assigned.

  The fault was in two instructions, both mine, and both the same shape. The expert was asked to
  allocate specialists "where another reader would genuinely change the outcome" — review framing
  throughout, down to "another pair of eyes", with a reviewer and a tester as its only examples. The
  programmer does not read, it produces, so a plan written to that instruction correctly never
  mentions it. And the assistant's own consult-without-being-asked list named the expert, reviewer,
  tester and librarian, with no bullet for the programmer at all — which is most of why the role
  never came up in the first place.

  Both now describe the two kinds of specialist separately: the readers, worth a step where another
  pair of eyes changes what happens, and the programmer, worth a step that is a self-contained piece
  of code with a spec clear enough to hand over. Bounded in both places — not for a two-line change,
  not where the spec is still moving, and what comes back is checked against the real file before it
  is applied.

## 0.48.3

### Patch Changes

- A plan's steps are its steps, not every bullet in the document

  Reported from a real plan: six numbered steps, one of them carrying five indented sub-points
  describing an architecture, followed by "Definition of done" and "Notes" sections that were also
  bullet lists. Every one of those lines was being read as a step, so a six-step plan became
  **seventeen checkpoints**.

  The visible half was a progress panel nobody could use. The serious half was quieter: the
  numbering is a contract — `plan_progress` takes a step number and the assistant is given those
  numbers in its prompt — and it had come apart. The assistant was being told step 5 was "ONE
  callback writes the store" while the plan the user approved said step 5 was "Review", so marking
  progress moved a row nobody meant.

  Two rules now decide what counts. Numbered items win outright, because somebody who numbered
  their steps has already said which things are steps and every bullet is then a sub-point or a
  trailing section. Failing that, only the shallowest indentation level counts, which keeps a
  bullet-written plan working while dropping its detail lines.

  **The panel also shows who the plan says should be involved.** A step naming a specialist —
  "Owner: reviewer", "ask the tester what would break this" — gets a faint dashed chip in that
  role's colour, read from the step and everything under it. It is drawn deliberately unlike the
  solid chip that records a consultation which actually happened: one is an intention a model
  wrote, the other is ground truth the host observed, and the second is only worth anything while
  it cannot be confused with the first.

## 0.48.2

### Patch Changes

- The expert allocates the specialists instead of only knowing about them

  Reported with a plan that was good and assigned nobody, on a machine where all four other roles
  were assigned. The expert had been told who was available and told not to name anyone who was
  not — so it named nobody at all and wrote a plan for the assistant working alone, down to "I'll
  show you the code before moving on" with a reviewer sitting right there.

  An instruction that only says what _not_ to do is satisfied by doing nothing. Asked for a plan,
  the expert is now asked to say which specialist belongs in which step, and to name the role in the
  step itself so the assistant knows when to consult and the user can see who is doing what.

  Bounded on purpose: only where another reader genuinely changes the outcome. A plan routing every
  step through the whole team is ceremony and stops being read, which is the opposite failure and
  just as easy to cause.

  The assistant is also told to consult a named specialist **while that step is the active one** —
  advice arriving after the work is a review nobody can act on without redoing it, and the progress
  panel attributes a consultation to whichever step was open when it happened, so a step worked in
  silence shows as nobody having helped with it.

## 0.48.1

### Patch Changes

- Agent team stops surveying the workspace before it consults the expert

  Reported with a screenshot: asked to build a small app, the assistant opened with "I'll start by
  understanding the workspace before proposing anything" and spent seven tool calls listing,
  reading and searching before any consultation happened.

  The instruction was live and the build was correct. The fault was its first step, which said to
  read "only what you need in order to ask a good question" — an open licence that the reported
  opening line is very nearly a quotation of. It is now a bound: one look at the workspace root and
  any file the user actually named, with surveying the codebase, searching the documentation index
  and hunting for skills all ruled out until the plan exists. The specialist cannot see any of that
  anyway, and it will say what it needs.

  It also names the failure in the model's own words, so a plan that sounds this reasonable is
  recognisable as the thing being ruled out.

## 0.48.0

### Minor Changes

- Specialists know who else is on the team, and who is not

  Reported from real use: a plan came back naming specialists that were never set up. The expert is
  the role most often asked for a plan and it had no idea who the team was, so it wrote the team it
  would have liked — "have the tester write cases, then the reviewer checks it" — and the assistant
  either spent a round trip being refused or quietly skipped that step. Either way the user approved
  a plan containing work that was never going to happen.

  Every consultation now carries the roster: who is available, and — the part that does the work —
  which roles are not, each with its reason, and a plain instruction not to give them work or write
  them into a plan. Listing only who is available reads as a suggestion; naming who is missing makes
  it an instruction.

  The assistant's own roster says the same thing, from the same `resolveTeam` result, so the two
  cannot disagree about who exists. A role that is assigned but whose profile has since gone is
  reported as unavailable _with that reason_, rather than as "not set up" — the user did set it up,
  and saying otherwise sends them to fix the wrong thing.

  **This holds whichever model is the expert.** The briefing is assembled above the branch that
  chooses between the Claude CLI and a provider profile, so both are handed identical text, and
  there is now a test reading the source to keep it that way — switching expert and quietly getting
  worse plans is the kind of regression nobody could point at.

## 0.47.0

### Minor Changes

- Plans have checkpoints, and Agent team starts by making one

  The plan a chat is given is now read as a numbered list of steps, and there is a **Progress**
  button beside **Set a plan** showing which are done, which is being worked, and which are still to
  come — with a chip for each specialist consulted along the way, in that role's colour.

  **The assistant can propose a plan, and the user approves it.** `update_plan` shows an ordinary
  approval prompt containing a diff of the plan you have against the one being proposed, so a plan
  drafted by the expert becomes yours by you agreeing to it. It can never be auto-approved: a plan
  exists to hold the assistant to work that was agreed, and an agent that could widen its own
  instructions and then point at them as authority is the one failure this feature must not have. It
  is withheld from scheduled runs entirely, for the same reason `schedule_prompt` is.

  **Agent team mode now plans before it does anything else.** With no plan set it asks the expert for
  one, proposes it, and waits — which is what an expert is worth asking before the work rather than
  after it. A question you can simply answer is still just answered.

  Two details worth knowing. Steps are identified by their wording rather than their position, so
  inserting a step above a finished one does not move "done" onto work nobody did — and rewording a
  step clears just that step. And a role chip records a consultation that actually happened while
  that step was active; the assistant says which step it is on, but it does not get to say who
  helped with it.

## 0.46.0

### Minor Changes

- Hold outgoing messages until the event stream is open

  Reported from a remote server running the build that had already fixed this on the server side:
  no light/dark control, an empty Agents tab, and a model list that loaded for ever without ever
  failing.

  The server was right — it registers the session before writing the stream's headers, and answers
  `409 No event stream open` to a message that has no stream. The client was posting into the gap.
  `connect()` starts the stream without waiting for it, so it resolves, the UI mounts, and its five
  startup requests go out at once. Measured against the published build on loopback: the stream
  opened 51ms later and the first request still lost the race. The 409 retry covered that for about
  two seconds; over a proxy on a remote server the stream can take longer, and then the requests are
  gone for good — `settings` among them, which is the message carrying the theme capability.

  Messages posted while no stream is open are now held and released in order when one opens, so
  there is no window to lose them in. This covers a mid-session drop as well as startup: clicking
  Refresh Models while the stream was down had the same ending.

## 0.45.0

### Minor Changes

- 6c972b3: The agent team, on both

  The Node host gets the same Agents tab, the same five roles and the same Agent
  team mode as the extension, rather than the cut-down expert it briefly had of its
  own. Claude is offered wherever it is actually installed — which the host used to
  rule out, true of a server and wrong of a laptop.

  Specialists can now look things up for themselves: each gets a short read-only
  loop, so the reviewer can open the file you changed and the librarian can search
  the skills, instead of knowing only what was pasted into the question.

  And advice about spending is given only where something is counting. Telling a
  model to ration consultations against a gateway nobody is metering made it ask
  fewer questions for no benefit at all.

## 0.44.0

### Minor Changes

- 140f0ad: Take the current user and credentials from your own Python functions

  For an environment whose own libraries are the only thing that knows who is
  logged in and where the passwords are.

      light-code --identity-tool whoami.py --credential-tool creds.py

  `whoami.py` defines `run() -> str` and settings, secrets and history are filed
  under whatever it returns. `creds.py` defines `run(name)` returning a string or a
  dict; a secret stored as `tool:<name>` is fetched from it on use instead of being
  kept on disk, and `tool:<name>#field` picks one field of a pair.

  The credential function is a source of secrets, not a tool the assistant can
  call: everything that needs one — the gateway key, a search cluster's username
  and password, a certificate passphrase, an MCP server's environment — already
  resolves through the same interface, and a tool the model called would put the
  password in the transcript.

  Both refuse rather than guess. A function returning None does not become a user
  called None; a credential missing the field you asked for names the fields it did
  return instead of answering with an empty string, because an empty password comes
  back from a gateway as "your credentials are wrong" and sends you to check
  something that was never sent.

  The startup banner prints the resolved user and which file secrets come from.

- 5481edd: Go through the proxy the rest of the machine goes through

  On a server whose egress is proxied, every other process reached the LLM gateway
  and Light Code alone hung. The cause was not the network: undici, which the HTTP
  client uses because Node's built-in fetch cannot present a client certificate,
  does not read HTTP_PROXY or HTTPS_PROXY. curl, wget, pip and python-requests do.
  So we were the one program dialling direct into a firewall that drops rather than
  refuses, and a dropped connection waits for the kernel.

  The Node host now honours HTTPS_PROXY, HTTP_PROXY, ALL_PROXY and NO_PROXY, with
  proxy credentials sent as a header and never written to a log. Loopback is never
  proxied. The startup banner prints which proxy is in use, since that is the line
  that would have answered the question in one look.

  Connections also fall back from IPv6 to IPv4 now, which is the other way a
  corporate network turns a connection into a hang rather than an error.

  The VS Code extension is unchanged: it has worked for a long time on machines
  that may have these variables set for other tools, and routing a directly
  reachable gateway through a proxy that has never seen it would be a new failure.

- Publish a search connection or MCP server to everyone

  An administrator can put an entry in the shared configuration and every user gets
  it, read-only, with its credentials resolved from the shared store rather than
  their own. The case this was built for is a search cluster's username and
  password: configured once, rather than by every person separately.

  The scope lives in the entry's key — `shared:team-search` is the administrator's,
  `team-search` is your own — so there is no separate list of what is shared to fall
  out of step, and a credential reference routes itself to the right file.

  A user's own configuration never gains a shared entry, so removing one centrally
  removes it everywhere rather than leaving a copy behind that nobody can edit.

  The control for choosing the scope is not in the interface yet; shared entries are
  written to the server's shared configuration file for now.

## 0.43.1

### Patch Changes

- Answer the first request a page makes

  The browser's event stream resolves as soon as its headers arrive, and the page
  sends its opening requests straight away — but the session behind the stream was
  built after those headers were written. The first message of every page load
  landed in that window and was answered "no event stream open".

  That is why the light/dark theme control had disappeared: the setting that says
  the browser picks its own theme rides on the settings reply, the request for it
  was refused, and nothing said so.

  The session is now ready before the stream is acknowledged, so there is no window
  to land in. A server that consults a provider profile as its expert also no longer
  probes for the Claude CLI on every panel open.

## 0.43.0

### Minor Changes

- afb9a1e: A smaller, steadier server

  The Node host now offers a deliberately smaller feature set than the extension.

  Excel, Outlook and the mail index are gone from it. Both attach over COM to an
  application running on somebody's desktop, which a service account has no route
  to, and a mailbox belongs to a person rather than to the account this process
  runs as. The Outlook tab is no longer listed rather than being present and
  explaining itself.

  The expert is now any provider profile you have already configured, chosen in
  Settings → Expert. There is no Claude CLI on a server, and the gateway answering
  the chat already has a stronger model behind it. Everything that existed to
  manage what the CLI charged — the per-task budget, the measured price, the
  savings panel, the keep-alive, the session resume — is not part of it. A spend
  cap over something nothing meters would look like protection without being any.

  None of this changes the VS Code extension, which keeps all of it.

## 0.42.0

### Minor Changes

- Give every Python tool the same environment variables

  A tool that reaches an internal system has to be told where it is and who is asking,
  and until now the only place to put that was the tool's own source — which lands in
  the workspace, gets committed, and has to be changed in every tool at once.

  Settings → Python now has an Environment variables list. Whatever is declared there is
  applied to every Python tool, every time one runs. A value can be marked secret, in
  which case it is kept in secret storage and never written to the config file.

  Saving restarts the worker, so a change applies to the next call rather than the next
  window. A variable marked secret with nothing stored behind it is named in the tab,
  instead of surfacing later as a credential error inside somebody's tool.

## 0.41.0

### Minor Changes

- `create_collector_tool` and `check_collector`, because a collector was being written as an
  ordinary Python tool and only failing at sync time.

  The model had the contract in its prompt and still reached for `create_python_tool`, which is the
  same failure this project already fixed one level up — a capability that has to be inferred is one
  that sometimes is not. So the contract gets a tool whose name is the job, and that tool **runs
  what it wrote** before saving it: the wrong shape is refused at creation, with the real error, not
  discovered by an unattended sync days later and attributed to the dataset.

  `check_collector` does the same for a tool that already exists — it runs it, says what came back
  in the terms the contract is written in, and shows the shape it should have returned. It changes
  nothing; fixing is an ordinary `update_python_tool` edit.

  Clear on a dataset was also disabled whenever no records had been collected — which is exactly
  when a failing sync leaves you wanting it. Clicking it did nothing and said nothing.

## 0.40.1

### Patch Changes

- `--allow-host` and `--allow-origin` were accepted but missing from `--help`, and `--bind` did not
  mention that a wildcard bind answers to the machine's own names.

## 0.40.0

### Minor Changes

- `--bind 0.0.0.0` now actually works from another machine.

  The allowed-host list was derived from the bind address, and `0.0.0.0` is not a name anybody
  browses to — so a public bind answered only to `localhost`, refusing the machine's own hostname,
  its LAN address, and even `127.0.0.1` with a 421. Measured against the running server. It now
  derives from what the machine _is_: loopback, its hostname, and each external address. A foreign
  domain is still refused, which is the whole point of checking Host at all.

  `--allow-host` and `--allow-origin` (both repeatable) declare anything not derivable — a reverse
  proxy, a container alias, or the app embedding this in an iframe.

## 0.39.1

### Patch Changes

- `--no-token` told you to paste a link within ten seconds that had no token in it.

  The launch message was unconditional, so in no-token mode it printed a URL ending in a bare `#t=`
  and a deadline for a mechanism that was not running — the exact flaw this file already records for
  shared mode, arriving through a different door. It now prints the plain URL and says there is no
  time limit, and the browser is opened at that URL rather than one with a dangling fragment.

## 0.39.0

### Minor Changes

- `--no-token` serves without the launch-link exchange.

  Requested, for running locally without friction. It turns off the bearer token, which is what
  stops another _process_ on the machine from driving the agent — a gap Light Code already declines
  to guarantee against, so this narrows it rather than opening a new category. It does **not** turn
  off `Origin` and `Host` enforcement, which is what actually stops a page open in another tab from
  posting to 127.0.0.1, and stops DNS rebinding. Verified against a running server with a raw
  socket, because `fetch` rewrites the `Host` header and testing it that way measures nothing.

  A flag rather than a deletion, because the failure is silent and remote in time from the choice —
  so the banner says it on every start, not only when the flag is typed.

## 0.38.1

### Patch Changes

- A configured virtualenv was erased whenever Python settings were saved.

  The Python tab collected `venvPath` and the panel never put it in the message — so the field had
  never worked — and the host wrote the whole `python` block from what arrived, which erased
  whatever was in config. Saving anything at all from that tab lost the setting. Both halves are
  fixed: every field is sent, empty included, and the host merges rather than replaces. A field the
  form does not send is kept; a field it sends empty is removed. `interpreterPath` is now editable
  there too.

  Collectors are also more robust. The contract only reached the model once a dataset existed —
  backwards, since you need it to write the _first_ one — and it now arrives whenever tools can be
  written, with a worked example. The parser accepts every shape with one sensible reading (a list
  under any obvious noun, a lone dict, JSON returned as a string, `key` for `id`, a timestamp in
  seconds) and refuses the rest by name, quoting the keys the offending item actually had.

## 0.38.0

### Minor Changes

- A Python tool can call other Python tools and MCP tools.

  `import light_code` then `light_code.call_tool("py__other", x=1)`, or an MCP tool by its namespaced
  name. The reachable set is exactly that — deliberately. A tool body is model-authored, which §13
  calls the sharpest surface in the project, so approving one tool must not silently grant command
  execution, file editing, or the ability to author the next tool. Everything dangerous is excluded
  by construction rather than by a list somebody must remember to extend, and each nested call still
  goes through the ordinary approval gate, naming the tool that is asking.

  Absent in an unattended scheduled run, where nobody is there to approve one, and capped at four
  levels so a tool calling itself fails with a sentence rather than consuming the worker.

## 0.37.3

### Patch Changes

- The collector picker did not see a tool that had just been added.

  `postTools` was pushed on every way the catalogue can change — a Python tool created, an MCP server
  connecting, `tools/list_changed` — and `postDatasetStatus` was not, so a collector written for a
  dataset was missing from the list that exists to choose it. It follows the same triggers now, and
  both the Tools tab and the collector picker have an explicit Refresh for what a push cannot cover:
  a tool file edited outside the editor, and the ordinary need to confirm rather than assume.

## 0.37.2

### Patch Changes

- `light-code --version` works, and the banner names it.

  It was not a known flag — and because unknown flags are rejected rather than ignored, asking for
  the version _failed_. That is the wrong way round for the one question people ask when something
  else has already gone wrong, and this project has already been bitten by a stale `npx` cache
  serving a build that predated `--server`. `--version` and `-v` are answered before the
  unknown-flag check, so they work even on a copy too old to understand the rest of the command
  line, and the version now appears in the startup banner and in the unknown-flag error too — which
  is where a stale copy actually shows itself.

## 0.37.1

### Patch Changes

- A dataset can be pointed at a vector store, the way indexed mail can.

  `storeId` was in the schema and honoured by the sync from the start, but there was no way to set
  it — so every dataset went to the default with no way to say otherwise. Each one now has its own
  picker, per dataset rather than one setting for all of them: unlike mail there can be several at
  once with different answers, and a corpus you collected yourself is often the one you least want
  on a cluster your team shares.

## 0.37.0

### Minor Changes

- The launch link's ten seconds is configurable, and a lapsed one no longer costs a restart.

  `--handoff-seconds <n>` raises the window (default 10, max 600). Ten suits a browser that opens
  itself and is far too short when the URL has to be carried by hand. And if it does lapse, a fresh
  link is printed to the terminal rather than leaving the only way back as stopping the server and
  losing whatever was running — it goes to the terminal the first one was printed to, so it reaches
  nobody it had not already reached. A token that does not _match_ still gets nothing.

  Adds a `header` auth type, for a gateway that authenticates on a header it expects rather than on
  an API key. Several headers, each with an optional prefix. Values are references, never literals:
  typed in, they go to secure storage and the profile keeps a pointer, because a profile lives in
  the config file and a credential must not; written as `env:API_TOKEN`, the credential stays
  wherever the launching process put it.

## 0.36.1

### Patch Changes

- The collector picker listed only built-in tools, and it now searches.

  It filtered on the tool's permission group, and a Python tool is registered as `command` because
  it runs code — so `read` held nothing but the built-in readers. Selected by what a tool _is_ now:
  the `py__` prefix, or the MCP group. The picker has a search box and groups Python tools above
  MCP ones, since forty tools from a server would otherwise bury your own collector.

  The schedule is a number and a unit rather than five fixed choices, so "every 90 minutes" and
  "every 3 days" are both sayable, with "only when I ask" as a separate checkbox. And a failed sync
  is now shown as a failure — coloured, dated, and saying the records are no longer being kept
  current — rather than as another line of grey text beside an unchanged record count.

## 0.36.0

### Minor Changes

- Custom data: corpora you collect yourself, in a tab of their own.

  The data most worth the assistant knowing is rarely on disk — it is in a ticketing system, a wiki,
  a database, an internal API, reachable only through something that knows how your organisation
  authenticates. So point at a tool that returns records and Light Code does the rest: embedding
  them, keeping them current, and searching them with `search_data`.

  The collector is an ordinary Python tool **or an MCP tool you already have** — one function
  signature rather than a connector per system. You do not have to write it: the assistant has the
  contract in its prompt and will offer one for you to approve.

  Each dataset has its own schedule, including "only when I ask" — which is the default for a new
  one and the right answer for a source that is expensive or only changes when somebody does
  something. Clear, rebuild, a retention window, a progress bar with Stop, and a trial search are
  all there. A collector that returns everything each run does not duplicate the corpus and does not
  re-embed what has not changed, which is what makes the simple collector the right one to write.

## 0.35.0

### Minor Changes

- A token-fetching script is configured in the Providers tab, not by hand-editing a config file.

  "Token from a script" in the authentication picker: point at a `.py` file, optionally name the
  interpreter and any arguments, and Test Connection runs it and reports what came back. Advanced
  fields cover JSON output, expiry and headers.

  The form is a shape over the same `tokenCommand` it always wrote — the mode is derived from the
  stored argv rather than remembered separately, so a hand-written `python -c "..."` opens as raw
  argv and saves back unchanged rather than being rewritten into something the friendly form can
  represent. On a shared server a personal profile cannot configure one: it would run as the
  account the server runs as.

## 0.34.0

### Minor Changes

- Three changes for a Node host launched by another application.

  Python works against a bare interpreter: with no uv and no virtualenv it uses an ambient Python as
  it is, which is the point when the environment that launched it already has the internal libraries
  the tools import. It installs and removes nothing there — that environment belongs to whatever
  started it — and says so rather than leaving it to be discovered by a failing import.

  An API key may be written as `env:API_TOKEN`, read from the process environment on every request
  and never stored. And because a parent cannot change a running child's environment, a profile can
  instead fetch its own token by running a command — whatever library already does the gateway's auth
  — refreshed before expiry, shared across concurrent requests, and checked before a stream opens.

## 0.33.0

### Minor Changes

- The Node host runs on Node 17 and newer, down from 20.

  Nothing Light Code writes needed a current runtime — the newest API anywhere in core is
  `structuredClone`, which arrived in Node 17.0 exactly. What did was the dependency floor: undici 8
  declares Node 22, env-paths 4 declares 20, and the MCP SDK declares 18. The first two are pinned
  to versions that support 17; the SDK's floor is about the web globals Node 18 promoted, so the CLI
  supplies those from Node's own modules and from undici before anything else loads, and says so in
  the banner when it has. On Node 18 and above it does nothing at all.

## 0.32.0

### Minor Changes

- Settings reorganised. Outlook mail indexing has its own tab, with folders picked from a tree of
  your real mailbox instead of typed, an include-subfolders option, a progress bar and a Stop button.
  Tool documentation indexing moved from MCP to Tools, so each index has exactly one place. Team
  skills moved to the top of the Skills tab and its buttons are named for what they do.

  The assistant now checks this workspace's skills before it plans or answers, and only searches
  team skills when asked.

  Fixed: the team index alias could not be saved because the button was labelled "Save embedder" and
  sat several fields away. It has its own Save beside it now.

## 0.31.2

### Patch Changes

- Mail folders are added one at a time with an Add button that checks the folder exists in Outlook
  first, and lists what has been added below with a remove button on each. A mistyped folder is
  refused immediately, with near matches offered, rather than being accepted and quietly indexing
  nothing.

  Folder paths now accept either slash and do not need the mailbox name, so Inbox\Alerts works.
  Previously only the full store-rooted backslash form resolved, which meant the examples the
  product itself showed matched nothing.

  Fixed: the team index alias could only be attached after saving, but the Attach button appeared as
  soon as you typed one - clicking it said to set an alias you had just set. It is now disabled until
  saved, and says why.

## 0.31.1

### Patch Changes

- Excel: finds every running Excel, not just one. A workbook opened from mail, in Protected View, or
  in a second Excel window lives in a separate process and was previously invisible - asking about a
  spreadsheet on screen could be answered with "not open".

  Excel: survives being busy. While a cell is open for editing Excel refuses every automation call;
  that is now retried briefly, and if it persists the message says a cell is being edited and to
  press Escape, rather than showing a raw COM error.

  New: excel_diagnose reports why Excel tools are failing - how many instances are running, which
  can be reached, whether one is busy, and whether macros are accessible.

  The vector store for indexed mail can now be chosen in Settings instead of only in the config file.

## 0.31.0

### Minor Changes

- Mail indexing. Point it at Outlook folders and it keeps them indexed automatically, so you can
  ask "any alerts in the last six hours", "does this one happen every day around the same time" and
  "was a similar one sent last week on the same day". Times and subjects are kept exactly, so those
  answers are counted rather than estimated. Retention is in months and pruning is a button. The
  assistant can open a message in Outlook when you ask. Off by default, Windows only.

  Team skills. Publish your skills to a shared collection and search what colleagues have taught
  theirs. Writing a skill whose name a colleague already uses now tells you, and says who, without
  stopping you.

  Schedule a prompt from the chat: describe the job, tick which tools it may use from a filterable
  list, set the cadence in a form, then approve the whole thing before it is created.

  Forms gained a multi-select field with a search box, for picking from long lists.

- e5b2048: Team-wide codebase search. Set a team index alias in Settings -> Search and everyone on the team
  can search each other's indexed projects with search_codebase scope:"team", while still writing to
  their own index. Results from someone else are marked as not being in your workspace, checked
  against the disk rather than assumed, so the assistant does not try to open files that are not
  there. An existing index can be attached to the alias without re-indexing.

  Each kind of corpus can now go to a different vector store, so team code can live in a shared
  cluster while other indexes stay local.

  Fixed: opening an older conversation now scrolls to the newest message instead of the oldest, and
  the reply follows as it streams unless you have scrolled up.

  Fixed: create_python_tool was hidden behind the tool dispatcher, so asking for a tool sometimes
  produced a plain .py file in the workspace root instead. It is always offered now.

## 0.30.1

### Patch Changes

- Fixed "not permitted" when reading a file from a network share. Windows often refuses to _resolve_
  a path on a share even where reading it is allowed, and that refusal was escaping as a raw error
  instead of asking whether the folder could be read. You now get the usual prompt, and the folder
  can be allowed permanently under Settings -> Approvals -> Folders it may read.

## 0.30.0

### Minor Changes

- Excel: fixed "there is no open session" being reported while a workbook was open. Excel does not
  reliably register its Application object with Windows, so a running Excel is now found through the
  open workbook instead. A failed connection also says which cause is likely rather than always
  telling you to open Excel first.

  New: `excel_open_workbook` opens a workbook by full path, starting Excel if it is not running. It
  opens read-only and with macros disabled, so investigating a file changes nothing and runs nothing.

## 0.29.0

### Minor Changes

- Excel: tracing a cell now follows blocks rather than individual cells, so investigating a formula
  over a large range finishes in about a second instead of timing out. A range feeding a formula is
  summarised — how many cells, how many numeric, and which cells are in error by address — which is
  usually the answer being looked for. Cross-sheet range references are followed too; previously only
  single-cell cross-sheet references were.

## 0.28.0

### Minor Changes

- Every tool can have its own timeout, and every tool is actually held to one.

  Settings → Tools now has a timeout box on each tool's row — built-in, MCP, Python, Excel and
  Outlook alike. It shows the number that will actually apply, and colours it only when that number
  came from the tool itself, so "120 because the server says so" and "120 because I set it here" are
  visibly different states.

  The limit is enforced in the agent loop rather than by each kind of tool. That is what makes it
  universal: a built-in tool had no timeout at all before, and anything added later would have had
  none either. It **aborts the tool's signal** rather than just giving up on the wait — walking away
  leaves ripgrep still scanning and the command still writing files — and what cannot be cancelled
  is at least bounded, with a result that says the work has not been undone rather than implying it
  has.

  Resolution is most-specific-first: the tool's own limit, then its server's, then the global one.
  An MCP tool's limit stays inside its server's entry, where a config pasted from another client
  puts it; everything else goes to a single store. One box either way.

## 0.27.0

### Minor Changes

- Excel reads stop timing out, and one timeout setting covers every tool.

  Reading a range asked each cell for its address, text, formula and value — four cross-process
  calls per cell. Measured against a real workbook: 400 cells took 2.2 seconds, while fetching the
  same block as array properties took 7 milliseconds. **315 times slower**, and at the cell cap it
  ran past the timeout entirely. It was reported as Excel timing out and "might be busy"; Excel was
  neither, it was being asked eight thousand questions one at a time. 720 cells now take 197ms.

  `Text` — the formatted string you see in the cell — has no array equivalent, so it is still read
  per cell for a small range and derived from the value beyond one. The result says which happened,
  because a currency column quietly losing its currency is worth being told about rather than
  noticing later.

  There is also now a single **tool timeout** in Settings → Tools, applying to MCP servers, Python
  tools and the Excel and Outlook tools alike, and to anything added later. It is a fallback: a
  timeout set on a particular tool or server still wins. "Everything on this machine is slow" is a
  property of the environment rather than of any one tool, and until now the only way to say it was
  to set the same number in three separate places.

## 0.26.0

### Minor Changes

- The browser UI can be told to be dark, rather than only inferring it.

  Dark mode existed and followed `prefers-color-scheme` — which follows the **browser's** appearance
  setting, not the operating system's. A corporate Edge pinned to light therefore shows a light UI
  on a dark Windows, with no way to change it and no clue why. Reported from exactly that situation.

  Appearance now offers System, Light and Dark in the browser, remembered in config and mirrored to
  local storage so a reload paints correctly on the first frame instead of flashing light while the
  connection opens. The choice is absent inside VS Code, where the editor's theme is the answer and
  a second control would fight it.

  Fixing it turned up the recurring fault again: `settings` was constructed in two places and they
  had already drifted, so the theme was written to disk and reported back as unset. There is one
  constructor now, as there is for host capabilities and the expert message.

## 0.25.0

### Minor Changes

- The Node host catches up with the extension, and two role gaps close.

  Everything built this week reaches the browser through shared core, but three things needed the
  host itself.

  **A report is shown, not pointed at.** `openDocument` said the content was "available in the task
  history" — which for a report written by an unattended run told the user it existed somewhere they
  could not reach. The host now shows the document, and can open a report by path, which is the
  whole point of writing it to a file.

  **Two messages defaulted to the wrong role on a shared server.** The verb rule catches
  `set*`/`save*`/`delete*` and lets everything else through, so `openStandingSkill` slipped past it
  — and on a shared server there is one workspace, so a skill marked `always: true` is prose
  injected into _every_ user's prompt on every request. That is what the review queue exists for.
  `measureExpertCost` slipped past too, spending the server's credit on two real consultations,
  while `clearExpertPricing` was already admin — the two exactly the wrong way round. Both are
  administrator-only now, and each is pinned by a test rather than left to the net.

## 0.24.0

### Minor Changes

- Per-project settings can now actually be set, not only hand-edited.

  The previous release added the mechanism and nothing that could reach it — which from the outside
  is the same as not having it. Each search connection now has a **Use in this project** button
  beside **Use in chat**, and the Search tab shows what this project has chosen for itself with a
  way to go back to your defaults.

  Two buttons rather than a button and a checkbox: "use this" and "use this here" are two different
  acts, and a checkbox that silently changes what a neighbouring button does is the kind of control
  people get wrong once and then distrust.

  What this project has overridden is listed rather than implied. A value that quietly differs here
  from everywhere else, with nothing saying so, leaves someone wondering why the same product
  behaves differently in two folders — and a setting that cannot be seen cannot be undone.

## 0.23.0

### Minor Changes

- 6c193e2: Settings can differ per project, without a repository being able to set them.

  Opening a second codebase on one machine meant it shared the first one's vector store, model,
  Python environment and read roots. Those are user-scope-only under invariant 5 — but that rule is
  about **who writes a value**, not about whether it may vary by project. `approvals` has always
  made exactly that split: scoped per workspace, stored user-side, keyed by path. This generalises
  it.

  A project may now differ on: which model answers, which model writes tool source, which vector
  store it indexes into, its mode, its step cap, its documentation index, its embedder index name,
  its Python paths, its read roots and `@` exclusions, and its skill folders. Everything else —
  provider list, credentials, TLS, the Office toggles, the expert — stays machine-wide, deliberately,
  and the list is an allow list so a key added later defaults to global rather than silently gaining
  a dimension nobody designed.

  **Schedules are now bound to the project they were written in.** They were a single global list,
  so a schedule written against one codebase fired against whichever happened to be open — running
  its prompt, with its granted tools, against the wrong repository. For a schedule granted editing
  that is not a scoping gap but a hazard. Schedules written before this keep firing anywhere, since
  silently binding them to whatever was open at upgrade time would have stopped them with no
  explanation.

- Scheduled runs write reports that survive the notification, and cannot run twice at once.

  A run that produced findings put them in a notification and an in-memory document. Both are gone
  by morning — which is precisely when an unattended run gets read — so the report now goes to a
  file, the toast offers to open that file, and the run log in the Schedules tab keeps a **Report**
  button pointing at it. Unattended runs are also told to use it: put the findings in `details` as
  Markdown, and make the one-line message say what happened rather than that something happened,
  because that line is all that appears on screen.

  **A schedule can no longer run twice because two windows are open.** Each window has its own
  timer and its own view of a schedule being due, so on one project both would run it, at the same
  moment, against the same files. A run now claims its schedule first, with a file created
  exclusively — one atomic filesystem operation, so two windows racing cannot both win. A claim
  left behind by a window that crashed is taken over after an hour: a nightly job that stops
  silently for ever is a worse failure than an occasional double run. Pressing Run by hand is never
  blocked, since that is an instruction from someone who can see what they are doing.

## 0.22.0

### Minor Changes

- A timeout per MCP tool, not just per server.

  A server's timeout is one number for everything it exposes, which is the wrong shape for the
  usual server: twenty quick lookups and one report that takes four minutes. Raising the
  server-wide limit to suit the slow one means a genuinely hung quick call now hangs for four
  minutes too — the limit stops doing the job it was there for.

  Each tool in the MCP tab has its own box beside its Always/Ask/Never control. Blank means the
  server's timeout, which means nothing changes unless you set one. Most specific wins: the
  tool's own limit, then the server's, then the SDK's default.

  Keyed by the bare tool name, matching `disabledTools`, so both halves of a server's per-tool
  configuration are keyed the same way and a namespaced name pasted in does not silently fail to
  match. The value is committed on blur rather than per keystroke — typing "120" would otherwise
  save 1, then 12, then 120, and the middle ones are real settings that briefly applied.

## 0.21.0

### Minor Changes

- Emails keep their colours.

  `MailItem.Body` is the plain-text rendering and discards every bit of formatting — which in work
  email is frequently the message itself. The red line is the failure, the highlighted cell is the
  one that changed, the struck-through row is the one to ignore. Flattened, they all read the same
  and there is no way to tell which one the sender was pointing at.

  Handing over the HTML instead would have been worse: an Outlook body is thousands of tokens of
  conditional comments, `mso-` declarations and nested layout tables, and the text would drown in
  it. So the text is extracted as text and formatting is added back **only where it departs from
  the default** — `[red: FAILED]`, `[highlight yellow: 42]`, bold, struck through. An ordinary
  message reads exactly as it did before; one that used colour to mean something now says so, and
  the colours used are listed once at the top so the notation explains itself.

  Colours are named rather than left as hex, matched on the worst channel rather than summed
  distance — the first version called a brown "grey", and naming a colour something it plainly is
  not defeats the point.

## 0.20.3

### Patch Changes

- Outlook folder listing no longer times out on a corporate mailbox, and separate reindex buttons.

  Reported from real use: `outlook_folders` failed twice, and the assistant confidently
  explained that Outlook must be showing a dialog — which it was not. The cause was the previous
  release's recursive walk reading each folder's item count. On a cached mailbox that is instant;
  on Exchange in online mode it is a server round trip _per folder_, and a few hundred folders
  runs past the timeout. Counts are now opt-in, the walk goes two levels by default, and it is
  capped and says so when it truncates.

  The timeout message offered a guess as fact. It now lists causes in order of likelihood, leads
  with the one that actually happened, and tells the assistant not to claim a dialog is open
  unless the user can see one. A confident wrong diagnosis costs someone a search as well as the
  failure.

  Tools and skills can also be reindexed separately, from where each of them changes: the Skills
  tab reindexes skills, the MCP tab reindexes tool documentation, and the Search tab does either
  or both. A partial run sweeps only its own kind — without that, reindexing tools would have
  deleted every skill in the store, silently.

## 0.20.2

### Patch Changes

- The expert budget is in the header in every mode, not only Junior.

  `ask_expert` is in the read group, so Code mode can consult and can spend — but the ceiling
  appeared only in Junior mode, or elsewhere once money had already gone. That was the wrong way
  round: it was hidden precisely while it was still worth setting, and became visible only after
  the first consultation had run under whatever default happened to apply.

  It starts from the limit saved in the Expert tab, and changing it in the header saves it as the
  new default, so the two agree rather than drifting.

## 0.20.1

### Patch Changes

- Telling the assistant which VBA line fails now actually helps it.

  `excel_read_macro` returned an unnumbered blob, so "it fails on line 47" meant the model had
  to count lines — which it does badly, and being confidently wrong about _which_ line failed is
  worse than not knowing. The source comes back numbered, in the VBA editor's own numbering, and
  `aroundLine` shows that part of the module with the line marked. A line past the end of the
  module says so, because that usually means the failure is in a different one.

  `excel_check_macro` takes `aroundLine` too: it quotes the line back — so a numbering mismatch
  is visible at once — and lists findings nearest it first. Ranked rather than filtered, because
  the cause is often nowhere near the symptom: a swallowed error thirty lines earlier is exactly
  the sort of thing that makes a later line fail quietly.

## 0.20.0

### Minor Changes

- VBA debugging, with nothing changed unless you approve it.

  `excel_check_macro` reads a module for the faults visible without running it — missing
  `Option Explicit`, an `On Error Resume Next` that never gets turned off, unclosed blocks,
  error handlers jumping to labels that do not exist, and references to sheets the workbook no
  longer has. It changes nothing and reports _every_ fault it finds rather than stopping at the
  first, which is what running does. A renamed tab is the commonest way a working macro starts
  failing, and VBA's own error for it — "subscript out of range" — names nothing at all.

  `excel_evaluate` works out what a formula would return, in the workbook's own context, without
  writing it into any cell. Testing a fix by putting it in a spare cell is a modification nobody
  asked for.

  `excel_run_macro` executes a macro and reports its result or the VBA error, and can snapshot a
  range before and after to show exactly which cells moved. It always asks first — no
  auto-approve setting reaches it, and it is never available to a scheduled run — and the prompt
  shows **the source that will actually run**, not the macro's name, because "run DoTheThing"
  tells you nothing about what you are agreeing to.

  What this cannot do, stated plainly: COM cannot drive the VBA debugger, so there are no
  breakpoints, no stepping, and no reading of locals while stopped.

  Two faults found by running it against real Excel rather than reasoning about it. An Excel
  error value arrives over COM as a signed integer — `#N/A` is -2146826246 — which reads as a
  number a formula produced; those are translated back now. And with the Trust Center setting
  off, `VBProject` returns null rather than throwing, so every caller was reporting "this
  workbook contains no VBA modules" when the truth was that access was blocked. It now names
  the exact setting to change.

## 0.19.0

### Minor Changes

- Tool calls say what they are for, and the standing-instructions skill has a home in the UI.

  The transcript showed a bare tool name and nothing else — a list of verbs with no account of
  what any of them was for. Assistant text alongside a tool call would have carried that, but
  most models emit none, and asking for prose beforehand fails in exactly the cases where it
  matters. Every tool now advertises an optional `why`: one sentence, shown beside the name in
  the collapsed row. It is added in one place so built-ins, MCP servers and Python tools all
  get it identically, and stripped before the tool runs, so a server never sees a property it
  did not declare.

  A side effect worth knowing: `why` is a fixed cost per _advertised_ tool, so hiding tools now
  saves that cost too and the dispatcher pays for itself on smaller catalogues than before.
  The test that measured the old break-even records the change rather than being re-baselined.

  The `always: true` skill shipped without any way to see or create one, which made a feature
  paid for on every request invisible and hand-edit-only. The Skills tab now names the skill
  that is included in every session, or offers to create it from a template with the frontmatter
  already correct.

## 0.18.1

### Patch Changes

- Outlook: sub-folders are listable, and "the last two hours" is one argument.

  Folder listing stopped at the top level, so a message filed under `Inbox\Projects\Acme` was
  reachable by path but impossible to _discover_ — the tool could already walk a nested path,
  nothing would ever show you one existed. It now walks the tree, indented by depth, with the
  full path on every line, because a nested name on its own is not something you can pass back.

  `outlook_search` takes `withinMinutes`, which is how people actually ask: 50 for the last
  fifty minutes, 120 for two hours. It is computed against this machine's clock — the clock
  Outlook stamped the mail with — and wins over an absolute `since` when both are given.

## 0.18.0

### Minor Changes

- Excel and Outlook, opt-in and off by default.

  The assistant can attach to the Office applications **already running** on this machine —
  not to a file on disk, which is the point: the question people have is about the workbook
  they are looking at, with unsaved edits, mid-investigation.

  Excel: list the open workbooks, read cells with their values and formulas, read or replace
  VBA modules, and **trace a cell back to what produces it** — following the formula chain
  across sheets until it reaches raw input, which is how you find the cell that is actually
  zero behind a `#DIV/0!` three sheets away.

  Outlook: search and read mail. Read-only — nothing can send, reply, delete or move.

  Windows only, because it uses COM to attach to a live application and that exists nowhere
  else; the tools are absent on other platforms rather than present and failing. Nothing is
  started, spawned or read until one of the two toggles is switched on in Settings → Tools,
  and neither can be enabled by a workspace: the setting is user-scope only, since a
  repository able to set it would read your mail the moment you opened the folder.

  Neither will _launch_ an application that is closed. Starting Outlook from COM takes a
  minute and can put a profile dialog on screen where nobody is expecting one, so it says to
  open it instead. Replacing a macro always asks and shows the code — it is code that runs on
  your machine as you — and the workbook is left unsaved so you can run it before keeping it.

## 0.17.0

### Minor Changes

- Five fixes from daily use, and three things that were missing.

  **The `@` picker was asking the wrong question.** A glob's `*` does not cross a path
  separator, so typing `src/api` matched almost nothing — the picker went emptiest exactly
  when you were being most specific. It now globs the last segment and judges the whole path
  in code, matching letters in order rather than as a contiguous run, so `mrank` finds
  `mentionRanking.ts`.

  **The mention highlight moved out of the input.** Painting colour inside the box meant two
  independently laid-out layers over each other, and they stopped agreeing: the caret sat
  behind the last character typed. Mentions are listed as chips under the message instead —
  nothing there can touch the caret, and a long prompt's attachments are still countable at
  a glance.

  **A skill added by hand appears immediately.** The watcher could not watch a folder that
  did not exist yet, which is exactly the moment a first skill is added; the parent is
  watched too now.

  **The expert budget set from the chat header is kept.** It expired with the conversation,
  which read as the setting being forgotten.

  **Editing MCP servers as JSON works, and gained a timeout.** Unknown keys were silently
  dropped, so a pasted `timeout` vanished and the save appeared to do nothing. There is now a
  real per-server timeout — in the form and in the config — and anything else dropped is
  reported rather than discarded in silence.

  **Junior mode consults on its own.** The guidance said "consult once, at the start", which
  a capable model reads as permission to decide it does not need to. Consulting is now the
  default action with the exceptions named, so the mode stops behaving like Code mode with a
  larger bill.

  **`recall_expert_advice`** returns advice already given in this task, free, so a plan lost
  to an error is recovered rather than bought twice.

  **A skill marked `always: true` in its frontmatter goes into every session in full** — the
  standing instructions a workspace wants followed without being asked.

  **`list_files` and `search_files` can reach ignored folders.** Both go through ripgrep,
  which honours `.gitignore`, so `.venv` came back empty with no hint that a rule had been
  applied. `includeIgnored` reaches in, and an empty result now says why it might be empty.

## 0.16.0

### Minor Changes

- The Expert tab shows what Junior mode has avoided — today, over thirty days, and all time.

  Every figure is a floor rather than an estimate, and the panel says so. Two things are
  counted, both priced from the measurement taken on this machine rather than from published
  rates: turns the cheap model handled alone, each priced at the cheapest an expert turn can
  possibly be, and cold starts that resuming a live session avoided.

  What is deliberately not counted is what the strong model would have charged to do the work
  itself — nothing can know that, so no multiplier is applied. The working is on the page,
  because a number about money whose derivation is hidden is one nobody can check.

  Before a consultation has been priced the panel shows a dash, not a zero: with nothing
  measured the honest answer is "unknown", where zero would read as "this saved you nothing".

## 0.15.0

### Minor Changes

- Scheduled runs can find out what exists, and whether they may use it.

  A schedule's tools are an allowlist, which left an unattended run unable to look anything up.
  Looking things up is
  now always available: searching the documentation, the dispatcher itself, and re-reading a
  result this same run had truncated. None of those reaches the workspace, the network or a
  process, so nothing is widened by it — the inner call a dispatched tool stands for is still
  checked against the allowlist exactly as if it had been named.

  A search result for a tool the run may not call now says so, rather than leaving it to find
  out by being refused. It can report what it needed and who should tick it.

  Schedules can also search for skills, unless the schedule named a specific set — in which
  case listing them is how that choice is honoured.

## 0.14.0

### Minor Changes

- A form the assistant can ask with, and the config file no longer corrupts.

  The assistant can now ask for structured input instead of a sentence: string, number, yes/no
  and one-of-a-set fields, rendered as ordinary controls in the transcript. The turn continues
  with the answers, so it does not have to describe four values in prose and read them back out
  of prose — the step where the wrong value looks exactly like the right one. Available to
  anything the assistant is doing, not only to skills, and it grants nothing: acting on what it
  learns still goes through approval.

  **Settings could be destroyed by an ordinary save.** The config file was written straight over
  itself and read-modify-written without serialising, so two saves at once could lose one of them
  or leave the file half-written — after which every read failed and the provider, the approvals
  and the expert all appeared to vanish at once, repairable only by editing JSON by hand. Writes
  are now atomic, saves are serialised, and a file that will not parse is restored from the last
  good copy with the damaged one kept beside it.

  Skills kept as a folder with `SKILL.md` inside — the layout Claude uses — are now loaded, where
  before a whole folder of them was invisible with no error to notice.

  The `@` picker asked the file index for thirty matches and showed those thirty, so in a large
  repository the truncation decided what you saw rather than the query. It now searches widely and
  ranks: a file named for what you typed comes before files merely inside a folder of that name.
  Mentions are also coloured in the composer, so the attachments in a long prompt can be counted
  at a glance.

  Approvals are found whatever case the workspace path arrives in, so "always allow" is no longer
  forgotten between sessions on Windows.

## 0.13.0

### Minor Changes

- Tools are found on their own again, and three things from daily use that read as breakage.

  The dispatcher defaults to on, but two checks still tested the old default directly. Tools were
  hidden from the prompt by one code path while the documentation index was never built by another,
  so searching for a tool could only match names — which is what "I have to tell it which tool to
  use" looks like from the outside. The Tools tab reported the dispatcher off at the same time,
  which is how the two halves managed to disagree unnoticed.

  The `@` picker listed every file in `.venv`. Naming one folder to exclude silently turned off
  every folder already hidden in the editor's own settings, because an explicit exclude replaces
  that list rather than adding to it. There is now a folder list of its own, defaulting to the usual
  build and virtualenv folders.

  A skill added by hand did not appear until the panel was reopened. The skill folders are watched
  now.

  Tool documentation can be reindexed from the MCP tab, where you are when you add a server, rather
  than only from Settings → Search.

## 0.12.2

### Patch Changes

- The cost measurement now checks that its second sample actually resumed.

  If the Claude CLI returns no session id, the resume is silently skipped and both samples are cold
  starts — reported as "cold" and "resumed" with a ratio read off them. That is worse than no
  measurement, because the conclusion drawn from it is that caching saves nothing here, which is
  exactly wrong.

  It records whether the resume happened and says so plainly when it did not, rather than presenting
  two cold starts as a comparison.

## 0.12.1

### Patch Changes

- The measured consultation price now actually appears in the Expert tab.

  The measurement was working — the log said so and the value was saved — but the panel showed
  nothing. The message reached the browser and was then unpacked field by field, by name, so every
  field added since that code was written was dropped on the last hop: the price, whether the plan
  reports a cost, the measuring step, the keep-alive setting.

  It assigns the message whole now, and a type-level test fails the next time the two diverge.

## 0.12.0

### Minor Changes

- **Keep the expert's session warm**, so a break does not cost a cold start.

  The cache lasts an hour, and that is Anthropic's limit rather than ours. With this on, a task with
  an open expert session sends one trivial resumed consultation every fifty minutes — about a
  fiftieth of the cold start it avoids.

  Off by default and it stays that way: it spends with nobody at the screen. **Its cost is counted in
  the meter**, so nothing is spent that you cannot see. It is deliberately not counted as a
  consultation, because a long task must not spend its consultation allowance on automated pings and
  then refuse the expert when the work needs it.

  It only ever refreshes a session a real consultation created, stops the moment the budget is spent,
  and stops when the task ends.

  Also fixes the measured price not appearing after measuring it: two places built the expert message
  and only one of them carried it. They share one construction now.

## 0.11.0

### Minor Changes

- **Measure what a consultation costs on your plan**, from the Expert tab.

  The published figures — a cold consultation costing about nineteen times a resumed one — came from
  one plan on one day. An enterprise agreement, a subscription or a gateway can report something
  different, or nothing at all, and those numbers are what the budget is set from and what the expert
  is told when it plans to fit.

  The button makes **two real consultations**, one cold and one resumed, and says so before it spends
  anything: one sample cannot show the ratio, and the ratio is the number that actually matters. The
  result is stored, shown with the date it was measured, and sent to the expert with the budget so it
  plans in your units rather than from what it believes consultations cost in general.

## 0.10.2

### Patch Changes

- The Expert tab says whether your plan's spending limit can actually apply.

  The cost shown per consultation is whatever the Claude CLI reports in `total_cost_usd`. Some plans
  report nothing there — and then the spending limit can never be reached, because the running total
  stays at zero. A cap that silently never fires is worse than no cap, because it is believed.

  This is now learned from real consultations rather than asked for: probing would mean making a
  call, and the first call in a session is the expensive one. After one consultation the panel either
  says nothing, or says plainly that the spend cap cannot bind and to use the consultation limit,
  which is checked first and works on any plan.

## 0.10.1

### Patch Changes

- The programming provider is offered by the host, not assumed by the panel.

  Nominating a different model to write Python tool source is a shared-server idea, and the picker
  was reaching the VS Code extension because it was passed unconditionally. A host now declares the
  capability and only this one does — the same rule the Variables and Review tabs already followed.

  The check is in the bridge as well as the panel, because the tool's _parameters_ change shape when
  a generator exists: without it, a hand-edited config would make the extension ask for a
  specification instead of source with nothing in the panel to explain why.

## 0.10.0

### Minor Changes

- `--guide` opens the operator guide as a page instead of printing markdown.

  A guide is something you read, and a wall of markdown in a console is the format people were
  trying to get away from. It renders to a self-contained HTML file and opens it with the OS
  handler — no port, no process left running, and no network at all, which matters because the
  deployment this guide is written for is often airgapped.

  `--guide --no-open` still prints, which is the right answer over SSH and when piping into a pager.

## 0.9.0

### Minor Changes

- Python tools and skills written by a non-administrator go to a review queue.

  The in-chat approval gate assumes the approver is present, which is false on a shared server: the
  person who may approve is not the person asking. So the work is staged, the author's turn is told
  and carries on, and an administrator reads the source in Settings → **Review**.

  Nothing is written where the workspace can see it until it is approved — the bytes live in the
  queue, which is §13's own rule (the registry is the boundary, and a file with no registry entry
  never loads) rather than a second mechanism beside it. A rejection leaves nothing behind, and an
  approval writes the bytes that were read rather than whatever is on disk by then.

  Rejections take a reason and the author sees it. Resubmitting the same name replaces the pending
  item rather than queueing a second copy. Administrators keep the ordinary in-chat prompt.

  MCP server configuration is pinned admin-only by name, alongside Python, search and schedules.

## 0.8.0

### Minor Changes

- A model chosen for code can write Python tool source.

  Set `programmingProfileId` to one of your provider profiles and `create_python_tool` changes
  shape: the chat model sends a _specification_ of what the tool must do, and the named profile
  writes the file. A cheap model is good at deciding a tool is needed and describing it, and much
  worse at writing it.

  Nothing about approval changes. The prompt shows a real diff of the bytes that will be written —
  now with a line saying which profile produced them, because source a second model wrote is judged
  differently from source the assistant you are talking to wrote — and the approved text is what
  gets hashed into the registry.

  Absent, which is the default, the chat model writes the source exactly as it always has, down to
  the shape of the tool's parameters.

## 0.7.0

### Minor Changes

- Users bring their own provider profiles and API keys.

  Profiles were admin-only in shared mode. That was a blanket rule which treated a second user as
  the same threat as a hostile repository — but the threat that reasoning is about is one user
  repointing _another's_ gateway, and a per-user profile cannot do that. Everyone can now add their
  own profiles, set their own keys, choose which to use, and run Test connection against them.

  Administrators can publish a **shared** set in `shared.json`, with a `defaultProfileId` that
  applies to anyone who has not chosen. Those appear in every user's list marked **provided**, with
  no Edit and no Delete — a user's file never stores them, so an edit would silently vanish on the
  next save. Duplicate is offered instead, which is how someone starts from the organisation's
  gateway and points a copy at their own key.

  A shared profile's key lives in `shared-secrets.json` rather than in whichever user happened to
  save it, so it survives one user clearing their own secrets.

## 0.6.0

### Minor Changes

- `light-code --guide` prints the operator guide.

  Setting up shared mode, the flags, who can change what, session variables, and what it
  deliberately does not protect against — the same document as `docs/hosting.md`, baked into the
  bundle so it exists in a published install where there is no `docs/` directory to read.

  Printed rather than opened in a browser: this is read while standing a server up, often over SSH
  on a box that has no browser, and it pipes into a pager cleanly.

  Shared mode's startup banner now prints both URLs instead of a handoff link with an empty token —
  there is no handoff in shared mode, and instructions for a mechanism that is not running send
  people looking for a token that was never minted.

## 0.5.0

### Minor Changes

- A Variables tab, and user variables moved out of `config.json`.

  Both scopes in one panel: your own, and the administrator's that apply to everyone. Where a name
  collides the administrator's wins, and the row says so and shows the value that is actually in
  force — a user editing an overridden variable would otherwise change something that never takes
  effect with nothing to indicate it.

  The panel says, where a value is typed, that these are **not secret**: everything a session runs
  does so as the server's account, so another user's assistant can read them. API keys belong in
  Providers.

  Administrators can edit the administrator list from the interface, so adding a colleague no longer
  means a restart. `--admin-id` still wins at startup, which is the way back for someone who removes
  themselves.

  Fixes a data-loss bug before it shipped: user variables were kept in `config.json`, and the config
  schema strips keys it does not know — so they would have survived until the first unrelated save
  and then vanished silently. They now live in `variables.json`, and a test asserts the stripping so
  the reason is visible rather than a claim in a comment.

## 0.4.0

### Minor Changes

- Real users, and an administrator's URL. Node host only — the extension is untouched.

  `ProxyHeaderIdentity` reads the user from a header your reverse proxy sets, and believes it only
  from an address you name with `--trust-proxy`. The header is not the trust boundary: anything
  that can reach the port can type one, so the check is on the socket's peer address, which a
  client cannot choose. With no trusted proxy configured every request is refused — a deployment
  that refuses everyone is a support call, one that believes everyone is a breach.

  `/admin` serves the administrator's interface and `/` serves everyone's. Reaching `/admin` is
  assumed to be restricted upstream; the admin id list still decides who is actually treated as one.

  `--admin` is now a boolean that opens the admin URL. The old `--admin <id>` form is an **error**
  naming `--admin-id`, not silently reinterpreted — it would otherwise name nobody and open admin
  mode instead.

## 0.3.0

### Minor Changes

- First-run guide in the browser.

  `npx light-code` opened on an empty chat with no provider, no onboarding, and nothing to say that
  eleven settings tabs existed — VS Code had a fourteen-step tour and the browser had none of it.
  The tour now renders in-app, one step at a time, and each step about a settings tab has a button
  that opens it.

  The content is shared with the extension (`GUIDE_STEPS` in core) so the two cannot drift; only the
  rendering differs. The diagrams are served from this origin under `/guide`, from a fixed table
  derived from the step list rather than from the request path.

  Also fixes the `files` glob, which listed `.js`, `.html` and `.css` — so the diagrams were built,
  copied and served locally, and then left out of the published tarball. Every install from npm
  would have shown broken images. `pnpm verify:npm` now checks the packaged tarball for them, and
  that check was verified to fail without the fix.
